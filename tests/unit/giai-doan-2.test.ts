// Kiểm thử đơn vị cho 4 tính năng giai đoạn 2 (bản 1.4.0). Dữ liệu giả năm 2099 / chữ "KIỂM THỬ", hoặc dựng ngay trong kiểm thử.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { Db } from '../../src/main/db';
import { buildFixtureDb } from '../support/fixture-db';
import { Retrievers } from '../../src/retrieval/retrievers';
import { buildEdges, LegalGraph } from '../../src/retrieval/graph';
import { chieuKetQua, NGUOC } from '../../src/retrieval/outcome';
import { findSimilarCases, cumTrung } from '../../src/agent/similar';
import { docxToText, unzip } from '../../src/ingest/docx';
import { analyzeText, dongThoiGian, loaiTep, readDocument, thongTinVanBan, tomTat } from '../../src/agent/docanalysis';
import * as HS from '../../src/main/hoso';
import { buildDocx, buildHtml, crc32, unzipStore, zipStore } from '../../src/main/export';

const WASM = path.join(__dirname, 'sql-wasm.wasm');
const FIX = path.join(__dirname, '../../fixtures');
const now = '2099-01-01T00:00:00.000Z';

/* ---------- Kết quả vụ án: chiều và chiều ngược ---------- */
test('kết quả: "không chấp nhận yêu cầu" là bác, không bị nhầm thành chấp nhận', () => {
  assert.equal(chieuKetQua('Không chấp nhận yêu cầu khởi kiện của nguyên đơn KIỂM THỬ.'), 'bac');
  assert.equal(chieuKetQua('Chấp nhận một phần yêu cầu khởi kiện của nguyên đơn.'), 'chap_nhan');
  assert.equal(chieuKetQua('Không chấp nhận kháng cáo của bị đơn, giữ nguyên bản án sơ thẩm.'), 'giu_nguyen');
  assert.equal(chieuKetQua('Hủy bản án dân sự phúc thẩm và giao hồ sơ cho Tòa án xét xử lại.'), 'sua_huy');
  assert.equal(chieuKetQua('Chấp nhận kháng cáo, sửa bản án sơ thẩm.'), 'sua_huy');
  assert.equal(chieuKetQua('Tuyên bố bị cáo KIỂM THỬ phạm tội trộm cắp tài sản, xử phạt 12 tháng tù.'), 'co_toi');
  assert.equal(chieuKetQua('Tuyên bố bị cáo KIỂM THỬ không phạm tội.'), 'khong_toi');
  assert.equal(chieuKetQua('Đình chỉ giải quyết vụ án.'), 'dinh_chi');
  assert.equal(chieuKetQua(''), 'khac');
  assert.deepEqual(NGUOC.chap_nhan, ['bac']);
  assert.deepEqual(NGUOC.giu_nguyen, ['sua_huy']);
});

/* ---------- Đồ thị pháp lý ---------- */
const LAWS = [
  { id: 1, so_hieu_van_ban: '91/2015/QH13', dieu: 'Điều 166', tieu_de: 'Quyền đòi lại tài sản' },
  { id: 2, so_hieu_van_ban: '91/2015/QH13', dieu: 'Điều 175', tieu_de: 'Ranh giới giữa các bất động sản' },
  { id: 3, so_hieu_van_ban: '45/2013/QH13', dieu: 'Điều 203', tieu_de: 'Thẩm quyền giải quyết tranh chấp đất đai' },
];
const CASES = [
  { id: 10, so_hieu: 'Bản án số 12/2099/DS-ST', loai_ban_ghi: 'ban_an', cap_xet_xu: 'Sơ thẩm', toa_an: 'TAND huyện Kiểm Thử', ten: 'Tranh chấp ranh giới KIỂM THỬ',
    ket_qua: 'Chấp nhận yêu cầu khởi kiện.', tom_tat: '', noi_dung_an_le: '', nhan_dinh: 'Xét theo Điều 166 Bộ luật Dân sự năm 2015 thì nguyên đơn có quyền.', dieu_luat_trich: JSON.stringify(['Điều 175 Bộ luật Dân sự năm 2015', 'Điều 166 Bộ luật Dân sự năm 2015', 'Điều 175 Bộ luật Dân sự']) },
  { id: 11, so_hieu: 'Bản án số 30/2099/DS-PT', loai_ban_ghi: 'ban_an', cap_xet_xu: 'Phúc thẩm', toa_an: 'TAND tỉnh Kiểm Thử', ten: 'Tranh chấp ranh giới KIỂM THỬ',
    ket_qua: 'Không chấp nhận kháng cáo, giữ nguyên bản án sơ thẩm.', tom_tat: 'Bản án dân sự sơ thẩm số 12/2099/DS-ST ngày 01/02/2099 của TAND huyện Kiểm Thử bị kháng cáo.',
    noi_dung_an_le: '', nhan_dinh: 'Áp dụng Án lệ số 91/2099/AL về xác định ranh giới.', dieu_luat_trich: JSON.stringify(['Điều 175 Bộ luật Dân sự năm 2015']) },
  { id: 12, so_hieu: 'Bản án số 12/2099/DS-ST', loai_ban_ghi: 'ban_an', cap_xet_xu: 'Sơ thẩm', toa_an: 'TAND huyện Khác', ten: 'Vụ cùng số, khác tòa', ket_qua: '', tom_tat: '', noi_dung_an_le: '', nhan_dinh: '', dieu_luat_trich: '[]' },
  { id: 13, so_hieu: 'Án lệ số 91/2099/AL', loai_ban_ghi: 'an_le', cap_xet_xu: 'Giám đốc thẩm', toa_an: 'Hội đồng Thẩm phán TANDTC', ten: 'Án lệ KIỂM THỬ', ket_qua: '', tom_tat: '', noi_dung_an_le: '', nhan_dinh: '', dieu_luat_trich: '[]' },
  { id: 14, so_hieu: 'Bản án số 7/2099/DS-ST', loai_ban_ghi: 'ban_an', cap_xet_xu: 'Sơ thẩm', toa_an: 'TAND huyện Kiểm Thử', ten: 'Luật Đất đai, tên trùng',
    ket_qua: '', tom_tat: '', noi_dung_an_le: '', nhan_dinh: '', dieu_luat_trich: JSON.stringify(['Điều 203 Luật Đất đai']) },
];
const resolve = (ten: string) => (/Bộ luật Dân sự/.test(ten) ? ['91/2015/QH13'] : /Luật Đất đai/.test(ten) ? ['45/2013/QH13', '31/2024/QH15'] : []);
const HL = [{ cu: '91/2015/QH13', moi: '99/2099/QH99', loai: 'sua_doi' as const, can_cu: 'Điều 1. Sửa đổi, bổ sung Điều 175 của Bộ luật Dân sự của văn bản số 99/2099/QH99' }];

test('đồ thị: vụ án -> điều luật (áp dụng / viện dẫn), một liên kết cho mỗi điều, không đoán khi luật trùng tên', () => {
  const e = buildEdges(null, LAWS, CASES as any, HL, resolve);
  const ofCase = (id: number) => e.filter((x) => x.tu_loai === 'vu_an' && x.tu === String(id) && x.den_loai === 'dieu_luat');
  assert.deepEqual(ofCase(10).map((x) => [x.den, x.loai]).sort(), [['1', 'trich_dan'], ['2', 'ap_dung']]);
  assert.equal(ofCase(14).length, 0, 'Luật Đất đai có 2 văn bản cùng tên: không nối');
  assert.ok(ofCase(10).every((x) => x.can_cu.includes('Bản án số 12/2099/DS-ST')));
});

test('đồ thị: phúc thẩm của (khớp số và tên tòa), áp dụng án lệ, văn bản sửa đổi', () => {
  const e = buildEdges(null, LAWS, CASES as any, HL, resolve);
  const pt = e.filter((x) => x.loai === 'phuc_tham_cua');
  assert.deepEqual(pt.map((x) => [x.tu, x.den]), [['11', '10']], 'chỉ nối với bản sơ thẩm đúng tòa, không nối vụ cùng số khác tòa');
  assert.deepEqual(e.filter((x) => x.loai === 'ap_dung_an_le').map((x) => [x.tu, x.den]), [['11', '13']]);
  const sd = e.filter((x) => x.loai === 'sua_doi');
  assert.equal(sd.length, 1); assert.equal(sd[0].tu, '99/2099/qh99'); assert.equal(sd[0].den, '91/2015/qh13');
});

test('đồ thị: thẻ Liên kết của điều luật và của vụ án', () => {
  const e = buildEdges(null, LAWS, CASES as any, HL, resolve);
  const laws = new Map(LAWS.map((l) => [l.id, { ...l, ten_van_ban: 'Bộ luật Dân sự KIỂM THỬ' }]));
  const cases = new Map(CASES.map((c) => [c.id, c]));
  const vb = new Map([['91/2015/qh13', { so_hieu: '91/2015/QH13', ten: 'Bộ luật Dân sự' }], ['99/2099/qh99', { so_hieu: '99/2099/QH99', ten: 'Luật sửa đổi KIỂM THỬ' }]]);
  const g = new LegalGraph(e, laws as any, cases as any, vb as any);
  const d175 = g.cuaDieu(2);
  assert.deepEqual(d175.vu_an.map((x) => x.id).sort(), [10, 11]);
  assert.equal(d175.van_ban.length, 1);
  assert.equal(d175.van_ban[0].so_hieu, '99/2099/QH99');
  assert.equal(d175.van_ban[0].nhac_dieu, true, 'văn bản sửa đổi nhắc đúng Điều 175');
  assert.equal(g.cuaDieu(1).van_ban[0].nhac_dieu, false, 'Điều 166 không được nhắc');
  assert.equal(g.soVuAn(2), 2);
  const c11 = g.cuaVuAn(11);
  assert.deepEqual(c11.dieu_luat.map((x) => x.id), [2]);
  assert.deepEqual(c11.vu_an.map((x) => [x.id, x.loai, x.huong]).sort(), [[10, 'phuc_tham_cua', 'di'], [13, 'ap_dung_an_le', 'di']]);
  assert.deepEqual(g.cuaVuAn(10).vu_an.map((x) => [x.id, x.ten_loai]), [[11, 'Được xét xử phúc thẩm bởi']]);
  assert.deepEqual([...g.vuAnCuaDieu([1, 2]).keys()].sort(), [10, 11]);
});

test('đồ thị trên CSDL giả: bảng lien_ket khớp đồ thị trong bộ nhớ, dựng lại không nhân đôi', async () => {
  const { db } = await buildFixtureDb(null, WASM);
  const rt = new Retrievers(db);
  const n = Number(db.get("SELECT COUNT(*) n FROM lien_ket WHERE nguon_du_lieu='suy_luan'")!.n);
  assert.equal(n, rt.graph.edges.filter((e) => e.nguon_du_lieu === 'suy_luan').length);
  assert.ok(n > 0);
  rt.rebuild();
  assert.equal(Number(db.get("SELECT COUNT(*) n FROM lien_ket WHERE nguon_du_lieu='suy_luan'")!.n), n);
  // Mọi liên kết vụ án -> điều luật trỏ tới bản ghi có thật.
  for (const r of db.all("SELECT tu, den FROM lien_ket WHERE tu_loai='vu_an' AND den_loai='dieu_luat'")) {
    assert.ok(db.get('SELECT 1 FROM vu_an WHERE id=?', [Number(r.tu)]));
    assert.ok(db.get('SELECT 1 FROM dieu_luat WHERE id=?', [Number(r.den)]));
  }
});

/* ---------- Vụ án tương tự ---------- */
async function dbVuAn() {
  const db = await Db.open(null, WASM);
  db.run("INSERT INTO van_ban (so_hieu, so_hieu_chuan, ten, nguon, nguon_url, tinh_trang_hieu_luc) VALUES ('91/2015/QH13','91/2015/qh13','Bộ luật Dân sự','vbpl','https://vbpl.vn/x','Còn hiệu lực')");
  db.run("INSERT INTO dieu_luat (so_hieu_van_ban, dieu, tieu_de, noi_dung, nguon, nguon_url) VALUES ('91/2015/QH13','Điều 175','Ranh giới giữa các bất động sản','Ranh giới giữa các bất động sản liền kề được xác định theo thỏa thuận hoặc theo quyết định của cơ quan nhà nước có thẩm quyền. Không được lấn chiếm, thay đổi mốc giới ngăn cách.','vbpl','https://vbpl.vn/x')");
  db.mapLaw('Bộ luật Dân sự năm 2015', '91/2015/QH13');
  const add = (so: string, ten: string, kq: string, nhom = 'dan_su', dieu = '["Điều 175 Bộ luật Dân sự năm 2015"]') => db.run(`INSERT INTO vu_an (so_hieu, so_hieu_chuan, loai_ban_ghi, ten, loai_an, nhom, cap_xet_xu, toa_an, nam, ket_qua, tom_tat, noi_dung_an_le, nhan_dinh, dieu_luat_trich, nguon, nguon_url)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, [so, so.toLowerCase(), 'ban_an', ten, nhom === 'dan_su' ? 'Dân sự' : 'Hình sự', nhom, 'Sơ thẩm', 'TAND KIỂM THỬ', 2099, kq, ten, '', ten, dieu, 'congbobanan', 'https://congbobanan.toaan.gov.vn/' + so.length]);
  for (let i = 1; i <= 6; i++) add(`Bản án số ${i}/2099/DS-ST`, `Tranh chấp ranh giới đất, xây tường lấn chiếm mốc giới số ${i}`, 'Chấp nhận yêu cầu khởi kiện, buộc bị đơn tháo dỡ tường.');
  add('Bản án số 20/2099/DS-ST', 'Tranh chấp ranh giới đất giữa hai hộ, đòi tháo dỡ công trình', 'Không chấp nhận yêu cầu khởi kiện của nguyên đơn.');
  add('Bản án số 30/2099/HS-ST', 'Trộm cắp tài sản KIỂM THỬ', 'Tuyên bố bị cáo phạm tội trộm cắp tài sản, xử phạt 9 tháng tù.', 'hinh_su', '[]');
  return db;
}

test('vụ án tương tự: 5 vụ gần nhất, đếm theo chiều, thêm vụ ngược chiều khi 5 vụ cùng chiều', async () => {
  const db = await dbVuAn(); const rt = new Retrievers(db);
  const r = findSimilarCases(rt, 'Nhà bên xây tường lấn chiếm sang đất nhà tôi, tranh chấp ranh giới mốc giới', 'tat_ca');
  assert.equal(r.tim_thay, true);
  const top = r.vu_an.filter((v) => !v.ngoai_top);
  assert.equal(top.length, 5);
  assert.equal(r.thong_ke.reduce((a, x) => a + x.n, 0), 5);
  assert.equal(r.chieu_chinh, 'chap_nhan');
  const nguoc = r.vu_an.filter((v) => v.nguoc_chieu);
  assert.equal(nguoc.length, 1); assert.equal(nguoc[0].chieu, 'bac'); assert.equal(nguoc[0].so_hieu, 'Bản án số 20/2099/DS-ST');
  assert.ok(r.nguoc_chieu.co);
  assert.match(r.mau.ghi_chu, /^Mẫu 8 vụ án trong kho trên máy.*không đại diện cho toàn quốc\.$/);
  assert.ok(r.vu_an.every((v) => v.nhom !== 'hinh_su'), 'vụ hình sự không liên quan không vào danh sách');
  assert.ok(top[0].ly_do.some((x) => /Cùng điều luật: Điều 175/.test(x)), top[0].ly_do.join(' | '));
  assert.ok(top[0].ly_do.some((x) => /Cụm từ trùng/.test(x)));
});

test('vụ án tương tự: phạm vi lọc vụ án; tình huống ngoài kho thì không tìm thấy; cụm từ trùng có dấu', async () => {
  const db = await dbVuAn(); const rt = new Retrievers(db);
  assert.equal(findSimilarCases(rt, 'tranh chấp ranh giới đất lấn chiếm', 'hinh_su').tim_thay, false);
  const none = findSimilarCases(rt, 'công thức nấu phở bò ngon', 'tat_ca');
  assert.equal(none.tim_thay, false); assert.match(none.mau.ghi_chu, /không đại diện/);
  assert.deepEqual(cumTrung('nhà bên xây tường lấn chiếm', 'Bị đơn xây tường lấn chiếm đất'), ['xây tường', 'tường lấn', 'lấn chiếm']);
});

/* ---------- Đọc tài liệu ---------- */
function zipDeflate(entries: [string, string][]): Buffer {
  const parts: Buffer[] = []; const central: Buffer[] = []; let off = 0;
  for (const [name, text] of entries) {
    const raw = Buffer.from(text, 'utf8'); const data = zlib.deflateRawSync(raw); const nb = Buffer.from(name);
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(8, 8); lh.writeUInt32LE(crc32(raw), 14); lh.writeUInt32LE(data.length, 18); lh.writeUInt32LE(raw.length, 22); lh.writeUInt16LE(nb.length, 26);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(8, 10); ch.writeUInt32LE(crc32(raw), 16); ch.writeUInt32LE(data.length, 20); ch.writeUInt32LE(raw.length, 24); ch.writeUInt16LE(nb.length, 28); ch.writeUInt32LE(off, 42);
    parts.push(lh, nb, data); central.push(ch, nb); off += 30 + nb.length + data.length;
  }
  const cd = Buffer.concat(central); const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  return Buffer.concat([...parts, cd, end]);
}
const docXml = (paras: string[]) => `<?xml version="1.0"?><w:document xmlns:w="x"><w:body>${paras.map((p) => `<w:p><w:r><w:t xml:space="preserve">${p.replace(/&/g, '&amp;')}</w:t></w:r></w:p>`).join('')}</w:body></w:document>`;

test('đọc .docx: nén deflate và không nén đều đọc được, mỗi đoạn một dòng', () => {
  const xml = docXml(['BẢN ÁN KIỂM THỬ', 'Nguyên đơn & bị đơn tranh chấp ranh giới.']);
  for (const z of [zipDeflate([['word/document.xml', xml], ['[Content_Types].xml', '<Types/>']]), zipStore([['word/document.xml', Buffer.from(xml)]])]) {
    assert.equal(docxToText(z), 'BẢN ÁN KIỂM THỬ\nNguyên đơn & bị đơn tranh chấp ranh giới.');
  }
  assert.equal(unzip(zipDeflate([['a.txt', 'xin chào']])).get('a.txt')!.toString(), 'xin chào');
});

test('nhận loại tệp theo nội dung; .doc cũ và tệp lạ báo lỗi rõ ràng', async () => {
  assert.equal(loaiTep('x.pdf', fs.readFileSync(path.join(FIX, 'banan-900001.pdf'))), 'pdf');
  assert.equal(loaiTep('x.docx', zipDeflate([['word/document.xml', docXml(['a'])]])), 'docx');
  assert.throws(() => loaiTep('x.doc', Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0, 0, 0, 0])), /Word 97-2003/);
  assert.throws(() => loaiTep('x.exe', Buffer.from('MZ......')), /Chỉ đọc được/);
  const pdf = await readDocument('a.pdf', fs.readFileSync(path.join(FIX, 'banan-900001.pdf')));
  assert.equal(pdf.loai, 'pdf'); assert.equal(pdf.ocr, false); assert.ok(pdf.text.length > 200);
  await assert.rejects(() => readDocument('quet.pdf', fs.readFileSync(path.join(FIX, 'scan-blds-kiemthu.pdf')), null), /ảnh quét/);
  const viaOcr = await readDocument('quet.pdf', fs.readFileSync(path.join(FIX, 'scan-blds-kiemthu.pdf')), async () => 'Chữ nhận dạng KIỂM THỬ '.repeat(10));
  assert.equal(viaOcr.ocr, true);
});

const BAN_AN = `TÒA ÁN NHÂN DÂN HUYỆN KIỂM THỬ
Bản án số: 77/2099/DS-ST
Ngày 15 tháng 3 năm 2099
Căn cứ Bộ luật Tố tụng dân sự ngày 25/11/2015;
NỘI DUNG VỤ ÁN:
Ngày 02/01/2099, nguyên đơn khởi kiện yêu cầu bị đơn tháo dỡ bức tường xây lấn sang thửa đất. Tháng 6/2098 hai bên đã hòa giải ở xã nhưng không thành. Bị đơn cho rằng bức tường xây đúng ranh giới.
NHẬN ĐỊNH CỦA TÒA ÁN:
Xét thấy yêu cầu của nguyên đơn là có căn cứ theo Điều 175 Bộ luật Dân sự năm 2015, vì bức tường lấn sang đất của nguyên đơn 0,5 m. Bị đơn không chứng minh được việc xây đúng ranh giới nên không có căn cứ chấp nhận.
QUYẾT ĐỊNH:
Căn cứ Điều 175 Bộ luật Dân sự năm 2015;
Chấp nhận yêu cầu khởi kiện của nguyên đơn. Buộc bị đơn tháo dỡ bức tường trong thời hạn 30 ngày.`;

test('dòng thời gian: đủ ngày tháng, xếp theo thời gian, bỏ ngày ban hành văn bản luật', () => {
  const { su_kien, tong } = dongThoiGian(BAN_AN);
  assert.deepEqual(su_kien.map((e) => e.hien_thi), ['tháng 06/2098', '02/01/2099', '15/03/2099']);
  assert.equal(tong, 3);
  assert.match(su_kien[1].su_kien, /nguyên đơn khởi kiện/);
  assert.equal(su_kien[0].chinh_xac, 'thang');
});

test('tóm tắt theo phần và thông tin bản án: câu trích nguyên văn', () => {
  const t = tomTat(BAN_AN);
  assert.deepEqual(t.map((x) => x.phan), ['Nội dung vụ việc', 'Nhận định của Tòa', 'Quyết định']);
  for (const p of t) for (const c of p.cau) assert.ok(BAN_AN.replace(/\s+/g, ' ').includes(c.replace(/\s+/g, ' ')), c);
  assert.match(t[2].cau[0], /^Chấp nhận yêu cầu khởi kiện/);
  const i = thongTinVanBan(BAN_AN);
  assert.equal(i.so_hieu, 'Bản án số 77/2099/DS-ST'); assert.match(i.toa_an, /HUYỆN KIỂM THỬ/); assert.match(i.ngay, /15 tháng 3 năm 2099/);
});

test('phân tích tài liệu trên kho: kiểm điều luật trích dẫn và tìm vụ án tương tự bằng chính điều đó', async () => {
  const db = await dbVuAn(); const rt = new Retrievers(db);
  const p = await analyzeText(BAN_AN, { db, rt });
  const td = p.trich_dan.filter((r) => r.loai === 'dieu_luat');
  assert.ok(td.length >= 1);
  assert.ok(td.every((r) => r.so_hieu === '91/2015/QH13' && r.hieu_luc));
  assert.equal(p.vu_an_tuong_tu?.tim_thay, true);
  assert.ok(p.vu_an_tuong_tu!.vu_an.some((v) => v.dieu_chung.length));
  assert.ok(p.vu_an_tuong_tu!.vu_an.some((v) => v.nguoc_chieu));
  assert.equal(p.dong_thoi_gian.length, 3);
  assert.deepEqual(p.canh_bao, []);
  const ocr = await analyzeText(BAN_AN, { db, rt }, true);
  assert.match(ocr.canh_bao[0], /OCR/);
});

/* ---------- Hồ sơ vụ việc ---------- */
test('hồ sơ: tạo, ghim không trùng, ghi chú, bản ghi đã xóa vẫn hiện rõ, xuất Word/PDF', async () => {
  const db = await dbVuAn();
  db.run("INSERT INTO hoi_thoai (tieu_de, pham_vi, tao_luc, cap_nhat_luc) VALUES ('Ranh giới KIỂM THỬ','tat_ca',?,?)", [now, now]); const conv = db.lastId();
  db.run("INSERT INTO tin_nhan (hoi_thoai_id, vai_tro, noi_dung, tao_luc) VALUES (?,?,?,?)", [conv, 'nguoi_dung', 'Hàng xóm xây lấn đất KIỂM THỬ?', now]);
  db.run("INSERT INTO tai_lieu (ten_tep, loai, kich_thuoc, phan_tich, tao_luc) VALUES ('ban-an.pdf','pdf',10,?,?)", [JSON.stringify({ tom_tat: [{ phan: 'Quyết định', cau: ['Chấp nhận yêu cầu KIỂM THỬ.'] }], dong_thoi_gian: [{ hien_thi: '02/01/2099', su_kien: 'nguyên đơn khởi kiện' }], trich_dan: [], canh_bao: [] }), now]); const doc = db.lastId();
  assert.throws(() => HS.createHoSo(db, '  '), /tên/);
  const id = HS.createHoSo(db, 'Tranh chấp ranh giới KIỂM THỬ', 'Với nhà bên');
  assert.equal(HS.addMuc(db, id, 'dieu_luat', 1).da_co, false);
  assert.equal(HS.addMuc(db, id, 'dieu_luat', 1).da_co, true);
  HS.addMuc(db, id, 'vu_an', 1); HS.addMuc(db, id, 'hoi_thoai', conv); HS.addMuc(db, id, 'tai_lieu', doc);
  const note = HS.addMuc(db, id, 'ghi_chu', null, 'Hạn nộp chứng cứ 20/02/2099').id;
  assert.throws(() => HS.addMuc(db, id, 'vu_an', 9999), /Không tìm thấy/);
  assert.throws(() => HS.addMuc(db, id, 'ghi_chu', null, ' '), /trống/);
  HS.updateGhiChu(db, note, 'Hạn nộp chứng cứ 25/02/2099');
  let h = HS.getHoSo(db, id)!;
  assert.equal(h.so_muc, 5);
  assert.equal(h.muc.ghi_chu[0].noi_dung, 'Hạn nộp chứng cứ 25/02/2099');
  assert.equal(h.muc.dieu_luat[0].dieu, 'Điều 175');
  assert.equal(h.muc.hoi_thoai[0].so_cau, 1);
  assert.deepEqual(HS.hoSoChua(db, 'dieu_luat', 1).map((x) => x.id), [id]);
  assert.equal(HS.listHoSo(db)[0].so_muc, 5);
  // Xuất
  const ex = HS.hoSoExport(db, id)!;
  const doc0 = { ...ex, ngay_du_lieu: now, ngay_xuat: now, phien_ban: '1.4.0' };
  const xml = unzipStore(buildDocx(doc0)).get('word/document.xml')!.toString('utf8');
  for (const t of ['Hồ sơ vụ việc — Tranh chấp ranh giới KIỂM THỬ', 'Ghi chú', 'Hạn nộp chứng cứ 25/02/2099', 'Điều luật đã ghim', 'Điều 175', 'Vụ án đã ghim', 'Tài liệu đã nạp', 'ban-an.pdf', 'Dòng thời gian:', 'Các cuộc trò chuyện trong hồ sơ', 'Hàng xóm xây lấn đất KIỂM THỬ?', 'chỉ để tham khảo']) assert.ok(xml.includes(t), t);
  assert.match(buildHtml(doc0), /Điều luật đã ghim/);
  // Bản ghi gốc bị xóa: mục vẫn còn, ghi rõ đã xóa
  db.run('DELETE FROM hoi_thoai WHERE id=?', [conv]);
  h = HS.getHoSo(db, id)!;
  assert.equal(h.muc.hoi_thoai[0].mat, true);
  HS.removeMuc(db, h.muc.vu_an[0].muc_id);
  assert.equal(HS.getHoSo(db, id)!.muc.vu_an.length, 0);
  HS.deleteHoSo(db, id);
  assert.equal(HS.getHoSo(db, id), null);
  assert.equal(Number(db.get('SELECT COUNT(*) n FROM ho_so_muc')!.n), 0);
});

test('nâng cấp gói seed mới không đụng tới hồ sơ và tài liệu của người dùng', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tlpl-gd2-'));
  const seed = path.join(dir, 'seed.sqlite'); const mine = path.join(dir, 'mine.sqlite');
  const s = await Db.open(seed, WASM); s.setMeta('seed_tao_luc', '2099-02-01'); s.flushNow(); s.close();
  const m = await Db.open(mine, WASM); m.setMeta('seed_tao_luc', '2099-01-01');
  const id = HS.createHoSo(m, 'Hồ sơ giữ lại KIỂM THỬ');
  m.run("INSERT INTO tai_lieu (ten_tep, loai, tao_luc) VALUES ('giu-lai.docx','docx',?)", [now]);
  m.flushNow();
  assert.equal(await m.mergeSeedIfNewer(seed, WASM), true);
  assert.equal(HS.getHoSo(m, id)!.ten, 'Hồ sơ giữ lại KIỂM THỬ');
  assert.equal(Number(m.get('SELECT COUNT(*) n FROM tai_lieu')!.n), 1);
  m.close(); fs.rmSync(dir, { recursive: true, force: true });
});
