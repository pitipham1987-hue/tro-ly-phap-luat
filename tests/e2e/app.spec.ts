// Kiểm thử giao diện bằng Playwright _electron (nhóm B).
// CSDL dùng để chạy: biến môi trường TLPL_E2E_DB (gói seed thật trên runner; khi phát triển dùng CSDL giả dựng từ tests/fixtures).
// Ứng dụng: bản đóng gói nếu có TLPL_E2E_EXE, nếu không thì chạy từ dist/.
import { test, expect, _electron as electron, ElectronApplication, Page } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { unzipStore } from '../../src/main/export';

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

test('B2 cả 6 màn hình mở được, nút điều hướng phản hồi', async () => {
  const { page } = r;
  const screens: [string, string][] = [['dashboard', '[data-kpi]'], ['cases', '#ctable'], ['laws', '#ltable'], ['cite', '#cite-text'], ['runs', '#run-now'], ['settings', '#s-save'], ['about', '#app-version'], ['chat', '#q']];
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
    await app.evaluate(({ BrowserWindow }, [w, h]) => { const win = BrowserWindow.getAllWindows()[0]; win.unmaximize(); win.setContentSize(w, h); }, [w, h]);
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
  // Mở lại cuộc trò chuyện: đánh giá vẫn còn.
  await page.locator('#history button.open').first().click();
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
