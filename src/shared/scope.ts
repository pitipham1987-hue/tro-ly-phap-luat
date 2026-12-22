// Phạm vi (lĩnh vực) khi hỏi: lọc vụ án và điều luật theo lĩnh vực người dùng chọn.
// Bản 1.3.0 thêm Lao động, Hôn nhân và gia đình, Đất đai, Hành chính (dữ liệu đã có BLLĐ, Luật HN&GĐ, Luật Đất đai).
import type { PhamVi } from './types';

export interface LinhVuc {
  id: PhamVi;
  ten: string;
  /** Lọc điều luật theo tên văn bản (không lọc = mọi điều luật). */
  luat?: RegExp;
  /** Lọc vụ án. */
  vuAn: (r: { nhom?: string; loai_an?: string; ten?: string; tom_tat?: string }) => boolean;
}

const has = (re: RegExp, ...s: (string | undefined)[]) => s.some((x) => !!x && re.test(x));
const DAT = /quyền sử dụng đất|thửa đất|đất đai|tranh chấp đất|lấn chiếm đất|gắn liền với đất|thu hồi đất|chuyển nhượng.{0,20}đất/i;

export const LINH_VUC: LinhVuc[] = [
  { id: 'tat_ca', ten: 'Tất cả', vuAn: () => true },
  { id: 'dan_su', ten: 'Dân sự', vuAn: (r) => r.nhom === 'dan_su' },
  { id: 'hinh_su', ten: 'Hình sự', vuAn: (r) => r.nhom === 'hinh_su' },
  { id: 'lao_dong', ten: 'Lao động', luat: /lao động|bảo hiểm xã hội|tiền lương/i, vuAn: (r) => has(/lao động/i, r.loai_an) },
  { id: 'hon_nhan', ten: 'Hôn nhân và gia đình', luat: /hôn nhân|gia đình/i, vuAn: (r) => has(/hôn nhân|gia đình/i, r.loai_an) || has(/ly hôn|nuôi con|cấp dưỡng|tài sản chung của vợ chồng/i, r.ten, r.tom_tat) },
  { id: 'dat_dai', ten: 'Đất đai', luat: /đất đai|sử dụng đất|gắn liền với đất|thu hồi đất|giá đất|địa chính/i, vuAn: (r) => r.nhom !== 'hinh_su' && has(DAT, r.ten, r.tom_tat) },
  { id: 'hanh_chinh', ten: 'Hành chính', luat: /hành chính|khiếu nại|tố cáo/i, vuAn: (r) => has(/hành chính/i, r.loai_an) },
];

export const PHAM_VI_IDS = LINH_VUC.map((x) => x.id);
export const linhVuc = (id: string | undefined): LinhVuc => LINH_VUC.find((x) => x.id === id) || LINH_VUC[0];
export const tenPhamVi = (id: string | undefined) => linhVuc(id).ten;

/** Điều luật có thuộc lĩnh vực không (theo tên văn bản và số hiệu). */
export function lawInScope(scope: PhamVi, r: { ten_van_ban?: string; so_hieu_van_ban?: string }): boolean {
  const lv = linhVuc(scope);
  return !lv.luat || lv.luat.test(`${r.ten_van_ban || ''} ${r.so_hieu_van_ban || ''}`);
}
export function caseInScope(scope: PhamVi, r: { nhom?: string; loai_an?: string; ten?: string; tom_tat?: string }): boolean {
  return linhVuc(scope).vuAn(r);
}
