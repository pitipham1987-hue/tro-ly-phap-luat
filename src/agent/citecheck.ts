// Kiểm tra trích dẫn (bản 1.3.0): tách mọi cụm "Điều X Luật/Bộ luật Y", "Bản án số ...", "Án lệ số ..." trong đoạn văn,
// đối chiếu kho dữ liệu theo 3 câu hỏi: có tồn tại không, còn hiệu lực không, nội dung điều có chứa ý mà đoạn văn nêu không.
// Kết quả 3 mức: Khớp, Không khớp nội dung, Không tìm thấy. Chạy hoàn toàn trên máy (từ khóa + vector e5 nếu có).
import type { Db } from '../main/db';
import type { Retrievers, LawRow } from '../retrieval/retrievers';
import type { KetQuaTrichDan } from '../shared/types';
import { normSoHieu, normalize, stripOcrTag, tokenize } from '../shared/text';
import { tenGoc } from '../retrieval/validity';

/** Viết tắt thường gặp trong đơn, bản luận cứ. */
export const VIET_TAT: Record<string, string> = {
  blds: 'Bộ luật Dân sự', bltn: 'Bộ luật Dân sự', blhs: 'Bộ luật Hình sự', bltths: 'Bộ luật Tố tụng hình sự', bltttds: 'Bộ luật Tố tụng dân sự', blttds: 'Bộ luật Tố tụng dân sự',
  blld: 'Bộ luật Lao động', 'bllđ': 'Bộ luật Lao động', ldd: 'Luật Đất đai', 'lđđ': 'Luật Đất đai', 'luật hn&gđ': 'Luật Hôn nhân và gia đình', 'luật hn&gd': 'Luật Hôn nhân và gia đình',
};

// Điều 166, 169 của Bộ luật Dân sự năm 2015 | khoản 2 Điều 357 BLDS | Điều 5 Nghị định số 102/2024/NĐ-CP
const LOAI_VB = '(?:Bộ luật|Luật|Nghị định|Nghị quyết|Thông tư liên tịch|Thông tư|Pháp lệnh)';
const RE_LAW = new RegExp(
  String.raw`(?:(?:điểm\s+[a-zđ]\s+)?khoản\s+\d+\s+)?Điều\s+(\d+[a-zđ]?(?:\s*(?:,|và)\s*\d+[a-zđ]?)*)\s+(?:của\s+)?(` + LOAI_VB + String.raw`\s+(?:[^.,;:()\n]|,\s*(?=chống))(?:[^.,;:()\n]|,\s*(?=chống)){1,89}?|BLDS|BLHS|BLTTDS|BLTTTDS|BLTTHS|BLLĐ|BLLD|LĐĐ|LDD)(?=[.,;:()\n]|$|\s+(?:và(?=\s+(?:Điều|điều|khoản|điểm|các|Bộ luật|Luật|Nghị quyết|Nghị định|Thông tư|Bản án|Án lệ))|thì|để|đã|được|quy định|nên|về việc|đối với|khi|nhưng|vì|mà|tại)(?=\s|$))`,
  'giu');
const RE_CASE = /(Án lệ|Bản án(?:\s+(?:dân sự|hình sự|hành chính|lao động|kinh doanh thương mại|hôn nhân và gia đình))?(?:\s+(?:sơ thẩm|phúc thẩm))?|Quyết định giám đốc thẩm)\s+(?:số\s+)?(\d{1,4}\/\d{4}\/[A-ZĐ0-9-]+)/giu;
const SO_HIEU = /\d{1,4}\/\d{4}\/[A-ZĐ][A-ZĐ0-9-]*[A-ZĐ0-9]/u;

export interface TrichDanTho { text: string; loai: 'dieu_luat' | 'vu_an'; dieu: string[]; luat: string; soHieu: string; cau: string; start: number }

/** Câu (đoạn ngắn) chứa vị trí i. */
function sentenceAt(s: string, start: number, end: number): string {
  const left = Math.max(s.lastIndexOf('.', start - 1), s.lastIndexOf(';', start - 1), s.lastIndexOf('\n', start - 1));
  const rs = [s.indexOf('.', end), s.indexOf(';', end), s.indexOf('\n', end)].filter((x) => x >= 0);
  const right = rs.length ? Math.min(...rs) : s.length;
  return s.slice(left + 1, right).replace(/\s+/g, ' ').trim();
}

/** Tách các trích dẫn trong đoạn văn. */
export function extractCitations(text: string): TrichDanTho[] {
  const s = String(text || '').normalize('NFC');
  const out: TrichDanTho[] = [];
  for (const m of s.matchAll(RE_LAW)) {
    let luat = m[2].replace(/\s+/g, ' ').trim();
    const y = luat.match(/^.*?\snăm\s\d{4}/u); const so = luat.match(/^.*?\d{1,4}\/\d{4}\/[A-ZĐ0-9-]+/u);
    if (so && (!y || so[0].length < y[0].length)) luat = so[0]; else if (y) luat = y[0];
    luat = VIET_TAT[normalize(luat)] || luat;
    const dieu = m[1].split(/\s*(?:,|và)\s*/).filter(Boolean).map((d) => `Điều ${d}`);
    out.push({ text: m[0].replace(/\s+/g, ' ').trim(), loai: 'dieu_luat', dieu, luat, soHieu: luat.match(SO_HIEU)?.[0] || '', cau: sentenceAt(s, m.index!, m.index! + m[0].length), start: m.index! });
  }
  for (const m of s.matchAll(RE_CASE)) {
    out.push({ text: m[0].replace(/\s+/g, ' ').trim(), loai: 'vu_an', dieu: [], luat: m[1], soHieu: m[2], cau: sentenceAt(s, m.index!, m.index! + m[0].length), start: m.index! });
  }
  return out.sort((a, b) => a.start - b.start);
}

/** Văn bản trong kho ứng với tên/số hiệu trích dẫn. Trả về danh sách số hiệu ứng viên (không đoán khi nhiều văn bản cùng tên, thiếu năm). */
export function resolveLaw(db: Db, luat: string, soHieu: string): string[] {
  if (soHieu) return [normSoHieu(soHieu)];
  // Tên trích dẫn có thể dính phần câu văn phía sau ("Bộ luật Dân sự bên vay phải trả"): thử bớt dần từ cuối.
  const words = luat.split(' ');
  for (let n = words.length; n >= 2; n--) {
    const r = resolveExact(db, words.slice(0, n).join(' '));
    if (r.length) return r;
  }
  return [];
}

function resolveExact(db: Db, luat: string): string[] {
  const mapped = db.mappedLaw(luat);
  if (mapped) return [mapped];
  const nam = luat.match(/năm\s+(\d{4})/u)?.[1] || '';
  const g = tenGoc(luat);
  if (!g) return [];
  const rows = db.all('SELECT so_hieu, ten, ngay_ban_hanh FROM van_ban');
  const hits = rows.filter((r) => tenGoc(String(r.ten)) === g && (!nam || String(r.ngay_ban_hanh || '').startsWith(nam) || String(r.so_hieu).includes(`/${nam}/`)));
  return [...new Set(hits.map((r) => normSoHieu(String(r.so_hieu))))];
}

/** Phần nội dung đoạn văn nêu (bỏ chính cụm trích dẫn và lời dẫn). */
export function claimOf(cau: string, cite: string): string {
  return (' ' + cau.replace(cite, ' ') + ' ').replace(/(^|\s)(theo|căn cứ|quy định tại|tại|của|vào|như)(?=\s|$)/giu, '$1 ').replace(/\s+/g, ' ').trim();
}

// Độ tương đồng e5 giữa hai đoạn văn pháp luật bất kỳ thường đã 0,85–0,90, nên không dùng ngưỡng tuyệt đối:
// điều được trích phải nằm trong nhóm SEM_TOP điều gần nhất với câu văn (trên toàn kho) và cách điều gần nhất không quá SEM_GAP.
export const NGUONG = { SEM_TOP: 10, SEM_GAP: 0.03, LEX_KHOP: 0.5, IT_NOI_DUNG: 3 };

export interface CheckDeps { db: Db; rt: Retrievers; embed?: ((texts: string[]) => Promise<Float32Array[]>) | null }

function lawRow(db: Db, so: string, dieu: string): LawRow | undefined {
  return db.get(`SELECT d.*, COALESCE(v.ten,'') AS ten_van_ban, COALESCE(v.tinh_trang_hieu_luc,'') AS tinh_trang_hieu_luc FROM dieu_luat d
    LEFT JOIN van_ban v ON v.so_hieu_chuan = lower(d.so_hieu_van_ban) AND v.nguon = d.nguon WHERE d.so_hieu_van_ban=? AND d.dieu=? ORDER BY d.khoan='' DESC LIMIT 1`, [so, dieu]) as LawRow | undefined;
}

/** Đối chiếu từng trích dẫn với kho. embed (nếu có) dùng để so nghĩa câu văn với nội dung điều luật. */
export async function checkCitations(text: string, deps: CheckDeps): Promise<KetQuaTrichDan[]> {
  const { db, rt } = deps;
  const out: KetQuaTrichDan[] = [];
  const pending: { r: KetQuaTrichDan; claim: string; lawId: number }[] = [];
  for (const c of extractCitations(text)) {
    if (c.loai === 'vu_an') {
      const num = normSoHieu(c.soHieu).toLowerCase();
      const row = db.get('SELECT id, so_hieu, ten, nguon_url FROM vu_an WHERE so_hieu_chuan=? OR so_hieu_chuan LIKE ? ORDER BY length(so_hieu_chuan) LIMIT 1', [num, `%${num}%`]);
      out.push(row
        ? { trich_dan: c.text, loai: 'vu_an', muc: 'khop', ly_do: 'Có trong kho dữ liệu.', doan_van: c.cau, so_hieu: String(row.so_hieu), id: Number(row.id), ten: String(row.ten || ''), nguon_url: String(row.nguon_url || '') }
        : { trich_dan: c.text, loai: 'vu_an', muc: 'khong_tim_thay', ly_do: `Không có ${c.luat.toLowerCase()} số ${c.soHieu} trong kho dữ liệu (kho chỉ có một phần bản án đã công bố).`, doan_van: c.cau });
      continue;
    }
    const cands = resolveLaw(db, c.luat, c.soHieu);
    for (const dieu of c.dieu) {
      const base = { trich_dan: c.dieu.length > 1 ? `${dieu} ${c.luat}` : c.text, loai: 'dieu_luat' as const, doan_van: c.cau, dieu };
      if (!cands.length) { out.push({ ...base, muc: 'khong_tim_thay', ly_do: `Không xác định được văn bản "${c.luat}" trong kho dữ liệu.` }); continue; }
      const rows = cands.map((so) => lawRow(db, so, dieu)).filter(Boolean) as LawRow[];
      if (rows.length !== 1) {
        out.push({ ...base, muc: 'khong_tim_thay', ly_do: rows.length ? `Có ${rows.length} văn bản cùng tên có ${dieu}; hãy ghi rõ năm hoặc số hiệu.` : `Không có ${dieu} của văn bản ${cands.join(', ')} trong kho dữ liệu.`, so_hieu: cands.length === 1 ? cands[0] : undefined });
        continue;
      }
      const row = rows[0];
      const hl = rt.validity.the(row.so_hieu_van_ban, row.tinh_trang_hieu_luc);
      const r: KetQuaTrichDan = { ...base, muc: 'khop', ly_do: '', so_hieu: row.so_hieu_van_ban, id: row.id, ten: row.ten_van_ban, hieu_luc: hl, nguon_url: row.nguon_url };
      const claim = claimOf(c.cau, c.text);
      if (tokenize(claim).filter((t) => !t.includes('_')).length < NGUONG.IT_NOI_DUNG) r.ly_do = 'Có trong kho; đoạn văn không nêu nội dung để đối chiếu.';
      else pending.push({ r, claim, lawId: row.id });
      out.push(r);
    }
  }
  // Nội dung: độ phủ từ khóa có trọng số trên chính điều luật, và (nếu có mô hình) độ tương đồng theo nghĩa.
  const vecs = deps.embed && pending.length && rt.hasVectors ? await deps.embed(pending.map((p) => p.claim)).catch(() => null) : null;
  pending.forEach((p, i) => {
    const lex = (rt.lawIndexOf(p.lawId).search(p.claim, (x) => x.id === p.lawId, 1) as any[])[0]?.coverageW ?? 0;
    const lv = rt.lawVec.get(p.lawId);
    const sem = vecs && lv ? dotp(vecs[i], lv) : null;
    let semOk = false;
    if (sem !== null) {
      let hon = 0; let best = sem;
      for (const [id, v] of rt.lawVec) { if (id === p.lawId) continue; const x = dotp(vecs![i], v); if (x > sem) hon++; if (x > best) best = x; }
      semOk = hon < NGUONG.SEM_TOP && best - sem <= NGUONG.SEM_GAP;
    }
    const ok = lex >= NGUONG.LEX_KHOP || semOk;
    p.r.diem = Math.round(lex * 100) / 100;
    p.r.muc = ok ? 'khop' : 'khong_khop';
    p.r.ly_do = ok ? 'Nội dung điều luật có ý mà đoạn văn nêu.' : 'Điều luật có trong kho nhưng nội dung không chứa ý mà đoạn văn nêu; có thể trích dẫn nhầm điều.';
  });
  for (const r of out) if (r.hieu_luc && (r.hieu_luc.muc === 'het' || r.hieu_luc.muc === 'sua_doi')) r.ly_do += ` Lưu ý: ${r.hieu_luc.nhan}.`;
  return out;
}
function dotp(a: Float32Array, b: Float32Array) { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; }

/** Cổng trích dẫn cho câu trả lời của chính app: điều luật phải có trong kho, câu trích kinh nghiệm phải có nguyên văn trong vụ án. */
export function verifyAnswerCitations(db: Db, a: { luat: { so_hieu: string; dieu: string; gan_dung?: boolean }[]; kinh_nghiem: { vu_an_id: number; diem: string }[] }) {
  let tong = 0; let khop = 0;
  for (const l of a.luat) {
    if (l.gan_dung) continue;
    tong++;
    const dieu = l.dieu.replace(/\s+Khoản.*$/i, '');
    if (db.get('SELECT 1 FROM dieu_luat WHERE so_hieu_van_ban=? AND dieu=?', [normSoHieu(l.so_hieu), dieu])) khop++;
  }
  for (const k of a.kinh_nghiem) {
    tong++;
    const r = db.get('SELECT noi_dung_an_le, nhan_dinh FROM vu_an WHERE id=?', [k.vu_an_id]);
    const src = r ? stripOcrTag(String(r.noi_dung_an_le || '')) + '\n' + stripOcrTag(String(r.nhan_dinh || '')) : '';
    if (src.replace(/\s+/g, ' ').includes(k.diem.replace(/\s+/g, ' '))) khop++;
  }
  return { tong, khop };
}
