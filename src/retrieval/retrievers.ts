// Hai retriever: điều luật và vụ án. Xây lại chỉ mục sau mỗi lần thu thập.
import type { Db, Row } from '../main/db';
import type { PhamVi } from '../shared/types';
import { normalize, normSoHieu } from '../shared/text';
import { Bm25 } from './bm25';
import { stripOcrTag } from '../shared/text';
import { queryVariants } from './query';
import { dot, fromBlob } from './embed';
import { ValidityIndex } from './validity';
import { caseInScope, lawInScope } from '../shared/scope';
import { LegalGraph, buildEdges, saveEdges, type Canh } from './graph';

export interface LawRow extends Row { id: number; so_hieu_van_ban: string; dieu: string; khoan: string; tieu_de: string; noi_dung: string; nguon_url: string; ten_van_ban: string; tinh_trang_hieu_luc: string }
export interface CaseRow extends Row { id: number; so_hieu: string; loai_ban_ghi: string; ten: string; loai_an: string; nhom: string; cap_xet_xu: string; toa_an: string; nam: number | null; ket_qua: string; tom_tat: string; noi_dung_an_le: string; nhan_dinh: string; dieu_luat_trich: string; nguon_url: string }

export const MIN_COVERAGE = 0.5; // ít nhất một nửa từ khóa câu hỏi phải xuất hiện
// Độ phủ có trọng số idf (từ hiếm nặng hơn, từ không có trong kho cũng tính). Đo trên seed thật ngày 15/12/2026:
// câu hỏi ngoài dữ liệu có kết quả tốt nhất 0,16–0,47; câu hỏi có trong dữ liệu có kết quả tốt nhất 0,57–1,00.
export const MIN_TOP_WEIGHTED = 0.5; // kết quả tốt nhất phải đạt mức này, nếu không thì trả lời "không tìm thấy"
export const MIN_HIT_WEIGHTED = 0.3; // từng thẻ phụ phải đạt mức này

export class Retrievers {
  laws = new Bm25<LawRow>();
  /** Bản 1.5.2: phiên bản cũ có chỉ mục từ khóa riêng, để thống kê từ của kho hiện hành không bị văn bản cũ làm lệch. */
  lawsOld = new Bm25<LawRow>();
  cases = new Bm25<CaseRow>();
  builtAt = '';
  /** Vector theo nghĩa (nếu kho đã có): id bản ghi -> vector đã chuẩn hóa. */
  lawVec = new Map<number, Float32Array>();
  caseVec = new Map<number, Float32Array>();
  private lawByIdMap = new Map<number, LawRow>();
  private lawsBySo = new Map<string, LawRow[]>();
  private caseById = new Map<number, CaseRow>();
  /** Thẻ hiệu lực: tình trạng + văn bản thay thế / sửa đổi (tính lại mỗi lần xây chỉ mục). */
  validity = new ValidityIndex([], []);
  /** Đồ thị pháp lý cục bộ (bản 1.4.0): vụ án - điều luật - văn bản. */
  graph = new LegalGraph([], new Map(), new Map(), new Map());
  /** Văn bản cũ chỉ dùng cho tra luật theo thời điểm (bản 1.5.0): không đưa vào câu trả lời thường. */
  oldSet = new Set<string>();
  constructor(private db: Db) { this.rebuild(); }

  rebuild() {
    this.laws = new Bm25<LawRow>(); this.lawsOld = new Bm25<LawRow>(); this.cases = new Bm25<CaseRow>();
    this.oldSet = new Set(this.db.all('SELECT so_hieu_chuan FROM phien_ban_cu').map((r) => String(r.so_hieu_chuan)));
    const lawRows = this.db.all(`SELECT d.*, COALESCE(v.ten,'') AS ten_van_ban, COALESCE(v.tinh_trang_hieu_luc,'') AS tinh_trang_hieu_luc
      FROM dieu_luat d LEFT JOIN van_ban v ON v.so_hieu_chuan = lower(d.so_hieu_van_ban) AND v.nguon = d.nguon`) as LawRow[];
    this.lawByIdMap = new Map(lawRows.map((r) => [r.id, r]));
    this.lawsBySo = new Map();
    for (const r of lawRows) { const k = normSoHieu(r.so_hieu_van_ban).toLowerCase(); const a = this.lawsBySo.get(k) || []; a.push(r); this.lawsBySo.set(k, a); }
    for (const r of lawRows) (this.oldSet.has(normSoHieu(r.so_hieu_van_ban).toLowerCase()) ? this.lawsOld : this.laws).add(r, [{ text: r.tieu_de, weight: 3 }, { text: r.ten_van_ban, weight: 1 }, { text: stripOcrTag(r.noi_dung), weight: 1 }]);
    this.laws.finish(); this.lawsOld.finish();
    this.validity = new ValidityIndex(this.db.all('SELECT so_hieu, ten, ngay_ban_hanh, ngay_hieu_luc, tinh_trang_hieu_luc, ngay_cap_nhat, ngay_thu_thap FROM van_ban') as any[], lawRows as any[]);
    const caseRows = this.db.all('SELECT * FROM vu_an') as CaseRow[];
    this.caseById = new Map(caseRows.map((r) => [r.id, r]));
    this.lawVec = new Map(); this.caseVec = new Map();
    for (const r of this.db.all('SELECT ref_id, v FROM vec_dieu_luat')) if (r.v) this.lawVec.set(r.ref_id, fromBlob(r.v));
    for (const r of this.db.all('SELECT ref_id, v FROM vec_vu_an')) if (r.v) this.caseVec.set(r.ref_id, fromBlob(r.v));
    for (const r of caseRows) {
      this.cases.add(r, [{ text: r.ten, weight: 3 }, { text: r.tom_tat, weight: 2 }, { text: stripOcrTag(r.noi_dung_an_le), weight: 2 }, { text: stripOcrTag(r.nhan_dinh), weight: 1 }, { text: r.loai_an, weight: 1 }]);
    }
    this.cases.finish();
    const vbRows = this.db.all('SELECT so_hieu, ten, tinh_trang_hieu_luc FROM van_ban');
    const vbMap = new Map<string, Row>();
    for (const v of vbRows) { const k = normSoHieu(v.so_hieu).toLowerCase(); if (!vbMap.has(k) || (!vbMap.get(k)!.tinh_trang_hieu_luc && v.tinh_trang_hieu_luc)) vbMap.set(k, v); }
    const edges = buildEdges(this.db, lawRows, caseRows, this.validity.lienKet);
    saveEdges(this.db, edges);
    const vbpl = this.db.all("SELECT tu_loai, tu, den_loai, den, loai, can_cu, nguon_du_lieu FROM lien_ket WHERE nguon_du_lieu='vbpl'") as Canh[];
    this.graph = new LegalGraph([...edges, ...vbpl], this.lawByIdMap, this.caseById, vbMap);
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
    const f = (r: CaseRow) => caseInScope(scope, r);
    return this.multi(this.cases, q, f, limit);
  }

  /** Tìm điều luật; scope lọc theo lĩnh vực (Dân sự, Hình sự không lọc điều luật), soHieu giới hạn trong các văn bản cho trước. */
  searchLaws(q: string, limit = 4, scope: PhamVi = 'tat_ca', soHieu?: string[]) {
    const f = this.lawFilter(scope, soHieu);
    const hits = this.multi(this.laws, q, f, limit);
    // Giới hạn trong văn bản cho trước có phiên bản cũ (tra theo thời điểm): tìm thêm trong chỉ mục văn bản cũ.
    if (soHieu?.some((x) => this.isOld(x)) && this.lawsOld.size) hits.push(...this.multi(this.lawsOld, q, f, limit));
    return hits.sort((a, b) => b.score - a.score).slice(0, limit);
  }
  /** Chỉ mục từ khóa chứa điều luật này (hiện hành hoặc phiên bản cũ). */
  lawIndexOf(id: number): Bm25<LawRow> { const r = this.lawByIdMap.get(id); return r && this.isOld(r.so_hieu_van_ban) ? this.lawsOld : this.laws; }

  lawFilter(scope: PhamVi, soHieu?: string[]): ((r: LawRow) => boolean) | undefined {
    const set = soHieu ? new Set(soHieu.map((s) => normSoHieu(s).toLowerCase())) : null;
    // Giới hạn trong văn bản cho trước (kể cả phiên bản cũ, khi tra theo thời điểm); nếu không, bỏ phiên bản cũ.
    if (set) return (r: LawRow) => set.has(normSoHieu(r.so_hieu_van_ban).toLowerCase()) && lawInScope(scope, r);
    const old = this.oldSet;
    if (!old.size && scope === 'tat_ca') return undefined;
    return (r: LawRow) => !old.has(normSoHieu(r.so_hieu_van_ban).toLowerCase()) && lawInScope(scope, r);
  }

  /** Văn bản là phiên bản cũ (chỉ để tra theo thời điểm). */
  isOld(soHieu: string) { return this.oldSet.has(normSoHieu(soHieu).toLowerCase()); }

  /** Các kết quả từ khóa tốt nhất KHÔNG lọc ngưỡng (để hiện "gần đúng" khi không đủ căn cứ). */
  nearLaws(q: string, limit = 2, scope: PhamVi = 'tat_ca') {
    const f = this.lawFilter(scope);
    const best = new Map<number, any>();
    for (const v of queryVariants(q)) for (const h of this.laws.search(v, f, limit * 2) as any[]) {
      const cur = best.get(h.item.id); if (!cur || h.coverageW > cur.coverageW) best.set(h.item.id, h);
    }
    return [...best.values()].sort((a, b) => b.coverageW - a.coverageW || b.score - a.score).slice(0, limit);
  }

  lawById(id: number) { return this.lawByIdMap.get(id); }
  /** Các điều của một văn bản có trong kho. */
  lawsOf(soHieu: string): LawRow[] { return this.lawsBySo.get(normSoHieu(soHieu).toLowerCase()) || []; }
  searchLawsCount(soHieu: string): number { return this.lawsOf(soHieu).length; }
  caseRow(id: number) { return this.caseById.get(id); }
  allCases(): CaseRow[] { return [...this.caseById.values()]; }

  get hasVectors() { return this.lawVec.size > 0; }

  /** Tìm theo nghĩa: độ tương đồng cosin giữa vector câu hỏi và vector bản ghi. */
  semanticLaws(qv: Float32Array, limit = 5, scope: PhamVi = 'tat_ca', soHieu?: string[]) {
    const out: { item: LawRow; sim: number }[] = [];
    const f = this.lawFilter(scope, soHieu);
    for (const [id, v] of this.lawVec) { const it = this.lawByIdMap.get(id); if (it && (!f || f(it))) out.push({ item: it, sim: dot(qv, v) }); }
    return out.sort((a, b) => b.sim - a.sim).slice(0, limit);
  }
  semanticCases(qv: Float32Array, scope: PhamVi, limit = 3) {
    const out: { item: CaseRow; sim: number }[] = [];
    for (const [id, v] of this.caseVec) { const it = this.caseById.get(id); if (it && caseInScope(scope, it)) out.push({ item: it, sim: dot(qv, v) }); }
    return out.sort((a, b) => b.sim - a.sim).slice(0, limit);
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
