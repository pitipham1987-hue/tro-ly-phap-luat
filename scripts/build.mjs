// Đóng gói mã nguồn bằng esbuild: main, preload, renderer, seed-cli. Sao chép tài nguyên tĩnh.
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { ensureOcrData } from './fetch-ocr-data.mjs';
import { ensureEmbedModel } from './fetch-embed-model.mjs';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const dist = path.join(root, 'dist');
fs.rmSync(dist, { recursive: true, force: true });
fs.mkdirSync(path.join(dist, 'renderer'), { recursive: true });
const OCR_EXT = ['tesseract.js', 'tesseract.js-core', '@napi-rs/canvas', 'onnxruntime-node'];
// pdf.js (trong unpdf) dùng import.meta.url để nạp canvas khi dựng trang PDF thành ảnh cho OCR; thay bằng URL của tệp CJS.
const nodeShim = { define: { 'import.meta.url': '__importMetaUrl' }, banner: { js: "const __importMetaUrl = require('url').pathToFileURL(__filename).href;" } };
const common = { bundle: true, sourcemap: false, logLevel: 'warning', absWorkingDir: root };
await build({ ...common, entryPoints: ['src/main/main.ts'], outfile: 'dist/main.js', ...nodeShim, platform: 'node', target: 'node20', format: 'cjs', external: ['electron', '@napi-rs/keyring', ...OCR_EXT] });
await build({ ...common, entryPoints: ['src/main/preload.ts'], outfile: 'dist/preload.js', platform: 'node', target: 'node20', format: 'cjs', external: ['electron'] });
await build({ ...common, entryPoints: ['src/seed-electron.ts'], outfile: 'dist/seed-electron.js', ...nodeShim, platform: 'node', target: 'node20', format: 'cjs', external: ['electron', ...OCR_EXT] });
await build({ ...common, entryPoints: ['src/seed-cli.ts'], outfile: 'dist/seed-cli.js', ...nodeShim, platform: 'node', target: 'node20', format: 'cjs', external: OCR_EXT });
await build({ ...common, entryPoints: ['src/renderer/app.ts'], outfile: 'dist/renderer/app.js', platform: 'browser', target: 'chrome120', format: 'iife' });
for (const f of ['index.html', 'styles.css', 'logo.svg']) fs.copyFileSync(path.join(root, 'src/renderer', f), path.join(dist, 'renderer', f));
fs.copyFileSync(path.join(root, 'node_modules/sql.js/dist/sql-wasm.wasm'), path.join(dist, 'sql-wasm.wasm'));
if (process.env.SKIP_OCR_DATA !== '1') await ensureOcrData(root);
if (process.env.SKIP_EMBED_MODEL !== '1') await ensureEmbedModel(root);
console.log('build ok');
