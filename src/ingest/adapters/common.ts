import { findLawCitations, splitSentences, withOcrTag } from '../../shared/text';
import { pdfToText } from '../pdf';
import { fixLegacyVn } from '../../shared/legacyvn';
import type { IngestContext } from '../types';
import type { VuAnInput } from '../../shared/types';
import { anonymize, ketQuaNhom, nhomFromLoaiAn, sha256 } from '../normalize';

export function absUrl(base: string, href: string): string {
  try { return new URL(href.replace(/&amp;/g, '&'), base).toString(); } catch { return ''; }
}

export function links(html: string, base: string, re: RegExp): { url: string; text: string }[] {
  const out = new Map<string, string>();
  for (const m of String(html).matchAll(/<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    const url = absUrl(base, m[1]);
    if (url && re.test(url) && !out.has(url)) out.set(url, m[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
  }
  return [...out].map(([url, text]) => ({ url, text }));
}

/** Hoàn thiện bản ghi vụ án: che thông tin cá nhân, đánh dấu trường thiếu, rút trích dẫn luật. */
export function finishCase(r: Omit<VuAnInput, 'nhom' | 'truong_thieu' | 'dieu_luat_trich' | 'ket_qua_nhom' | 'noi_dung_trich'> & { phap_luat_lien_quan?: string }): VuAnInput {
  const clean = (s: string) => anonymize(s).text.trim();
  const rec: VuAnInput = {
    ...r,
    ten: clean(r.ten),
    tom_tat: clean(r.tom_tat),
    noi_dung_an_le: clean(r.noi_dung_an_le),
    nhan_dinh: clean(r.nhan_dinh),
    ket_qua: clean(r.ket_qua),
    nhom: nhomFromLoaiAn(r.loai_an),
    ket_qua_nhom: ketQuaNhom(r.ket_qua),
    dieu_luat_trich: findLawCitations([r.phap_luat_lien_quan || '', r.noi_dung_an_le, r.nhan_dinh, r.ket_qua].join('\n')),
    noi_dung_trich: '',
    truong_thieu: [],
  };
  delete (rec as any).phap_luat_lien_quan;
  rec.noi_dung_trich = [rec.ten, rec.tom_tat, rec.noi_dung_an_le, rec.nhan_dinh, rec.ket_qua].filter(Boolean).join('\n\n');
  const fields: [keyof VuAnInput, string][] = [['loai_an', 'Loại án'], ['cap_xet_xu', 'Cấp xét xử'], ['toa_an', 'Tòa án'], ['nam', 'Năm'], ['ket_qua', 'Kết quả'], ['tom_tat', 'Tóm tắt'], ['nhan_dinh', 'Nhận định']];
  for (const [k, label] of fields) if (r[k as keyof typeof r] === '' || r[k as keyof typeof r] == null) rec.truong_thieu.push(label);
  return rec;
}

export function hashCase(r: VuAnInput): string { return sha256(r.noi_dung_trich + '|' + r.so_hieu); }

export function firstSentences(s: string, max = 600): string {
  const out: string[] = []; let n = 0;
  for (const x of splitSentences(s)) { if (n + x.length > max && out.length) break; out.push(x); n += x.length; }
  return out.join(' ') || s.slice(0, max);
}

/** Phần kết quả trong mục QUYẾT ĐỊNH: bỏ qua các câu "Căn cứ...", trích nguyên văn từ câu tuyên đầu tiên. */
export function ketQuaFrom(quyetDinh: string, max = 600): string {
  const q = quyetDinh.replace(/\s+\n/g, '\n');
  const i = q.search(/(?:^|\n|[.;:]\s+)\s*(?:\d+\.\s*)?(?:Tuyên bố|Tuyên|Xử phạt|Chấp nhận|Không chấp nhận|Bác|Hủy|Huỷ|Sửa|Giữ nguyên|Đình chỉ|Công nhận|Buộc|Chấp thuận)/u);
  const from = i >= 0 ? q.slice(i).replace(/^[\n.;:\s]+/, '') : q;
  return firstSentences(from.replace(/\n+/g, ' '), max);
}

/** Lấy chữ từ PDF: lớp chữ có sẵn trước; nếu là ảnh quét thì nhận dạng (OCR) và báo lại để đánh dấu bản ghi. */
export async function pdfTextOrOcr(ctx: IngestContext, bytes: Uint8Array, label: string): Promise<{ text: string; ocr: boolean }> {
  let text = '';
  try { text = await pdfToText(bytes); } catch (e: any) { ctx.log(`Không đọc được lớp chữ PDF ${label}: ${e?.message || e}`); }
  // Bản 1.5.1: lớp chữ gõ bằng phông TCVN3 (văn bản cũ) hiện thành "§iÒu": đổi sang Unicode.
  const fx = fixLegacyVn(text); if (fx.doi) { text = fx.text; ctx.log(`${label}: lớp chữ PDF dùng phông TCVN3, đã đổi sang Unicode`); }
  if (text.replace(/\s+/g, '').length >= 200 || !ctx.ocr) return { text, ocr: false };
  ctx.log(`${label}: PDF là ảnh quét, nhận dạng chữ (OCR)`);
  const o = await ctx.ocr(bytes, label);
  return o.replace(/\s+/g, '').length >= 200 ? { text: o, ocr: true } : { text, ocr: false };
}

/** Đánh dấu các phần trích từ toàn văn OCR của vụ án (không phải nguyên văn). */
export function tagOcrCase(rec: VuAnInput): VuAnInput {
  rec.noi_dung_an_le = withOcrTag(rec.noi_dung_an_le);
  rec.nhan_dinh = withOcrTag(rec.nhan_dinh);
  rec.ket_qua = withOcrTag(rec.ket_qua);
  return rec;
}
