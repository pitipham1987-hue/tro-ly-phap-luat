// Kiểm thử đơn vị bản 1.6.0: bộ luật chia nhiều tệp đính kèm, án lệ trong đồ thị pháp lý, thứ hạng luật gốc trước văn bản hướng dẫn.
// Dữ liệu dựng ngay trong kiểm thử, gắn chữ "KIỂM THỬ" hoặc năm 2099; không phải văn bản thật.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { Db } from '../../src/main/db';
import { Retrievers, hangVanBan, heSoThuHang } from '../../src/retrieval/retrievers';
import { buildEdges, dieuPhapLuatLienQuan } from '../../src/retrieval/graph';
import { docToanVanBoLuat, fillIncompleteCodes, splitArticlesOcr } from '../../src/ingest/adapters/vanbanchinhphu';
import { incompleteCodes } from '../../src/ingest/runner';
import { ANLE_DANH_MUC, ANLE_LIST_URLS, parseAnLe } from '../../src/ingest/adapters/anle';
import { buildAnswer } from '../../src/agent/agent';

const WASM = path.join(__dirname, 'sql-wasm.wasm');
const NOW = '2099-01-01T00:00:00.000Z';

/** Tệp RTF tối giản: chữ tiếng Việt viết bằng \uN. */
function rtf(text: string): Uint8Array {
  const body = [...text].map((ch) => { const c = ch.codePointAt(0)!; return ch === '\n' ? '\\par\n' : c > 127 ? `\\u${c}?` : ch; }).join('');
  return new Uint8Array(Buffer.from(`{\\rtf1\\ansi ${body}}`, 'latin1'));
}
const dieu = (from: number, to: number, last?: string) => Array.from({ length: to - from + 1 }, (_, i) => {
  const n = from + i;
  return `Điều ${n}. ${n === to && last ? last : `Tiêu đề KIỂM THỬ ${n}`}\nNội dung điều ${n} của bộ luật KIỂM THỬ.\n`;
}).join('\n');

function fakeCtx(files: Record<string, Uint8Array | string>, emitted: any[] = []) {
  const logs: string[] = []; const rejected: string[] = [];
  return {
    logs, rejected, emitted,
    tryGet: async (u: string) => { const f = files[u]; if (f === undefined) return null; return typeof f === 'string' ? { url: u, status: 200, contentType: 'text/html', text: f } : { url: u, status: 200, contentType: 'application/octet-stream', text: '', bytes: f }; },
    get: async (u: string) => ({ url: u, status: 200, contentType: 'text/html', text: String(files[u] || '') }),
    log: (m: string) => logs.push(m),
    reject: (_u: string, l: string) => rejected.push(l),
    emitDieu: (r: any) => emitted.push(r),
  } as any;
}

/* ---------- 1. Bộ luật chia nhiều tệp ---------- */
test('tách điều từ chữ OCR: chịu lỗi "Điêu", "Ðiều", thiếu dấu chấm; bỏ dòng viện dẫn đầu dòng', () => {
  const t = 'Điều 1. Phạm vi\nNội dung một.\nĐiêu 2 Nguyên tắc\nNội dung hai.\nĐiều 5 của Bộ luật này được viện dẫn.\nÐiều 3. Hiệu lực\nNội dung ba.\nĐiều 4. Cuối\nBốn.';
  const a = splitArticlesOcr(t);
  assert.deepEqual(a.map((x) => x.so), [1, 2, 3, 4]);
  assert.equal(a[1].tieu_de, 'Nguyên tắc');
  assert.match(a[1].noi_dung, /Điều 5 của Bộ luật này/); // dòng viện dẫn nằm trong nội dung điều 2, không thành điều riêng
});

test('bộ luật chia 2 tệp đính kèm: đọc cả hai, gộp điều theo số, ghi từng tệp', async () => {
  const files = { 'https://datafiles.chinhphu.vn/kiem-thu/a.rtf': rtf(dieu(1, 5)), 'https://datafiles.chinhphu.vn/kiem-thu/b.rtf': rtf(dieu(5, 9, 'Hiệu lực thi hành')) };
  const r = await docToanVanBoLuat(fakeCtx(files), Object.keys(files), '99/2099/QH99');
  assert.deepEqual(r.arts.map((x) => x.so), [1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assert.equal(r.arts[8].tieu_de, 'Hiệu lực thi hành');
  assert.equal(r.thu.length, 2);
  assert.match(r.thu[1], /4 điều mới/); // Điều 5 trùng ở tệp sau: giữ bản của tệp trước
});

test('kho thiếu điều "Hiệu lực thi hành": nhận ra bộ luật chưa đủ, bổ sung đúng điều còn thiếu, không ghi đè điều đã có', async () => {
  const db = await Db.open(null, WASM);
  const url = 'https://vanban.chinhphu.vn/?pageid=27160&docid=999999';
  db.upsertVanBan({ so_hieu: '99/2099/QH99', ten: 'Bộ luật KIỂM THỬ', loai: 'Bộ luật', co_quan: 'Quốc hội', ngay_ban_hanh: '2099-01-01', ngay_hieu_luc: '', tinh_trang_hieu_luc: '', nguon: 'vanbanchinhphu', nguon_url: url, noi_dung_trich: '', truong_thieu: [] } as any, 1, NOW);
  for (let n = 1; n <= 60; n++) db.upsertDieu({ so_hieu_van_ban: '99/2099/QH99', dieu: `Điều ${n}`, khoan: '', tieu_de: `Tiêu đề KIỂM THỬ ${n}`, noi_dung: 'cũ', nguon: 'vanbanchinhphu', nguon_url: url } as any, 1, NOW);
  // Bộ luật đủ điều (có điều hiệu lực, không thiếu) thì không đụng tới.
  db.upsertVanBan({ so_hieu: '98/2099/QH99', ten: 'Bộ luật ĐỦ KIỂM THỬ', loai: 'Bộ luật', co_quan: '', ngay_ban_hanh: '', ngay_hieu_luc: '', tinh_trang_hieu_luc: '', nguon: 'vanbanchinhphu', nguon_url: url + '8', noi_dung_trich: '', truong_thieu: [] } as any, 1, NOW);
  for (let n = 1; n <= 55; n++) db.upsertDieu({ so_hieu_van_ban: '98/2099/QH99', dieu: `Điều ${n}`, khoan: '', tieu_de: n === 55 ? 'Hiệu lực thi hành' : 'x', noi_dung: 'x', nguon: 'vanbanchinhphu', nguon_url: url + '8' } as any, 1, NOW);
  const ds = incompleteCodes(db);
  assert.deepEqual(ds.map((d) => d.so_hieu), ['99/2099/QH99']);
  assert.match(ds[0].ly_do, /Hiệu lực thi hành/);
  const page = '<a href="https://datafiles.chinhphu.vn/kiem-thu/p1.rtf">1</a><a href="https://datafiles.chinhphu.vn/kiem-thu/p2.rtf">2</a>';
  const files = { [url]: page, 'https://datafiles.chinhphu.vn/kiem-thu/p1.rtf': rtf(dieu(1, 60)), 'https://datafiles.chinhphu.vn/kiem-thu/p2.rtf': rtf(dieu(61, 64, 'Hiệu lực thi hành')) };
  const ctx = fakeCtx(files); ctx.incompleteCodes = () => ds;
  await fillIncompleteCodes(ctx);
  assert.deepEqual(ctx.emitted.map((x: any) => x.dieu), ['Điều 61', 'Điều 62', 'Điều 63', 'Điều 64']);
  assert.equal(ctx.emitted[3].tieu_de, 'Hiệu lực thi hành');
  assert.equal(ctx.emitted[0].nguon_url, url);
  for (const r of ctx.emitted) db.upsertDieu(r, 2, NOW);
  assert.deepEqual(incompleteCodes(db), []);
  // Lần thử không tách thêm được điều nào: không tải lại trong 30 ngày.
  db.run('DELETE FROM dieu_luat WHERE so_hieu_van_ban=? AND dieu=?', ['99/2099/QH99', 'Điều 64']);
  assert.equal(incompleteCodes(db).length, 1);
  db.run('INSERT INTO ban_ghi_loai (lan_chay_id, nguon, url, ly_do, thoi_gian) VALUES (1, ?, ?, ?, ?)', ['vanbanchinhphu', url, 'Bổ sung điều 99/2099/QH99: không tách thêm được điều nào', new Date().toISOString()]);
  assert.deepEqual(incompleteCodes(db), []);
  db.close();
});

/* ---------- 2. Án lệ ---------- */
test('án lệ: danh mục đủ 90 án lệ khác nhau, danh sách theo 6 lĩnh vực; mục pháp luật liên quan giữ trong tóm tắt', () => {
  assert.equal(ANLE_DANH_MUC.length, 90);
  assert.equal(new Set(ANLE_DANH_MUC.map((x) => x[0])).size, 90);
  assert.equal(new Set(ANLE_DANH_MUC.map((x) => x[1])).size, 90);
  assert.equal(ANLE_LIST_URLS.filter((u) => /linhVuc=\d+/.test(u)).length, 6);
  const full = 'Án lệ số 99/2099/AL\nKhái quát nội dung của án lệ:\nTình huống KIỂM THỬ.\nQuy định của pháp luật liên quan đến án lệ:\nCác điều 117, 123 và 129 của Bộ luật Dân sự năm 2015; khoản 2 Điều 468 Bộ luật Dân sự năm 2015.\nTừ khóa của án lệ:\nKIỂM THỬ';
  const rec = parseAnLe('<div>x</div>', 'https://anle.toaan.gov.vn/x', full);
  assert.match(rec.tom_tat, /Quy định của pháp luật liên quan đến án lệ: Các điều 117, 123 và 129/);
  assert.deepEqual(dieuPhapLuatLienQuan(rec.tom_tat).sort(), ['Điều 117 Bộ luật Dân sự năm 2015', 'Điều 123 Bộ luật Dân sự năm 2015', 'Điều 129 Bộ luật Dân sự năm 2015', 'Điều 468 Bộ luật Dân sự năm 2015']);
  // Toàn văn không có mục này: ghi rõ để không lấy lại mãi.
  assert.match(parseAnLe('<div>x</div>', 'https://anle.toaan.gov.vn/x', 'Án lệ số 98/2099/AL\nNội dung án lệ: KIỂM THỬ').tom_tat, /không thấy mục này/);
});

test('đồ thị: án lệ -> điều luật theo mục pháp luật liên quan; bản án ghi "Án lệ số 99/2099" (không có /AL) nối tới án lệ; nguồn án lệ có trong kho', () => {
  const laws = [{ id: 1, so_hieu_van_ban: '91/2015/QH13', dieu: 'Điều 117' }, { id: 2, so_hieu_van_ban: '91/2015/QH13', dieu: 'Điều 123' }, { id: 3, so_hieu_van_ban: '91/2015/QH13', dieu: 'Điều 307' }];
  const cases = [
    { id: 10, so_hieu: 'Án lệ số 99/2099/AL', loai_ban_ghi: 'an_le', tom_tat: 'Nguồn án lệ: Quyết định giám đốc thẩm số 5/2098/DS-GĐT ngày 01/01/2098 của Tòa án nhân dân cấp cao tại KIỂM THỬ\nQuy định của pháp luật liên quan đến án lệ: Các điều 117, 123 của Bộ luật Dân sự năm 2015.', noi_dung_an_le: 'Căn cứ Điều 307 Bộ luật Dân sự năm 2015.', dieu_luat_trich: JSON.stringify(['Điều 307 Bộ luật Dân sự năm 2015']) },
    { id: 11, so_hieu: 'Bản án số 7/2099/DS-PT', loai_ban_ghi: 'ban_an', cap_xet_xu: 'Phúc thẩm', nhan_dinh: 'Tòa áp dụng Án lệ số 99/2099 về vụ việc tương tự.' },
    { id: 12, so_hieu: 'Quyết định số 5/2098/DS-GĐT', loai_ban_ghi: 'ban_an', toa_an: 'Tòa án nhân dân cấp cao tại KIỂM THỬ' },
  ] as any[];
  const e = buildEdges(null, laws as any, cases, [], () => ['91/2015/QH13']);
  const alDieu = e.filter((x) => x.loai === 'an_le_dieu').map((x) => [x.den, x.can_cu.includes('pháp luật liên quan') ? 'pl' : 'nd']).sort();
  assert.deepEqual(alDieu, [['1', 'pl'], ['2', 'pl'], ['3', 'nd']]);
  assert.deepEqual(e.filter((x) => x.loai === 'ap_dung_an_le').map((x) => [x.tu, x.den]), [['11', '10']]);
  assert.deepEqual(e.filter((x) => x.loai === 'nguon_an_le').map((x) => [x.tu, x.den]), [['10', '12']]);
});

/* ---------- 3. Thứ hạng ---------- */
async function landDb() {
  const db = await Db.open(null, WASM);
  const vb = (so: string, ten: string) => db.upsertVanBan({ so_hieu: so, ten, loai: '', co_quan: '', ngay_ban_hanh: '2099-01-01', ngay_hieu_luc: '', tinh_trang_hieu_luc: 'Còn hiệu lực', nguon: 'vbpl', nguon_url: 'https://vbpl.vn/kiem-thu/' + so.replace(/\W/g, '-'), noi_dung_trich: '', truong_thieu: [] } as any, 1, NOW);
  const d = (so: string, n: number, tieu: string, nd: string) => db.upsertDieu({ so_hieu_van_ban: so, dieu: `Điều ${n}`, khoan: '', tieu_de: tieu, noi_dung: nd, nguon: 'vbpl', nguon_url: 'https://vbpl.vn/kiem-thu/' + so.replace(/\W/g, '-') } as any, 1, NOW);
  vb('31/2099/QH15', 'Luật Đất đai KIỂM THỬ'); vb('102/2099/NĐ-CP', 'Nghị định KIỂM THỬ quy định chi tiết Luật Đất đai'); vb('66.11/2099/NQ-CP', 'Nghị quyết KIỂM THỬ về đấu giá quyền sử dụng đất');
  d('31/2099/QH15', 27, 'Quyền chuyển nhượng, thừa kế quyền sử dụng đất', 'Người sử dụng đất được chuyển nhượng, thừa kế, tặng cho quyền sử dụng đất theo quy định của Luật này khi có giấy chứng nhận.');
  // Văn bản hướng dẫn lặp lại từ khóa nhiều hơn, ngắn hơn: không có hệ số thì đứng trên luật gốc.
  d('102/2099/NĐ-CP', 89, 'Chuyển nhượng quyền sử dụng đất', 'Chuyển nhượng quyền sử dụng đất. Hồ sơ chuyển nhượng quyền sử dụng đất. Chuyển nhượng quyền sử dụng đất.');
  d('66.11/2099/NQ-CP', 5, 'Tổ chức thực hiện', 'Tổ chức thực hiện việc chuyển nhượng quyền sử dụng đất, đấu giá quyền sử dụng đất, chuyển nhượng quyền sử dụng đất.');
  for (let i = 0; i < 6; i++) d('31/2099/QH15', 100 + i, `Điều khác KIỂM THỬ ${i}`, 'Nội dung không liên quan tới câu hỏi, về quy hoạch và giá đất.');
  return db;
}

test('thứ hạng: luật của Quốc hội trước nghị định, nghị quyết của Chính phủ; điều "Tổ chức thực hiện" lùi xuống', async () => {
  assert.equal(hangVanBan('31/2024/QH15', 'Luật Đất đai'), 1);
  assert.ok(hangVanBan('102/2024/NĐ-CP', '') < 1 && hangVanBan('66.11/2026/NQ-CP', '') < hangVanBan('102/2024/NĐ-CP', ''));
  assert.ok(heSoThuHang({ so_hieu_van_ban: '31/2024/QH15', tieu_de: 'Tổ chức thực hiện' }, 'chuyển nhượng đất') < 1);
  assert.equal(heSoThuHang({ so_hieu_van_ban: '31/2024/QH15', tieu_de: 'Hiệu lực thi hành' }, 'luật đất đai có hiệu lực từ khi nào'), 1);
  const db = await landDb(); const rt = new Retrievers(db);
  const raw = rt.laws.search('chuyển nhượng quyền sử dụng đất', undefined, 3) as any[];
  assert.notEqual(raw[0].item.so_hieu_van_ban, '31/2099/QH15', 'dữ liệu kiểm thử phải làm điểm từ khóa thô đặt văn bản hướng dẫn lên trước');
  const hits = rt.searchLaws('chuyển nhượng quyền sử dụng đất', 3) as any[];
  assert.equal(hits[0].item.so_hieu_van_ban, '31/2099/QH15');
  assert.equal(hits[hits.length - 1].item.so_hieu_van_ban, '66.11/2099/NQ-CP');
  // Câu hỏi nêu rõ "nghị định": không áp hệ số loại văn bản.
  const nd = rt.searchLaws('nghị định chuyển nhượng quyền sử dụng đất', 3) as any[];
  assert.equal(nd[0].item.so_hieu_van_ban, '102/2099/NĐ-CP');
  db.close();
});

test('thứ hạng theo nghĩa: độ tương đồng gần nhau thì luật gốc đứng trước; ngưỡng vẫn tính trên độ tương đồng gốc', async () => {
  const db = await landDb(); const rt = new Retrievers(db);
  const ids = new Map(rt.lawsOf('31/2099/QH15').concat(rt.lawsOf('102/2099/NĐ-CP'), rt.lawsOf('66.11/2099/NQ-CP')).map((l) => [`${l.so_hieu_van_ban}|${l.dieu}`, l.id]));
  const v = (a: number) => { const x = new Float32Array([a, Math.sqrt(1 - a * a)]); return x; };
  rt.lawVec = new Map([[ids.get('66.11/2099/NQ-CP|Điều 5')!, v(0.875)], [ids.get('102/2099/NĐ-CP|Điều 89')!, v(0.872)], [ids.get('31/2099/QH15|Điều 27')!, v(0.866)]]);
  const qv = new Float32Array([1, 0]);
  const goc = rt.semanticLaws(qv, 3);
  assert.equal(goc[0].item.so_hieu_van_ban, '66.11/2099/NQ-CP');
  const xep = rt.semanticLaws(qv, 3, 'tat_ca', undefined, 'thừa kế đất của bố mẹ');
  assert.equal(xep[0].item.so_hieu_van_ban, '31/2099/QH15');
  assert.ok(Math.abs(xep[0].sim - 0.866) < 1e-3);
  db.close();
});

test('câu trả lời: điều luật có án lệ liên kết thì thêm án lệ đó vào phần vụ án', async () => {
  const db = await landDb();
  const law = db.get("SELECT id FROM dieu_luat WHERE so_hieu_van_ban='31/2099/QH15' AND dieu='Điều 27'")!;
  db.upsertVuAn({ so_hieu: 'Án lệ số 97/2099/AL', loai_ban_ghi: 'an_le', ten: 'Án lệ số 97/2099/AL Về KIỂM THỬ xác lập giao dịch', loai_an: 'Dân sự', nhom: 'dan_su', cap_xet_xu: '', toa_an: '', nam: 2099, ngay: '', ket_qua: '', ket_qua_nhom: '', tom_tat: 'Quy định của pháp luật liên quan đến án lệ: Điều 27 Luật Đất đai KIỂM THỬ.', noi_dung_an_le: 'Nội dung án lệ KIỂM THỬ về giao dịch.', nhan_dinh: '', dieu_luat_trich: ['Điều 27 Luật Đất đai KIỂM THỬ'], nguon: 'anle', nguon_url: 'https://anle.toaan.gov.vn/kiem-thu', noi_dung_trich: '', truong_thieu: [] } as any, 1, NOW);
  db.run("INSERT INTO anh_xa_luat (luat_chuan, ten_trich_dan, so_hieu_van_ban) VALUES ('luật đất đai kiểm thử', 'Luật Đất đai KIỂM THỬ', '31/2099/QH15')");
  const rt = new Retrievers(db);
  assert.ok(rt.graph.edges.some((e) => e.loai === 'an_le_dieu' && e.den === String(law.id)), JSON.stringify(rt.graph.thongKe()));
  const a = buildAnswer(rt, 'chuyển nhượng quyền sử dụng đất', 'tat_ca');
  assert.equal(a.found, true);
  assert.equal(a.luat[0].so_hieu, '31/2099/QH15');
  assert.ok(a.vu_an.some((v) => v.so_hieu === 'Án lệ số 97/2099/AL'), a.vu_an.map((v) => v.so_hieu).join(', '));
  db.close();
});
