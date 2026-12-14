// Adapter án lệ: https://anle.toaan.gov.vn — danh sách án lệ đã công bố -> trang chi tiết -> bóc tách.
import { htmlToText } from '../../shared/text';
import { capXetXuFromText, loaiAnFromText, parseVnDate } from '../normalize';
import { labelBlock, labelValue, splitSections } from '../sections';
import { pdfToText } from '../pdf';
import type { Adapter, IngestContext } from '../types';
import { finishCase, ketQuaFrom, links } from './common';

export const ANLE_BASE = 'https://anle.toaan.gov.vn';
/** Trang danh sách án lệ (có phân trang). Sửa tại đây nếu cổng đổi đường dẫn. */
/** Danh sách án lệ theo trạng thái: 1 = đang có hiệu lực, 2 = chưa có hiệu lực, 3 = bị bãi bỏ (có phân trang selectedPage). */
export const ANLE_LIST_URLS = [1, 2, 3].map((h) => `${ANLE_BASE}/webcenter/portal/anle/anle?selectedPage=0&docType=AnLe&mucHienThi=9009&hieuLuc=${h}`);
/** Trang chi tiết án lệ (không lấy các thẻ phụ &Tab=...). */
const DETAIL_RE = /\/anle\/chitietanle\?dDocName=[A-Z0-9]+$/i;
const PAGE_RE = /[?&]selectedPage=\d+.*docType=AnLe/i;
/** Toàn văn án lệ (PDF) theo mã tài liệu. */
export const anlePdfUrl = (doc: string) => `${ANLE_BASE}/webcenter/ShowProperty?nodeId=/UCMServer/${doc}`;

/** Thuộc tính án lệ trên trang chi tiết (HTML). */
export function parseAnLeMeta(html: string) {
  const all = htmlToText(html);
  // Chỉ đọc khối thuộc tính (bắt đầu từ nhãn "Số án lệ"), tránh trùng nhãn ở thanh menu ("Lĩnh vực"...).
  const i = all.search(/\n\s*Số án lệ\s*\n/u);
  const t = i >= 0 ? all.slice(i) : '';
  const v = (l: string) => (t ? labelValue(t, [l]).trim() : '');
  return {
    so: (v('Số án lệ').match(/\d{1,3}\/\d{4}\/AL/i)?.[0] || '').toUpperCase(),
    ten: v('Tên án lệ'), ngay_thong_qua: parseVnDate(v('Ngày thông qua')), ngay_cong_bo: parseVnDate(v('Ngày công bố')),
    qd_cong_bo: v('Quyết định công bố'), ngay_ap_dung: v('Ngày áp dụng'), nguon: v('Nguồn án lệ'),
    trang_thai: v('Trạng thái'), linh_vuc: v('Lĩnh vực'),
  };
}

/** Bóc tách án lệ từ thuộc tính trang chi tiết và toàn văn (chữ bóc từ PDF; rỗng nếu PDF là ảnh quét). */
export function parseAnLe(html: string, url: string, fullText = '') {
  const meta = parseAnLeMeta(html);
  const text = fullText ? fullText : htmlToText(html);
  const soM = text.match(/Án lệ số\s*(\d{1,3}\s*\/\s*\d{4}\s*\/\s*AL)/i);
  const so_hieu = meta.so ? 'Án lệ số ' + meta.so : soM ? 'Án lệ số ' + soM[1].replace(/\s+/g, '') : '';
  const veM = text.match(/\n\s*(Về\s+(?:việc|vụ án|vụ việc|tranh chấp|tội|yêu cầu)[^\n]{3,250})/u);
  const nguonAL = meta.nguon || labelBlock(text, /Nguồn án lệ\s*[:：]?/iu, [/Vị trí nội dung án lệ/iu, /Khái quát nội dung/iu, /\n\n/], 800);
  const khaiQuat = labelBlock(text, /Khái quát nội dung của án lệ\s*[:：]?/iu, [/Quy định của pháp luật liên quan/iu, /Từ khóa của án lệ/iu, /NỘI DUNG VỤ ÁN/u], 3000);
  const phapLuat = labelBlock(text, /Quy định của pháp luật liên quan đến án lệ\s*[:：]?/iu, [/Từ khóa của án lệ/iu, /NỘI DUNG VỤ ÁN/u], 2000);
  const noiDung = labelBlock(text, /Nội dung án lệ\s*[:：]/iu, [/NỘI DUNG VỤ ÁN/u, /NỘI DUNG VỤ VIỆC/u, /\n\s*(?:NHẬN ĐỊNH|QUYẾT ĐỊNH)/u, /\n(?:Nguồn án lệ|Vị trí nội dung)/iu], 5000);
  const sec = splitSections(text);
  const toaM = nguonAL.match(/của\s+((?:Hội đồng Thẩm phán|Tòa án nhân dân|Toà án nhân dân|Ủy ban Thẩm phán|TAND|Tòa)[^,;.\n]{2,150}?)(?=\s+về\s|[,;.]|$)/u);
  const loaiNguon = loaiAnFromText(meta.linh_vuc) || loaiAnFromText((veM?.[1] || '') + ' ' + nguonAL);
  const ngayNguon = parseVnDate(nguonAL.replace(/(\d{1,2})-(\d{1,2})-(\d{4})/g, '$1/$2/$3'));
  const ngay = meta.ngay_thong_qua || ngayNguon;
  const thuocTinh = [meta.nguon && `Nguồn án lệ: ${meta.nguon}`, meta.ngay_ap_dung && `Ngày áp dụng: ${meta.ngay_ap_dung}`,
    meta.trang_thai && `Trạng thái: ${meta.trang_thai}`, meta.qd_cong_bo && `Quyết định công bố: ${meta.qd_cong_bo}`].filter(Boolean).join('\n');
  return finishCase({
    so_hieu,
    loai_ban_ghi: 'an_le',
    ten: so_hieu ? `${so_hieu} ${meta.ten || veM?.[1]?.trim() || ''}`.trim() : '',
    loai_an: loaiNguon,
    cap_xet_xu: capXetXuFromText(nguonAL),
    toa_an: toaM ? toaM[1].trim() : '',
    nam: ngay ? +ngay.slice(0, 4) : (so_hieu.match(/\/(\d{4})\//) ? +so_hieu.match(/\/(\d{4})\//)![1] : null),
    ngay,
    ket_qua: ketQuaFrom(sec.quyet_dinh || ''),
    tom_tat: [khaiQuat, thuocTinh].filter(Boolean).join('\n'),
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
    const maxPages = Math.max(ctx.limits.maxListPages * 4, 3);
    while (queue.length && seen.size < maxPages) {
      const u = queue.shift()!; if (seen.has(u)) continue; seen.add(u);
      const res = await ctx.tryGet(u); if (!res) continue;
      ctx.saveRaw?.(`anle-list-${seen.size}.html`, res.text);
      for (const l of links(res.text, res.url, DETAIL_RE)) { const k = l.url.replace(/^http:/, 'https:'); if (!detail.has(k)) detail.set(k, l.text); }
      for (const l of links(res.text, res.url, PAGE_RE)) { const k = l.url.replace(/^http:/, 'https:'); if (!seen.has(k) && k.startsWith(ANLE_BASE)) queue.push(k); }
    }
    ctx.log(`anle: tìm thấy ${detail.size} án lệ`);
    // Lấy hết án lệ (gói seed: án lệ trước, bản án sau); chế độ thăm dò giới hạn theo maxCases.
    const cap = ctx.limits.maxCases >= 20 ? 500 : ctx.limits.maxCases;
    let n = 0;
    for (const [url, label] of detail) {
      if (n >= cap) break;
      const soLabel = label.match(/\d{1,3}\/\d{4}\/AL/i);
      if (!ctx.limits.full && soLabel && ctx.knownCase('Án lệ số ' + soLabel[0].toUpperCase(), 'anle')) continue;
      const res = await ctx.tryGet(url); if (!res) continue;
      if (n < 3) ctx.saveRaw?.(`anle-detail-${n + 1}.html`, res.text);
      const doc = url.match(/dDocName=([A-Z0-9]+)/i)?.[1] || '';
      let full = '';
      if (doc) {
        const pdf = await ctx.tryGet(anlePdfUrl(doc));
        if (pdf?.bytes) {
          try { full = await pdfToText(pdf.bytes); } catch (e: any) { ctx.log(`anle: không đọc được PDF ${doc}: ${e?.message || e}`); }
        }
      }
      const rec = parseAnLe(res.text, url, full);
      if (!rec.so_hieu) { ctx.reject(url, 'Thiếu số hiệu án lệ'); continue; }
      if (!full) rec.truong_thieu.push('Nội dung án lệ (toàn văn PDF là ảnh quét, không bóc được chữ)');
      ctx.emitVuAn(rec); n++;
    }
  },
};
