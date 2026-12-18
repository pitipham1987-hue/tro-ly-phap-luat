// Tiến trình chính Electron: cửa sổ, khay hệ thống, lịch cập nhật, IPC, cơ sở dữ liệu, agent.
import { app, net, BrowserWindow, ipcMain, Menu, nativeImage, session, shell, Tray } from 'electron';
import dns from 'node:dns/promises';
import fs from 'node:fs';
import path from 'node:path';
import { answerStream } from '../agent/agent';
import { makeLlm, type LlmConfig, type LlmProvider } from '../agent/llm';
import { runIngest } from '../ingest/runner';
import { PoliteFetcher } from '../ingest/http';
import { createOcr, findOcrLangDir } from '../ingest/ocr';
import { Retrievers } from '../retrieval/retrievers';
import { createEmbedder, ensureVectors, findEmbedDir, type Embedder } from '../retrieval/embed';
import { DomainGate } from '../retrieval/domain';
import type { PhamVi } from '../shared/types';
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
  setInterval(check, 60 * 1000);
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
  h('laws:list', (q) => Q.listLaws(db, q));
  h('laws:get', (id) => Q.lawDetail(db, Number(id)));
  h('runs:get', () => ({ ...Q.runs(db), running: !!ingesting }));
  h('ingest:run', () => { startIngest('nguoi_dung'); return true; });
  h('shell:open', (url) => openExternal(String(url)));
  h('settings:get', () => ({ ...settings(), co_api_key: hasApiKey(settings().llm_provider) }));
  h('settings:set', (p: Record<string, unknown>) => {
    const allowed = ['gio_cap_nhat', 'chay_nen_khay', 'khoi_dong_cung_windows', 'llm_provider', 'llm_model', 'llm_base_url', 'giao_dien'];
    for (const [k, v] of Object.entries(p || {})) {
      if (!allowed.includes(k)) continue;
      if (k === 'gio_cap_nhat' && !/^([01]\d|2[0-3]):[0-5]\d$/.test(String(v))) continue;
      db.setSetting(k, typeof v === 'boolean' ? (v ? '1' : '0') : String(v));
      if (k === 'khoi_dong_cung_windows') applyLoginItem(!!v);
    }
    return settings();
  });
  h('settings:setApiKey', (provider: string, key: string) => {
    try { setApiKey(String(provider), String(key || '')); return { ok: true, co_api_key: hasApiKey(String(provider)) }; }
    catch (e: any) { return { ok: false, error: 'Không lưu được vào Windows Credential Manager: ' + (e?.message || e) }; }
  });
  h('conv:list', (q?: string) => db.all(q ? 'SELECT * FROM hoi_thoai WHERE tieu_de LIKE ? ORDER BY cap_nhat_luc DESC' : 'SELECT * FROM hoi_thoai ORDER BY cap_nhat_luc DESC LIMIT 200', q ? [`%${q}%`] : []));
  h('conv:get', (id) => ({ conv: db.get('SELECT * FROM hoi_thoai WHERE id=?', [Number(id)]), messages: db.all('SELECT * FROM tin_nhan WHERE hoi_thoai_id=? ORDER BY id', [Number(id)]).map((m) => ({ ...m, du_lieu: m.du_lieu ? JSON.parse(m.du_lieu) : null })) }));
  h('conv:delete', (id) => { db.run('DELETE FROM tin_nhan WHERE hoi_thoai_id=?', [Number(id)]); db.run('DELETE FROM hoi_thoai WHERE id=?', [Number(id)]); return true; });
  h('suggestions:get', () => (suggestionsCache ||= buildSuggestions(db, rt)));
  h('chat:ask', async (reqId: string, convId: number | null, question: string, scope: PhamVi) => {
    question = String(question || '').trim().slice(0, 2000);
    if (!question) return null;
    const sc: PhamVi = ['tat_ca', 'dan_su', 'hinh_su'].includes(scope) ? scope : 'tat_ca';
    const now = new Date().toISOString();
    let cid = Number(convId) || 0;
    if (!cid) { db.run('INSERT INTO hoi_thoai (tieu_de, pham_vi, tao_luc, cap_nhat_luc) VALUES (?,?,?,?)', [question.slice(0, 80), sc, now, now]); cid = db.lastId(); }
    db.run('INSERT INTO tin_nhan (hoi_thoai_id, vai_tro, noi_dung, tao_luc) VALUES (?,?,?,?)', [cid, 'nguoi_dung', question, now]);
    const s = settings();
    const cfg: LlmConfig = { provider: s.llm_provider, model: s.llm_model, baseUrl: s.llm_base_url };
    const llm = cfg.provider !== 'none' && (await online()) ? makeLlm(cfg, getApiKey(cfg.provider)) : null;
    let answer: any = null;
    let qv: Float32Array | null = null; let dom = null;
    try {
      const emb = await embedder();
      if (emb && rt.hasVectors) { qv = (await emb.embed([question], 'query'))[0]; dom = (await domainGate())?.score(qv) ?? null; }
    } catch (e: any) { log.warn('Tìm theo nghĩa lỗi, dùng từ khóa: ' + (e?.message || e)); qv = null; dom = null; }
    for await (const ev of answerStream(rt, question, sc, llm, qv, dom)) {
      if (ev.delta) { send('chat:delta', { reqId, delta: ev.delta }); await new Promise((r) => setTimeout(r, 8)); }
      if (ev.done) answer = ev.done;
    }
    db.run('INSERT INTO tin_nhan (hoi_thoai_id, vai_tro, noi_dung, du_lieu, tao_luc) VALUES (?,?,?,?,?)', [cid, 'tro_ly', answer.markdown, JSON.stringify(answer), new Date().toISOString()]);
    db.run('UPDATE hoi_thoai SET cap_nhat_luc=?, pham_vi=? WHERE id=?', [new Date().toISOString(), sc, cid]);
    send('chat:done', { reqId, convId: cid, answer });
    return { convId: cid };
  });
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
