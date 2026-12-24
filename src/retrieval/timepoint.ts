// Luật theo thời điểm (bản 1.5.0): người dùng nhập ngày xảy ra sự việc, app chọn văn bản có hiệu lực vào ngày đó.
// Chỉ dựa vào dữ liệu đã thu thập: ngày có hiệu lực ghi trên nguồn, liên kết thay thế / sửa đổi (bảng hiệu lực).
// Không có ngày hoặc không có phiên bản cũ trong kho: ghi rõ "không xác định được", KHÔNG đoán nội dung.
import type { LawRow, Retrievers } from './retrievers';
import { normalize, normSoHieu, stripOcrTag } from '../shared/text';

export type MucThoiDiem = 'ap_dung' | 'chua_hieu_luc' | 'het_hieu_luc' | 'khong_ro';
export interface DieuTuongUng { id: number; dieu: string; tieu_de: string; so_hieu: string; ten_van_ban: string; trich: string; nguon_url: string; cach_tim: string; phien_ban_cu: boolean }
export interface SuaDoiTaiThoiDiem { so_hieu: string; ten: string; ngay_hieu_luc: string; ap_dung: boolean | null; doan: string; ghi_chu: string }
export interface KetQuaThoiDiem {
  law_id: number; dieu: string; tieu_de: string; so_hieu: string; ten_van_ban: string;
  muc: MucThoiDiem; nhan: string; ghi_chu: string[]; ngay_hieu_luc: string;
  /** Điều tương ứng trong văn bản áp dụng vào ngày đó (văn bản trước hoặc văn bản thay thế), nếu kho có. */
  tuong_ung: DieuTuongUng[];
  /** Đoạn sửa đổi chính điều này (nhắc "Điều N") trong văn bản sửa đổi, kèm ngày có hiệu lực. */
  sua_doi: SuaDoiTaiThoiDiem[];
}
export interface ThoiDiem { ngay: string; ket_qua: KetQuaThoiDiem[]; tom_tat: string }

export const TEN_MUC: Record<MucThoiDiem, string> = { ap_dung: 'Áp dụng', chua_hieu_luc: 'Chưa có hiệu lực', het_hieu_luc: 'Đã hết hiệu lực', khong_ro: 'Không xác định được' };

/** yyyy-mm-dd -> dd/mm/yyyy. */
export function vnDate(iso: string): string { const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${m[3]}/${m[2]}/${m[1]}` : (iso || ''); }
/** Ngày hợp lệ dạng yyyy-mm-dd (dùng để kiểm tra đầu vào). */
export function isIsoDate(s: string): boolean {
  const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})$/); if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3] && +m[1] >= 1945 && +m[1] <= 2100;
}
const ngayCua = (s?: string) => String(s || '').slice(0, 10);

/** Khoản trong văn bản sửa đổi có nhắc "Điều N" kèm chữ sửa đổi / bổ sung / bãi bỏ / thay thế. */
export function doanSuaDieu(noiDung: string, dieu: string): string {
  const n = (dieu.match(/^Điều\s+(\d+[a-zđ]?)/u) || [])[1]; if (!n) return '';
  const re = new RegExp(`(?:^|[^\\p{L}])Điều\\s+${n}(?![0-9a-zđ])`, 'u');
  const text = stripOcrTag(noiDung || '').replace(/\s+/g, ' ');
  for (const k of text.split(/\s(?=\d{1,3}\.\s)/)) if (re.test(k) && /sửa đổi|bổ sung|bãi bỏ|thay thế|thay cụm từ/i.test(k)) return k.length > 700 ? k.slice(0, 700).replace(/\s\S*$/, '') + '…' : k;
  return '';
}

/** Tìm điều tương ứng trong một văn bản khác (văn bản trước / văn bản thay thế): cùng tiêu đề trước, rồi từ khóa, rồi theo nghĩa. */
function timTuongUng(rt: Retrievers, law: LawRow, soHieuKhac: string, cauHoi: string, qv?: Float32Array | null): DieuTuongUng[] {
  const out: DieuTuongUng[] = []; const k = normSoHieu(soHieuKhac).toLowerCase();
  const add = (r: LawRow | undefined, cach: string) => {
    if (!r || out.some((x) => x.id === r.id) || out.length >= 2) return;
    out.push({ id: r.id, dieu: r.dieu, tieu_de: r.tieu_de, so_hieu: r.so_hieu_van_ban, ten_van_ban: r.ten_van_ban || '', trich: stripOcrTag(r.noi_dung || ''), nguon_url: r.nguon_url, cach_tim: cach, phien_ban_cu: rt.isOld(r.so_hieu_van_ban) });
  };
  const tieuDe = normalize(law.tieu_de || '').replace(/kiểm thử/g, '').trim();
  if (tieuDe.length >= 4) {
    for (const h of rt.searchLaws(law.tieu_de, 6, 'tat_ca', [soHieuKhac]) as any[]) {
      const r = h.item as LawRow;
      if (normSoHieu(r.so_hieu_van_ban).toLowerCase() === k && normalize(r.tieu_de || '').replace(/kiểm thử/g, '').trim() === tieuDe) add(r, 'Cùng tiêu đề điều');
    }
  }
  for (const q of [law.tieu_de, cauHoi].filter((x) => x && x.trim().length > 3)) for (const h of rt.searchLaws(q, 2, 'tat_ca', [soHieuKhac]) as any[]) add(h.item, 'Tìm theo từ khóa, cần tự đối chiếu');
  if (qv && rt.hasVectors) for (const h of rt.semanticLaws(qv, 2, 'tat_ca', [soHieuKhac])) if (h.sim >= 0.8) add(h.item, 'Tìm theo nghĩa, cần tự đối chiếu');
  return out;
}

const coDieuTrongKho = (rt: Retrievers, so: string) => rt.searchLawsCount(so) > 0;

export function taiThoiDiem(rt: Retrievers, law: LawRow, ngay: string, opts: { cauHoi?: string; qv?: Float32Array | null } = {}): KetQuaThoiDiem {
  const so = law.so_hieu_van_ban; const vb = rt.validity.vanBan(so);
  const base = { law_id: law.id, dieu: law.dieu, tieu_de: law.tieu_de || '', so_hieu: so, ten_van_ban: law.ten_van_ban || vb?.ten || '', ngay_hieu_luc: ngayCua(vb?.ngay_hieu_luc), tuong_ung: [] as DieuTuongUng[], sua_doi: [] as SuaDoiTaiThoiDiem[] };
  const D = vnDate(ngay);
  if (!vb) return { ...base, muc: 'khong_ro', nhan: `Không xác định được tại ${D}`, ghi_chu: [`Kho không có thuộc tính của văn bản số ${so}.`] };
  const start = ngayCua(vb.ngay_hieu_luc);
  if (!start) return { ...base, muc: 'khong_ro', nhan: `Không xác định được tại ${D}`, ghi_chu: [`Nguồn không ghi ngày có hiệu lực của văn bản số ${so}, nên không xác định được văn bản này đã áp dụng vào ngày ${D} hay chưa.`] };
  const ghi: string[] = [];
  if (ngay < start) {
    const truoc = rt.validity.thayCho(so);
    const tuong: DieuTuongUng[] = [];
    if (!truoc.length) ghi.push(`Kho không có thông tin văn bản nào được áp dụng trước ngày ${vnDate(start)} cho nội dung này. Không đoán nội dung cũ.`);
    for (const p of truoc) {
      const pv = rt.validity.vanBan(p.so_hieu);
      if (!pv || !coDieuTrongKho(rt, p.so_hieu)) { ghi.push(`Văn bản áp dụng trước đó là số ${p.so_hieu}${p.ten ? ` (${p.ten})` : ''}, nhưng kho chưa có nội dung văn bản này. Không đoán nội dung cũ.`); continue; }
      const ps = ngayCua(pv.ngay_hieu_luc);
      if (ps && ngay < ps) { ghi.push(`Văn bản trước đó số ${p.so_hieu} cũng chỉ có hiệu lực từ ${vnDate(ps)}, sau ngày sự việc; kho chưa có văn bản cũ hơn.`); continue; }
      if (!ps) ghi.push(`Nguồn không ghi ngày có hiệu lực của văn bản trước đó số ${p.so_hieu}; cần tự kiểm tra.`);
      const t = timTuongUng(rt, law, p.so_hieu, opts.cauHoi || '', opts.qv);
      if (!t.length) ghi.push(`Không tìm thấy điều tương ứng trong văn bản số ${p.so_hieu} có trong kho.`);
      tuong.push(...t);
    }
    return { ...base, muc: 'chua_hieu_luc', nhan: `Chưa có hiệu lực tại ${D} (có hiệu lực từ ${vnDate(start)})`, ghi_chu: ghi, tuong_ung: tuong };
  }
  // Đã có hiệu lực: xem đã bị thay thế trước ngày sự việc chưa.
  const reps = rt.validity.thayTheBoi(so);
  const daHet = rt.validity.the(so, vb.tinh_trang_hieu_luc).muc === 'het';
  for (const rp of reps) {
    const rv = rt.validity.vanBan(rp.so_hieu); const rs = ngayCua(rv?.ngay_hieu_luc);
    if (rs && ngay >= rs) {
      const t = coDieuTrongKho(rt, rp.so_hieu) ? timTuongUng(rt, law, rp.so_hieu, opts.cauHoi || '', opts.qv) : [];
      if (!t.length) ghi.push(coDieuTrongKho(rt, rp.so_hieu) ? `Không tìm thấy điều tương ứng trong văn bản số ${rp.so_hieu}.` : `Kho chưa có nội dung văn bản thay thế số ${rp.so_hieu}.`);
      return { ...base, muc: 'het_hieu_luc', nhan: `Đã hết hiệu lực tại ${D} (thay bằng ${rp.so_hieu} từ ${vnDate(rs)})`, ghi_chu: ghi, tuong_ung: t };
    }
    if (!rs && daHet) ghi.push(`Văn bản thay thế số ${rp.so_hieu}: kho không có ngày có hiệu lực.`);
  }
  if (daHet && !reps.some((rp) => ngayCua(rt.validity.vanBan(rp.so_hieu)?.ngay_hieu_luc))) {
    return { ...base, muc: 'khong_ro', nhan: `Không xác định được tại ${D}`, ghi_chu: [...ghi, `Văn bản đã hết hiệu lực nhưng kho không có ngày hết hiệu lực, nên không xác định được tại ngày ${D}.`] };
  }
  // Áp dụng: xem các văn bản sửa đổi có nhắc đúng điều này.
  for (const s of rt.validity.suaDoiBoi(so)) {
    const doan = rt.lawsOf(s.so_hieu).map((r) => doanSuaDieu(r.noi_dung, law.dieu)).find(Boolean) || '';
    if (!doan) continue;
    const sv = rt.validity.vanBan(s.so_hieu); const ss = ngayCua(sv?.ngay_hieu_luc);
    const ap = ss ? ss <= ngay : null;
    base.sua_doi.push({ so_hieu: s.so_hieu, ten: s.ten || sv?.ten || '', ngay_hieu_luc: ss, ap_dung: ap, doan,
      ghi_chu: ap === true ? `Có hiệu lực từ ${vnDate(ss)}, trước ngày sự việc: phần được sửa áp dụng theo đoạn sửa đổi.` : ap === false ? `Có hiệu lực từ ${vnDate(ss)}, sau ngày sự việc: áp dụng nội dung gốc của điều.` : 'Kho không có ngày có hiệu lực của văn bản sửa đổi: cần tự kiểm tra.' });
  }
  return { ...base, muc: 'ap_dung', nhan: `Áp dụng tại ${D} (có hiệu lực từ ${vnDate(start)})`, ghi_chu: ghi, tuong_ung: [] };
}

export function thoiDiemCua(rt: Retrievers, laws: LawRow[], ngay: string, opts: { cauHoi?: string; qv?: Float32Array | null } = {}): ThoiDiem {
  const kq = laws.map((l) => taiThoiDiem(rt, l, ngay, opts));
  const dem = (m: MucThoiDiem) => kq.filter((x) => x.muc === m).length;
  const parts = [`${dem('ap_dung')} điều áp dụng`, dem('chua_hieu_luc') && `${dem('chua_hieu_luc')} điều chưa có hiệu lực`, dem('het_hieu_luc') && `${dem('het_hieu_luc')} điều đã hết hiệu lực`, dem('khong_ro') && `${dem('khong_ro')} điều không xác định được`].filter(Boolean);
  return { ngay, ket_qua: kq, tom_tat: `Tại ngày ${vnDate(ngay)}: ${parts.join(', ')}.` };
}
