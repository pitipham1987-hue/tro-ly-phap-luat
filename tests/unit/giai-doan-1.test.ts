// Kiểm thử đơn vị cho 6 tính năng giai đoạn 1 (bản 1.3.0). Dữ liệu giả năm 2099 / chữ "KIỂM THỬ", hoặc dựng ngay trong kiểm thử.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { buildFixtureDb } from '../support/fixture-db';
import { Retrievers } from '../../src/retrieval/retrievers';
import { buildAnswer, lawCard, NOT_FOUND } from '../../src/agent/agent';
import { contextualize, isFollowUp, topicOf } from '../../src/agent/context';
import { ValidityIndex, mucTuChu, tenGoc } from '../../src/retrieval/validity';
import { checkCitations, extractCitations, verifyAnswerCitations } from '../../src/agent/citecheck';
import { buildDocx, buildHtml, unzipStore, crc32, DISCLAIMER, safeFileName } from '../../src/main/export';
import { setFeedback, quality, dislikedForTests, weekKey } from '../../src/main/queries';
import { LINH_VUC, caseInScope, lawInScope } from '../../src/shared/scope';
import { rephraseSuggestions, queryVariants } from '../../src/retrieval/query';

const WASM = path.join(__dirname, 'sql-wasm.wasm');

/* ---------- 1. Hỏi tiếp theo ngữ cảnh ---------- */
test('hỏi tiếp: ghép chủ đề câu trước vào câu hỏi có từ chỉ lại, hiện "đang hiểu"', () => {
  const prev = 'Hàng xóm lấp đường thoát nước chung của 2 thửa đất thì sao?';
  const c = contextualize('Nếu họ không chịu khôi phục thì tôi khởi kiện ở đâu?', [prev]);
  assert.match(c.query, /thoát nước/);
  assert.match(c.query, /khởi kiện/);
  assert.match(c.understood, /^Nếu họ không chịu khôi phục thì khởi kiện ở đâu — về: .*thoát nước chung/);
  // Câu ngắn ("mất bao lâu?") cũng là câu hỏi tiếp; giữ nguyên chữ "không" mang nghĩa.
  const c2 = contextualize('mất bao lâu?', ['chia di sản thừa kế khi không có di chúc']);
  assert.equal(c2.topic, 'chia di sản thừa kế không có di chúc');
});

test('hỏi tiếp: câu hỏi độc lập, câu đầu tiên, câu đã chứa chủ đề thì không ghép', () => {
  assert.equal(contextualize('Thời hiệu khởi kiện tranh chấp thừa kế là bao lâu?', ['Hàng xóm lấp đường thoát nước']).understood, '');
  assert.equal(contextualize('Nếu họ không trả thì sao?', []).understood, '');
  assert.equal(contextualize('Nếu thoát nước bị lấp thì sao?', ['thoát nước']).understood, '');
  assert.equal(isFollowUp('Tội trộm cắp tài sản bị phạt thế nào khi tái phạm nhiều lần?'), false);
  assert.equal(isFollowUp('còn trường hợp đó thì sao'), true);
  assert.equal(topicOf('Tranh chấp lối đi chung giải quyết thế nào?'), 'tranh chấp lối đi chung');
});

/* ---------- 2. Thẻ hiệu lực có văn bản thay thế ---------- */
const VB = [
  { so_hieu: '45/2013/QH13', ten: 'Luật Đất đai', ngay_ban_hanh: '2013-11-29', tinh_trang_hieu_luc: 'Hết hiệu lực toàn bộ', ngay_cap_nhat: '2026-12-16T10:00:00Z' },
  { so_hieu: '31/2024/QH15', ten: 'Luật Đất đai', ngay_ban_hanh: '2024-01-18', ngay_hieu_luc: '2024-08-01', tinh_trang_hieu_luc: 'Còn hiệu lực', ngay_cap_nhat: '2026-12-16T10:00:00Z' },
  { so_hieu: '43/2024/QH15', ten: 'Luật sửa đổi, bổ sung một số điều của Luật Đất đai số 31/2024/QH15, Luật Nhà ở số 27/2023/QH15', ngay_ban_hanh: '2024-06-29', tinh_trang_hieu_luc: 'Còn hiệu lực' },
  { so_hieu: '10/2012/QH13', ten: 'Luật Kiểm thử cũ', ngay_ban_hanh: '2012-06-01', tinh_trang_hieu_luc: '' },
  { so_hieu: '20/2020/QH14', ten: 'Luật Kiểm thử mới', ngay_ban_hanh: '2020-06-01', ngay_hieu_luc: '2021-01-01', tinh_trang_hieu_luc: '' },
  { so_hieu: '52/2014/QH13', ten: 'Luật Hôn nhân và gia đình', ngay_ban_hanh: '2014-06-19', tinh_trang_hieu_luc: 'Còn hiệu lực' },
  { so_hieu: '99/2025/QH15', ten: 'Luật Kiểm thử tương lai', ngay_ban_hanh: '2025-06-01', ngay_hieu_luc: '2099-01-01', tinh_trang_hieu_luc: 'Chưa có hiệu lực' },
  { so_hieu: '11/2011/QH12', ten: 'Luật Kiểm thử bị thay sau', ngay_ban_hanh: '2011-01-01', tinh_trang_hieu_luc: '' },
];
const DIEU = [
  { so_hieu_van_ban: '31/2024/QH15', dieu: 'Điều 260', tieu_de: 'Hiệu lực thi hành', noi_dung: '1. Luật này có hiệu lực thi hành từ ngày 01 tháng 01 năm 2025. 2. Luật Đất đai số 45/2013/QH13 đã được sửa đổi, bổ sung một số điều theo Luật số 35/2018/QH14 hết hiệu lực kể từ ngày Luật này có hiệu lực thi hành.' },
  { so_hieu_van_ban: '20/2020/QH14', dieu: 'Điều 90', tieu_de: 'Hiệu lực thi hành', noi_dung: 'Luật này có hiệu lực từ ngày 01 tháng 01 năm 2021. Luật Kiểm thử cũ số 10/2012/QH13 hết hiệu lực kể từ ngày Luật này có hiệu lực. Điều 5 của Luật Hôn nhân và gia đình số 52/2014/QH13 hết hiệu lực.' },
  { so_hieu_van_ban: '99/2025/QH15', dieu: 'Điều 50', tieu_de: 'Hiệu lực thi hành', noi_dung: 'Luật Kiểm thử bị thay sau số 11/2011/QH12 hết hiệu lực kể từ ngày Luật này có hiệu lực.' },
];

test('thẻ hiệu lực: đỏ "hết hiệu lực, thay bằng ..." theo điều Hiệu lực thi hành; vàng "đã sửa đổi bởi ..."; xanh; xám', () => {
  const v = new ValidityIndex(VB, DIEU, '2026-12-22');
  const old = v.the('45/2013/QH13');
  assert.equal(old.muc, 'het');
  assert.equal(old.nhan, 'Hết hiệu lực, thay bằng 31/2024/QH15');
  assert.equal(old.thay_the[0].so_hieu, '31/2024/QH15');
  assert.match(old.thay_the[0].can_cu, /Điều 260\. Hiệu lực thi hành/);
  assert.equal(old.ngay_du_lieu, '2026-12-16');
  const cur = v.the('31/2024/QH15');
  assert.equal(cur.muc, 'sua_doi');
  assert.equal(cur.nhan, 'Đã sửa đổi bởi 43/2024/QH15');
  assert.equal(v.the('43/2024/QH15').muc, 'con');
  // Nguồn không ghi tình trạng, văn bản mới (đã có hiệu lực) ghi rõ văn bản này hết hiệu lực -> đỏ.
  assert.equal(v.the('10/2012/QH13').muc, 'het');
  // "Điều 5 của Luật ... hết hiệu lực" chỉ là thay đổi một phần -> vàng, không đỏ.
  assert.equal(v.the('52/2014/QH13').muc, 'sua_doi');
  // Văn bản thay thế chưa có hiệu lực: chưa đổi sang đỏ, chỉ ghi có văn bản thay thế.
  const s = v.the('11/2011/QH12');
  assert.equal(s.muc, 'chua_ro');
  assert.match(s.nhan, /Chưa xác định \(có văn bản thay thế 99\/2025\/QH15\)/);
  assert.equal(v.the('99/2025/QH15').muc, 'chua_co');
  assert.equal(v.the('0/0000/KHONG').muc, 'chua_ro');
});

test('thẻ hiệu lực: luật cùng tên mới hơn khi không có căn cứ chữ (ghi rõ là suy theo tên); phân loại chữ trên nguồn', () => {
  const v = new ValidityIndex(VB.slice(0, 2), [], '2026-12-22');
  const t = v.the('45/2013/QH13');
  assert.equal(t.thay_the[0].so_hieu, '31/2024/QH15');
  assert.match(t.thay_the[0].can_cu, /cùng tên/);
  assert.equal(mucTuChu('Hết hiệu lực một phần'), 'sua_doi');
  assert.equal(mucTuChu('Hết hiệu lực toàn bộ'), 'het');
  assert.equal(mucTuChu('Còn hiệu lực'), 'con');
  assert.equal(mucTuChu(''), 'chua_ro');
  assert.equal(tenGoc('Luật Đất đai số 31/2024/QH15'), tenGoc('Luật Đất đai năm 2013'));
});

test('thẻ hiệu lực trên kho giả: thẻ điều luật có huy hiệu; mọi điều luật hết hiệu lực thì câu trả lời nói rõ', async () => {
  const { db } = await buildFixtureDb(null, WASM);
  const rt = new Retrievers(db);
  const a = buildAnswer(rt, 'trộm cắp tài sản bị xử lý thế nào', 'hinh_su');
  assert.equal(a.found, true);
  const l = a.luat.find((x) => x.so_hieu === '92/2015/QH13');
  assert.ok(l?.hieu_luc, 'thẻ có hieu_luc');
  assert.equal(l!.hieu_luc!.muc, 'sua_doi'); // nguồn ghi "Hết hiệu lực một phần"
  // Giả lập văn bản đã hết hiệu lực: câu trả lời có cờ và dòng cảnh báo.
  db.run("UPDATE van_ban SET tinh_trang_hieu_luc='Hết hiệu lực toàn bộ' WHERE so_hieu_chuan IN ('92/2015/qh13','91/2015/qh13','94/2015/qh13')");
  rt.rebuild();
  const b = buildAnswer(rt, 'trộm cắp tài sản bị xử lý thế nào', 'hinh_su');
  assert.equal(b.tat_ca_het_hieu_luc, true);
  assert.match(b.markdown, /Mọi điều luật tìm được cho câu hỏi này đều đã hết hiệu lực/);
  const c = lawCard(b.luat[0] as any, { muc: 'het', nhan: 'Hết hiệu lực, thay bằng 1/2099/QH99', thay_the: [{ so_hieu: '1/2099/QH99', ten: 'Luật mới', can_cu: 'x' }], sua_doi_boi: [], ngay_du_lieu: '' });
  assert.match(c.canh_bao_hieu_luc, /văn bản thay thế: Luật mới số 1\/2099\/QH99/);
});

/* ---------- 3. Kiểm tra trích dẫn ---------- */
test('kiểm tra trích dẫn: tách đúng các cụm Điều/Bản án/Án lệ, kể cả viết tắt và nhiều điều', () => {
  const cs = extractCitations('Căn cứ khoản 1 Điều 166, 169 của Bộ luật Dân sự năm 2015 và Điều 5 Nghị định số 102/2024/NĐ-CP; xem Bản án số 501/2099/DS-PT và Án lệ số 04/2016/AL. Theo Điều 357 BLDS, bên chậm trả phải trả lãi.');
  const law = cs.filter((c) => c.loai === 'dieu_luat');
  assert.deepEqual(law[0].dieu, ['Điều 166', 'Điều 169']);
  assert.equal(law[0].luat, 'Bộ luật Dân sự năm 2015');
  assert.equal(law[1].soHieu, '102/2024/NĐ-CP');
  assert.equal(law[2].luat, 'Bộ luật Dân sự');
  assert.deepEqual(cs.filter((c) => c.loai === 'vu_an').map((c) => c.soHieu), ['501/2099/DS-PT', '04/2016/AL']);
});

test('kiểm tra trích dẫn: 3 mức Khớp, Không khớp nội dung, Không tìm thấy (đối chiếu kho giả)', async () => {
  const { db } = await buildFixtureDb(null, WASM);
  const rt = new Retrievers(db);
  const text = [
    'Căn cứ Điều 328 Bộ luật Dân sự năm 2015, đặt cọc là việc một bên giao cho bên kia một khoản tiền để bảo đảm giao kết hợp đồng.',
    'Theo Điều 463 Bộ luật Dân sự năm 2015, người nào trộm cắp tài sản của người khác thì bị phạt tù nhiều năm.',
    'Theo Điều 9999 Bộ luật Dân sự năm 2015 thì bên vay phải trả nợ.',
    'Vụ việc tương tự Bản án số 501/2099/DS-PT; còn Bản án số 777/2099/DS-ST thì không có.',
  ].join('\n');
  const rs = await checkCitations(text, { db, rt });
  const by = (s: string) => rs.find((r) => r.trich_dan.includes(s))!;
  assert.equal(by('Điều 328').muc, 'khop');
  assert.equal(by('Điều 328').so_hieu, '91/2015/QH13');
  assert.equal(by('Điều 463').muc, 'khong_khop');
  assert.equal(by('Điều 9999').muc, 'khong_tim_thay');
  assert.equal(by('501/2099').muc, 'khop');
  assert.equal(by('777/2099').muc, 'khong_tim_thay');
  // Có vector theo nghĩa: câu cùng nghĩa (vector gần) được tính là khớp dù ít trùng từ.
  const id = by('Điều 463').id!;
  const v = new Float32Array(4); v[0] = 1; rt.lawVec.set(id, v);
  const rs2 = await checkCitations('Theo Điều 463 Bộ luật Dân sự năm 2015, người nào trộm cắp tài sản của người khác thì bị phạt tù nhiều năm.', { db, rt, embed: async (xs) => xs.map(() => v) });
  assert.equal(rs2[0].muc, 'khop');
});

test('cổng trích dẫn trên câu trả lời của app: mọi điều luật có trong kho, câu trích có nguyên văn', async () => {
  const { db } = await buildFixtureDb(null, WASM);
  const rt = new Retrievers(db);
  const a = buildAnswer(rt, 'Tòa án xử lý thế nào khi tranh chấp đặt cọc mua bán nhà', 'tat_ca');
  assert.equal(a.found, true);
  const k = verifyAnswerCitations(db, a);
  assert.ok(k.tong > 0);
  assert.equal(k.khop, k.tong);
  const bad = verifyAnswerCitations(db, { luat: [{ so_hieu: '91/2015/QH13', dieu: 'Điều 9999' }], kinh_nghiem: [{ vu_an_id: a.vu_an[0].id, diem: 'Câu không có trong bản án.' }] });
  assert.deepEqual(bad, { tong: 2, khop: 0 });
});

/* ---------- 4. Xuất Word/PDF ---------- */
test('xuất Word: tệp .docx hợp lệ (zip, CRC đúng) chứa câu hỏi, 3 phần, bảng trích dẫn có link, ngày dữ liệu, dòng tham khảo', async () => {
  const { db } = await buildFixtureDb(null, WASM);
  const rt = new Retrievers(db);
  const a = buildAnswer(rt, 'Tòa án xử lý thế nào khi tranh chấp đặt cọc mua bán nhà', 'tat_ca');
  const doc = { tieu_de: 'Trợ lý Pháp luật & Xét xử — Câu trả lời', ngay_du_lieu: '2026-12-16T03:00:00Z', ngay_xuat: '2026-12-22T15:00:00Z', phien_ban: '1.3.0', items: [{ cau_hoi: 'Tranh chấp đặt cọc <thử> & "nháy"', tra_loi: a }] };
  const files = unzipStore(buildDocx(doc));
  for (const f of ['[Content_Types].xml', '_rels/.rels', 'word/document.xml', 'word/styles.xml', 'word/_rels/document.xml.rels']) assert.ok(files.has(f), f);
  const xml = files.get('word/document.xml')!.toString('utf8');
  assert.match(xml, /Tranh chấp đặt cọc &lt;thử&gt; &amp; &quot;nháy&quot;/);
  for (const t of ['Căn cứ pháp luật', 'Vụ án tương tự', 'Kinh nghiệm xử lý', 'Bảng trích dẫn', DISCLAIMER, 'Dữ liệu cập nhật lần cuối']) assert.ok(xml.includes(t), t);
  assert.match(xml, /<w:hyperlink r:id="rIdL1">/);
  assert.match(files.get('word/_rels/document.xml.rels')!.toString('utf8'), /Target="https:\/\/(vbpl\.vn|anle\.toaan\.gov\.vn|congbobanan\.toaan\.gov\.vn)/);
  const html = buildHtml(doc);
  assert.ok(html.includes('Bảng trích dẫn') && html.includes(DISCLAIMER) && !html.includes('<thử>'));
  assert.equal(crc32(Buffer.from('123456789')), 0xcbf43926);
  assert.equal(safeFileName('a/b:c*?"<>|d'), 'a b c d');
});

/* ---------- 5. Phản hồi và bộ đo chất lượng ---------- */
test('phản hồi 👍/👎: lưu trên máy, cập nhật/bỏ được; bộ đo theo tuần có tỉ lệ không tìm thấy và tỉ lệ 👎', async () => {
  const { db } = await buildFixtureDb(null, WASM);
  db.run("INSERT INTO hoi_thoai (tieu_de, pham_vi, tao_luc, cap_nhat_luc) VALUES ('x','tat_ca','2026-12-21T01:00:00Z','2026-12-21T01:00:00Z')");
  const cid = db.lastId();
  const ids: number[] = [];
  for (const [q, found] of [['câu 1', true], ['câu 2', false], ['câu 3', true]] as const) {
    db.run("INSERT INTO tin_nhan (hoi_thoai_id, vai_tro, noi_dung, tao_luc) VALUES (?,?,?,?)", [cid, 'nguoi_dung', q, '2026-12-21T02:00:00Z']);
    db.run("INSERT INTO tin_nhan (hoi_thoai_id, vai_tro, noi_dung, du_lieu, tao_luc) VALUES (?,?,?,?,?)", [cid, 'tro_ly', 'tl', JSON.stringify({ found, luat: [{ dieu: 'Điều 1', so_hieu: '1/2099/QH99' }] }), '2026-12-21T02:00:01Z']);
    ids.push(db.lastId());
  }
  assert.equal(setFeedback(db, ids[0], 1).ok, true);
  assert.equal(setFeedback(db, ids[2], -1, ['Sai điều luật', 'Lý do lạ']).ok, true);
  assert.equal(setFeedback(db, 99999, 1).ok, false);
  const q = quality(db);
  assert.equal(q.tuan.length, 1);
  assert.equal(q.tuan[0].tuan, weekKey('2026-12-21T02:00:01Z'));
  assert.deepEqual([q.tuan[0].tra_loi, q.tuan[0].khong_tim_thay, q.tuan[0].thich, q.tuan[0].khong_thich, q.tuan[0].ti_le_khong_thich, q.tuan[0].ti_le_khong_tim_thay], [3, 1, 1, 1, 50, 33]);
  const d = dislikedForTests(db);
  assert.deepEqual(d.map((x) => [x.cau_hoi, x.ly_do]), [['câu 3', ['Sai điều luật']]]);
  assert.deepEqual(d[0].dieu_luat_da_tra, ['Điều 1 1/2099/QH99']);
  setFeedback(db, ids[2], 0);
  assert.equal(quality(db).tong_khong_thich, 0);
});

/* ---------- 6. Mở rộng lĩnh vực, gợi ý hỏi lại ---------- */
test('lĩnh vực mới: Lao động, Hôn nhân và gia đình, Đất đai, Hành chính lọc đúng điều luật và vụ án', async () => {
  assert.deepEqual(LINH_VUC.map((x) => x.id), ['tat_ca', 'dan_su', 'hinh_su', 'lao_dong', 'hon_nhan', 'dat_dai', 'hanh_chinh']);
  assert.equal(lawInScope('lao_dong', { ten_van_ban: 'Bộ luật Lao động' }), true);
  assert.equal(lawInScope('lao_dong', { ten_van_ban: 'Bộ luật Dân sự' }), false);
  assert.equal(lawInScope('dat_dai', { ten_van_ban: 'Luật Đất đai' }), true);
  assert.equal(lawInScope('hon_nhan', { ten_van_ban: 'Luật Hôn nhân và gia đình' }), true);
  assert.equal(lawInScope('dan_su', { ten_van_ban: 'Bộ luật Hình sự' }), true); // Dân sự, Hình sự giữ cách cũ: chỉ lọc vụ án
  assert.equal(caseInScope('hanh_chinh', { loai_an: 'Hành chính' }), true);
  assert.equal(caseInScope('dat_dai', { nhom: 'dan_su', ten: 'Tranh chấp quyền sử dụng đất' }), true);
  assert.equal(caseInScope('dat_dai', { nhom: 'hinh_su', ten: 'Tội lấn chiếm đất đai' }), false);
  const { db } = await buildFixtureDb(null, WASM);
  const rt = new Retrievers(db);
  const a = buildAnswer(rt, 'Tòa án xử lý thế nào khi tranh chấp đặt cọc mua bán nhà', 'lao_dong');
  assert.ok(a.luat.every((l) => /lao động/i.test(l.ten_van_ban)), 'không trả điều luật ngoài lĩnh vực');
});

test('không tìm thấy: gợi ý 3 cách hỏi khác và điều luật gần nhất đánh dấu "gần đúng"; câu ngoài lĩnh vực không gợi ý', async () => {
  const s = rephraseSuggestions('Tranh chấp nhà xây trên đất của người khác giải quyết thế nào', []);
  assert.equal(s.length, 3);
  assert.ok(s.includes('tranh chấp tài sản gắn liền với đất') && s.includes('xây dựng trên đất không thuộc quyền sử dụng của mình'));
  assert.ok(queryVariants('Tranh chấp nhà xây trên đất của người khác giải quyết thế nào').some((v) => v.includes('tài sản gắn liền với đất')));
  assert.ok(queryVariants('Lãi suất vay ngân hàng tối đa là bao nhiêu').some((v) => /lãi suất/.test(v) && !/ngân hàng/.test(v)));
  const { db } = await buildFixtureDb(null, WASM);
  const rt = new Retrievers(db);
  const a = buildAnswer(rt, 'hợp đồng đặt cọc KIỂM THỬ phạt cọc thời hiệu bồi thường hai lần giá trị nhà xây trên đất', 'tat_ca');
  if (!a.found) {
    assert.ok(a.markdown.startsWith(NOT_FOUND));
    assert.ok((a.goi_y_hoi_lai || []).length > 0);
    assert.ok(a.luat.every((l) => l.gan_dung));
  }
  const out = buildAnswer(rt, 'Quy trình cấp phép phóng vệ tinh viễn thông địa tĩnh', 'tat_ca', null, { legal: 0.7, other: 0.9, isLegal: false });
  assert.equal(out.found, false);
  assert.deepEqual(out.goi_y_hoi_lai, []);
  assert.equal(out.luat.length, 0);
});

test('thẻ hiệu lực theo câu chữ thật: danh sách văn bản hết hiệu lực theo khoản, "cụm từ tại Nghị định" chỉ là một phần, luật sửa đổi chỉ ghi tên', () => {
  const vb = [
    { so_hieu: '45/2013/QH13', ten: 'Luật đất đai', ngay_ban_hanh: '2013-11-29', tinh_trang_hieu_luc: '' },
    { so_hieu: '31/2024/QH15', ten: 'Luật Đất đai số 31/2024/QH15', ngay_ban_hanh: '2024-01-18', tinh_trang_hieu_luc: 'Hết hiệu lực một phần' },
    { so_hieu: '47/2026/QH16', ten: 'Luật Đất đai', ngay_ban_hanh: '2026-11-21', tinh_trang_hieu_luc: '' },
    { so_hieu: '43/2014/NĐ-CP', ten: 'Nghị định 43/2014/NĐ-CP', ngay_ban_hanh: '2014-05-15', tinh_trang_hieu_luc: '' },
    { so_hieu: '01/2017/NĐ-CP', ten: 'Nghị định 01/2017/NĐ-CP', ngay_ban_hanh: '2017-01-06', tinh_trang_hieu_luc: '' },
    { so_hieu: '71/2024/NĐ-CP', ten: 'Nghị định 71/2024/NĐ-CP', ngay_ban_hanh: '2024-06-27', tinh_trang_hieu_luc: 'Còn hiệu lực' },
    { so_hieu: '101/2024/NĐ-CP', ten: 'Nghị định số 101/2024/NĐ-CP', ngay_ban_hanh: '2024-07-29', ngay_hieu_luc: '2024-08-01', tinh_trang_hieu_luc: 'Còn hiệu lực' },
    { so_hieu: '226/2025/NĐ-CP', ten: 'Nghị định số 226/2025/NĐ-CP Sửa đổi, bổ sung một số điều', ngay_ban_hanh: '2025-08-15', tinh_trang_hieu_luc: 'Còn hiệu lực' },
    { so_hieu: '45/2019/QH14', ten: 'Bộ Luật lao động số 45/2019/QH14', ngay_ban_hanh: '2019-11-20', tinh_trang_hieu_luc: 'Hết hiệu lực một phần' },
    { so_hieu: '52/2026/QH16', ten: 'Luật sửa đổi, bổ sung một số điều của Bộ luật Lao động, Luật Lưu trữ', ngay_ban_hanh: '2026-11-21', tinh_trang_hieu_luc: '' },
  ];
  const dieu = [
    { so_hieu_van_ban: '31/2024/QH15', dieu: 'Điều 252', tieu_de: 'Hiệu lực thi hành', noi_dung: '1. Luật này có hiệu lực thi hành từ ngày 01 tháng 01 năm 2025, trừ trường hợp quy định tại khoản 2 và khoản 3 Điều này. 2. Điều 190 và Điều 248 của Luật này có hiệu lực thi hành từ ngày 01 tháng 4 năm 2024. 4. Luật Đất đai số 45/2013/QH13 đã được sửa đổi, bổ sung một số điều theo Luật số 35/2018/QH14 hết hiệu lực kể từ ngày Luật này có hiệu lực thi hành.' },
    { so_hieu_van_ban: '101/2024/NĐ-CP', dieu: 'Điều 67', tieu_de: 'Hiệu lực thi hành', noi_dung: '1. Nghị định này có hiệu lực thi hành từ ngày 01 tháng 8 năm 2024. 2. Các nghị định sau đây hết hiệu lực kể từ ngày Nghị định này có hiệu lực thi hành: a) Nghị định số 43/2014/NĐ-CP ngày 15 tháng 5 năm 2014; b) Điều 2 Nghị định số 01/2017/NĐ-CP ngày 06 tháng 01 năm 2017. 3. Bộ trưởng chịu trách nhiệm.' },
    { so_hieu_van_ban: '226/2025/NĐ-CP', dieu: 'Điều 7', tieu_de: 'Thay thế, bổ sung, bãi bỏ một số cụm từ tại các điều, khoản của các nghị định', noi_dung: '1. Thay thế, bãi bỏ các điểm, khoản, cụm từ, mẫu tại Nghị định số 71/2024/NĐ-CP như sau.' },
  ];
  const v = new ValidityIndex(vb, dieu, '2026-12-23');
  assert.equal(v.the('45/2013/QH13').nhan, 'Hết hiệu lực, thay bằng 31/2024/QH15');
  assert.equal(v.the('43/2014/NĐ-CP').muc, 'het'); // mục a) trong danh sách của khoản 2
  assert.equal(v.the('01/2017/NĐ-CP').muc, 'sua_doi'); // chỉ Điều 2 hết hiệu lực
  assert.equal(v.the('71/2024/NĐ-CP').muc, 'sua_doi'); // chỉ cụm từ, khoản: không đỏ
  // Luật Đất đai 2024 hết hiệu lực một phần: vàng; Luật Đất đai 2026 cùng tên chưa rõ hiệu lực chỉ được nêu để tự kiểm tra.
  const ld = v.the('31/2024/QH15');
  assert.equal(ld.muc, 'sua_doi');
  assert.deepEqual(ld.moi_lien_quan?.map((x) => x.so_hieu), ['47/2026/QH16']);
  // Luật sửa đổi chỉ ghi tên, chưa rõ hiệu lực: không ghi "đã sửa đổi bởi", chỉ nêu là văn bản mới hơn.
  const bl = v.the('45/2019/QH14');
  assert.equal(bl.nhan, 'Hết hiệu lực một phần');
  assert.deepEqual(bl.moi_lien_quan?.map((x) => x.so_hieu), ['52/2026/QH16']);
});

test('không tìm thấy với câu bộ phân loại phân vân: vẫn gợi ý cách hỏi theo cụm từ pháp lý, không hiện điều luật gần đúng', async () => {
  const { db } = await buildFixtureDb(null, WASM);
  const rt = new Retrievers(db);
  const a = buildAnswer(rt, 'Lãi suất vay ngân hàng tối đa là bao nhiêu', 'tat_ca', null, { legal: 0.846, other: 0.874, isLegal: false });
  assert.equal(a.found, false);
  assert.ok((a.goi_y_hoi_lai || []).includes('lãi suất trong hợp đồng vay tài sản'));
  assert.equal(a.luat.length, 0);
});
