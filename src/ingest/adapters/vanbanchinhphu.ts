// Adapter Hệ thống văn bản Chính phủ: https://vanban.chinhphu.vn — theo dõi Luật, Bộ luật, Pháp lệnh mới.
import { htmlToText, normSoHieu } from '../../shared/text';
import type { Adapter, IngestContext } from '../types';

export const VBCP_BASE = 'https://vanban.chinhphu.vn';
/** typegroupid=3: Luật, Pháp lệnh (theo phân loại của cổng). */
export const VBCP_LIST_URLS = [`${VBCP_BASE}/he-thong-van-ban?classid=1&mode=1&typegroupid=3`];

export function parseListing(html: string) {
  const rows: { docid: string; so_hieu: string; ngay: string; trich_yeu: string; url: string }[] = [];
  for (const tr of String(html).split(/<tr[\s>]/i).slice(1)) {
    const ls = [...tr.matchAll(/<a\b[^>]*href\s*=\s*["']([^"']*docid=(\d+)[^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi)];
    if (!ls.length) continue;
    const d = tr.match(/\b(\d{2})\/(\d{2})\/(\d{4})\b/);
    // Ô số hiệu có khi dính liền ngày ban hành ("64/2026/L-CTN03/12/2026"): tách phần số hiệu.
    const raw = htmlToText(ls[0][3]).replace(/\s+/g, ' ').trim();
    const so = normSoHieu(raw.match(/^(\d+\/\d{4}\/[A-ZĐa-zđ0-9-]+?)(?=\s*\d{1,2}\/\d{1,2}\/\d{4}|\s|$)/u)?.[1] || raw);
    const ty = htmlToText(ls.length > 1 ? ls[ls.length - 1][3] : '');
    if (!so || !/\d/.test(so)) continue;
    rows.push({ docid: ls[0][2], so_hieu: so, ngay: d ? `${d[3]}-${d[2]}-${d[1]}` : '', trich_yeu: ty, url: `${VBCP_BASE}/?pageid=27160&docid=${ls[0][2]}` });
  }
  return rows;
}

export const vanbanchinhphuAdapter: Adapter = {
  id: 'vanbanchinhphu', base: VBCP_BASE, kind: 'van_ban',
  async run(ctx: IngestContext) {
    for (const u of VBCP_LIST_URLS) {
      const res = await ctx.get(u);
      ctx.saveRaw?.('vbcp-list.html', res.text);
      for (const r of parseListing(res.text)) {
        if (!r.url) { ctx.reject(u, 'Thiếu link nguồn'); continue; }
        const loai = /^Bộ luật/i.test(r.trich_yeu) ? 'Bộ luật' : /^Luật/i.test(r.trich_yeu) ? 'Luật' : /^Pháp lệnh/i.test(r.trich_yeu) ? 'Pháp lệnh' : '';
        ctx.emitVanBan({
          so_hieu: r.so_hieu, ten: r.trich_yeu, loai, co_quan: /UBTVQH/.test(r.so_hieu) ? 'Ủy ban Thường vụ Quốc hội' : /QH\d+/.test(r.so_hieu) ? 'Quốc hội' : '',
          ngay_ban_hanh: r.ngay, ngay_hieu_luc: '', tinh_trang_hieu_luc: '', nguon: 'vanbanchinhphu', nguon_url: r.url,
          noi_dung_trich: r.trich_yeu, truong_thieu: ['Tình trạng hiệu lực', 'Ngày hiệu lực'],
        });
      }
    }
  },
};
