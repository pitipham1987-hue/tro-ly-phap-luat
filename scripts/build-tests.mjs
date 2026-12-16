// Đóng gói mã kiểm thử (TypeScript) thành CJS trong tests/.build để chạy bằng node --test.
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const out = path.join(root, 'tests/.build');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
const units = fs.readdirSync(path.join(root, 'tests/unit')).filter((f) => f.endsWith('.test.ts')).map((f) => 'tests/unit/' + f);
await build({ entryPoints: [...units, 'tests/support/fixture-db.ts'], outdir: 'tests/.build', outbase: 'tests', bundle: true, platform: 'node', target: 'node20', format: 'cjs', absWorkingDir: root, logLevel: 'warning', external: ['electron', '@napi-rs/keyring', 'tesseract.js', 'tesseract.js-core', '@napi-rs/canvas', 'onnxruntime-node'], define: { 'import.meta.url': '__importMetaUrl' }, banner: { js: "const __importMetaUrl = require('url').pathToFileURL(__filename).href;" } });
for (const d of ['', 'unit', 'support']) fs.copyFileSync(path.join(root, 'node_modules/sql.js/dist/sql-wasm.wasm'), path.join(out, d, 'sql-wasm.wasm'));
console.log('tests build ok');
// CSDL giả cho kiểm thử giao diện khi chưa có seed thật (chỉ nằm trong tests/.build, không đóng gói).
const { execFileSync } = await import('node:child_process');
execFileSync(process.execPath, [path.join(out, 'support/fixture-db.js'), path.join(out, 'fixture.sqlite')], { stdio: 'inherit' });
