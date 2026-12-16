// Tìm kiếm theo nghĩa: mô hình multilingual-e5-small chạy cục bộ bằng onnxruntime (không cần mạng, không gọi dịch vụ ngoài).
// Vector chỉ dùng để XẾP HẠNG bản ghi có sẵn trong kho; câu trả lời vẫn trích nguyên văn từ kho.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { Tokenizer } from '@huggingface/tokenizers';
import type { Db } from '../main/db';
import { stripOcrTag } from '../shared/text';

export const DIM = 384;
const MAX_TOKENS = 512;
export const VEC_MODEL = 'multilingual-e5-small-q8';

export interface Embedder { embed(texts: string[], kind: 'query' | 'passage'): Promise<Float32Array[]>; close(): Promise<void> }

export function findEmbedDir(cands: string[]): string | null {
  for (const d of cands) if (d && fs.existsSync(path.join(d, 'model_quantized.onnx')) && fs.existsSync(path.join(d, 'tokenizer.json'))) return d;
  return null;
}

export async function createEmbedder(dir: string): Promise<Embedder> {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const ort = require('onnxruntime-node');
  const tok = new Tokenizer(JSON.parse(fs.readFileSync(path.join(dir, 'tokenizer.json'), 'utf8')), JSON.parse(fs.readFileSync(path.join(dir, 'tokenizer_config.json'), 'utf8')));
  const session = await ort.InferenceSession.create(path.join(dir, 'model_quantized.onnx'), { intraOpNumThreads: 2, graphOptimizationLevel: 'all' });
  const needsType = session.inputNames.includes('token_type_ids');
  async function one(batch: string[]): Promise<Float32Array[]> {
    const enc = batch.map((t) => {
      let ids = tok.encode(t).ids as number[];
      if (ids.length > MAX_TOKENS) ids = [...ids.slice(0, MAX_TOKENS - 1), ids[ids.length - 1]];
      return ids;
    });
    const L = Math.max(...enc.map((x) => x.length));
    const n = enc.length;
    const ids = new BigInt64Array(n * L); const mask = new BigInt64Array(n * L);
    enc.forEach((e, i) => e.forEach((v, j) => { ids[i * L + j] = BigInt(v); mask[i * L + j] = 1n; }));
    const feeds: Record<string, any> = { input_ids: new ort.Tensor('int64', ids, [n, L]), attention_mask: new ort.Tensor('int64', mask, [n, L]) };
    if (needsType) feeds.token_type_ids = new ort.Tensor('int64', new BigInt64Array(n * L), [n, L]);
    const out = await session.run(feeds);
    const h = (out.last_hidden_state || out[session.outputNames[0]]).data as Float32Array;
    const res: Float32Array[] = [];
    for (let i = 0; i < n; i++) {
      const v = new Float32Array(DIM); let c = 0;
      for (let j = 0; j < L; j++) { if (!mask[i * L + j]) continue; c++; const o = (i * L + j) * DIM; for (let k = 0; k < DIM; k++) v[k] += h[o + k]; }
      let norm = 0; for (let k = 0; k < DIM; k++) { v[k] /= c; norm += v[k] * v[k]; }
      norm = Math.sqrt(norm) || 1; for (let k = 0; k < DIM; k++) v[k] /= norm;
      res.push(v);
    }
    return res;
  }
  return {
    async embed(texts, kind) {
      const pre = kind === 'query' ? 'query: ' : 'passage: ';
      const out: Float32Array[] = [];
      for (let i = 0; i < texts.length; i += 8) out.push(...await one(texts.slice(i, i + 8).map((t) => pre + t)));
      return out;
    },
    async close() { try { await session.release?.(); } catch { /* */ } },
  };
}

export const lawPassage = (r: any) => `${r.tieu_de || ''}. ${r.ten_van_ban || ''}. ${stripOcrTag(r.noi_dung || '')}`.replace(/\s+/g, ' ').slice(0, 1800);
export const casePassage = (r: any) => `${r.ten || ''}. ${r.tom_tat || ''}. ${stripOcrTag(r.noi_dung_an_le || r.nhan_dinh || '')}`.replace(/\s+/g, ' ').slice(0, 1800);
const h = (s: string) => createHash('sha1').update(VEC_MODEL + '|' + s).digest('hex');

export function toBlob(v: Float32Array): Uint8Array { return new Uint8Array(v.buffer.slice(v.byteOffset, v.byteOffset + v.byteLength)); }
export function fromBlob(b: Uint8Array): Float32Array { return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)); }

/** Tính vector cho điều luật / vụ án mới hoặc đã đổi nội dung. Trả về số bản ghi đã tính. */
export async function ensureVectors(db: Db, emb: Embedder, log: (m: string) => void = () => {}): Promise<number> {
  const jobs: { table: string; id: number; text: string; hash: string }[] = [];
  const laws = db.all(`SELECT d.id, d.tieu_de, d.noi_dung, COALESCE(v.ten,'') AS ten_van_ban, x.hash AS vh FROM dieu_luat d
    LEFT JOIN van_ban v ON v.so_hieu_chuan = lower(d.so_hieu_van_ban) AND v.nguon = d.nguon LEFT JOIN vec_dieu_luat x ON x.ref_id = d.id`);
  for (const r of laws) { const t = lawPassage(r); const hh = h(t); if (r.vh !== hh) jobs.push({ table: 'vec_dieu_luat', id: r.id, text: t, hash: hh }); }
  const cases = db.all('SELECT a.id, a.ten, a.tom_tat, a.noi_dung_an_le, a.nhan_dinh, x.hash AS vh FROM vu_an a LEFT JOIN vec_vu_an x ON x.ref_id = a.id');
  for (const r of cases) { const t = casePassage(r); const hh = h(t); if (r.vh !== hh) jobs.push({ table: 'vec_vu_an', id: r.id, text: t, hash: hh }); }
  db.run('DELETE FROM vec_dieu_luat WHERE ref_id NOT IN (SELECT id FROM dieu_luat)');
  db.run('DELETE FROM vec_vu_an WHERE ref_id NOT IN (SELECT id FROM vu_an)');
  if (!jobs.length) return 0;
  log(`Tính vector tìm kiếm theo nghĩa cho ${jobs.length} bản ghi…`);
  const t0 = Date.now();
  for (let i = 0; i < jobs.length; i += 32) {
    const part = jobs.slice(i, i + 32);
    const vs = await emb.embed(part.map((j) => j.text), 'passage');
    part.forEach((j, k) => db.run(`INSERT INTO ${j.table}(ref_id, hash, v) VALUES(?,?,?) ON CONFLICT(ref_id) DO UPDATE SET hash=excluded.hash, v=excluded.v`, [j.id, j.hash, toBlob(vs[k])]));
    if ((i / 32) % 20 === 0) log(`  vector ${Math.min(i + 32, jobs.length)}/${jobs.length} (${Math.round((Date.now() - t0) / 1000)} giây)`);
  }
  db.setMeta('chi_muc_can_xay_lai', '1');
  log(`Xong vector: ${jobs.length} bản ghi trong ${Math.round((Date.now() - t0) / 1000)} giây`);
  return jobs.length;
}

export function dot(a: Float32Array, b: Float32Array) { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; }
