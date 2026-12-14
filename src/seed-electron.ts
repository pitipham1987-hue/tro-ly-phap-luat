// Chạy công cụ tạo seed bên trong Electron để dùng ngăn xếp mạng của Chromium (giống ứng dụng thật):
// kiểm tra chứng chỉ theo kho chứng chỉ Windows và tự tải chứng chỉ trung gian còn thiếu. Không tắt kiểm tra TLS.
//   npx electron dist/seed-electron.js [--probe|--update|--diag|--check-links]
import { app, net } from 'electron';
import { runCli } from './seed-cli';

import fs from 'node:fs';

// Trên Windows, đầu ra của Electron có thể không hiện ở cửa sổ lệnh: ghi thêm ra file (SEED_LOG).
const logFile = process.env.SEED_LOG;
if (logFile) {
  for (const k of ['log', 'error', 'warn'] as const) {
    const orig = console[k].bind(console);
    console[k] = (...a: any[]) => { orig(...a); fs.appendFileSync(logFile, a.map((x) => typeof x === 'string' ? x : JSON.stringify(x)).join(' ') + '\n'); };
  }
}
app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  try { await runCli(((u: any, init: any) => net.fetch(u, init)) as typeof fetch); app.exit(Number(process.exitCode || 0)); }
  catch (e) { console.error(e); app.exit(1); }
});
