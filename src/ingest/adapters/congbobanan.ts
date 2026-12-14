// Adapter bản án đã công bố: https://congbobanan.toaan.gov.vn
import { htmlToText } from '../../shared/text';
import { capXetXuFromText, loaiAnFromText, parseVnDate } from '../normalize';
import { labelBlock, labelValue, splitSections } from '../sections';
import type { Adapter, IngestContext } from '../types';
import { finishCase, firstSentences, links } from './common';

export const CBBA_BASE = 'https://congbobanan.toaan.gov.vn';
/** Trang danh sách bản án mới công bố. Sửa tại đây nếu cổng đổi đường dẫn. */
export const CBBA_LIST_URLS = [
  `${CBBA_BASE}/0tat1cvn/ban-an-quyet-dinh`,
  `${CBBA_BASE}/`,
];
const DETAIL_RE = /\/2ta\d+t1cvn\/|chi-tiet-ban-an/i;
const PAGE_RE = /[?&](?:page|p|trang)=\d+/i;

export function parseBanAn(html: string, url: string) {
  const text = htmlToText(html);
  const soM = text.match(/(?:Bản án|Quyết định)\s*(?:số)?\s*[:：]?\s*(\d{1,5}\s*\/\s*\d{4}\s*\/\s*[A-ZĐ]{1,6}(?:\s*-\s*[A-ZĐ]{1,4})?)/u);
  const isQuyetDinh = soM ? /^Quyết định/i.test(soM[0]) : false;
  const so_hieu = soM ? `${isQuyetDinh ? 'Quyết định' : 'Bản án'} số ${soM[1].replace(/\s+/g, '')}` : '';
  const ten = labelValue(text, ['Tên bản án', 'Tên quyết định']) || (text.match(/\n\s*(Về\s+[^\n]{3,200}|[^\n]{0,80}tranh chấp[^\n]{3,160})/u)?.[1] || '');
  const loai = labelValue(text, ['Loại vụ/việc', 'Loại vụ việc', 'Loại án']);
  const cap = labelValue(text, ['Cấp xét xử']);
  const toa = labelValue(text, ['Tòa án xét xử', 'Toà án xét xử', 'Tòa án']);
  const ngay = parseVnDate(labelValue(text, ['Ngày tuyên án', 'Ngày ban hành', 'Ngày']) || (soM ? text.slice(soM.index!, soM.index! + 120) : ''));
  const thongTin = labelBlock(text, /Thông tin về vụ\/?\s*việc\s*[:：]?/iu, [/\n(?:Lý do|Biểu quyết|Đính chính|Tải bản án|Xem bản án|Bản án cùng)/iu], 3000);
  const sec = splitSections(text);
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
    ket_qua: firstSentences(sec.quyet_dinh || '', 500),
    tom_tat: thongTin,
    noi_dung_an_le: /có/i.test(anLe) ? 'Áp dụng án lệ: ' + anLe : '',
    nhan_dinh: sec.nhan_dinh || '',
    phap_luat_lien_quan: thongTin,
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
    for (const [url] of detail) {
      if (n >= ctx.limits.maxCases) break;
      const res = await ctx.tryGet(url); if (!res) continue;
      if (n < 3) ctx.saveRaw?.(`cbba-detail-${n + 1}.html`, res.text);
      const rec = parseBanAn(res.text, res.url || url);
      if (!rec.so_hieu) { ctx.reject(url, 'Thiếu số hiệu bản án'); continue; }
      if (rec.nhom === 'khac') { ctx.reject(url, `Ngoài phạm vi dân sự/hình sự (${rec.loai_an || 'không rõ loại'})`); continue; }
      // Cân bằng dân sự / hình sự để gói seed có cả hai loại
      if (rec.nhom === 'dan_su' && civil >= half) continue;
      if (rec.nhom === 'hinh_su' && criminal >= half) continue;
      if (!ctx.limits.full && ctx.knownCase(rec.so_hieu, 'congbobanan')) continue;
      ctx.emitVuAn(rec); n++;
      if (rec.nhom === 'dan_su') civil++; else criminal++;
    }
  },
};
