// Đồ thị pháp lý cục bộ (bản 1.4.0): bảng liên kết giữa vụ án, điều luật và văn bản, dựng hoàn toàn trên máy
// từ dữ liệu đã thu thập ở nguồn chính thức. Mỗi liên kết có loại và căn cứ (câu chữ dẫn tới liên kết).
//   vụ án  -> điều luật : áp dụng (nêu ở phần quyết định / pháp luật liên quan) | trích dẫn (chỉ thấy trong nhận định)
//   văn bản -> văn bản  : sửa đổi | thay thế  (từ thẻ hiệu lực: câu chữ "hết hiệu lực", "sửa đổi, bổ sung ... số X")
//   vụ án  -> vụ án     : phúc thẩm của | giám đốc thẩm của (bản án sơ thẩm được nêu số và tên tòa) | áp dụng án lệ
//   văn bản -> văn bản  : liên quan (mục "văn bản liên quan" trên vbpl.vn, khi trang có ghi loại liên quan)
// Không tự đặt số hiệu, không nối khi có nhiều ứng viên cùng số mà không khớp tên tòa.
import type { Db, Row } from '../main/db';
import { findLawCitations, normSoHieu, normalize, stripOcrTag } from '../shared/text';
import type { LienKet as LienKetHieuLuc } from './validity';
import { key } from './validity';
import { resolveLaw } from '../agent/citecheck';

export type LoaiNut = 'vu_an' | 'dieu_luat' | 'van_ban';
export type LoaiLienKet = 'ap_dung' | 'trich_dan' | 'sua_doi' | 'thay_the' | 'phuc_tham_cua' | 'giam_doc_tham_cua' | 'ap_dung_an_le' | 'lien_quan' | 'an_le_dieu' | 'nguon_an_le';

export const TEN_LIEN_KET: Record<LoaiLienKet, string> = {
  ap_dung: 'Áp dụng', trich_dan: 'Viện dẫn trong nhận định', sua_doi: 'Sửa đổi, bổ sung', thay_the: 'Thay thế',
  phuc_tham_cua: 'Phúc thẩm của', giam_doc_tham_cua: 'Giám đốc thẩm của', ap_dung_an_le: 'Áp dụng án lệ', lien_quan: 'Văn bản liên quan',
  an_le_dieu: 'Án lệ về điều này', nguon_an_le: 'Nguồn án lệ',
};

/** Bản 1.6.0: điều luật trong mục "Quy định của pháp luật liên quan đến án lệ" (lưu trong tóm tắt án lệ). Đọc cả danh sách
 *  "các điều 117, 123 và 129 của Bộ luật Dân sự năm 2015", "khoản 2 Điều 468 Bộ luật Dân sự". Trả về dạng "Điều N <tên luật>". */
export function dieuPhapLuatLienQuan(tomTat: string): string[] {
  const i = String(tomTat || '').indexOf('Quy định của pháp luật liên quan đến án lệ:');
  if (i < 0) return [];
  const line = tomTat.slice(i).split('\n')[0].replace(/^Quy định của pháp luật liên quan đến án lệ:\s*/u, '');
  const out = new Set<string>();
  const re = /(?:các\s+)?(?:Điều|điều)\s+((?:\d+[a-zđ]?)(?:\s*(?:,|và|;)\s*(?:Điều|điều)?\s*\d+[a-zđ]?)*)\s+(?:của\s+)?((?:Bộ luật|Luật|Pháp lệnh)\s+[^.;,()\n]{2,80}?)(?=[.;,()\n]|$|\s+(?:và|về|quy định)\s)/gu;
  for (const m of line.matchAll(re)) {
    let name = m[2].replace(/\s+/g, ' ').trim();
    const y = name.match(/^.*?\snăm\s\d{4}/u); if (y) name = y[0];
    for (const n of m[1].match(/\d+[a-zđ]?/gu) || []) out.add(`Điều ${n} ${name}`);
  }
  return [...out];
}

export interface Canh {
  tu_loai: LoaiNut; tu: string; den_loai: LoaiNut; den: string; loai: LoaiLienKet; can_cu: string;
  nguon_du_lieu: 'suy_luan' | 'vbpl';
}

export interface GraphLaw { id: number; so_hieu_van_ban: string; dieu: string; khoan?: string; tieu_de?: string }
export interface GraphCase {
  id: number; so_hieu: string; loai_ban_ghi?: string; ten?: string; cap_xet_xu?: string; toa_an?: string; nam?: number | null;
  ket_qua?: string; tom_tat?: string; noi_dung_an_le?: string; nhan_dinh?: string; dieu_luat_trich?: string;
}

const SO_AN = /(\d{1,5})\s*\/\s*(\d{4})\s*\/\s*([A-ZĐ]{1,6}(?:\s*-\s*[A-ZĐ]{1,4})?)/u;
const RE_AN_SO_THAM = new RegExp(String.raw`(Bản án|Quyết định)(?:\s+(?:dân sự|hình sự|hành chính|lao động|kinh doanh,? thương mại|hôn nhân và gia đình))?(?:\s+(sơ thẩm|phúc thẩm))?\s+số\s*:?\s*` + SO_AN.source + String.raw`([^.;\n]{0,160})`, 'giu');
// Bản 1.6.0: chấp nhận cả "Án lệ số 06/2016" (không ghi /AL); vẫn phải có số và năm, chỉ nối khi kho có án lệ đó.
const RE_AN_LE = /án lệ\s+(?:số\s*)?(\d{1,3})\s*\/\s*(\d{4})(?:\s*\/\s*AL)?(?![\d/])/giu;

const soAnChuan = (n: string, y: string, k: string) => `${Number(n)}/${y}/${k.replace(/\s+/g, '').toUpperCase()}`;
const toaChuan = (s: string) => normalize(s || '').replace(/toà/g, 'tòa').replace(/tòa án nhân dân|tand/g, 'tand').replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();

/** Dựng các liên kết suy từ câu chữ. vbplRows: liên kết thu thập từ vbpl.vn (giữ nguyên). */
export function buildEdges(db: Db | null, laws: GraphLaw[], cases: GraphCase[], hieuLuc: LienKetHieuLuc[], resolve?: (luat: string) => string[]): Canh[] {
  const out: Canh[] = [];
  const seen = new Set<string>();
  const push = (c: Canh) => { const k = `${c.tu_loai}|${c.tu}|${c.den_loai}|${c.den}|${c.loai}`; if (seen.has(k) || (c.tu_loai === c.den_loai && c.tu === c.den)) return; seen.add(k); out.push(c); };
  // Điều luật: số hiệu văn bản + "Điều N" -> id (ưu tiên bản ghi không chia khoản).
  const dieuId = new Map<string, number>();
  for (const l of [...laws].sort((a, b) => (a.khoan ? 1 : 0) - (b.khoan ? 1 : 0))) { const k = `${key(l.so_hieu_van_ban)}|${l.dieu}`; if (!dieuId.has(k)) dieuId.set(k, l.id); }
  const cacheLuat = new Map<string, string[]>();
  const giaiLuat = (ten: string) => {
    if (!cacheLuat.has(ten)) cacheLuat.set(ten, resolve ? resolve(ten) : db ? resolveLaw(db, ten, ten.match(/\d{1,4}\/\d{4}\/[A-ZĐ0-9-]+/u)?.[0] || '') : []);
    return cacheLuat.get(ten)!;
  };
  // 1) Vụ án -> điều luật
  for (const c of cases) {
    const cites: string[] = (() => { try { return JSON.parse(c.dieu_luat_trich || '[]'); } catch { return []; } })();
    // Bản 1.6.0, án lệ -> điều luật: mục "Quy định của pháp luật liên quan đến án lệ" là căn cứ chính (ghi bởi Tòa án nhân dân tối cao).
    const laAnLe = c.loai_ban_ghi === 'an_le';
    const plLq = laAnLe ? dieuPhapLuatLienQuan(c.tom_tat || '') : [];
    if (laAnLe) {
      const daNoi = new Set<number>();
      for (const cite of plLq) {
        const m = cite.match(/^(Điều \S+)\s+(.*)$/u); if (!m) continue;
        const so = giaiLuat(m[2]); if (so.length !== 1) continue;
        const id = dieuId.get(`${key(so[0])}|${m[1]}`); if (!id || daNoi.has(id)) continue;
        daNoi.add(id);
        push({ tu_loai: 'vu_an', tu: String(c.id), den_loai: 'dieu_luat', den: String(id), loai: 'an_le_dieu',
          can_cu: `${c.so_hieu} ghi "${cite}" trong mục "Quy định của pháp luật liên quan đến án lệ"`, nguon_du_lieu: 'suy_luan' });
      }
    }
    if (!cites.length) continue;
    const trongNhanDinh = new Set(findLawCitations(stripOcrTag(c.nhan_dinh || '')).map(normalize));
    const trongKetQua = new Set(findLawCitations([stripOcrTag(c.ket_qua || ''), c.tom_tat || '', stripOcrTag(c.noi_dung_an_le || '')].join('\n')).map(normalize));
    // Cùng một điều có thể được trích nhiều cách ("Bộ luật Dân sự", "Bộ luật Dân sự năm 2015"): một liên kết, ưu tiên "áp dụng".
    const theoDieu = new Map<number, { loai: LoaiLienKet; cite: string }>();
    for (const cite of cites) {
      const m = cite.match(/^(Điều \S+)\s+(.*)$/u); if (!m) continue;
      const so = giaiLuat(m[2]);
      if (so.length !== 1) continue; // không đoán khi nhiều văn bản cùng tên
      const id = dieuId.get(`${key(so[0])}|${m[1]}`);
      if (!id) continue;
      const n = normalize(cite);
      const loai: LoaiLienKet = trongNhanDinh.has(n) && !trongKetQua.has(n) ? 'trich_dan' : 'ap_dung';
      const cur = theoDieu.get(id);
      if (!cur || (cur.loai === 'trich_dan' && loai === 'ap_dung')) theoDieu.set(id, { loai, cite });
    }
    for (const [id, x] of theoDieu) {
      // Án lệ: điều nêu trong nội dung án lệ cũng là "án lệ về điều này" (đã có liên kết từ mục pháp luật liên quan thì bỏ qua).
      if (laAnLe && x.loai === 'ap_dung') {
        push({ tu_loai: 'vu_an', tu: String(c.id), den_loai: 'dieu_luat', den: String(id), loai: 'an_le_dieu', can_cu: `"${x.cite}" nêu trong nội dung án lệ ${c.so_hieu}`, nguon_du_lieu: 'suy_luan' });
        continue;
      }
      push({ tu_loai: 'vu_an', tu: String(c.id), den_loai: 'dieu_luat', den: String(id), loai: x.loai,
        can_cu: x.loai === 'trich_dan' ? `"${x.cite}" nêu trong phần nhận định của ${c.so_hieu}` : `"${x.cite}" nêu trong phần quyết định hoặc pháp luật liên quan của ${c.so_hieu}`, nguon_du_lieu: 'suy_luan' });
    }
  }
  // 2) Văn bản -> văn bản (sửa đổi, thay thế), lấy từ thẻ hiệu lực
  for (const l of hieuLuc) push({ tu_loai: 'van_ban', tu: key(l.moi), den_loai: 'van_ban', den: key(l.cu), loai: l.loai, can_cu: l.can_cu, nguon_du_lieu: 'suy_luan' });
  // 3) Vụ án -> vụ án
  const theoSo = new Map<string, GraphCase[]>();
  const anLe = new Map<string, GraphCase>();
  for (const c of cases) {
    const m = (c.so_hieu || '').match(SO_AN); if (!m) continue;
    const k = soAnChuan(m[1], m[2], m[3]);
    theoSo.set(k, [...(theoSo.get(k) || []), c]);
    if (c.loai_ban_ghi === 'an_le' || /AL$/.test(k)) anLe.set(`${Number(m[1])}/${m[2]}`, c);
  }
  for (const c of cases) {
    const text = [c.tom_tat, stripOcrTag(c.noi_dung_an_le || ''), stripOcrTag(c.nhan_dinh || ''), stripOcrTag(c.ket_qua || '')].filter(Boolean).join('\n');
    const cap = normalize(c.cap_xet_xu || '');
    const capCao = /phúc thẩm|giám đốc thẩm|tái thẩm/.test(cap) || /-PT$|GĐT/.test(c.so_hieu || '');
    if (capCao) {
      for (const m of text.matchAll(RE_AN_SO_THAM)) {
        const k = soAnChuan(m[3], m[4], m[5]);
        const tail = toaChuan(m[6] || '');
        // Bản án được nêu phải ở cấp thấp hơn: sơ thẩm (hoặc phúc thẩm khi vụ này là giám đốc thẩm).
        const capNeu = normalize(m[2] || '') || (/-ST$/.test(k) ? 'sơ thẩm' : /-PT$/.test(k) ? 'phúc thẩm' : '');
        const laGdt = /giám đốc thẩm|tái thẩm/.test(cap);
        if (!(capNeu === 'sơ thẩm' || (laGdt && capNeu === 'phúc thẩm'))) continue;
        const cands = (theoSo.get(k) || []).filter((x) => x.id !== c.id && x.toa_an && tail.includes(toaChuan(x.toa_an)));
        if (cands.length !== 1) continue;
        push({ tu_loai: 'vu_an', tu: String(c.id), den_loai: 'vu_an', den: String(cands[0].id), loai: laGdt ? 'giam_doc_tham_cua' : 'phuc_tham_cua',
          can_cu: `${c.so_hieu} nêu: "${(m[0] || '').replace(/\s+/g, ' ').trim().slice(0, 200)}"`, nguon_du_lieu: 'suy_luan' });
      }
    }
    // Bản 1.6.0: án lệ -> bản án nguồn của án lệ ("Nguồn án lệ: Quyết định giám đốc thẩm số 231/2020/DS-GĐT ... của Tòa án ...")
    // khi kho có đúng một bản án cùng số và cùng tên tòa.
    if (c.loai_ban_ghi === 'an_le') {
      const ng = (c.tom_tat || '').match(/Nguồn án lệ:\s*([^\n]+)/u)?.[1] || '';
      const m = ng.match(new RegExp(String.raw`(?:Bản án|Quyết định)[^\n]{0,40}?số\s*:?\s*` + SO_AN.source + String.raw`([^\n]{0,200})`, 'u'));
      if (m) {
        const k = soAnChuan(m[1], m[2], m[3]); const tail = toaChuan(m[4] || '');
        const cands = (theoSo.get(k) || []).filter((x) => x.id !== c.id && x.loai_ban_ghi !== 'an_le' && x.toa_an && tail.includes(toaChuan(x.toa_an)));
        if (cands.length === 1) push({ tu_loai: 'vu_an', tu: String(c.id), den_loai: 'vu_an', den: String(cands[0].id), loai: 'nguon_an_le', can_cu: `${c.so_hieu}: "Nguồn án lệ: ${ng.slice(0, 200)}"`, nguon_du_lieu: 'suy_luan' });
      }
    }
    for (const m of text.matchAll(RE_AN_LE)) {
      const t = anLe.get(`${Number(m[1])}/${m[2]}`);
      if (!t || t.id === c.id) continue;
      push({ tu_loai: 'vu_an', tu: String(c.id), den_loai: 'vu_an', den: String(t.id), loai: 'ap_dung_an_le', can_cu: `${c.so_hieu} nêu: "${m[0].replace(/\s+/g, ' ')}"`, nguon_du_lieu: 'suy_luan' });
    }
  }
  return out;
}

/** Ghi lại bảng lien_ket: xóa liên kết suy từ câu chữ cũ, giữ liên kết thu thập từ vbpl.vn. */
export function saveEdges(db: Db, edges: Canh[], now = new Date().toISOString()) {
  db.db.exec('BEGIN');
  try {
    db.db.run("DELETE FROM lien_ket WHERE nguon_du_lieu='suy_luan'");
    const st = db.db.prepare('INSERT INTO lien_ket (tu_loai, tu, den_loai, den, loai, can_cu, nguon_du_lieu, tao_luc) VALUES (?,?,?,?,?,?,?,?)');
    for (const e of edges) if (e.nguon_du_lieu === 'suy_luan') st.run([e.tu_loai, e.tu, e.den_loai, e.den, e.loai, e.can_cu, e.nguon_du_lieu, now]);
    st.free();
    db.db.exec('COMMIT');
  } catch (e) { try { db.db.exec('ROLLBACK'); } catch { /* */ } throw e; }
  db.markDirty();
}

export interface VuAnLienKet { id: number; so_hieu: string; ten: string; loai_ban_ghi: string; cap_xet_xu: string; toa_an: string; nam: number | null; ket_qua_nhom: string; loai: LoaiLienKet; ten_loai: string; can_cu: string; huong?: 'den' | 'di' }
export interface VanBanLienKetDT { so_hieu: string; ten: string; loai: LoaiLienKet; ten_loai: string; can_cu: string; huong: 'den' | 'di'; nhac_dieu: boolean; co_trong_kho: boolean }
export interface DieuLienKet { id: number; dieu: string; tieu_de: string; so_hieu: string; ten_van_ban: string; loai: LoaiLienKet; ten_loai: string; can_cu: string }

/** Đồ thị trong bộ nhớ để tra nhanh khi mở một điều luật / vụ án. */
export class LegalGraph {
  private ra = new Map<string, Canh[]>();
  private vao = new Map<string, Canh[]>();
  constructor(readonly edges: Canh[], private laws: Map<number, Row>, private cases: Map<number, Row>, private vanBan: Map<string, Row>) {
    for (const e of edges) {
      const a = `${e.tu_loai}:${e.tu}`; const b = `${e.den_loai}:${e.den}`;
      this.ra.set(a, [...(this.ra.get(a) || []), e]); this.vao.set(b, [...(this.vao.get(b) || []), e]);
    }
  }

  private caseInfo(id: number) {
    const c = this.cases.get(id); if (!c) return null;
    return { id, so_hieu: String(c.so_hieu || ''), ten: String(c.ten || ''), loai_ban_ghi: c.loai_ban_ghi === 'an_le' ? 'Án lệ' : 'Bản án', cap_xet_xu: String(c.cap_xet_xu || ''), toa_an: String(c.toa_an || ''), nam: c.nam ?? null, ket_qua_nhom: String(c.ket_qua_nhom || '') };
  }

  /** Số vụ án áp dụng hoặc trích dẫn điều luật. */
  soVuAn(dieuId: number): number { return new Set((this.vao.get(`dieu_luat:${dieuId}`) || []).filter((e) => e.tu_loai === 'vu_an').map((e) => e.tu)).size; }

  /** Id các vụ án áp dụng / trích dẫn một trong các điều luật. */
  vuAnCuaDieu(dieuIds: number[]): Map<number, { dieu: number[]; loai: LoaiLienKet[] }> {
    const out = new Map<number, { dieu: number[]; loai: LoaiLienKet[] }>();
    for (const d of dieuIds) for (const e of this.vao.get(`dieu_luat:${d}`) || []) {
      if (e.tu_loai !== 'vu_an') continue;
      const id = Number(e.tu); const cur = out.get(id) || { dieu: [], loai: [] };
      if (!cur.dieu.includes(d)) { cur.dieu.push(d); cur.loai.push(e.loai); }
      out.set(id, cur);
    }
    return out;
  }

  /** Điều luật mà vụ án áp dụng / trích dẫn (id). */
  dieuCuaVuAn(caseId: number): number[] { return (this.ra.get(`vu_an:${caseId}`) || []).filter((e) => e.den_loai === 'dieu_luat').map((e) => Number(e.den)); }

  /** Thẻ "Liên kết" của một điều luật. */
  cuaDieu(dieuId: number): { vu_an: VuAnLienKet[]; van_ban: VanBanLienKetDT[]; so_hieu: string; dieu: string } {
    const law = this.laws.get(dieuId);
    const so = law ? String(law.so_hieu_van_ban) : '';
    const dieu = law ? String(law.dieu) : '';
    const vu_an: VuAnLienKet[] = [];
    for (const e of this.vao.get(`dieu_luat:${dieuId}`) || []) {
      const c = this.caseInfo(Number(e.tu)); if (!c) continue;
      vu_an.push({ ...c, loai: e.loai, ten_loai: TEN_LIEN_KET[e.loai], can_cu: e.can_cu });
    }
    const thu = (l: LoaiLienKet) => (l === 'an_le_dieu' ? 0 : l === 'ap_dung' ? 1 : 2);
    vu_an.sort((a, b) => thu(a.loai) - thu(b.loai) || (b.nam || 0) - (a.nam || 0));
    const van_ban: VanBanLienKetDT[] = [];
    const so_k = key(so);
    const n = dieu.replace(/^Điều\s+/u, '');
    const reDieu = n ? new RegExp(`(^|[^\\p{L}\\d])(Điều|điều)\\s+${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\d\\p{L}])`, 'u') : null;
    for (const e of this.vao.get(`van_ban:${so_k}`) || []) if (e.tu_loai === 'van_ban') {
      const v = this.vanBan.get(e.tu);
      van_ban.push({ so_hieu: String(v?.so_hieu || e.tu), ten: String(v?.ten || ''), loai: e.loai, ten_loai: e.loai === 'sua_doi' ? 'Văn bản sửa đổi, bổ sung' : e.loai === 'thay_the' ? 'Văn bản thay thế' : TEN_LIEN_KET[e.loai],
        can_cu: e.can_cu, huong: 'den', nhac_dieu: !!reDieu && e.loai === 'sua_doi' && reDieu.test(e.can_cu.split(' của văn bản số')[0]), co_trong_kho: !!v });
    }
    for (const e of this.ra.get(`van_ban:${so_k}`) || []) if (e.den_loai === 'van_ban') {
      const v = this.vanBan.get(e.den);
      van_ban.push({ so_hieu: String(v?.so_hieu || e.den), ten: String(v?.ten || ''), loai: e.loai, ten_loai: e.loai === 'sua_doi' ? 'Văn bản được văn bản này sửa đổi' : e.loai === 'thay_the' ? 'Văn bản bị văn bản này thay thế' : TEN_LIEN_KET[e.loai],
        can_cu: e.can_cu, huong: 'di', nhac_dieu: false, co_trong_kho: !!v });
    }
    van_ban.sort((a, b) => Number(b.nhac_dieu) - Number(a.nhac_dieu) || (a.huong === 'den' ? 0 : 1) - (b.huong === 'den' ? 0 : 1));
    return { vu_an, van_ban, so_hieu: so, dieu };
  }

  /** Thẻ "Liên kết" của một vụ án: điều luật áp dụng, vụ án liên quan (hai chiều). */
  cuaVuAn(caseId: number): { dieu_luat: DieuLienKet[]; vu_an: VuAnLienKet[] } {
    const dieu_luat: DieuLienKet[] = [];
    const vu_an: VuAnLienKet[] = [];
    for (const e of this.ra.get(`vu_an:${caseId}`) || []) {
      if (e.den_loai === 'dieu_luat') {
        const l = this.laws.get(Number(e.den)); if (!l) continue;
        dieu_luat.push({ id: Number(e.den), dieu: String(l.dieu), tieu_de: String(l.tieu_de || ''), so_hieu: String(l.so_hieu_van_ban), ten_van_ban: String(l.ten_van_ban || ''), loai: e.loai, ten_loai: TEN_LIEN_KET[e.loai], can_cu: e.can_cu });
      } else if (e.den_loai === 'vu_an') {
        const c = this.caseInfo(Number(e.den)); if (c) vu_an.push({ ...c, loai: e.loai, ten_loai: TEN_LIEN_KET[e.loai], can_cu: e.can_cu, huong: 'di' });
      }
    }
    for (const e of this.vao.get(`vu_an:${caseId}`) || []) if (e.tu_loai === 'vu_an') {
      const c = this.caseInfo(Number(e.tu));
      const ten = e.loai === 'phuc_tham_cua' ? 'Được xét xử phúc thẩm bởi' : e.loai === 'giam_doc_tham_cua' ? 'Được giám đốc thẩm bởi' : e.loai === 'ap_dung_an_le' ? 'Được áp dụng trong' : e.loai === 'nguon_an_le' ? 'Là nguồn của án lệ' : TEN_LIEN_KET[e.loai];
      if (c) vu_an.push({ ...c, loai: e.loai, ten_loai: ten, can_cu: e.can_cu, huong: 'den' });
    }
    dieu_luat.sort((a, b) => (a.loai === 'trich_dan' ? 1 : 0) - (b.loai === 'trich_dan' ? 1 : 0));
    return { dieu_luat, vu_an };
  }

  /** Số liên kết theo loại (để hiện trên Tổng quan và kiểm thử). */
  thongKe(): Record<string, number> {
    const out: Record<string, number> = {};
    for (const e of this.edges) out[e.loai] = (out[e.loai] || 0) + 1;
    return out;
  }
}

export function soHieuKey(s: string) { return normSoHieu(s).toLowerCase(); }
