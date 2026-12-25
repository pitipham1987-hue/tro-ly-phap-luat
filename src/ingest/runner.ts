// Điều phối một lần thu thập: chạy lần lượt các adapter, ghi kết quả tăng dần vào SQLite,
// ghi lịch sử lần chạy, bản ghi bị loại và lỗi. Thử lại tối đa 2 lần khi lỗi (không áp dụng khi mất mạng / bị chặn).
import type { Db } from '../main/db';
import type { NguonId, RunStat } from '../shared/types';
import { BlockedError, OfflineError, PoliteFetcher } from './http';
import type { Adapter, IncompleteCode, IngestContext, OldTarget } from './types';
import { key as vkey, lienKetTuNoiDung } from '../retrieval/validity';
import { anleAdapter } from './adapters/anle';
import { normSoHieu } from '../shared/text';
const normSoHieuVuAn = (s: string) => normSoHieu(s).toLowerCase();
import { congbobananAdapter } from './adapters/congbobanan';
import { vbplAdapter } from './adapters/vbpl';
import { vanbanchinhphuAdapter } from './adapters/vanbanchinhphu';

/** Thứ tự quan trọng: vụ án trước, văn bản sau (vbpl dựa vào trích dẫn trong vụ án). */
export const ADAPTERS: Adapter[] = [anleAdapter, congbobananAdapter, vbplAdapter, vanbanchinhphuAdapter];

export interface RunOptions {
  trigger: string;
  sources?: NguonId[];
  maxCases?: number;
  maxListPages?: number;
  full?: boolean;
  retries?: number;
  fetcher?: PoliteFetcher;
  log?: (m: string) => void;
  saveRaw?: (name: string, body: string) => void;
  onProgress?: (msg: string) => void;
  sleep?: (ms: number) => Promise<void>;
  ocr?: (bytes: Uint8Array, label?: string) => Promise<string>;
}

export interface RunSummary { offline: boolean; stats: RunStat[]; startedAt: string; finishedAt: string }

const tick = () => new Promise<void>((r) => setImmediate(r));

export async function runIngest(db: Db, opts: RunOptions): Promise<RunSummary> {
  const log = opts.log || (() => {});
  const fetcher = opts.fetcher || new PoliteFetcher({ log, sleep: opts.sleep });
  const startedAt = new Date().toISOString();
  const stats: RunStat[] = [];
  let offline = false;
  const retries = opts.retries ?? 2;

  for (const ad of ADAPTERS) {
    if (opts.sources && !opts.sources.includes(ad.id)) continue;
    const now = new Date().toISOString();
    db.run('INSERT INTO lan_chay (bat_dau, nguon, trang_thai, kich_hoat) VALUES (?,?,?,?)', [now, ad.id, 'dang_chay', opts.trigger]);
    const runId = db.lastId();
    const st: RunStat = { nguon: ad.id, moi: 0, cap_nhat: 0, bi_loai: 0, loi: '' };
    opts.onProgress?.(`Đang thu thập: ${ad.id}`);
    const ctx: IngestContext = {
      // Thử lại từng trang khi máy chủ lỗi tạm thời (5xx, quá thời gian); không thử lại khi bị chặn hoặc mất mạng.
      get: async (u) => {
        for (let a = 0; ; a++) {
          try { return await fetcher.get(u); } catch (e: any) {
            if (e instanceof BlockedError || e instanceof OfflineError || a >= 2 || !/HTTP 5\d\d|Quá thời gian|ECONNRESET|ERR_CONNECTION|ERR_TIMED_OUT|socket/i.test(String(e?.message))) throw e;
            log(`Thử lại ${u} sau lỗi: ${e.message}`);
            await (opts.sleep || ((ms: number) => new Promise((r) => setTimeout(r, ms))))(10000);
          }
        }
      },
      tryGet: async (u) => {
        try { return await ctx.get(u); } catch (e: any) {
          if (e instanceof BlockedError || e instanceof OfflineError) throw e;
          log(`Bỏ qua ${u}: ${e?.message || e}`); return null;
        }
      },
      emitVuAn: (r) => {
        if (!r.so_hieu) return ctx.reject(r.nguon_url || ad.base, 'Thiếu số hiệu');
        if (!r.nguon_url) return ctx.reject(ad.base, `Thiếu link nguồn (${r.so_hieu})`);
        const x = db.upsertVuAn(r, runId, new Date().toISOString());
        if (x === 'moi') st.moi++; else if (x === 'cap_nhat') st.cap_nhat++;
        if (r.truong_thieu.length) log(`${r.so_hieu}: thiếu trường ${r.truong_thieu.join(', ')}`);
      },
      emitVanBan: (r) => {
        if (!r.so_hieu) return ctx.reject(r.nguon_url || ad.base, 'Thiếu số hiệu văn bản');
        if (!r.nguon_url) return ctx.reject(ad.base, `Thiếu link nguồn (${r.so_hieu})`);
        const x = db.upsertVanBan(r, runId, new Date().toISOString());
        if (x === 'moi') st.moi++; else if (x === 'cap_nhat') st.cap_nhat++;
      },
      emitDieu: (r) => {
        if (!r.so_hieu_van_ban || !r.dieu) return ctx.reject(r.nguon_url || ad.base, 'Thiếu số hiệu văn bản hoặc số Điều');
        if (!r.nguon_url) return ctx.reject(ad.base, 'Thiếu link nguồn điều luật');
        const x = db.upsertDieu(r, runId, new Date().toISOString());
        if (x === 'moi') st.moi++; else if (x === 'cap_nhat') st.cap_nhat++;
      },
      mapLaw: (t, s) => db.mapLaw(t, s),
      markOld: (s, g) => db.markOld(s, g),
      oldTargets: () => oldTargets(db),
      incompleteCodes: () => incompleteCodes(db),
      mappedLaw: (t) => db.mappedLaw(t),
      ocr: opts.ocr ? async (b, label) => { try { return await opts.ocr!(b, label); } catch (e: any) { log(`OCR thất bại ${label || ''}: ${e?.message || e}`); return ''; } } : undefined,
      tryPost: async (u, form) => {
        try { return await fetcher.post(u, form); } catch (e: any) {
          if (e instanceof BlockedError || e instanceof OfflineError) throw e;
          log(`Bỏ qua biểu mẫu ${u}: ${e?.message || e}`); return null;
        }
      },
      reject: (url, ly_do) => {
        st.bi_loai++;
        db.run('INSERT INTO ban_ghi_loai (lan_chay_id, nguon, url, ly_do, thoi_gian) VALUES (?,?,?,?,?)', [runId, ad.id, url, ly_do, new Date().toISOString()]);
        log(`[loại] ${ad.id} ${url}: ${ly_do}`);
      },
      log: (m) => log(m),
      knownCase: (s, n) => db.knownCase(s, n),
      caseNeedsRefresh: (s, n) => n === 'anle' && !!db.get("SELECT 1 FROM vu_an WHERE so_hieu_chuan=? AND nguon='anle' AND loai_ban_ghi='an_le' AND coalesce(tom_tat,'') NOT LIKE '%Quy định của pháp luật liên quan đến án lệ:%'", [normSoHieuVuAn(s)]),
      citedLaws: () => db.citedLaws(),
      limits: { maxCases: opts.maxCases ?? 40, maxListPages: opts.maxListPages ?? 3, full: !!opts.full },
      saveRaw: opts.saveRaw,
    };
    let attempt = 0;
    for (;;) {
      try { await ad.run(ctx); st.loi = ''; break; } catch (e: any) {
        st.loi = e?.message || String(e);
        log(`Lỗi ${ad.id} (lần ${attempt + 1}): ${st.loi}`);
        if (e instanceof OfflineError) { offline = offline || ad.id === ADAPTERS[0].id; break; }
        if (e instanceof BlockedError) break;
        if (attempt++ >= retries) break;
        await (opts.sleep || ((ms: number) => new Promise((r) => setTimeout(r, ms))))(5000);
      }
      await tick();
    }
    db.run('UPDATE lan_chay SET ket_thuc=?, moi=?, cap_nhat=?, bi_loai=?, loi=?, trang_thai=? WHERE id=?',
      [new Date().toISOString(), st.moi, st.cap_nhat, st.bi_loai, st.loi, st.loi ? 'loi' : 'xong', runId]);
    stats.push(st);
  }
  const finishedAt = new Date().toISOString();
  if (stats.some((s) => !s.loi)) db.setMeta('cap_nhat_lan_cuoi', finishedAt);
  db.setMeta('chi_muc_can_xay_lai', '1');
  return { offline, stats, startedAt, finishedAt };
}

/** Văn bản cũ mà luật/bộ luật lớn trong kho (≥ 50 điều) ghi rõ trong điều "hiệu lực thi hành" là hết hiệu lực, do Quốc hội
 *  ban hành năm ≤ 2014, và kho chưa có nội dung (dưới 10 điều). Chỉ dựa vào câu chữ của văn bản mới; không đoán số hiệu. */
export function oldTargets(db: Db, max = 8): OldTarget[] {
  const vb = db.all('SELECT so_hieu, ten, ngay_ban_hanh, ngay_hieu_luc, tinh_trang_hieu_luc FROM van_ban') as any[];
  const dem = new Map(db.all('SELECT lower(so_hieu_van_ban) k, COUNT(*) n FROM dieu_luat GROUP BY lower(so_hieu_van_ban)').map((r) => [String(r.k), Number(r.n)]));
  const dieu = db.all("SELECT so_hieu_van_ban, dieu, tieu_de, noi_dung FROM dieu_luat WHERE tieu_de LIKE '%hiệu lực%' OR tieu_de LIKE '%thi hành%' OR tieu_de LIKE '%chuyển tiếp%'") as any[];
  const ten = new Map(vb.map((v) => [vkey(v.so_hieu), v.ten]));
  // Đã thử trong 30 ngày qua mà không lấy được (bị loại): không tải và nhận dạng chữ lại mỗi lần cập nhật.
  const tu = new Date(Date.now() - 30 * 86400000).toISOString();
  // Bản 1.5.2 đọc thêm Word 97-2003, RTF và phông TCVN3: lần loại do tách được ít điều của bản trước (không ghi các tệp đã thử)
  // được thử lại; lần loại chỉ vì tải tệp lỗi cũng được thử lại.
  const daThu = new Set(db.all("SELECT ly_do FROM ban_ghi_loai WHERE ly_do LIKE 'Phiên bản cũ %' AND (ly_do NOT LIKE '%điều từ tệp đính kèm%' OR ly_do LIKE '%không đưa vào kho (%') AND ly_do NOT LIKE '%không tải được%' AND thoi_gian >= ?", [tu]).map((r) => vkey(String(r.ly_do).replace(/^Phiên bản cũ\s+(\S+?):.*$/u, '$1'))));
  const out: OldTarget[] = [];
  for (const l of lienKetTuNoiDung(dieu, vb)) {
    if (l.loai !== 'thay_the' || !/\/QH\d+$/i.test(l.cu)) continue;
    const nam = Number(l.cu.split('/')[1]); if (!(nam >= 1980 && nam <= 2014)) continue;
    if ((dem.get(vkey(l.moi)) || 0) < 50 || (dem.get(vkey(l.cu)) || 0) >= 10) continue;
    if (daThu.has(vkey(l.cu)) || out.some((x) => vkey(x.so_hieu) === vkey(l.cu))) continue;
    out.push({ so_hieu: l.cu, thay_bang: l.moi, ten_moi: String(ten.get(vkey(l.moi)) || ''), can_cu: l.can_cu });
  }
  return out.sort((a, b) => (dem.get(vkey(b.thay_bang)) || 0) - (dem.get(vkey(a.thay_bang)) || 0)).slice(0, max);
}

/** Bản 1.6.0: bộ luật trong kho lấy từ vanban.chinhphu.vn mà chưa đủ điều. Dấu hiệu dựa vào chính dữ liệu đã có:
 *  - không có điều "Hiệu lực thi hành" / "Điều khoản thi hành" (điều cuối của mọi bộ luật), hoặc
 *  - thiếu từ 5% số điều trong dãy 1..số điều lớn nhất.
 *  Ví dụ Bộ luật Dân sự 91/2015/QH13: toàn văn trên cổng gồm 2 tệp ảnh quét, bản trước chỉ đọc tệp đầu (Điều 1–365). */
export function incompleteCodes(db: Db): IncompleteCode[] {
  const out: IncompleteCode[] = [];
  const vb = db.all("SELECT so_hieu, ten, nguon_url FROM van_ban WHERE nguon='vanbanchinhphu' AND lower(ten) LIKE 'bộ luật%'") as any[];
  // Đã thử trong 30 ngày mà không tách thêm được điều nào: không tải lại (tệp lớn, có khi phải nhận dạng chữ).
  const tu = new Date(Date.now() - 30 * 86400000).toISOString();
  const daThu = new Set(db.all("SELECT ly_do FROM ban_ghi_loai WHERE ly_do LIKE 'Bổ sung điều %' AND thoi_gian >= ?", [tu]).map((r) => vkey(String(r.ly_do).replace(/^Bổ sung điều\s+(\S+?):.*$/u, '$1'))));
  for (const v of vb) {
    if (daThu.has(vkey(v.so_hieu))) continue;
    const rows = db.all("SELECT dieu, tieu_de FROM dieu_luat WHERE lower(so_hieu_van_ban)=lower(?) AND nguon='vanbanchinhphu'", [v.so_hieu]) as any[];
    if (rows.length < 50) continue; // chưa lấy trọn (luồng khác lo), không phải bộ luật bị cắt
    const co = [...new Set(rows.map((r) => Number(String(r.dieu).replace(/^Điều\s+/u, '').match(/^\d+/)?.[0] || NaN)).filter((n) => n > 0))].sort((a, b) => a - b);
    const max = co[co.length - 1] || 0;
    const coHieuLuc = rows.some((r) => /hiệu lực thi hành|điều khoản thi hành/iu.test(String(r.tieu_de || '')));
    const thieu = max - co.length;
    if (coHieuLuc && thieu < max * 0.05) continue;
    out.push({ so_hieu: v.so_hieu, ten: v.ten, nguon_url: v.nguon_url, co,
      ly_do: [coHieuLuc ? '' : `chưa có điều "Hiệu lực thi hành" (điều lớn nhất trong kho: Điều ${max})`, thieu >= max * 0.05 ? `thiếu ${thieu}/${max} điều` : ''].filter(Boolean).join(', ') });
  }
  return out;
}
