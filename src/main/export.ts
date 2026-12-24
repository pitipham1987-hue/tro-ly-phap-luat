// Xuất báo cáo (bản 1.3.0): một câu trả lời hoặc cả hội thoại ra Word (.docx) hoặc PDF.
// Không cần thư viện ngoài: .docx là tệp zip chứa XML (tự ghi zip không nén), PDF in từ HTML bằng Chromium của Electron.
// Nội dung: câu hỏi, 3 phần trả lời, bảng trích dẫn có link nguồn, ngày cập nhật dữ liệu, dòng "chỉ để tham khảo".
import type { AgentAnswer } from '../shared/types';
import { tenPhamVi } from '../shared/scope';
import { vnDate, type ThoiDiem } from '../retrieval/timepoint';
import type { BaoCaoNC } from '../agent/research';

export const DISCLAIMER = 'Thông tin chỉ để tham khảo, không thay thế tư vấn pháp lý chính thức.';

export interface ExportItem { cau_hoi: string; tra_loi: AgentAnswer | null; noi_dung?: string }
export interface ExportDoc { tieu_de: string; ngay_du_lieu: string; ngay_xuat: string; phien_ban: string; items: ExportItem[]; /** Phần đầu tùy chọn (bản 1.4.0: hồ sơ vụ việc). */ mo_dau?: ExportBlock[] }

/* ---------------- Dựng nội dung chung (khối) ---------------- */
export type ExportBlock = { k: 'h1' | 'h2' | 'h3' | 'p' | 'li' | 'note' | 'quote'; t: string } | { k: 'table'; head: string[]; rows: { cells: string[]; link?: string }[] };
type Block = ExportBlock;

function fmtDate(iso: string) { const d = new Date(iso); return isNaN(+d) ? (iso || 'chưa rõ') : d.toLocaleString('vi-VN', { hour12: false, timeZone: 'Asia/Ho_Chi_Minh' }); }

export function blocksOf(doc: ExportDoc): Block[] {
  const b: Block[] = [];
  b.push({ k: 'h1', t: doc.tieu_de });
  b.push({ k: 'p', t: `Ngày xuất: ${fmtDate(doc.ngay_xuat)} · Dữ liệu cập nhật lần cuối: ${fmtDate(doc.ngay_du_lieu)} · Phiên bản ứng dụng ${doc.phien_ban}` });
  b.push({ k: 'note', t: DISCLAIMER });
  if (doc.mo_dau?.length) { b.push(...doc.mo_dau); if (doc.items.length) b.push({ k: 'h2', t: 'Các cuộc trò chuyện trong hồ sơ' }); }
  doc.items.forEach((it, i) => {
    b.push({ k: 'h2', t: `${doc.items.length > 1 ? `Câu hỏi ${i + 1}: ` : 'Câu hỏi: '}${it.cau_hoi}` });
    const a = it.tra_loi;
    if (!a) { if (it.noi_dung) b.push({ k: 'p', t: it.noi_dung }); return; }
    if (a.dang_hieu) b.push({ k: 'p', t: `Đang hiểu: ${a.dang_hieu}` });
    if (a.pham_vi && a.pham_vi !== 'tat_ca') b.push({ k: 'p', t: `Phạm vi: ${tenPhamVi(a.pham_vi)}` });
    if (!a.found) {
      b.push({ k: 'p', t: 'Không tìm thấy căn cứ phù hợp trong kho dữ liệu.' });
      if (a.goi_y_hoi_lai?.length) { b.push({ k: 'p', t: 'Có thể hỏi lại theo cách khác:' }); for (const g of a.goi_y_hoi_lai) b.push({ k: 'li', t: g }); }
      for (const l of a.luat) b.push({ k: 'li', t: `Gần đúng: ${l.dieu}${l.tieu_de ? '. ' + l.tieu_de : ''} — ${l.ten_van_ban} (số hiệu ${l.so_hieu})` });
      return;
    }
    if (a.tat_ca_het_hieu_luc) b.push({ k: 'note', t: 'Mọi điều luật tìm được cho câu hỏi này đều đã hết hiệu lực. Không dùng các điều này làm căn cứ.' });
    b.push({ k: 'h3', t: 'Căn cứ pháp luật' });
    if (!a.luat.length) b.push({ k: 'p', t: 'Không tìm thấy điều luật phù hợp trong kho dữ liệu.' });
    for (const l of a.luat) {
      b.push({ k: 'li', t: `${l.dieu}${l.tieu_de ? '. ' + l.tieu_de : ''} — ${l.ten_van_ban || 'Văn bản'} (số hiệu ${l.so_hieu}). Tình trạng hiệu lực: ${l.hieu_luc?.nhan || l.tinh_trang_hieu_luc}` });
      if (l.canh_bao_hieu_luc) b.push({ k: 'note', t: l.canh_bao_hieu_luc });
      b.push({ k: 'quote', t: l.trich.length > 1500 ? l.trich.slice(0, 1500) + '…' : l.trich });
    }
    b.push({ k: 'h3', t: 'Vụ án tương tự' });
    if (!a.vu_an.length) b.push({ k: 'p', t: 'Không tìm thấy vụ án phù hợp trong kho dữ liệu.' });
    for (const v of a.vu_an) b.push({ k: 'li', t: `${v.so_hieu} — ${v.loai_ban_ghi}, ${v.loai_an}, ${v.cap_xet_xu}, ${v.toa_an}${v.nam ? ', năm ' + v.nam : ''}. Kết quả: ${v.ket_qua.length > 400 ? v.ket_qua.slice(0, 400) + '…' : v.ket_qua}` });
    b.push({ k: 'h3', t: 'Kinh nghiệm xử lý' });
    if (!a.kinh_nghiem.length) b.push({ k: 'p', t: 'Chưa có đoạn "nội dung án lệ" hoặc "nhận định của Tòa" phù hợp trong kho dữ liệu.' });
    for (const k of a.kinh_nghiem) b.push({ k: 'quote', t: `“${k.diem}” (${k.so_hieu}, ${k.phan})` });
    b.push({ k: 'h3', t: 'Bảng trích dẫn' });
    b.push({
      k: 'table', head: ['Trích dẫn', 'Loại', 'Hiệu lực', 'Nguồn'],
      rows: [
        ...a.luat.map((l) => ({ cells: [`${l.dieu} — ${l.so_hieu}`, 'Điều luật', l.hieu_luc?.nhan || l.tinh_trang_hieu_luc, l.nguon_url || 'Thiếu link nguồn'], link: l.nguon_url })),
        ...a.vu_an.map((v) => ({ cells: [v.so_hieu, v.loai_ban_ghi, '—', v.nguon_url || 'Thiếu link nguồn'], link: v.nguon_url })),
      ],
    });
    if (a.kiem_tra) b.push({ k: 'p', t: `Đã đối chiếu ${a.kiem_tra.khop}/${a.kiem_tra.tong} trích dẫn với kho dữ liệu.` });
    if (a.llm_nhan) b.push({ k: 'p', t: `Đoạn tóm tắt viết bởi ${a.llm_nhan}, chỉ từ các trích dẫn trên.` });
    if (a.thoi_diem) b.push(...thoiDiemBlocks(a.thoi_diem));
  });
  b.push({ k: 'note', t: DISCLAIMER });
  return b;
}

/** Khối "Luật tại thời điểm" (bản 1.5.0). */
export function thoiDiemBlocks(td: ThoiDiem): Block[] {
  const b: Block[] = [{ k: 'h3', t: `Luật tại thời điểm ${vnDate(td.ngay)}` }, { k: 'p', t: td.tom_tat }];
  for (const k of td.ket_qua) {
    b.push({ k: 'li', t: `${k.dieu}${k.tieu_de ? '. ' + k.tieu_de : ''} — văn bản số ${k.so_hieu}: ${k.nhan}` });
    for (const g of k.ghi_chu) b.push({ k: 'note', t: g });
    for (const t of k.tuong_ung) { b.push({ k: 'p', t: `Điều áp dụng vào ngày đó: ${t.dieu}${t.tieu_de ? '. ' + t.tieu_de : ''} — ${t.ten_van_ban || 'văn bản'} số ${t.so_hieu} (${t.cach_tim.toLowerCase()})` }); b.push({ k: 'quote', t: t.trich.length > 1200 ? t.trich.slice(0, 1200) + '…' : t.trich }); }
    for (const s of k.sua_doi) { b.push({ k: 'p', t: `Văn bản sửa đổi số ${s.so_hieu}: ${s.ghi_chu}` }); b.push({ k: 'quote', t: s.doan }); }
  }
  return b;
}

/** Báo cáo nghiên cứu sâu (bản 1.5.0): kế hoạch, từng bước, tổng hợp, bảng nguồn đánh số. */
export function researchBlocks(r: BaoCaoNC): Block[] {
  const ref = (ns: number[]) => ns.map((n) => `[${n}]`).join('');
  const b: Block[] = [{ k: 'h2', t: `Câu hỏi: ${r.cau_hoi}` }];
  if (r.pham_vi && r.pham_vi !== 'tat_ca') b.push({ k: 'p', t: `Phạm vi: ${tenPhamVi(r.pham_vi)}` });
  if (r.ngay_su_viec) b.push({ k: 'p', t: `Ngày xảy ra sự việc: ${vnDate(r.ngay_su_viec)}` });
  b.push({ k: 'h3', t: `Kế hoạch ${r.ke_hoach.length} bước (${r.lap_ke_hoach === 'mo_hinh' ? 'do mô hình đề xuất' : 'theo quy tắc'})` });
  for (const s of r.ke_hoach) b.push({ k: 'li', t: `${s.so}. ${s.tieu_de}` });
  for (const k of r.buoc) {
    b.push({ k: 'h3', t: `Bước ${k.buoc.so}. ${k.buoc.tieu_de}` });
    if (!k.tim_thay) b.push({ k: 'p', t: k.ghi_chu || 'Không tìm thấy.' });
    for (const d of k.diem) b.push({ k: 'li', t: `${d.text} ${ref(d.nguon)}`.trim() });
    if (k.tim_thay && k.ghi_chu) b.push({ k: 'note', t: k.ghi_chu });
  }
  b.push({ k: 'h3', t: r.ket_luan_che_do === 'mo_hinh' ? `Tổng hợp (viết bởi ${r.mo_hinh}, đã kiểm tra trích dẫn)` : 'Tổng hợp (ghép từ các phát hiện)' });
  for (const d of r.ket_luan) b.push({ k: 'li', t: `${d.text} ${ref(d.nguon)}`.trim() });
  if (r.ghi_chu_mo_hinh) b.push({ k: 'note', t: r.ghi_chu_mo_hinh });
  if (r.thoi_diem) b.push(...thoiDiemBlocks(r.thoi_diem));
  b.push({ k: 'h3', t: 'Nguồn' });
  b.push({ k: 'table', head: ['Số', 'Trích dẫn', 'Hiệu lực', 'Nguồn'], rows: r.nguon.map((s) => ({ cells: [`[${s.so}]`, s.nhan, s.hieu_luc?.nhan || '—', s.nguon_url || 'Thiếu link nguồn'], link: s.nguon_url })) });
  return b;
}

/* ---------------- HTML (cho PDF) ---------------- */
const h = (s: string) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
export function buildHtml(doc: ExportDoc): string {
  const body = blocksOf(doc).map((b) => {
    if (b.k === 'table') return `<table><thead><tr>${b.head.map((x) => `<th>${h(x)}</th>`).join('')}</tr></thead><tbody>${b.rows.map((r) => `<tr>${r.cells.map((c, i) => `<td>${i === 3 && r.link ? `<a href="${h(r.link)}">${h(c)}</a>` : h(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
    if (b.k === 'li') return `<ul><li>${h(b.t)}</li></ul>`;
    if (b.k === 'note') return `<p class="note">⚠ ${h(b.t)}</p>`;
    if (b.k === 'quote') return `<blockquote>${h(b.t)}</blockquote>`;
    return `<${b.k}>${h(b.t)}</${b.k}>`;
  }).join('\n');
  return `<!DOCTYPE html><html lang="vi"><head><meta charset="utf-8"><title>${h(doc.tieu_de)}</title><style>
body{font-family:"Times New Roman","Segoe UI",Arial,sans-serif;font-size:12pt;line-height:1.45;color:#111;margin:0}
h1{font-size:18pt;margin:0 0 6pt}h2{font-size:14pt;margin:16pt 0 6pt;border-bottom:1px solid #999}h3{font-size:12.5pt;margin:10pt 0 4pt}
ul{margin:2pt 0;padding-left:18pt}blockquote{margin:3pt 0 6pt 14pt;padding-left:8pt;border-left:3px solid #bbb;color:#333;white-space:pre-wrap}
.note{color:#8a4b00;font-style:italic}table{border-collapse:collapse;width:100%;font-size:10pt;margin:4pt 0}th,td{border:1px solid #999;padding:3pt 5pt;text-align:left;vertical-align:top;word-break:break-word}a{color:#1a4fd6}
</style></head><body>${body}</body></html>`;
}

/* ---------------- DOCX ---------------- */
const x = (s: string) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!)).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
const run = (t: string, rpr = '') => t.split('\n').map((line, i) => `${i ? '<w:r><w:br/></w:r>' : ''}<w:r>${rpr ? `<w:rPr>${rpr}</w:rPr>` : ''}<w:t xml:space="preserve">${x(line)}</w:t></w:r>`).join('');
const para = (t: string, ppr = '', rpr = '') => `<w:p>${ppr ? `<w:pPr>${ppr}</w:pPr>` : ''}${run(t, rpr)}</w:p>`;

export function buildDocx(doc: ExportDoc): Buffer {
  const rels: string[] = [];
  const link = (url: string, text: string) => {
    const id = `rIdL${rels.length + 1}`;
    rels.push(`<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="${x(url)}" TargetMode="External"/>`);
    return `<w:hyperlink r:id="${id}"><w:r><w:rPr><w:rStyle w:val="Hyperlink"/><w:color w:val="1A4FD6"/><w:u w:val="single"/></w:rPr><w:t xml:space="preserve">${x(text)}</w:t></w:r></w:hyperlink>`;
  };
  const body = blocksOf(doc).map((b) => {
    switch (b.k) {
      case 'h1': return para(b.t, '<w:pStyle w:val="Heading1"/>');
      case 'h2': return para(b.t, '<w:pStyle w:val="Heading2"/>');
      case 'h3': return para(b.t, '<w:pStyle w:val="Heading3"/>');
      case 'li': return para('• ' + b.t, '<w:ind w:left="360" w:hanging="220"/>');
      case 'note': return para('⚠ ' + b.t, '', '<w:i/><w:color w:val="8A4B00"/>');
      case 'quote': return para(b.t, '<w:ind w:left="567"/><w:pBdr><w:left w:val="single" w:sz="12" w:space="6" w:color="BBBBBB"/></w:pBdr>', '<w:color w:val="333333"/>');
      case 'table': {
        const cell = (inner: string, bold = false) => `<w:tc><w:tcPr><w:tcW w:w="0" w:type="auto"/></w:tcPr><w:p>${bold ? run(inner, '<w:b/>') : inner}</w:p></w:tc>`;
        const head = `<w:tr>${b.head.map((hh) => cell(hh, true)).join('')}</w:tr>`;
        const rows = b.rows.map((r) => `<w:tr>${r.cells.map((c, i) => cell(i === 3 && r.link ? link(r.link, c) : run(c))).join('')}</w:tr>`).join('');
        const bd = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((s) => `<w:${s} w:val="single" w:sz="4" w:space="0" w:color="999999"/>`).join('');
        return `<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/><w:tblBorders>${bd}</w:tblBorders></w:tblPr>${head}${rows}</w:tbl><w:p/>`;
      }
      default: return para(b.t);
    }
  }).join('');
  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1418" w:header="709" w:footer="709" w:gutter="0"/></w:sectPr></w:body></w:document>`;
  const heading = (id: string, name: string, sz: number) => `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="240" w:after="80"/><w:outlineLvl w:val="${id.slice(-1) as any - 1}"/></w:pPr><w:rPr><w:b/><w:sz w:val="${sz}"/></w:rPr></w:style>`;
  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:eastAsia="Times New Roman" w:cs="Times New Roman"/><w:sz w:val="24"/><w:lang w:val="vi-VN"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="80" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>${heading('Heading1', 'heading 1', 34)}${heading('Heading2', 'heading 2', 28)}${heading('Heading3', 'heading 3', 25)}
<w:style w:type="character" w:styleId="Hyperlink"><w:name w:val="Hyperlink"/><w:rPr><w:color w:val="1A4FD6"/><w:u w:val="single"/></w:rPr></w:style></w:styles>`;
  const files: [string, string][] = [
    ['[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`],
    ['_rels/.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`],
    ['docProps/core.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${x(doc.tieu_de)}</dc:title><dc:creator>Trợ lý Pháp luật &amp; Xét xử</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${x(doc.ngay_xuat.slice(0, 19))}Z</dcterms:created></cp:coreProperties>`],
    ['word/document.xml', documentXml],
    ['word/styles.xml', stylesXml],
    ['word/_rels/document.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdS" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>${rels.join('')}</Relationships>`],
  ];
  return zipStore(files.map(([n, c]) => [n, Buffer.from(c, 'utf8')]));
}

/* ---------------- Zip (không nén, đủ cho .docx) ---------------- */
const CRC_TABLE = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
export function crc32(b: Uint8Array): number { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC_TABLE[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

export function zipStore(entries: [string, Buffer][]): Buffer {
  const parts: Buffer[] = []; const central: Buffer[] = []; let off = 0;
  const d = new Date(); const dosTime = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1); const dosDate = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  for (const [name, data] of entries) {
    const nb = Buffer.from(name, 'utf8'); const crc = crc32(data);
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0x0800, 6); lh.writeUInt16LE(0, 8);
    lh.writeUInt16LE(dosTime, 10); lh.writeUInt16LE(dosDate, 12); lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(data.length, 18); lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(nb.length, 26); lh.writeUInt16LE(0, 28);
    parts.push(lh, nb, data);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(0x0800, 8); ch.writeUInt16LE(0, 10);
    ch.writeUInt16LE(dosTime, 12); ch.writeUInt16LE(dosDate, 14); ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(data.length, 20); ch.writeUInt32LE(data.length, 24); ch.writeUInt16LE(nb.length, 28);
    ch.writeUInt32LE(off, 42); central.push(ch, nb);
    off += 30 + nb.length + data.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  return Buffer.concat([...parts, cd, end]);
}

/** Đọc tệp zip không nén (dùng trong kiểm thử): tên tệp -> nội dung, có kiểm tra CRC. */
export function unzipStore(buf: Buffer): Map<string, Buffer> {
  const out = new Map<string, Buffer>(); let p = 0;
  while (buf.readUInt32LE(p) === 0x04034b50) {
    const crc = buf.readUInt32LE(p + 14); const size = buf.readUInt32LE(p + 18); const nl = buf.readUInt16LE(p + 26); const el = buf.readUInt16LE(p + 28);
    const name = buf.subarray(p + 30, p + 30 + nl).toString('utf8'); const data = buf.subarray(p + 30 + nl + el, p + 30 + nl + el + size);
    if (crc32(data) !== crc) throw new Error(`Sai CRC: ${name}`);
    out.set(name, Buffer.from(data)); p += 30 + nl + el + size;
  }
  return out;
}

/** Tên tệp gợi ý: bỏ ký tự Windows không cho phép. */
export function safeFileName(s: string): string {
  return (s || 'tra-loi').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) || 'tra-loi';
}
