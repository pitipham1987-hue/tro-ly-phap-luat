/** Bản 1.5.1: bóc chữ từ tệp Word 97-2003 (.doc). Tệp .doc là tệp kép (Compound File Binary): tìm luồng "WordDocument" và
 *  luồng bảng ("0Table"/"1Table"), đọc bảng mảnh chữ (piece table) rồi ghép chữ theo thứ tự. Chỉ lấy chữ, bỏ định dạng. */

const SIG = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
const END = 0xfffffffe; const FREE = 0xffffffff;

export function isDoc97(b: Uint8Array): boolean { return b.length > 512 && SIG.every((x, i) => b[i] === x); }

// cp1252 cho byte 0x80..0x9F (mảnh chữ nén 8 bit).
const CP1252: Record<number, number> = {
  0x80: 0x20ac, 0x82: 0x201a, 0x83: 0x0192, 0x84: 0x201e, 0x85: 0x2026, 0x86: 0x2020, 0x87: 0x2021, 0x88: 0x02c6, 0x89: 0x2030,
  0x8a: 0x0160, 0x8b: 0x2039, 0x8c: 0x0152, 0x8e: 0x017d, 0x91: 0x2018, 0x92: 0x2019, 0x93: 0x201c, 0x94: 0x201d, 0x95: 0x2022,
  0x96: 0x2013, 0x97: 0x2014, 0x98: 0x02dc, 0x99: 0x2122, 0x9a: 0x0161, 0x9b: 0x203a, 0x9c: 0x0153, 0x9e: 0x017e, 0x9f: 0x0178,
};

class Cfb {
  private dv: DataView; private ss: number; private mss: number; private fat: number[] = []; private mfat: number[] = [];
  private mini: Uint8Array = new Uint8Array(0); private cutoff: number;
  entries: { name: string; type: number; start: number; size: number }[] = [];
  constructor(private b: Uint8Array) {
    this.dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    this.ss = 1 << this.dv.getUint16(0x1e, true); this.mss = 1 << this.dv.getUint16(0x20, true);
    this.cutoff = this.dv.getUint32(0x38, true);
    const difat: number[] = [];
    for (let i = 0; i < 109; i++) { const s = this.dv.getUint32(0x4c + i * 4, true); if (s !== FREE) difat.push(s); }
    let d = this.dv.getUint32(0x44, true); let guard = 0;
    while (d !== END && d !== FREE && guard++ < 10000) {
      const o = this.off(d); const n = this.ss / 4 - 1;
      for (let i = 0; i < n; i++) { const s = this.dv.getUint32(o + i * 4, true); if (s !== FREE) difat.push(s); }
      d = this.dv.getUint32(o + n * 4, true);
    }
    for (const s of difat) { const o = this.off(s); for (let i = 0; i < this.ss / 4; i++) this.fat.push(this.dv.getUint32(o + i * 4, true)); }
    const dir = this.chain(this.dv.getUint32(0x30, true));
    const ddv = new DataView(dir.buffer, dir.byteOffset, dir.byteLength);
    for (let o = 0; o + 128 <= dir.length; o += 128) {
      const nl = ddv.getUint16(o + 64, true); let name = '';
      for (let i = 0; i + 2 < nl && i < 64; i += 2) name += String.fromCharCode(ddv.getUint16(o + i, true));
      this.entries.push({ name, type: dir[o + 66], start: ddv.getUint32(o + 116, true), size: ddv.getUint32(o + 120, true) });
    }
    const root = this.entries.find((e) => e.type === 5);
    if (root) this.mini = this.chain(root.start);
    const mf = this.chain(this.dv.getUint32(0x3c, true));
    const mdv = new DataView(mf.buffer, mf.byteOffset, mf.byteLength);
    for (let i = 0; i + 4 <= mf.length && this.dv.getUint32(0x40, true) > 0; i += 4) this.mfat.push(mdv.getUint32(i, true));
  }
  private off(s: number) { return 512 + s * this.ss; }
  private chain(start: number): Uint8Array {
    const parts: Uint8Array[] = []; let s = start; let guard = 0;
    while (s !== END && s !== FREE && s < this.fat.length + 1 && guard++ < 1_000_000) {
      const o = this.off(s); if (o + this.ss > this.b.length) break;
      parts.push(this.b.subarray(o, o + this.ss)); s = this.fat[s];
      if (s === undefined) break;
    }
    return concat(parts);
  }
  private miniChain(start: number, size: number): Uint8Array {
    const parts: Uint8Array[] = []; let s = start; let guard = 0;
    while (s !== END && s !== FREE && guard++ < 1_000_000) {
      const o = s * this.mss; if (o + this.mss > this.mini.length) break;
      parts.push(this.mini.subarray(o, o + this.mss)); s = this.mfat[s];
      if (s === undefined) break;
    }
    return concat(parts).subarray(0, size);
  }
  stream(name: string): Uint8Array | null {
    const e = this.entries.find((x) => x.type === 2 && x.name === name); if (!e) return null;
    return e.size < this.cutoff ? this.miniChain(e.start, e.size) : this.chain(e.start).subarray(0, e.size);
  }
}

function concat(parts: Uint8Array[]): Uint8Array {
  const n = parts.reduce((s, p) => s + p.length, 0); const out = new Uint8Array(n); let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

/** Bóc chữ thô từ .doc. Ném lỗi nếu không phải tệp Word 97-2003 đọc được. */
export function doc97ToText(bytes: Uint8Array): string {
  if (!isDoc97(bytes)) throw new Error('Không phải tệp Word 97-2003');
  const cfb = new Cfb(bytes);
  const wd = cfb.stream('WordDocument'); if (!wd || wd.length < 0x1aa) throw new Error('Tệp .doc không có luồng WordDocument');
  const wdv = new DataView(wd.buffer, wd.byteOffset, wd.byteLength);
  if (wdv.getUint16(0, true) !== 0xa5ec) throw new Error('Tệp .doc không đúng định dạng Word');
  const flags = wdv.getUint16(0x0a, true);
  if (flags & 0x0100) throw new Error('Tệp .doc có mật khẩu');
  const tbl = cfb.stream(flags & 0x0200 ? '1Table' : '0Table'); if (!tbl) throw new Error('Tệp .doc không có luồng bảng');
  const fcClx = wdv.getUint32(0x1a2, true); const lcbClx = wdv.getUint32(0x1a6, true);
  const clx = tbl.subarray(fcClx, fcClx + lcbClx);
  const cdv = new DataView(clx.buffer, clx.byteOffset, clx.byteLength);
  let i = 0;
  while (i < clx.length && clx[i] === 0x01) i += 3 + cdv.getUint16(i + 1, true);
  if (clx[i] !== 0x02) throw new Error('Tệp .doc không có bảng mảnh chữ');
  const lcb = cdv.getUint32(i + 1, true); const p = i + 5; const n = (lcb - 4) / 12;
  let out = '';
  for (let k = 0; k < n; k++) {
    const cp0 = cdv.getUint32(p + k * 4, true); const cp1 = cdv.getUint32(p + (k + 1) * 4, true);
    const pcd = p + (n + 1) * 4 + k * 8; const fcv = cdv.getUint32(pcd + 2, true);
    const len = cp1 - cp0; if (len <= 0) continue;
    if (fcv & 0x40000000) {
      const fc = (fcv & 0x3fffffff) / 2;
      for (let j = 0; j < len && fc + j < wd.length; j++) { const c = wd[fc + j]; out += String.fromCharCode(CP1252[c] ?? c); }
    } else {
      const fc = fcv & 0x3fffffff;
      for (let j = 0; j < len && fc + j * 2 + 1 < wd.length; j++) out += String.fromCharCode(wdv.getUint16(fc + j * 2, true));
    }
  }
  return cleanWordText(out);
}

/** Bỏ mã trường (giữ kết quả), đổi dấu ngắt đoạn, ô bảng sang xuống dòng, bỏ ký tự điều khiển. */
export function cleanWordText(s: string): string {
  let r = ''; const stack: boolean[] = [];
  for (const ch of s) {
    const c = ch.charCodeAt(0);
    if (c === 0x13) { stack.push(true); continue; }
    if (c === 0x14) { if (stack.length) stack[stack.length - 1] = false; continue; }
    if (c === 0x15) { stack.pop(); continue; }
    if (stack.some((x) => x)) continue;
    if (c === 0x0d || c === 0x0b || c === 0x0c || c === 0x07) { r += '\n'; continue; }
    if (c === 0x09) { r += '\t'; continue; }
    if (c < 0x20) continue;
    r += ch;
  }
  return r.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n');
}
