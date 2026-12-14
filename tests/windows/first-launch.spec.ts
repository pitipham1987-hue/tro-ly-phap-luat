// Mở ứng dụng ĐÃ CÀI với %APPDATA% thật (không đặt TLPL_USER_DATA): dữ liệu seed phải hiện ngay lần đầu.
// Lần chạy thứ hai (sau cài đè) kiểm tra cài đặt đánh dấu từ lần đầu vẫn còn.
import { test, expect, _electron as electron } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

test('mở lần đầu có dữ liệu; cài đè giữ dữ liệu', async () => {
  const exe = process.env.TLPL_E2E_INSTALLED!;
  const app = await electron.launch({ executablePath: exe, env: { ...process.env, TLPL_NO_AUTO_UPDATE: '1' } as any });
  const page = await app.firstWindow();
  await page.waitForSelector('#view .welcome, #view .chat', { timeout: 60_000 });
  await page.click('[data-nav="dashboard"]');
  const n = Number(await page.locator('[data-kpi="tong_vu_an"] .v').innerText());
  expect(n).toBeGreaterThanOrEqual(30);
  await page.click('[data-nav="settings"]');
  const time = page.locator('#s-time');
  if (process.env.TLPL_E2E_EXPECT_MARKER) {
    await expect(time).toHaveValue('07:35');
  } else {
    await time.fill('07:35');
    await page.click('#s-save');
    await expect(page.locator('#s-msg')).not.toBeEmpty();
  }
  const dir = path.resolve('test-results', 'screenshots'); fs.mkdirSync(dir, { recursive: true });
  await page.click('[data-nav="dashboard"]');
  await page.screenshot({ path: path.join(dir, process.env.TLPL_E2E_EXPECT_MARKER ? '21-sau-cai-de.png' : '20-mo-lan-dau-ban-cai.png') });
  await app.close();
  expect(fs.existsSync(path.join(process.env.APPDATA || '', 'TroLyPhapLuat', 'tro-ly-phap-luat.sqlite'))).toBe(true);
});
