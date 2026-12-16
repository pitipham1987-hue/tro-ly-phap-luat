// Hai retriever: điều luật và vụ án. Xây lại chỉ mục sau mỗi lần thu thập.
import type { Db, Row } from '../main/db';
import type { PhamVi } from '../shared/types';
import { normalize, normSoHieu } from '../shared/text';
import { Bm25 } from './bm25';
import { stripOcrTag } from '../shared/text';
import { queryVariants } from './query';

export interface LawRow extends Row { id: number; so_hieu_van_ban: string; dieu: string; khoan: string; tieu_de: string; noi_dung: string; nguon_url: string; ten_van_ban: string; tinh_trang_hieu_luc: string }
export interface CaseRow extends Row { id: number; so_hieu: string; loai_ban_ghi: string; ten: string; loai_an: string; nhom: string; cap_xet_xu: string; toa_an: string; nam: number | null; ket_qua: string; tom_tat: string; noi_dung_an_le: string; nhan_dinh: string; dieu_luat_trich: string; nguon_url: string }

export const MIN_COVERAGE = 0.5; // ít nhất một nửa từ khóa câu hỏi phải xuất hiện
// Độ phủ có trọng số idf (từ hiếm nặng hơn, từ không có trong kho cũng tính). Đo trên seed thật ngày 15/12/2026:
// câu hỏi ngoài dữ liệu có kết quả tốt nhất 0,16–0,47; câu hỏi có trong dữ liệu có kết quả tốt nhất 0,57–1,00.
export const MIN_TOP_WEIGHTED = 0.5; // kết quả tốt nhất phải đạt mức này, nếu không thì trả lời "không tìm thấy"
export const MIN_HIT_WEIGHTED = 0.3; // từng thẻ phụ phải đạt mức này

export class Retrievers {
  laws = new Bm25<LawRow>();
  cases = new Bm25<CaseRow>();
  builtAt = '';
  constructor(private db: Db) { this.rebuild(); }

  rebuild() {
    this.laws = new Bm25<LawRow>(); this.cases = new Bm25<CaseRow>();
    const lawRows = this.db.all(`SELECT d.*, COALESCE(v.ten,'') AS ten_van_ban, COALESCE(v.tinh_trang_hieu_luc,'') AS tinh_trang_hieu_luc
      FROM dieu_luat d LEFT JOIN van_ban v ON v.so_hieu_chuan = lower(d.so_hieu_van_ban) AND v.nguon = d.nguon`) as LawRow[];
    for (const r of lawRows) this.laws.add(r, [{ text: r.tieu_de, weight: 3 }, { text: r.ten_van_ban, weight: 1 }, { text: stripOcrTag(r.noi_dung), weight: 1 }]);
    this.laws.finish();
    for (const r of this.db.all('SELECT * FROM vu_an') as CaseRow[]) {
      this.cases.add(r, [{ text: r.ten, weight: 3 }, { text: r.tom_tat, weight: 2 }, { text: stripOcrTag(r.noi_dung_an_le), weight: 2 }, { text: stripOcrTag(r.nhan_dinh), weight: 1 }, { text: r.loai_an, weight: 1 }]);
    }
    this.cases.finish();
    this.builtAt = new Date().toISOString();
    this.db.setMeta('chi_muc_cap_nhat_luc', this.builtAt);
    this.db.setMeta('chi_muc_can_xay_lai', '0');
  }

  /** Tìm với từng biến thể câu hỏi (câu đã làm sạch, câu đã đổi sang thuật ngữ), gộp theo bản ghi, giữ lần khớp tốt nhất. */
  private multi<T extends { id: number }>(idx: Bm25<T>, q: string, f: ((x: T) => boolean) | undefined, limit: number) {
    const best = new Map<number, any>();
    for (const v of queryVariants(q)) {
      for (const h of idx.search(v, f, limit * 2) as any[]) {
        if (!(h.coverage >= MIN_COVERAGE && h.coverageW >= MIN_HIT_WEIGHTED)) continue;
        const cur = best.get(h.item.id);
        if (!cur || h.coverageW > cur.coverageW || (h.coverageW === cur.coverageW && h.score > cur.score)) best.set(h.item.id, h);
      }
    }
    return [...best.values()].sort((a, b) => b.score - a.score).slice(0, limit);
  }

  searchCases(q: string, scope: PhamVi, limit = 3) {
    const f = (r: CaseRow) => scope === 'tat_ca' ? true : r.nhom === scope;
    return this.multi(this.cases, q, f, limit);
  }

  searchLaws(q: string, limit = 4) {
    return this.multi(this.laws, q, undefined, limit);
  }

  /** Điều luật mà vụ án viện dẫn và đã có trong kho. */
  lawsOfCase(c: CaseRow): LawRow[] {
    const out: LawRow[] = [];
    for (const cite of JSON.parse(c.dieu_luat_trich || '[]') as string[]) {
      const m = cite.match(/^(Điều \S+)\s+(.*)$/u); if (!m) continue;
      const map = this.db.get('SELECT so_hieu_van_ban FROM anh_xa_luat WHERE luat_chuan=?', [normalize(m[2])]);
      if (!map) continue;
      const row = this.db.get(`SELECT d.*, COALESCE(v.ten,'') AS ten_van_ban, COALESCE(v.tinh_trang_hieu_luc,'') AS tinh_trang_hieu_luc FROM dieu_luat d
        LEFT JOIN van_ban v ON v.so_hieu_chuan = lower(d.so_hieu_van_ban) AND v.nguon = d.nguon WHERE d.so_hieu_van_ban=? AND d.dieu=?`, [normSoHieu(map.so_hieu_van_ban), m[1]]);
      if (row && !out.some((x) => x.id === row.id)) out.push(row as LawRow);
    }
    return out;
  }
}
