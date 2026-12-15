// Chỉ mục tìm kiếm cục bộ: BM25 trên âm tiết + cặp âm tiết, không cần mạng hay LLM.
import { tokenize } from '../shared/text';

export interface Hit<T> { item: T; score: number }

export class Bm25<T> {
  private docs: { item: T; tf: Map<string, number>; len: number }[] = [];
  private df = new Map<string, number>();
  private avg = 1;
  constructor(private k1 = 1.4, private b = 0.7) {}

  add(item: T, fields: { text: string; weight: number }[]) {
    const tf = new Map<string, number>(); let len = 0;
    for (const f of fields) for (const t of tokenize(f.text)) { tf.set(t, (tf.get(t) || 0) + f.weight); len += f.weight; }
    for (const t of tf.keys()) this.df.set(t, (this.df.get(t) || 0) + 1);
    this.docs.push({ item, tf, len });
  }
  finish() { this.avg = this.docs.reduce((a, d) => a + d.len, 0) / Math.max(1, this.docs.length); }
  get size() { return this.docs.length; }

  /** Điểm chuẩn hóa: tỷ lệ từ khóa trong câu hỏi xuất hiện (0..1) + BM25. */
  search(query: string, filter?: (x: T) => boolean, limit = 5): Hit<T>[] & { coverage?: number } {
    const q = [...new Set(tokenize(query))];
    const N = this.docs.length;
    // Độ phủ có trọng số: từ hiếm (hoặc không có trong kho) nặng hơn từ phổ biến.
    const idfOf = (t: string) => { const df = this.df.get(t) || 0; return Math.log(1 + (N - df + 0.5) / (df + 0.5)); };
    const out: (Hit<T> & { cov: number; cov2: number; covw: number })[] = [];
    for (const d of this.docs) {
      if (filter && !filter(d.item)) continue;
      let s = 0; let hit = 0; let qUni = 0; let hitBi = 0; let qBi = 0; let wHit = 0; let wAll = 0;
      for (const t of q) {
        const isUni = !t.includes('_'); if (isUni) qUni++; else qBi++;
        const wt = idfOf(t); wAll += wt;
        const f = d.tf.get(t); if (!f) continue;
        wHit += wt;
        if (isUni) hit++; else hitBi++;
        const df = this.df.get(t) || 0;
        const idf = Math.log(1 + (N - df + 0.5) / (df + 0.5));
        s += idf * (f * (this.k1 + 1)) / (f + this.k1 * (1 - this.b + (this.b * d.len) / this.avg));
      }
      if (s > 0) out.push({ item: d.item, score: s, cov: qUni ? hit / qUni : 0, cov2: qBi ? hitBi / qBi : 1, covw: wAll ? wHit / wAll : 0 });
    }
    out.sort((a, b) => b.score - a.score);
    return out.slice(0, limit).map((x) => ({ item: x.item, score: x.score, coverage: x.cov, coverage2: x.cov2, coverageW: x.covw } as any));
  }
}
