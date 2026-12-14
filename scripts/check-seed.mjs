// Chặn đóng gói nếu gói seed thiếu, là dữ liệu kiểm thử, hoặc chưa đạt chỉ tiêu tối thiểu (30 vụ án, 50 điều luật).
import fs from 'node:fs';
import path from 'node:path';
import initSqlJs from 'sql.js';
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const file = path.join(root, 'seed/seed.sqlite');
if (!fs.existsSync(file)) { console.error('Thiếu seed/seed.sqlite. Chạy "npm run seed" trước.'); process.exit(1); }
const SQL = await initSqlJs();
const db = new SQL.Database(fs.readFileSync(file));
const one = (q) => db.exec(q)[0]?.values[0]?.[0];
if (one("SELECT gia_tri FROM meta WHERE khoa='du_lieu_kiem_thu'") === '1') { console.error('seed/seed.sqlite là dữ liệu KIỂM THỬ, không được đóng gói.'); process.exit(1); }
const cases = one('SELECT COUNT(*) FROM vu_an'); const laws = one('SELECT COUNT(*) FROM dieu_luat');
const noUrl = one("SELECT (SELECT COUNT(*) FROM vu_an WHERE nguon_url='' OR nguon_url IS NULL)+(SELECT COUNT(*) FROM dieu_luat WHERE nguon_url='' OR nguon_url IS NULL)");
console.log(`seed: ${cases} vụ án, ${laws} điều luật, ${noUrl} bản ghi thiếu link`);
if (cases < 30 || laws < 50 || noUrl > 0) { console.error('Gói seed chưa đạt chỉ tiêu.'); process.exit(1); }
