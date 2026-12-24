// Tiến trình chính Electron: cửa sổ, khay hệ thống, lịch cập nhật, IPC, cơ sở dữ liệu, agent.
import { app, dialog, net, BrowserWindow, ipcMain, Menu, nativeImage, session, shell, Tray } from 'electron';
import dns from 'node:dns/promises';
import fs from 'node:fs';
import path from 'node:path';
import { answerStream } from '../agent/agent';
import { checkOllama, isLocalUrl, makeLlm, ollamaBase, OLLAMA_DEFAULT_MODEL, type LlmClient, type LlmConfig, type LlmProvider } from '../agent/llm';
import { nghienCuu, type BaoCaoNC } from '../agent/research';
import { isIsoDate, taiThoiDiem, thoiDiemCua } from '../retrieval/timepoint';
import { buildFormDocx, canCuDon, dienSan, sachDuLieu, saveDraft } from './forms';
import { MAU_DON, truongThieu, type LoaiDon } from '../shared/forms';
import { researchBlocks } from './export';
import { runIngest } from '../ingest/runner';
import { PoliteFetcher } from '../ingest/http';
import { createOcr, findOcrLangDir } from '../ingest/ocr';
import { Retrievers } from '../retrieval/retrievers';
import { createEmbedder, ensureVectors, findEmbedDir, type Embedder } from '../retrieval/embed';
import { DomainGate } from '../retrieval/domain';
import type { AgentAnswer, PhamVi } from '../shared/types';
import { PHAM_VI_IDS } from '../shared/scope';
import { contextualize } from '../agent/context';
import { checkCitations, verifyAnswerCitations } from '../agent/citecheck';
import { buildDocx, buildHtml, safeFileName, type ExportDoc } from './export';
import { findSimilarCases } from '../agent/similar';
import { analyzeText, readDocument, MAX_BYTES } from '../agent/docanalysis';
import * as HS from './hoso';
import crypto from 'node:crypto';
import { Db } from './db';
import { Logger } from './logger';
import * as Q from './queries';
import { getApiKey, hasApiKey, setApiKey } from './secrets';
import { buildSuggestions } from './suggestions';

const APP_DIR_NAME = 'TroLyPhapLuat';
const userData = process.env.TLPL_USER_DATA || path.join(app.getPath('appData'), APP_DIR_NAME);
app.setPath('userData', userData);
app.setAppUserModelId('vn.trolyphapluat.app');

const ALLOWED_HOSTS = ['anle.toaan.gov.vn', 'congbobanan.toaan.gov.vn', 'vbpl.vn', 'vanban.chinhphu.vn', 'datafiles.chinhphu.vn'];
const SOURCE_HOSTS = ['anle.toaan.gov.vn', 'congbobanan.toaan.gov.vn', 'vbpl.vn', 'vanban.chinhphu.vn'];

let win: BrowserWindow | null = null;
let tray: Tray | null = null;
let db: Db;
let rt: Retrievers;
let embedderP: Promise<Embedder | null> | null = null;
/** Mô hình tìm theo nghĩa (nạp một lần, khi cần). Không có mô hình thì chỉ tìm theo từ khóa. */
function embedder(): Promise<Embedder | null> {
  embedderP ??= (async () => {
    const dir = findEmbedDir([path.join(process.resourcesPath || '', 'embed'), path.join(app.getAppPath(), 'resources', 'embed')]);
    if (!dir) { log.warn('Không có mô hình tìm theo nghĩa; chỉ tìm theo từ khóa'); return null; }
    try { return await createEmbedder(dir); } catch (e: any) { log.error('Không nạp được mô hình tìm theo nghĩa: ' + (e?.message || e)); return null; }
  })();
  return embedderP;
}
/** Tính vector cho bản ghi mới/đổi rồi xây lại chỉ mục. */
let gateP: Promise<DomainGate | null> | null = null;
function domainGate(): Promise<DomainGate | null> {
  gateP ??= embedder().then((e) => (e ? DomainGate.create(e) : null)).catch(() => null);
  return gateP;
}
let vecJob: Promise<void> | null = null;
async function refreshVectors(): Promise<void> {
  if (vecJob) { await vecJob; }
  vecJob = (async () => {
    const emb = await embedder(); if (!emb) return;
    try { if (await ensureVectors(db, emb, (m) => log.info(m))) { rt.rebuild(); suggestionsCache = null; db.flushNow(); } }
    catch (e: any) { log.error('Tính vector lỗi: ' + (e?.message || e)); }
  })();
  try { await vecJob; } finally { vecJob = null; }
}
let log: Logger;
let quitting = false;
let ingesting: Promise<void> | null = null;
let suggestionsCache: any[] | null = null;

const res = (...p: string[]) => app.isPackaged ? path.join(process.resourcesPath, ...p) : path.join(__dirname, '..', ...p);

function settings() {
  return {
    gio_cap_nhat: db.setting('gio_cap_nhat') || '12:00',
    chay_nen_khay: (db.setting('chay_nen_khay') ?? '1') === '1',
    khoi_dong_cung_windows: (db.setting('khoi_dong_cung_windows') ?? '0') === '1',
    llm_provider: (db.setting('llm_provider') || 'none') as LlmProvider,
    llm_model: db.setting('llm_model') || '',
    llm_base_url: db.setting('llm_base_url') || '',
    giao_dien: db.setting('giao_dien') || 'sang',
  };
}

/** Mô hình đang cấu hình, nếu dùng được ngay. Ollama: kiểm tra đang chạy và đã có mô hình; dịch vụ qua Internet: cần mạng. */
async function currentLlm(): Promise<{ llm: LlmClient | null; ghi_chu: string }> {
  const s = settings();
  const cfg: LlmConfig = { provider: s.llm_provider, model: s.llm_model, baseUrl: s.llm_base_url };
  if (cfg.provider === 'none') return { llm: null, ghi_chu: '' };
  if (cfg.provider === 'ollama') {
    const st = await checkOllama(cfg.baseUrl, 1500);
    if (!st.ok) return { llm: null, ghi_chu: `${st.error} Đã trả lời bằng tìm kiếm cục bộ.` };
    const model = cfg.model || OLLAMA_DEFAULT_MODEL;
    if (!st.models.some((m) => m === model || m === model + ':latest')) return { llm: null, ghi_chu: `Ollama chưa có mô hình ${model}${st.models.length ? ` (đang có: ${st.models.slice(0, 4).join(', ')})` : ''}. Đã trả lời bằng tìm kiếm cục bộ.` };
    return { llm: makeLlm(cfg, null), ghi_chu: '' };
  }
  if (!(await online())) return { llm: null, ghi_chu: '' };
  return { llm: makeLlm(cfg, getApiKey(cfg.provider)), ghi_chu: '' };
}

function send(ch: string, payload: unknown) { if (win && !win.isDestroyed()) win.webContents.send(ch, payload); }

async function online(): Promise<boolean> {
  if (process.env.TLPL_OFFLINE === '1') return false;
  const r = await Promise.allSettled(SOURCE_HOSTS.map((h) => dns.lookup(h)));
  return r.some((x) => x.status === 'fulfilled');
}

export function startIngest(trigger: string): Promise<void> {
  if (ingesting) return ingesting;
  ingesting = (async () => {
    // Kết quả gửi về giao diện khi xong, để nút "Cập nhật dữ liệu" báo cho người dùng.
    let result: { ok: boolean; offline?: boolean; moi?: number; capNhat?: number; nguonLoi?: number; loi?: string } = { ok: false };
    send('ingest:status', { running: true, message: 'Đang kiểm tra kết nối…' });
    try {
      if (!(await online())) {
        log.warn(`Bỏ qua lần thu thập (${trigger}): không có mạng. Tiếp tục dùng dữ liệu cũ.`);
        const now = new Date().toISOString();
        db.run("INSERT INTO lan_chay (bat_dau, ket_thuc, nguon, trang_thai, loi, kich_hoat) VALUES (?,?,?,?,?,?)", [now, now, 'tat_ca', 'bo_qua', 'Không có mạng: bỏ qua lần chạy', trigger]);
        result = { ok: false, offline: true };
        return;
      }
      log.info(`Bắt đầu thu thập (${trigger})`);
      const langDir = findOcrLangDir([path.join(process.resourcesPath || '', 'ocr'), path.join(app.getAppPath(), 'resources', 'ocr')]);
      const ocrEngine = langDir ? createOcr({ langDir, log: (m) => log.info(m) }) : null;
      const sum = await runIngest(db, { trigger, ocr: ocrEngine?.ocr, fetcher: new PoliteFetcher({ log: (m) => log.info(m), fetchImpl: ((u: any, i: any) => net.fetch(u, i)) as typeof fetch }), log: (m) => log.info(m), onProgress: (m) => send('ingest:status', { running: true, message: m }) }).finally(() => ocrEngine?.close());
      rt.rebuild();
      suggestionsCache = null;
      await refreshVectors();
      db.flushNow();
      log.info(`Kết thúc thu thập: ${JSON.stringify(sum.stats)}`);
      result = { ok: true, offline: sum.offline, moi: sum.stats.reduce((a, x) => a + x.moi, 0), capNhat: sum.stats.reduce((a, x) => a + x.cap_nhat, 0), nguonLoi: sum.stats.filter((x) => x.loi).length };
    } catch (e: any) {
      log.error('Thu thập lỗi: ' + (e?.stack || e));
      result = { ok: false, loi: String(e?.message || e).slice(0, 200) };
    } finally {
      ingesting = null;
      send('ingest:status', { running: false, lastUpdate: db.meta('cap_nhat_lan_cuoi') || '', result });
    }
  })();
  return ingesting;
}

/* ---------- Lịch cập nhật ---------- */
function scheduleLoop() {
  const check = () => {
    const [hh, mm] = settings().gio_cap_nhat.split(':').map(Number);
    const now = new Date();
    const due = new Date(now); due.setHours(hh || 12, mm || 0, 0, 0);
    const last = db.meta('lan_hen_gio_cuoi') || '';
    const todayKey = due.toISOString().slice(0, 10) + 'T' + settings().gio_cap_nhat;
    if (now >= due && last !== todayKey) {
      db.setMeta('lan_hen_gio_cuoi', todayKey);
      startIngest('hen_gio');
    }
  };
  // Kiểm thử (TLPL_NO_AUTO_UPDATE=1): không tự chạy thu thập theo giờ, để dữ liệu không đổi giữa chừng.
  if (process.env.TLPL_NO_AUTO_UPDATE !== '1') setInterval(check, 60 * 1000);
  // Chạy bù khi khởi động nếu lần cập nhật gần nhất đã quá 24 giờ
  if (process.env.TLPL_NO_AUTO_UPDATE !== '1') {
    const last = Date.parse(db.meta('cap_nhat_lan_cuoi') || '') || 0;
    if (Date.now() - last > 24 * 3600 * 1000) setTimeout(() => startIngest('chay_bu_khi_khoi_dong'), 5000);
    setTimeout(check, 10000);
  }
}

/* ---------- Cửa sổ, khay ---------- */
function iconPath() { return res('build', process.platform === 'win32' ? 'icon.ico' : 'icon.png'); }

function createWindow() {
  win = new BrowserWindow({
    width: 1280, height: 820, minWidth: 1024, minHeight: 700, show: false,
    title: 'Trợ lý Pháp luật & Xét xử', icon: iconPath(), backgroundColor: settings().giao_dien === 'toi' ? '#171717' : '#ffffff',
    autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false },
  });
  win.removeMenu();
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.once('ready-to-show', () => win?.show());
  win.webContents.setWindowOpenHandler(({ url }) => { openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.on('close', (e) => {
    if (!quitting && settings().chay_nen_khay) { e.preventDefault(); win?.hide(); }
  });
}

function createTray() {
  const img = nativeImage.createFromPath(iconPath());
  tray = new Tray(img.isEmpty() ? nativeImage.createEmpty() : img.resize({ width: 16, height: 16 }));
  tray.setToolTip('Trợ lý Pháp luật & Xét xử');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Mở ứng dụng', click: () => { win?.show(); win?.focus(); } },
    { label: 'Cập nhật ngay', click: () => startIngest('khay') },
    { type: 'separator' },
    { label: 'Thoát', click: () => { quitting = true; app.quit(); } },
  ]));
  tray.on('click', () => { win?.show(); win?.focus(); });
}

function openExternal(url: string) {
  try {
    const u = new URL(url);
    if ((u.protocol === 'https:' || u.protocol === 'http:') && ALLOWED_HOSTS.includes(u.hostname)) shell.openExternal(u.toString());
  } catch { /* bỏ qua */ }
}

function applyLoginItem(on: boolean) {
  if (process.platform === 'win32' || process.platform === 'darwin') app.setLoginItemSettings({ openAtLogin: on, args: ['--hidden'] });
}

/* ---------- IPC ---------- */
function ipc() {
  const h = (ch: string, fn: (...a: any[]) => any) => ipcMain.handle(ch, (_e, ...a) => fn(...a));
  h('app:info', () => ({ version: app.getVersion(), lastUpdate: db.meta('cap_nhat_lan_cuoi') || '', seedAt: db.meta('seed_tao_luc') || '', dataDir: userData, ingesting: !!ingesting, indexAt: rt.builtAt }));
  h('dash:get', () => Q.dashboard(db));
  h('cases:list', (f) => Q.listCases(db, f || {}));
  h('cases:get', (id) => Q.caseDetail(db, Number(id)));
  h('laws:list', (q) => {
    const r = Q.listLaws(db, q);
    for (const d of r.dieu as any[]) d.hieu_luc = rt.validity.the(d.so_hieu_van_ban, d.tinh_trang_hieu_luc === 'Chưa xác định' ? '' : d.tinh_trang_hieu_luc);
    for (const v of r.vanBan as any[]) v.hieu_luc = rt.validity.the(v.so_hieu, v.tinh_trang_hieu_luc === 'Chưa xác định' ? '' : v.tinh_trang_hieu_luc);
    for (const d of r.dieu as any[]) d.so_vu_an = rt.graph.soVuAn(Number(d.id));
    return r;
  });
  /* Đồ thị pháp lý cục bộ (bản 1.4.0) */
  h('graph:law', (id) => ({ ...rt.graph.cuaDieu(Number(id)), ho_so: HS.hoSoChua(db, 'dieu_luat', Number(id)) }));
  h('graph:case', (id) => ({ ...rt.graph.cuaVuAn(Number(id)), ho_so: HS.hoSoChua(db, 'vu_an', Number(id)) }));
  h('graph:stats', () => rt.graph.thongKe());
  /* Vụ án tương tự theo tình huống */
  h('similar:find', async (text: string, scope: PhamVi) => {
    const t = String(text || '').trim().slice(0, 6000);
    if (!t) return null;
    const sc: PhamVi = PHAM_VI_IDS.includes(scope) ? scope : 'tat_ca';
    let qv: Float32Array | null = null;
    try { const emb = await embedder(); if (emb && rt.hasVectors) qv = (await emb.embed([t.slice(0, 1500)], 'query'))[0]; } catch { qv = null; }
    return findSimilarCases(rt, t, sc, { qv });
  });
  /* Phân tích tài liệu của người dùng: tài liệu ở lại trên máy */
  h('doc:analyze', async (name: string, bytes: Uint8Array) => analyzeFile(String(name || 'tai-lieu'), bytes));
  h('doc:pick', async () => {
    const r = await dialog.showOpenDialog(win!, { title: 'Chọn tài liệu', properties: ['openFile'], filters: [{ name: 'PDF, Word', extensions: ['pdf', 'docx', 'txt'] }] });
    if (r.canceled || !r.filePaths[0]) return { ok: false, canceled: true };
    const f = r.filePaths[0];
    if (fs.statSync(f).size > MAX_BYTES) return { ok: false, error: `Tệp lớn hơn ${MAX_BYTES / 1048576} MB.` };
    return analyzeFile(path.basename(f), fs.readFileSync(f));
  });
  h('doc:list', () => db.all('SELECT id, ten_tep, loai, kich_thuoc, ocr, tao_luc FROM tai_lieu ORDER BY id DESC LIMIT 200'));
  h('doc:get', (id) => { const r = db.get('SELECT id, ten_tep, loai, kich_thuoc, ocr, tao_luc, phan_tich FROM tai_lieu WHERE id=?', [Number(id)]); if (!r) return null; return { ...r, phan_tich: JSON.parse(r.phan_tich || 'null'), ho_so: HS.hoSoChua(db, 'tai_lieu', Number(id)) }; });
  h('doc:delete', (id) => { db.run('DELETE FROM tai_lieu WHERE id=?', [Number(id)]); db.run("DELETE FROM ho_so_muc WHERE loai='tai_lieu' AND ref_id=?", [Number(id)]); return true; });
  /* Hồ sơ vụ việc */
  const safe = (fn: () => any) => { try { return { ok: true, ...(fn() || {}) }; } catch (e: any) { return { ok: false, error: String(e?.message || e) }; } };
  h('hoso:list', () => HS.listHoSo(db));
  h('hoso:create', (ten: string, moTa?: string) => safe(() => ({ id: HS.createHoSo(db, ten, moTa) })));
  h('hoso:get', (id) => HS.getHoSo(db, Number(id)));
  h('hoso:rename', (id, ten: string, moTa?: string) => safe(() => HS.renameHoSo(db, Number(id), ten, moTa)));
  h('hoso:delete', (id) => safe(() => HS.deleteHoSo(db, Number(id))));
  h('hoso:add', (id, loai: HS.LoaiMuc, refId: number | null, noiDung?: string) => safe(() => HS.addMuc(db, Number(id), loai, refId == null ? null : Number(refId), noiDung || '')));
  h('hoso:remove', (mucId) => safe(() => HS.removeMuc(db, Number(mucId))));
  h('hoso:note', (mucId, noiDung: string) => safe(() => HS.updateGhiChu(db, Number(mucId), noiDung)));
  h('hoso:of', (loai: HS.LoaiMuc, refId) => HS.hoSoChua(db, loai, Number(refId)));
  h('hoso:export', async (id, format: 'docx' | 'pdf') => {
    const d = HS.hoSoExport(db, Number(id));
    if (!d) return { ok: false, error: 'Không tìm thấy hồ sơ.' };
    return exportDoc(d, d.tieu_de.replace(/^Hồ sơ vụ việc — /, 'ho-so-'), format);
  });
  h('laws:get', (id) => { const l = Q.lawDetail(db, Number(id)) as any; if (l) l.hieu_luc = rt.validity.the(l.so_hieu_van_ban, l.tinh_trang_hieu_luc === 'Chưa xác định' ? '' : l.tinh_trang_hieu_luc); return l; });
  h('runs:get', () => ({ ...Q.runs(db), running: !!ingesting }));
  h('ingest:run', () => { startIngest('nguoi_dung'); return true; });
  h('shell:open', (url) => openExternal(String(url)));
  h('settings:get', () => ({ ...settings(), co_api_key: hasApiKey(settings().llm_provider) }));
  h('settings:set', (p: Record<string, unknown>) => {
    const allowed = ['gio_cap_nhat', 'chay_nen_khay', 'khoi_dong_cung_windows', 'llm_provider', 'llm_model', 'llm_base_url', 'giao_dien'];
    if (p && 'llm_provider' in p && !['none', 'openai', 'anthropic', 'ollama'].includes(String(p.llm_provider))) return { ...settings(), loi: 'Nhà cung cấp không hợp lệ.' };
    // Ollama chỉ ở máy này: không lưu địa chỉ ngoài máy (giữ cam kết dữ liệu không rời máy).
    if (p && String(p.llm_provider ?? settings().llm_provider) === 'ollama' && 'llm_base_url' in p && String(p.llm_base_url || '').trim() && !isLocalUrl(ollamaBase(String(p.llm_base_url)))) return { ...settings(), loi: 'Địa chỉ Ollama phải là máy này (http://127.0.0.1:11434 hoặc http://localhost:11434).' };
    for (const [k, v] of Object.entries(p || {})) {
      if (!allowed.includes(k)) continue;
      if (k === 'gio_cap_nhat' && !/^([01]\d|2[0-3]):[0-5]\d$/.test(String(v))) continue;
      db.setSetting(k, typeof v === 'boolean' ? (v ? '1' : '0') : String(v));
      if (k === 'khoi_dong_cung_windows') applyLoginItem(!!v);
    }
    return settings();
  });
  h('llm:checkOllama', async (url?: string) => {
    const st = await checkOllama(String(url || settings().llm_base_url || ''), 3000);
    return { ...st, mo_hinh_goi_y: OLLAMA_DEFAULT_MODEL };
  });
  /* Nghiên cứu sâu nhiều bước */
  h('research:run', async (reqId: string, question: string, scope: PhamVi, ngay?: string) => {
    const q = String(question || '').trim().slice(0, 2000); if (!q) return { ok: false, error: 'Hãy nhập câu hỏi.' };
    const sc: PhamVi = PHAM_VI_IDS.includes(scope) ? scope : 'tat_ca';
    const d = ngay && isIsoDate(String(ngay)) ? String(ngay) : '';
    const { llm, ghi_chu } = await currentLlm();
    const emb = await embedder().catch(() => null); const gate = emb ? await domainGate() : null;
    try {
      const bc = await nghienCuu(rt, q, { scope: sc, ngay: d, llm,
        embed: emb && rt.hasVectors ? async (t) => (await emb.embed([t], 'query'))[0] : null,
        domain: gate ? (qv) => gate.score(qv) : null,
        onProgress: (p) => send('research:progress', { reqId, ...p }) });
      if (!bc.ghi_chu_mo_hinh && ghi_chu) bc.ghi_chu_mo_hinh = ghi_chu;
      db.run('INSERT INTO nghien_cuu (cau_hoi, pham_vi, ngay_su_viec, du_lieu, tao_luc) VALUES (?,?,?,?,?)', [q, sc, d, JSON.stringify(bc), bc.tao_luc]);
      const id = db.lastId();
      log.info(`Nghiên cứu sâu: ${bc.ke_hoach.length} bước, ${bc.nguon.length} nguồn${bc.ket_luan_che_do === 'mo_hinh' ? ', tổng hợp bởi mô hình' : ''}`);
      return { ok: true, id, bao_cao: bc };
    } catch (e: any) { log.error('Nghiên cứu sâu lỗi: ' + (e?.stack || e)); return { ok: false, error: String(e?.message || e) }; }
  });
  h('research:list', () => db.all('SELECT id, cau_hoi, pham_vi, ngay_su_viec, tao_luc FROM nghien_cuu ORDER BY id DESC LIMIT 100'));
  h('research:get', (id) => { const r = db.get('SELECT id, du_lieu FROM nghien_cuu WHERE id=?', [Number(id)]); return r ? { id: r.id, bao_cao: JSON.parse(r.du_lieu || 'null') } : null; });
  h('research:delete', (id) => { db.run('DELETE FROM nghien_cuu WHERE id=?', [Number(id)]); return true; });
  h('research:export', async (id, format: 'docx' | 'pdf') => {
    const r = db.get('SELECT du_lieu FROM nghien_cuu WHERE id=?', [Number(id)]); if (!r) return { ok: false, error: 'Không tìm thấy báo cáo.' };
    const bc = JSON.parse(r.du_lieu) as BaoCaoNC;
    return exportDoc({ tieu_de: 'Trợ lý Pháp luật & Xét xử — Báo cáo nghiên cứu', items: [], mo_dau: researchBlocks(bc) }, 'nghien-cuu ' + bc.cau_hoi, format);
  });
  /* Luật theo thời điểm cho một điều luật */
  h('laws:atDate', (id, ngay: string) => {
    if (!isIsoDate(String(ngay || ''))) return { ok: false, error: 'Ngày không hợp lệ.' };
    const l = rt.lawById(Number(id)); if (!l) return { ok: false, error: 'Không tìm thấy điều luật.' };
    return { ok: true, ket_qua: taiThoiDiem(rt, l, String(ngay)) };
  });
  /* Mẫu đơn điền sẵn */
  const loaiDon = (l: string): LoaiDon => (l === 'khang_cao' ? 'khang_cao' : 'khoi_kien');
  h('forms:info', (loai: string) => ({ mau: { ...MAU_DON[loaiDon(loai)] }, can_cu: canCuDon(db, rt, loaiDon(loai)) }));
  h('forms:prefill', (loai: string, nguon: { hoSoId?: number; taiLieuId?: number }) => dienSan(db, loaiDon(loai), nguon || {}));
  h('forms:list', () => db.all('SELECT id, loai, ten, cap_nhat_luc FROM mau_don ORDER BY cap_nhat_luc DESC LIMIT 100'));
  h('forms:get', (id) => { const r = db.get('SELECT * FROM mau_don WHERE id=?', [Number(id)]); return r ? { ...r, du_lieu: JSON.parse(r.du_lieu || '{}') } : null; });
  h('forms:delete', (id) => { db.run('DELETE FROM mau_don WHERE id=?', [Number(id)]); return true; });
  h('forms:save', (id: number | null, loai: string, ten: string, data: Record<string, unknown>) => safe(() => ({ id: saveDraft(db, id ? Number(id) : null, loaiDon(loai), ten, sachDuLieu(loaiDon(loai), data)) })));
  h('forms:export', async (id: number | null, loai: string, ten: string, data: Record<string, unknown>) => {
    const L = loaiDon(loai); const d = sachDuLieu(L, data);
    const draftId = saveDraft(db, id ? Number(id) : null, L, ten, d);
    const buf = buildFormDocx(L, d, canCuDon(db, rt, L).co, new Date().toISOString(), app.getVersion());
    const r = await saveFile(`${safeFileName((L === 'khoi_kien' ? 'don-khoi-kien ' : 'don-khang-cao ') + (d.nguoi_khoi_kien || d.nguoi_khang_cao || ''))}.docx`, buf, [{ name: 'Word', extensions: ['docx'] }]);
    return { ...r, id: draftId, thieu: truongThieu(L, d) };
  });
  h('settings:setApiKey', (provider: string, key: string) => {
    try { setApiKey(String(provider), String(key || '')); return { ok: true, co_api_key: hasApiKey(String(provider)) }; }
    catch (e: any) { return { ok: false, error: 'Không lưu được vào Windows Credential Manager: ' + (e?.message || e) }; }
  });
  h('conv:list', (q?: string) => db.all(q ? 'SELECT * FROM hoi_thoai WHERE tieu_de LIKE ? ORDER BY cap_nhat_luc DESC' : 'SELECT * FROM hoi_thoai ORDER BY cap_nhat_luc DESC LIMIT 200', q ? [`%${q}%`] : []));
  h('conv:get', (id) => ({ conv: db.get('SELECT * FROM hoi_thoai WHERE id=?', [Number(id)]), messages: db.all('SELECT t.*, p.danh_gia, p.ly_do AS ly_do_phan_hoi FROM tin_nhan t LEFT JOIN phan_hoi p ON p.tin_nhan_id=t.id WHERE t.hoi_thoai_id=? ORDER BY t.id', [Number(id)]).map((m) => ({ ...m, du_lieu: m.du_lieu ? JSON.parse(m.du_lieu) : null })) }));
  h('conv:delete', (id) => { db.run('DELETE FROM tin_nhan WHERE hoi_thoai_id=?', [Number(id)]); db.run('DELETE FROM hoi_thoai WHERE id=?', [Number(id)]); return true; });
  h('suggestions:get', () => (suggestionsCache ||= buildSuggestions(db, rt)));
  h('chat:ask', async (reqId: string, convId: number | null, question: string, scope: PhamVi, opts?: { khongNguCanh?: boolean; ngay?: string }) => {
    question = String(question || '').trim().slice(0, 2000);
    if (!question) return null;
    const sc: PhamVi = PHAM_VI_IDS.includes(scope) ? scope : 'tat_ca';
    const now = new Date().toISOString();
    let cid = Number(convId) || 0;
    // Hỏi tiếp theo ngữ cảnh: lấy câu dùng để tìm của các câu trả lời trước trong cuộc trò chuyện.
    const history = cid ? db.all("SELECT du_lieu FROM tin_nhan WHERE hoi_thoai_id=? AND vai_tro='tro_ly' ORDER BY id DESC LIMIT 3", [cid]).reverse()
      .map((m) => { try { return String(JSON.parse(m.du_lieu || '{}').cau_tim || ''); } catch { return ''; } }) : [];
    const ctx = opts?.khongNguCanh ? { query: question, understood: '', topic: '' } : contextualize(question, history);
    if (!cid) { db.run('INSERT INTO hoi_thoai (tieu_de, pham_vi, tao_luc, cap_nhat_luc) VALUES (?,?,?,?)', [question.slice(0, 80), sc, now, now]); cid = db.lastId(); }
    db.run('INSERT INTO tin_nhan (hoi_thoai_id, vai_tro, noi_dung, tao_luc) VALUES (?,?,?,?)', [cid, 'nguoi_dung', question, now]);
    const { llm, ghi_chu: llmGhiChu } = await currentLlm();
    let answer: AgentAnswer | null = null;
    let qv: Float32Array | null = null; let dom = null;
    try {
      const emb = await embedder();
      if (emb && rt.hasVectors) { qv = (await emb.embed([ctx.query], 'query'))[0]; dom = (await domainGate())?.score(qv) ?? null; }
    } catch (e: any) { log.warn('Tìm theo nghĩa lỗi, dùng từ khóa: ' + (e?.message || e)); qv = null; dom = null; }
    for await (const ev of answerStream(rt, ctx.query, sc, llm, qv, dom)) {
      if (ev.delta) { send('chat:delta', { reqId, delta: ev.delta }); await new Promise((r) => setTimeout(r, 8)); }
      if (ev.done) answer = ev.done;
    }
    const a = answer!;
    a.cau_tim = ctx.query; a.pham_vi = sc;
    if (a.found && llmGhiChu && !a.llm_ghi_chu) a.llm_ghi_chu = llmGhiChu;
    // Luật theo thời điểm: chọn văn bản có hiệu lực vào ngày xảy ra sự việc cho từng điều luật trong câu trả lời.
    const ngay = opts?.ngay && isIsoDate(String(opts.ngay)) ? String(opts.ngay) : '';
    if (ngay && a.luat.length) {
      const rows = a.luat.filter((l) => !l.gan_dung).map((l) => rt.lawById(l.id)).filter(Boolean) as any[];
      if (rows.length) a.thoi_diem = thoiDiemCua(rt, rows, ngay, { cauHoi: ctx.query, qv });
    }
    if (ctx.understood) a.dang_hieu = ctx.understood;
    a.ngay_du_lieu = db.meta('cap_nhat_lan_cuoi') || db.meta('seed_tao_luc') || '';
    // Cổng trích dẫn: điều luật phải có trong kho, câu trích kinh nghiệm phải có nguyên văn trong vụ án.
    if (a.found) a.kiem_tra = verifyAnswerCitations(db, a);
    db.run('INSERT INTO tin_nhan (hoi_thoai_id, vai_tro, noi_dung, du_lieu, tao_luc) VALUES (?,?,?,?,?)', [cid, 'tro_ly', a.markdown, JSON.stringify(a), new Date().toISOString()]);
    const tinNhanId = db.lastId();
    db.run('UPDATE hoi_thoai SET cap_nhat_luc=?, pham_vi=? WHERE id=?', [new Date().toISOString(), sc, cid]);
    send('chat:done', { reqId, convId: cid, answer: a, tinNhanId });
    return { convId: cid, tinNhanId };
  });

  /* Phản hồi 👍/👎 và bộ đo chất lượng */
  h('feedback:set', (tinNhanId: number, danhGia: number, lyDo: string[]) => Q.setFeedback(db, Number(tinNhanId), Number(danhGia), Array.isArray(lyDo) ? lyDo.map(String) : []));
  h('feedback:get', (convId: number) => db.all('SELECT tin_nhan_id, danh_gia, ly_do FROM phan_hoi WHERE hoi_thoai_id=?', [Number(convId)]));
  h('quality:get', () => Q.quality(db));
  h('feedback:exportTests', async () => {
    const rows = Q.dislikedForTests(db);
    const body = JSON.stringify({ mo_ta: 'Các câu trả lời bị đánh giá 👎 trong Trợ lý Pháp luật, dùng để bổ sung bộ kiểm thử B5b.', xuat_luc: new Date().toISOString(), phien_ban: app.getVersion(), so_cau: rows.length, cau_hoi: rows }, null, 2);
    return saveFile(`cau-bi-danh-gia-khong-dat-${new Date().toISOString().slice(0, 10)}.json`, Buffer.from(body, 'utf8'), [{ name: 'JSON', extensions: ['json'] }]);
  });

  /* Kiểm tra trích dẫn trong đoạn văn người dùng dán vào */
  h('cite:check', async (text: string) => {
    const t = String(text || '').slice(0, 20000);
    const emb = await embedder().catch(() => null);
    return checkCitations(t, { db, rt, embed: emb ? (xs) => emb.embed(xs, 'query') : null });
  });

  /* Xuất Word/PDF: một câu trả lời hoặc cả hội thoại */
  h('export:answer', async (tinNhanId: number, format: 'docx' | 'pdf') => {
    const m = db.get("SELECT id, hoi_thoai_id, du_lieu FROM tin_nhan WHERE id=? AND vai_tro='tro_ly'", [Number(tinNhanId)]);
    if (!m) return { ok: false, error: 'Không tìm thấy câu trả lời.' };
    const q = db.get("SELECT noi_dung FROM tin_nhan WHERE hoi_thoai_id=? AND vai_tro='nguoi_dung' AND id<? ORDER BY id DESC LIMIT 1", [m.hoi_thoai_id, m.id])?.noi_dung || '';
    return exportDoc({ tieu_de: 'Trợ lý Pháp luật & Xét xử — Câu trả lời', items: [{ cau_hoi: q, tra_loi: parse(m.du_lieu) }] }, q, format);
  });
  h('export:conv', async (convId: number, format: 'docx' | 'pdf') => {
    const conv = db.get('SELECT * FROM hoi_thoai WHERE id=?', [Number(convId)]);
    if (!conv) return { ok: false, error: 'Không tìm thấy cuộc trò chuyện.' };
    const items: { cau_hoi: string; tra_loi: AgentAnswer | null }[] = [];
    for (const m of db.all('SELECT vai_tro, noi_dung, du_lieu FROM tin_nhan WHERE hoi_thoai_id=? ORDER BY id', [conv.id])) {
      if (m.vai_tro === 'nguoi_dung') items.push({ cau_hoi: m.noi_dung, tra_loi: null });
      else if (items.length) items[items.length - 1].tra_loi = parse(m.du_lieu);
    }
    return exportDoc({ tieu_de: `Trợ lý Pháp luật & Xét xử — ${conv.tieu_de}`, items }, conv.tieu_de, format);
  });
}

function parse(s: string | null): AgentAnswer | null { try { return s ? JSON.parse(s) : null; } catch { return null; } }

/** Lưu tệp: hộp thoại "Lưu thành" của Windows (kiểm thử dùng TLPL_EXPORT_DIR để không mở hộp thoại). */
async function saveFile(name: string, data: Buffer, filters: Electron.FileFilter[]): Promise<{ ok: boolean; file?: string; canceled?: boolean; error?: string }> {
  try {
    let file: string | undefined;
    if (process.env.TLPL_EXPORT_DIR) { fs.mkdirSync(process.env.TLPL_EXPORT_DIR, { recursive: true }); file = path.join(process.env.TLPL_EXPORT_DIR, name); }
    else {
      const r = await dialog.showSaveDialog(win!, { title: 'Lưu tệp', defaultPath: path.join(app.getPath('documents'), name), filters });
      if (r.canceled || !r.filePath) return { ok: false, canceled: true };
      file = r.filePath;
    }
    fs.writeFileSync(file, data);
    log.info(`Đã xuất tệp ${path.basename(file)}`);
    return { ok: true, file };
  } catch (e: any) { return { ok: false, error: 'Không lưu được tệp: ' + (e?.message || e) }; }
}

/** Bóc chữ, phân tích và lưu tài liệu vào CSDL trên máy. */
async function analyzeFile(name: string, bytes: Uint8Array) {
  try {
    const buf = Buffer.from(bytes || []);
    const holder: { e: ReturnType<typeof createOcr> | null } = { e: null };
    const ocrFn = async (b: Uint8Array, label?: string) => {
      const langDir = findOcrLangDir([path.join(process.resourcesPath || '', 'ocr'), path.join(app.getAppPath(), 'resources', 'ocr')]);
      if (!langDir) throw new Error('PDF là ảnh quét và máy chưa có dữ liệu nhận dạng chữ (OCR).');
      holder.e ??= createOcr({ langDir, log: (m) => log.info(m) });
      return holder.e.ocr(b, label);
    };
    let doc;
    try { doc = await readDocument(name, buf, ocrFn); } finally { await holder.e?.close(); }
    const emb = await embedder().catch(() => null);
    const pt = await analyzeText(doc.text, { db, rt, embed: emb ? (xs) => emb.embed(xs, 'query') : null }, doc.ocr);
    const now = new Date().toISOString();
    db.run('INSERT INTO tai_lieu (ten_tep, loai, kich_thuoc, sha256, ocr, so_trang, noi_dung, phan_tich, tao_luc) VALUES (?,?,?,?,?,?,?,?,?)',
      [name.slice(0, 200), doc.loai, buf.length, crypto.createHash('sha256').update(buf).digest('hex'), doc.ocr ? 1 : 0, null, doc.text.slice(0, 2_000_000), JSON.stringify(pt), now]);
    const id = db.lastId();
    log.info(`Đã phân tích tài liệu (${doc.loai}, ${buf.length} byte${doc.ocr ? ', OCR' : ''})`);
    return { ok: true, id, ten_tep: name, loai: doc.loai, ocr: doc.ocr, phan_tich: pt };
  } catch (e: any) { return { ok: false, error: String(e?.message || e) }; }
}

async function exportDoc(base: Pick<ExportDoc, 'tieu_de' | 'items' | 'mo_dau'>, nameHint: string, format: 'docx' | 'pdf') {
  const doc: ExportDoc = { ...base, ngay_du_lieu: db.meta('cap_nhat_lan_cuoi') || db.meta('seed_tao_luc') || '', ngay_xuat: new Date().toISOString(), phien_ban: app.getVersion() };
  const name = `${safeFileName(nameHint)}.${format === 'pdf' ? 'pdf' : 'docx'}`;
  if (format !== 'pdf') return saveFile(name, buildDocx(doc), [{ name: 'Word', extensions: ['docx'] }]);
  // PDF: dựng HTML trong cửa sổ ẩn (tắt JavaScript), in bằng Chromium của Electron. Không cần mạng.
  const pw = new BrowserWindow({ show: false, webPreferences: { javascript: false, sandbox: true, contextIsolation: true } });
  try {
    await pw.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(buildHtml(doc)));
    const pdf = await pw.webContents.printToPDF({ pageSize: 'A4', printBackground: true, margins: { top: 0.6, bottom: 0.6, left: 0.7, right: 0.6 } as any });
    return saveFile(name, Buffer.from(pdf), [{ name: 'PDF', extensions: ['pdf'] }]);
  } catch (e: any) { return { ok: false, error: 'Không tạo được PDF: ' + (e?.message || e) }; }
  finally { pw.destroy(); }
}

/* ---------- Khởi động ---------- */
async function boot() {
  log = new Logger(path.join(userData, 'logs'));
  const dbFile = path.join(userData, 'tro-ly-phap-luat.sqlite');
  const firstRun = !fs.existsSync(dbFile);
  const seedFile = res('seed', 'seed.sqlite');
  db = await Db.open(dbFile, path.join(__dirname, 'sql-wasm.wasm'), seedFile);
  if (firstRun) log.info(fs.existsSync(seedFile) ? `Nạp gói seed từ ${seedFile}` : 'Không có gói seed đi kèm');
  if (!firstRun) {
    try { if (await db.mergeSeedIfNewer(seedFile, path.join(__dirname, 'sql-wasm.wasm'))) log.info(`Nâng cấp: đã nạp dữ liệu mới từ gói seed ${db.meta('seed_da_nap')}`); }
    catch (e: any) { log.error('Không nạp được gói seed mới: ' + (e?.message || e)); }
  }
  db.setMeta('phien_ban_ung_dung', app.getVersion());
  rt = new Retrievers(db);
  setTimeout(() => { void refreshVectors(); }, 3000);
  log.info(`Khởi động v${app.getVersion()}: ${Q.dashboard(db).kpi.tong_vu_an} vụ án, ${Q.dashboard(db).kpi.tong_dieu_luat} điều luật`);
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { win?.show(); win?.focus(); });
  app.whenReady().then(async () => {
    const csp = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'none'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'";
    session.defaultSession.webRequest.onHeadersReceived((d, cb) => cb({ responseHeaders: { ...d.responseHeaders, 'Content-Security-Policy': [csp] } }));
    session.defaultSession.setPermissionRequestHandler((_w, _p, cb) => cb(false));
    await boot();
    ipc();
    createWindow();
    createTray();
    applyLoginItem(settings().khoi_dong_cung_windows);
    if (process.argv.includes('--hidden') && settings().chay_nen_khay) win?.hide();
    scheduleLoop();
  });
  app.on('before-quit', () => { quitting = true; try { db?.flushNow(); } catch { /* */ } });
  app.on('window-all-closed', () => { if (!settings().chay_nen_khay) app.quit(); });
}
