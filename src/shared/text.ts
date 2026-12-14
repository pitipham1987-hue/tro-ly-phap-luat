// Xử lý chữ tiếng Việt: chuẩn hóa, bỏ dấu, tách từ, giải mã HTML.

const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
/** Thực thể HTML có tên (Latin-1 và dấu câu thường gặp): cổng án lệ dùng dạng &aacute; &ograve; ... (phân biệt hoa thường). */
const NAMED: Record<string, number> = { AElig: 198, Aacute: 193, Acirc: 194, Agrave: 192, Aring: 197, Atilde: 195, Auml: 196, Ccedil: 199, ETH: 208, Eacute: 201, Ecirc: 202, Egrave: 200, Euml: 203, Iacute: 205, Icirc: 206, Igrave: 204, Iuml: 207, Ntilde: 209, OElig: 338, Oacute: 211, Ocirc: 212, Ograve: 210, Oslash: 216, Otilde: 213, Ouml: 214, Scaron: 352, THORN: 222, Uacute: 218, Ucirc: 219, Ugrave: 217, Uuml: 220, Yacute: 221, Yuml: 376, aacute: 225, acirc: 226, acute: 180, aelig: 230, agrave: 224, aring: 229, atilde: 227, auml: 228, brvbar: 166, bull: 8226, ccedil: 231, cedil: 184, cent: 162, copy: 169, curren: 164, deg: 176, divide: 247, eacute: 233, ecirc: 234, egrave: 232, eth: 240, euml: 235, euro: 8364, frac12: 189, frac14: 188, frac34: 190, hellip: 8230, iacute: 237, icirc: 238, iexcl: 161, igrave: 236, iquest: 191, iuml: 239, laquo: 171, ldquo: 8220, lsquo: 8216, macr: 175, mdash: 8212, micro: 181, middot: 183, nbsp: 160, ndash: 8211, not: 172, ntilde: 241, oacute: 243, ocirc: 244, oelig: 339, ograve: 242, ordf: 170, ordm: 186, oslash: 248, otilde: 245, ouml: 246, para: 182, plusmn: 177, pound: 163, raquo: 187, rdquo: 8221, reg: 174, rsquo: 8217, scaron: 353, sect: 167, shy: 173, sup1: 185, sup2: 178, sup3: 179, szlig: 223, thorn: 254, times: 215, trade: 8482, uacute: 250, ucirc: 251, ugrave: 249, uml: 168, uuml: 252, yacute: 253, yen: 165, yuml: 255 };

export function decodeEntities(s: string): string {
  return String(s || '')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+[0-9]*);/gi, (m, n) => ENT[n.toLowerCase()] ?? (NAMED[n] !== undefined ? String.fromCodePoint(NAMED[n]) : m));
}

/** HTML -> chữ thuần, giữ xuống dòng ở các thẻ khối. */
export function htmlToText(html: string): string {
  return decodeEntities(
    String(html || '')
      .replace(/<(script|style|noscript|title|head)[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|tr|li|h[1-6]|table|section|td|th)>/gi, '\n')
      .replace(/<(p|div|tr|li|h[1-6]|table|section|body)\b[^>]*>/gi, '\n')
      .replace(/<[^>]+>/g, ' '),
  )
    .normalize('NFC')
    .replace(/[ \t ]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function stripDiacritics(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D');
}

export function normalize(s: string): string {
  return String(s || '').normalize('NFC').toLowerCase();
}

const STOP = new Set(
  'và của là có các cho được trong với những một này khi thì đã về theo từ như đến tại không bị do nếu hay hoặc mà nào gì sao thế nào ra vào lại người việc'.split(' '),
);

/** Tách âm tiết (không dấu), bỏ từ dừng, thêm cặp âm tiết liền nhau để bắt từ ghép. */
export function tokenize(s: string): string[] {
  const syl = normalize(s)
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w && !STOP.has(w))
    .map(stripDiacritics);
  const out: string[] = [...syl];
  for (let i = 0; i + 1 < syl.length; i++) out.push(syl[i] + '_' + syl[i + 1]);
  return out;
}

/** Chuẩn hóa số hiệu để chống trùng (bỏ khoảng trắng, chữ Kirin giống Latin). */
const LOOKALIKE: Record<string, string> = { 'А': 'A', 'В': 'B', 'С': 'C', 'Е': 'E', 'Н': 'H', 'К': 'K', 'М': 'M', 'О': 'O', 'Р': 'P', 'Т': 'T', 'Х': 'X', 'Ð': 'Đ', 'Ɖ': 'Đ' };
export function normSoHieu(s: string): string {
  return String(s || '').normalize('NFC').replace(/[Ѐ-ӿÐƉ]/g, (c) => LOOKALIKE[c] || c).replace(/\s+/g, '').trim();
}

export function splitSentences(s: string): string[] {
  return String(s || '')
    .replace(/\s+/g, ' ')
    .split(/(?<=[.;:!?])\s+(?=[A-ZÀ-Ỹ“"(0-9\-])/u)
    .map((x) => x.trim())
    .filter((x) => x.length > 25);
}

/** Tìm các trích dẫn điều luật dạng "Điều 357 Bộ luật Dân sự năm 2015". */
export function findLawCitations(s: string): string[] {
  const re = /(?:khoản\s+\d+\s+)?Điều\s+(\d+[a-zđ]?)(?:\s*,\s*\d+[a-zđ]?)*\s+(?:của\s+)?((?:Bộ luật|Luật|Pháp lệnh|Nghị quyết)\s+[^.;,()\n]{2,80}?)(?=[.;,()\n]|$|\s+(?:và(?=\s+(?:Điều|điều|khoản|điểm|các|Bộ luật|Luật|Nghị quyết))|thì|để|đã|được|quy định|nên|về việc)(?=\s|$))/giu;
  const out = new Set<string>();
  // Tên văn bản kết thúc ở "năm YYYY" hoặc ở số hiệu; phần chữ sau đó là câu văn, không thuộc tên.
  const src = String(s || '').replace(/[ \t]*\n[ \t]*(?=[a-zà-ỹđA-ZÀ-ỸĐ])/gu, (x, i, all) => (/(Luật|luật|Bộ|Pháp|Nghị|lệnh|quyết)$/u.test(all.slice(Math.max(0, i - 8), i)) ? ' ' : x));
  for (const m of src.matchAll(re)) {
    let name = m[2].replace(/\s+/g, ' ').trim();
    const y = name.match(/^.*?\snăm\s\d{4}/u); if (y) name = y[0];
    const so = name.match(/^.*?\d{1,4}\/\d{4}\/[A-ZĐ0-9-]+/u); if (so && (!y || so[0].length < name.length)) name = so[0];
    out.add(`Điều ${m[1]} ${name.replace(/\s+năm$/u, '')}`);
  }
  return [...out];
}

/** Dấu hiệu bản ghi lấy chữ bằng nhận dạng ảnh quét (OCR): không phải nguyên văn, cần đối chiếu PDF gốc. */
export const OCR_NOTE = 'Bản nhận dạng chữ (OCR) từ ảnh quét, có thể sai chính tả. Hãy đối chiếu với tệp PDF gốc ở link nguồn.';
export const OCR_TAG = `[${OCR_NOTE}]`;
export function withOcrTag(s: string): string { return s && !s.startsWith(OCR_TAG) ? `${OCR_TAG}\n${s}` : s; }
export function isOcr(...parts: (string | null | undefined)[]): boolean { return parts.some((p) => !!p && p.includes(OCR_TAG)); }
export function stripOcrTag(s: string): string { return s ? s.split(OCR_TAG).join('').replace(/^\s+/, '') : s; }
