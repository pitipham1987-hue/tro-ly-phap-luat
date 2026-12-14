// CHỈ DÙNG KIỂM THỬ: dựng một CSDL từ trang giả (tests/fixtures/pages.ts) qua đúng đường thu thập thật.
// Không bao giờ được đóng gói làm seed.
import path from 'node:path';
import { Db } from '../../src/main/db';
import { runIngest } from '../../src/ingest/runner';
import { fakeFetcher, PAGES } from '../fixtures/pages';

export async function buildFixtureDb(file: string | null, wasm: string, pages = PAGES, ocr?: (b: Uint8Array, label?: string) => Promise<string>) {
  const db = await Db.open(file, wasm);
  const f = fakeFetcher(pages);
  const sum = await runIngest(db, { trigger: 'kiem_thu', fetcher: f as any, sleep: async () => {}, maxCases: 50, maxListPages: 3, full: true, ocr });
  db.setMeta('du_lieu_kiem_thu', '1');
  return { db, sum, hits: f.hits };
}

if (require.main === module) {
  const out = process.argv[2];
  buildFixtureDb(out, path.join(__dirname, 'sql-wasm.wasm')).then(async ({ db, sum }) => {
    await db.flushNow(); db.close();
    console.log(JSON.stringify(sum.stats));
  }).catch((e) => { console.error(e); process.exit(1); });
}
