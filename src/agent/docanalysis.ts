// Phân tích tài liệu của người dùng (bản 1.4.0): bản án / quyết định / đơn dạng PDF hoặc Word.
// Mọi bước chạy trên máy: bóc chữ (PDF ảnh quét thì nhận dạng chữ OCR bằng Tesseract đi kèm), tóm tắt bằng câu trích
// nguyên văn, lập dòng thời gian từ các ngày tháng trong văn bản, kiểm tra điều luật được trích (có trong kho, hiệu lực,
// nội dung) và tìm vụ án tương tự trong kho. Tài liệu không rời khỏi máy.
import type { KetQuaTrichDan, PhamVi } from '../shared/types';
import type { Db } from '../main/db';
import type { Retrievers } from '../retrieval/retrievers';
import { normSoHieu, splitSentences } from '../shared/text';
import { pdfToText } from '../ingest/pdf';
import { docxToText } from '../ingest/docx';
import { splitSections } from '../ingest/sections';
import { capXetXuFromText, loaiAnFromText } from '../ingest/normalize';
import { ketQuaFrom } from '../ingest/adapters/common';
import { checkCitations } from './citecheck';
import { findSimilarCases, type KetQuaTuongTu } from './similar';

export const MAX_BYTES = 30 * 1024 * 1024;
export type LoaiTep = 'pdf' | 'docx' | 'txt';

export interface SuKien { ngay: string; hien_thi: string; chinh_xac: 'ngay' | 'thang'; su_kien: string }
export interface PhanTomTat { phan: string; cau: string[] }
export interface ThongTinVanBan { so_hieu: string; toa_an: string; ngay: string; cap_xet_xu: string; loai_an: string }
export interface PhanTichTaiLieu {
  thong_tin: ThongTinVanBan;
  tom_tat: PhanTomTat[];
  dong_thoi_gian: SuKien[];
  tong_su_kien: number;
  trich_dan: KetQuaTrichDan[];
  vu_an_tuong_tu: KetQuaTuongTu | null;
  so_ky_tu: number;
  ocr: boolean;
  canh_bao: string[];
}

/** Nhận loại tệp theo nội dung (không tin đuôi tệp). */
export function loaiTep(name: string, bytes: Uint8Array): LoaiTep {
  const head = Buffer.from(bytes.subarray(0, 8));
  if (head.subarray(0, 5).toString('latin1') === '%PDF-') return 'pdf';
  if (head[0] === 0x50 && head[1] === 0x4b) {
    if (/\.docx$/i.test(name) || Buffer.from(bytes).includes('word/document.xml')) return 'docx';
    throw new Error('Tệp nén không phải Word .docx; hãy chọn tệp PDF hoặc Word.');
  }
  if (head.readUInt32BE(0) === 0xd0cf11e0) throw new Error('Tệp .doc (Word 97-2003) chưa đọc được; hãy lưu lại thành .docx hoặc PDF rồi thử lại.');
  if (/\.(txt|text)$/i.test(name)) return 'txt';
  throw new Error('Chỉ đọc được tệp PDF, Word (.docx) hoặc văn bản (.txt).');
}

/** Bóc chữ. ocr: hàm nhận dạng chữ cho PDF ảnh quét (không có thì PDF ảnh quét trả lỗi rõ ràng). */
export async function readDocument(name: string, bytes: Uint8Array, ocr?: ((b: Uint8Array, label?: string) => Promise<string>) | null): Promise<{ text: string; loai: LoaiTep; ocr: boolean }> {
  if (!bytes?.length) throw new Error('Tệp rỗng.');
  if (bytes.length > MAX_BYTES) throw new Error(`Tệp lớn hơn ${MAX_BYTES / 1048576} MB.`);
  const loai = loaiTep(name, bytes);
  if (loai === 'docx') return { text: docxToText(bytes), loai, ocr: false };
  if (loai === 'txt') return { text: Buffer.from(bytes).toString('utf8').normalize('NFC'), loai, ocr: false };
  let text = '';
  try { text = await pdfToText(bytes); } catch { text = ''; }
  if (text.replace(/\s+/g, '').length >= 200) return { text, loai, ocr: false };
  if (!ocr) throw new Error('PDF là ảnh quét và máy chưa có bộ nhận dạng chữ (OCR).');
  const o = await ocr(bytes, name);
  if (o.replace(/\s+/g, '').length < 50) throw new Error('Không nhận dạng được chữ trong tệp PDF này.');
  return { text: o, loai, ocr: true };
}

const pad = (n: string | number) => String(n).padStart(2, '0');
const hopLe = (d: number, m: number, y: number) => y >= 1945 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31;
// Ngày ban hành của văn bản pháp luật trong phần "Căn cứ" không phải sự kiện của vụ việc.
const NGAY_VAN_BAN = /(Bộ luật|Luật|Nghị định|Nghị quyết|Thông tư|Pháp lệnh|Hiến pháp|Án lệ)[^.;\n]{0,70}$/u;

function cauQuanh(s: string, start: number, end: number, max = 240): string {
  const left = Math.max(s.lastIndexOf('.', start - 1), s.lastIndexOf(';', start - 1), s.lastIndexOf('\n', start - 1));
  const rs = [s.indexOf('.', end), s.indexOf(';', end), s.indexOf('\n', end)].filter((x) => x >= 0);
  let c = s.slice(left + 1, rs.length ? Math.min(...rs) : s.length).replace(/\s+/g, ' ').trim();
  if (c.length > max) {
    const rel = c.indexOf(s.slice(start, end).replace(/\s+/g, ' '));
    const a = Math.max(0, (rel >= 0 ? rel : 0) - Math.floor(max / 3));
    c = (a > 0 ? '…' : '') + c.slice(a, a + max).trim() + (a + max < c.length ? '…' : '');
  }
  return c;
}

/** Dòng thời gian: mọi ngày tháng trong văn bản kèm câu chứa nó, xếp theo thời gian. */
export function dongThoiGian(text: string, max = 40): { su_kien: SuKien[]; tong: number } {
  const s = String(text || '').normalize('NFC');
  const out: SuKien[] = [];
  const taken: [number, number][] = [];
  const push = (d: number, m: number, y: number, start: number, end: number, chinh_xac: 'ngay' | 'thang') => {
    if (!hopLe(chinh_xac === 'thang' ? 1 : d, m, y)) return;
    if (taken.some(([a, b]) => start < b && end > a)) return;
    if (NGAY_VAN_BAN.test(s.slice(Math.max(0, start - 90), start))) return;
    taken.push([start, end]);
    const ngay = chinh_xac === 'ngay' ? `${y}-${pad(m)}-${pad(d)}` : `${y}-${pad(m)}-00`;
    out.push({ ngay, hien_thi: chinh_xac === 'ngay' ? `${pad(d)}/${pad(m)}/${y}` : `tháng ${pad(m)}/${y}`, chinh_xac, su_kien: cauQuanh(s, start, end) });
  };
  for (const m of s.matchAll(/ngày\s+(\d{1,2})\s+tháng\s+(\d{1,2})\s+năm\s+(\d{4})/giu)) push(+m[1], +m[2], +m[3], m.index!, m.index! + m[0].length, 'ngay');
  for (const m of s.matchAll(/(?<![\d/.-])(\d{1,2})\s*[/.-]\s*(\d{1,2})\s*[/.-]\s*(\d{4})(?![\d/])/gu)) push(+m[1], +m[2], +m[3], m.index!, m.index! + m[0].length, 'ngay');
  for (const m of s.matchAll(/(?<!ngày\s+\d{1,2}\s+)tháng\s+(\d{1,2})\s*(?:\/|năm)\s*(\d{4})/giu)) push(1, +m[1], +m[2], m.index!, m.index! + m[0].length, 'thang');
  const seen = new Set<string>();
  const uniq = out.sort((a, b) => a.ngay.localeCompare(b.ngay) || a.su_kien.localeCompare(b.su_kien)).filter((e) => { const k = e.ngay + '|' + e.su_kien.slice(0, 80); if (seen.has(k)) return false; seen.add(k); return true; });
  return { su_kien: uniq.slice(0, max), tong: uniq.length };
}

/** Thông tin nhận diện bản án / quyết định (nếu có). */
export function thongTinVanBan(text: string): ThongTinVanBan {
  const head = String(text || '').slice(0, 4000);
  const so = head.match(/(Bản án|Quyết định)\s*(?:số)?\s*[:：]?\s*(\d{1,5}\s*\/\s*\d{4}\s*\/\s*[A-ZĐ]{1,6}(?:\s*-\s*[A-ZĐ]{1,4})?)/u);
  const toa = head.match(/(TÒA ÁN NHÂN DÂN|TOÀ ÁN NHÂN DÂN|Tòa án nhân dân|Toà án nhân dân)[^\n]{0,80}/u)?.[0] || '';
  const ngay = head.match(/ngày\s+\d{1,2}\s+tháng\s+\d{1,2}\s+năm\s+\d{4}|\d{1,2}\/\d{1,2}\/\d{4}/iu)?.[0] || '';
  return {
    so_hieu: so ? `${so[1]} số ${so[2].replace(/\s+/g, '')}` : '',
    toa_an: toa.replace(/\s+/g, ' ').trim(),
    ngay,
    cap_xet_xu: capXetXuFromText(head) || '',
    loai_an: loaiAnFromText(head) || '',
  };
}

const KHOA_NOI_DUNG = /khởi kiện|yêu cầu|truy tố|cáo trạng|kháng cáo|kháng nghị|tranh chấp|đề nghị/iu;
const KHOA_NHAN_DINH = /có căn cứ|không có căn cứ|chấp nhận|không chấp nhận|xét thấy|vi phạm|đúng quy định|phù hợp|hội đồng xét xử|cần (hủy|sửa|giữ)/iu;

function chonCau(text: string, re: RegExp, n: number, dau = 0): string[] {
  const cs = splitSentences(text).filter((c) => c.length <= 600);
  const pick = new Set<number>();
  for (let i = 0; i < Math.min(dau, cs.length); i++) pick.add(i);
  cs.map((c, i) => ({ i, s: (c.match(new RegExp(re.source, 'giu')) || []).length })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s || a.i - b.i)
    .forEach((x) => { if (pick.size < n) pick.add(x.i); });
  return [...pick].sort((a, b) => a - b).map((i) => cs[i]);
}

/** Tóm tắt bằng câu trích nguyên văn (chọn tự động theo phần của bản án). */
export function tomTat(text: string): PhanTomTat[] {
  const sec = splitSections(text);
  const out: PhanTomTat[] = [];
  const nd = sec.noi_dung_vu_an || '';
  if (nd) out.push({ phan: 'Nội dung vụ việc', cau: chonCau(nd, KHOA_NOI_DUNG, 4, 1) });
  if (sec.nhan_dinh) out.push({ phan: 'Nhận định của Tòa', cau: chonCau(sec.nhan_dinh, KHOA_NHAN_DINH, 3) });
  if (sec.quyet_dinh) { const k = ketQuaFrom(sec.quyet_dinh, 700); if (k) out.push({ phan: 'Quyết định', cau: [k] }); }
  if (!out.some((p) => p.cau.length)) out.splice(0, out.length, { phan: 'Các câu chính', cau: chonCau(text, new RegExp(`${KHOA_NOI_DUNG.source}|${KHOA_NHAN_DINH.source}`, 'iu'), 5, 1) });
  return out.filter((p) => p.cau.length);
}

export interface PhanTichDeps { db: Db; rt: Retrievers; embed?: ((texts: string[]) => Promise<Float32Array[]>) | null; scope?: PhamVi }

/** Phân tích chữ đã bóc từ tài liệu. */
export async function analyzeText(text: string, deps: PhanTichDeps, ocr = false): Promise<PhanTichTaiLieu> {
  const t = String(text || '').normalize('NFC');
  const thong_tin = thongTinVanBan(t);
  const tl = dongThoiGian(t);
  const trich_dan = await checkCitations(t.slice(0, 60000), { db: deps.db, rt: deps.rt, embed: deps.embed || null });
  const sec = splitSections(t);
  const tinhHuong = (sec.noi_dung_vu_an || t).slice(0, 3000);
  const dieuIds = [...new Set(trich_dan.filter((r) => r.loai === 'dieu_luat' && r.id).map((r) => r.id!))];
  let qv: Float32Array | null = null;
  if (deps.embed && deps.rt.hasVectors) { try { qv = (await deps.embed([tinhHuong.slice(0, 1500)]))[0]; } catch { qv = null; } }
  // Tài liệu là một bản án có sẵn trong kho: không đưa chính nó vào danh sách vụ tương tự.
  const boQua = thong_tin.so_hieu ? deps.db.all('SELECT id FROM vu_an WHERE so_hieu_chuan LIKE ?', [`%${normSoHieu(thong_tin.so_hieu.replace(/^.*số\s*/u, '')).toLowerCase()}%`]).map((r) => Number(r.id)) : [];
  const vu_an_tuong_tu = findSimilarCases(deps.rt, tinhHuong, deps.scope || 'tat_ca', { qv, dieuIds, boQua });
  const canh_bao: string[] = [];
  if (ocr) canh_bao.push('Chữ được nhận dạng từ ảnh quét (OCR), có thể sai chính tả; hãy đối chiếu với tệp gốc.');
  if (t.length < 400) canh_bao.push('Tài liệu rất ngắn, kết quả phân tích có thể thiếu.');
  if (!Object.keys(sec).length) canh_bao.push('Không thấy các phần "Nội dung vụ án", "Nhận định", "Quyết định"; tóm tắt chọn câu trên toàn văn bản.');
  return { thong_tin, tom_tat: tomTat(t), dong_thoi_gian: tl.su_kien, tong_su_kien: tl.tong, trich_dan, vu_an_tuong_tu, so_ky_tu: t.length, ocr, canh_bao };
}
