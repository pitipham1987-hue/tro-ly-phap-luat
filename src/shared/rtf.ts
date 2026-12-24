/** Bản 1.5.1: bóc chữ từ tệp RTF (một số luật cũ trên vanban.chinhphu.vn đính kèm dạng .rtf).
 *  Đọc từ điều khiển \par, \tab, \'hh (byte cp1252), \uN (Unicode); bỏ các nhóm không phải nội dung (bảng phông, màu, ảnh...). */

const SKIP = new Set(['fonttbl', 'colortbl', 'stylesheet', 'info', 'pict', 'object', 'themedata', 'colorschememapping', 'datastore',
  'latentstyles', 'listtable', 'listoverridetable', 'rsidtbl', 'generator', 'xmlnstbl', 'mmathPr', 'header', 'footer', 'headerl',
  'headerr', 'headerf', 'footerl', 'footerr', 'footerf', 'fldinst', 'bkmkstart', 'bkmkend', 'filetbl', 'revtbl', 'pgdsctbl', 'wgrffmtfilter']);
const CP1252: Record<number, number> = {
  0x80: 0x20ac, 0x82: 0x201a, 0x83: 0x0192, 0x84: 0x201e, 0x85: 0x2026, 0x86: 0x2020, 0x87: 0x2021, 0x88: 0x02c6, 0x89: 0x2030,
  0x8a: 0x0160, 0x8b: 0x2039, 0x8c: 0x0152, 0x8e: 0x017d, 0x91: 0x2018, 0x92: 0x2019, 0x93: 0x201c, 0x94: 0x201d, 0x95: 0x2022,
  0x96: 0x2013, 0x97: 0x2014, 0x98: 0x02dc, 0x99: 0x2122, 0x9a: 0x0161, 0x9b: 0x203a, 0x9c: 0x0153, 0x9e: 0x017e, 0x9f: 0x0178,
};

export function isRtf(b: Uint8Array): boolean { return b.length > 5 && Buffer.from(b.subarray(0, 5)).toString('latin1') === '{\\rtf'; }

export function rtfToText(input: string | Uint8Array): string {
  const s = typeof input === 'string' ? input : Buffer.from(input).toString('latin1');
  const stack: { skip: boolean; uc: number }[] = [];
  let skip = false; let uc = 1; let pendingSkip = 0; let out = '';
  let i = 0;
  const emit = (t: string) => { if (pendingSkip > 0) { pendingSkip -= 1; return; } if (!skip) out += t; };
  while (i < s.length) {
    const c = s[i];
    if (c === '{') { stack.push({ skip, uc }); i++; continue; }
    if (c === '}') { const p = stack.pop(); if (p) { skip = p.skip; uc = p.uc; } i++; continue; }
    if (c === '\r' || c === '\n') { i++; continue; }
    if (c !== '\\') { emit(c); i++; continue; }
    const n = s[i + 1];
    if (n === undefined) break;
    if (n === '\\' || n === '{' || n === '}') { emit(n); i += 2; continue; }
    if (n === '\'') { const b = parseInt(s.substr(i + 2, 2), 16); if (!Number.isNaN(b)) emit(String.fromCharCode(CP1252[b] ?? b)); i += 4; continue; }
    if (n === '*') { skip = true; i += 2; continue; }
    if (n === '~') { emit(' '); i += 2; continue; }
    if (n === '-' || n === '_') { if (n === '_') emit('-'); i += 2; continue; }
    if (n === '\r' || n === '\n') { emit('\n'); i += 2; continue; }
    const m = /^([a-zA-Z]+)(-?\d+)? ?/.exec(s.slice(i + 1, i + 40));
    if (!m) { i += 2; continue; }
    const word = m[1]; const arg = m[2] !== undefined ? Number(m[2]) : undefined;
    i += 1 + m[0].length;
    if (SKIP.has(word)) { skip = true; continue; }
    if (word === 'par' || word === 'line' || word === 'sect' || word === 'page' || word === 'row') { emit('\n'); continue; }
    if (word === 'cell') { emit('\t'); continue; }
    if (word === 'tab') { emit('\t'); continue; }
    if (word === 'uc' && arg !== undefined) { uc = arg; continue; }
    if (word === 'u' && arg !== undefined) { if (!skip) out += String.fromCharCode(arg < 0 ? arg + 65536 : arg); pendingSkip = uc; continue; }
    if (word === 'bin' && arg !== undefined) { i += arg; continue; }
  }
  return out.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n');
}
