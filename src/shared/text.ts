// Xử lý chữ tiếng Việt: chuẩn hóa, bỏ dấu, tách từ, giải mã HTML.

const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

export function decodeEntities(s: string): string {
  return String(s || '')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, n) => ENT[n.toLowerCase()] ?? m);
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
  const re = /(?:khoản\s+\d+\s+)?Điều\s+(\d+[a-zđ]?)(?:\s*,\s*\d+[a-zđ]?)*\s+(?:của\s+)?((?:Bộ luật|Luật|Pháp lệnh|Nghị quyết)\s+[^.;,()\n]{2,80}?)(?=[.;,()\n]|$|\s+(?:và|thì|để|đã|được|quy định)(?=\s|$))/giu;
  const out = new Set<string>();
  for (const m of String(s || '').matchAll(re)) out.add(`Điều ${m[1]} ${m[2].trim().replace(/\s+năm$/u, '')}`);
  return [...out];
}
