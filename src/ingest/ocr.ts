// Nhận dạng chữ (OCR) cho PDF là ảnh quét: dựng ảnh từng trang rồi nhận dạng tiếng Việt, chạy hoàn toàn ngoại tuyến.
// Dữ liệu ngôn ngữ vie.traineddata (tessdata_best) đi kèm ứng dụng trong thư mục resources/ocr.
// Kết quả không phải nguyên văn: mọi bản ghi dùng kết quả này đều được đánh dấu bằng OCR_NOTE.
import fs from 'node:fs';
import path from 'node:path';
import { joinWrapped } from './pdf';

export type OcrFn = (bytes: Uint8Array, label?: string) => Promise<string>;

export interface OcrEngine { ocr: OcrFn; close(): Promise<void> }

/** Tìm thư mục chứa vie.traineddata (khi đóng gói: resources/ocr; khi phát triển: <gốc>/resources/ocr). */
export function findOcrLangDir(candidates: string[]): string {
  for (const d of candidates) if (d && fs.existsSync(path.join(d, 'vie.traineddata'))) return d;
  return '';
}

export function createOcr(opts: { langDir: string; log?: (m: string) => void; maxPages?: number; scale?: number }): OcrEngine {
  let worker: any = null;
  const maxPages = opts.maxPages ?? 400;
  async function getWorker() {
    if (worker) return worker;
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const T = require('tesseract.js');
    worker = await T.createWorker('vie', 1, { langPath: opts.langDir, gzip: false, cacheMethod: 'none', logger: () => undefined, errorHandler: (e: any) => opts.log?.(`OCR lỗi: ${e}`) });
    await worker.setParameters({ preserve_interword_spaces: '1' });
    return worker;
  }
  const RECYCLE_PAGES = 120;
  let pagesSinceStart = 0;
  async function recycle() { pagesSinceStart = 0; if (worker) { const w = worker; worker = null; await w.terminate().catch(() => undefined); } }
  return {
    async ocr(bytes, label = '') {
      const { createIsomorphicCanvasFactory, getDocumentProxy, renderPageAsImage } = await import('unpdf');
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const canvasImport = async () => require('@napi-rs/canvas');
      // Bộ dựng canvas phải gắn vào tài liệu, nếu không ảnh nhúng trong trang (bản quét) không được vẽ.
      const CanvasFactory = await createIsomorphicCanvasFactory(canvasImport);
      const pdf = await getDocumentProxy(new Uint8Array(bytes), { CanvasFactory } as any);
      const n = Math.min(pdf.numPages, maxPages);
      if (pdf.numPages > maxPages) opts.log?.(`OCR ${label}: chỉ nhận dạng ${maxPages}/${pdf.numPages} trang`);
      const pages: string[] = [];
      const t0 = Date.now();
      try {
        for (let i = 1; i <= n; i++) {
          try {
            const png = await renderPageAsImage(pdf, i, { canvasImport, scale: opts.scale ?? 2.5 });
            const { data } = await (await getWorker()).recognize(Buffer.from(png));
            pages.push(String(data.text || ''));
            (await pdf.getPage(i)).cleanup();
          } catch (e: any) { opts.log?.(`OCR ${label}: lỗi trang ${i}: ${e?.message || e}`); pages.push(''); }
          // Bộ nhận dạng tăng bộ nhớ theo thời gian: khởi tạo lại định kỳ để máy không bị nghẽn khi thu thập dài.
          if (++pagesSinceStart >= RECYCLE_PAGES) await recycle();
          if (i % 20 === 0) opts.log?.(`OCR ${label}: ${i}/${n} trang (bộ nhớ ${Math.round(process.memoryUsage().rss / 1048576)} MB)`);
          await new Promise<void>((r) => setImmediate(r));
        }
      } finally {
        await pdf.destroy().catch(() => undefined);
      }
      opts.log?.(`OCR ${label}: xong ${n} trang trong ${Math.round((Date.now() - t0) / 1000)} giây`);
      return joinWrapped(pages.join('\n').normalize('NFC'));
    },
    async close() { await recycle(); },
  };
}
