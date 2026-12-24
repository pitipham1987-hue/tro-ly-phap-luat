// Đọc chữ từ tệp Word (.docx) trên máy: giải nén (zip, nén deflate hoặc không nén) rồi lấy chữ trong word/document.xml.
// Không cần thư viện ngoài; không gửi tệp đi đâu.
import zlib from 'node:zlib';
import { decodeEntities } from '../shared/text';

/** Đọc danh mục zip (central directory) và trả nội dung các tệp được hỏi. */
export function unzip(buf: Buffer, wanted?: (name: string) => boolean): Map<string, Buffer> {
  const out = new Map<string, Buffer>();
  // Tìm bản ghi kết thúc danh mục (EOCD) từ cuối tệp.
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('Tệp không phải định dạng zip/docx');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  for (let n = 0; n < count && p + 46 <= buf.length; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break;
    const method = buf.readUInt16LE(p + 10);
    const csize = buf.readUInt32LE(p + 20);
    const nl = buf.readUInt16LE(p + 28); const el = buf.readUInt16LE(p + 30); const cl = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nl).toString('utf8');
    p += 46 + nl + el + cl;
    if (wanted && !wanted(name)) continue;
    if (buf.readUInt32LE(local) !== 0x04034b50) continue;
    const lnl = buf.readUInt16LE(local + 26); const lel = buf.readUInt16LE(local + 28);
    const data = buf.subarray(local + 30 + lnl + lel, local + 30 + lnl + lel + csize);
    if (method === 0) out.set(name, Buffer.from(data));
    else if (method === 8) out.set(name, zlib.inflateRawSync(data, { maxOutputLength: 64 * 1024 * 1024 } as any));
  }
  return out;
}

/** Chữ thuần từ XML WordprocessingML: mỗi đoạn (w:p) một dòng, giữ tab và ngắt dòng. */
export function docxXmlToText(xml: string): string {
  return xml
    .replace(/<w:tab\/>/g, '\t')
    .replace(/<w:br[^>]*\/>/g, '\n')
    .replace(/<\/w:p>/g, '\n')
    .replace(/<w:delText[^>]*>[\s\S]*?<\/w:delText>/g, '')
    .replace(/<[^>]+>/g, '')
    .split('\n').map((l) => decodeEntities(l).replace(/[ \t]+/g, ' ').trim()).join('\n')
    .replace(/\n{3,}/g, '\n\n').normalize('NFC').trim();
}

export function docxToText(bytes: Uint8Array): string {
  const files = unzip(Buffer.from(bytes), (n) => n === 'word/document.xml');
  const xml = files.get('word/document.xml');
  if (!xml) throw new Error('Không thấy nội dung word/document.xml trong tệp .docx');
  return docxXmlToText(xml.toString('utf8'));
}
