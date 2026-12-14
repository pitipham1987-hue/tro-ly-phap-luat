// Kiểu dữ liệu dùng chung giữa main, ingest, retrieval, agent và renderer.

export type NhomAn = 'dan_su' | 'hinh_su' | 'khac';
export type PhamVi = 'tat_ca' | 'dan_su' | 'hinh_su';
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

export interface AgentAnswer {
  found: boolean;
  markdown: string;
  luat: CardVanBan[];
  vu_an: CardVuAn[];
  kinh_nghiem: KinhNghiem[];
  che_do: 'cuc_bo' | 'llm';
}

export interface RunStat {
  nguon: NguonId;
  moi: number;
  cap_nhat: number;
  bi_loai: number;
  loi: string;
}
