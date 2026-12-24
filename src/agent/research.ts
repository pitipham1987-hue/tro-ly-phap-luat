// Nghiên cứu sâu nhiều bước (bản 1.5.0): với câu hỏi phức tạp, app lập kế hoạch 3–6 bước, chạy từng bước trên kho
// trên máy, rồi viết báo cáo có trích dẫn đánh số [n]. Mọi trích dẫn trỏ về điều luật / vụ án có trong kho.
// Lập kế hoạch: theo quy tắc (luôn có), hoặc nhờ mô hình (Ollama trên máy hoặc dịch vụ đã cấu hình) nếu có.
// Kết luận: ghép từ các phát hiện (luôn có); nếu có mô hình, mô hình viết đoạn tổng hợp và phải qua kiểm tra trích dẫn.
import type { PhamVi, TheHieuLuc } from '../shared/types';
import type { LawRow, Retrievers } from '../retrieval/retrievers';
import type { DomainScore } from '../retrieval/domain';
import type { LlmClient } from './llm';
import { buildAnswer } from './agent';
import { findSimilarCases } from './similar';
import { normalize, splitSentences, stripOcrTag, tokenize } from '../shared/text';
import { thoiDiemCua, vnDate, type ThoiDiem } from '../retrieval/timepoint';

export type LoaiBuoc = 'luat' | 'vu_an' | 'hieu_luc';
export interface BuocNC { so: number; tieu_de: string; cau_tim: string; loai: LoaiBuoc; /** Câu tìm dự phòng, thử lần lượt khi câu chính không đủ căn cứ. */ cau_phu?: string[] }
export interface NguonNC { so: number; kind: 'luat' | 'vu_an'; id: number; nhan: string; so_hieu: string; trich: string; nguon_url: string; hieu_luc?: TheHieuLuc }
export interface DiemNC { text: string; nguon: number[] }
export interface KetQuaBuoc { buoc: BuocNC; tim_thay: boolean; diem: DiemNC[]; ghi_chu: string }
export interface BaoCaoNC {
  cau_hoi: string; pham_vi: PhamVi; ngay_su_viec: string;
  ke_hoach: BuocNC[]; lap_ke_hoach: 'mo_hinh' | 'quy_tac';
  buoc: KetQuaBuoc[]; nguon: NguonNC[];
  ket_luan: DiemNC[]; ket_luan_che_do: 'mo_hinh' | 'cuc_bo'; mo_hinh?: string; ghi_chu_mo_hinh?: string;
  thoi_diem?: ThoiDiem; tao_luc: string;
}

export const MIN_BUOC = 3; export const MAX_BUOC = 6;

/* ---------------- Lập kế hoạch theo quy tắc ---------------- */
const KHIA_CANH: { re: RegExp; tieu_de: string; tim: string }[] = [
  { re: /thời hiệu|thời hạn|bao lâu|quá hạn|hết hạn/, tieu_de: 'Thời hiệu, thời hạn', tim: 'thời hiệu khởi kiện thời hạn' },
  { re: /thẩm quyền|tòa nào|toà nào|nộp ở đâu|cơ quan nào|ở đâu giải quyết/, tieu_de: 'Thẩm quyền giải quyết', tim: 'thẩm quyền giải quyết của tòa án' },
  { re: /thủ tục|hồ sơ|trình tự|khởi kiện|đơn kiện|nộp đơn/, tieu_de: 'Thủ tục, hồ sơ khởi kiện', tim: 'thủ tục khởi kiện đơn khởi kiện' },
  { re: /bồi thường|thiệt hại|đền bù/, tieu_de: 'Bồi thường thiệt hại', tim: 'bồi thường thiệt hại' },
  { re: /hình phạt|phạt tù|mức phạt|tội gì|bị xử lý|truy cứu/, tieu_de: 'Tội danh và hình phạt', tim: 'tội hình phạt phạt tù' },
  { re: /án phí|lệ phí|chi phí/, tieu_de: 'Án phí, lệ phí', tim: 'án phí lệ phí' },
  { re: /chứng cứ|chứng minh|bằng chứng/, tieu_de: 'Chứng cứ, chứng minh', tim: 'chứng cứ nghĩa vụ chứng minh' },
  { re: /hòa giải|hoà giải|thương lượng/, tieu_de: 'Hòa giải', tim: 'hòa giải tranh chấp' },
];
const HOI = /(?<![\p{L}])(không|thế nào|ra sao|như thế nào|có được không|được không|gì|nào|bao nhiêu|có phải|hay không|vậy|ạ|nhỉ|và|thì|nếu|tôi|mình|muốn|xin hỏi|cho hỏi|làm sao|giúp)(?![\p{L}])|[?]/gu;

/** Chủ đề chính của câu hỏi: bỏ từ hỏi và cụm khía cạnh, giữ tối đa 12 âm tiết. */
export function chuDe(q: string): string {
  let t = normalize(q).replace(HOI, ' ');
  for (const k of KHIA_CANH) t = t.replace(k.re, ' ');
  return t.replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim().split(' ').slice(0, 12).join(' ');
}

export function lapKeHoachQuyTac(q: string): BuocNC[] {
  const cau = q.replace(/\s+/g, ' ').trim();
  const l = normalize(cau); const topic = chuDe(cau);
  const steps: Omit<BuocNC, 'so'>[] = [{ tieu_de: 'Căn cứ pháp luật chính', cau_tim: cau, loai: 'luat', cau_phu: [topic] }];
  // Các vế của câu hỏi ghép ("... và ...", "...; ...", nhiều dấu hỏi).
  const ve = cau.split(/[?;]|\s(?:và|đồng thời|ngoài ra|bên cạnh đó)\s/iu).map((x) => x.trim()).filter((x) => tokenize(x).length >= 4 && normalize(x) !== l);
  const giua: Omit<BuocNC, 'so'>[] = [];
  for (const k of KHIA_CANH) if (k.re.test(l)) giua.push({ tieu_de: k.tieu_de, cau_tim: `${k.tim} ${topic}`.trim(), loai: 'luat', cau_phu: [`${k.tim} ${topic.split(' ').slice(0, 4).join(' ')}`.trim(), k.tim] });
  for (const v of ve) if (!KHIA_CANH.some((k) => k.re.test(normalize(v)))) giua.push({ tieu_de: `Vấn đề: ${v.length > 70 ? v.slice(0, 70).replace(/\s\S*$/, '') + '…' : v}`, cau_tim: v, loai: 'luat', cau_phu: [chuDe(v)] });
  steps.push(...giua.slice(0, MAX_BUOC - 3));
  steps.push({ tieu_de: 'Vụ án tương tự và kết quả xét xử', cau_tim: cau, loai: 'vu_an' });
  steps.push({ tieu_de: 'Kiểm tra hiệu lực các văn bản đã dùng', cau_tim: '', loai: 'hieu_luc' });
  return steps.slice(0, MAX_BUOC).map((s, i) => ({ ...s, so: i + 1 }));
}

/** Kế hoạch do mô hình đề xuất: 1–3 câu hỏi con về luật; kiểm tra chặt, sai định dạng thì dùng quy tắc. */
export function hopNhatKeHoachMoHinh(q: string, raw: string): BuocNC[] | null {
  let j: any;
  try { j = JSON.parse((raw.match(/\{[\s\S]*\}/) || [''])[0]); } catch { return null; }
  const arr = Array.isArray(j?.buoc) ? j.buoc : null; if (!arr) return null;
  const con = arr.map((x: any) => ({ tieu_de: String(x?.tieu_de || '').trim().slice(0, 90), cau_tim: String(x?.cau_tim || '').trim().slice(0, 240) }))
    .filter((x: any) => x.tieu_de && tokenize(x.cau_tim).length >= 2 && !/https?:|<|>/.test(x.tieu_de + x.cau_tim)).slice(0, 3);
  if (!con.length) return null;
  const steps: Omit<BuocNC, 'so'>[] = [{ tieu_de: 'Căn cứ pháp luật chính', cau_tim: q.trim(), loai: 'luat', cau_phu: [chuDe(q)] }, ...con.map((c: any) => ({ ...c, loai: 'luat' as const, cau_phu: [chuDe(c.cau_tim)] })),
    { tieu_de: 'Vụ án tương tự và kết quả xét xử', cau_tim: q.trim(), loai: 'vu_an' }, { tieu_de: 'Kiểm tra hiệu lực các văn bản đã dùng', cau_tim: '', loai: 'hieu_luc' }];
  return steps.slice(0, MAX_BUOC).map((s, i) => ({ ...s, so: i + 1 }));
}
const PLAN_SYSTEM = 'Bạn lập kế hoạch tra cứu pháp luật Việt Nam. Chia câu hỏi thành 1 đến 3 câu hỏi con cụ thể về quy định pháp luật cần tra (ví dụ thời hiệu, thẩm quyền, điều kiện, nghĩa vụ). Không trả lời câu hỏi, không nêu số điều luật. Chỉ trả về JSON đúng dạng {"buoc":[{"tieu_de":"...","cau_tim":"..."}]}, viết tiếng Việt.';

/* ---------------- Chạy ---------------- */
function excerpt(s: string, max = 360) { s = (s || '').replace(/\s+/g, ' ').trim(); return s.length > max ? s.slice(0, max).replace(/\s\S*$/, '') + '…' : s; }
function cauKhop(text: string, q: string): string {
  const qs = new Set(tokenize(q).filter((t) => !t.includes('_')));
  const best = splitSentences(stripOcrTag(text)).filter((s) => s.length < 600).map((s, i) => ({ s, i, sc: tokenize(s).filter((t) => qs.has(t)).length / Math.sqrt(tokenize(s).length + 1) }))
    .sort((a, b) => b.sc - a.sc || a.i - b.i)[0];
  return excerpt(best?.s || text, 360);
}

export interface ResearchOpts {
  scope: PhamVi; ngay?: string; llm?: LlmClient | null;
  embed?: ((q: string) => Promise<Float32Array | null>) | null;
  domain?: ((qv: Float32Array) => DomainScore | null) | null;
  onProgress?: (p: { buoc?: number; tong?: number; trang_thai: string; ke_hoach?: BuocNC[] }) => void;
}

export async function nghienCuu(rt: Retrievers, cauHoi: string, o: ResearchOpts): Promise<BaoCaoNC> {
  const q = cauHoi.replace(/\s+/g, ' ').trim();
  let keHoach = lapKeHoachQuyTac(q); let lap: BaoCaoNC['lap_ke_hoach'] = 'quy_tac';
  o.onProgress?.({ trang_thai: 'Đang lập kế hoạch…' });
  if (o.llm) {
    try { const m = hopNhatKeHoachMoHinh(q, await o.llm.complete(PLAN_SYSTEM, `Câu hỏi: ${q}`, { maxTokens: 400, json: true, timeoutMs: 120000 })); if (m && m.length >= MIN_BUOC) { keHoach = m; lap = 'mo_hinh'; } } catch { /* dùng quy tắc */ }
  }
  o.onProgress?.({ trang_thai: 'Đã lập kế hoạch', ke_hoach: keHoach, tong: keHoach.length });
  const nguon: NguonNC[] = [];
  const lawsDung: LawRow[] = [];
  const themLuat = (l: LawRow): number => {
    const c = nguon.find((x) => x.kind === 'luat' && x.id === l.id); if (c) return c.so;
    const hl = rt.validity.the(l.so_hieu_van_ban, l.tinh_trang_hieu_luc);
    nguon.push({ so: nguon.length + 1, kind: 'luat', id: l.id, nhan: `${l.dieu}${l.tieu_de ? '. ' + l.tieu_de : ''} — ${l.ten_van_ban || 'Văn bản'} (số hiệu ${l.so_hieu_van_ban})`, so_hieu: l.so_hieu_van_ban, trich: stripOcrTag(l.noi_dung || ''), nguon_url: l.nguon_url, hieu_luc: hl });
    lawsDung.push(l); return nguon.length;
  };
  const themVuAn = (id: number): number => {
    const c = nguon.find((x) => x.kind === 'vu_an' && x.id === id); if (c) return c.so;
    const v = rt.caseRow(id)!;
    nguon.push({ so: nguon.length + 1, kind: 'vu_an', id, nhan: `${v.so_hieu} — ${v.loai_ban_ghi === 'an_le' ? 'Án lệ' : 'Bản án'}, ${v.toa_an || 'tòa án chưa rõ'}${v.nam ? ', năm ' + v.nam : ''}`, so_hieu: v.so_hieu, trich: stripOcrTag(v.ket_qua || ''), nguon_url: v.nguon_url });
    return nguon.length;
  };
  const ketQua: KetQuaBuoc[] = [];
  let thoiDiem: ThoiDiem | undefined;
  for (const b of keHoach) {
    o.onProgress?.({ buoc: b.so, tong: keHoach.length, trang_thai: `Bước ${b.so}/${keHoach.length}: ${b.tieu_de}` });
    let qv: Float32Array | null = null; let dom: DomainScore | null = null;
    if (b.loai !== 'hieu_luc' && o.embed) { try { qv = await o.embed(b.cau_tim); dom = qv && o.domain ? o.domain(qv) : null; } catch { qv = null; } }
    if (b.loai === 'luat') {
      // Câu chính trước, rồi các câu dự phòng ngắn hơn (câu dài, nhiều vế thường không đủ độ phủ từ khóa).
      const thu = [b.cau_tim, ...(b.cau_phu || [])].map((x) => x.trim()).filter((x, i, arr) => x && arr.indexOf(x) === i);
      let a = buildAnswer(rt, thu[0], o.scope, qv, dom); let dung = thu[0];
      for (const t of thu.slice(1)) { if (a.found && a.luat.length) break; a = buildAnswer(rt, t, o.scope, null, null); dung = t; }
      if (!a.found || !a.luat.length) { ketQua.push({ buoc: b, tim_thay: false, diem: [], ghi_chu: 'Không tìm thấy căn cứ phù hợp trong kho dữ liệu cho bước này.' }); continue; }
      const ghiChuTim = dung !== thu[0] ? `Không đủ căn cứ với câu đầy đủ; kết quả tìm theo «${dung}», cần tự đối chiếu với tình huống.` : '';
      const diem: DiemNC[] = [];
      for (const l of a.luat.slice(0, 3)) {
        const row = rt.lawById(l.id); if (!row) continue;
        const n = themLuat(row);
        diem.push({ text: `${l.dieu}${l.tieu_de ? ' (' + l.tieu_de + ')' : ''} của ${l.ten_van_ban || 'văn bản số ' + l.so_hieu}: “${cauKhop(row.noi_dung, dung)}”`, nguon: [n] });
      }
      for (const k of a.kinh_nghiem.slice(0, 1)) diem.push({ text: `Kinh nghiệm xét xử: “${excerpt(k.diem, 320)}”`, nguon: [themVuAn(k.vu_an_id)] });
      ketQua.push({ buoc: b, tim_thay: diem.length > 0, diem, ghi_chu: [ghiChuTim, a.tat_ca_het_hieu_luc ? 'Mọi điều luật tìm được ở bước này đều đã hết hiệu lực.' : ''].filter(Boolean).join(' ') });
    } else if (b.loai === 'vu_an') {
      const r = findSimilarCases(rt, b.cau_tim, o.scope, { qv });
      if (!r.tim_thay) { ketQua.push({ buoc: b, tim_thay: false, diem: [], ghi_chu: 'Không tìm thấy vụ án tương tự trong kho dữ liệu.' }); continue; }
      const diem: DiemNC[] = [];
      if (r.thong_ke.length) diem.push({ text: `Trong ${r.vu_an.length} vụ gần nhất: ${r.thong_ke.map((t) => `${t.n} vụ ${t.ten.toLowerCase()}`).join(', ')}. ${r.mau.ghi_chu}`.trim(), nguon: r.vu_an.map((v) => themVuAn(v.id)) });
      for (const v of r.vu_an.slice(0, 3)) diem.push({ text: `${v.so_hieu} (${v.cap_xet_xu}, ${v.toa_an}${v.nam ? ', ' + v.nam : ''}): ${excerpt(v.ket_qua, 240)}`, nguon: [themVuAn(v.id)] });
      ketQua.push({ buoc: b, tim_thay: true, diem, ghi_chu: r.nguoc_chieu.ghi_chu || '' });
    } else {
      const diem: DiemNC[] = [];
      for (const s of nguon.filter((x) => x.kind === 'luat')) {
        const hl = s.hieu_luc!;
        if (hl.muc === 'het') diem.push({ text: `Văn bản số ${s.so_hieu} đã hết hiệu lực${hl.thay_the.length ? `, thay bằng ${hl.thay_the.map((x) => x.so_hieu).join(', ')}` : ''}: không dùng làm căn cứ.`, nguon: [s.so] });
        else if (hl.muc === 'sua_doi') diem.push({ text: `Văn bản số ${s.so_hieu}: ${hl.nhan}; cần đọc phần đã sửa.`, nguon: [s.so] });
        else if (hl.muc === 'chua_ro') diem.push({ text: `Văn bản số ${s.so_hieu}: chưa xác định được tình trạng hiệu lực từ nguồn; cần tự kiểm tra.`, nguon: [s.so] });
      }
      if (o.ngay && lawsDung.length) {
        thoiDiem = thoiDiemCua(rt, lawsDung, o.ngay, { cauHoi: q });
        diem.push({ text: thoiDiem.tom_tat, nguon: [] });
        for (const k of thoiDiem.ket_qua) if (k.muc !== 'ap_dung') {
          const n = nguon.find((x) => x.kind === 'luat' && x.id === k.law_id)?.so;
          const tu = k.tuong_ung.map((t) => { const row = rt.lawById(t.id); return row ? `${t.dieu} của văn bản số ${t.so_hieu} [${themLuat(row)}] (${t.cach_tim.toLowerCase()})` : ''; }).filter(Boolean);
          diem.push({ text: `${k.dieu} văn bản số ${k.so_hieu}: ${k.nhan}.${tu.length ? ' Điều áp dụng vào ngày đó: ' + tu.join('; ') + '.' : ''}${k.ghi_chu.length ? ' ' + k.ghi_chu.join(' ') : ''}`, nguon: n ? [n] : [] });
        }
      }
      if (!diem.length) diem.push({ text: nguon.some((x) => x.kind === 'luat') ? 'Các văn bản đã dùng không có ghi nhận hết hiệu lực hay sửa đổi trong kho.' : 'Chưa có văn bản nào để kiểm tra hiệu lực.', nguon: [] });
      ketQua.push({ buoc: b, tim_thay: true, diem, ghi_chu: o.ngay ? `Đã đối chiếu với ngày sự việc ${vnDate(o.ngay)}.` : '' });
    }
  }
  // Kết luận cục bộ: một dòng cho mỗi bước có kết quả, nêu bước không tìm thấy.
  const ketLuan: DiemNC[] = [];
  for (const k of ketQua) if (k.tim_thay && k.buoc.loai === 'luat') {
    const ns = [...new Set(k.diem.flatMap((d) => d.nguon))];
    ketLuan.push({ text: `${k.buoc.tieu_de}: ${ns.map((n) => nguon[n - 1]).filter((x) => x.kind === 'luat').map((x) => x.nhan.split(' — ')[0] + ' văn bản số ' + x.so_hieu).join('; ') || 'xem trích dẫn kinh nghiệm xét xử'}.`, nguon: ns });
  }
  const vu = ketQua.find((k) => k.buoc.loai === 'vu_an' && k.tim_thay); if (vu) ketLuan.push({ text: `Thực tiễn xét xử: ${vu.diem[0].text}`, nguon: vu.diem[0].nguon });
  const het = nguon.filter((x) => x.kind === 'luat' && x.hieu_luc?.muc === 'het'); if (het.length) ketLuan.push({ text: `Lưu ý: ${het.length} văn bản đã hết hiệu lực, không dùng làm căn cứ.`, nguon: het.map((x) => x.so) });
  const khong = ketQua.filter((k) => !k.tim_thay).map((k) => k.buoc.tieu_de); if (khong.length) ketLuan.push({ text: `Chưa tìm thấy căn cứ trong kho cho: ${khong.join('; ')}.`, nguon: [] });
  const bc: BaoCaoNC = { cau_hoi: q, pham_vi: o.scope, ngay_su_viec: o.ngay || '', ke_hoach: keHoach, lap_ke_hoach: lap, buoc: ketQua, nguon, ket_luan: ketLuan, ket_luan_che_do: 'cuc_bo', ...(thoiDiem ? { thoi_diem: thoiDiem } : {}), tao_luc: new Date().toISOString() };
  if (o.llm && nguon.length) {
    o.onProgress?.({ trang_thai: 'Đang viết phần tổng hợp…' });
    try {
      const t = await o.llm.complete(SUM_SYSTEM, `Câu hỏi: ${q}\n\nNguồn đánh số:\n${nguon.map((s) => `[${s.so}] ${s.nhan}${s.hieu_luc ? ` (hiệu lực: ${s.hieu_luc.nhan})` : ''}\n${excerpt(s.trich, 1200)}`).join('\n\n')}\n\nPhát hiện từng bước:\n${ketQua.map((k) => `- ${k.buoc.tieu_de}: ${k.tim_thay ? k.diem.map((d) => d.text + d.nguon.map((n) => `[${n}]`).join('')).join(' ') : 'không tìm thấy'}`).join('\n')}`, { maxTokens: 900, timeoutMs: 180000 });
      const kq = kiemTraTongHop(t, nguon);
      bc.mo_hinh = o.llm.nhan;
      if (kq.ok) { bc.ket_luan = kq.diem; bc.ket_luan_che_do = 'mo_hinh'; }
      else bc.ghi_chu_mo_hinh = `Đoạn tổng hợp của mô hình không qua kiểm tra trích dẫn (${kq.ly_do}), nên dùng phần tổng hợp từ các phát hiện.`;
    } catch (e: any) { bc.ghi_chu_mo_hinh = `Mô hình không viết được phần tổng hợp (${String(e?.message || e).slice(0, 120)}), nên dùng phần tổng hợp từ các phát hiện.`; }
  }
  return bc;
}

const SUM_SYSTEM = 'Bạn là trợ lý pháp lý. Viết phần tổng hợp tiếng Việt, 3 đến 8 câu, CHỈ dựa vào các nguồn đánh số được cung cấp. Mỗi câu phải kết thúc bằng số nguồn trong ngoặc vuông, ví dụ [1] hoặc [2][3]. Không nêu điều luật, số hiệu, bản án hay sự kiện nào không có trong nguồn. Không đưa lời khuyên chắc chắn; nêu rõ chỗ còn thiếu căn cứ. Nếu nguồn không đủ, viết đúng một câu: "Không đủ căn cứ để tổng hợp."';

/** Kiểm tra đoạn tổng hợp của mô hình: câu nào cũng có [n] hợp lệ; mọi "Điều X" / số hiệu phải có trong nguồn được dẫn. */
export function kiemTraTongHop(text: string, nguon: NguonNC[]): { ok: boolean; diem: DiemNC[]; ly_do: string } {
  const t = String(text || '').replace(/\r/g, '').trim();
  if (!t || /Không đủ căn cứ để tổng hợp/i.test(t)) return { ok: false, diem: [], ly_do: 'mô hình báo không đủ căn cứ' };
  const cau = t.split(/\n+/).flatMap((line) => line.split(/(?<=\]\.?)\s+(?=\p{Lu})/u)).map((x) => x.replace(/^\s*(?:[-*•]|\d+[.)])\s*/u, '').trim()).filter((x) => x.length > 3);
  const diem: DiemNC[] = [];
  for (const c of cau) {
    const ns = [...c.matchAll(/\[(\d{1,3})\]/g)].map((m) => Number(m[1]));
    if (!ns.length) return { ok: false, diem: [], ly_do: `có câu không dẫn nguồn: “${excerpt(c, 60)}”` };
    if (ns.some((n) => n < 1 || n > nguon.length)) return { ok: false, diem: [], ly_do: 'dẫn số nguồn không có' };
    const corpus = ns.map((n) => `${nguon[n - 1].nhan} ${nguon[n - 1].trich}`).join(' ').replace(/\s+/g, ' ');
    const refs = [...c.matchAll(/Điều\s+\d+[a-zđ]?|\d{1,5}\/\d{4}\/[A-ZĐ\-]{1,12}|Án lệ số\s*\d+/gu)].map((m) => m[0].replace(/\s+/g, ' '));
    const sai = refs.find((r) => !corpus.includes(r));
    if (sai) return { ok: false, diem: [], ly_do: `nêu “${sai}” không có trong nguồn được dẫn` };
    diem.push({ text: c.replace(/\s*(\[\d{1,3}\])+\s*\.?\s*$/u, '').trim(), nguon: [...new Set(ns)] });
  }
  return diem.length ? { ok: true, diem, ly_do: '' } : { ok: false, diem: [], ly_do: 'không có nội dung' };
}

/** Markdown của báo cáo (để lưu, xuất). */
export function baoCaoMarkdown(b: BaoCaoNC): string {
  const md = [`# Nghiên cứu: ${b.cau_hoi}`, ''];
  if (b.ngay_su_viec) md.push(`Ngày xảy ra sự việc: ${vnDate(b.ngay_su_viec)}`, '');
  md.push(`## Kế hoạch (${b.lap_ke_hoach === 'mo_hinh' ? 'do mô hình đề xuất' : 'theo quy tắc'})`, ...b.ke_hoach.map((s) => `${s.so}. ${s.tieu_de}`), '');
  for (const k of b.buoc) {
    md.push(`## Bước ${k.buoc.so}. ${k.buoc.tieu_de}`);
    if (!k.tim_thay) md.push(k.ghi_chu || 'Không tìm thấy.');
    for (const d of k.diem) md.push(`- ${d.text}${d.nguon.map((n) => ` [${n}]`).join('')}`);
    if (k.tim_thay && k.ghi_chu) md.push(`> ${k.ghi_chu}`);
    md.push('');
  }
  md.push(`## Tổng hợp${b.ket_luan_che_do === 'mo_hinh' ? ` (viết bởi ${b.mo_hinh}, đã kiểm tra trích dẫn)` : ''}`, ...b.ket_luan.map((d) => `- ${d.text}${d.nguon.map((n) => ` [${n}]`).join('')}`));
  if (b.ghi_chu_mo_hinh) md.push('', `> ${b.ghi_chu_mo_hinh}`);
  md.push('', '## Nguồn', ...b.nguon.map((s) => `[${s.so}] ${s.nhan}${s.hieu_luc ? ` — ${s.hieu_luc.nhan}` : ''}${s.nguon_url ? ` — ${s.nguon_url}` : ''}`));
  return md.join('\n');
}
