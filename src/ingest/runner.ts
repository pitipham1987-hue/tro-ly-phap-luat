// Điều phối một lần thu thập: chạy lần lượt các adapter, ghi kết quả tăng dần vào SQLite,
// ghi lịch sử lần chạy, bản ghi bị loại và lỗi. Thử lại tối đa 2 lần khi lỗi (không áp dụng khi mất mạng / bị chặn).
import type { Db } from '../main/db';
import type { NguonId, RunStat } from '../shared/types';
import { BlockedError, OfflineError, PoliteFetcher } from './http';
import type { Adapter, IngestContext } from './types';
import { anleAdapter } from './adapters/anle';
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
