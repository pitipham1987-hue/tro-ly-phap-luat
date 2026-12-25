// Kiểm thử giao diện bằng Playwright _electron (nhóm B).
// CSDL dùng để chạy: biến môi trường TLPL_E2E_DB (gói seed thật trên runner; khi phát triển dùng CSDL giả dựng từ tests/fixtures).
// Ứng dụng: bản đóng gói nếu có TLPL_E2E_EXE, nếu không thì chạy từ dist/.
import { test, expect, _electron as electron, ElectronApplication, Page } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { unzipStore, zipStore } from '../../src/main/export';
import http from 'node:http';
import type { AddressInfo } from 'node:net';

const ROOT = path.resolve(__dirname, '../..');

// Ảnh chụp là bằng chứng phụ: máy khóa màn hình có thể làm screenshot treo.
// Không để việc chụp ảnh làm hỏng kiểm thử nội dung, nhưng ghi cảnh báo.
async function shot(p: Page, opts: Parameters<Page['screenshot']>[0]) {
  try { await p.screenshot({ timeout: 15000, animations: 'disabled', ...opts }); }
  catch (e) { console.warn(`[ảnh chụp bỏ qua] ${opts?.path}: ${(e as Error).message.split('\n')[0]}`); }
}

const SHOTS = path.join(ROOT, 'test-results', 'screenshots');
const DB_SRC = process.env.TLPL_E2E_DB || path.join(ROOT, 'tests/.build/fixture.sqlite');
fs.mkdirSync(SHOTS, { recursive: true });

// eslint-disable-next-line @typescript-eslint/no-var-requires
const initSqlJs = require(path.join(ROOT, 'node_modules/sql.js'));
let SQL: any;
function q(file: string, sql: string, params: any[] = []): any[] {
  const db = new SQL.Database(fs.readFileSync(file));
  const st = db.prepare(sql); st.bind(params); const out: any[] = [];
  while (st.step()) out.push(st.getAsObject());
  st.free(); db.close(); return out;
}

interface Run { app: ElectronApplication; page: Page; dir: string; errors: string[] }
// Máy chạy kiểm thử có thể đang khóa màn hình hoặc cửa sổ bị che: không để Chromium ngừng vẽ, nếu không ảnh chụp sẽ quá thời gian chờ.
const NO_THROTTLE = ['--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--disable-background-timer-throttling', '--disable-features=CalculateNativeWinOcclusion'];
async function launch(extraEnv: Record<string, string> = {}, dbFile = DB_SRC): Promise<Run> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tlpl-e2e-'));
  fs.copyFileSync(dbFile, path.join(dir, 'tro-ly-phap-luat.sqlite'));
  // Xuất Word/PDF ghi thẳng vào thư mục kiểm thử, không mở hộp thoại "Lưu thành".
  const env = { ...process.env, TLPL_USER_DATA: dir, TLPL_NO_AUTO_UPDATE: '1', TLPL_EXPORT_DIR: path.join(dir, 'xuat'), ...extraEnv } as Record<string, string>;
  const app = process.env.TLPL_E2E_EXE
    ? await electron.launch({ executablePath: process.env.TLPL_E2E_EXE, args: NO_THROTTLE, env })
    : await electron.launch({ args: [path.join(ROOT, 'dist/main.js'), ...NO_THROTTLE, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])], env });
  const page = await app.firstWindow();
  const errors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.waitForSelector('#view .welcome, #view .chat', { timeout: 30_000 });
  return { app, page, dir, errors };
}
const dbOf = (r: Run) => path.join(r.dir, 'tro-ly-phap-luat.sqlite');

async function ask(page: Page, question: string, scope: string) {
  await page.click('#btn-new');
  await page.selectOption('#scope', scope);
  await page.fill('#q', question);
  await page.click('#send');
  const box = page.locator('.msg.bot .body').last();
  await expect(box).toHaveAttribute('data-mode', /found|notfound/, { timeout: 60_000 });
  return box;
}

let r: Run;
test.beforeAll(async () => { SQL = await initSqlJs(); r = await launch(); });
test.afterAll(async () => { await r?.app.close(); });

test('B1 cửa sổ không trắng, không lỗi console đỏ', async () => {
  const { page } = r;
  await expect(page.locator('.sidebar')).toBeVisible();
  const txt = await page.locator('body').innerText();
  expect(txt.length).toBeGreaterThan(50);
  await expect(page.locator('#last-updated')).toContainText('Dữ liệu cập nhật lần cuối:');
  await expect(page.locator('body')).toContainText('Thông tin chỉ để tham khảo, không thay thế tư vấn pháp lý chính thức.');
  await expect(page.locator('#suggest button')).toHaveCount(4);
  expect(await page.locator('#suggest button small').allInnerTexts()).toEqual(expect.arrayContaining(['Dân sự', 'Hình sự']));
  await shot(page, { path: path.join(SHOTS, '01-man-hinh-chat.png') });
  expect(r.errors).toEqual([]);
});

test('B2 mọi màn hình mở được, nút điều hướng phản hồi', async () => {
  const { page } = r;
  const screens: [string, string][] = [['dashboard', '[data-kpi]'], ['cases', '#ctable'], ['laws', '#ltable'], ['cite', '#cite-text'], ['similar', '#sim-text'], ['docs', '#drop'], ['hoso', '#hs-create'], ['research', '#rs-q'], ['forms', '#fm-form'], ['runs', '#run-now'], ['settings', '#s-save'], ['about', '#app-version'], ['chat', '#q']];
  for (const [nav, sel] of screens) {
    await page.click(nav === 'chat' ? '#btn-new' : `[data-nav="${nav}"]`);
    await expect(page.locator(sel).first()).toBeVisible();
    await shot(page, { path: path.join(SHOTS, `02-${nav}.png`) });
  }
  await page.click('[data-nav="about"]');
  await expect(page.locator('#app-version')).toHaveText(/^\d+\.\d+\.\d+$/);
  expect(r.errors).toEqual([]);
});

for (const nhom of ['dan_su', 'hinh_su'] as const) {
  test(`B3 câu hỏi ${nhom === 'dan_su' ? 'dân sự' : 'hình sự'} có trong dữ liệu: đủ 3 phần, trích dẫn đúng`, async () => {
    const { page } = r;
    await page.click('#btn-new');
    const sug = page.locator(`#suggest button[data-scope="${nhom}"]`).first();
    const question = (await sug.getAttribute('data-q'))!;
    const box = await ask(page, question, nhom);
    await expect(box).toHaveAttribute('data-mode', 'found');
    for (const h of ['Căn cứ pháp luật', 'Vụ án tương tự', 'Kinh nghiệm xử lý']) await expect(box.locator('h4', { hasText: h })).toBeVisible();
    const caseCards = box.locator('[data-card="vu_an"]');
    expect(await caseCards.count()).toBeGreaterThan(0);
    for (const so of await caseCards.evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.soHieu))) {
      expect(q(dbOf(r), 'SELECT nhom FROM vu_an WHERE so_hieu=?', [so]).map((x) => x.nhom)).toContain(nhom);
    }
    for (const [so, dieu] of await box.locator('[data-card="luat"]').evaluateAll((els) => els.map((e) => [(e as HTMLElement).dataset.soHieu, (e as HTMLElement).dataset.dieu]))) {
      expect(q(dbOf(r), 'SELECT 1 FROM dieu_luat WHERE so_hieu_van_ban=? AND dieu=?', [so, dieu]).length).toBe(1);
    }
    expect(await box.locator('[data-card="kn"]').count()).toBeGreaterThan(0);
    await shot(page, { path: path.join(SHOTS, `03-tra-loi-${nhom}.png`) });

    // Bấm thẻ mở panel có link nguồn chính thức.
    await caseCards.first().click();
    await expect(page.locator('#panel')).toBeVisible();
    const href = await page.locator('#panel-body a[data-href], #panel-body a').first().getAttribute('data-href') || await page.locator('#panel-body a').first().getAttribute('href');
    expect(href).toMatch(/^https:\/\/(anle\.toaan\.gov\.vn|congbobanan\.toaan\.gov\.vn|vbpl\.vn|vanban\.chinhphu\.vn)\//);
    await shot(page, { path: path.join(SHOTS, `04-panel-${nhom}.png`) });
    await page.click('#panel-close');
    await expect(page.locator('#panel')).toBeHidden();
    expect(r.errors).toEqual([]);
  });
}

test('B4 phạm vi "Dân sự" + câu hỏi hình sự: không trả vụ án hình sự', async () => {
  const { page } = r;
  await page.click('#btn-new');
  const question = (await page.locator('#suggest button[data-scope="hinh_su"]').first().getAttribute('data-q'))!;
  const box = await ask(page, question, 'dan_su');
  const nhoms = await box.locator('[data-card="vu_an"]').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.nhom));
  expect(nhoms.filter((n) => n !== 'dan_su')).toEqual([]);
  await shot(page, { path: path.join(SHOTS, '05-pham-vi-dan-su.png') });
});

// Câu hỏi đời thường (không dùng thuật ngữ pháp lý) phải ra điều luật có thật trong kho, khớp chủ đề.
const DOI_THUONG: [string, RegExp][] = [
  ['hãy tư vấn tôi về việc bị lấp đường thoát nước chung 2 thửa đất', /thoát nước|liền kề/i],
  ['hàng xóm xây lấn sang đất nhà tôi', /ranh giới|liền kề|lấn/i],
  ['bố mẹ mất không để lại di chúc thì chia đất thế nào', /thừa kế/i],
];
test('B5b câu hỏi đời thường: ra điều luật đúng chủ đề, có trong kho', async () => {
  const { page } = r;
  for (const [cau, chuDe] of DOI_THUONG) {
    await page.click('#btn-new');
    const box = await ask(page, cau, 'tat_ca');
    await expect(box, cau).toHaveAttribute('data-mode', 'found');
    const laws = await box.locator('[data-card="luat"]').evaluateAll((els) => els.map((e) => [(e as HTMLElement).dataset.soHieu, (e as HTMLElement).dataset.dieu]));
    expect(laws.length, cau).toBeGreaterThan(0);
    const titles: string[] = [];
    for (const [so, dieu] of laws) {
      const row = q(dbOf(r), 'SELECT tieu_de, noi_dung FROM dieu_luat WHERE so_hieu_van_ban=? AND dieu=?', [so, dieu]);
      expect(row.length, `${so} ${dieu}`).toBeGreaterThan(0);
      titles.push(String(row[0].tieu_de) + ' ' + String(row[0].noi_dung).slice(0, 400));
    }
    expect(titles.some((t) => chuDe.test(t)), `${cau}: ${titles.map((t) => t.slice(0, 60)).join(' | ')}`).toBe(true);
  }
  expect(r.errors).toEqual([]);
});

test('B5 câu hỏi ngoài dữ liệu: trả lời "không tìm thấy"', async () => {
  const { page } = r;
  const box = await ask(page, 'Quy trình cấp phép phóng vệ tinh viễn thông địa tĩnh ra quỹ đạo', 'tat_ca');
  await expect(box).toHaveAttribute('data-mode', 'notfound');
  await expect(box).toContainText('Không tìm thấy căn cứ phù hợp trong kho dữ liệu.');
  await shot(page, { path: path.join(SHOTS, '06-khong-tim-thay.png') });
});

test('B6 kho vụ án: bộ lọc và tìm kiếm cho kết quả đúng', async () => {
  const { page } = r;
  await page.click('[data-nav="cases"]');
  const total = q(dbOf(r), 'SELECT COUNT(*) n FROM vu_an')[0].n;
  await expect(page.locator('#ctable tbody tr')).toHaveCount(Math.min(total, 200));
  const loai = q(dbOf(r), "SELECT loai_an, COUNT(*) n FROM vu_an WHERE loai_an<>'' GROUP BY loai_an ORDER BY n DESC LIMIT 1")[0];
  await page.selectOption('select[data-f="loai_an"]', loai.loai_an);
  await expect(page.locator('#ctable tbody tr')).toHaveCount(Math.min(loai.n, 200));
  await page.selectOption('select[data-f="loai_an"]', '');
  const one = q(dbOf(r), 'SELECT so_hieu FROM vu_an ORDER BY id LIMIT 1')[0].so_hieu;
  await page.fill('input[data-f="q"]', one);
  await expect(page.locator('#ctable tbody tr').first()).toContainText(one);
  await shot(page, { path: path.join(SHOTS, '07-kho-vu-an-loc.png') });
  await page.locator('#ctable tbody tr').first().click();
  await expect(page.locator('.detail')).toContainText(one);
  await page.click('[data-nav="laws"]');
  const dieu = q(dbOf(r), 'SELECT dieu, so_hieu_van_ban FROM dieu_luat ORDER BY id LIMIT 1')[0];
  await page.fill('#lq', dieu.so_hieu_van_ban);
  await expect(page.locator('#ltable tbody tr').first()).toContainText(dieu.so_hieu_van_ban);
  await shot(page, { path: path.join(SHOTS, '08-kho-dieu-luat.png') });
});

test('B7 dashboard: KPI và biểu đồ khớp SQLite', async () => {
  const { page } = r;
  await page.click('[data-nav="dashboard"]');
  const f = dbOf(r);
  const want: Record<string, number> = {
    tong_vu_an: q(f, 'SELECT COUNT(*) n FROM vu_an')[0].n,
    dan_su: q(f, "SELECT COUNT(*) n FROM vu_an WHERE nhom='dan_su'")[0].n,
    hinh_su: q(f, "SELECT COUNT(*) n FROM vu_an WHERE nhom='hinh_su'")[0].n,
    tong_dieu_luat: q(f, 'SELECT COUNT(*) n FROM dieu_luat')[0].n,
  };
  for (const [k, n] of Object.entries(want)) await expect(page.locator(`[data-kpi="${k}"] .v`)).toHaveText(String(n));
  for (const id of ['loai_an', 'cap_xet_xu', 'toa_an', 'nam', 'lan_cap_nhat']) await expect(page.locator(`[data-chart="${id}"]`)).toBeVisible();
  const chartSum = async (id: string) => (await page.locator(`[data-chart="${id}"] [data-n]`).evaluateAll((els) => els.map((e) => Number((e as HTMLElement).dataset.n)))).reduce((a, b) => a + b, 0);
  expect(await chartSum('loai_an')).toBe(want.tong_vu_an);
  expect(await chartSum('cap_xet_xu')).toBe(want.tong_vu_an);
  // Biểu đồ năm có cột "Chưa xác định" cho vụ án không bóc được năm, nên tổng bằng toàn bộ vụ án.
  const namRows = q(f, "SELECT COALESCE(CAST(nam AS TEXT),'Chưa xác định') k, COUNT(*) n FROM vu_an GROUP BY k");
  expect(await chartSum('nam')).toBe(namRows.reduce((a, x) => a + x.n, 0));
  expect(await chartSum('nam')).toBe(want.tong_vu_an);
  await shot(page, { path: path.join(SHOTS, '09-dashboard.png'), fullPage: true });
});

test('B8 chuyển sáng/tối', async () => {
  const { page } = r;
  const before = await page.evaluate(() => document.documentElement.dataset.theme || '');
  await page.click('#theme-toggle');
  const after = await page.evaluate(() => document.documentElement.dataset.theme || '');
  expect(after).not.toBe(before);
  await page.click('#btn-new');
  await shot(page, { path: path.join(SHOTS, `10-giao-dien-${after || 'mac-dinh'}.png`) });
  await page.click('#theme-toggle');
});

test('B9 ảnh chụp 1024×700 và 1920×1080', async () => {
  const { app, page } = r;
  for (const [w, h] of [[1024, 700], [1920, 1080]]) {
    await app.evaluate(({ BrowserWindow }, [w, h]) => { const win = BrowserWindow.getAllWindows().find((x) => x.isVisible())!; win.unmaximize(); win.setContentSize(w, h); }, [w, h]);
    await page.waitForTimeout(400);
    const vw = await page.evaluate(() => [window.innerWidth, window.innerHeight]);
    // Khi màn hình máy kiểm thử tắt/khóa, Windows thu nhỏ vùng hiển thị nên cửa sổ không lên đủ cỡ.
    // Lúc đó kiểm ở cỡ lớn nhất màn hình cho phép và ghi cảnh báo, thay vì báo lỗi giao diện.
    const work = await app.evaluate(({ screen }) => screen.getPrimaryDisplay().workAreaSize.width);
    if (w > work) console.warn(`[B9] màn hình chỉ rộng ${work}px, kiểm ở ${vw[0]}px thay vì ${w}px`);
    else expect(vw[0]).toBeGreaterThanOrEqual(w - 2);
    await expect(page.locator('#panel')).toBeHidden();
    for (const nav of ['chat', 'dashboard', 'cases']) {
      await page.click(nav === 'chat' ? '#btn-new' : `[data-nav="${nav}"]`);
      await page.waitForTimeout(200);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
      expect(overflow, `tràn ngang ở ${nav} ${w}x${h}`).toBe(false);
      await shot(page, { path: path.join(SHOTS, `11-${w}x${h}-${nav}.png`) });
    }
  }
  expect(r.errors).toEqual([]);
});

test('B10 khởi chạy offline vẫn chat và tra cứu được', async () => {
  const off = await launch({ TLPL_OFFLINE: '1' });
  try {
    const question = (await off.page.locator('#suggest button').first().getAttribute('data-q'))!;
    const box = await ask(off.page, question, 'tat_ca');
    await expect(box).toHaveAttribute('data-mode', 'found');
    await off.page.click('[data-nav="cases"]');
    expect(await off.page.locator('#ctable tbody tr').count()).toBeGreaterThan(0);
    // Nút "Cập nhật dữ liệu" luôn hiện trên thanh trên cùng, ở mọi màn hình.
    for (const v of ['dashboard', 'laws', 'settings', 'cases']) {
      await off.page.click(`[data-nav="${v}"]`);
      await expect(off.page.locator('#btn-update')).toBeVisible();
    }
    await off.page.click('#btn-update');
    await expect(off.page.locator('#ingest-badge')).toContainText(/Không có mạng/, { timeout: 20_000 });
    await expect(off.page.locator('#btn-update')).toHaveAttribute('data-state', 'idle');
    await expect(off.page.locator('#btn-update')).toBeEnabled();
    await off.page.click('[data-nav="runs"]');
    await off.page.click('#run-now');
    await expect(off.page.locator('#view')).toContainText(/Bỏ qua|ngoại tuyến|mất mạng/i, { timeout: 20_000 });
    await shot(off.page, { path: path.join(SHOTS, '12-offline.png') });
    expect(off.errors).toEqual([]);
  } finally { await off.app.close(); }
});

/* ===================== Giai đoạn 1 (bản 1.3.0) ===================== */

/** Hỏi tiếp trong cuộc trò chuyện đang mở (không bấm "Cuộc trò chuyện mới"). */
async function askHere(page: Page, question: string) {
  const n = await page.locator('.msg.bot .body').count();
  await page.fill('#q', question);
  await page.click('#send');
  await expect(page.locator('.msg.bot .body')).toHaveCount(n + 1, { timeout: 30_000 });
  const box = page.locator('.msg.bot .body').last();
  await expect(box).toHaveAttribute('data-mode', /found|notfound/, { timeout: 60_000 });
  return box;
}
/** CSDL được ghi xuống đĩa sau một nhịp ngắn: đọc lại cho tới khi có kết quả mong muốn. */
const poll = <T>(fn: () => T) => expect.poll(fn, { timeout: 10_000, intervals: [300, 500, 1000] });

test('B11 hỏi tiếp theo ngữ cảnh: hiện "Đang hiểu", bấm "Hỏi riêng câu này" thì bỏ ngữ cảnh', async () => {
  const { page } = r;
  await page.click('#btn-new');
  const question = (await page.locator('#suggest button[data-scope="dan_su"]').first().getAttribute('data-q'))!;
  const first = await ask(page, question, 'tat_ca');
  await expect(first.locator('[data-dang-hieu]')).toHaveCount(0);
  const box = await askHere(page, 'Nếu họ không đồng ý thì khởi kiện ở đâu?');
  await expect(box.locator('[data-dang-hieu]')).toBeVisible();
  await expect(box.locator('[data-dang-hieu]')).toContainText('Đang hiểu:');
  await expect(box.locator('[data-dang-hieu]')).toContainText('— về:');
  await poll(() => JSON.parse(q(dbOf(r), "SELECT du_lieu FROM tin_nhan WHERE vai_tro='tro_ly' ORDER BY id DESC LIMIT 1")[0]?.du_lieu || '{}').dang_hieu || '').toContain('về:');
  await shot(page, { path: path.join(SHOTS, '13-hoi-tiep.png') });
  const n = await page.locator('.msg.bot .body').count();
  await box.locator('[data-hoi-rieng]').click();
  await expect(page.locator('.msg.bot .body')).toHaveCount(n + 1, { timeout: 30_000 });
  const alone = page.locator('.msg.bot .body').last();
  await expect(alone).toHaveAttribute('data-mode', /found|notfound/, { timeout: 60_000 });
  await expect(alone.locator('[data-dang-hieu]')).toHaveCount(0);
  expect(r.errors).toEqual([]);
});

test('B12 thẻ hiệu lực: huy hiệu đúng tình trạng trong kho; văn bản hết hiệu lực chỉ ra văn bản thay thế và mở được', async () => {
  // Thẻ trên câu trả lời khớp tình trạng trong kho.
  const { page } = r;
  await page.click('#btn-new');
  const question = (await page.locator('#suggest button[data-scope="dan_su"]').first().getAttribute('data-q'))!;
  const box = await ask(page, question, 'dan_su');
  const cards = await box.locator('[data-card="luat"]').evaluateAll((els) => els.map((e) => [(e as HTMLElement).dataset.soHieu, e.querySelector('[data-hl]')?.getAttribute('data-hl') || '']));
  expect(cards.length).toBeGreaterThan(0);
  for (const [so, hl] of cards) {
    expect(hl, `${so} có huy hiệu`).toMatch(/^(con|sua_doi|het|chua_co|chua_ro)$/);
    const tt = String(q(dbOf(r), "SELECT tinh_trang_hieu_luc t FROM van_ban WHERE so_hieu_chuan=lower(?) AND tinh_trang_hieu_luc<>'' LIMIT 1", [so])[0]?.t || '').toLowerCase();
    if (/^còn hiệu lực/.test(tt)) expect(['con', 'sua_doi'], `${so}: ${tt}`).toContain(hl);
    if (/hết hiệu lực toàn bộ/.test(tt)) expect(hl, `${so}: ${tt}`).toBe('het');
    if (/một phần/.test(tt)) expect(hl, `${so}: ${tt}`).toBe('sua_doi');
  }
  await expect(box.locator('[data-kiem-tra]')).toBeVisible();
  const [khop, tong] = (await box.locator('[data-kiem-tra]').getAttribute('data-kiem-tra'))!.split('/').map(Number);
  expect(khop).toBe(tong);

  // Bản sao CSDL có thêm 2 văn bản KIỂM THỬ: văn bản mới ghi rõ văn bản cũ hết hiệu lực.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tlpl-hl-'));
  const f = path.join(dir, 'db.sqlite');
  const d = new SQL.Database(fs.readFileSync(DB_SRC));
  const now = '2026-12-16T00:00:00.000Z';
  d.run(`INSERT INTO van_ban (so_hieu, so_hieu_chuan, ten, loai, co_quan, ngay_ban_hanh, ngay_hieu_luc, tinh_trang_hieu_luc, nguon, nguon_url, noi_dung_trich, truong_thieu, ngay_thu_thap, ngay_cap_nhat)
    VALUES ('1/2098/QH98','1/2098/qh98','Luật Kiểm thử hiệu lực','Luật','Quốc hội','2098-01-01','2098-07-01','Hết hiệu lực toàn bộ','vbpl','https://vbpl.vn/van-ban/chi-tiet/luat-kiem-thu-1','','[]',?,?),
    ('2/2099/QH99','2/2099/qh99','Luật Kiểm thử hiệu lực','Luật','Quốc hội','2099-01-01','2099-01-01','Còn hiệu lực','vbpl','https://vbpl.vn/van-ban/chi-tiet/luat-kiem-thu-2','','[]',?,?)`, [now, now, now, now]);
  d.run(`INSERT INTO dieu_luat (so_hieu_van_ban, dieu, khoan, tieu_de, noi_dung, nguon, nguon_url, ngay_thu_thap, ngay_cap_nhat) VALUES
    ('1/2098/QH98','Điều 7','','Quyền khai thác giếng nước KIỂMTHỬHL','Người sử dụng đất có quyền khai thác giếng nước KIỂMTHỬHL trong thửa đất của mình.','vbpl','https://vbpl.vn/van-ban/chi-tiet/luat-kiem-thu-1',?,?),
    ('2/2099/QH99','Điều 99','','Hiệu lực thi hành','Luật này có hiệu lực thi hành từ ngày 01 tháng 01 năm 2099. Luật Kiểm thử hiệu lực số 1/2098/QH98 hết hiệu lực kể từ ngày Luật này có hiệu lực thi hành.','vbpl','https://vbpl.vn/van-ban/chi-tiet/luat-kiem-thu-2',?,?)`, [now, now, now, now]);
  fs.writeFileSync(f, Buffer.from(d.export())); d.close();
  const hl = await launch({}, f);
  try {
    await hl.page.click('[data-nav="laws"]');
    await hl.page.fill('#lq', '1/2098/QH98');
    const row = hl.page.locator('#ltable tbody tr', { hasText: 'Điều 7' });
    await expect(row.locator('[data-hl="het"]')).toContainText('Hết hiệu lực, thay bằng 2/2099/QH99');
    await row.click();
    await expect(hl.page.locator('#panel-body')).toContainText('Văn bản thay thế');
    await expect(hl.page.locator('#panel-body')).toContainText('Điều 99. Hiệu lực thi hành');
    await shot(hl.page, { path: path.join(SHOTS, '14-the-hieu-luc.png') });
    await hl.page.locator('#panel-body [data-open-vb="2/2099/QH99"]').click();
    await expect(hl.page.locator('#lq')).toHaveValue('2/2099/QH99');
    await expect(hl.page.locator('#ltable tbody tr').first()).toContainText('2/2099/QH99');
    await expect(hl.page.locator('#ltable tbody tr').first().locator('[data-hl]')).toHaveAttribute('data-hl', 'con');
    expect(hl.errors).toEqual([]);
  } finally { await hl.app.close(); }
});

test('B13 kiểm tra trích dẫn: Khớp, Không khớp nội dung, Không tìm thấy', async () => {
  const { page } = r;
  const f = dbOf(r);
  // Điều luật thật trong kho (không phải bản OCR), có câu đủ dài để làm "ý" của đoạn văn.
  const rows = q(f, `SELECT d.so_hieu_van_ban so, d.dieu, d.noi_dung nd, v.ten FROM dieu_luat d JOIN van_ban v ON v.so_hieu_chuan=lower(d.so_hieu_van_ban) AND v.nguon=d.nguon
    WHERE length(d.noi_dung) BETWEEN 60 AND 2500 AND d.noi_dung NOT LIKE '%[Bản nhận dạng chữ%' AND d.khoan='' AND v.ten<>'' AND v.ten NOT LIKE '%,%' ORDER BY (v.ten LIKE 'Bộ luật%' OR v.ten LIKE 'Luật%') DESC, d.id LIMIT 400`);
  const sentence = (nd: string) => (String(nd).replace(/\s+/g, ' ').match(/[^.;:]{40,240}[.;]/u)?.[0] || '').replace(/^\s*(\d+\.|[a-zđ]\))\s*/u, '').replace(/[.;]$/, '').trim();
  const a = rows.find((x) => sentence(x.nd).split(' ').length >= 8)!;
  const b = rows.find((x) => x.so !== a.so && sentence(x.nd).split(' ').length >= 8 && !/hiệu lực|thi hành/i.test(x.nd))!;
  expect(a, 'có điều luật mẫu').toBeTruthy(); expect(b, 'có điều luật khác văn bản').toBeTruthy();
  const cite = (x: any) => `${x.dieu} ${x.ten}${String(x.ten).includes(x.so) ? "" : " số " + x.so}`;
  const text = [
    `Căn cứ ${cite(a)}, ${sentence(a.nd)}.`,
    `Theo ${cite(a)}, ${sentence(b.nd)}.`,
    `Theo Điều 9999 ${a.ten} số ${a.so} thì việc này đã được quy định rõ.`,
  ].join('\n');
  await page.click('[data-nav="cite"]');
  await page.fill('#cite-text', text);
  await page.click('#cite-run');
  await expect(page.locator('#cite-table tbody tr')).toHaveCount(3, { timeout: 30_000 });
  const res = await page.locator('#cite-table tbody tr').evaluateAll((els) => els.map((e) => [(e as HTMLElement).dataset.muc, e.textContent?.replace(/\s+/g, ' ').slice(0, 160)]));
  console.log('[B13]', JSON.stringify(res));
  expect(res.map((x) => x[0])).toEqual(['khop', 'khong_khop', 'khong_tim_thay']);
  await expect(page.locator('#cite-table tbody tr').first().locator('[data-hl]')).toBeVisible();
  await shot(page, { path: path.join(SHOTS, '15-kiem-tra-trich-dan.png') });
  expect(r.errors).toEqual([]);
});

test('B14 xuất Word/PDF: một câu trả lời và cả hội thoại', async () => {
  const { page } = r;
  const out = path.join(r.dir, 'xuat');
  await page.click('#btn-new');
  const question = (await page.locator('#suggest button[data-scope="dan_su"]').first().getAttribute('data-q'))!;
  const box = await ask(page, question, 'tat_ca');
  await box.locator('[data-export="docx"]').click();
  await expect(box.locator('.ans-msg')).toContainText('Đã lưu', { timeout: 20_000 });
  const docx = (await box.locator('.ans-msg').getAttribute('data-file'))!;
  expect(path.dirname(docx)).toBe(out);
  const files = unzipStore(fs.readFileSync(docx));
  const xml = files.get('word/document.xml')!.toString('utf8');
  for (const t of [question.replace(/&/g, '&amp;'), 'Căn cứ pháp luật', 'Vụ án tương tự', 'Kinh nghiệm xử lý', 'Bảng trích dẫn', 'chỉ để tham khảo', 'Dữ liệu cập nhật lần cuối']) expect(xml, t).toContain(t);
  await box.locator('[data-export="pdf"]').click();
  await expect(box.locator('.ans-msg')).toContainText('.pdf', { timeout: 30_000 });
  const pdf = (await box.locator('.ans-msg').getAttribute('data-file'))!;
  const buf = fs.readFileSync(pdf);
  expect(buf.subarray(0, 5).toString()).toBe('%PDF-');
  expect(buf.length).toBeGreaterThan(5000);
  // Cả hội thoại: 2 câu hỏi trong cùng một tệp.
  await askHere(page, 'Thời hiệu khởi kiện là bao lâu?');
  await page.locator('[data-export-conv="docx"]').click();
  await expect(page.locator('#conv-msg')).toContainText('Đã lưu', { timeout: 20_000 });
  const convFile = (await page.locator('#conv-msg').textContent())!.replace(/^Đã lưu:\s*/, '').trim();
  const cx = unzipStore(fs.readFileSync(convFile)).get('word/document.xml')!.toString('utf8');
  expect(cx).toContain('Câu hỏi 1:'); expect(cx).toContain('Câu hỏi 2:'); expect(cx).toContain('Thời hiệu khởi kiện là bao lâu?');
  await shot(page, { path: path.join(SHOTS, '16-xuat-bao-cao.png') });
  expect(r.errors).toEqual([]);
});

test('B15 phản hồi 👍/👎: lưu trên máy, Tổng quan hiện tỉ lệ theo tuần, xuất được câu bị 👎', async () => {
  const { page } = r;
  await page.click('#btn-new');
  const question = (await page.locator('#suggest button').last().getAttribute('data-q'))!;
  const box = await ask(page, question, 'tat_ca');
  const id = Number(await box.locator('.ans-actions').getAttribute('data-tin-nhan'));
  expect(id).toBeGreaterThan(0);
  await box.locator('[data-fb="-1"]').click();
  await expect(box.locator('.fb-reasons')).toBeVisible();
  await box.locator('[data-ly-do="Sai điều luật"]').click();
  await poll(() => q(dbOf(r), 'SELECT danh_gia, ly_do FROM phan_hoi WHERE tin_nhan_id=?', [id])[0]).toEqual({ danh_gia: -1, ly_do: 'Sai điều luật' });
  await box.locator('[data-fb="1"]').click();
  await poll(() => q(dbOf(r), 'SELECT danh_gia FROM phan_hoi WHERE tin_nhan_id=?', [id])[0]?.danh_gia).toBe(1);
  await box.locator('[data-fb="-1"]').click();
  await box.locator('[data-ly-do="Thiếu căn cứ"]').click();
  await poll(() => q(dbOf(r), 'SELECT danh_gia FROM phan_hoi WHERE tin_nhan_id=?', [id])[0]?.danh_gia).toBe(-1);
  // Mở lại cuộc trò chuyện: đánh giá vẫn còn. Cửa sổ nhỏ nhất (1024×700, màn hình 1366×768): danh sách lịch sử vẫn đủ chỗ bấm.
  const size = await r.app.evaluate(({ BrowserWindow }) => { const w = BrowserWindow.getAllWindows().find((x) => x.isVisible())!; const s = w.getSize(); w.setSize(1024, 700); return s; });
  await expect.poll(async () => (await page.locator('#history').boundingBox())?.height || 0).toBeGreaterThanOrEqual(140);
  await page.locator('#history button.open').first().click();
  await r.app.evaluate(({ BrowserWindow }, s) => { BrowserWindow.getAllWindows().find((x) => x.isVisible())!.setSize(s[0], s[1]); }, size);
  await expect(page.locator('.msg.bot .body').last().locator('[data-fb="-1"]')).toHaveClass(/on/);
  // Tổng quan: số câu trả lời, số 👎 tuần này khớp CSDL.
  await page.click('[data-nav="dashboard"]');
  await expect(page.locator('[data-quality]')).toBeVisible();
  const want = q(dbOf(r), "SELECT COUNT(*) n FROM phan_hoi WHERE danh_gia=-1")[0].n;
  const shown = await page.locator('#quality-table tbody tr td[data-kt]').evaluateAll((els) => els.reduce((s, e) => s + Number((e as HTMLElement).dataset.kt), 0));
  expect(shown).toBe(want);
  await shot(page, { path: path.join(SHOTS, '17-chat-luong.png') });
  await page.click('#export-disliked');
  await expect(page.locator('#q-msg')).toContainText('Đã lưu', { timeout: 20_000 });
  const file = (await page.locator('#q-msg').textContent())!.replace(/^Đã lưu:\s*/, '').trim();
  const j = JSON.parse(fs.readFileSync(file, 'utf8'));
  expect(j.so_cau).toBe(want);
  expect(j.cau_hoi.some((x: any) => x.cau_hoi === question && x.ly_do.includes('Thiếu căn cứ'))).toBe(true);
  expect(r.errors).toEqual([]);
});

test('B16 lĩnh vực mới trong bộ lọc; không tìm thấy thì gợi ý cách hỏi khác bấm được', async () => {
  const { page } = r;
  await page.click('#btn-new');
  const opts = await page.locator('#scope option').allInnerTexts();
  expect(opts).toEqual(['Tất cả', 'Dân sự', 'Hình sự', 'Lao động', 'Hôn nhân và gia đình', 'Đất đai', 'Hành chính']);
  // Phạm vi Lao động: điều luật (không phải "gần đúng") đều thuộc văn bản về lao động.
  const lao = await ask(page, 'Bị công ty đuổi việc không báo trước thì được bồi thường gì?', 'lao_dong');
  for (const so of await lao.locator('[data-card="luat"]:not([data-gan-dung])').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.soHieu))) {
    const ten = String(q(dbOf(r), 'SELECT ten FROM van_ban WHERE so_hieu_chuan=lower(?) LIMIT 1', [so])[0]?.ten || '');
    expect(ten, String(so)).toMatch(/lao động|bảo hiểm xã hội|tiền lương/i);
  }
  // Câu không có căn cứ trong phạm vi Hành chính: báo không tìm thấy, có gợi ý hỏi lại, bấm gợi ý thì hỏi câu đó.
  const nf = await ask(page, 'Tranh chấp nhà xây trên đất của người khác giải quyết thế nào', 'hanh_chinh');
  if ((await nf.getAttribute('data-mode')) === 'notfound') {
    await expect(nf.locator('[data-goi-y] [data-reask]').first()).toBeVisible();
    const g = (await nf.locator('[data-goi-y] [data-reask]').first().getAttribute('data-reask'))!;
    for (const so of await nf.locator('[data-card="luat"]').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.ganDung))) expect(so).toBe('1');
    await shot(page, { path: path.join(SHOTS, '18-goi-y-hoi-lai.png') });
    const n = await page.locator('.msg.user').count();
    await nf.locator('[data-goi-y] [data-reask]').first().click();
    await expect(page.locator('.msg.user')).toHaveCount(n + 1);
    await expect(page.locator('.msg.user').last()).toContainText(g);
    await expect(page.locator('.msg.bot .body').last()).toHaveAttribute('data-mode', /found|notfound/, { timeout: 60_000 });
  } else console.warn('[B16] câu "nhà xây trên đất" có căn cứ trong phạm vi Hành chính; bỏ qua phần gợi ý hỏi lại');
  expect(r.errors).toEqual([]);
});

/* ================= Giai đoạn 2 (bản 1.4.0) ================= */

test('B17 đồ thị pháp lý: thẻ Liên kết của điều luật khớp bảng lien_ket, mở được vụ án liên kết', async () => {
  const { page } = r;
  // Bảng liên kết được dựng khi khởi động và ghi xuống đĩa sau một nhịp ngắn.
  await poll(() => Number(q(dbOf(r), "SELECT COUNT(*) n FROM lien_ket WHERE tu_loai='vu_an' AND den_loai='dieu_luat'")[0].n) > 0).toBe(true);
  // Điều luật có nhiều vụ án liên kết nhất (theo SQLite).
  const top = q(dbOf(r), `SELECT d.id, d.dieu, d.so_hieu_van_ban AS so, COUNT(DISTINCT l.tu) AS n FROM lien_ket l JOIN dieu_luat d ON d.id=CAST(l.den AS INTEGER)
    WHERE l.den_loai='dieu_luat' AND l.tu_loai='vu_an' GROUP BY d.id ORDER BY n DESC LIMIT 1`)[0];
  expect(top, 'kho phải có ít nhất một liên kết vụ án -> điều luật').toBeTruthy();
  console.log(`[B17] ${top.dieu} ${top.so}: ${top.n} vụ án liên kết; tổng liên kết theo loại: ${JSON.stringify(q(dbOf(r), 'SELECT loai, COUNT(*) n FROM lien_ket GROUP BY loai'))}`);
  await page.click('[data-nav="laws"]');
  await page.fill('#lq', top.so);
  const row = page.locator(`#ltable tr.click[data-id="${top.id}"]`);
  await expect(row).toBeVisible({ timeout: 15_000 });
  await expect(row.locator('[data-so-vu-an]')).toHaveAttribute('data-so-vu-an', String(top.n));
  await row.locator('td').first().click();
  await expect(page.locator('#panel')).toBeVisible();
  await page.locator('#panel [data-ptab="lk"]').click();
  const pane = page.locator('#panel [data-pane="lk"]');
  await expect(pane.locator('[data-lk-case]').first()).toBeVisible({ timeout: 15_000 });
  await expect(pane.locator('[data-lk-case]')).toHaveCount(Number(top.n));
  await expect(pane.locator('svg.graph')).toBeVisible();
  // Mỗi vụ án hiện trong thẻ đều có liên kết tới điều này trong SQLite.
  const ids = await pane.locator('[data-lk-case]').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.lkCase));
  for (const id of ids) expect(q(dbOf(r), "SELECT 1 FROM lien_ket WHERE tu_loai='vu_an' AND tu=? AND den_loai='dieu_luat' AND den=?", [String(id), String(top.id)]).length).toBe(1);
  await shot(page, { path: path.join(SHOTS, '19-do-thi-lien-ket.png') });
  const so = String(q(dbOf(r), 'SELECT so_hieu FROM vu_an WHERE id=?', [Number(ids[0])])[0].so_hieu);
  await pane.locator('[data-lk-case]').first().click();
  await expect(page.locator('#panel-body h3').first()).toHaveText(so);
  // Vụ án mở ra cũng có thẻ Liên kết, trong đó có lại điều luật ban đầu.
  await page.locator('#panel [data-ptab="lk"]').click();
  await expect(page.locator(`#panel [data-pane="lk"] [data-lk-law="${top.id}"]`)).toBeVisible({ timeout: 15_000 });
  await page.click('#panel-close');
  expect(r.errors).toEqual([]);
});

test('B18 vụ án tương tự: tối đa 5 vụ + vụ ngược chiều, đếm kết quả, ghi rõ mẫu nhỏ; mở từ câu trả lời chat', async () => {
  const { page } = r;
  const tong = Number(q(dbOf(r), 'SELECT COUNT(*) n FROM vu_an')[0].n);
  const c = q(dbOf(r), "SELECT id, ten, tom_tat FROM vu_an WHERE nhom='dan_su' AND length(ten)>10 ORDER BY length(tom_tat) DESC LIMIT 1")[0];
  const moTa = `${c.ten}. ${String(c.tom_tat || '').slice(0, 300)}`;
  await page.click('[data-nav="similar"]');
  await page.fill('#sim-text', moTa);
  await page.click('#sim-run');
  await expect(page.locator('#sim-result')).toHaveAttribute('data-done', '1', { timeout: 60_000 });
  await expect(page.locator('#sim-result [data-mau]')).toContainText(`Mẫu ${tong} vụ án`);
  await expect(page.locator('#sim-result [data-mau]')).toContainText('không đại diện cho toàn quốc');
  const cards = page.locator('#sim-result [data-sim-card]');
  const n = await cards.count();
  expect(n).toBeGreaterThan(0);
  const ngoai = await page.locator('#sim-result [data-sim-card][data-ngoai-top]').count();
  expect(n - ngoai).toBeLessThanOrEqual(5); expect(ngoai).toBeLessThanOrEqual(1);
  const tk = await page.locator('#sim-result [data-tk-n]').evaluateAll((els) => els.reduce((a, e) => a + Number((e as HTMLElement).dataset.tkN), 0));
  expect(tk).toBe(n - ngoai);
  const note = (await page.locator('#sim-result [data-nguoc-note]').textContent()) || '';
  if (/vụ ngược chiều/.test(note) && !/không có/i.test(note)) expect(await page.locator('#sim-result [data-nguoc]').count()).toBeGreaterThan(0);
  console.log(`[B18] ${n} thẻ (${ngoai} thêm ngoài 5 vụ), ghi chú: ${note}`);
  await shot(page, { path: path.join(SHOTS, '20-vu-an-tuong-tu.png') });
  await cards.first().click();
  await expect(page.locator('#panel')).toBeVisible();
  await page.click('#panel-close');
  // Từ câu trả lời chat
  const question = (await (async () => { await page.click('#btn-new'); return page.locator('#suggest button[data-scope="dan_su"]').first().getAttribute('data-q'); })())!;
  const box = await ask(page, question, 'dan_su');
  if ((await box.getAttribute('data-mode')) === 'found') {
    await box.locator('[data-sim-from]').click();
    await expect(page.locator('#sim-text')).toHaveValue(question);
    await expect(page.locator('#sim-result')).toHaveAttribute('data-done', '1', { timeout: 60_000 });
    await expect(page.locator('#sim-scope')).toHaveValue('dan_su');
  }
  expect(r.errors).toEqual([]);
});

const BAN_AN_KT = ['TÒA ÁN NHÂN DÂN HUYỆN KIỂM THỬ', 'Bản án số: 77/2099/DS-ST', 'Ngày 15 tháng 3 năm 2099', 'NỘI DUNG VỤ ÁN:',
  'Ngày 02/01/2099, nguyên đơn khởi kiện yêu cầu bị đơn trả lại khoản tiền vay KIỂM THỬ. Tháng 6/2098 hai bên đã hòa giải nhưng không thành.',
  'NHẬN ĐỊNH CỦA TÒA ÁN:', 'Xét thấy yêu cầu của nguyên đơn là có căn cứ theo Điều 463 Bộ luật Dân sự năm 2015 về hợp đồng vay tài sản.',
  'QUYẾT ĐỊNH:', 'Căn cứ Điều 463 Bộ luật Dân sự năm 2015;', 'Chấp nhận yêu cầu khởi kiện của nguyên đơn. Buộc bị đơn trả cho nguyên đơn số tiền vay.'];

test('B19 phân tích tài liệu: PDF và Word, tóm tắt, dòng thời gian, trích dẫn có hiệu lực, vụ tương tự; tệp .doc báo lỗi rõ', async () => {
  const { page } = r;
  await page.click('[data-nav="docs"]');
  await expect(page.locator('#drop')).toContainText('không gửi đi đâu');
  // Word .docx dựng ngay trong kiểm thử
  const xml = `<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${BAN_AN_KT.map((p) => `<w:p><w:r><w:t xml:space="preserve">${p}</w:t></w:r></w:p>`).join('')}</w:body></w:document>`;
  const docx = path.join(r.dir, 'ban-an-kiem-thu.docx');
  fs.writeFileSync(docx, zipStore([['word/document.xml', Buffer.from(xml, 'utf8')]]));
  const before = Number(q(dbOf(r), 'SELECT COUNT(*) n FROM tai_lieu')[0].n);
  await page.setInputFiles('#doc-file', docx);
  await expect(page.locator('#doc-msg')).toHaveAttribute('data-state', 'done', { timeout: 60_000 });
  const res = page.locator('#doc-result');
  await expect(res.locator('h3').first()).toHaveText('ban-an-kiem-thu.docx');
  await expect(res.locator('[data-doc-sec="tom_tat"] .quote').first()).toBeVisible();
  expect(await res.locator('#doc-timeline tr[data-ngay]').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.ngay))).toEqual(['2098-06-00', '2099-01-02', '2099-03-15']);
  const cite = res.locator('#doc-cite tbody tr');
  expect(await cite.count()).toBeGreaterThan(0);
  await expect(res.locator('[data-doc-sec="vu_an"] [data-mau]')).toContainText('không đại diện cho toàn quốc');
  await poll(() => Number(q(dbOf(r), 'SELECT COUNT(*) n FROM tai_lieu')[0].n)).toBe(before + 1);
  await shot(page, { path: path.join(SHOTS, '21-phan-tich-tai-lieu.png') });
  // Ghim tài liệu vào hồ sơ mới
  await res.locator('.pin [data-pin-open]').click();
  await res.locator('.pin [data-pin-select]').selectOption('__new');
  await res.locator('.pin [data-pin-new]').fill('Hồ sơ KIỂM THỬ B19');
  await res.locator('.pin [data-pin-save]').click();
  await expect(res.locator('.pin .pin-state')).toContainText('Hồ sơ KIỂM THỬ B19');
  await poll(() => q(dbOf(r), "SELECT COUNT(*) n FROM ho_so_muc m JOIN ho_so h ON h.id=m.ho_so_id WHERE h.ten='Hồ sơ KIỂM THỬ B19' AND m.loai='tai_lieu'")[0].n).toBe(1);
  // PDF có lớp chữ (bản án giả trong bộ kiểm thử)
  await page.setInputFiles('#doc-file', path.join(ROOT, 'tests/fixtures/banan-900001.pdf'));
  await expect(page.locator('#doc-msg')).toHaveAttribute('data-state', 'done', { timeout: 60_000 });
  await expect(res.locator('h3').first()).toHaveText('banan-900001.pdf');
  await expect(page.locator('#doc-list [data-doc-row]')).toHaveCount(before + 2);
  // Tệp Word 97-2003 (.doc): báo lỗi, không treo
  const doc = path.join(r.dir, 'cu.doc'); fs.writeFileSync(doc, Buffer.concat([Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]), Buffer.alloc(600)]));
  await page.setInputFiles('#doc-file', doc);
  await expect(page.locator('#doc-msg')).toHaveAttribute('data-state', 'error', { timeout: 30_000 });
  await expect(page.locator('#doc-msg')).toContainText('.docx');
  expect(r.errors).toEqual([]);
});

test('B20 hồ sơ vụ việc: tạo, ghim điều luật và hội thoại, ghi chú, xuất Word gom đủ, xóa', async () => {
  const { page } = r;
  // Một cuộc trò chuyện để ghim
  await page.click('#btn-new');
  const question = (await page.locator('#suggest button[data-scope="dan_su"]').first().getAttribute('data-q'))!;
  await ask(page, question, 'tat_ca');
  await page.locator('.conv-bar .pin [data-pin-open]').click();
  await page.locator('.conv-bar .pin [data-pin-select]').selectOption('__new');
  await page.locator('.conv-bar .pin [data-pin-new]').fill('Hồ sơ KIỂM THỬ B20');
  await page.locator('.conv-bar .pin [data-pin-save]').click();
  await expect(page.locator('.conv-bar .pin .pin-state')).toContainText('Hồ sơ KIỂM THỬ B20');
  const hsId = Number(await page.locator('.conv-bar .pin .pin-state').getAttribute('data-pinned'));
  // Ghim một điều luật từ Kho điều luật
  const law = q(dbOf(r), 'SELECT id, dieu, so_hieu_van_ban AS so FROM dieu_luat ORDER BY id LIMIT 1')[0];
  await page.click('[data-nav="laws"]');
  await page.fill('#lq', law.so);
  await page.locator(`#ltable tr.click[data-id="${law.id}"] td`).first().click();
  await page.locator('#panel .pin [data-pin-open]').click();
  await page.locator('#panel .pin [data-pin-select]').selectOption(String(hsId));
  await page.locator('#panel .pin [data-pin-save]').click();
  await expect(page.locator('#panel .pin .pin-state')).toContainText('Đã ghim vào «Hồ sơ KIỂM THỬ B20»');
  // Ghim lần nữa: không trùng
  await page.locator('#panel .pin [data-pin-open]').click();
  await page.locator('#panel .pin [data-pin-select]').selectOption(String(hsId));
  await page.locator('#panel .pin [data-pin-save]').click();
  await expect(page.locator('#panel .pin .pin-state')).toContainText('Đã có sẵn trong');
  await page.click('#panel-close');
  // Mở hồ sơ, thêm ghi chú
  await page.click('[data-nav="hoso"]');
  await page.locator(`#hs-list [data-hs-id="${hsId}"]`).click();
  await expect(page.locator('#hs-title')).toHaveText('Hồ sơ KIỂM THỬ B20');
  await page.fill('#hs-note', 'Hạn nộp chứng cứ KIỂM THỬ 20/02/2099');
  await page.click('#hs-note-add');
  await expect(page.locator('[data-hs-sec="ghi_chu"] .note-text')).toHaveText('Hạn nộp chứng cứ KIỂM THỬ 20/02/2099');
  await expect(page.locator('[data-hs-sec="dieu_luat"] [data-lk-law]')).toHaveCount(1);
  await expect(page.locator('[data-hs-sec="hoi_thoai"] [data-hs-conv]')).toHaveCount(1);
  await poll(() => Number(q(dbOf(r), 'SELECT COUNT(*) n FROM ho_so_muc WHERE ho_so_id=?', [hsId])[0]?.n ?? 0)).toBe(3);
  await shot(page, { path: path.join(SHOTS, '22-ho-so-vu-viec.png') });
  // Xuất Word cả hồ sơ
  await page.locator('[data-hs-export="docx"]').click();
  await expect(page.locator('#hs-msg')).toContainText('Đã lưu', { timeout: 20_000 });
  const file = (await page.locator('#hs-msg').getAttribute('data-file'))!;
  const xml = unzipStore(fs.readFileSync(file)).get('word/document.xml')!.toString('utf8');
  for (const t of ['Hồ sơ vụ việc — Hồ sơ KIỂM THỬ B20', 'Hạn nộp chứng cứ KIỂM THỬ 20/02/2099', 'Điều luật đã ghim', law.dieu, 'Các cuộc trò chuyện trong hồ sơ', question.replace(/&/g, '&amp;'), 'chỉ để tham khảo']) expect(xml, t).toContain(t);
  await page.locator('[data-hs-export="pdf"]').click();
  await expect(page.locator('#hs-msg')).toContainText('.pdf', { timeout: 30_000 });
  // Mở hội thoại từ hồ sơ về đúng màn chat
  await page.locator('[data-hs-sec="hoi_thoai"] [data-hs-conv]').click();
  await expect(page.locator('.msg.user').first()).toContainText(question);
  // Xóa hồ sơ (bấm 2 lần), hội thoại gốc vẫn còn
  await page.click('[data-nav="hoso"]');
  await page.locator(`#hs-list [data-hs-id="${hsId}"]`).click();
  await page.click('#hs-del'); await page.click('#hs-del');
  await expect(page.locator(`#hs-list [data-hs-id="${hsId}"]`)).toHaveCount(0);
  await poll(() => Number(q(dbOf(r), 'SELECT COUNT(*) n FROM ho_so WHERE id=?', [hsId])[0].n)).toBe(0);
  expect(Number(q(dbOf(r), 'SELECT COUNT(*) n FROM hoi_thoai')[0].n)).toBeGreaterThan(0);
  expect(r.errors).toEqual([]);
});

/* ======================= Giai đoạn 3 (bản 1.5.0) ======================= */
const isFixture = () => q(dbOf(r), "SELECT gia_tri FROM meta WHERE khoa='du_lieu_kiem_thu'")[0]?.gia_tri === '1';
async function firstQuestion(page: Page, scope = 'dan_su') { await page.click('#btn-new'); return (await page.locator(`#suggest button[data-scope="${scope}"]`).first().getAttribute('data-q'))!; }

test('B21 Ollama trên máy: kiểm tra, chọn mô hình, câu trả lời ghi rõ mô hình; Ollama tắt thì vẫn trả lời; địa chỉ ngoài máy bị từ chối', async () => {
  const { page } = r;
  const calls: any[] = [];
  const srv = http.createServer((req, res) => {
    let b = ''; req.on('data', (c) => { b += c; });
    req.on('end', () => {
      res.setHeader('content-type', 'application/json');
      if (req.url === '/api/tags') return res.end(JSON.stringify({ models: [{ name: 'qwen2.5:7b' }, { name: 'llama3.1:8b' }] }));
      if (req.url === '/api/chat') { calls.push(JSON.parse(b)); return res.end(JSON.stringify({ message: { role: 'assistant', content: 'Các trích dẫn cho thấy Tòa xem xét chứng cứ của các bên trước khi quyết định.' }, done: true })); }
      res.statusCode = 404; res.end('{}');
    });
  });
  await new Promise<void>((ok) => srv.listen(0, '127.0.0.1', () => ok()));
  const url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
  try {
    await page.click('[data-nav="settings"]');
    await page.selectOption('#s-prov', 'ollama');
    await expect(page.locator('#s-ollama')).toBeVisible();
    await expect(page.locator('#s-key-row')).toBeHidden();
    await page.fill('#s-base', url);
    await page.click('#s-ollama-check');
    await expect(page.locator('#s-ollama-status')).toHaveAttribute('data-ok', '1');
    await expect(page.locator('#s-ollama-status')).toContainText('Đã có 2 mô hình');
    await page.locator('[data-model="qwen2.5:7b"]').click();
    await expect(page.locator('#s-model')).toHaveValue('qwen2.5:7b');
    await page.click('#s-save');
    await expect(page.locator('#s-msg')).toHaveText('Đã lưu cài đặt.');
    await shot(page, { path: path.join(SHOTS, '23-cai-dat-ollama.png') });
    await poll(() => q(dbOf(r), "SELECT gia_tri FROM cai_dat WHERE khoa='llm_provider'")[0]?.gia_tri).toBe('ollama');
    const question = await firstQuestion(page);
    const box = await ask(page, question, 'dan_su');
    if ((await box.getAttribute('data-mode')) === 'found') {
      await expect(box.locator('[data-llm-nhan]')).toContainText('Ollama trên máy · qwen2.5:7b');
      expect(calls.length).toBeGreaterThan(0); expect(calls[0].stream).toBe(false);
    }
    // Ollama không chạy: vẫn trả lời bằng tìm kiếm trên máy, ghi chú lý do.
    await page.click('[data-nav="settings"]');
    await page.fill('#s-base', 'http://127.0.0.1:1'); await page.click('#s-save');
    await expect(page.locator('#s-msg')).toHaveText('Đã lưu cài đặt.');
    const box2 = await ask(page, question, 'dan_su');
    if ((await box2.getAttribute('data-mode')) === 'found') await expect(box2.locator('[data-llm-ghi-chu]')).toContainText('Ollama');
    // Địa chỉ ngoài máy: không lưu.
    await page.click('[data-nav="settings"]');
    await page.fill('#s-base', 'http://192.168.1.10:11434'); await page.click('#s-save');
    await expect(page.locator('#s-msg')).toContainText('phải là máy này');
    await poll(() => q(dbOf(r), "SELECT gia_tri FROM cai_dat WHERE khoa='llm_base_url'")[0]?.gia_tri).toBe('http://127.0.0.1:1');
  } finally {
    await page.click('[data-nav="settings"]');
    await page.selectOption('#s-prov', 'none'); await page.fill('#s-base', ''); await page.fill('#s-model', ''); await page.click('#s-save');
    await expect(page.locator('#s-msg')).toHaveText('Đã lưu cài đặt.');
    srv.close();
  }
  expect(r.errors).toEqual([]);
});

test('B22 nghiên cứu sâu: kế hoạch 3–6 bước, mỗi bước có kết quả hoặc ghi rõ không tìm thấy, trích dẫn [n] trỏ về nguồn trong kho, xuất Word', async () => {
  const { page } = r;
  const base = isFixture() ? 'Tranh chấp đặt cọc KIỂM THỬ mua bán nhà' : (await firstQuestion(page)).replace(/[?.]\s*$/, '');
  const question = `${base}. Thời hiệu khởi kiện và thẩm quyền giải quyết thế nào?`;
  const before = Number(q(dbOf(r), 'SELECT COUNT(*) n FROM nghien_cuu')[0].n);
  await page.click('[data-nav="research"]');
  await page.fill('#rs-q', question);
  await page.click('#rs-run');
  await expect(page.locator('#rs-result')).toHaveAttribute('data-done', '1', { timeout: 120_000 });
  const n = await page.locator('#rs-plan [data-plan-step]').count();
  expect(n).toBeGreaterThanOrEqual(3); expect(n).toBeLessThanOrEqual(6);
  await expect(page.locator('#rs-plan [data-state="xong"]')).toHaveCount(n);
  await expect(page.locator('#rs-result [data-rs-step]')).toHaveCount(n);
  const nguon = await page.locator('#rs-result [data-nguon]').count();
  const cites = (await page.locator('#rs-result [data-cite]').evaluateAll((els) => els.map((e) => Number((e as HTMLElement).dataset.cite))));
  expect(cites.every((c) => c >= 1 && c <= nguon)).toBe(true);
  const found = await page.locator('#rs-result [data-rs-found="1"]').count();
  console.log(`[B22] ${n} bước, ${found} bước có kết quả, ${nguon} nguồn, ${cites.length} trích dẫn`);
  // Mỗi nguồn trỏ về bản ghi có trong kho.
  for (const el of await page.locator('#rs-result [data-nguon]').all()) {
    const kind = await el.getAttribute('data-kind'); const id = Number(await el.getAttribute('data-ref-id'));
    expect(q(dbOf(r), `SELECT COUNT(*) n FROM ${kind === 'luat' ? 'dieu_luat' : 'vu_an'} WHERE id=?`, [id])[0].n).toBe(1);
  }
  if (nguon) { await page.locator('#rs-result [data-nguon="1"]').click(); await expect(page.locator('#panel')).toBeVisible(); await page.click('#panel-close'); }
  await poll(() => Number(q(dbOf(r), 'SELECT COUNT(*) n FROM nghien_cuu')[0].n)).toBe(before + 1);
  await shot(page, { path: path.join(SHOTS, '24-nghien-cuu-sau.png') });
  await page.locator('[data-rs-export="docx"]').click();
  await expect(page.locator('#rs-exp-msg')).toContainText('Đã lưu', { timeout: 20_000 });
  const xml = unzipStore(fs.readFileSync((await page.locator('#rs-exp-msg').getAttribute('data-file'))!)).get('word/document.xml')!.toString('utf8');
  for (const t of ['Báo cáo nghiên cứu', 'Kế hoạch', 'Bước 1.', 'Tổng hợp', 'chỉ để tham khảo']) expect(xml, t).toContain(t);
  await page.locator('[data-rs-export="pdf"]').click();
  await expect(page.locator('#rs-exp-msg')).toContainText('.pdf', { timeout: 30_000 });
  // Báo cáo đã lưu mở lại được.
  await page.click('[data-nav="research"]');
  await page.locator('[data-rs-open]').first().click();
  await expect(page.locator('#rs-result .rs-report')).toBeVisible();
  expect(r.errors).toEqual([]);
});

test('B23 luật theo thời điểm: điều luật trước ngày có hiệu lực là "chưa có hiệu lực"; câu trả lời có ngày sự việc hiện mục thời điểm khớp kho', async () => {
  const { page } = r;
  const soCu = Number(q(dbOf(r), 'SELECT COUNT(*) n FROM phien_ban_cu')[0].n);
  const coNgay = Number(q(dbOf(r), "SELECT COUNT(*) n FROM van_ban WHERE ngay_hieu_luc LIKE '____-__-__'")[0].n);
  console.log(`[B23] ${soCu} văn bản phiên bản cũ, ${coNgay} văn bản có ngày có hiệu lực`);
  for (const v of q(dbOf(r), 'SELECT p.so_hieu, v.ten, v.ngay_hieu_luc, v.nguon, (SELECT COUNT(*) FROM dieu_luat d WHERE lower(d.so_hieu_van_ban)=p.so_hieu_chuan) AS so_dieu FROM phien_ban_cu p LEFT JOIN van_ban v ON v.so_hieu_chuan=p.so_hieu_chuan')) console.log(`[B23] phiên bản cũ ${JSON.stringify(v)}`);
  const law = q(dbOf(r), `SELECT d.id, d.so_hieu_van_ban AS so, v.ngay_hieu_luc AS ngay FROM dieu_luat d JOIN van_ban v ON v.so_hieu_chuan = lower(d.so_hieu_van_ban) AND v.nguon = d.nguon
    WHERE v.ngay_hieu_luc LIKE '____-__-__' AND v.ngay_hieu_luc > '1950-01-01' AND lower(d.so_hieu_van_ban) NOT IN (SELECT so_hieu_chuan FROM phien_ban_cu) ORDER BY d.id LIMIT 1`)[0];
  expect(law, 'kho có ít nhất một văn bản có ngày có hiệu lực').toBeTruthy();
  const truoc = new Date(Date.parse(law.ngay + 'T00:00:00Z') - 86400000).toISOString().slice(0, 10);
  await page.click('[data-nav="laws"]');
  await page.fill('#lq', law.so);
  await page.locator(`#ltable tr.click[data-id="${law.id}"] td`).first().click();
  await page.locator('#panel [data-td-date]').fill(truoc);
  await page.locator('#panel [data-td-run]').click();
  await expect(page.locator('#panel [data-td-out] [data-td-muc]')).toHaveAttribute('data-td-muc', 'chua_hieu_luc');
  await page.locator('#panel [data-td-date]').fill(law.ngay);
  await page.locator('#panel [data-td-run]').click();
  await expect(page.locator('#panel [data-td-out] [data-td-muc]')).not.toHaveAttribute('data-td-muc', 'chua_hieu_luc');
  await page.click('#panel-close');
  // Câu hỏi kèm ngày xảy ra sự việc.
  const ngay = isFixture() ? '2050-05-01' : '2012-06-15';
  const question = isFixture() ? 'đặt cọc KIỂM THỬ' : await firstQuestion(page);
  await page.click('#btn-new');
  await page.locator('#ngay-su-viec').fill(ngay);
  const box = await ask(page, question, 'tat_ca');
  if ((await box.getAttribute('data-mode')) === 'found') {
    const td = box.locator(`[data-thoi-diem="${ngay}"]`);
    await expect(td).toBeVisible();
    const items = await td.locator('[data-td-item], .td-item').all();
    expect(items.length).toBe(await box.locator('.cards [data-card="luat"]').count());
    for (const it of items) {
      const id = Number(await it.getAttribute('data-td-law')); const muc = await it.getAttribute('data-td-muc');
      const v = q(dbOf(r), 'SELECT v.ngay_hieu_luc AS n FROM dieu_luat d LEFT JOIN van_ban v ON v.so_hieu_chuan = lower(d.so_hieu_van_ban) AND v.nguon = d.nguon WHERE d.id=?', [id])[0];
      if (!v?.n) expect(muc).toBe('khong_ro'); else if (v.n > ngay) expect(muc).toBe('chua_hieu_luc'); else expect(muc).not.toBe('chua_hieu_luc');
    }
    if (isFixture()) {
      const it = td.locator('.td-item[data-td-muc="chua_hieu_luc"]').first();
      await expect(it.locator('[data-td-open]').first()).toContainText('Điều 358');
      await it.locator('[data-td-open]').first().click();
      await expect(page.locator('#panel')).toContainText('33/2005/QH11'); await page.click('#panel-close');
    }
    await shot(page, { path: path.join(SHOTS, '25-luat-theo-thoi-diem.png') });
    // Xuất Word có mục thời điểm.
    await box.locator('[data-export="docx"]').click();
    await expect(box.locator('.ans-msg')).toContainText('Đã lưu', { timeout: 20_000 });
    const xml = unzipStore(fs.readFileSync((await box.locator('.ans-msg').getAttribute('data-file'))!)).get('word/document.xml')!.toString('utf8');
    expect(xml).toContain('Luật tại thời điểm');
  }
  // Bỏ ngày để không ảnh hưởng kiểm thử khác.
  await page.click('#btn-new'); await page.click('#ngay-xoa'); await expect(page.locator('#ngay-su-viec')).toHaveValue('');
  expect(r.errors).toEqual([]);
});

test('B24 mẫu đơn: khởi kiện điền từ hồ sơ, kháng cáo lấy số bản án từ tài liệu, xuất Word để tự ký, căn cứ khớp kho', async () => {
  const { page } = r;
  // Tài liệu (bản án giả) và hồ sơ dựng qua cầu nối của app.
  const xmlBA = `<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${BAN_AN_KT.map((p) => `<w:p><w:r><w:t xml:space="preserve">${p}</w:t></w:r></w:p>`).join('')}</w:body></w:document>`;
  const bytes = [...zipStore([['word/document.xml', Buffer.from(xmlBA, 'utf8')]])];
  const ids = await page.evaluate(async (b) => {
    const api = (window as any).api;
    const d = await api.analyzeDocument('ban-an-so-tham-b24.docx', new Uint8Array(b));
    const h = await api.createHoSo('Hồ sơ KIỂM THỬ B24');
    await api.addToHoSo(h.id, 'tai_lieu', d.id);
    return { doc: d.id, hs: h.id };
  }, bytes);
  const before = Number(q(dbOf(r), 'SELECT COUNT(*) n FROM mau_don')[0].n);
  await page.click('[data-nav="forms"]');
  await expect(page.locator('[data-luu-y]')).toContainText('không ký, không nộp thay');
  const co189 = q(dbOf(r), `SELECT COUNT(*) n FROM dieu_luat d JOIN van_ban v ON v.so_hieu_chuan = lower(d.so_hieu_van_ban) WHERE v.ten LIKE 'Bộ luật Tố tụng dân sự%' AND d.dieu='Điều 189' AND lower(d.so_hieu_van_ban) NOT IN (SELECT so_hieu_chuan FROM phien_ban_cu)`)[0].n > 0;
  if (co189) await expect(page.locator('#fm-cancu')).toHaveAttribute('data-can-cu', /Điều 189/); else await expect(page.locator('[data-can-cu-thieu]')).toContainText('Điều 189');
  console.log(`[B24] căn cứ Điều 189 BLTTDS trong kho: ${co189 ? 'có' : 'không'}`);
  await page.selectOption('#fm-hoso', String(ids.hs));
  await page.click('#fm-prefill');
  await expect(page.locator('#fm-prefill-msg')).toHaveAttribute('data-done', '1');
  await expect(page.locator('[data-f="tai_lieu"]')).toHaveValue('ban-an-so-tham-b24.docx');
  await page.fill('[data-f="toa_an"]', 'huyện KIỂM THỬ, tỉnh Thử');
  await page.fill('[data-f="nguoi_khoi_kien"]', 'Nguyễn Văn KIỂM THỬ');
  await page.fill('[data-f="nguoi_bi_kien"]', 'Trần Thị KIỂM THỬ');
  await page.fill('[data-f="yeu_cau"]', 'Buộc bị đơn trả lại phần đất lấn chiếm KIỂM THỬ');
  await expect(page.locator('#fm-preview')).toContainText('Nguyễn Văn KIỂM THỬ');
  await expect(page.locator('#fm-preview')).toContainText('1. ban-an-so-tham-b24.docx');
  await shot(page, { path: path.join(SHOTS, '26-mau-don.png') });
  await page.click('#fm-export');
  await expect(page.locator('#fm-msg')).toContainText('tự kiểm tra, ký và nộp', { timeout: 20_000 });
  const xml = unzipStore(fs.readFileSync((await page.locator('#fm-msg').getAttribute('data-file'))!)).get('word/document.xml')!.toString('utf8');
  for (const t of ['ĐƠN KHỞI KIỆN', 'Mẫu số 23-DS', 'Nguyễn Văn KIỂM THỬ', 'Trần Thị KIỂM THỬ', 'Buộc bị đơn trả lại phần đất lấn chiếm KIỂM THỬ', '1. ban-an-so-tham-b24.docx', 'NGƯỜI KHỞI KIỆN (11)', '(Ký, ghi rõ họ tên hoặc điểm chỉ)', 'GHI CHÚ CỦA ỨNG DỤNG']) expect(xml, t).toContain(t);
  expect(xml.includes('Điều 189')).toBe(true);
  await poll(() => Number(q(dbOf(r), 'SELECT COUNT(*) n FROM mau_don')[0].n)).toBe(before + 1);
  // Đơn kháng cáo: số, ngày, tòa án lấy từ bản án đã phân tích.
  await page.click('[data-loai="khang_cao"]');
  await page.selectOption('#fm-tailieu', String(ids.doc));
  await page.click('#fm-prefill');
  await expect(page.locator('#fm-prefill-msg')).toHaveAttribute('data-done', '1');
  await expect(page.locator('[data-f="so_ban_an"]')).toHaveValue('77/2099/DS-ST');
  await expect(page.locator('[data-f="ngay_ban_an"]')).toHaveValue('2099-03-15');
  await page.selectOption('[data-f="pham_vi"]', 'toàn bộ');
  await page.click('#fm-export');
  await expect(page.locator('#fm-msg')).toContainText('Đã lưu', { timeout: 20_000 });
  const xml2 = unzipStore(fs.readFileSync((await page.locator('#fm-msg').getAttribute('data-file'))!)).get('word/document.xml')!.toString('utf8');
  for (const t of ['ĐƠN KHÁNG CÁO', 'Mẫu số 54-DS', 'Kháng cáo (5) toàn bộ Bản án (Quyết định) sơ thẩm số 77/2099/DS-ST ngày 15 tháng 03 năm 2099', 'NGƯỜI KHÁNG CÁO (9)']) expect(xml2, t).toContain(t);
  await expect(page.locator('#fm-msg')).toContainText('Mục bắt buộc còn trống');
  // Bản nháp mở lại được.
  await expect(page.locator('#fm-list [data-fm-open]')).toHaveCount(before + 2);
  await page.locator('#fm-list [data-fm-open]').first().click();
  await expect(page.locator('[data-f="so_ban_an"]')).toHaveValue('77/2099/DS-ST');
  expect(r.errors).toEqual([]);
});

// ---------- Bản 1.6.0 ----------
test('B25 phần thừa kế Bộ luật Dân sự: kho có Điều 649–651; câu hỏi chia thừa kế theo pháp luật trả đúng căn cứ', async () => {
  test.setTimeout(240_000);
  const { page } = r;
  if (isFixture()) { console.warn('[B25] CSDL giả: bỏ qua, chỉ kiểm trên seed thật'); return; }
  const co = q(dbOf(r), "SELECT dieu, tieu_de FROM dieu_luat WHERE so_hieu_van_ban='91/2015/QH13' AND dieu IN ('Điều 649','Điều 650','Điều 651') ORDER BY dieu");
  const tong = q(dbOf(r), "SELECT COUNT(*) n, MAX(CAST(substr(dieu, 6) AS INTEGER)) m FROM dieu_luat WHERE so_hieu_van_ban='91/2015/QH13'")[0];
  console.log(`[B25] Bộ luật Dân sự: ${tong.n} điều, điều lớn nhất ${tong.m}; ${JSON.stringify(co)}`);
  expect(co.length, 'kho phải có Điều 649, 650, 651 Bộ luật Dân sự').toBe(3);
  for (const cau of ['chia di sản thừa kế theo pháp luật khi người chết không để lại di chúc', 'người thừa kế theo pháp luật gồm những ai']) {
    await page.click('#btn-new');
    const box = await ask(page, cau, 'tat_ca');
    await expect(box, cau).toHaveAttribute('data-mode', 'found');
    const laws = await box.locator('[data-card="luat"]').evaluateAll((els) => els.map((e) => `${(e as HTMLElement).dataset.soHieu} ${(e as HTMLElement).dataset.dieu}`));
    console.log(`[B25] ${cau} => ${laws.join(' | ')}`);
    expect(laws.some((l) => /^91\/2015\/QH13 Điều 6(49|50|51)\b/.test(l)), `${cau}: ${laws.join(' | ')}`).toBe(true);
  }
  await shot(page, { path: path.join(SHOTS, '27-thua-ke.png') });
  expect(r.errors).toEqual([]);
});

test('B26 án lệ trong đồ thị: kho đủ án lệ, liên kết "án lệ về điều này" có căn cứ, hiện trong thẻ Liên kết của điều luật', async () => {
  const { page } = r;
  await poll(() => Number(q(dbOf(r), "SELECT COUNT(*) n FROM lien_ket")[0].n) > 0).toBe(true);
  const soAnLe = Number(q(dbOf(r), "SELECT COUNT(*) n FROM vu_an WHERE loai_ban_ghi='an_le'")[0].n);
  const lk = q(dbOf(r), "SELECT loai, COUNT(*) n FROM lien_ket WHERE loai IN ('an_le_dieu','ap_dung_an_le','nguon_an_le') GROUP BY loai");
  const coPl = Number(q(dbOf(r), "SELECT COUNT(*) n FROM vu_an WHERE loai_ban_ghi='an_le' AND tom_tat LIKE '%Quy định của pháp luật liên quan đến án lệ:%'")[0].n);
  console.log(`[B26] ${soAnLe} án lệ, ${coPl} có mục pháp luật liên quan; liên kết án lệ: ${JSON.stringify(lk)}`);
  if (!isFixture()) expect(soAnLe, 'seed thật phải có từ 85 án lệ').toBeGreaterThanOrEqual(85);
  const e = q(dbOf(r), `SELECT l.den id, d.dieu, d.so_hieu_van_ban so, d.tieu_de, l.tu, l.can_cu FROM lien_ket l JOIN dieu_luat d ON d.id = CAST(l.den AS INTEGER) WHERE l.loai='an_le_dieu' ORDER BY (l.can_cu LIKE '%pháp luật liên quan%') DESC, l.id LIMIT 1`)[0];
  if (isFixture() && !e) { console.warn('[B26] CSDL giả không có liên kết án lệ - điều luật'); return; }
  expect(e, 'phải có ít nhất một liên kết án lệ -> điều luật').toBeTruthy();
  const al = q(dbOf(r), 'SELECT so_hieu, loai_ban_ghi FROM vu_an WHERE id=?', [Number(e.tu)])[0];
  expect(al.loai_ban_ghi).toBe('an_le');
  expect(e.can_cu).toContain(String(al.so_hieu));
  await page.click('[data-nav="laws"]');
  // Bộ luật có hơn 300 điều: tìm theo tiêu đề điều để dòng chắc chắn nằm trong danh sách.
  await page.fill('#lq', String(e.tieu_de || '').length >= 8 ? String(e.tieu_de) : e.so);
  const row = page.locator(`#ltable tr.click[data-id="${e.id}"]`);
  await expect(row).toBeVisible({ timeout: 15_000 });
  await row.locator('td').first().click();
  await page.locator('#panel [data-ptab="lk"]').click();
  const it = page.locator(`#panel [data-pane="lk"] [data-lk-case="${e.tu}"]`);
  await expect(it).toBeVisible({ timeout: 15_000 });
  await expect(it).toHaveAttribute('data-lk-loai', 'an_le_dieu');
  await expect(it).toContainText('Án lệ về điều này');
  await shot(page, { path: path.join(SHOTS, '28-an-le-lien-ket.png') });
  await page.click('#panel-close');
  expect(r.errors).toEqual([]);
});

// Câu hỏi đất đai thường ngày: luật của Quốc hội đứng trước nghị định, nghị quyết của Chính phủ khi cùng có trong câu trả lời.
const DAT_DAI = ['bố mẹ mất không để lại di chúc thì chia đất thế nào', 'hàng xóm xây lấn sang đất nhà tôi', 'chuyển nhượng quyền sử dụng đất cần điều kiện gì',
  'tranh chấp đất đai giải quyết ở đâu', 'cấp giấy chứng nhận quyền sử dụng đất lần đầu', 'nhà nước thu hồi đất thì được bồi thường thế nào'];
test('B27 thứ hạng câu hỏi đất đai: văn bản của Chính phủ không đứng trên luật của Quốc hội; 66.11/2026/NQ-CP không đứng đầu', async () => {
  test.setTimeout(480_000); // 6 câu hỏi, mỗi câu tới 60 giây trên máy chạy kiểm thử
  const { page } = r;
  for (const cau of DAT_DAI) {
    await page.click('#btn-new');
    const box = await ask(page, cau, 'tat_ca');
    if ((await box.getAttribute('data-mode')) !== 'found') { console.log(`[B27] ${cau} => không tìm thấy`); continue; }
    const so = await box.locator('[data-card="luat"]').evaluateAll((els) => els.map((e) => String((e as HTMLElement).dataset.soHieu)));
    console.log(`[B27] ${cau} => ${so.join(' | ')}`);
    if (isFixture()) continue;
    // Thứ tự 3 kết quả tìm kiếm đầu (thẻ thứ 4, 5 là điều luật vụ án viện dẫn, xếp sau).
    const dau = so.slice(0, 3); const qh = dau.findIndex((x) => /\/QH\d+$/.test(x));
    const cp = dau.findIndex((x) => /-CP$/.test(x));
    if (qh >= 0 && cp >= 0) expect(cp, `${cau}: ${so.join(' | ')}`).toBeGreaterThan(qh);
    expect(dau[0], cau).not.toBe('66.11/2026/NQ-CP');
  }
  expect(r.errors).toEqual([]);
});
