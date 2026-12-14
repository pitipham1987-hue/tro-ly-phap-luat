// Ghi log vào %APPDATA%\TroLyPhapLuat\logs\: mỗi file tối đa 5 MB, giữ tối đa 5 file.
import fs from 'node:fs';
import path from 'node:path';

export const MAX_BYTES = 5 * 1024 * 1024;
export const MAX_FILES = 5;

export class Logger {
  private file: string;
  constructor(private dir: string, private name = 'app') {
    fs.mkdirSync(dir, { recursive: true });
    this.file = path.join(dir, `${name}.log`);
  }
  private rotate() {
    try {
      if (!fs.existsSync(this.file) || fs.statSync(this.file).size < MAX_BYTES) return;
      for (let i = MAX_FILES - 1; i >= 1; i--) {
        const src = i === 1 ? this.file : path.join(this.dir, `${this.name}.${i - 1}.log`);
        const dst = path.join(this.dir, `${this.name}.${i}.log`);
        if (fs.existsSync(src)) fs.renameSync(src, dst);
      }
    } catch { /* bỏ qua */ }
  }
  write(level: string, msg: string) {
    this.rotate();
    const line = `${new Date().toISOString()} [${level}] ${msg}\n`;
    try { fs.appendFileSync(this.file, line, 'utf8'); } catch { /* bỏ qua */ }
    if (process.env.TLPL_LOG_STDOUT) process.stdout.write(line);
  }
  info(m: string) { this.write('INFO', m); }
  warn(m: string) { this.write('WARN', m); }
  error(m: string) { this.write('ERROR', m); }
}
