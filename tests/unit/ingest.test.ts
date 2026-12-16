// Kiểm thử đơn vị cho lớp thu thập và lưu trữ (nhóm A, phần chạy được không cần mạng).
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { Robots } from '../../src/ingest/robots';
import { PoliteFetcher, BlockedError, MIN_DELAY_MS, USER_AGENT } from '../../src/ingest/http';
import { anonymize } from '../../src/ingest/normalize';
import { normSoHieu, findLawCitations, htmlToText } from '../../src/shared/text';
import { buildFixtureDb } from '../support/fixture-db';
import { Retrievers } from '../../src/retrieval/retrievers';
import { buildAnswer, NOT_FOUND } from '../../src/agent/agent';
import { PAGES } from '../fixtures/pages';

const WASM = path.join(__dirname, 'sql-wasm.wasm');

test('robots.txt: chặn đúng đường dẫn bị cấm', () => {
  const r = Robots.parse('User-agent: *\nDisallow: /admin\nAllow: /admin/public\n');
  assert.equal(r.allowed(USER_AGENT, '/admin/x'), false);
  assert.equal(r.allowed(USER_AGENT, '/admin/public/a'), true);
  assert.equal(r.allowed(USER_AGENT, '/ban-an'), true);
  assert.equal(Robots.disallowAll('5xx').allowed(USER_AGENT, '/'), false);
});

test('PoliteFetcher: tôn trọng robots, chờ ≥2 giây giữa 2 request cùng nguồn, gửi User-Agent có tên ứng dụng', async () => {
  const calls: { url: string; ua: string; t: number }[] = [];
  let clock = 0;
  const fakeFetch = async (url: string, init: any) => {
    calls.push({ url, ua: init?.headers?.['User-Agent'] || '', t: clock });
    const body = url.endsWith('/robots.txt') ? 'User-agent: *\nDisallow: /cam\n' : '<html><body>ok trang</body></html>';
    return new Response(body, { status: 200, headers: { 'content-type': 'text/html' } });
  };
  const f = new PoliteFetcher({ fetchImpl: fakeFetch as any, sleep: async (ms: number) => { clock += ms; }, now: () => clock } as any);
  await f.get('https://vbpl.vn/a');
  await f.get('https://vbpl.vn/b');
  await assert.rejects(f.get('https://vbpl.vn/cam/x'), BlockedError);
  const pages = calls.filter((c) => !c.url.endsWith('robots.txt'));
  assert.equal(pages.length, 2, 'không tải trang bị robots.txt cấm');
  for (let i = 1; i < calls.length; i++) assert.ok(calls[i].t - calls[i - 1].t >= MIN_DELAY_MS, 'giãn cách tối thiểu 2 giây');
  assert.ok(calls.every((c) => c.ua === USER_AGENT && /TroLyPhapLuat/.test(c.ua)));
});

test('PoliteFetcher: trang CAPTCHA bị coi là chặn, không vượt', async () => {
  const fakeFetch = async (url: string) => new Response(url.endsWith('robots.txt') ? '' : '<html>Vui lòng nhập mã captcha</html>', { status: 200 });
  const f = new PoliteFetcher({ fetchImpl: fakeFetch as any, sleep: async () => {} } as any);
  await assert.rejects(f.get('https://congbobanan.toaan.gov.vn/x'), BlockedError);
});

test('ẩn danh: che họ tên, số giấy tờ, địa chỉ cụ thể', () => {
  const s = anonymize('Ông Nguyễn Văn An, sinh năm 1980, CCCD số 001080012345, trú tại số 12 đường Lê Lợi; điện thoại 0912345678.').text;
  assert.ok(!/Nguyễn Văn An|001080012345|0912345678|số 12 đường Lê Lợi/.test(s), s);
  assert.match(s, /\[đã che\]/);
  assert.equal(anonymize('Bị cáo Nguyễn Văn A').text, 'Bị cáo Nguyễn Văn A', 'giữ nguyên mức ẩn danh của bản công bố');
});

test('chuẩn hóa số hiệu và trích dẫn điều luật', () => {
  assert.equal(normSoHieu('Án lệ số 06/2016/AL').toLowerCase(), normSoHieu('án lệ  số 06/2016/al').toLowerCase());
  const c = findLawCitations('áp dụng Điều 328 Bộ luật Dân sự năm 2015 và Điều 134 Bộ luật Hình sự năm 2015');
  assert.deepEqual(c, ['Điều 328 Bộ luật Dân sự năm 2015', 'Điều 134 Bộ luật Hình sự năm 2015']);
  assert.match(htmlToText('<p>a</p><p>b &amp; c</p>'), /a\n+b & c/);
});

test('thu thập: bản ghi thiếu số hiệu bị loại có lý do, mọi bản ghi có nguon_url', async () => {
  const { db } = await buildFixtureDb(null, WASM);
  const loai = db.all('SELECT ly_do FROM ban_ghi_loai').map((r) => r.ly_do);
  assert.ok(loai.some((x) => /Thiếu số hiệu/.test(x)));
  for (const t of ['vu_an', 'van_ban', 'dieu_luat']) assert.equal(db.get(`SELECT COUNT(*) n FROM ${t} WHERE nguon_url IS NULL OR nguon_url=''`)!.n, 0, t);
  for (const t of ['vu_an', 'van_ban', 'dieu_luat']) assert.equal(db.get(`SELECT COUNT(*) n FROM ${t} WHERE hash_noi_dung IS NULL OR ngay_thu_thap IS NULL OR ngay_cap_nhat IS NULL`)!.n, 0, t);
  const thieu = db.get("SELECT truong_thieu FROM van_ban WHERE nguon='vanbanchinhphu'")!;
  assert.match(thieu.truong_thieu, /Tình trạng hiệu lực/, 'trường không bóc tách được để trống và được đánh dấu');
});

test('thu thập tăng dần: chạy 2 lần không tạo bản ghi trùng; nội dung đổi thì cập nhật', async () => {
  const { db } = await buildFixtureDb(null, WASM);
  const count = () => ['vu_an', 'van_ban', 'dieu_luat'].map((t) => db.get(`SELECT COUNT(*) n FROM ${t}`)!.n);
  const before = count();
  const { runIngest } = await import('../../src/ingest/runner');
  const { fakeFetcher } = await import('../fixtures/pages');
  const s2 = await runIngest(db, { trigger: 'kiem_thu', fetcher: fakeFetcher() as any, sleep: async () => {}, full: true });
  assert.deepEqual(count(), before);
  assert.equal(s2.stats.reduce((a, s) => a + s.moi + s.cap_nhat, 0), 0);
  const changed = { ...PAGES };
  const k = 'https://congbobanan.toaan.gov.vn/2ta900001t1cvn/chi-tiet-ban-an';
  changed[k] = { status: 200, text: PAGES[k].text.replace('hợp đồng vay tài sản<', 'hợp đồng vay tài sản (đã đính chính)<') };
  const s3 = await runIngest(db, { trigger: 'kiem_thu', fetcher: fakeFetcher(changed) as any, sleep: async () => {}, full: true });
  assert.deepEqual(count(), before);
  assert.equal(s3.stats.find((s) => s.nguon === 'congbobanan')!.cap_nhat, 1);
});

test('agent: trả lời có căn cứ, lọc phạm vi, không tìm thấy thì báo đúng câu', async () => {
  const { db } = await buildFixtureDb(null, WASM);
  const rt = new Retrievers(db); rt.rebuild();
  const a = buildAnswer(rt, 'tranh chấp đặt cọc mua bán nhà bị phạt cọc', 'tat_ca');
  assert.equal(a.found, true);
  assert.ok(a.vu_an.some((v) => /91\/2099\/AL/.test(v.so_hieu)));
  assert.ok(a.luat.some((l) => l.dieu === 'Điều 328'));
  const b = buildAnswer(rt, 'tội cố ý gây thương tích dùng hung khí nguy hiểm', 'dan_su');
  assert.ok(b.vu_an.every((v) => v.nhom === 'dan_su'));
  const c = buildAnswer(rt, 'quy trình cấp phép phóng vệ tinh địa tĩnh', 'tat_ca');
  assert.equal(c.found, false);
  assert.equal(c.markdown, NOT_FOUND);
  // Câu hỏi đời thường trùng vài âm tiết phổ biến với kho (máy, xe, nhà...) vẫn phải trả lời "không tìm thấy".
  for (const q of ['Cách nấu phở bò ngon tại nhà', 'Cách thay dầu xe máy', 'Lãi suất tiền gửi ngân hàng năm nay là bao nhiêu']) {
    assert.equal(buildAnswer(rt, q, 'tat_ca').found, false, q);
  }
  const d = buildAnswer(rt, 'trộm cắp tài sản xe máy', 'hinh_su');
  const l173 = d.luat.find((l) => l.dieu === 'Điều 173');
  assert.ok(l173 && l173.canh_bao_hieu_luc, 'cảnh báo văn bản hết hiệu lực một phần');
});

test('OCR: PDF ảnh quét được nhận dạng chữ và đánh dấu rõ trên bản ghi, thẻ và câu trả lời', async () => {
  const { OCR_TAG } = await import('../../src/shared/text');
  const labels: string[] = [];
  const fakeOcr = async (_b: Uint8Array, label = '') => {
    labels.push(label);
    return /KT002/.test(label) ? ['ÁN LỆ SỐ 92/2099/AL (TÀI LIỆU KIỂM THỬ)', 'Về tội KIỂM THỬ cố ý gây thương tích',
      'Quy định của pháp luật liên quan đến án lệ:', 'Điều 134 Bộ luật Hình sự năm 2015.',
      'Nội dung án lệ: Tòa án nhận định bị cáo KIỂM THỬ dùng hung khí nguy hiểm gây thương tích cho người khác nên phải chịu trách nhiệm hình sự về tội cố ý gây thương tích theo Điều 134 Bộ luật Hình sự năm 2015.',
      'NHẬN ĐỊNH CỦA TÒA ÁN:', '[1] Xét thấy hành vi KIỂM THỬ dùng hung khí nguy hiểm gây thương tích là có thật, có đủ căn cứ kết luận bị cáo phạm tội cố ý gây thương tích.',
      'QUYẾT ĐỊNH:', 'Hủy bản án hình sự phúc thẩm KIỂM THỬ.'].join('\n') : '';
  };
  const { db } = await buildFixtureDb(null, WASM, PAGES, fakeOcr);
  assert.ok(labels.some((l) => /KT002/.test(l)), 'án lệ ảnh quét được đưa qua OCR');
  assert.ok(!labels.some((l) => /KT001/.test(l)), 'PDF có lớp chữ thì không OCR');
  const r = db.get("SELECT * FROM vu_an WHERE so_hieu LIKE '%92/2099/AL%'")!;
  assert.ok(String(r.noi_dung_an_le).startsWith(OCR_TAG), 'nội dung OCR được đánh dấu');
  assert.ok(!String(r.truong_thieu).includes('ảnh quét, không bóc được chữ'));
  const k1 = db.get("SELECT noi_dung_an_le FROM vu_an WHERE so_hieu LIKE '%91/2099/AL%'")!;
  assert.ok(!String(k1.noi_dung_an_le).includes(OCR_TAG), 'bản có lớp chữ không bị đánh dấu OCR');
  const rt = new Retrievers(db);
  const a = buildAnswer(rt, 'dùng hung khí nguy hiểm gây thương tích', 'hinh_su');
  const card = a.vu_an.find((v) => v.so_hieu.includes('92/2099/AL'))!;
  assert.ok(card && card.canh_bao_ocr, 'thẻ vụ án có cảnh báo OCR');
  assert.ok(!card.trich.includes(OCR_TAG));
  const kn = a.kinh_nghiem.filter((k) => k.so_hieu.includes('92/2099/AL'));
  assert.ok(kn.length && kn.every((k) => k.ocr && !k.diem.includes(OCR_TAG)));
  assert.match(a.markdown, /OCR/);
});

test('OCR thật: nhận dạng tiếng Việt từ trang ảnh quét (cần resources/ocr/vie.traineddata)', async (t) => {
  const fs = await import('node:fs');
  const dir = path.join(__dirname, '..', '..', '..', 'resources', 'ocr');
  if (!fs.existsSync(path.join(dir, 'vie.traineddata'))) return t.skip('chưa có dữ liệu OCR');
  const { createOcr } = await import('../../src/ingest/ocr');
  const { splitArticles } = await import('../../src/ingest/adapters/vbpl');
  const e = createOcr({ langDir: dir });
  try {
    const text = await e.ocr(new Uint8Array(fs.readFileSync(path.join(__dirname, '..', '..', 'fixtures', 'scan-blds-kiemthu.pdf'))), 'kiểm thử');
    assert.match(text, /Điều 328\. Đặt cọc/);
    assert.match(text, /kim khí quý, đá quý/);
    assert.deepEqual(splitArticles(text).map((x) => x.dieu), ['Điều 328', 'Điều 329']);
  } finally { await e.close(); }
});

import { pickTopicUrls, CHU_DE_BO_SUNG } from '../../src/ingest/adapters/vbpl';
test('chủ đề đất đai: chỉ chọn văn bản trung ương, mới nhất trước, bỏ văn bản địa phương', () => {
  const b = 'https://vbpl.vn/van-ban/chi-tiet/';
  const urls = [
    'luat-dat-dai-so-13-2003-qh11--1', 'luat-dat-dai-so-31-2024-qh15--177815',
    'nghi-dinh-so-102-2024-nd-cp-quy-dinh-chi-tiet-thi-hanh-mot-so-dieu-cua-luat-dat-dai--169363',
    'quyet-dinh-so-33-2024-qd-ubnd-quy-dinh-chi-tiet-cua-luat-dat-dai-tren-dia-ban-tinh-x--2',
    'nghi-quyet-so-20-2026-nq-hdnd-tai-san-gan-lien-voi-dat-thu-hoi--3', 'luat-nha-o-so-27-2023-qh15--4',
  ].map((x) => b + x);
  const re = CHU_DE_BO_SUNG[0].re;
  const got = pickTopicUrls(urls, re, 12).map((u) => u.slice(b.length));
  assert.deepEqual(got.slice(0, 2).sort(), ['luat-dat-dai-so-31-2024-qh15--177815', 'nghi-dinh-so-102-2024-nd-cp-quy-dinh-chi-tiet-thi-hanh-mot-so-dieu-cua-luat-dat-dai--169363'].sort());
  assert.equal(got[2], 'luat-dat-dai-so-13-2003-qh11--1');
  assert.ok(!got.some((x) => /ubnd|hdnd|nha-o/.test(x)));
});

import { cleanQuestion, legalRewrite, queryVariants } from '../../src/retrieval/query';
test('câu hỏi đời thường: bỏ lời mở đầu, đổi sang thuật ngữ pháp lý', () => {
  assert.equal(cleanQuestion('hãy tư vấn tôi về việc bị lấp đường thoát nước chung 2 thửa đất'), 'về việc bị lấp đường thoát nước chung thửa đất');
  assert.equal(cleanQuestion('Điều 2 quy định gì?'), 'điều 2 quy định gì');
  assert.match(legalRewrite('lấp đường thoát nước chung 2 thửa đất'), /cản trở thoát nước chung bất động sản liền kề/);
  assert.equal(legalRewrite('tội cố ý gây thương tích'), '');
  assert.equal(queryVariants('Cách nấu phở bò ngon tại nhà').length, 1);
});

test('agent: câu hỏi đời thường về thoát nước chung tìm được Điều 252 Bộ luật Dân sự', async () => {
  const { db } = await buildFixtureDb(null, WASM);
  const now = new Date().toISOString();
  db.upsertDieu({ so_hieu_van_ban: '91/2015/QH13', dieu: 'Điều 252', khoan: '', tieu_de: 'Quyền về cấp, thoát nước qua bất động sản liền kề',
    noi_dung: 'Trường hợp do vị trí tự nhiên của bất động sản mà việc cấp, thoát nước buộc phải qua một bất động sản khác thì chủ sở hữu bất động sản có nước chảy qua phải dành một lối cấp, thoát nước thích hợp, không được cản trở hoặc ngăn chặn dòng nước chảy.',
    nguon: 'vbpl', nguon_url: 'https://vbpl.vn/van-ban/chi-tiet/bo-luat-dan-su-2015' } as any, 0, now);
  const rt = new Retrievers(db); rt.rebuild();
  for (const q of ['hãy tư vấn tôi về việc bị lấp đường thoát nước chung 2 thửa đất', 'hàng xóm lấp mương thoát nước thì phải làm sao']) {
    const a = buildAnswer(rt, q, 'tat_ca');
    assert.equal(a.found, true, q);
    assert.ok(a.luat.some((l) => l.dieu === 'Điều 252'), q);
  }
});

import { retrieve } from '../../src/agent/agent';
import { toBlob } from '../../src/retrieval/embed';
test('tìm theo nghĩa: vector gần thì trả lời dù không trùng từ khóa; vector xa hoặc ngoài lĩnh vực thì "không tìm thấy"', async () => {
  const { db } = await buildFixtureDb(null, WASM);
  const laws = db.all('SELECT id FROM dieu_luat ORDER BY id');
  const unit = (i: number) => { const v = new Float32Array(384); v[i % 384] = 1; return v; };
  laws.forEach((r, i) => db.run('INSERT INTO vec_dieu_luat(ref_id, hash, v) VALUES(?,?,?)', [r.id, 'x', toBlob(unit(i))]));
  const rt = new Retrievers(db); rt.rebuild();
  assert.ok(rt.hasVectors);
  const near = retrieve(rt, 'câu hỏi không có từ nào trong kho', 'tat_ca', unit(0));
  assert.equal(near.ok, true);
  assert.equal(near.laws[0].id, laws[0].id);
  const far = new Float32Array(384); far[383] = 1; // không gần bản ghi nào
  assert.equal(retrieve(rt, 'câu hỏi không có từ nào trong kho', 'tat_ca', far).ok, false);
  // Câu hỏi bị nhận là ngoài lĩnh vực pháp luật: không trả lời dù vector gần.
  assert.equal(retrieve(rt, 'câu hỏi không có từ nào trong kho', 'tat_ca', unit(0), { legal: 0.8, other: 0.9, isLegal: false }).ok, false);
  // Không có vector câu hỏi: giữ nguyên cách tìm theo từ khóa.
  assert.equal(retrieve(rt, 'tranh chấp đặt cọc mua bán nhà bị phạt cọc', 'tat_ca', null).ok, true);
});

test('nâng cấp: gói seed mới hơn thay dữ liệu thu thập, giữ hội thoại của người dùng', async () => {
  const fs = await import('node:fs'); const os = await import('node:os');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tlpl-'));
  const seedF = path.join(dir, 'seed.sqlite'); const userF = path.join(dir, 'user.sqlite');
  const { Db } = await import('../../src/main/db');
  const seed = await Db.open(seedF, WASM);
  seed.run("INSERT INTO dieu_luat (so_hieu_van_ban, dieu, tieu_de, noi_dung, nguon, nguon_url) VALUES ('91/2015/QH13','Điều 252','Quyền về cấp, thoát nước','x','vbpl','https://vbpl.vn/a')");
  seed.setMeta('seed_tao_luc', '2026-12-16T00:00:00Z'); seed.flushNow();
  const user = await Db.open(userF, WASM);
  user.setMeta('seed_tao_luc', '2026-12-01T00:00:00Z');
  user.run("INSERT INTO dieu_luat (so_hieu_van_ban, dieu, tieu_de, noi_dung, nguon, nguon_url) VALUES ('cu','Điều 1','cũ','x','vbpl','https://vbpl.vn/b')");
  user.run("INSERT INTO hoi_thoai (tieu_de) VALUES ('câu hỏi của tôi')");
  assert.equal(await user.mergeSeedIfNewer(seedF, WASM), true);
  assert.deepEqual(user.all('SELECT dieu FROM dieu_luat').map((r) => r.dieu), ['Điều 252']);
  assert.equal(user.get('SELECT COUNT(*) n FROM hoi_thoai')!.n, 1);
  assert.equal(await user.mergeSeedIfNewer(seedF, WASM), false, 'không nạp lại lần hai');
});

test('chủ đề bộ luật nền tảng: chọn bộ luật, bỏ luật sửa đổi', () => {
  const cd = CHU_DE_BO_SUNG.find((c) => c.ten.startsWith('Bộ luật'))!;
  const urls = ['https://vbpl.vn/van-ban/chi-tiet/bo-luat-dan-su-so-91-2015-qh13-1', 'https://vbpl.vn/van-ban/chi-tiet/luat-sua-doi-bo-luat-hinh-su-so-12-2017-qh14-2',
    'https://vbpl.vn/van-ban/chi-tiet/bo-luat-lao-dong-so-45-2019-qh14-3', 'https://vbpl.vn/van-ban/chi-tiet/luat-hon-nhan-va-gia-dinh-so-52-2014-qh13-4'];
  assert.deepEqual(pickTopicUrls(urls, cd.re, cd.toiDa).map((u) => u.split('/').pop()!.split('-so-')[0]).sort(), ['bo-luat-dan-su', 'bo-luat-lao-dong', 'luat-hon-nhan-va-gia-dinh']);
});
