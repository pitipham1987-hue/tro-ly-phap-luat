// Adapter bản án đã công bố: https://congbobanan.toaan.gov.vn
import { htmlToText } from '../../shared/text';
import { capXetXuFromText, loaiAnFromText, parseVnDate } from '../normalize';
import { labelBlock, labelValue, splitSections } from '../sections';
import type { Adapter, IngestContext } from '../types';
import { finishCase, ketQuaFrom, links } from './common';
import { pdfToText } from '../pdf';

export const CBBA_BASE = 'https://congbobanan.toaan.gov.vn';
/** Trang danh sách bản án mới công bố. Sửa tại đây nếu cổng đổi đường dẫn. */
export const CBBA_LIST_URLS = [
  `${CBBA_BASE}/0tat1cvn/ban-an-quyet-dinh`,
  `${CBBA_BASE}/`,
];
const DETAIL_RE = /\/2ta\d+t1cvn\/chi-tiet-ban-an$/i;
const PAGE_RE = /[?&](?:page|p|trang)=\d+/i;

/** Đường dẫn tệp toàn văn (PDF) của bản án: lấy từ khung xem PDF trên trang, nếu không có thì theo mã bản án. */
export function banAnPdfUrl(html: string, url: string): string {
  const f = String(html).match(/viewer\.html\?file=([^"'&\s]+)/i)?.[1];
  if (f) { try { return new URL(decodeURIComponent(f), url).toString(); } catch { /* bỏ qua */ } }
  const id = url.match(/\/2ta(\d+)t1cvn\//)?.[1];
  return id ? `${CBBA_BASE}/3ta${id}t1cvn/` : '';
}

export function parseBanAn(html: string, url: string, fullText = '') {
  const text = htmlToText(html);
  const full = fullText.replace(/\r/g, '');
  const soM = text.match(/(?:Bản án|Quyết định)\s*(?:số)?\s*[:：]?\s*(\d{1,5}\s*\/\s*\d{4}\s*\/\s*[A-ZĐ]{1,6}(?:\s*-\s*[A-ZĐ]{1,4})?)/u);
  const isQuyetDinh = soM ? /^Quyết định/i.test(soM[0]) : false;
  let so_hieu = soM ? `${isQuyetDinh ? 'Quyết định' : 'Bản án'} số ${soM[1].replace(/\s+/g, '')}` : '';
  // Bản công bố kiểu mới chỉ ghi số thứ tự và ngày (vd "Bản án số: 289 ngày 27/10/2026"); giữ nguyên như bản công bố, kèm tên tòa để không trùng giữa các tòa.
  const soMoi = soM ? null : text.match(/(Bản án|Quyết định)\s*(?:số)?\s*[:：]\s*(\d{1,6})\s+ngày\s+(\d{1,2}\/\d{1,2}\/\d{4})/u);
  if (soMoi) {
    const toaCb = labelValue(text, ['Tòa án xét xử', 'Toà án xét xử']);
    if (toaCb) so_hieu = `${soMoi[1]} số ${soMoi[2]} ngày ${soMoi[3]} của ${toaCb}`;
  }
  const ten = labelValue(text, ['Tên bản án', 'Tên quyết định']) || (text.match(/\n\s*(Về\s+[^\n]{3,200}|[^\n]{0,80}tranh chấp[^\n]{3,160})/u)?.[1] || '');
  const loai = labelValue(text, ['Loại vụ/việc', 'Loại vụ việc', 'Loại án']);
  const cap = labelValue(text, ['Cấp xét xử']);
  const toa = labelValue(text, ['Tòa án xét xử', 'Toà án xét xử', 'Tòa án']);
  const ngay = parseVnDate(labelValue(text, ['Ngày tuyên án', 'Ngày ban hành', 'Ngày']) || (soM ? text.slice(soM.index!, soM.index! + 120) : ''));
  const thongTin = labelBlock(text, /Thông tin về vụ\/?\s*việc\s*[:：]?/iu, [/\n(?:Lý do|Biểu quyết|Đính chính|Tải bản án|Xem bản án|Bản án cùng)/iu], 3000);
  const sec = splitSections(full || text);
  const anLe = labelValue(text, ['Áp dụng án lệ']);
  return finishCase({
    so_hieu,
    loai_ban_ghi: 'ban_an',
    ten: ten.trim(),
    loai_an: loaiAnFromText(loai) || loai,
    cap_xet_xu: capXetXuFromText(cap) || cap,
    toa_an: toa.replace(/\s+(Cấp|Loại|Ngày|Áp dụng)\b.*$/u, '').trim(),
    nam: ngay ? +ngay.slice(0, 4) : (so_hieu.match(/\/(\d{4})\//) ? +so_hieu.match(/\/(\d{4})\//)![1] : null),
    ngay,
    ket_qua: ketQuaFrom(sec.quyet_dinh || ''),
    tom_tat: thongTin,
    noi_dung_an_le: /có/i.test(anLe) ? 'Áp dụng án lệ: ' + anLe : '',
    nhan_dinh: sec.nhan_dinh || '',
    phap_luat_lien_quan: [thongTin, sec.quyet_dinh || ''].join('\n'),
    nguon: 'congbobanan',
    nguon_url: url,
  });
}

export const congbobananAdapter: Adapter = {
  id: 'congbobanan', base: CBBA_BASE, kind: 'vu_an',
  async run(ctx: IngestContext) {
    const detail = new Map<string, string>();
    const queue = [...CBBA_LIST_URLS]; const seen = new Set<string>();
    while (queue.length && seen.size < ctx.limits.maxListPages) {
      const u = queue.shift()!; if (seen.has(u)) continue; seen.add(u);
      const res = await ctx.tryGet(u); if (!res) continue;
      ctx.saveRaw?.(`cbba-list-${seen.size}.html`, res.text);
      for (const l of links(res.text, res.url, DETAIL_RE)) if (!detail.has(l.url)) detail.set(l.url, l.text);
      for (const l of links(res.text, res.url, PAGE_RE)) if (!seen.has(l.url) && l.url.startsWith(CBBA_BASE)) queue.push(l.url);
    }
    ctx.log(`congbobanan: tìm thấy ${detail.size} liên kết chi tiết`);
    let n = 0; let civil = 0; let criminal = 0;
    const half = Math.ceil(ctx.limits.maxCases / 2);
    const queue2 = [...detail.keys()]; const done = new Set<string>();
    while (queue2.length && n < ctx.limits.maxCases && done.size < ctx.limits.maxCases * 4) {
      const url = queue2.shift()!; if (done.has(url)) continue; done.add(url);
      const res = await ctx.tryGet(url); if (!res) continue;
      if (n < 3) ctx.saveRaw?.(`cbba-detail-${n + 1}.html`, res.text);
      // Trang chi tiết liệt kê bản án cùng quan hệ pháp luật: dùng để mở rộng danh sách.
      for (const l of links(res.text, res.url, DETAIL_RE)) if (!done.has(l.url)) queue2.push(l.url);
      const meta = parseBanAn(res.text, res.url || url);
      if (!meta.so_hieu) { ctx.reject(url, 'Thiếu số hiệu bản án'); continue; }
      if (meta.nhom === 'khac') { ctx.reject(url, `Ngoài phạm vi dân sự/hình sự (${meta.loai_an || 'không rõ loại'})`); continue; }
      if (meta.nhom === 'dan_su' && civil >= half) continue;
      if (meta.nhom === 'hinh_su' && criminal >= half) continue;
      if (!ctx.limits.full && ctx.knownCase(meta.so_hieu, 'congbobanan')) continue;
      let full = '';
      const pdfUrl = banAnPdfUrl(res.text, res.url || url);
      if (pdfUrl) {
        const pdf = await ctx.tryGet(pdfUrl);
        if (pdf?.bytes) { try { full = await pdfToText(pdf.bytes); } catch (e: any) { ctx.log(`congbobanan: không đọc được PDF ${pdfUrl}: ${e?.message || e}`); } }
      }
      const rec = full ? parseBanAn(res.text, res.url || url, full) : meta;
      if (!full) rec.truong_thieu.push('Toàn văn (không bóc được chữ từ PDF)');
      ctx.emitVuAn(rec); n++;
      if (rec.nhom === 'dan_su') civil++; else criminal++;
    }
  },
};
