// Agent tổng hợp: truy xuất điều luật + vụ án, dựng câu trả lời 3 phần từ trích dẫn nguyên văn.
// Không bao giờ tự viết điều luật, số bản án, tên tòa hay kết quả: mọi thông tin lấy từ kho dữ liệu.
import type { AgentAnswer, CardVanBan, CardVuAn, KinhNghiem, PhamVi } from '../shared/types';
import { OCR_NOTE, isOcr, splitSentences, stripOcrTag, tokenize } from '../shared/text';
import type { CaseRow, LawRow, Retrievers } from '../retrieval/retrievers';
import { MIN_TOP_WEIGHTED } from '../retrieval/retrievers';
import type { LlmClient } from './llm';
import { queryVariants } from '../retrieval/query';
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

export function lawCard(r: LawRow): CardVanBan {
  return { kind: 'luat', id: r.id, ten_van_ban: r.ten_van_ban || '', so_hieu: r.so_hieu_van_ban, dieu: [r.dieu, r.khoan].filter(Boolean).join(' '), tieu_de: r.tieu_de,
    tinh_trang_hieu_luc: r.tinh_trang_hieu_luc || 'Chưa xác định', canh_bao_hieu_luc: hieuLucWarning(r.tinh_trang_hieu_luc),
    canh_bao_ocr: isOcr(r.noi_dung) ? OCR_NOTE : '', trich: stripOcrTag(r.noi_dung), nguon_url: r.nguon_url };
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
  const lawHits = rt.searchLaws(question, 3);
  const lexBest = Math.max(0, ...[...caseHits, ...lawHits].map((h: any) => h.coverageW ?? 0));
  let ok = lexBest >= MIN_TOP_WEIGHTED;
  let semLaws: LawRow[] = []; let semCases: CaseRow[] = []; let semTop = 0;
  if (qv && rt.hasVectors) {
    const sl = rt.semanticLaws(qv, 6); const sc = rt.semanticCases(qv, scope, 4);
    semTop = Math.max(0, sl[0]?.sim ?? 0, sc[0]?.sim ?? 0);
    ok = semTop >= SEM.FOUND || lexBest >= MIN_TOP_WEIGHTED;
    // Câu hỏi ngoài lĩnh vực pháp luật (nấu ăn, thời tiết...): dù trùng vài từ khóa cũng không trả lời.
    if (dom && !dom.isLegal && lexBest < SEM.LEX_OVERRIDE) ok = false;
    const keep = Math.max(SEM.FOUND - 0.02, semTop - SEM.KEEP_GAP);
    semLaws = sl.filter((x) => x.sim >= keep).map((x) => x.item);
    semCases = sc.filter((x) => x.sim >= keep).map((x) => x.item);
  }
  if (!ok) return { ok, laws: [] as LawRow[], cases: [] as CaseRow[], lexBest, semTop };
  return { ok, laws: fuse([semLaws, lawHits.map((h) => h.item)], 3), cases: fuse([semCases, caseHits.map((h) => h.item)], 3), lexBest, semTop };
}

export function buildAnswer(rt: Retrievers, question: string, scope: PhamVi, qv?: Float32Array | null, dom?: DomainScore | null): AgentAnswer {
  const r = retrieve(rt, question, scope, qv, dom);
  const cases = r.cases;
  const laws: LawRow[] = [...r.laws];
  for (const c of cases) for (const l of rt.lawsOfCase(c)) if (!laws.some((x) => x.id === l.id) && laws.length < 5) laws.push(l);

  if (!cases.length && !laws.length) return { found: false, markdown: NOT_FOUND, luat: [], vu_an: [], kinh_nghiem: [], che_do: 'cuc_bo' };

  const kn: KinhNghiem[] = [];
  for (const c of cases) {
    const src = c.noi_dung_an_le ? { t: c.noi_dung_an_le, p: 'Nội dung án lệ' } : c.nhan_dinh ? { t: c.nhan_dinh, p: 'Nhận định của Tòa' } : null;
    if (!src) continue;
    const ocr = isOcr(src.t);
    for (const s of bestSentences(stripOcrTag(src.t), queryVariants(question).join(' '), 2)) kn.push({ vu_an_id: c.id, so_hieu: c.so_hieu, phan: src.p, diem: s, ...(ocr ? { ocr } : {}) });
  }
  const luat = laws.map(lawCard);
  const vu_an = cases.map(caseCard);

  const md: string[] = [];
  md.push('### Căn cứ pháp luật');
  if (!luat.length) md.push('Không tìm thấy điều luật phù hợp trong kho dữ liệu.');
  for (const l of luat) {
    md.push(`- **${l.dieu}${l.tieu_de ? '. ' + l.tieu_de : ''}** — ${l.ten_van_ban || 'Văn bản'} (số hiệu ${l.so_hieu}) — Tình trạng hiệu lực: ${l.tinh_trang_hieu_luc}`);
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
  return { found: true, markdown: md.join('\n'), luat, vu_an, kinh_nghiem: kn, che_do: 'cuc_bo' };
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
        a.che_do = 'llm';
      }
    } catch { /* dùng chế độ cục bộ */ }
  }
  a.markdown = md;
  // Stream từng chữ
  const parts = md.match(/\S+\s*/g) || [md];
  for (const p of parts) yield { delta: p };
  yield { done: a };
}
