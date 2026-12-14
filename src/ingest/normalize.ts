// Chuẩn hóa, băm nội dung và che thông tin cá nhân trước khi lưu.
import { createHash } from 'node:crypto';
import type { NhomAn } from '../shared/types';
import { normalize } from '../shared/text';

export function sha256(s: string): string {
  return createHash('sha256').update(String(s || ''), 'utf8').digest('hex');
}

/**
 * Giữ nguyên mức ẩn danh như bản công bố. Che các mẫu nhận diện rõ ràng:
 * số CMND/CCCD/hộ chiếu, số điện thoại, địa chỉ có số nhà, họ tên đầy đủ sau danh xưng.
 */
export function anonymize(s: string): { text: string; masked: number } {
  let masked = 0;
  const mark = () => { masked++; return '[đã che]'; };
  let t = String(s || '');
  // Số giấy tờ: CMND (9 số), CCCD (12 số), hộ chiếu (1 chữ + 7-8 số), sau từ khóa
  t = t.replace(/((?:CMND|CCCD|Căn cước(?: công dân)?|Chứng minh nhân dân|hộ chiếu|định danh cá nhân)(?:\s+số)?\s*[:：]?\s*)([A-Z]?\d[\d .]{6,14}\d)/giu, (_, a) => a + mark());
  // Số điện thoại
  t = t.replace(/\b(0\d{2}[ .]?\d{3}[ .]?\d{4}|\+84\d{9})\b/g, () => mark());
  // Địa chỉ có số nhà cụ thể: "số 12 đường ...", "nhà số 5, ngõ..."
  t = t.replace(/((?:trú tại|địa chỉ|cư trú tại|nơi cư trú)\s*[:：]?\s*)((?:số|nhà số)\s*\d+[^;\n.]{0,80})/giu, (_, a) => a + mark());
  // Họ tên đầy đủ sau danh xưng (ông/bà/anh/chị/bị cáo/nguyên đơn...) nếu là 2-4 từ viết hoa đầy đủ
  t = t.replace(/((?:[ÔôOo]ng|[Bb]à|[Aa]nh|[Cc]hị|[Bb]ị cáo|[Bb]ị hại|[Nn]guyên đơn|[Bb]ị đơn|[Nn]gười bị hại|[Nn]gười làm chứng|[Nn]gười có quyền lợi, nghĩa vụ liên quan)\s+)((?:[A-ZĐÀ-Ỹ][a-zà-ỹđ]+)(?:\s+[A-ZĐÀ-Ỹ][a-zà-ỹđ]+){2,3})(?=[\s,.;(:])/gu, (_, a) => a + mark());
  return { text: t, masked };
}

export function nhomFromLoaiAn(loai: string): NhomAn {
  const l = normalize(loai);
  if (l.includes('hình sự')) return 'hinh_su';
  if (/dân sự|kinh doanh|thương mại|hôn nhân|gia đình|lao động/.test(l)) return 'dan_su';
  return 'khac';
}

/** Xác định loại án từ câu "Về vụ án ..." hoặc nhãn "Loại vụ/việc". */
export function loaiAnFromText(s: string): string {
  const l = normalize(s);
  if (/hình sự/.test(l)) return 'Hình sự';
  if (/kinh doanh,? thương mại|kinh doanh thương mại/.test(l)) return 'Kinh doanh thương mại';
  if (/hôn nhân/.test(l)) return 'Hôn nhân và gia đình';
  if (/lao động/.test(l)) return 'Lao động';
  if (/hành chính/.test(l)) return 'Hành chính';
  if (/dân sự/.test(l)) return 'Dân sự';
  return '';
}

export function capXetXuFromText(s: string): string {
  const l = normalize(s);
  if (/giám đốc thẩm/.test(l)) return 'Giám đốc thẩm';
  if (/tái thẩm/.test(l)) return 'Tái thẩm';
  if (/phúc thẩm/.test(l)) return 'Phúc thẩm';
  if (/sơ thẩm/.test(l)) return 'Sơ thẩm';
  return '';
}

export function ketQuaNhom(s: string): string {
  const l = normalize(s);
  if (!l) return '';
  if (/hủy (toàn bộ )?bản án|hủy quyết định|huỷ bản án/.test(l)) return 'Hủy án';
  if (/sửa (một phần )?bản án|sửa bản án/.test(l)) return 'Sửa án';
  if (/giữ nguyên|không chấp nhận (kháng cáo|kháng nghị)/.test(l)) return 'Giữ nguyên';
  if (/đình chỉ/.test(l)) return 'Đình chỉ';
  if (/tuyên bố bị cáo|xử phạt|phạt tù|tử hình|chung thân/.test(l)) return 'Tuyên có tội';
  if (/chấp nhận (toàn bộ |một phần )?(yêu cầu|đơn)/.test(l)) return 'Chấp nhận yêu cầu';
  if (/không chấp nhận/.test(l)) return 'Bác yêu cầu';
  return 'Khác';
}

/** dd/mm/yyyy hoặc "ngày 12 tháng 3 năm 2020" -> yyyy-mm-dd */
export function parseVnDate(s: string): string {
  const a = String(s || '').match(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/);
  if (a) return `${a[3]}-${a[2].padStart(2, '0')}-${a[1].padStart(2, '0')}`;
  const b = String(s || '').match(/ngày\s+(\d{1,2})\s+tháng\s+(\d{1,2})\s+năm\s+(\d{4})/i);
  if (b) return `${b[3]}-${b[2].padStart(2, '0')}-${b[1].padStart(2, '0')}`;
  return '';
}
