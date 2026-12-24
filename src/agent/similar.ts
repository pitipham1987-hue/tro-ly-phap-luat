// Vụ án tương tự theo tình huống (bản 1.4.0): người dùng mô tả sự việc, app tìm 5 vụ gần nhất trong kho,
// đếm kết quả theo chiều và luôn hiện ít nhất 1 vụ ngược chiều nếu kho có. Chạy hoàn toàn trên máy.
// Ba tín hiệu, gộp bằng Reciprocal Rank Fusion: từ khóa (BM25), theo nghĩa (vector e5, nếu có),
// và đồ thị pháp lý (vụ án áp dụng cùng điều luật với tình huống).
import type { CardVuAn, PhamVi } from '../shared/types';
import type { CaseRow, Retrievers } from '../retrieval/retrievers';
import { caseInScope } from '../shared/scope';
import { normalize, stripOcrTag } from '../shared/text';
import { queryVariants } from '../retrieval/query';
import { chieuKetQua, NGUOC, TEN_CHIEU, type ChieuKetQua } from '../retrieval/outcome';
import { caseCard, SEM } from './agent';

export interface VuAnTuongTu extends CardVuAn {
  diem: number;               // điểm gộp (0..1, so với vụ gần nhất)
  ly_do: string[];            // vì sao gần: điều luật chung, cụm từ trùng, giống nghĩa
  chieu: ChieuKetQua;
  ten_chieu: string;
  nguoc_chieu?: boolean;      // vụ có kết quả ngược chiều với đa số
  ngoai_top?: boolean;        // vụ ngược chiều lấy thêm ngoài 5 vụ gần nhất
  dieu_chung: string[];
}
export interface KetQuaTuongTu {
  tim_thay: boolean;
  vu_an: VuAnTuongTu[];
  thong_ke: { chieu: ChieuKetQua; ten: string; n: number }[];
  chieu_chinh: ChieuKetQua | '';
  nguoc_chieu: { co: boolean; ghi_chu: string };
  mau: { tong_vu_an: number; trong_pham_vi: number; ghi_chu: string };
  dieu_luat: { id: number; dieu: string; so_hieu: string; tieu_de: string }[];
}

// LEX_MIN: tỉ lệ âm tiết của mô tả có trong vụ án (không trọng số: kho nhỏ làm trọng số idf của từ phổ biến gần 0);
// LEX_REL: điểm BM25 phải đạt tỉ lệ này so với vụ có điểm cao nhất.
export const NGUONG_TT = { LEX_MIN: 0.3, LEX_REL: 0.35, SEM_MIN: SEM.FOUND - 0.04, LAW_LEX: 0.3, LAW_SEM: SEM.FOUND - 0.02, TOP: 5 };

// Cụm chung của mọi bản án, không giải thích được vì sao hai vụ giống nhau.
const CUM_CHUNG = new Set(['án lệ', 'lệ số', 'bản án', 'án số', 'tòa án', 'toà án', 'án nhân', 'nhân dân', 'quyết định', 'giám đốc', 'đốc thẩm', 'hội đồng', 'đồng thẩm', 'thẩm phán', 'sơ thẩm', 'phúc thẩm', 'kiểm thử', 'nguyên đơn', 'bị đơn', 'đơn khởi', 'vụ án', 'vụ việc']);
const STOP = new Set('và của là có các cho được trong với những một này khi thì đã về theo từ như đến tại không bị do nếu hay hoặc mà nào gì sao thế ra vào lại người việc tôi mình họ ông bà anh chị em ấy đó nay năm ngày tháng'.split(' '));

/** Cụm 2 âm tiết (có dấu) của tình huống xuất hiện trong vụ án: để giải thích vì sao gần. */
export function cumTrung(tinhHuong: string, vuAn: string, max = 4): string[] {
  const w = normalize(tinhHuong).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const src = ' ' + normalize(vuAn).replace(/[^\p{L}\p{N}]+/gu, ' ') + ' ';
  const out: string[] = [];
  for (let i = 0; i + 1 < w.length && out.length < max; i++) {
    if (STOP.has(w[i]) || STOP.has(w[i + 1]) || /\d/.test(w[i] + w[i + 1])) continue;
    const bg = `${w[i]} ${w[i + 1]}`;
    if (CUM_CHUNG.has(bg)) continue;
    if (!out.includes(bg) && src.includes(` ${bg} `)) out.push(bg);
  }
  return out;
}

function caseText(c: CaseRow) { return [c.ten, c.tom_tat, stripOcrTag(c.noi_dung_an_le || ''), stripOcrTag(c.nhan_dinh || '')].join('\n'); }

export interface TuongTuOpts { qv?: Float32Array | null; dieuIds?: number[]; limit?: number; boQua?: number[] }

export function findSimilarCases(rt: Retrievers, tinhHuong: string, scope: PhamVi = 'tat_ca', opts: TuongTuOpts = {}): KetQuaTuongTu {
  const text = String(tinhHuong || '').slice(0, 6000);
  const limit = opts.limit ?? NGUONG_TT.TOP;
  const inScope = (c: CaseRow) => caseInScope(scope, c) && !(opts.boQua || []).includes(c.id);
  const all = rt.allCases();
  const trongPhamVi = all.filter((c) => caseInScope(scope, c)).length;
  const mau = { tong_vu_an: all.length, trong_pham_vi: trongPhamVi, ghi_chu: `Mẫu ${all.length} vụ án trong kho trên máy${scope !== 'tat_ca' ? ` (${trongPhamVi} vụ thuộc phạm vi đã chọn)` : ''}, không đại diện cho toàn quốc.` };

  // 1) Từ khóa
  const lex = new Map<number, { cov: number; score: number; rank: number }>();
  for (const v of queryVariants(text)) {
    (rt.cases.search(v, inScope, 40) as any[]).forEach((h, i) => {
      const cur = lex.get(h.item.id);
      lex.set(h.item.id, { cov: Math.max(h.coverage ?? 0, cur?.cov ?? 0), score: Math.max(h.score, cur?.score ?? 0), rank: Math.min(i, cur?.rank ?? i) });
    });
  }
  const lexBest = Math.max(0, ...[...lex.values()].map((x) => x.score));
  // 2) Theo nghĩa
  const sem = new Map<number, { sim: number; rank: number }>();
  if (opts.qv && rt.hasVectors) rt.semanticCases(opts.qv, scope, 40).filter((x) => inScope(x.item)).forEach((x, i) => sem.set(x.item.id, { sim: x.sim, rank: i }));
  // 3) Đồ thị: điều luật của tình huống (cho sẵn từ tài liệu, hoặc tìm theo tình huống) -> vụ án áp dụng cùng điều
  const lawIds = new Set<number>(opts.dieuIds || []);
  if (!opts.dieuIds?.length) {
    // Điều luật gần nhất theo từ khóa (không qua ngưỡng hỏi đáp: mô tả dài hiếm khi phủ nửa số từ của một điều).
    for (const h of rt.nearLaws(text, 3) as any[]) if ((h.coverageW ?? 0) >= NGUONG_TT.LAW_LEX || (h.coverage ?? 0) >= 0.45) lawIds.add(h.item.id);
    if (opts.qv && rt.hasVectors) for (const x of rt.semanticLaws(opts.qv, 4)) if (x.sim >= NGUONG_TT.LAW_SEM) lawIds.add(x.item.id);
  }
  const byLaw = rt.graph.vuAnCuaDieu([...lawIds]);
  const graphRank = [...byLaw.entries()].filter(([id]) => { const c = rt.caseRow(id); return c && inScope(c); })
    .sort((a, b) => b[1].dieu.length - a[1].dieu.length).map(([id], i) => [id, i] as [number, number]);
  const gRank = new Map(graphRank);

  // Gộp và lọc độ liên quan tối thiểu
  const score = new Map<number, number>();
  const add = (id: number, rank: number, w = 1) => score.set(id, (score.get(id) || 0) + w / (20 + rank));
  for (const [id, x] of lex) add(id, x.rank);
  for (const [id, x] of sem) add(id, x.rank, 1.2);
  for (const [id, r] of gRank) add(id, r, 0.8);
  const lexOk = (id: number) => { const x = lex.get(id); return !!x && x.cov >= NGUONG_TT.LEX_MIN && x.score >= NGUONG_TT.LEX_REL * lexBest; };
  // Đồ thị chỉ tự đứng một mình khi điều luật được cho sẵn (trích trong tài liệu); nếu không thì chỉ cộng điểm.
  const cov = (id: number) => lex.get(id)?.cov ?? 0;
  const ok = (id: number) => lexOk(id) || (sem.get(id)?.sim ?? 0) >= NGUONG_TT.SEM_MIN || (gRank.has(id) && (!!opts.dieuIds?.length || cov(id) >= 0.2));
  // Tìm vụ ngược chiều: nới điều kiện (vụ thêm vào được ghi rõ là "thêm để đối chiếu", kèm lý do gần).
  const okRong = (id: number) => cov(id) >= 0.25 || (sem.get(id)?.sim ?? 0) >= NGUONG_TT.SEM_MIN - 0.02 || gRank.has(id);
  const all2 = [...score.entries()].sort((a, b) => b[1] - a[1]);
  const ranked = all2.filter(([id]) => ok(id));
  const best = ranked[0]?.[1] || 1;

  const dieuLuat = [...lawIds].map((id) => rt.lawById(id)).filter(Boolean).map((l) => ({ id: l!.id, dieu: l!.dieu, so_hieu: l!.so_hieu_van_ban, tieu_de: l!.tieu_de }));
  const tenDieu = new Map(dieuLuat.map((d) => [d.id, `${d.dieu} (${d.so_hieu})`]));
  const make = (id: number, s: number): VuAnTuongTu => {
    const c = rt.caseRow(id)!;
    const chieu = chieuKetQua(stripOcrTag(c.ket_qua || ''));
    const dieu_chung = (byLaw.get(id)?.dieu || []).map((d) => tenDieu.get(d) || '').filter(Boolean);
    const ly_do: string[] = [];
    if (dieu_chung.length) ly_do.push(`Cùng điều luật: ${dieu_chung.join(', ')}`);
    const cum = cumTrung(text, caseText(c));
    if (cum.length) ly_do.push(`Cụm từ trùng: ${cum.join(', ')}`);
    const si = sem.get(id)?.sim;
    if (si !== undefined && si >= NGUONG_TT.SEM_MIN) ly_do.push(`Giống nghĩa với mô tả (độ giống ${Math.round(si * 100)}%)`);
    if (!ly_do.length) ly_do.push('Trùng từ khóa với mô tả');
    return { ...caseCard(c), diem: Math.round((s / best) * 100) / 100, ly_do, chieu, ten_chieu: TEN_CHIEU[chieu], dieu_chung };
  };

  const top = ranked.slice(0, limit).map(([id, s]) => make(id, s));
  const empty: KetQuaTuongTu = { tim_thay: false, vu_an: [], thong_ke: [], chieu_chinh: '', nguoc_chieu: { co: false, ghi_chu: '' }, mau, dieu_luat: dieuLuat };
  if (!top.length) return empty;

  const dem = new Map<ChieuKetQua, number>();
  for (const v of top) dem.set(v.chieu, (dem.get(v.chieu) || 0) + 1);
  // Chiều chính: chiều nhiều nhất trong số chiều có chiều ngược (bỏ "Khác", "Đình chỉ").
  const coNguoc = [...dem.entries()].filter(([k]) => NGUOC[k].length).sort((a, b) => b[1] - a[1]);
  const chinh: ChieuKetQua | '' = coNguoc[0]?.[0] || '';
  let nguoc = { co: false, ghi_chu: '' };
  if (!chinh) nguoc.ghi_chu = 'Kết quả các vụ gần nhất không thuộc cặp chiều so sánh được (chấp nhận / không chấp nhận, giữ nguyên / sửa hoặc hủy, có tội / không phạm tội).';
  else {
    const daCo = top.filter((v) => NGUOC[chinh].includes(v.chieu));
    if (daCo.length) { for (const v of daCo) v.nguoc_chieu = true; nguoc = { co: true, ghi_chu: `Có ${daCo.length} vụ ngược chiều trong ${top.length} vụ gần nhất.` }; }
    else {
      const daLay = new Set(top.map((v) => v.id));
      const them = all2.filter(([id]) => !daLay.has(id) && okRong(id)).find(([id]) => NGUOC[chinh].includes(chieuKetQua(stripOcrTag(rt.caseRow(id)?.ket_qua || ''))));
      if (them) {
        const v = make(them[0], them[1]); v.nguoc_chieu = true; v.ngoai_top = true;
        nguoc = { co: true, ghi_chu: `${top.length} vụ gần nhất không có vụ nào ngược chiều với "${TEN_CHIEU[chinh]}"; vụ "${v.ten_chieu}" gần nhất được thêm ở cuối để đối chiếu.` };
        top.push(v);
      } else nguoc.ghi_chu = `Kho không có vụ "${NGUOC[chinh].map((x) => TEN_CHIEU[x]).join(' / ')}" gần với tình huống này.`;
    }
  }
  const thong_ke = [...dem.entries()].sort((a, b) => b[1] - a[1]).map(([chieu, n]) => ({ chieu, ten: TEN_CHIEU[chieu], n }));
  return { tim_thay: true, vu_an: top, thong_ke, chieu_chinh: chinh, nguoc_chieu: nguoc, mau, dieu_luat: dieuLuat };
}
