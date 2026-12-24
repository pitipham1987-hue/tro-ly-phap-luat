// Kết quả vụ án (bản 1.4.0): phân loại lại từ phần kết quả trích nguyên văn và xác định "chiều" để tìm vụ ngược chiều.
// Chỉ dựa vào chữ trong kết quả đã thu thập; không đoán khi chữ không rõ (trả "Khác").
import { normalize } from '../shared/text';

/** Chiều kết quả: so sánh được giữa các vụ cùng loại. */
export type ChieuKetQua = 'chap_nhan' | 'bac' | 'giu_nguyen' | 'sua_huy' | 'co_toi' | 'khong_toi' | 'dinh_chi' | 'khac';

export const TEN_CHIEU: Record<ChieuKetQua, string> = {
  chap_nhan: 'Chấp nhận yêu cầu',
  bac: 'Không chấp nhận yêu cầu',
  giu_nguyen: 'Giữ nguyên bản án',
  sua_huy: 'Sửa hoặc hủy bản án',
  co_toi: 'Tuyên có tội',
  khong_toi: 'Tuyên không phạm tội',
  dinh_chi: 'Đình chỉ',
  khac: 'Khác / chưa rõ',
};

/** Các cặp chiều ngược nhau. Đình chỉ và "Khác" không có chiều ngược. */
export const NGUOC: Record<ChieuKetQua, ChieuKetQua[]> = {
  chap_nhan: ['bac'], bac: ['chap_nhan'], giu_nguyen: ['sua_huy'], sua_huy: ['giu_nguyen'],
  co_toi: ['khong_toi'], khong_toi: ['co_toi'], dinh_chi: [], khac: [],
};

/**
 * Phân loại kết quả. Thứ tự kiểm tra quan trọng: "không chấp nhận yêu cầu" chứa cụm "chấp nhận yêu cầu",
 * nên câu phủ định được xét trước. Phúc thẩm, giám đốc thẩm: xét giữ nguyên / sửa / hủy trước.
 */
export function chieuKetQua(ketQua: string): ChieuKetQua {
  const l = normalize(ketQua || '').replace(/\s+/g, ' ');
  if (!l.trim()) return 'khac';
  if (/(hủy|huỷ) (toàn bộ |một phần )?(bản án|quyết định)|sửa (một phần |toàn bộ )?(bản án|quyết định)|(?<!không )chấp nhận (một phần |toàn bộ )?(kháng cáo|kháng nghị)/.test(l)) return 'sua_huy';
  if (/giữ nguyên (bản án|quyết định)|không chấp nhận (toàn bộ )?(kháng cáo|kháng nghị)/.test(l)) return 'giu_nguyen';
  if (/(tuyên bố|tuyên) bị cáo .{0,80}không phạm tội|không phạm tội/.test(l)) return 'khong_toi';
  if (/(tuyên bố|tuyên) bị cáo .{0,120}phạm tội|xử phạt|phạt tù|tử hình|tù chung thân|cải tạo không giam giữ/.test(l)) return 'co_toi';
  if (/đình chỉ (giải quyết|xét xử|vụ án)/.test(l)) return 'dinh_chi';
  if (/không chấp nhận (toàn bộ |một phần )?(yêu cầu|đơn khởi kiện|đơn yêu cầu)|bác (toàn bộ )?(yêu cầu|đơn)/.test(l)) return 'bac';
  if (/(?<!không )chấp nhận (toàn bộ |một phần )?(yêu cầu|đơn khởi kiện|đơn yêu cầu)|công nhận (sự thỏa thuận|thuận tình)|buộc (bị đơn|ông|bà|anh|chị|công ty)/.test(l)) return 'chap_nhan';
  return 'khac';
}
