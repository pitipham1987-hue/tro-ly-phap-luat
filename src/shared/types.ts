// Kiểu dữ liệu dùng chung giữa main, ingest, retrieval, agent và renderer.
import type { ThoiDiem } from '../retrieval/timepoint';

export type NhomAn = 'dan_su' | 'hinh_su' | 'khac';
export type PhamVi = 'tat_ca' | 'dan_su' | 'hinh_su' | 'lao_dong' | 'hon_nhan' | 'dat_dai' | 'hanh_chinh';
export type NguonId = 'anle' | 'congbobanan' | 'vbpl' | 'vanbanchinhphu';

export const TEN_NGUON: Record<NguonId, string> = {
  anle: 'Án lệ – TANDTC (anle.toaan.gov.vn)',
  congbobanan: 'Công bố bản án (congbobanan.toaan.gov.vn)',
  vbpl: 'CSDL quốc gia về VBPL (vbpl.vn)',
  vanbanchinhphu: 'Hệ thống văn bản Chính phủ (vanban.chinhphu.vn)',
};

/** Bản ghi vụ án (án lệ hoặc bản án) sau chuẩn hóa. Trường rỗng = không bóc tách được. */
export interface VuAnInput {
  so_hieu: string;
  loai_ban_ghi: 'an_le' | 'ban_an';
  ten: string;
  loai_an: string;          // "Dân sự", "Hình sự", "Kinh doanh thương mại"...
  nhom: NhomAn;
  cap_xet_xu: string;       // "Sơ thẩm", "Phúc thẩm", "Giám đốc thẩm", "Tái thẩm"
  toa_an: string;
  nam: number | null;
  ngay: string;             // ISO yyyy-mm-dd hoặc rỗng
  ket_qua: string;          // trích nguyên văn
  ket_qua_nhom: string;     // nhóm kết quả suy từ trích dẫn
  tom_tat: string;          // trích nguyên văn (khái quát / thông tin vụ việc)
  noi_dung_an_le: string;   // trích nguyên văn phần nội dung án lệ
  nhan_dinh: string;        // trích nguyên văn phần nhận định của Tòa
  dieu_luat_trich: string[];// các trích dẫn "Điều X Bộ luật Y" tìm thấy trong văn bản
  nguon: NguonId;
  nguon_url: string;
  noi_dung_trich: string;   // nội dung trích nguyên văn dùng để băm
  truong_thieu: string[];
}

export interface VanBanInput {
  so_hieu: string;
  ten: string;
  loai: string;
  co_quan: string;
  ngay_ban_hanh: string;
  ngay_hieu_luc: string;
  tinh_trang_hieu_luc: string; // nguyên văn trên nguồn, rỗng nếu không rõ
  nguon: NguonId;
  nguon_url: string;
  noi_dung_trich: string;
  truong_thieu: string[];
}

export interface DieuLuatInput {
  so_hieu_van_ban: string;
  dieu: string;      // "Điều 357"
  khoan: string;     // "" hoặc "Khoản 2"
  tieu_de: string;
  noi_dung: string;  // nguyên văn
  nguon: NguonId;
  nguon_url: string;
}

export interface CardVanBan {
  kind: 'luat';
  id: number;
  ten_van_ban: string;
  so_hieu: string;
  dieu: string;
  tieu_de: string;
  tinh_trang_hieu_luc: string;
  canh_bao_hieu_luc: string;
  /** Có nội dung là bản nhận dạng chữ (OCR) từ ảnh quét: ghi chú cảnh báo, rỗng nếu không. */
  canh_bao_ocr: string;
  trich: string;
  nguon_url: string;
  /** Thẻ hiệu lực (bản 1.3.0): màu, nhãn, văn bản thay thế / sửa đổi. Bản ghi cũ trong lịch sử có thể không có. */
  hieu_luc?: TheHieuLuc;
  /** Điều luật "gần đúng": hiện khi không đủ căn cứ, để người dùng tự xem. */
  gan_dung?: boolean;
}

export type MucHieuLuc = 'con' | 'sua_doi' | 'het' | 'chua_co' | 'chua_ro';
export interface VanBanLienKet { so_hieu: string; ten: string; can_cu: string }
export interface TheHieuLuc {
  muc: MucHieuLuc;
  /** Nhãn ngắn trên huy hiệu, ví dụ "Hết hiệu lực, thay bằng 31/2024/QH15". */
  nhan: string;
  thay_the: VanBanLienKet[];
  sua_doi_boi: VanBanLienKet[];
  /** Văn bản mới hơn có liên quan nhưng chưa rõ đã có hiệu lực (luật cùng tên ban hành sau, luật sửa đổi mới ban hành): chỉ để tự kiểm tra. */
  moi_lien_quan?: VanBanLienKet[];
  /** Ngày lấy dữ liệu tình trạng hiệu lực (yyyy-mm-dd), rỗng nếu không rõ. */
  ngay_du_lieu: string;
}

export interface CardVuAn {
  kind: 'vu_an';
  id: number;
  so_hieu: string;
  loai_ban_ghi: string;
  loai_an: string;
  cap_xet_xu: string;
  nhom: string;
  toa_an: string;
  nam: number | null;
  ket_qua: string;
  canh_bao_ocr: string;
  trich: string;
  nguon_url: string;
}

export interface KinhNghiem {
  vu_an_id: number;
  so_hieu: string;
  phan: string; // "Nội dung án lệ" | "Nhận định của Tòa"
  diem: string; // trích nguyên văn
  ocr?: boolean; // trích từ bản nhận dạng chữ (OCR)
}

export interface KetQuaTrichDan {
  trich_dan: string;          // cụm trích dẫn như trong văn bản
  loai: 'dieu_luat' | 'vu_an';
  muc: 'khop' | 'khong_khop' | 'khong_tim_thay';
  ly_do: string;              // giải thích ngắn bằng tiếng Việt
  doan_van: string;           // câu chứa trích dẫn
  so_hieu?: string;           // số hiệu văn bản / vụ án tìm thấy trong kho
  dieu?: string;
  id?: number;                // id điều luật hoặc vụ án trong kho
  ten?: string;
  hieu_luc?: TheHieuLuc;
  diem?: number;              // độ khớp nội dung (0..1), nếu đã đo
  nguon_url?: string;
}

export interface AgentAnswer {
  found: boolean;
  markdown: string;
  luat: CardVanBan[];
  vu_an: CardVuAn[];
  kinh_nghiem: KinhNghiem[];
  che_do: 'cuc_bo' | 'llm';
  /** Câu hỏi tiếp: cách app hiểu câu hỏi khi ghép ngữ cảnh câu trước (rỗng = câu hỏi độc lập). */
  dang_hieu?: string;
  /** Câu dùng để tìm (đã ghép ngữ cảnh), lưu để câu hỏi sau dùng tiếp. */
  cau_tim?: string;
  pham_vi?: PhamVi;
  /** Khi không tìm thấy: các cách hỏi khác. */
  goi_y_hoi_lai?: string[];
  /** Mọi điều luật tìm được đều đã hết hiệu lực. */
  tat_ca_het_hieu_luc?: boolean;
  /** Kết quả cổng kiểm tra trích dẫn chạy trên chính câu trả lời. */
  kiem_tra?: { tong: number; khop: number };
  /** Ngày dữ liệu (để in trong bản xuất). */
  ngay_du_lieu?: string;
  /** Bản 1.5.0: mô hình đã viết đoạn tóm tắt (ví dụ "Ollama trên máy · qwen2.5:7b"). */
  llm_nhan?: string;
  /** Bản 1.5.0: vì sao không dùng mô hình cho câu này (Ollama chưa chạy, tóm tắt không qua kiểm tra...). */
  llm_ghi_chu?: string;
  /** Bản 1.5.0: luật theo thời điểm (khi người dùng nhập ngày xảy ra sự việc). */
  thoi_diem?: ThoiDiem;
}

export interface RunStat {
  nguon: NguonId;
  moi: number;
  cap_nhat: number;
  bi_loai: number;
  loi: string;
}
