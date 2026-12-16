// Tải mô hình tìm kiếm theo nghĩa multilingual-e5-small (bản ONNX lượng tử hóa, giấy phép MIT) vào resources/embed/.
// Mô hình chạy hoàn toàn trong máy; chỉ tải một lần khi build. Kiểm tra SHA-256 cố định (nếu đã ghim).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const REPO = 'Xenova/multilingual-e5-small';
const REV = 'main';
// SHA-256 ghim sau lần tải đầu tiên trên máy build. Rỗng = in mã băm ra để ghim (không dùng cho bản phát hành).
const FILES = {
  'onnx/model_quantized.onnx': '',
  'tokenizer.json': '',
  'tokenizer_config.json': '',
  'config.json': '',
};

export async function ensureEmbedModel(root) {
  const dir = path.join(root, 'resources', 'embed');
  const hash = (b) => crypto.createHash('sha256').update(b).digest('hex');
  const cacheDir = process.env.EMBED_MODEL_CACHE;
  for (const [f, sha] of Object.entries(FILES)) {
    const out = path.join(dir, path.basename(f));
    if (fs.existsSync(out) && (!sha || hash(fs.readFileSync(out)) === sha)) continue;
    const cache = cacheDir && path.join(cacheDir, path.basename(f));
    let buf = cache && fs.existsSync(cache) ? fs.readFileSync(cache) : null;
    if (!buf || (sha && hash(buf) !== sha)) {
      const url = `https://huggingface.co/${REPO}/resolve/${REV}/${f}`;
      console.log('Tải mô hình tìm kiếm theo nghĩa:', f);
      const res = await fetch(url, { headers: { 'User-Agent': 'TroLyPhapLuat-build' } });
      if (!res.ok) throw new Error(`Không tải được ${f}: HTTP ${res.status}`);
      buf = Buffer.from(await res.arrayBuffer());
      if (sha && hash(buf) !== sha) throw new Error(`${f} sai mã băm SHA-256, dừng lại.`);
      if (cache) { fs.mkdirSync(path.dirname(cache), { recursive: true }); fs.writeFileSync(cache, buf); }
    }
    console.log(`EMBED-SHA256 ${f} ${hash(buf)} ${buf.length}`);
    if (!sha && process.env.EMBED_REQUIRE_PIN === '1') throw new Error(`Chưa ghim SHA-256 cho ${f}`);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(out, buf);
  }
  return dir;
}

if (process.argv[1]?.endsWith('fetch-embed-model.mjs')) {
  await ensureEmbedModel(path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..'));
}
