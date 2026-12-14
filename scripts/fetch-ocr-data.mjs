// Tải dữ liệu nhận dạng chữ tiếng Việt (tessdata_best, giấy phép Apache-2.0) vào resources/ocr/vie.traineddata.
// Kiểm tra SHA-256 cố định; bỏ qua nếu tệp đã có và đúng. Dùng khi build, tạo seed và đóng gói bộ cài.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const URL_ = 'https://raw.githubusercontent.com/tesseract-ocr/tessdata_best/main/vie.traineddata';
const SHA256 = 'b6b49293d95d0b6dbd8780174627e82c75be957b6f4ed9862155540d6b00bb45';

export async function ensureOcrData(root) {
  const dir = path.join(root, 'resources', 'ocr');
  const file = path.join(dir, 'vie.traineddata');
  const hash = (b) => crypto.createHash('sha256').update(b).digest('hex');
  if (fs.existsSync(file) && hash(fs.readFileSync(file)) === SHA256) return file;
  const cache = process.env.OCR_DATA_CACHE && path.join(process.env.OCR_DATA_CACHE, 'vie.traineddata');
  let buf = cache && fs.existsSync(cache) ? fs.readFileSync(cache) : null;
  if (!buf || hash(buf) !== SHA256) {
    console.log('Tải dữ liệu OCR tiếng Việt…');
    const res = await fetch(URL_, { headers: { 'User-Agent': 'TroLyPhapLuat-build' } });
    if (!res.ok) throw new Error(`Không tải được dữ liệu OCR: HTTP ${res.status}`);
    buf = Buffer.from(await res.arrayBuffer());
    if (hash(buf) !== SHA256) throw new Error('Dữ liệu OCR sai mã băm SHA-256, dừng lại.');
    if (cache) { fs.mkdirSync(path.dirname(cache), { recursive: true }); fs.writeFileSync(cache, buf); }
  }
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(file, buf);
  return file;
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('fetch-ocr-data.mjs')) {
  await ensureOcrData(path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..'));
}
