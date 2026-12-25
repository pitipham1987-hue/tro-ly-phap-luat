// Agent tổng hợp: truy xuất điều luật + vụ án, dựng câu trả lời 3 phần từ trích dẫn nguyên văn.
// Không bao giờ tự viết điều luật, số bản án, tên tòa hay kết quả: mọi thông tin lấy từ kho dữ liệu.
import type { AgentAnswer, CardVanBan, CardVuAn, KinhNghiem, PhamVi, TheHieuLuc } from '../shared/types';
import { OCR_NOTE, isOcr, splitSentences, stripOcrTag, tokenize } from '../shared/text';
import type { CaseRow, LawRow, Retrievers } from '../retrieval/retrievers';
import { MIN_TOP_WEIGHTED } from '../retrieval/retrievers';
import type { LlmClient } from './llm';
import { queryVariants, rephraseSuggestions } from '../retrieval/query';
import { caseInScope, lawInScope, tenPhamVi } from '../shared/scope';
import type { DomainScore } from '../retrieval/domain';

export const NOT_FOUND = 'Không tìm thấy căn cứ phù hợp trong kho dữ liệu.';

export function hieuLucWarning(t: string): string {
  const l = (t || '').toLowerCase();
  if (!l) return 'Chưa xác định được tình trạng hiệu lực từ nguồn; cần kiểm tra trước khi áp dụng.';
  if (/hết hiệu lực một phần|sửa đổi|bổ sung/.test(l)) return `Văn bản có thay đổi (${t}); cần kiểm tra nội dung đã được sửa đổi.`;
  if (/hết hiệu lực|bị thay thế|bãi bỏ|ngưng hiệu lực|đình chỉ/.test(l)) return `Văn bản đã ${t.replace(/^Đã\s+/i, '').toLowerCase()}; không còn áp dụng, cần tìm văn bản thay thế.`;
  if (/chưa có hiệu lực/.test(l)) return `Văn bản ${t.toLowerCase()}.`;
  return '';
}

function excerpt(s: string, max = 420) { s = (s || '').replace(/\s+/g, ' ').trim(); return s.length > max ? s.slice(0, max).replace(/\s\S*$/, '') + '…' : s; }

function bestSentences(text: string, q: string, n: number): string[] {
  const qs = new Set(tokenize(q).filter((t) => !t.includes('_')));
  const scored = splitSentences(text).map((s, i) => {
    const ts = tokenize(s).filter((t) => !t.includes('_'));
    const hit = ts.filter((t) => qs.has(t)).length;
    return { s, i, score: hit / Math.sqrt(ts.length + 1) };
  }).filter((x) => x.s.length < 700);
  scored.sort((a, b) => b.score - a.score || a.i - b.i);
  return scored.slice(0, n).sort((a, b) => a.i - b.i).map((x) => x.s);
}

export function lawCard(r: LawRow, hl?: TheHieuLuc): CardVanBan {
  let warn = hieuLucWarning(r.tinh_trang_hieu_luc);
  if (hl?.muc === 'het' && hl.thay_the.length) warn = `Văn bản đã hết hiệu lực; văn bản thay thế: ${hl.thay_the.map((x) => `${x.ten || 'văn bản'} số ${x.so_hieu}`).join('; ')}.`;
  else if (hl?.muc === 'sua_doi' && hl.sua_doi_boi.length) warn = `Văn bản đã được sửa đổi, bổ sung bởi ${hl.sua_doi_boi.map((x) => `${x.ten || 'văn bản'} số ${x.so_hieu}`).join('; ')}; cần kiểm tra nội dung đã sửa đổi.`;
  else if (hl?.muc === 'het' && !r.tinh_trang_hieu_luc) warn = 'Văn bản mới ghi rõ văn bản này đã hết hiệu lực; không còn áp dụng.';
  return { kind: 'luat', id: r.id, ten_van_ban: r.ten_van_ban || '', so_hieu: r.so_hieu_van_ban, dieu: [r.dieu, r.khoan].filter(Boolean).join(' '), tieu_de: r.tieu_de,
    tinh_trang_hieu_luc: r.tinh_trang_hieu_luc || 'Chưa xác định', canh_bao_hieu_luc: warn,
    canh_bao_ocr: isOcr(r.noi_dung) ? OCR_NOTE : '', trich: stripOcrTag(r.noi_dung), nguon_url: r.nguon_url, ...(hl ? { hieu_luc: hl } : {}) };
}
export function caseCard(r: CaseRow): CardVuAn {
  return { kind: 'vu_an', id: r.id, so_hieu: r.so_hieu, nhom: r.nhom || 'khac', loai_ban_ghi: r.loai_ban_ghi === 'an_le' ? 'Án lệ' : 'Bản án', loai_an: r.loai_an || 'Chưa xác định',
    cap_xet_xu: r.cap_xet_xu || 'Chưa xác định', toa_an: r.toa_an || 'Chưa xác định', nam: r.nam, ket_qua: stripOcrTag(r.ket_qua) || 'Chưa bóc tách được',
    canh_bao_ocr: isOcr(r.noi_dung_an_le, r.nhan_dinh, r.ket_qua) ? OCR_NOTE : '',
    trich: [r.ten, r.tom_tat, r.noi_dung_an_le && 'Nội dung án lệ: ' + stripOcrTag(r.noi_dung_an_le)].filter(Boolean).join('\n\n'), nguon_url: r.nguon_url };
}

// Ngưỡng tìm theo nghĩa (cosin, mô hình multilingual-e5-small), đo trên seed thật: xem ghi chú trong tests và nhật ký đo.
export const SEM = { FOUND: 0.83, KEEP_GAP: 0.035, LEX_OVERRIDE: 0.75 };

/** Gộp hai danh sách xếp hạng (từ khóa, theo nghĩa) bằng Reciprocal Rank Fusion. */
function fuse<T extends { id: number }>(lists: T[][], limit: number): T[] {
  const sc = new Map<number, { item: T; s: number }>();
  for (const l of lists) l.forEach((it, i) => { const c = sc.get(it.id) || { item: it, s: 0 }; c.s += 1 / (20 + i); sc.set(it.id, c); });
  return [...sc.values()].sort((a, b) => b.s - a.s).slice(0, limit).map((x) => x.item);
}

/** Đánh giá câu hỏi: kết quả từ khóa, kết quả theo nghĩa và có đủ căn cứ để trả lời hay không. */
export function retrieve(rt: Retrievers, question: string, scope: PhamVi, qv?: Float32Array | null, dom?: DomainScore | null) {
  const caseHits = rt.searchCases(question, scope, 3);
  const lawHits = rt.searchLaws(question, 3, scope);
  const lexBest = Math.max(0, ...[...caseHits, ...lawHits].map((h: any) => h.coverageW ?? 0));
  let ok = lexBest >= MIN_TOP_WEIGHTED;
  let semLaws: LawRow[] = []; let semCases: CaseRow[] = []; let semTop = 0;
  if (qv && rt.hasVectors) {
    const sl = rt.semanticLaws(qv, 6, scope, undefined, question); const sc = rt.semanticCases(qv, scope, 4);
    semTop = Math.max(0, ...sl.map((x) => x.sim), sc[0]?.sim ?? 0);
    ok = semTop >= SEM.FOUND || lexBest >= MIN_TOP_WEIGHTED;
    // Câu hỏi ngoài lĩnh vực pháp luật (nấu ăn, thời tiết...): dù trùng vài từ khóa cũng không trả lời.
    if (dom && !dom.isLegal && lexBest < SEM.LEX_OVERRIDE) ok = false;
    const keep = Math.max(SEM.FOUND - 0.02, semTop - SEM.KEEP_GAP);
    semLaws = sl.filter((x) => x.sim >= keep).map((x) => x.item);
    semCases = sc.filter((x) => x.sim >= keep).map((x) => x.item);
  }
  if (!ok) return { ok, laws: [] as LawRow[], cases: [] as CaseRow[], lexBest, semTop };
  // Bản 1.5.2: từ khóa đủ căn cứ thì kết quả từ khóa đứng trước khi điểm gộp bằng nhau (vector theo nghĩa của câu đời thường
  // thường gần đều nhau, dễ kéo lên điều luật lạc chủ đề).
  const lexFirst = lexBest >= MIN_TOP_WEIGHTED;
  const lawLists = lexFirst ? [lawHits.map((h) => h.item), semLaws] : [semLaws, lawHits.map((h) => h.item)];
  const caseLists = lexFirst ? [caseHits.map((h) => h.item), semCases] : [semCases, caseHits.map((h) => h.item)];
  return { ok, laws: fuse(lawLists, 3), cases: fuse(caseLists, 3), lexBest, semTop };
}

/** Án lệ có liên kết "án lệ về điều này" tới một trong các điều luật (theo thứ tự điều), trong phạm vi đang chọn. */
export function anLeCuaDieu(rt: Retrievers, lawIds: number[], scope: PhamVi): CaseRow | undefined {
  for (const id of lawIds) {
    for (const [cid, x] of rt.graph.vuAnCuaDieu([id])) {
      if (!x.loai.includes('an_le_dieu')) continue;
      const c = rt.caseRow(cid);
      if (c && c.loai_ban_ghi === 'an_le' && caseInScope(scope, c)) return c;
    }
  }
  return undefined;
}

export function buildAnswer(rt: Retrievers, question: string, scope: PhamVi, qv?: Float32Array | null, dom?: DomainScore | null): AgentAnswer {
  const r = retrieve(rt, question, scope, qv, dom);
  const cases = [...r.cases];
  // Bản 1.6.0: điều luật tìm được có án lệ (đồ thị: "án lệ về điều này") mà chưa có án lệ nào trong kết quả: thêm một án lệ.
  if (!cases.some((c) => c.loai_ban_ghi === 'an_le')) {
    const al = anLeCuaDieu(rt, r.laws.map((l) => l.id), scope);
    if (al && !cases.some((c) => c.id === al.id)) cases.push(al);
  }
  const laws: LawRow[] = [...r.laws];
  // Điều luật vụ án viện dẫn: bỏ phiên bản cũ (chỉ dùng khi tra theo thời điểm), để câu trả lời thường chỉ nêu luật hiện hành.
  // Bản 1.6.0: chỉ lấy điều luật của vụ án tìm được (không lấy của án lệ thêm vào từ đồ thị), và phải thuộc phạm vi đang chọn.
  for (const c of r.cases) for (const l of rt.lawsOfCase(c)) if (!rt.isOld(l.so_hieu_van_ban) && lawInScope(scope, l) && !laws.some((x) => x.id === l.id) && laws.length < 5) laws.push(l);
  const card = (l: LawRow) => lawCard(l, rt.validity.the(l.so_hieu_van_ban, l.tinh_trang_hieu_luc));

  if (!cases.length && !laws.length) return notFound(rt, question, scope, qv, dom);

  const kn: KinhNghiem[] = [];
  for (const c of cases) {
    const src = c.noi_dung_an_le ? { t: c.noi_dung_an_le, p: 'Nội dung án lệ' } : c.nhan_dinh ? { t: c.nhan_dinh, p: 'Nhận định của Tòa' } : null;
    if (!src) continue;
    const ocr = isOcr(src.t);
    for (const s of bestSentences(stripOcrTag(src.t), queryVariants(question).join(' '), 2)) kn.push({ vu_an_id: c.id, so_hieu: c.so_hieu, phan: src.p, diem: s, ...(ocr ? { ocr } : {}) });
  }
  const luat = laws.map(card);
  // Mọi điều luật tìm được đều hết hiệu lực: nói rõ, và tìm điều tương ứng trong văn bản thay thế (nếu có trong kho).
  const tatCaHet = luat.length > 0 && luat.every((l) => l.hieu_luc?.muc === 'het');
  if (tatCaHet) {
    const moi = [...new Set(luat.flatMap((l) => l.hieu_luc!.thay_the.map((x) => x.so_hieu)))];
    if (moi.length) {
      const hits = [...(qv && rt.hasVectors ? rt.semanticLaws(qv, 2, 'tat_ca', moi).filter((x) => x.sim >= SEM.FOUND - 0.03).map((x) => x.item) : []), ...rt.searchLaws(question, 2, 'tat_ca', moi).map((h: any) => h.item)];
      for (const h of hits) if (!luat.some((x) => x.id === h.id) && luat.length < 6) luat.push(card(h));
    }
  }
  const vu_an = cases.map(caseCard);

  const md: string[] = [];
  if (tatCaHet) md.push('> ⚠️ Mọi điều luật tìm được cho câu hỏi này đều đã hết hiệu lực. Không dùng các điều này làm căn cứ; hãy xem văn bản thay thế ghi trên từng thẻ.', '');
  md.push('### Căn cứ pháp luật');
  if (!luat.length) md.push('Không tìm thấy điều luật phù hợp trong kho dữ liệu' + (scope === 'tat_ca' || scope === 'dan_su' || scope === 'hinh_su' ? '.' : ` thuộc lĩnh vực ${tenPhamVi(scope)}.`));
  for (const l of luat) {
    md.push(`- **${l.dieu}${l.tieu_de ? '. ' + l.tieu_de : ''}** — ${l.ten_van_ban || 'Văn bản'} (số hiệu ${l.so_hieu}) — Tình trạng hiệu lực: ${l.hieu_luc?.nhan || l.tinh_trang_hieu_luc}`);
    if (l.canh_bao_hieu_luc) md.push(`  - ⚠️ ${l.canh_bao_hieu_luc}`);
    if (l.canh_bao_ocr) md.push(`  - ⚠️ ${l.canh_bao_ocr}`);
  }
  md.push('', '### Vụ án tương tự');
  if (!vu_an.length) md.push('Không tìm thấy vụ án phù hợp trong kho dữ liệu' + (scope === 'tat_ca' ? '.' : ' với phạm vi đã chọn.'));
  for (const v of vu_an) {
    md.push(`- **${v.so_hieu}** — ${v.loai_ban_ghi}, ${v.loai_an}, ${v.cap_xet_xu}, ${v.toa_an}${v.nam ? ', năm ' + v.nam : ''}. Kết quả: ${excerpt(v.ket_qua, 220)}`);
    if (v.canh_bao_ocr) md.push(`  - ⚠️ ${v.canh_bao_ocr}`);
  }
  md.push('', '### Kinh nghiệm xử lý');
  if (!kn.length) md.push('Chưa có đoạn "nội dung án lệ" hoặc "nhận định của Tòa" phù hợp trong kho dữ liệu.');
  for (const k of kn) md.push(`- “${excerpt(k.diem, 500)}” *(${k.so_hieu}, ${k.phan}${k.ocr ? ', bản nhận dạng chữ OCR' : ''})*`);
  return { found: true, markdown: md.join('\n'), luat, vu_an, kinh_nghiem: kn, che_do: 'cuc_bo', pham_vi: scope, ...(tatCaHet ? { tat_ca_het_hieu_luc: true } : {}) };
}

/** Không đủ căn cứ: nói rõ, gợi ý 3 cách hỏi khác và (với câu hỏi pháp luật) điều luật gần nhất, đánh dấu "gần đúng". */
function notFound(rt: Retrievers, question: string, scope: PhamVi, qv?: Float32Array | null, dom?: DomainScore | null): AgentAnswer {
  const ngoaiLinhVuc = !!dom && !dom.isLegal;
  const near: LawRow[] = [];
  if (!ngoaiLinhVuc) {
    const sem = qv && rt.hasVectors ? rt.semanticLaws(qv, 2, scope, undefined, question).filter((x) => x.sim >= SEM.FOUND - 0.06).map((x) => x.item) : [];
    const lex = rt.nearLaws(question, 2, scope).filter((h: any) => h.coverageW >= 0.25).map((h: any) => h.item as LawRow);
    for (const l of [...sem, ...lex]) if (!near.some((x) => x.id === l.id) && near.length < 2) near.push(l);
  }
  // Gợi ý theo bảng cụm từ pháp lý vẫn hiện khi bộ phân loại lĩnh vực phân vân (ví dụ "lãi suất ngân hàng").
  const goi_y = rephraseSuggestions(question, ngoaiLinhVuc ? [] : near.map((l) => String(l.tieu_de || '')).filter(Boolean));
  const luat = near.map((l) => ({ ...lawCard(l, rt.validity.the(l.so_hieu_van_ban, l.tinh_trang_hieu_luc)), gan_dung: true }));
  const md = [NOT_FOUND];
  if (scope !== 'tat_ca') md.push(`(Phạm vi đang chọn: ${tenPhamVi(scope)}.)`);
  if (goi_y.length) md.push('', 'Có thể hỏi lại theo cách khác:', ...goi_y.map((g) => `- ${g}`));
  if (luat.length) md.push('', 'Điều luật gần nhất (gần đúng, chưa đủ căn cứ, chỉ để tự xem thêm):', ...luat.map((l) => `- ${l.dieu}${l.tieu_de ? '. ' + l.tieu_de : ''} — ${l.ten_van_ban || 'Văn bản'} (số hiệu ${l.so_hieu})`));
  return { found: false, markdown: md.join('\n'), luat, vu_an: [], kinh_nghiem: [], che_do: 'cuc_bo', pham_vi: scope, goi_y_hoi_lai: goi_y };
}

/** Kiểm tra câu LLM viết: mọi số hiệu / số Điều phải có trong nguồn đã cung cấp. */
export function llmTextIsGrounded(text: string, a: AgentAnswer): boolean {
  const corpus = [...a.luat.map((l) => `${l.dieu} ${l.so_hieu} ${l.ten_van_ban} ${l.trich}`), ...a.vu_an.map((v) => `${v.so_hieu} ${v.toa_an} ${v.trich} ${v.ket_qua}`), ...a.kinh_nghiem.map((k) => k.diem)].join('\n');
  const refs = [...text.matchAll(/Điều\s+\d+[a-zđ]?|\d{1,5}\/\d{4}\/[A-ZĐ\-]{1,12}|Án lệ số\s*\d+/gu)].map((m) => m[0].replace(/\s+/g, ' '));
  return refs.every((r) => corpus.replace(/\s+/g, ' ').includes(r));
}

export async function* answerStream(rt: Retrievers, question: string, scope: PhamVi, llm: LlmClient | null, qv?: Float32Array | null, dom?: DomainScore | null): AsyncGenerator<{ delta?: string; done?: AgentAnswer }> {
  const a = buildAnswer(rt, question, scope, qv, dom);
  let md = a.markdown;
  if (a.found && llm) {
    try {
      const sum = await llm.summarize(question, a);
      if (sum && !/Không đủ căn cứ/i.test(sum) && llmTextIsGrounded(sum, a)) {
        md = md.replace('### Kinh nghiệm xử lý', `### Kinh nghiệm xử lý\n${sum.trim()}\n\n*Các trích dẫn nguyên văn:*`);
        a.che_do = 'llm'; a.llm_nhan = llm.nhan;
      } else if (sum && !/Không đủ căn cứ/i.test(sum)) a.llm_ghi_chu = `Đoạn tóm tắt của ${llm.nhan} nêu điều luật hoặc số hiệu không có trong trích dẫn nên không dùng.`;
      else a.llm_ghi_chu = `${llm.nhan} báo không đủ căn cứ để tóm tắt.`;
    } catch (e: any) { a.llm_ghi_chu = `${llm.nhan} không trả lời được (${String(e?.message || e).slice(0, 100)}); dùng tìm kiếm cục bộ.`; }
  }
  a.markdown = md;
  // Stream từng chữ
  const parts = md.match(/\S+\s*/g) || [md];
  for (const p of parts) yield { delta: p };
  yield { done: a };
}
