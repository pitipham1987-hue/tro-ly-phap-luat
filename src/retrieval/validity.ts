// Thẻ hiệu lực (bản 1.3.0): màu theo tình trạng hiệu lực và văn bản thay thế / sửa đổi.
// Chạy hoàn toàn trên máy, chỉ dựa vào dữ liệu đã thu thập từ nguồn chính thức:
//  1) Tình trạng hiệu lực ghi trên nguồn (vbpl.vn).
//  2) Câu chữ trong chính văn bản mới: điều "Hiệu lực thi hành" ghi "Luật ... số X hết hiệu lực" -> X bị thay thế.
//  3) Văn bản "sửa đổi, bổ sung ... số X" -> X đã được sửa đổi.
//  4) Không có căn cứ chữ: luật/bộ luật cùng tên, mới hơn, còn hiệu lực -> ghi rõ "văn bản mới hơn cùng tên".
// Không tự đặt số hiệu: mọi văn bản liên kết đều có số hiệu xuất hiện trong dữ liệu.
import type { MucHieuLuc, TheHieuLuc, VanBanLienKet } from '../shared/types';
import { normSoHieu, normalize } from '../shared/text';

export interface VanBanRow { so_hieu: string; ten: string; ngay_ban_hanh?: string; ngay_hieu_luc?: string; tinh_trang_hieu_luc?: string; ngay_cap_nhat?: string; ngay_thu_thap?: string }
export interface DieuRow { so_hieu_van_ban: string; dieu: string; tieu_de: string; noi_dung: string }
export interface LienKet { cu: string; moi: string; loai: 'thay_the' | 'sua_doi'; can_cu: string }

const SO_HIEU = /\d{1,4}\/\d{4}\/[A-ZĐ][A-ZĐ0-9-]*[A-ZĐ0-9]/gu;
export const key = (s: string) => normSoHieu(s).toLowerCase();

/** Phân loại chữ "tình trạng hiệu lực" trên nguồn. */
export function mucTuChu(t: string): MucHieuLuc {
  const l = normalize(t || '').trim();
  if (!l) return 'chua_ro';
  if (/chưa có hiệu lực/.test(l)) return 'chua_co';
  if (/một phần|sửa đổi|bổ sung/.test(l)) return 'sua_doi';
  if (/hết hiệu lực|bị thay thế|bãi bỏ|ngưng hiệu lực|đình chỉ|không còn hiệu lực/.test(l)) return 'het';
  if (/còn hiệu lực|có hiệu lực|đang có hiệu lực/.test(l)) return 'con';
  return 'chua_ro';
}

/** Tên gốc để so sánh văn bản cùng tên: bỏ số hiệu, năm, phần trong ngoặc. */
export function tenGoc(ten: string): string {
  return normalize(ten).replace(/\(.*?\)/g, ' ').replace(/\s+(số|năm)\s+.*$/u, '').replace(SO_HIEU, ' ').replace(/\d{4}/g, ' ').replace(/[^\p{L}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
}

/** Tìm liên kết thay thế / sửa đổi trong câu chữ các điều luật. */
export function lienKetTuNoiDung(dieu: DieuRow[], vanBan: VanBanRow[]): LienKet[] {
  const out: LienKet[] = [];
  const seen = new Set<string>();
  const push = (l: LienKet) => { const k = `${key(l.cu)}|${key(l.moi)}|${l.loai}`; if (key(l.cu) === key(l.moi) || seen.has(k)) return; seen.add(k); out.push(l); };
  for (const d of dieu) {
    const nd = String(d.noi_dung || '').replace(/\s+/g, ' ');
    const cuaDieu = `${d.dieu}${d.tieu_de ? '. ' + d.tieu_de : ''} của văn bản số ${d.so_hieu_van_ban}`;
    // Điều "Sửa đổi, bổ sung khoản 4 Điều 106 của Luật ... số X": X được sửa đổi một phần.
    if (/^(sửa đổi|bổ sung|bãi bỏ|thay thế)/i.test((d.tieu_de || '').trim())) for (const m of String(d.tieu_de).matchAll(SO_HIEU)) push({ cu: m[0], moi: d.so_hieu_van_ban, loai: 'sua_doi', can_cu: cuaDieu });
    const hieuLuc = /hiệu lực thi hành|điều khoản thi hành|thi hành$|chuyển tiếp|bãi bỏ/i.test(d.tieu_de || '');
    if (!hieuLuc) continue;
    // Tách theo khoản ("1. ...", "2. ..."): danh sách "các nghị định sau đây hết hiệu lực: a) ...; b) ..." nằm trọn trong một khoản.
    for (const khoan of nd.split(/\s(?=\d{1,2}\.\s)/)) {
      if (!/hết hiệu lực|bãi bỏ/.test(khoan)) continue;
      for (const m of khoan.matchAll(SO_HIEU)) {
        const truoc = khoan.slice(Math.max(0, m.index! - 90), m.index!);
        // "Điều 5 của Luật số X hết hiệu lực", "bãi bỏ khoản 2...", "các cụm từ tại Nghị định số X": chỉ thay đổi một phần.
        const motPhan = /(Điều|điều)\s+\d+[a-zđ]?|khoản|điểm|cụm từ|mẫu|chương|Chương|phụ lục|Phụ lục|một số/u.test(truoc.split(/[;:]/).pop() || '') || /một phần/.test(khoan);
        push({ cu: m[0], moi: d.so_hieu_van_ban, loai: motPhan ? 'sua_doi' : 'thay_the', can_cu: cuaDieu });
      }
    }
  }
  // Văn bản sửa đổi, bổ sung: số hiệu văn bản bị sửa nằm ngay trong tên hoặc trong Điều 1.
  const dieu1 = new Map<string, string>();
  for (const d of dieu) if (/^Điều 1$/.test(d.dieu)) dieu1.set(key(d.so_hieu_van_ban), String(d.noi_dung || '').slice(0, 600));
  const luatTheoTen = new Map<string, VanBanRow[]>();
  for (const v of vanBan) if (/^(bộ luật|luật|pháp lệnh)\s/i.test((v.ten || '').trim()) && !/sửa đổi|bổ sung/i.test(v.ten)) { const g = tenGoc(v.ten); luatTheoTen.set(g, [...(luatTheoTen.get(g) || []), v]); }
  for (const v of vanBan) {
    if (!/sửa đổi|bổ sung/i.test(v.ten || '')) continue;
    const src = `${v.ten} ${dieu1.get(key(v.so_hieu)) || ''}`;
    let co = false;
    for (const m of src.matchAll(SO_HIEU)) { co = true; push({ cu: m[0], moi: v.so_hieu, loai: 'sua_doi', can_cu: `Tên hoặc Điều 1 của văn bản số ${v.so_hieu}` }); }
    if (co) continue;
    // Tên không ghi số hiệu: so tên các luật được sửa với luật trong kho; chọn bản mới nhất ban hành trước văn bản sửa đổi.
    const sau = (v.ten || '').split(/\bcủa\s+(?:các\s+)?/u).slice(1).join(' của ');
    for (const ten of sau.split(/,\s*|\s+và\s+/u).map((x) => x.trim()).filter((x) => /^(bộ luật|luật|pháp lệnh)\s/i.test(x))) {
      const cands = (luatTheoTen.get(tenGoc(ten)) || []).filter((x) => (x.ngay_ban_hanh || '') < (v.ngay_ban_hanh || '9999')).sort((a, b) => (b.ngay_ban_hanh || '').localeCompare(a.ngay_ban_hanh || ''));
      if (cands[0]) push({ cu: cands[0].so_hieu, moi: v.so_hieu, loai: 'sua_doi', can_cu: `Tên văn bản số ${v.so_hieu} (đối chiếu theo tên luật được sửa)` });
    }
  }
  return out;
}

/** Luật/bộ luật cùng tên, mới hơn: chỉ dùng khi văn bản cũ đã ghi hết hiệu lực mà không có căn cứ chữ. */
export function lienKetCungTen(vanBan: VanBanRow[]): LienKet[] {
  const out: LienKet[] = [];
  const luat = vanBan.filter((v) => /^(bộ luật|luật|pháp lệnh)\s/i.test((v.ten || '').trim()) && !/sửa đổi|bổ sung/i.test(v.ten));
  for (const cu of luat) {
    if (mucTuChu(cu.tinh_trang_hieu_luc || '') !== 'het') continue;
    const g = tenGoc(cu.ten);
    const moi = luat.filter((v) => v !== cu && tenGoc(v.ten) === g && (v.ngay_ban_hanh || '') > (cu.ngay_ban_hanh || '') && mucTuChu(v.tinh_trang_hieu_luc || '') !== 'het')
      .sort((a, b) => (b.ngay_ban_hanh || '').localeCompare(a.ngay_ban_hanh || ''))[0];
    if (moi) out.push({ cu: cu.so_hieu, moi: moi.so_hieu, loai: 'thay_the', can_cu: 'Văn bản mới hơn cùng tên (suy theo tên và ngày ban hành)' });
  }
  return out;
}

export class ValidityIndex {
  private vb = new Map<string, VanBanRow>();
  private thayThe = new Map<string, VanBanLienKet[]>();
  private suaDoi = new Map<string, VanBanLienKet[]>();
  private moiCungTen = new Map<string, VanBanLienKet[]>();
  readonly lienKet: LienKet[];

  constructor(vanBan: VanBanRow[], dieu: DieuRow[], private today = new Date().toISOString().slice(0, 10)) {
    // Một văn bản có thể có ở 2 nguồn: ưu tiên bản ghi có tình trạng hiệu lực.
    for (const v of vanBan) {
      const k = key(v.so_hieu); const cur = this.vb.get(k);
      if (!cur || (!cur.tinh_trang_hieu_luc && v.tinh_trang_hieu_luc)) this.vb.set(k, v);
    }
    const all = [...this.vb.values()];
    const text = lienKetTuNoiDung(dieu, all);
    const coChu = new Set(text.filter((l) => l.loai === 'thay_the').map((l) => key(l.cu)));
    this.lienKet = [...text, ...lienKetCungTen(all).filter((l) => !coChu.has(key(l.cu)))];
    // Luật/bộ luật cùng tên, ban hành sau, chưa rõ hiệu lực: chỉ báo để người dùng tự kiểm tra, không đổi màu thẻ.
    const luat = all.filter((v) => /^(bộ luật|luật|pháp lệnh)\s/i.test((v.ten || '').trim()) && !/sửa đổi|bổ sung/i.test(v.ten));
    for (const cu of luat) {
      const g = tenGoc(cu.ten);
      const moi = luat.filter((v) => v !== cu && tenGoc(v.ten) === g && (v.ngay_ban_hanh || '') > (cu.ngay_ban_hanh || ''));
      if (moi.length) this.moiCungTen.set(key(cu.so_hieu), moi.map((v) => ({ so_hieu: v.so_hieu, ten: v.ten, can_cu: 'Văn bản cùng tên, ban hành sau' })));
    }
    for (const l of this.lienKet) {
      const m = l.loai === 'thay_the' ? this.thayThe : this.suaDoi;
      const arr = m.get(key(l.cu)) || [];
      if (!arr.some((x) => key(x.so_hieu) === key(l.moi))) arr.push({ so_hieu: this.vb.get(key(l.moi))?.so_hieu || l.moi, ten: this.vb.get(key(l.moi))?.ten || '', can_cu: l.can_cu });
      m.set(key(l.cu), arr);
    }
  }

  /** Văn bản mới đã có hiệu lực chưa (theo tình trạng hoặc ngày hiệu lực; không rõ = coi như chưa chắc). */
  private daCoHieuLuc(so: string): boolean | null {
    const v = this.vb.get(key(so)); if (!v) return null;
    const m = mucTuChu(v.tinh_trang_hieu_luc || '');
    if (m === 'con' || m === 'sua_doi') return true;
    if (m === 'chua_co') return false;
    if (v.ngay_hieu_luc) return v.ngay_hieu_luc <= this.today;
    return null;
  }

  the(soHieu: string, tinhTrang?: string): TheHieuLuc {
    const v = this.vb.get(key(soHieu));
    const tt = (tinhTrang ?? v?.tinh_trang_hieu_luc ?? '').trim();
    let muc = mucTuChu(tt);
    const thay = (this.thayThe.get(key(soHieu)) || []);
    const suaAll = this.suaDoi.get(key(soHieu)) || [];
    // Văn bản sửa đổi theo câu chữ: tính khi chưa biết là chưa có hiệu lực; đối chiếu theo tên: chỉ tính khi đã có hiệu lực.
    const sua = suaAll.filter((x) => (/theo tên/.test(x.can_cu) ? this.daCoHieuLuc(x.so_hieu) === true : this.daCoHieuLuc(x.so_hieu) !== false));
    const thayHieuLuc = thay.filter((x) => this.daCoHieuLuc(x.so_hieu) === true);
    // Nguồn không ghi tình trạng, nhưng văn bản thay thế (đã có hiệu lực) ghi rõ văn bản này hết hiệu lực.
    if (muc === 'chua_ro' && thayHieuLuc.some((x) => !/cùng tên/.test(x.can_cu))) muc = 'het';
    if ((muc === 'con' || muc === 'chua_ro') && sua.some((x) => this.daCoHieuLuc(x.so_hieu) === true)) muc = 'sua_doi';
    else if (muc === 'con' && sua.length) muc = 'sua_doi';
    const so = (xs: VanBanLienKet[]) => xs.map((x) => x.so_hieu).join(', ');
    let nhan: string;
    if (muc === 'het') nhan = thay.length ? `Hết hiệu lực, thay bằng ${so(thay)}` : (tt || 'Hết hiệu lực');
    else if (muc === 'sua_doi') nhan = sua.length ? `Đã sửa đổi bởi ${so(sua)}` : (tt || 'Có sửa đổi');
    else if (muc === 'con') nhan = 'Còn hiệu lực';
    else if (muc === 'chua_co') nhan = tt || 'Chưa có hiệu lực';
    else nhan = thay.length ? `Chưa xác định (có văn bản thay thế ${so(thay)})` : 'Chưa xác định';
    const daNeu = new Set([...thay, ...sua].map((x) => key(x.so_hieu)));
    const lienQuan = [...suaAll.filter((x) => !sua.includes(x)), ...(this.moiCungTen.get(key(soHieu)) || [])]
      .filter((x) => !daNeu.has(key(x.so_hieu)) && mucTuChu(this.vb.get(key(x.so_hieu))?.tinh_trang_hieu_luc || '') !== 'het')
      .filter((x, i, a) => a.findIndex((y) => key(y.so_hieu) === key(x.so_hieu)) === i);
    return { muc, nhan, thay_the: muc === 'con' ? [] : thay, sua_doi_boi: sua, ...(lienQuan.length ? { moi_lien_quan: lienQuan } : {}), ngay_du_lieu: String(v?.ngay_cap_nhat || v?.ngay_thu_thap || '').slice(0, 10) };
  }

  /** Văn bản có trong kho không (để giao diện mở được văn bản thay thế). */
  has(soHieu: string) { return this.vb.has(key(soHieu)); }

  /** Thuộc tính văn bản trong kho (ngày ban hành, ngày có hiệu lực, tình trạng), hoặc undefined. */
  vanBan(soHieu: string): VanBanRow | undefined { return this.vb.get(key(soHieu)); }

  /** Văn bản thay thế và văn bản sửa đổi văn bản này, không lọc theo hiệu lực (dùng cho tra luật theo thời điểm). */
  thayTheBoi(soHieu: string): VanBanLienKet[] { return this.thayThe.get(key(soHieu)) || []; }
  suaDoiBoi(soHieu: string): VanBanLienKet[] { return this.suaDoi.get(key(soHieu)) || []; }

  /** Văn bản cũ mà văn bản này thay thế (chiều ngược của "thay bằng"). */
  thayCho(soHieu: string): VanBanLienKet[] {
    const k = key(soHieu); const out: VanBanLienKet[] = [];
    for (const l of this.lienKet) if (l.loai === 'thay_the' && key(l.moi) === k && !out.some((x) => key(x.so_hieu) === key(l.cu))) out.push({ so_hieu: this.vb.get(key(l.cu))?.so_hieu || l.cu, ten: this.vb.get(key(l.cu))?.ten || '', can_cu: l.can_cu });
    return out;
  }
}
