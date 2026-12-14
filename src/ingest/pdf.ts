// Bóc chữ từ tệp PDF (toàn văn bản án / án lệ được công bố dạng PDF). Không OCR: PDF ảnh quét trả chuỗi rỗng.
import { getDocumentProxy } from 'unpdf';

export async function pdfToText(bytes: Uint8Array): Promise<string> {
  if (!bytes?.length || String.fromCharCode(...bytes.slice(0, 5)) !== '%PDF-') return '';
  const pdf = await getDocumentProxy(new Uint8Array(bytes));
  const pages: string[] = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const tc = await page.getTextContent();
    let line = ''; const lines: string[] = [];
    for (const it of tc.items as any[]) {
      line += it.str ?? '';
      if (it.hasEOL) { lines.push(line); line = ''; }
    }
    if (line) lines.push(line);
    pages.push(lines.join('\n'));
  }
  await pdf.destroy?.();
  return joinWrapped(pages.join('\n').normalize('NFC'));
}

/** Nối các dòng bị ngắt do xuống dòng trong PDF: dòng chưa kết thúc bằng dấu câu và dòng sau bắt đầu bằng chữ thường hoặc chữ số. */
export function joinWrapped(t: string): string {
  return t.replace(/[ \t]+/g, ' ')
    .replace(/([^.:;!?\n])[ ]*\n[ ]*(?!\d{1,2}[.)]\s)(?=[a-zđàáảãạăằắẳẵặâầấẩẫậèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵ(\d])/gu, '$1 ')
    .replace(/\n{3,}/g, '\n\n').trim();
}
