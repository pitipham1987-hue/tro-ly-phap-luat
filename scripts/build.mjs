// Đóng gói mã nguồn bằng esbuild: main, preload, renderer, seed-cli. Sao chép tài nguyên tĩnh.
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const dist = path.join(root, 'dist');
fs.rmSync(dist, { recursive: true, force: true });
fs.mkdirSync(path.join(dist, 'renderer'), { recursive: true });
const common = { bundle: true, sourcemap: false, logLevel: 'warning', absWorkingDir: root };
await build({ ...common, entryPoints: ['src/main/main.ts'], outfile: 'dist/main.js', platform: 'node', target: 'node20', format: 'cjs', external: ['electron', '@napi-rs/keyring'] });
await build({ ...common, entryPoints: ['src/main/preload.ts'], outfile: 'dist/preload.js', platform: 'node', target: 'node20', format: 'cjs', external: ['electron'] });
await build({ ...common, entryPoints: ['src/seed-electron.ts'], outfile: 'dist/seed-electron.js', platform: 'node', target: 'node20', format: 'cjs', external: ['electron'] });
await build({ ...common, entryPoints: ['src/seed-cli.ts'], outfile: 'dist/seed-cli.js', platform: 'node', target: 'node20', format: 'cjs' });
await build({ ...common, entryPoints: ['src/renderer/app.ts'], outfile: 'dist/renderer/app.js', platform: 'browser', target: 'chrome120', format: 'iife' });
for (const f of ['index.html', 'styles.css', 'logo.svg']) fs.copyFileSync(path.join(root, 'src/renderer', f), path.join(dist, 'renderer', f));
fs.copyFileSync(path.join(root, 'node_modules/sql.js/dist/sql-wasm.wasm'), path.join(dist, 'sql-wasm.wasm'));
console.log('build ok');
