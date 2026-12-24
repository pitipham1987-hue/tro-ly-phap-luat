// Mẫu đơn điền sẵn (bản 1.5.0): đơn khởi kiện và đơn kháng cáo vụ án dân sự, theo bố cục Mẫu số 23-DS và 54-DS
// ban hành kèm Nghị quyết 01/2017/NQ-HĐTP. App chỉ điền phần người dùng nhập hoặc lấy từ hồ sơ trên máy; chỗ trống
// để dấu chấm. App KHÔNG ký, KHÔNG nộp thay: người dùng tự kiểm tra, ký và nộp. Phần hướng dẫn là lời của ứng dụng,
// không phải văn bản chính thức; người dùng đối chiếu mẫu chính thức trước khi nộp.

export type LoaiDon = 'khoi_kien' | 'khang_cao';
export interface TruongDon { id: string; nhan: string; so?: number; goi_y: string; nhieu_dong?: boolean; bat_buoc?: boolean; kieu?: 'ngay' | 'chon'; lua_chon?: string[] }
export interface MauDon { id: LoaiDon; ten: string; tieu_de: string; mau_so: string; dieu_can_cu: string[]; truong: TruongDon[]; huong_dan: Record<number, string> }

export const MAU_DON: Record<LoaiDon, MauDon> = {
  khoi_kien: {
    id: 'khoi_kien', ten: 'Đơn khởi kiện (vụ án dân sự)', tieu_de: 'ĐƠN KHỞI KIỆN', mau_so: 'Mẫu số 23-DS (Nghị quyết 01/2017/NQ-HĐTP)', dieu_can_cu: ['Điều 189'],
    truong: [
      { id: 'noi_lam_don', nhan: 'Nơi làm đơn', goi_y: 'Ví dụ: Hà Nội' },
      { id: 'ngay_lam_don', nhan: 'Ngày làm đơn', goi_y: 'Để trống để tự ghi khi ký', kieu: 'ngay' },
      { id: 'toa_an', so: 1, nhan: 'Kính gửi: Tòa án nhân dân', goi_y: 'Tòa án có thẩm quyền, ví dụ: huyện X, tỉnh Y', bat_buoc: true },
      { id: 'nguoi_khoi_kien', so: 2, nhan: 'Người khởi kiện', goi_y: 'Họ và tên (hoặc tên cơ quan, tổ chức)', bat_buoc: true },
      { id: 'dia_chi_nguoi_khoi_kien', so: 3, nhan: 'Địa chỉ người khởi kiện', goi_y: 'Nơi cư trú hoặc trụ sở' },
      { id: 'lien_he_nguoi_khoi_kien', nhan: 'Số điện thoại, thư điện tử người khởi kiện', goi_y: 'Nếu có' },
      { id: 'nguoi_bi_kien', so: 4, nhan: 'Người bị kiện', goi_y: 'Họ và tên (hoặc tên cơ quan, tổ chức)', bat_buoc: true },
      { id: 'dia_chi_nguoi_bi_kien', nhan: 'Địa chỉ người bị kiện', goi_y: 'Nơi cư trú hoặc trụ sở' },
      { id: 'lien_he_nguoi_bi_kien', nhan: 'Số điện thoại, thư điện tử người bị kiện', goi_y: 'Nếu biết' },
      { id: 'nguoi_duoc_bao_ve', so: 5, nhan: 'Người có quyền, lợi ích được bảo vệ (nếu có)', goi_y: 'Họ tên, địa chỉ', nhieu_dong: true },
      { id: 'nguoi_lien_quan', so: 6, nhan: 'Người có quyền lợi, nghĩa vụ liên quan (nếu có)', goi_y: 'Họ tên, địa chỉ', nhieu_dong: true },
      { id: 'yeu_cau', so: 7, nhan: 'Yêu cầu Tòa án giải quyết những vấn đề sau đây', goi_y: 'Nêu cụ thể từng yêu cầu', nhieu_dong: true, bat_buoc: true },
      { id: 'nguoi_lam_chung', so: 8, nhan: 'Người làm chứng (nếu có)', goi_y: 'Họ tên, địa chỉ', nhieu_dong: true },
      { id: 'tai_lieu', so: 9, nhan: 'Danh mục tài liệu, chứng cứ kèm theo đơn khởi kiện', goi_y: 'Mỗi dòng một tài liệu', nhieu_dong: true },
      { id: 'thong_tin_khac', so: 10, nhan: 'Các thông tin khác (nếu có)', goi_y: 'Thông tin khác cần thiết cho việc giải quyết vụ án', nhieu_dong: true },
    ],
    huong_dan: {
      1: 'Ghi tên Tòa án có thẩm quyền giải quyết vụ án (cấp huyện hoặc cấp tỉnh, và địa danh).',
      2: 'Cá nhân ghi họ và tên; cơ quan, tổ chức ghi tên và họ tên người đại diện theo pháp luật.',
      3: 'Ghi nơi cư trú (cá nhân) hoặc địa chỉ trụ sở (cơ quan, tổ chức).',
      4: 'Ghi như mục (2), (3) đối với người bị kiện.',
      5: 'Chỉ ghi khi khởi kiện để bảo vệ quyền, lợi ích của người khác.',
      6: 'Ghi nếu có người có quyền lợi, nghĩa vụ liên quan.',
      7: 'Ghi cụ thể từng vấn đề yêu cầu Tòa án giải quyết.',
      8: 'Ghi họ tên, địa chỉ người làm chứng nếu có.',
      9: 'Liệt kê, đánh số các tài liệu, chứng cứ nộp kèm.',
      10: 'Ghi thông tin khác người khởi kiện thấy cần thiết.',
      11: 'Người khởi kiện tự ký hoặc điểm chỉ và ghi rõ họ tên; cơ quan, tổ chức thì người đại diện ký và đóng dấu.',
    },
  },
  khang_cao: {
    id: 'khang_cao', ten: 'Đơn kháng cáo (vụ án dân sự)', tieu_de: 'ĐƠN KHÁNG CÁO', mau_so: 'Mẫu số 54-DS (Nghị quyết 01/2017/NQ-HĐTP)', dieu_can_cu: ['Điều 272', 'Điều 273'],
    truong: [
      { id: 'noi_lam_don', nhan: 'Nơi làm đơn', goi_y: 'Ví dụ: Hà Nội' },
      { id: 'ngay_lam_don', nhan: 'Ngày làm đơn', goi_y: 'Để trống để tự ghi khi ký', kieu: 'ngay' },
      { id: 'toa_an', so: 1, nhan: 'Kính gửi: Tòa án nhân dân', goi_y: 'Tòa án cấp sơ thẩm đã xét xử (hoặc Tòa án cấp phúc thẩm)', bat_buoc: true },
      { id: 'nguoi_khang_cao', so: 2, nhan: 'Người kháng cáo', goi_y: 'Họ và tên (hoặc tên cơ quan, tổ chức)', bat_buoc: true },
      { id: 'dia_chi', so: 3, nhan: 'Địa chỉ', goi_y: 'Nơi cư trú hoặc trụ sở' },
      { id: 'lien_he', nhan: 'Số điện thoại, thư điện tử', goi_y: 'Nếu có' },
      { id: 'tu_cach', so: 4, nhan: 'Là', goi_y: 'Tư cách tham gia tố tụng, ví dụ: bị đơn trong vụ án' },
      { id: 'pham_vi', so: 5, nhan: 'Kháng cáo', goi_y: '', kieu: 'chon', lua_chon: ['toàn bộ', 'một phần'] },
      { id: 'so_ban_an', nhan: 'Số bản án (quyết định) sơ thẩm', goi_y: 'Ví dụ: 12/2026/DS-ST', bat_buoc: true },
      { id: 'ngay_ban_an', nhan: 'Ngày của bản án (quyết định)', goi_y: '', kieu: 'ngay' },
      { id: 'toa_an_so_tham', nhan: 'Của Tòa án nhân dân', goi_y: 'Tòa án đã xét xử sơ thẩm' },
      { id: 'ly_do', so: 6, nhan: 'Lý do của việc kháng cáo', goi_y: 'Nêu lý do cụ thể', nhieu_dong: true, bat_buoc: true },
      { id: 'yeu_cau', so: 7, nhan: 'Yêu cầu Tòa án cấp phúc thẩm giải quyết những việc sau đây', goi_y: 'Nêu cụ thể yêu cầu', nhieu_dong: true, bat_buoc: true },
      { id: 'tai_lieu', so: 8, nhan: 'Tài liệu, chứng cứ bổ sung kèm theo đơn kháng cáo (nếu có)', goi_y: 'Mỗi dòng một tài liệu', nhieu_dong: true },
    ],
    huong_dan: {
      1: 'Ghi tên Tòa án cấp sơ thẩm đã xét xử vụ án, hoặc Tòa án cấp phúc thẩm.',
      2: 'Cá nhân ghi họ và tên; cơ quan, tổ chức ghi tên và họ tên người đại diện theo pháp luật.',
      3: 'Ghi nơi cư trú hoặc địa chỉ trụ sở.',
      4: 'Ghi tư cách tham gia tố tụng (nguyên đơn, bị đơn, người có quyền lợi, nghĩa vụ liên quan hoặc người đại diện).',
      5: 'Ghi kháng cáo toàn bộ hay một phần, số, ngày bản án hoặc quyết định sơ thẩm và tên Tòa án đã ra bản án.',
      6: 'Ghi lý do cụ thể của việc kháng cáo.',
      7: 'Ghi cụ thể yêu cầu Tòa án cấp phúc thẩm giải quyết.',
      8: 'Liệt kê, đánh số tài liệu, chứng cứ bổ sung nếu có.',
      9: 'Người kháng cáo tự ký hoặc điểm chỉ và ghi rõ họ tên; cơ quan, tổ chức thì người đại diện ký và đóng dấu.',
    },
  },
};

export const LUU_Y_DON = 'Bản nháp do Trợ lý Pháp luật điền sẵn từ thông tin anh/chị nhập. Anh/chị tự kiểm tra, đối chiếu mẫu chính thức, tự ký và tự nộp. Ứng dụng không ký, không nộp thay.';

/** Một dòng của đơn (dùng chung cho bản xem trước và tệp Word). */
export interface DongDon { t: string; can?: 'giua' | 'phai' | 'trai'; dam?: boolean; nghieng?: boolean; co?: number; thut?: boolean; ky?: boolean; huong_dan?: boolean }

const CHAM = '……………………………………………………';
const v = (x: string | undefined) => String(x || '').replace(/\s+$/g, '').trim();
const or = (x: string | undefined, dots = CHAM) => v(x) || dots;
const so = (n?: number) => (n ? ` (${n})` : '');

function ngayChu(iso: string | undefined): string {
  const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `ngày ${m[3]} tháng ${m[2]} năm ${m[1]}` : 'ngày ….. tháng ….. năm ……';
}
const dsNhieuDong = (x: string | undefined, danhSo = false): string[] => {
  const ls = v(x).split(/\n+/).map((s) => s.trim()).filter(Boolean);
  if (!ls.length) return [danhSo ? `1. ${CHAM}` : CHAM, danhSo ? `2. ${CHAM}` : CHAM];
  return ls.map((s, i) => (danhSo && !/^\d+[.)]/.test(s) ? `${i + 1}. ${s}` : s));
};

/** Dựng các dòng của đơn từ dữ liệu người dùng nhập. Trường trống để dấu chấm. */
export function dongDon(loai: LoaiDon, d: Record<string, string>): DongDon[] {
  const m = MAU_DON[loai]; const L: DongDon[] = [];
  L.push({ t: m.mau_so, can: 'phai', nghieng: true, co: 20 });
  L.push({ t: 'CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM', can: 'giua', dam: true });
  L.push({ t: 'Độc lập - Tự do - Hạnh phúc', can: 'giua', dam: true });
  L.push({ t: '———————', can: 'giua' });
  L.push({ t: `${or(d.noi_lam_don, '……………')}, ${ngayChu(d.ngay_lam_don)}`, can: 'phai', nghieng: true });
  L.push({ t: m.tieu_de, can: 'giua', dam: true, co: 30 });
  const f = (id: string) => m.truong.find((x) => x.id === id)!;
  L.push({ t: `Kính gửi: Tòa án nhân dân${so(f('toa_an').so)} ${or(d.toa_an)}`, dam: false });
  if (loai === 'khoi_kien') {
    L.push({ t: `Người khởi kiện${so(2)}: ${or(d.nguoi_khoi_kien)}` });
    L.push({ t: `Địa chỉ${so(3)}: ${or(d.dia_chi_nguoi_khoi_kien)}` });
    L.push({ t: `Số điện thoại, thư điện tử: ${or(d.lien_he_nguoi_khoi_kien, '……………')}` });
    L.push({ t: `Người bị kiện${so(4)}: ${or(d.nguoi_bi_kien)}` });
    L.push({ t: `Địa chỉ: ${or(d.dia_chi_nguoi_bi_kien)}` });
    L.push({ t: `Số điện thoại, thư điện tử: ${or(d.lien_he_nguoi_bi_kien, '……………')}` });
    L.push({ t: `Người có quyền, lợi ích được bảo vệ (nếu có)${so(5)}: ${or(d.nguoi_duoc_bao_ve, '……………')}` });
    L.push({ t: `Người có quyền lợi, nghĩa vụ liên quan (nếu có)${so(6)}: ${or(d.nguoi_lien_quan, '……………')}` });
    L.push({ t: `Yêu cầu Tòa án giải quyết những vấn đề sau đây${so(7)}:` });
    for (const x of dsNhieuDong(d.yeu_cau)) L.push({ t: x, thut: true });
    L.push({ t: `Người làm chứng (nếu có)${so(8)}: ${or(d.nguoi_lam_chung, '……………')}` });
    L.push({ t: `Danh mục tài liệu, chứng cứ kèm theo đơn khởi kiện gồm có${so(9)}:` });
    for (const x of dsNhieuDong(d.tai_lieu, true)) L.push({ t: x, thut: true });
    L.push({ t: `Các thông tin khác (nếu có)${so(10)}: ${or(d.thong_tin_khac, '……………')}` });
    L.push({ t: `NGƯỜI KHỞI KIỆN${so(11)}`, can: 'phai', dam: true, ky: true });
  } else {
    L.push({ t: `Người kháng cáo${so(2)}: ${or(d.nguoi_khang_cao)}` });
    L.push({ t: `Địa chỉ${so(3)}: ${or(d.dia_chi)}` });
    L.push({ t: `Số điện thoại, thư điện tử: ${or(d.lien_he, '……………')}` });
    L.push({ t: `Là${so(4)}: ${or(d.tu_cach)}` });
    const pv = ['toàn bộ', 'một phần'].includes(v(d.pham_vi)) ? v(d.pham_vi) : 'toàn bộ (hoặc một phần)';
    L.push({ t: `Kháng cáo${so(5)} ${pv} Bản án (Quyết định) sơ thẩm số ${or(d.so_ban_an, '……………')} ${ngayChu(d.ngay_ban_an)} của Tòa án nhân dân ${or(d.toa_an_so_tham, '……………')}.` });
    L.push({ t: `Lý do của việc kháng cáo${so(6)}:` });
    for (const x of dsNhieuDong(d.ly_do)) L.push({ t: x, thut: true });
    L.push({ t: `Yêu cầu Tòa án cấp phúc thẩm giải quyết những việc sau đây${so(7)}:` });
    for (const x of dsNhieuDong(d.yeu_cau)) L.push({ t: x, thut: true });
    L.push({ t: `Những tài liệu, chứng cứ bổ sung kèm theo đơn kháng cáo gồm có (nếu có)${so(8)}:` });
    for (const x of dsNhieuDong(d.tai_lieu, true)) L.push({ t: x, thut: true });
    L.push({ t: `NGƯỜI KHÁNG CÁO${so(9)}`, can: 'phai', dam: true, ky: true });
  }
  L.push({ t: '(Ký, ghi rõ họ tên hoặc điểm chỉ)', can: 'phai', nghieng: true, ky: true });
  return L;
}

/** Trường bắt buộc còn trống (để nhắc người dùng; vẫn cho xuất bản nháp). */
export function truongThieu(loai: LoaiDon, d: Record<string, string>): string[] {
  return MAU_DON[loai].truong.filter((t) => t.bat_buoc && !v(d[t.id])).map((t) => t.nhan);
}
