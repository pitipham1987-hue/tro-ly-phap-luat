// Mẫu đơn điền sẵn (bản 1.5.0): dựng tệp Word, tìm điều luật làm căn cứ trong kho, điền sẵn từ hồ sơ / tài liệu trên máy.
// App không ký, không nộp: tệp Word để người dùng tự sửa, ký và nộp.
import type { Db } from './db';
import type { Retrievers, LawRow } from '../retrieval/retrievers';
import { zipStore } from './export';
import { dongDon, LUU_Y_DON, MAU_DON, truongThieu, type LoaiDon } from '../shared/forms';
import { normSoHieu, stripOcrTag } from '../shared/text';

export interface CanCuDon { dieu: string; tieu_de: string; so_hieu: string; ten_van_ban: string; trich: string; id: number; nguon_url: string }

/** Điều luật làm căn cứ cho mẫu đơn: lấy trong Bộ luật Tố tụng dân sự mới nhất có trong kho (không dùng phiên bản cũ). */
export function canCuDon(db: Db, rt: Retrievers, loai: LoaiDon): { co: CanCuDon[]; thieu: string[]; van_ban: string } {
  const vbs = db.all("SELECT so_hieu, ten, ngay_ban_hanh FROM van_ban WHERE ten LIKE 'Bộ luật Tố tụng dân sự%' ORDER BY ngay_ban_hanh DESC")
    .filter((v) => !rt.isOld(v.so_hieu) && rt.lawsOf(v.so_hieu).length);
  const want = MAU_DON[loai].dieu_can_cu;
  if (!vbs.length) return { co: [], thieu: want, van_ban: '' };
  const vb = vbs[0]; const laws = rt.lawsOf(vb.so_hieu);
  const co: CanCuDon[] = [];
  for (const d of want) { const l = laws.find((x: LawRow) => x.dieu === d); if (l) co.push({ dieu: l.dieu, tieu_de: l.tieu_de, so_hieu: normSoHieu(vb.so_hieu), ten_van_ban: vb.ten, trich: stripOcrTag(l.noi_dung || ''), id: l.id, nguon_url: l.nguon_url }); }
  return { co, thieu: want.filter((d) => !co.some((x) => x.dieu === d)), van_ban: `${vb.ten}` };
}

/** "ngày 15 tháng 3 năm 2099", "15/03/2099" hoặc "2099-03-15" -> "2099-03-15"; không đọc được thì rỗng. */
export function ngayIso(s: string): string {
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/); if (m) return s;
  m = s.match(/ngày\s+(\d{1,2})\s+tháng\s+(\d{1,2})\s+năm\s+(\d{4})/iu) || s.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (!m) return '';
  const [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
  return d >= 1 && d <= 31 && mo >= 1 && mo <= 12 ? `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}` : '';
}

/** Điền sẵn từ hồ sơ vụ việc (danh mục tài liệu) và tài liệu đã phân tích (số, ngày, tòa án của bản án sơ thẩm). */
export function dienSan(db: Db, loai: LoaiDon, nguon: { hoSoId?: number | null; taiLieuId?: number | null }): { du_lieu: Record<string, string>; ghi_chu: string[] } {
  const d: Record<string, string> = {}; const ghi: string[] = [];
  if (nguon.hoSoId) {
    const hs = db.get('SELECT id, ten FROM ho_so WHERE id=?', [Number(nguon.hoSoId)]);
    if (hs) {
      const tl = db.all("SELECT t.ten_tep FROM ho_so_muc m JOIN tai_lieu t ON t.id=m.ref_id WHERE m.ho_so_id=? AND m.loai='tai_lieu' ORDER BY m.id", [hs.id]).map((r) => String(r.ten_tep));
      if (tl.length) { d.tai_lieu = tl.join('\n'); ghi.push(`Danh mục tài liệu lấy từ ${tl.length} tài liệu trong hồ sơ «${hs.ten}» (tên tệp; anh/chị sửa thành tên tài liệu).`); }
      else ghi.push(`Hồ sơ «${hs.ten}» chưa có tài liệu nào để đưa vào danh mục.`);
    }
  }
  if (loai === 'khang_cao' && nguon.taiLieuId) {
    const t = db.get('SELECT ten_tep, phan_tich FROM tai_lieu WHERE id=?', [Number(nguon.taiLieuId)]);
    let tt: any = null; try { tt = JSON.parse(t?.phan_tich || 'null')?.thong_tin; } catch { tt = null; }
    if (tt) {
      const so = String(tt.so_hieu || '').replace(/^.*?số\s*:?\s*/iu, '').trim();
      if (so) d.so_ban_an = so;
      const iso = ngayIso(String(tt.ngay || '')); if (iso) d.ngay_ban_an = iso;
      if (tt.toa_an) d.toa_an_so_tham = String(tt.toa_an).replace(/^(tòa án nhân dân|toà án nhân dân|tand)\s*/iu, '').trim();
      if (d.toa_an_so_tham && !d.toa_an) d.toa_an = d.toa_an_so_tham;
      ghi.push(`Số, ngày, tòa án của bản án lấy từ tài liệu «${t?.ten_tep || ""}» đã phân tích${/sơ thẩm/i.test(String(tt.cap_xet_xu || '')) ? '' : ' (tài liệu không ghi rõ là bản án sơ thẩm, anh/chị kiểm tra lại)'}.`);
    }
  }
  return { du_lieu: d, ghi_chu: ghi };
}

const x = (s: string) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!)).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');

/** Tệp Word của đơn: phần đơn theo bố cục mẫu, sau đó một trang "Ghi chú của ứng dụng" (xóa trước khi in nộp). */
export function buildFormDocx(loai: LoaiDon, data: Record<string, string>, canCu: CanCuDon[], ngayXuat: string, phienBan: string): Buffer {
  const m = MAU_DON[loai];
  const p = (t: string, o: { can?: string; dam?: boolean; nghieng?: boolean; co?: number; thut?: boolean; mau?: string; truocTrang?: boolean; sauKhoang?: number } = {}) => {
    const ppr = `${o.truocTrang ? '<w:pageBreakBefore/>' : ''}${o.can ? `<w:jc w:val="${o.can === 'giua' ? 'center' : o.can === 'phai' ? 'right' : 'left'}"/>` : ''}${o.thut ? '<w:ind w:left="567"/>' : ''}<w:spacing w:after="${o.sauKhoang ?? 100}"/>`;
    const rpr = `${o.dam ? '<w:b/>' : ''}${o.nghieng ? '<w:i/>' : ''}${o.co ? `<w:sz w:val="${o.co}"/>` : ''}${o.mau ? `<w:color w:val="${o.mau}"/>` : ''}`;
    return `<w:p><w:pPr>${ppr}</w:pPr><w:r>${rpr ? `<w:rPr>${rpr}</w:rPr>` : ''}<w:t xml:space="preserve">${x(t)}</w:t></w:r></w:p>`;
  };
  const body: string[] = [];
  for (const l of dongDon(loai, data)) body.push(p(l.t, { can: l.can, dam: l.dam, nghieng: l.nghieng, co: l.co, thut: l.thut, sauKhoang: l.ky ? 40 : undefined }));
  body.push(p(''), p(''), p(''));
  // Trang ghi chú: hướng dẫn từng mục, căn cứ trong kho, lời nhắc tự ký, tự nộp.
  body.push(p('GHI CHÚ CỦA ỨNG DỤNG (xóa trang này trước khi in nộp)', { dam: true, truocTrang: true, mau: '8A4B00' }));
  body.push(p(LUU_Y_DON, { nghieng: true, mau: '8A4B00' }));
  body.push(p(`Bố cục theo ${m.mau_so}. Phần hướng dẫn dưới đây là lời của ứng dụng, không phải văn bản chính thức.`, { nghieng: true }));
  for (const [n, h] of Object.entries(m.huong_dan)) body.push(p(`(${n}) ${h}`));
  const thieu = truongThieu(loai, data);
  if (thieu.length) body.push(p(`Mục bắt buộc còn trống: ${thieu.join('; ')}.`, { dam: true, mau: 'B00020' }));
  body.push(p('Căn cứ trong kho dữ liệu trên máy', { dam: true }));
  if (!canCu.length) body.push(p(`Kho chưa có ${m.dieu_can_cu.join(', ')} Bộ luật Tố tụng dân sự; anh/chị tự đối chiếu văn bản chính thức.`, { nghieng: true }));
  for (const c of canCu) {
    body.push(p(`${c.dieu}${c.tieu_de ? '. ' + c.tieu_de : ''} — ${c.ten_van_ban} (số hiệu ${c.so_hieu})`, { dam: true }));
    body.push(p(c.trich.length > 3000 ? c.trich.slice(0, 3000) + '…' : c.trich, { thut: true, mau: '333333' }));
    if (c.nguon_url) body.push(p(`Nguồn: ${c.nguon_url}`, { thut: true, nghieng: true }));
  }
  body.push(p(`Tạo bởi Trợ lý Pháp luật & Xét xử ${phienBan}, ${new Date(ngayXuat).toLocaleString('vi-VN', { hour12: false, timeZone: 'Asia/Ho_Chi_Minh' })}.`, { nghieng: true, co: 20 }));
  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:body>${body.join('')}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1701" w:header="709" w:footer="709" w:gutter="0"/></w:sectPr></w:body></w:document>`;
  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:eastAsia="Times New Roman" w:cs="Times New Roman"/><w:sz w:val="26"/><w:lang w:val="vi-VN"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="100" w:line="300" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style></w:styles>`;
  const files: [string, string][] = [
    ['[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>`],
    ['_rels/.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`],
    ['word/document.xml', documentXml],
    ['word/styles.xml', stylesXml],
    ['word/_rels/document.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdS" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`],
  ];
  return zipStore(files.map(([n, c]) => [n, Buffer.from(c, 'utf8')]));
}

/* ---------- Lưu bản nháp đơn trên máy ---------- */
const ALLOWED = (loai: LoaiDon) => new Set(MAU_DON[loai].truong.map((t) => t.id));
export function sachDuLieu(loai: LoaiDon, d: Record<string, unknown>): Record<string, string> {
  const ok = ALLOWED(loai); const out: Record<string, string> = {};
  for (const [k, val] of Object.entries(d || {})) if (ok.has(k)) out[k] = String(val ?? '').slice(0, 6000);
  return out;
}
export function saveDraft(db: Db, id: number | null, loai: LoaiDon, ten: string, d: Record<string, string>): number {
  const now = new Date().toISOString(); const t = String(ten || MAU_DON[loai].ten).trim().slice(0, 120);
  if (id && db.get('SELECT 1 FROM mau_don WHERE id=?', [id])) { db.run('UPDATE mau_don SET ten=?, du_lieu=?, cap_nhat_luc=? WHERE id=?', [t, JSON.stringify(d), now, id]); return id; }
  db.run('INSERT INTO mau_don (loai, ten, du_lieu, tao_luc, cap_nhat_luc) VALUES (?,?,?,?,?)', [loai, t, JSON.stringify(d), now, now]);
  return db.lastId();
}
