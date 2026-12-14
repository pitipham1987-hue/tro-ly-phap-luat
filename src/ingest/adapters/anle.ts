// Adapter án lệ: https://anle.toaan.gov.vn — danh sách án lệ đã công bố -> trang chi tiết -> bóc tách.
import { htmlToText } from '../../shared/text';
import { capXetXuFromText, loaiAnFromText, parseVnDate } from '../normalize';
import { labelBlock, splitSections } from '../sections';
import type { Adapter, IngestContext } from '../types';
import { finishCase, firstSentences, links } from './common';

export const ANLE_BASE = 'https://anle.toaan.gov.vn';
/** Trang danh sách án lệ (có phân trang). Sửa tại đây nếu cổng đổi đường dẫn. */
export const ANLE_LIST_URLS = [
  `${ANLE_BASE}/webcenter/portal/anle/anle`,
  `${ANLE_BASE}/webcenter/portal/anle/home`,
];
const DETAIL_RE = /chitietanle\?dDocName=|\/anle\/chi-?tiet|dDocName=TAND/i;
const PAGE_RE = /selectedPage=\d+|[?&]page=\d+/i;

export function parseAnLe(html: string, url: string) {
  const text = htmlToText(html);
  const soM = text.match(/Án lệ số\s*(\d{1,3}\s*\/\s*\d{4}\s*\/\s*AL)/i);
  const so_hieu = soM ? 'Án lệ số ' + soM[1].replace(/\s+/g, '') : '';
  const veM = text.match(/\n\s*(Về\s+(?:việc|vụ án|vụ việc|tranh chấp|tội|yêu cầu)[^\n]{3,250})/u);
  const nguonAL = labelBlock(text, /Nguồn án lệ\s*[:：]?/iu, [/Vị trí nội dung án lệ/iu, /Khái quát nội dung/iu, /\n\n/], 800);
  const khaiQuat = labelBlock(text, /Khái quát nội dung của án lệ\s*[:：]?/iu, [/Quy định của pháp luật liên quan/iu, /Từ khóa của án lệ/iu, /NỘI DUNG VỤ ÁN/u], 3000);
  const phapLuat = labelBlock(text, /Quy định của pháp luật liên quan đến án lệ\s*[:：]?/iu, [/Từ khóa của án lệ/iu, /NỘI DUNG VỤ ÁN/u], 2000);
  const noiDung = labelBlock(text, /Nội dung án lệ\s*[:：]/iu, [/NỘI DUNG VỤ ÁN/u, /NỘI DUNG VỤ VIỆC/u, /\n(?:Nguồn án lệ|Vị trí nội dung)/iu], 5000);
  const sec = splitSections(text);
  const toaM = nguonAL.match(/của\s+((?:Hội đồng Thẩm phán|Tòa án nhân dân|Toà án nhân dân|Ủy ban Thẩm phán)[^,;.\n]{3,150}?)(?=\s+về\s|[,;.]|$)/u);
  const ngay = parseVnDate(nguonAL.replace(/(\d{1,2})-(\d{1,2})-(\d{4})/g, '$1/$2/$3'));
  const loaiNguon = loaiAnFromText((veM?.[1] || '') + ' ' + nguonAL);
  return finishCase({
    so_hieu,
    loai_ban_ghi: 'an_le',
    ten: (soM ? so_hieu + ' ' : '') + (veM?.[1]?.trim() || ''),
    loai_an: loaiNguon,
    cap_xet_xu: capXetXuFromText(nguonAL),
    toa_an: toaM ? toaM[1].trim() : '',
    nam: ngay ? +ngay.slice(0, 4) : null,
    ngay,
    ket_qua: firstSentences(sec.quyet_dinh || '', 500),
    tom_tat: khaiQuat,
    noi_dung_an_le: noiDung,
    nhan_dinh: sec.nhan_dinh || '',
    phap_luat_lien_quan: phapLuat,
    nguon: 'anle',
    nguon_url: url,
  });
}

export const anleAdapter: Adapter = {
  id: 'anle', base: ANLE_BASE, kind: 'vu_an',
  async run(ctx: IngestContext) {
    const detail = new Map<string, string>();
    const queue = [...ANLE_LIST_URLS]; const seen = new Set<string>();
    while (queue.length && seen.size < ctx.limits.maxListPages) {
      const u = queue.shift()!; if (seen.has(u)) continue; seen.add(u);
      const res = await ctx.tryGet(u); if (!res) continue;
      ctx.saveRaw?.(`anle-list-${seen.size}.html`, res.text);
      for (const l of links(res.text, res.url, DETAIL_RE)) if (!detail.has(l.url)) detail.set(l.url, l.text);
      for (const l of links(res.text, res.url, PAGE_RE)) if (!seen.has(l.url) && l.url.startsWith(ANLE_BASE)) queue.push(l.url);
    }
    ctx.log(`anle: tìm thấy ${detail.size} liên kết chi tiết`);
    let n = 0;
    for (const [url, label] of detail) {
      if (n >= ctx.limits.maxCases) break;
      const soLabel = label.match(/Án lệ số\s*(\d{1,3}\/\d{4}\/AL)/i);
      if (!ctx.limits.full && soLabel && ctx.knownCase('Án lệ số ' + soLabel[1], 'anle')) continue;
      const res = await ctx.tryGet(url); if (!res) continue;
      if (n < 3) ctx.saveRaw?.(`anle-detail-${n + 1}.html`, res.text);
      const rec = parseAnLe(res.text, res.url || url);
      if (!rec.so_hieu) { ctx.reject(url, 'Thiếu số hiệu án lệ'); continue; }
      ctx.emitVuAn(rec); n++;
    }
  },
};
