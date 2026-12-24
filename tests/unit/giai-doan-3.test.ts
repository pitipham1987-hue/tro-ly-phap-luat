// Kiểm thử đơn vị cho 4 tính năng giai đoạn 3 (bản 1.5.0). Dữ liệu giả năm 2099 / chữ "KIỂM THỬ", hoặc dựng ngay trong kiểm thử.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { Db } from '../../src/main/db';
import { buildFixtureDb } from '../support/fixture-db';
import { Retrievers } from '../../src/retrieval/retrievers';
import { checkOllama, isLocalUrl, makeLlm } from '../../src/agent/llm';
import { answerStream } from '../../src/agent/agent';
import { hopNhatKeHoachMoHinh, kiemTraTongHop, lapKeHoachQuyTac, nghienCuu, MAX_BUOC, MIN_BUOC } from '../../src/agent/research';
import { doanSuaDieu, isIsoDate, taiThoiDiem, thoiDiemCua, vnDate } from '../../src/retrieval/timepoint';
import { pickTopicUrls, HET_TOAN_BO } from '../../src/ingest/adapters/vbpl';
import { dongDon, truongThieu } from '../../src/shared/forms';
import { buildFormDocx, canCuDon, dienSan, ngayIso, sachDuLieu, saveDraft } from '../../src/main/forms';
import { researchBlocks, unzipStore } from '../../src/main/export';

const WASM = path.join(__dirname, 'sql-wasm.wasm');

/* ---------- Ollama giả trên máy ---------- */
function fakeOllama(reply: (body: any) => string, models = ['qwen2.5:7b']) {
  const calls: any[] = [];
  const srv = http.createServer((req, res) => {
    let b = ''; req.on('data', (c) => { b += c; });
    req.on('end', () => {
      if (req.url === '/api/tags') { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ models: models.map((name) => ({ name })) })); return; }
      if (req.url === '/api/chat') { const body = JSON.parse(b); calls.push(body); res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ message: { role: 'assistant', content: reply(body) }, done: true })); return; }
      res.statusCode = 404; res.end('not found');
    });
  });
  return new Promise<{ url: string; calls: any[]; close: () => void }>((r) => srv.listen(0, '127.0.0.1', () => r({ url: `http://127.0.0.1:${(srv.address() as AddressInfo).port}`, calls, close: () => srv.close() })));
}

test('Ollama: chỉ nhận địa chỉ trên máy; kiểm tra danh sách mô hình; máy chưa chạy Ollama thì báo rõ', async () => {
  assert.equal(isLocalUrl('http://127.0.0.1:11434'), true);
  assert.equal(isLocalUrl('http://localhost:11434/'), true);
  assert.equal(isLocalUrl('http://192.168.1.5:11434'), false);
  assert.equal(isLocalUrl('http://ollama.example.com'), false);
  assert.equal(isLocalUrl('http://user:pw@127.0.0.1:11434'), false);
  assert.equal(makeLlm({ provider: 'ollama', model: '', baseUrl: 'http://10.0.0.2:11434' }, null), null, 'địa chỉ ngoài máy bị từ chối');
  const o = await fakeOllama(() => 'x', ['qwen2.5:7b', 'llama3.1:8b']);
  try {
    const st = await checkOllama(o.url);
    assert.equal(st.ok, true); assert.deepEqual(st.models, ['qwen2.5:7b', 'llama3.1:8b']);
  } finally { o.close(); }
  const down = await checkOllama('http://127.0.0.1:1', 1500);
  assert.equal(down.ok, false); assert.match(down.error!, /Ollama/);
  assert.equal((await checkOllama('http://8.8.8.8:11434')).ok, false);
});

test('Ollama: tóm tắt qua /api/chat (stream false, nhiệt độ 0), có nhãn "Ollama trên máy"; tóm tắt nêu điều không có thì không dùng', async () => {
  const { db } = await buildFixtureDb(null, WASM);
  const rt = new Retrievers(db);
  let text = 'Hai bên có thể thỏa thuận đặt cọc để bảo đảm giao kết hợp đồng.';
  const o = await fakeOllama(() => text);
  try {
    const llm = makeLlm({ provider: 'ollama', model: 'qwen2.5:7b', baseUrl: o.url }, null)!;
    assert.equal(llm.noi_chay, 'tren_may'); assert.match(llm.nhan, /Ollama trên máy · qwen2\.5:7b/);
    let a: any; for await (const ev of answerStream(rt, 'đặt cọc KIỂM THỬ', 'tat_ca', llm)) if (ev.done) a = ev.done;
    assert.equal(a.found, true); assert.equal(a.che_do, 'llm'); assert.equal(a.llm_nhan, llm.nhan);
    assert.equal(o.calls[0].stream, false); assert.equal(o.calls[0].options.temperature, 0); assert.equal(o.calls[0].model, 'qwen2.5:7b');
    assert.match(o.calls[0].messages[1].content, /Đặt cọc KIỂM THỬ/);
    text = 'Theo Điều 999 Bộ luật Dân sự, bên nhận cọc phải trả gấp đôi.';
    let b: any; for await (const ev of answerStream(rt, 'đặt cọc KIỂM THỬ', 'tat_ca', llm)) if (ev.done) b = ev.done;
    assert.equal(b.che_do, 'cuc_bo'); assert.match(b.llm_ghi_chu, /không có trong trích dẫn/);
  } finally { o.close(); }
  // Ollama tắt giữa chừng: vẫn trả lời bằng tìm kiếm cục bộ, ghi chú lý do.
  const dead = makeLlm({ provider: 'ollama', model: 'qwen2.5:7b', baseUrl: 'http://127.0.0.1:1' }, null)!;
  let c: any; for await (const ev of answerStream(rt, 'đặt cọc KIỂM THỬ', 'tat_ca', dead)) if (ev.done) c = ev.done;
  assert.equal(c.found, true); assert.equal(c.che_do, 'cuc_bo'); assert.match(c.llm_ghi_chu, /không trả lời được/);
});

/* ---------- Thu thập phiên bản cũ ---------- */
test('thu thập: phiên bản cũ chỉ nhận trang hết hiệu lực toàn bộ, năm ≤ 2014; bị loại khỏi tìm kiếm thường', async () => {
  assert.equal(HET_TOAN_BO.test('Hết hiệu lực toàn bộ'), true);
  assert.equal(HET_TOAN_BO.test('Hết hiệu lực một phần'), false);
  assert.equal(HET_TOAN_BO.test('Chưa có hiệu lực'), false);
  assert.equal(HET_TOAN_BO.test('Còn hiệu lực'), false);
  const base = 'https://vbpl.vn/van-ban/chi-tiet/';
  const urls = ['luat-dat-dai-so-45-2013-qh13--1', 'luat-dat-dai-so-31-2024-qh15--2', 'bo-luat-dan-su-so-33-2005-qh11--3', 'luat-sua-doi-bo-sung-luat-dat-dai-so-1-2013-qh13--4', 'bo-luat-dan-su-so-91-2015-qh13--5'].map((u) => base + u);
  const re = /^(bo-luat-(dan-su|hinh-su|to-tung-dan-su|to-tung-hinh-su|lao-dong)|luat-hon-nhan-va-gia-dinh|luat-dat-dai)-/;
  assert.deepEqual(pickTopicUrls(urls, re, 14, 2014).map((u) => u.slice(base.length)), ['luat-dat-dai-so-45-2013-qh13--1', 'bo-luat-dan-su-so-33-2005-qh11--3']);
  const { db } = await buildFixtureDb(null, WASM);
  assert.deepEqual(db.all('SELECT so_hieu FROM phien_ban_cu').map((r) => r.so_hieu), ['33/2005/QH11']);
  const rt = new Retrievers(db);
  assert.equal(rt.isOld('33/2005/QH11'), true);
  assert.ok(rt.lawsOf('33/2005/QH11').length >= 2, 'phiên bản cũ vẫn có điều trong kho');
  const hits = rt.searchLaws('Đặt cọc KIỂM THỬ', 5).map((h: any) => h.item.so_hieu_van_ban);
  assert.ok(hits.includes('91/2015/QH13')); assert.ok(!hits.includes('33/2005/QH11'), 'tìm kiếm thường không trả phiên bản cũ');
  assert.ok(rt.searchLaws('Đặt cọc KIỂM THỬ', 5, 'tat_ca', ['33/2005/QH11']).length >= 1, 'chỉ định văn bản thì vẫn tìm được phiên bản cũ');
  // Bản 1.5.2: văn bản cũ nằm ở chỉ mục riêng, điểm tìm kiếm của kho hiện hành không đổi khi thêm nhiều văn bản cũ.
  const truoc = rt.searchLaws('Đặt cọc KIỂM THỬ', 5).map((h: any) => [h.item.id, h.score]);
  const now = new Date().toISOString();
  for (let i = 1; i <= 40; i++) db.upsertDieu({ so_hieu_van_ban: '33/2005/QH11', dieu: `Điều ${900 + i}`, khoan: '', tieu_de: 'Đặt cọc KIỂM THỬ', noi_dung: 'Đặt cọc KIỂM THỬ là việc một bên giao cho bên kia một khoản tiền.', nguon: 'vbpl', nguon_url: 'https://vbpl.vn/kt-cu' }, 1, now);
  rt.rebuild();
  assert.deepEqual(rt.searchLaws('Đặt cọc KIỂM THỬ', 5).map((h: any) => [h.item.id, h.score]), truoc, 'thêm văn bản cũ không làm đổi kết quả thường');
  assert.equal(rt.lawIndexOf(rt.lawsOf('33/2005/QH11')[0].id), rt.lawsOld);
});

/* ---------- Luật theo thời điểm ---------- */
test('luật theo thời điểm: chưa có hiệu lực -> điều tương ứng trong văn bản cũ; áp dụng; không có ngày thì không đoán', async () => {
  assert.equal(isIsoDate('2050-02-28'), true); assert.equal(isIsoDate('2050-02-30'), false); assert.equal(isIsoDate('2050-2-1'), false);
  assert.equal(vnDate('2050-03-05'), '05/03/2050');
  const { db } = await buildFixtureDb(null, WASM);
  const rt = new Retrievers(db);
  const moi = rt.lawsOf('91/2015/QH13').find((l) => /Đặt cọc/.test(l.tieu_de))!;
  // Bộ luật mới (giả) có hiệu lực từ 01/01/2099: sự việc năm 2050 -> chưa có hiệu lực, dùng Bộ luật cũ 33/2005 (hiệu lực từ 2006).
  const a = taiThoiDiem(rt, moi, '2050-05-01');
  assert.equal(a.muc, 'chua_hieu_luc'); assert.match(a.nhan, /01\/01\/2099/);
  assert.equal(a.tuong_ung[0]?.so_hieu, '33/2005/QH11'); assert.equal(a.tuong_ung[0].dieu, 'Điều 358'); assert.equal(a.tuong_ung[0].cach_tim, 'Cùng tiêu đề điều'); assert.equal(a.tuong_ung[0].phien_ban_cu, true);
  // Sau ngày có hiệu lực: áp dụng.
  assert.equal(taiThoiDiem(rt, moi, '2099-06-01').muc, 'ap_dung');
  // Bộ luật cũ: sự việc năm 2010 -> áp dụng; năm 2100 -> đã hết hiệu lực, thay bằng bộ luật mới.
  const cu = rt.lawsOf('33/2005/QH11').find((l) => l.dieu === 'Điều 358')!;
  assert.equal(taiThoiDiem(rt, cu, '2010-01-01').muc, 'ap_dung');
  const het = taiThoiDiem(rt, cu, '2100-01-01');
  assert.equal(het.muc, 'het_hieu_luc'); assert.equal(het.tuong_ung[0]?.so_hieu, '91/2015/QH13');
  // Trước cả bộ luật cũ (2006): kho không có văn bản cũ hơn -> nói rõ, không đoán.
  const xua = taiThoiDiem(rt, moi, '2000-01-01');
  assert.equal(xua.muc, 'chua_hieu_luc'); assert.equal(xua.tuong_ung.length, 0); assert.ok(xua.ghi_chu.some((g) => /cũng chỉ có hiệu lực từ 01\/01\/2006/.test(g)));
  // Văn bản không có ngày có hiệu lực: không xác định được.
  const khongNgay = rt.lawsOf('52/2014/QH13')[0];
  if (khongNgay) { const k = taiThoiDiem(rt, khongNgay, '2050-01-01'); assert.equal(k.muc, 'khong_ro'); assert.match(k.ghi_chu[0], /không ghi ngày có hiệu lực/); }
  const td = thoiDiemCua(rt, [moi, cu], '2050-05-01');
  assert.match(td.tom_tat, /Tại ngày 01\/05\/2050: 1 điều áp dụng, 1 điều chưa có hiệu lực\./);
});

test('luật theo thời điểm: tìm đúng khoản sửa "Điều N" trong văn bản sửa đổi', () => {
  const nd = '1. Sửa đổi, bổ sung Điều 12 như sau: "Điều 12. Nội dung mới KIỂM THỬ". 2. Sửa đổi khoản 2 Điều 120 như sau: nội dung khác. 3. Bãi bỏ Điều 7.';
  assert.match(doanSuaDieu(nd, 'Điều 12'), /^1\. Sửa đổi, bổ sung Điều 12/);
  assert.match(doanSuaDieu(nd, 'Điều 120'), /^2\. Sửa đổi khoản 2 Điều 120/);
  assert.match(doanSuaDieu(nd, 'Điều 7'), /Bãi bỏ Điều 7/);
  assert.equal(doanSuaDieu(nd, 'Điều 1'), '');
});

/* ---------- Nghiên cứu sâu ---------- */
test('nghiên cứu: kế hoạch theo quy tắc luôn 3–6 bước, có khía cạnh câu hỏi; kế hoạch mô hình được kiểm tra', () => {
  const k1 = lapKeHoachQuyTac('đặt cọc');
  assert.equal(k1.length, 3); assert.deepEqual(k1.map((s) => s.loai), ['luat', 'vu_an', 'hieu_luc']);
  const k2 = lapKeHoachQuyTac('Hàng xóm xây tường lấn sang đất nhà tôi từ năm 2018. Tôi muốn khởi kiện thì còn thời hiệu không và nộp đơn ở tòa nào, án phí bao nhiêu, có được bồi thường không?');
  assert.ok(k2.length >= MIN_BUOC && k2.length <= MAX_BUOC);
  assert.deepEqual(k2.map((s) => s.so), k2.map((_, i) => i + 1));
  assert.ok(k2.some((s) => s.tieu_de === 'Thời hiệu, thời hạn')); assert.ok(k2.some((s) => s.tieu_de === 'Thẩm quyền giải quyết'));
  assert.equal(k2[k2.length - 1].loai, 'hieu_luc'); assert.equal(k2[k2.length - 2].loai, 'vu_an');
  assert.equal(hopNhatKeHoachMoHinh('q', 'không phải JSON'), null);
  assert.equal(hopNhatKeHoachMoHinh('q', '{"buoc":[]}'), null);
  const m = hopNhatKeHoachMoHinh('Câu hỏi KIỂM THỬ', '```json\n{"buoc":[{"tieu_de":"Điều kiện đặt cọc","cau_tim":"điều kiện đặt cọc hợp đồng"},{"tieu_de":"Xem https://x","cau_tim":"a b c"}]}\n```')!;
  assert.deepEqual(m.map((s) => s.tieu_de), ['Căn cứ pháp luật chính', 'Điều kiện đặt cọc', 'Vụ án tương tự và kết quả xét xử', 'Kiểm tra hiệu lực các văn bản đã dùng']);
});

test('nghiên cứu: kiểm tra tổng hợp của mô hình (câu nào cũng dẫn [n] hợp lệ, không nêu điều ngoài nguồn)', () => {
  const nguon: any[] = [{ so: 1, kind: 'luat', id: 1, nhan: 'Điều 328. Đặt cọc — Bộ luật Dân sự (số hiệu 91/2015/QH13)', so_hieu: '91/2015/QH13', trich: 'Đặt cọc là việc...', nguon_url: '' },
    { so: 2, kind: 'vu_an', id: 2, nhan: '501/2099/DS-PT — Bản án', so_hieu: '501/2099/DS-PT', trich: 'Chấp nhận yêu cầu', nguon_url: '' }];
  const ok = kiemTraTongHop('Điều 328 quy định về đặt cọc [1]. Tòa đã chấp nhận yêu cầu trong vụ 501/2099/DS-PT [2].\n- Cần thêm chứng cứ [1][2].', nguon);
  assert.equal(ok.ok, true); assert.equal(ok.diem.length, 3); assert.deepEqual(ok.diem[2].nguon, [1, 2]); assert.equal(ok.diem[0].text, 'Điều 328 quy định về đặt cọc');
  assert.equal(kiemTraTongHop('Đặt cọc là thỏa thuận.', nguon).ok, false);
  assert.equal(kiemTraTongHop('Đặt cọc [3].', nguon).ok, false);
  const sai = kiemTraTongHop('Theo Điều 999, bên nhận cọc phải trả gấp đôi [1].', nguon);
  assert.equal(sai.ok, false); assert.match(sai.ly_do, /Điều 999/);
  assert.equal(kiemTraTongHop('Không đủ căn cứ để tổng hợp.', nguon).ok, false);
});

test('nghiên cứu: chạy trên kho giả, nguồn đánh số liên tục, mọi [n] trỏ về nguồn có thật; có ngày sự việc thì có luật theo thời điểm', async () => {
  const { db } = await buildFixtureDb(null, WASM);
  const rt = new Retrievers(db);
  const prog: string[] = [];
  const bc = await nghienCuu(rt, 'Tranh chấp đặt cọc KIỂM THỬ mua bán nhà, thời hiệu khởi kiện và bồi thường thế nào?', { scope: 'tat_ca', ngay: '2050-05-01', onProgress: (p) => prog.push(p.trang_thai) });
  assert.ok(bc.ke_hoach.length >= 3 && bc.ke_hoach.length <= 6);
  assert.equal(bc.buoc.length, bc.ke_hoach.length);
  assert.deepEqual(bc.nguon.map((s) => s.so), bc.nguon.map((_, i) => i + 1));
  const refs = [...bc.buoc.flatMap((k) => k.diem.flatMap((d) => d.nguon)), ...bc.ket_luan.flatMap((d) => d.nguon)];
  assert.ok(refs.length > 0); assert.ok(refs.every((n) => n >= 1 && n <= bc.nguon.length));
  for (const s of bc.nguon) if (s.kind === 'luat') assert.ok(rt.lawById(s.id)); else assert.ok(rt.caseRow(s.id));
  assert.ok(bc.buoc[0].tim_thay, 'bước căn cứ chính tìm thấy điều luật đặt cọc');
  assert.equal(bc.ket_luan_che_do, 'cuc_bo'); assert.ok(bc.thoi_diem); assert.equal(bc.thoi_diem!.ngay, '2050-05-01');
  assert.ok(bc.nguon.some((s) => s.so_hieu === '33/2005/QH11'), 'nguồn có điều tương ứng của bộ luật cũ');
  assert.ok(prog.some((p) => /^Bước 1\//.test(p)));
  const blocks = researchBlocks(bc);
  assert.ok(blocks.some((b: any) => b.k === 'table')); assert.ok(blocks.some((b: any) => b.k === 'h3' && /Luật tại thời điểm 01\/05\/2050/.test(b.t)));
});

test('nghiên cứu: mô hình viết tổng hợp đạt kiểm tra thì dùng; nêu điều ngoài nguồn thì quay về tổng hợp cục bộ', async () => {
  const { db } = await buildFixtureDb(null, WASM);
  const rt = new Retrievers(db);
  let tong = 'Đặt cọc KIỂM THỬ nhằm bảo đảm giao kết hợp đồng [1].';
  const o = await fakeOllama((b) => (/lập kế hoạch/.test(b.messages[0].content) ? '{"buoc":[{"tieu_de":"Hợp đồng vay","cau_tim":"hợp đồng vay tài sản KIỂM THỬ"}]}' : tong));
  try {
    const llm = makeLlm({ provider: 'ollama', model: 'qwen2.5:7b', baseUrl: o.url }, null)!;
    const a = await nghienCuu(rt, 'đặt cọc KIỂM THỬ', { scope: 'tat_ca', llm });
    assert.equal(a.lap_ke_hoach, 'mo_hinh'); assert.ok(a.ke_hoach.some((s) => s.tieu_de === 'Hợp đồng vay'));
    assert.equal(a.ket_luan_che_do, 'mo_hinh'); assert.match(a.mo_hinh!, /Ollama trên máy/); assert.deepEqual(a.ket_luan[0].nguon, [1]);
    tong = 'Theo Điều 999 phải bồi thường gấp ba [1].';
    const b = await nghienCuu(rt, 'đặt cọc KIỂM THỬ', { scope: 'tat_ca', llm });
    assert.equal(b.ket_luan_che_do, 'cuc_bo'); assert.match(b.ghi_chu_mo_hinh!, /không qua kiểm tra trích dẫn/);
  } finally { o.close(); }
});

/* ---------- Mẫu đơn ---------- */
test('mẫu đơn: dựng dòng theo bố cục, trống thì để dấu chấm, nhắc mục bắt buộc; Word có chữ ký để trống và trang ghi chú', async () => {
  const d = { toa_an: 'huyện KIỂM THỬ, tỉnh Thử', nguoi_khoi_kien: 'Nguyễn Văn KIỂM THỬ', yeu_cau: 'Buộc bị đơn trả lại 0,5 m đất lấn chiếm\nBuộc tháo dỡ tường', tai_lieu: 'Giấy chứng nhận quyền sử dụng đất\nBiên bản hòa giải', ngay_lam_don: '2099-02-03', noi_lam_don: 'Thử' };
  const L = dongDon('khoi_kien', d);
  const txt = L.map((x) => x.t);
  assert.ok(txt.includes('ĐƠN KHỞI KIỆN')); assert.ok(txt.includes('Thử, ngày 03 tháng 02 năm 2099'));
  assert.ok(txt.some((t) => /^Người bị kiện \(4\): …/.test(t)), 'trống để dấu chấm');
  assert.ok(txt.includes('1. Giấy chứng nhận quyền sử dụng đất')); assert.ok(txt.includes('2. Biên bản hòa giải'));
  assert.ok(txt.includes('NGƯỜI KHỞI KIỆN (11)')); assert.ok(txt.includes('(Ký, ghi rõ họ tên hoặc điểm chỉ)'));
  assert.deepEqual(truongThieu('khoi_kien', d), ['Người bị kiện']);
  const k = dongDon('khang_cao', { pham_vi: 'một phần', so_ban_an: '12/2099/DS-ST', ngay_ban_an: '2099-05-06', toa_an_so_tham: 'huyện KIỂM THỬ' }).map((x) => x.t);
  assert.ok(k.includes('Kháng cáo (5) một phần Bản án (Quyết định) sơ thẩm số 12/2099/DS-ST ngày 06 tháng 05 năm 2099 của Tòa án nhân dân huyện KIỂM THỬ.'));
  assert.deepEqual(sachDuLieu('khoi_kien', { toa_an: 'x', la: 'y', __proto__x: 'z' } as any), { toa_an: 'x' });
  const cc = [{ dieu: 'Điều 189', tieu_de: 'Hình thức, nội dung đơn khởi kiện', so_hieu: '92/2015/QH13', ten_van_ban: 'Bộ luật Tố tụng dân sự', trich: 'Cá nhân có đầy đủ năng lực hành vi...', id: 1, nguon_url: 'https://vbpl.vn/x' }];
  const xml = unzipStore(buildFormDocx('khoi_kien', d, cc, '2099-01-01T00:00:00.000Z', '1.5.0')).get('word/document.xml')!.toString('utf8');
  for (const t of ['ĐƠN KHỞI KIỆN', 'Nguyễn Văn KIỂM THỬ', 'Mẫu số 23-DS', 'NGƯỜI KHỞI KIỆN (11)', 'GHI CHÚ CỦA ỨNG DỤNG', 'không ký, không nộp thay', 'Mục bắt buộc còn trống: Người bị kiện', 'Điều 189. Hình thức, nội dung đơn khởi kiện', '<w:pageBreakBefore/>']) assert.ok(xml.includes(t), t);
  const xml2 = unzipStore(buildFormDocx('khang_cao', {}, [], '2099-01-01T00:00:00.000Z', '1.5.0')).get('word/document.xml')!.toString('utf8');
  assert.ok(xml2.includes('Kho chưa có Điều 272, Điều 273 Bộ luật Tố tụng dân sự'));
});

test('mẫu đơn: căn cứ lấy trong Bộ luật Tố tụng dân sự của kho; điền sẵn từ hồ sơ và bản án đã phân tích; lưu bản nháp', async () => {
  const { db } = await buildFixtureDb(null, WASM);
  const rt = new Retrievers(db);
  const c = canCuDon(db, rt, 'khoi_kien');
  assert.equal(c.co.length, 0); assert.deepEqual(c.thieu, ['Điều 189']); assert.match(c.van_ban, /Tố tụng dân sự/);
  db.run("INSERT INTO dieu_luat (so_hieu_van_ban, dieu, tieu_de, noi_dung, nguon, nguon_url) VALUES ('94/2015/QH13','Điều 189','Hình thức, nội dung đơn khởi kiện KIỂM THỬ','Đơn khởi kiện phải có các nội dung chính sau đây KIỂM THỬ','vbpl','https://vbpl.vn/kt')");
  rt.rebuild();
  assert.deepEqual(canCuDon(db, rt, 'khoi_kien').co.map((x) => x.dieu), ['Điều 189']);
  // Hồ sơ có 2 tài liệu, một là bản án sơ thẩm đã phân tích.
  const now = '2099-01-01';
  db.run('INSERT INTO ho_so (ten, tao_luc, cap_nhat_luc) VALUES (?,?,?)', ['Hồ sơ KIỂM THỬ', now, now]); const hs = db.lastId();
  db.run('INSERT INTO tai_lieu (ten_tep, loai, phan_tich, tao_luc) VALUES (?,?,?,?)', ['ban-an-so-tham.pdf', 'pdf', JSON.stringify({ thong_tin: { so_hieu: 'Bản án số: 77/2099/DS-ST', toa_an: 'TÒA ÁN NHÂN DÂN HUYỆN KIỂM THỬ', ngay: 'Ngày 15 tháng 3 năm 2099', cap_xet_xu: 'Sơ thẩm', loai_an: 'Dân sự' } }), now]); const tl = db.lastId();
  db.run('INSERT INTO tai_lieu (ten_tep, loai, phan_tich, tao_luc) VALUES (?,?,?,?)', ['so-do-thua-dat.pdf', 'pdf', '{}', now]); const tl2 = db.lastId();
  for (const id of [tl, tl2]) db.run("INSERT INTO ho_so_muc (ho_so_id, loai, ref_id, tao_luc) VALUES (?, 'tai_lieu', ?, ?)", [hs, id, now]);
  const p = dienSan(db, 'khang_cao', { hoSoId: hs, taiLieuId: tl });
  assert.equal(p.du_lieu.tai_lieu, 'ban-an-so-tham.pdf\nso-do-thua-dat.pdf');
  assert.equal(p.du_lieu.so_ban_an, '77/2099/DS-ST'); assert.equal(p.du_lieu.ngay_ban_an, '2099-03-15'); assert.equal(p.du_lieu.toa_an_so_tham, 'HUYỆN KIỂM THỬ');
  assert.equal(p.ghi_chu.length, 2);
  assert.equal(ngayIso('15/3/2099'), '2099-03-15'); assert.equal(ngayIso('2099-03-15'), '2099-03-15'); assert.equal(ngayIso('không có'), '');
  const id = saveDraft(db, null, 'khang_cao', 'Đơn KIỂM THỬ', p.du_lieu);
  assert.equal(saveDraft(db, id, 'khang_cao', 'Đơn KIỂM THỬ 2', {}), id);
  assert.equal(db.get('SELECT ten FROM mau_don WHERE id=?', [id])!.ten, 'Đơn KIỂM THỬ 2');
});

test('nâng cấp: bảng phiên bản cũ là bảng dữ liệu, được nạp từ gói seed mới', async () => {
  const { DATA_TABLES } = await import('../../src/main/db');
  assert.ok(DATA_TABLES.includes('phien_ban_cu'));
  const db = await Db.open(null, WASM);
  db.markOld('45/2013/QH13', 'KIỂM THỬ'); db.markOld('45/2013/qh13', 'KIỂM THỬ lần 2');
  assert.deepEqual(db.all('SELECT so_hieu, ghi_chu FROM phien_ban_cu'), [{ so_hieu: '45/2013/QH13', ghi_chu: 'KIỂM THỬ lần 2' }]);
});

/* ---------- Phiên bản cũ từ vanban.chinhphu.vn ---------- */
test('phiên bản cũ: chỉ lấy văn bản mà luật lớn trong kho ghi rõ hết hiệu lực; đã thử không được thì không thử lại trong 30 ngày', async () => {
  const { oldTargets } = await import('../../src/ingest/runner');
  const db = await Db.open(null, WASM);
  const now = new Date().toISOString();
  db.upsertVanBan({ so_hieu: '31/2099/QH15', ten: 'Luật Đất đai KIỂM THỬ', loai: 'Luật', co_quan: 'Quốc hội', ngay_ban_hanh: '2099-01-18', ngay_hieu_luc: '2099-08-01', tinh_trang_hieu_luc: 'Còn hiệu lực', nguon: 'vbpl', nguon_url: 'https://vbpl.vn/kt', noi_dung_trich: '', truong_thieu: [] }, 1, now);
  for (let i = 1; i <= 60; i++) db.upsertDieu({ so_hieu_van_ban: '31/2099/QH15', dieu: `Điều ${i}`, khoan: '', tieu_de: i === 60 ? 'Hiệu lực thi hành' : `Nội dung KIỂM THỬ ${i}`, noi_dung: i === 60 ? '1. Luật này có hiệu lực thi hành từ ngày 01 tháng 8 năm 2099. 2. Luật Đất đai số 45/2013/QH13 hết hiệu lực kể từ ngày Luật này có hiệu lực thi hành. 3. Nghị định số 43/2014/NĐ-CP hết hiệu lực.' : 'KIỂM THỬ', nguon: 'vbpl', nguon_url: 'https://vbpl.vn/kt' }, 1, now);
  const t = oldTargets(db);
  assert.deepEqual(t.map((x) => [x.so_hieu, x.thay_bang, x.ten_moi]), [['45/2013/QH13', '31/2099/QH15', 'Luật Đất đai KIỂM THỬ']], 'chỉ luật của Quốc hội, năm ≤ 2014');
  // Lần loại của bản 1.5.0 (không ghi tệp đã thử, khi chưa đọc được Word 97-2003 và phông TCVN3): được thử lại.
  db.run('INSERT INTO ban_ghi_loai (lan_chay_id, nguon, url, ly_do, thoi_gian) VALUES (?,?,?,?,?)', [1, 'vanbanchinhphu', 'x', 'Phiên bản cũ 45/2013/QH13: chỉ tách được 0 điều từ tệp đính kèm, không đưa vào kho', now]);
  assert.equal(oldTargets(db).length, 1);
  db.run('INSERT INTO ban_ghi_loai (lan_chay_id, nguon, url, ly_do, thoi_gian) VALUES (?,?,?,?,?)', [1, 'vanbanchinhphu', 'x', 'Phiên bản cũ 45/2013/QH13: chỉ tách được 0 điều từ tệp đính kèm, không đưa vào kho (45.rtf: không tải được)', now]);
  assert.equal(oldTargets(db).length, 1, 'tải tệp lỗi: thử lại');
  db.run('INSERT INTO ban_ghi_loai (lan_chay_id, nguon, url, ly_do, thoi_gian) VALUES (?,?,?,?,?)', [1, 'vanbanchinhphu', 'x', 'Phiên bản cũ 45/2013/QH13: chỉ tách được 2 điều từ tệp đính kèm, không đưa vào kho (45.pdf: PDF có lớp chữ, 300 ký tự, 2 điều)', now]);
  assert.equal(oldTargets(db).length, 0);
});

test('phiên bản cũ: tìm đúng số hiệu trên cổng, nhận dạng chữ, đọc ngày có hiệu lực trong văn bản, đánh dấu phiên bản cũ', async () => {
  const { fillOldVersions, ngayHieuLucTrongVanBan } = await import('../../src/ingest/adapters/vanbanchinhphu');
  const { PAGES } = await import('../fixtures/pages');
  assert.equal(ngayHieuLucTrongVanBan([{ tieu_de: 'Hiệu lực thi hành', noi_dung: 'Luật này có hiệu lực thi hành từ ngày 1 tháng 7 năm 2014.' }]), '2014-07-01');
  assert.equal(ngayHieuLucTrongVanBan([{ tieu_de: 'Phạm vi', noi_dung: 'có hiệu lực từ ngày 1 tháng 7 năm 2014' }]), '');
  assert.equal(ngayHieuLucTrongVanBan([{ tieu_de: 'Hiệu lục thí hành', noi_dung: 'Luật này có hiệu lực thi hành từ ngày 01/7/2014.' }]), '2014-07-01', 'tiêu đề OCR sai, ngày viết dạng số');
  const G = 'https://vanban.chinhphu.vn'; const list = `${G}/he-thong-van-ban?classid=1&mode=1&typegroupid=3`;
  const vb: any[] = []; const dieu: any[] = []; const old: string[] = []; const rej: string[] = []; const posts: string[] = [];
  const text = ['LUẬT ĐẤT ĐAI KIỂM THỬ', ...Array.from({ length: 12 }, (_, i) => `Điều ${i + 1}. Quy định KIỂM THỬ ${i + 1}\nNội dung điều ${i + 1} KIỂM THỬ.`), 'Điều 13. Hiệu lực thi hành\nLuật này có hiệu lực thi hành từ ngày 01 tháng 7 năm 2014.'].join('\n');
  const ctx: any = {
    oldTargets: () => [{ so_hieu: '45/2013/QH13', thay_bang: '31/2099/QH15', ten_moi: 'Luật Đất đai KIỂM THỬ', can_cu: 'Điều 60 của văn bản số 31/2099/QH15' }],
    tryGet: async (u: string) => (u === list ? { text: PAGES[list].text } : u === `${G}/?pageid=27160&docid=88001` ? { text: '<a href="https://datafiles.chinhphu.vn/cpp/files/vbpq/2013/12/45.pdf">Tải</a>' } : u.endsWith('45.pdf') ? { text: '', bytes: new Uint8Array(Buffer.from('%PDF-1.4 KIỂM THỬ')) } : null),
    tryPost: async (_u: string, f: Record<string, string>) => { const kw = Object.entries(f).find(([k]) => /txtSearchKeyword$/.test(k))![1]; posts.push(kw); return { text: `<table><tr><td><a href="/?pageid=27160&docid=88002">45/2013/QH99</a></td><td>29/11/2013</td><td><a href="/?pageid=27160&docid=88002">Luật khác</a></td></tr><tr><td><a href="/?pageid=27160&docid=88001">45/2013/QH13</a></td><td>29/11/2013</td><td><a href="/?pageid=27160&docid=88001">Luật Đất đai</a></td></tr></table>` }; },
    ocr: async () => text,
    emitVanBan: (r: any) => vb.push(r), emitDieu: (r: any) => dieu.push(r), markOld: (s: string) => old.push(s), reject: (_u: string, l: string) => rej.push(l), log: () => {},
  };
  await fillOldVersions(ctx);
  assert.deepEqual(posts, ['45/2013/QH13']);
  assert.equal(vb.length, 1); assert.equal(vb[0].so_hieu, '45/2013/QH13'); assert.equal(vb[0].ngay_hieu_luc, '2014-07-01'); assert.equal(vb[0].tinh_trang_hieu_luc, '');
  assert.equal(dieu.length, 13); assert.ok(dieu.every((d) => d.noi_dung.startsWith('[Bản nhận dạng chữ (OCR)')), 'điều từ OCR có đánh dấu');
  assert.deepEqual(old, ['45/2013/QH13']); assert.deepEqual(rej, []);
  // Tách được quá ít điều: không đưa vào kho, ghi lý do.
  ctx.ocr = async () => 'Điều 1. Một điều\nNội dung.'; vb.length = 0; old.length = 0;
  await fillOldVersions(ctx);
  assert.equal(vb.length, 0); assert.equal(old.length, 0); assert.match(rej[0], /^Phiên bản cũ 45\/2013\/QH13: chỉ tách được \d+ điều/);
  assert.match(rej[0], /không đưa vào kho \(45\.pdf: /, 'lý do ghi rõ tệp đã thử');
});

test('bản cũ 1.5.1: đọc Word 97-2003, đổi phông TCVN3, chọn tệp đính kèm tách được nhiều điều, ghi lại từng tệp đã thử', async () => {
  const { doc97ToText, isDoc97 } = await import('../../src/shared/doc97');
  const { fixLegacyVn, looksTcvn3, tcvn3ToUnicode } = await import('../../src/shared/legacyvn');
  const { docToanVanCu } = await import('../../src/ingest/adapters/vanbanchinhphu');
  const { splitArticles } = await import('../../src/ingest/adapters/vbpl');
  const { DOC_UNICODE, DOC_TCVN3, RTF_TCVN3 } = await import('../fixtures/doc97');
  const { isRtf, rtfToText } = await import('../../src/shared/rtf');
  const du = new Uint8Array(Buffer.from(DOC_UNICODE, 'base64')); const dt = new Uint8Array(Buffer.from(DOC_TCVN3, 'base64'));
  assert.ok(isDoc97(du)); assert.ok(!isDoc97(new Uint8Array(Buffer.from('%PDF-1.4'))));
  const tu = doc97ToText(du);
  assert.match(tu, /Điều 1\. Tiêu đề điều 1/); assert.equal(splitArticles(tu).length, 15); assert.equal(fixLegacyVn(tu).doi, false, 'chữ Unicode giữ nguyên');
  const tt = doc97ToText(dt);
  assert.ok(looksTcvn3(tt)); const fx = fixLegacyVn(tt); assert.ok(fx.doi);
  assert.match(fx.text, /Điều 1\. Phạm vi điều chỉnh/); assert.match(fx.text, /Luật này quy định/);
  assert.equal(tcvn3ToUnicode('§Êt ®ai'), 'Đất đai');
  assert.throws(() => doc97ToText(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, ...new Array(600).fill(0)])));
  const rt = new Uint8Array(Buffer.from(RTF_TCVN3, 'base64')); assert.ok(isRtf(rt));
  assert.match(fixLegacyVn(rtfToText(rt)).text, /Điều 14\. Nội dung 14/);
  assert.equal(rtfToText(String.raw`{\rtf1{\fonttbl{\f0 Times;}}\uc1 \u272?i\u7873?u 1.\par Lu\'e2t}`), 'Điều 1.\nLuât');
  // Tệp đính kèm: .doc chữ TCVN3 tách đủ điều; PDF lớp chữ ít điều thì OCR.
  const many = Array.from({ length: 12 }, (_, i) => `§iÒu ${i + 1}. Quy ®Þnh ${i + 1}\nNéi dung.`).join('\n');
  const logs: string[] = [];
  const ctx: any = { tryGet: async (u: string) => (u.endsWith('.rtf') ? { text: Buffer.from(rt).toString('utf8') } : u.endsWith('.doc') ? { text: '', bytes: dt } : u.endsWith('a.pdf') ? { text: '', bytes: new Uint8Array(Buffer.from('%PDF-1.4 x')) } : null), ocr: async () => many.replace(/§iÒu/g, 'Điều'), log: (m: string) => logs.push(m) };
  const r1 = await docToanVanCu(ctx, ['https://datafiles.chinhphu.vn/x/a.doc'], '1/2003/QH11');
  assert.equal(r1.arts.length, 14); assert.equal(r1.ocr, false); assert.match(r1.thu[0], /a\.doc: Word 97-2003, đổi phông TCVN3, \d+ ký tự, 14 điều/);
  const r4 = await docToanVanCu(ctx, ['https://datafiles.chinhphu.vn/x/13971_l19qh.rtf'], '19/2003/QH11');
  assert.equal(r4.arts.length, 14); assert.match(r4.thu[0], /RTF, đổi phông TCVN3/);
  const r2 = await docToanVanCu(ctx, ['https://datafiles.chinhphu.vn/x/a.pdf', 'https://datafiles.chinhphu.vn/x/b.pdf'], '1/2003/QH11');
  assert.equal(r2.ocr, true); assert.equal(r2.arts.length, 12);
  assert.equal(r2.thu.length, 1, 'đủ điều thì không tải tệp sau');
  const r3 = await docToanVanCu(ctx, ['https://datafiles.chinhphu.vn/x/b.pdf', 'https://datafiles.chinhphu.vn/x/c.txt'], '1/2003/QH11');
  assert.equal(r3.arts.length, 0); assert.deepEqual(r3.thu, ['b.pdf: không tải được', 'c.txt: không tải được']);
});

test('câu đời thường về thừa kế không di chúc được đổi sang thuật ngữ', async () => {
  const { queryVariants } = await import('../../src/retrieval/query');
  assert.ok(queryVariants('bố mẹ mất không để lại di chúc thì chia đất thế nào').some((v) => v.includes('thừa kế quyền sử dụng đất theo pháp luật')));
  assert.ok(queryVariants('mẹ mất không có di chúc').some((v) => v.includes('thừa kế theo pháp luật')));
});
