// Tạo gói seed: chạy thu thập một lần, ghi seed/seed.sqlite và seed/seed-stats.json.
//   node dist/seed-cli.js            -> tạo seed
//   node dist/seed-cli.js --probe    -> chỉ thăm dò, lưu HTML thô vào probe/ để kiểm tra bộ bóc tách
//   node dist/seed-cli.js --update   -> chạy tăng dần trên seed hiện có (kiểm tra chống trùng)
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Db } from './main/db';
import { createEmbedder, ensureVectors, findEmbedDir } from './retrieval/embed';
import { runIngest } from './ingest/runner';
import { dashboard } from './main/queries';
import { PoliteFetcher } from './ingest/http';
import { createOcr, findOcrLangDir } from './ingest/ocr';
import { htmlToText, stripDiacritics } from './shared/text';
import { pdfToText } from './ingest/pdf';
import { decodeNextFlight, parseVbplPage } from './ingest/adapters/vbpl';

const ROOT = path.join(__dirname, '..');
const args = process.argv.slice(2);
const probe = args.includes('--probe');
const update = args.includes('--update');
const outDir = path.join(ROOT, 'seed');
const seedFile = path.join(outDir, 'seed.sqlite');
const probeDir = path.join(ROOT, 'probe');
let FETCH: typeof fetch | undefined;
const MIN_CASES = 30; const MIN_ARTICLES = 50;

/** Kiểm thử A: lấy ngẫu nhiên 5 bản ghi, mở link nguồn, đối chiếu số hiệu và tên có trên trang. */
async function checkLinks() {
  const db = await Db.open(seedFile, path.join(__dirname, 'sql-wasm.wasm'));
  const rows = db.all(`SELECT * FROM (SELECT 'vu_an' bang, so_hieu, ten, nguon_url FROM vu_an UNION ALL
    SELECT 'dieu_luat', d.so_hieu_van_ban, CASE WHEN d.nguon = 'vanbanchinhphu' THEN coalesce(v.ten, '') ELSE d.dieu || '. ' || coalesce(d.tieu_de,'') END,
      d.nguon_url FROM dieu_luat d LEFT JOIN van_ban v ON v.so_hieu = d.so_hieu_van_ban AND v.nguon = d.nguon) ORDER BY random() LIMIT ${Math.max(1, Number(process.env.LINK_SAMPLE || 5))}`);
  // Với vanban.chinhphu.vn, nội dung điều luật nằm trong tệp đính kèm (PDF, có khi phải OCR), trang chi tiết chỉ có
  // số hiệu và tên văn bản. Nên đối chiếu số hiệu + tên văn bản trên trang đó, không đối chiếu tiêu đề điều.
  // Nguồn vbpl.vn có toàn văn trên trang nên vẫn đối chiếu tiêu đề điều như cũ.
  const f = new PoliteFetcher({ log: (m) => console.log(m), fetchImpl: FETCH });
  // Trang công bố bản án có khi viết "515/2025/DS - ST", nên bỏ khoảng trắng quanh "/" và "-" trước khi so.
  const flat = (x: string) => stripDiacritics(String(x || '')).toLowerCase().replace(/\s+/g, ' ').replace(/\s*([/-])\s*/g, '$1');
  const out: any[] = [];
  for (const r of rows) {
    let ok = false; let note = '';
    // Tải tối đa 2 lần (lần 2 sau 15 giây) để phân biệt trang lỗi tạm thời với link sai thật; ghi lại độ dài và tiêu đề trang.
    for (let lan = 1; lan <= 2 && !ok; lan++) {
      try {
        if (lan > 1) await new Promise((res) => setTimeout(res, 15000));
        const res = await f.get(r.nguon_url);
        const title = (res.text.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1] || '').trim().slice(0, 120);
        // vbpl.vn là trang Next.js: số hiệu và toàn văn nằm trong dữ liệu nhúng của chính trang, không nằm trong HTML hiển thị.
        // Dùng cùng bộ đọc như khi thu thập để lấy nội dung trang, rồi mới đối chiếu.
        let page = flat(htmlToText(res.text));
        if (/^https:\/\/vbpl\.vn\//.test(r.nguon_url)) { const d = parseVbplPage(res.text); page += ' ' + flat(`${d.so_hieu} ${d.text}`); }
        const so = flat(r.so_hieu).match(/\d+\/\d{4}\/[a-z0-9-]+|\d+\/\d{4}/)?.[0] || flat(r.so_hieu);
        // Tên ngắn (ví dụ "Bộ Luật Dân sự") có ít từ dài, nên yêu cầu khớp min(3, số từ) từ có ít nhất 3 chữ cái,
        // bỏ dấu câu và phần ngày trong ngoặc. Tên đầy đủ có mặt nguyên cụm trên trang (kể cả thẻ tiêu đề) cũng tính là khớp.
        const tenSach = flat(r.ten).replace(/\([^)]*\)/g, ' ').replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
        const words = tenSach.split(' ').filter((w) => w.length >= 3 && !/^\d+$/.test(w)).slice(0, 6);
        const trang = page + ' ' + flat(title);
        const tenOk = (!!tenSach && trang.includes(tenSach)) || (words.length > 0 && words.filter((w) => trang.includes(w)).length >= Math.min(3, words.length));
        ok = (page + ' ' + flat(title)).includes(so) && tenOk;
        note = `lần ${lan}: so_hieu ${page.includes(so) ? 'khớp' : 'KHÔNG khớp'}, tên ${tenOk ? 'khớp' : 'KHÔNG khớp'}`
          + (ok ? '' : ` (trang dài ${page.length} ký tự, tiêu đề "${title}", đầu trang: ${page.slice(0, 200)})`);
      } catch (e: any) { note = `lần ${lan}: Lỗi tải: ` + (e?.message || e); }
    }
    out.push({ ...r, ok, note });
  }
  fs.writeFileSync(path.join(outDir, 'link-check.json'), JSON.stringify(out, null, 2));
  console.log(JSON.stringify(out, null, 2));
  db.close();
  if (out.some((x) => !x.ok)) process.exitCode = 3;
}

/** Chẩn đoán: tải các URL trong DIAG_EXTRA (tôn trọng robots.txt, giãn cách 2 giây), in tiêu đề, liên kết, khung nhúng và chữ.
 *  Với sitemap .xml: in các <loc> khớp DIAG_GREP và tải thử 2 trang đầu. Với PDF: bóc chữ. */
import { attachmentUrls, searchVbcp } from './ingest/adapters/vanbanchinhphu';
import { splitArticles } from './ingest/adapters/vbpl';
import { normalize } from './shared/text';
async function diag() {
  const f = new PoliteFetcher({ log: (m) => console.log(m), fetchImpl: FETCH });
  const queue = (process.env.DIAG_EXTRA || '').split(/\s+/).filter(Boolean);
  const grep = process.env.DIAG_GREP ? new RegExp(process.env.DIAG_GREP, 'i') : null;
  const max = Number(process.env.DIAG_CHARS || 4000);
  const follow = process.env.DIAG_FOLLOW ? new RegExp(process.env.DIAG_FOLLOW, 'i') : null;
  const seen = new Set<string>(); let sample = false;
  // Thử ô tìm kiếm của vanban.chinhphu.vn: in kết quả, tệp đính kèm và số điều bóc được.
  for (const kw of (process.env.DIAG_VBCP || '').split('|').map((x) => x.trim()).filter(Boolean)) {
    const mini: any = {
      get: (u: string) => f.get(u), tryGet: async (u: string) => { try { return await f.get(u); } catch (e: any) { console.log('LOI', u, e?.message); return null; } },
      tryPost: async (u: string, form: Record<string, string>) => { try { return await f.post(u, form); } catch (e: any) { console.log('LOI POST', u, e?.message); return null; } },
      log: (m: string) => console.log(m),
    };
    const rows = await searchVbcp(mini, kw);
    console.log('VBCP', kw, rows.length, JSON.stringify(rows.slice(0, 12)));
    const hit = rows.find((r) => normalize(r.trich_yeu).includes(normalize(kw.replace(/\s+\d{4}$/, ''))));
    if (!hit) continue;
    const page = await mini.tryGet(hit.url); if (!page) continue;
    const atts = attachmentUrls(page.text, hit.url);
    console.log('VBCPATT', hit.url, JSON.stringify(atts), JSON.stringify((page.text.match(/href\s*=\s*["'][^"']*(?:datafiles|\.pdf|\.doc)[^"']*["']/gi) || []).slice(0, 10)));
    for (const a of atts.filter((x) => /\.pdf$/i.test(x)).slice(0, 3)) {
      const r = await mini.tryGet(a);
      if (r?.bytes) { const t = await pdfToText(r.bytes); console.log('VBCPPDF', r.bytes.length, t.length, splitArticles(t).length, JSON.stringify(t.slice(0, 600)), JSON.stringify(splitArticles(t).slice(0, 3).map((x) => x.dieu + '. ' + x.tieu_de))); }
    }
  }
  while (queue.length) {
    const u = queue.shift()!; seen.add(u);
    try {
      const r = await f.get(u);
      console.log('DIAG', u, r.status, r.contentType, r.bytes ? r.bytes.length + 'B' : r.text.length, '->', r.url);
      if (r.bytes) { const t = await pdfToText(r.bytes); console.log('PDFTEXT', t.length, JSON.stringify(t.slice(0, max))); continue; }
      if (/\.xml(\?|$)/.test(u)) {
        const locs = [...r.text.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].trim());
        if (/<sitemapindex/i.test(r.text)) { console.log('SITEMAPINDEX', JSON.stringify(locs)); queue.push(...locs.filter((l) => !seen.has(l))); continue; }
        const hit = grep ? locs.filter((l) => grep.test(l)) : [];
        console.log('LOCS', u, locs.length, hit.length, JSON.stringify(hit.slice(0, 40)), 'MAU', JSON.stringify(locs.slice(0, 3)));
        for (const h of [...hit.slice(0, 2), ...(sample ? [] : locs.slice(0, 1))]) if (!seen.has(h)) { seen.add(h); queue.push(h); }
        sample = true; continue;
      }
      const title = r.text.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]?.trim() || '';
      const hrefs = [...new Set([...r.text.matchAll(/href\s*=\s*["']([^"'#]+)["']/gi)].map((m) => m[1]).filter((h) => !/\.(css|js|png|jpg|svg|ico|woff2?)(\?|$)/i.test(h)))];
      const embeds = [...r.text.matchAll(/<(?:iframe|embed|object)\b[^>]*>/gi)].map((m) => m[0]);
      console.log('TITLE', JSON.stringify(htmlToText(title)));
      console.log('HREFS', hrefs.length, JSON.stringify(hrefs.slice(0, 120)));
      console.log('EMBED', JSON.stringify(embeds));
      if (follow) for (const h of hrefs.filter((x) => follow.test(x)).slice(0, 3)) { const a = new URL(h.replace(/&amp;/g, '&'), r.url).toString(); if (!seen.has(a)) { seen.add(a); queue.push(a); } }
      const txt = htmlToText(r.text);
      console.log('TEXT', txt.length, JSON.stringify(txt.slice(0, max)));
      const rawRe = process.env.DIAG_RAWRE ? new RegExp(process.env.DIAG_RAWRE, 'giu') : null;
      if (rawRe) console.log('RAWRE', JSON.stringify([...new Set([...r.text.matchAll(rawRe)].map((m) => m[0]))].slice(0, 60)));
      console.log('RAWINFO', JSON.stringify({ next_f: (r.text.match(/__next_f\.push/g) || []).length, next_data: /__NEXT_DATA__/.test(r.text), scripts: (r.text.match(/<script/gi) || []).length }));
      const ri = r.text.search(/Điều\s*(?:<[^>]+>\s*)*1\s*(?:<[^>]+>\s*)*\./u);
      if (ri >= 0) console.log('RAWSNIP', JSON.stringify(r.text.slice(Math.max(0, ri - 800), ri + 2500)));
      for (const k of ['Tình trạng', 'hiệu lực', 'Số ký hiệu', 'Ngày ban hành']) { const j = r.text.indexOf(k); if (j >= 0) console.log('RAWKEY', k, JSON.stringify(r.text.slice(Math.max(0, j - 300), j + 600))); }
      if (/__next_f\.push/.test(r.text)) {
        const flight = decodeNextFlight(r.text);
        console.log('FLIGHT', flight.length);
        for (const k of (process.env.DIAG_KEY || '').split('|').filter(Boolean)) {
          let j = -1; let c = 0;
          while ((j = flight.indexOf(k, j + 1)) >= 0 && c++ < 4) console.log('FKEY', k, JSON.stringify(flight.slice(Math.max(0, j - 700), j + 700)));
        }
      }
      const dieu = txt.search(/\n\s*Điều\s+1\s*\./u);
      if (dieu > 0) console.log('DIEU1', JSON.stringify(txt.slice(dieu, dieu + 1500)));
    } catch (e: any) { console.log('DIAG', u, 'LOI', e?.constructor?.name, e?.message); }
  }
}

/** Chẩn đoán tìm kiếm: in độ phủ âm tiết và cặp âm tiết của các kết quả đầu cho câu gợi ý và câu trong DIAG_Q. */
async function diagSearch() {
  const db = await Db.open(seedFile, path.join(__dirname, 'sql-wasm.wasm'));
  const { Retrievers } = await import('./retrieval/retrievers');
  const { buildSuggestions } = await import('./main/suggestions');
  const embDir = findEmbedDir([process.env.EMBED_DIR || '', path.join(__dirname, '..', 'resources', 'embed')]);
  const emb = embDir ? await createEmbedder(embDir) : null;
  if (emb) { const t0 = Date.now(); await ensureVectors(db, emb, (m) => console.log(m)); console.log('VECTOR-TIME', Date.now() - t0, 'ms'); }
  const { DomainGate } = await import('./retrieval/domain');
  const gate = emb ? await DomainGate.create(emb) : null;
  const rt = new Retrievers(db);
  const qs = [...buildSuggestions(db, rt).map((x: any) => 'GOIY ' + x.cau_hoi), ...(process.env.DIAG_Q || '').split('|').map((x) => x.trim()).filter(Boolean)];
  for (const q0 of qs) {
    const q = q0.replace(/^GOIY /, '');
    const show = (h: any) => `${h.score.toFixed(2)} u=${h.coverage.toFixed(2)} b=${h.coverage2.toFixed(2)} w=${h.coverageW.toFixed(2)}`;
    const { buildAnswer } = await import('./agent/agent');
    const qv = emb ? (await emb.embed([q], 'query'))[0] : null;
    const dom = qv && gate ? gate.score(qv) : null;
    const a = buildAnswer(rt, q, 'tat_ca', qv, dom);
    if (dom) console.log('  DOMAIN', `legal=${dom.legal.toFixed(3)} other=${dom.other.toFixed(3)}`, dom.isLegal ? 'PHAP-LUAT' : 'NGOAI');
    if (qv) {
      for (const h of rt.semanticLaws(qv, 4)) console.log('  SEM-LAW', h.sim.toFixed(3), h.item.so_hieu_van_ban, h.item.dieu, String(h.item.tieu_de).slice(0, 60));
      for (const h of rt.semanticCases(qv, 'tat_ca', 2)) console.log('  SEM-CASE', h.sim.toFixed(3), String(h.item.so_hieu).slice(0, 40), String(h.item.ten).slice(0, 50));
      console.log('  ANSWER-LAWS', a.luat.map((l: any) => `${l.so_hieu} ${l.dieu} ${String(l.tieu_de || '').slice(0, 50)} [${String(l.ten_van_ban || '').slice(0, 50)}] ${l.cach_tim || l.nguon_ket_qua || ''}`).join(' | '));
    }
    console.log('Q', q0, '=>', a.found ? `CO ${a.luat.length} luat, ${a.vu_an.length} vu an` : 'KHONG TIM THAY');
    const { queryVariants } = await import('./retrieval/query');
    console.log('  VARIANTS', JSON.stringify(queryVariants(q)));
    for (const h of rt.searchLaws(q, 3) as any[]) console.log('  HIT', show(h), h.item.so_hieu_van_ban, h.item.dieu, String(h.item.tieu_de).slice(0, 60));
    for (const h of rt.laws.search(q, undefined, 3) as any[]) console.log('  LAW', show(h), h.item.so_hieu_van_ban, h.item.dieu, String(h.item.tieu_de).slice(0, 60));
    for (const h of rt.cases.search(q, undefined, 3) as any[]) console.log('  CASE', show(h), String(h.item.so_hieu).slice(0, 50), String(h.item.ten).slice(0, 60));
  }
  await emb?.close();
  db.close();
}


/** Chẩn đoán số liệu kho (chỉ đọc): tình trạng hiệu lực, văn bản có điều "hiệu lực thi hành", loại án. */
async function diagStats() {
  const db = await Db.open(seedFile, path.join(__dirname, 'sql-wasm.wasm'));
  const show = (t: string, rows: any[]) => { console.log('== ' + t); for (const r of rows) console.log('  ' + JSON.stringify(r)); };
  show('tinh_trang_hieu_luc', db.all("SELECT nguon, tinh_trang_hieu_luc, COUNT(*) n FROM van_ban GROUP BY nguon, tinh_trang_hieu_luc ORDER BY n DESC"));
  show('van_ban', db.all("SELECT so_hieu, substr(ten,1,90) ten, ngay_ban_hanh, tinh_trang_hieu_luc, nguon, (SELECT COUNT(*) FROM dieu_luat d WHERE d.so_hieu_van_ban=van_ban.so_hieu) dieu FROM van_ban ORDER BY ngay_ban_hanh"));
  show('dieu_hieu_luc', db.all("SELECT so_hieu_van_ban, dieu, tieu_de, substr(replace(noi_dung, char(10), ' '),1,700) nd FROM dieu_luat WHERE tieu_de LIKE '%hiệu lực%' OR tieu_de LIKE '%thi hành%' OR tieu_de LIKE '%chuyển tiếp%' LIMIT 60"));
  show('het_hieu_luc_mentions', db.all("SELECT so_hieu_van_ban, dieu, tieu_de FROM dieu_luat WHERE noi_dung LIKE '%hết hiệu lực%' LIMIT 60"));
  show('loai_an', db.all("SELECT loai_an, nhom, COUNT(*) n FROM vu_an GROUP BY loai_an, nhom ORDER BY n DESC"));
  show('anh_xa_luat', db.all("SELECT ten_trich_dan, so_hieu_van_ban FROM anh_xa_luat LIMIT 80"));
  show('vbpl_sample_doc', db.all("SELECT so_hieu, nguon_url FROM van_ban WHERE nguon='vbpl' LIMIT 5"));
  db.close();
}

/** Bản 1.6.0, chẩn đoán kho (chỉ đọc): điều luật thiếu của các bộ luật lớn, án lệ và liên kết án lệ, trích dẫn án lệ trong bản án. */
async function diagKho() {
  const db = await Db.open(seedFile, path.join(__dirname, 'sql-wasm.wasm'));
  const show = (t: string, rows: any[]) => { console.log('== ' + t); for (const r of rows) console.log('  ' + JSON.stringify(r)); };
  const so = (d: string) => Number(String(d).replace(/^Điều\s+/u, '').match(/^\d+/)?.[0] || NaN);
  for (const v of db.all("SELECT so_hieu_van_ban s, nguon, COUNT(*) n, MIN(nguon_url) url FROM dieu_luat GROUP BY so_hieu_van_ban, nguon HAVING n >= 50 ORDER BY n DESC")) {
    const ns = [...new Set(db.all('SELECT dieu FROM dieu_luat WHERE so_hieu_van_ban=? AND nguon=?', [v.s, v.nguon]).map((r) => so(String(r.dieu))).filter((x) => x > 0))].sort((a, b) => a - b);
    const max = ns[ns.length - 1] || 0; const gaps: string[] = []; let i = 1;
    for (const n of ns) { if (n > i) gaps.push(n - 1 > i ? `${i}-${n - 1}` : String(i)); i = n + 1; }
    console.log('KHO-LUAT', JSON.stringify({ so_hieu: v.s, nguon: v.nguon, so_dieu: v.n, khac_nhau: ns.length, lon_nhat: max, thieu: gaps.slice(0, 40), url: v.url }));
  }
  show('blds_600_700', db.all("SELECT dieu, substr(tieu_de,1,60) t, length(noi_dung) l FROM dieu_luat WHERE so_hieu_van_ban='91/2015/QH13' AND CAST(substr(dieu, 7) AS INTEGER) BETWEEN 600 AND 700 ORDER BY CAST(substr(dieu, 7) AS INTEGER)"));
  show('blds_cuoi', db.all("SELECT dieu, substr(tieu_de,1,60) t, substr(replace(noi_dung, char(10), ' '), -300) cuoi FROM dieu_luat WHERE so_hieu_van_ban='91/2015/QH13' ORDER BY CAST(substr(dieu, 7) AS INTEGER) DESC LIMIT 3"));
  show('loai_blds', db.all("SELECT nguon, url, ly_do, thoi_gian FROM ban_ghi_loai WHERE ly_do LIKE '%91/2015%' OR ly_do LIKE '%Dân sự%' ORDER BY id DESC LIMIT 30"));
  show('anh_xa_dan_su', db.all("SELECT * FROM anh_xa_luat WHERE ten_trich_dan LIKE '%ân sự%'"));
  show('an_le', db.all("SELECT id, so_hieu, substr(ten,1,90) ten, loai_an, length(noi_dung_an_le) lnd, length(nhan_dinh) lnh, dieu_luat_trich, truong_thieu FROM vu_an WHERE loai_ban_ghi='an_le' ORDER BY id"));
  show('an_le_tom_tat_mau', db.all("SELECT so_hieu, substr(replace(tom_tat, char(10), ' | '),1,900) tt FROM vu_an WHERE loai_ban_ghi='an_le' ORDER BY id DESC LIMIT 4"));
  show('ban_an_nhac_an_le', db.all("SELECT id, so_hieu, substr(replace(coalesce(nhan_dinh,'') || ' ' || coalesce(ket_qua,'') || ' ' || coalesce(tom_tat,''), char(10), ' '), max(1, instr(lower(coalesce(nhan_dinh,'') || ' ' || coalesce(ket_qua,'') || ' ' || coalesce(tom_tat,'')), 'án lệ') - 120), 300) ctx FROM vu_an WHERE loai_ban_ghi <> 'an_le' AND lower(coalesce(nhan_dinh,'') || ' ' || coalesce(ket_qua,'') || ' ' || coalesce(tom_tat,'')) LIKE '%án lệ%' LIMIT 30"));
  show('lien_ket', db.all("SELECT l.loai, l.tu_loai, l.den_loai, coalesce(v.loai_ban_ghi,'') tu_ban_ghi, COUNT(*) n FROM lien_ket l LEFT JOIN vu_an v ON l.tu_loai='vu_an' AND v.id = CAST(l.tu AS INTEGER) GROUP BY 1,2,3,4 ORDER BY n DESC"));
  show('tong', db.all("SELECT loai_ban_ghi, nguon, COUNT(*) n FROM vu_an GROUP BY 1,2"));
  db.close();
}

/** Bản 1.6.0, chẩn đoán nguồn: tệp PDF (số trang, lớp chữ, bản OCR đã lưu theo mã băm) và cách phân trang danh sách án lệ. */
async function diagNguon() {
  const f = new PoliteFetcher({ log: (m) => console.log(m), fetchImpl: FETCH });
  const so = (d: string) => Number(String(d).replace(/^Điều\s+/u, '').match(/^\d+/)?.[0] || NaN);
  const tom = (t: string) => {
    const a = splitArticles(t); const ns = [...new Set(a.map((x) => so(x.dieu)).filter((x) => x > 0))].sort((x, y) => x - y);
    return { so_dieu: a.length, khac_nhau: ns.length, dau: ns[0], cuoi: ns[ns.length - 1], co_649_651: [649, 650, 651].filter((n) => ns.includes(n)), cuoi_tieu_de: a.slice(-2).map((x) => x.dieu + '. ' + x.tieu_de.slice(0, 60)) };
  };
  for (const u of (process.env.DIAG_PDF || '').split(/\s+/).filter(Boolean)) {
    try {
      const r = await f.get(u); if (!r.bytes) { console.log('PDF', u, 'không phải tệp nhị phân', r.contentType); continue; }
      const h = crypto.createHash('sha256').update(r.bytes).digest('hex');
      const { getDocumentProxy } = await import('unpdf');
      const doc = await getDocumentProxy(new Uint8Array(r.bytes)); const pages = doc.numPages; await doc.destroy();
      const t = await pdfToText(r.bytes).catch(() => '');
      const cache = process.env.OCR_TEXT_CACHE ? path.join(process.env.OCR_TEXT_CACHE, h + '.txt') : '';
      const o = cache && fs.existsSync(cache) ? fs.readFileSync(cache, 'utf8') : '';
      console.log('PDF', JSON.stringify({ u, bytes: r.bytes.length, sha256: h.slice(0, 16), pages, lop_chu: t.replace(/\s+/g, '').length, lop_chu_dieu: tom(t), ocr_da_luu: !!o, ocr: o ? tom(o) : null }));
      if (o) { const i = o.search(/Điều\s+64[89]/u); console.log('OCR649', JSON.stringify(i >= 0 ? o.slice(i, i + 600) : o.slice(-800))); }
    } catch (e: any) { console.log('PDF', u, 'LOI', e?.message || e); }
  }
  if (process.env.DIAG_ANLE) {
    const DETAIL = /chitietanle\?dDocName=([A-Z0-9]+)/gi;
    const all = new Set<string>();
    for (const tmpl of process.env.DIAG_ANLE.split(/\s+/).filter(Boolean)) {
      for (let p = 0; p < 15; p++) {
        const u = tmpl.replace('{p}', String(p));
        const r = await f.get(u).catch((e) => { console.log('ANLE LOI', u, e?.message); return null; }); if (!r) break;
        const ids = [...new Set([...r.text.matchAll(DETAIL)].map((m) => m[1]))];
        const moi = ids.filter((x) => !all.has(x)); moi.forEach((x) => all.add(x));
        const nav = [...new Set([...r.text.matchAll(/(?:selectedPage|page|trang)[^"'<>]{0,80}/gi)].map((m) => m[0]))].slice(0, 12);
        console.log('ANLE', JSON.stringify({ u, so_lien_ket: ids.length, moi: moi.length, tong: all.size, nav: p === 0 ? nav : undefined, js: p === 0 ? [...new Set([...r.text.matchAll(/on[a-z]+="[^"]*(?:age|trang)[^"]*"/gi)].map((m) => m[0]))].slice(0, 6) : undefined }));
        if ((p > 0 && !moi.length) || !tmpl.includes("{p}")) break;
      }
    }
  }
}

async function main() {
  if (args.includes('--diag-kho')) return diagKho();
  if (args.includes('--diag-nguon')) return diagNguon();
  if (args.includes('--diag-stats')) return diagStats();
  if (args.includes('--diag-search')) return diagSearch();
  if (args.includes('--diag')) return diag();
  if (args.includes('--check-links')) return checkLinks();
  fs.mkdirSync(outDir, { recursive: true });
  if (probe) fs.mkdirSync(probeDir, { recursive: true });
  if (!update && !probe && fs.existsSync(seedFile)) fs.renameSync(seedFile, seedFile + '.bak');
  const db = await Db.open(probe ? null : seedFile, path.join(__dirname, 'sql-wasm.wasm'));
  const log = (m: string) => console.log(new Date().toISOString().slice(11, 19), m);
  const langDir = findOcrLangDir([process.env.OCR_LANG_DIR || '', path.join(__dirname, '..', 'resources', 'ocr')]);
  if (!langDir) log('OCR: không có resources/ocr/vie.traineddata, PDF ảnh quét sẽ để trống và đánh dấu');
  const ocrEngine = langDir ? createOcr({ langDir, log, maxPages: Number(process.env.OCR_MAX_PAGES || 400) }) : null;
  // Lưu kết quả OCR theo mã băm của tệp PDF để lần chạy lại (ví dụ máy mất kết nối giữa chừng) không phải nhận dạng lại.
  const ocrCacheDir = process.env.OCR_TEXT_CACHE || '';
  const ocrFn = ocrEngine && (async (bytes: Uint8Array, label?: string) => {
    const f = ocrCacheDir && path.join(ocrCacheDir, crypto.createHash('sha256').update(bytes).digest('hex') + '.txt');
    if (f && fs.existsSync(f)) { log(`OCR ${label}: dùng kết quả đã nhận dạng trước`); return fs.readFileSync(f, 'utf8'); }
    const t = await ocrEngine.ocr(bytes, label);
    if (f && t) { fs.mkdirSync(ocrCacheDir, { recursive: true }); fs.writeFileSync(f, t, 'utf8'); }
    return t;
  });
  const sum = await runIngest(db, {
    ocr: ocrFn || undefined,
    trigger: probe ? 'tham_do' : update ? 'kiem_tra_tang_dan' : 'tao_seed',
    maxCases: probe ? 3 : Number(process.env.SEED_MAX_CASES || 45),
    maxListPages: probe ? 2 : Number(process.env.SEED_MAX_LIST_PAGES || 6),
    full: !update,
    log,
    fetcher: new PoliteFetcher({ log, fetchImpl: FETCH }),
    saveRaw: probe ? (name, body) => fs.writeFileSync(path.join(probeDir, name), body) : undefined,
  }).finally(() => ocrEngine?.close());
  const d = dashboard(db);
  const byNguon = db.all('SELECT nguon, COUNT(*) n FROM vu_an GROUP BY nguon').concat(db.all("SELECT nguon || ' (điều luật)' AS nguon, COUNT(*) n FROM dieu_luat GROUP BY nguon"), db.all("SELECT nguon || ' (văn bản)' AS nguon, COUNT(*) n FROM van_ban GROUP BY nguon"));
  const rejected = db.all('SELECT nguon, ly_do, COUNT(*) n FROM ban_ghi_loai GROUP BY nguon, ly_do ORDER BY n DESC');
  const dup = db.all('SELECT so_hieu_chuan, nguon, COUNT(*) n FROM vu_an GROUP BY so_hieu_chuan, nguon HAVING n>1')
    .concat(db.all('SELECT so_hieu_van_ban, dieu, khoan, nguon, COUNT(*) n FROM dieu_luat GROUP BY so_hieu_van_ban, dieu, khoan, nguon HAVING n>1'))
    .concat(db.all('SELECT so_hieu, nguon, COUNT(*) n FROM van_ban GROUP BY so_hieu, nguon HAVING n>1'));
  const noUrl = Number(db.get("SELECT (SELECT COUNT(*) FROM vu_an WHERE nguon_url='') + (SELECT COUNT(*) FROM dieu_luat WHERE nguon_url='') + (SELECT COUNT(*) FROM van_ban WHERE nguon_url='') AS n")!.n);
  const stats = { tao_luc: new Date().toISOString(), lan_chay: sum, kpi: d.kpi, theo_nguon: byNguon, bi_loai: rejected, trung_lap: dup.length, thieu_link_nguon: noUrl,
    dat_chi_tieu: { vu_an: d.kpi.tong_vu_an >= MIN_CASES, dieu_luat: d.kpi.tong_dieu_luat >= MIN_ARTICLES } };
  if (!probe) {
    // Vector tìm theo nghĩa đi kèm seed, để máy người dùng không phải tính lại.
    const embDir = findEmbedDir([process.env.EMBED_DIR || '', path.join(__dirname, '..', 'resources', 'embed')]);
    if (embDir) { const emb = await createEmbedder(embDir); try { await ensureVectors(db, emb, log); } finally { await emb.close(); } }
    else if (process.env.EMBED_REQUIRED === '1') { console.error('THIẾU MÔ HÌNH TÌM THEO NGHĨA'); process.exitCode = 4; }
    else log('Không có mô hình tìm theo nghĩa: seed không có vector');
    (stats as any).vector = { dieu_luat: Number(db.get('SELECT COUNT(*) n FROM vec_dieu_luat')!.n), vu_an: Number(db.get('SELECT COUNT(*) n FROM vec_vu_an')!.n) };
    // --bump-seed: lần cập nhật này tạo gói seed mới (máy người dùng nạp lại khi nâng cấp).
    if (!update || args.includes('--bump-seed')) db.setMeta('seed_tao_luc', stats.tao_luc);
    (stats as any).phien_ban_cu = db.all('SELECT so_hieu FROM phien_ban_cu').map((r) => r.so_hieu);
    db.run("UPDATE lan_chay SET trang_thai='seed' WHERE kich_hoat='tao_seed' AND trang_thai='xong'");
    db.flushNow();
    fs.writeFileSync(path.join(outDir, update ? 'update-stats.json' : 'seed-stats.json'), JSON.stringify(stats, null, 2));
  } else {
    fs.writeFileSync(path.join(probeDir, 'probe-stats.json'), JSON.stringify(stats, null, 2));
    for (const r of db.all('SELECT so_hieu, loai_ban_ghi, loai_an, nhom, cap_xet_xu, toa_an, ngay, ket_qua_nhom, truong_thieu, dieu_luat_trich, nguon_url, length(nhan_dinh) ln, length(noi_dung_an_le) lnd FROM vu_an')) console.log('REC', JSON.stringify(r));
    for (const r of db.all('SELECT so_hieu, ten, loai, ngay_ban_hanh, tinh_trang_hieu_luc, truong_thieu, nguon_url FROM van_ban LIMIT 5')) console.log('VB', JSON.stringify(r));
  }
    // Mẫu kiểm tra chất lượng nhận dạng chữ (OCR): vài điều luật và đoạn án lệ lấy từ ảnh quét.
    for (const r of db.all("SELECT so_hieu_van_ban, dieu, tieu_de, substr(noi_dung, 1, 420) nd FROM dieu_luat WHERE noi_dung LIKE '[Bản nhận dạng chữ (OCR)%' LIMIT 6")) console.log('OCRDIEU', JSON.stringify(r));
    for (const r of db.all("SELECT so_hieu, substr(noi_dung_an_le, 1, 520) nd FROM vu_an WHERE noi_dung_an_le LIKE '[Bản nhận dạng chữ (OCR)%' LIMIT 3")) console.log('OCRANLE', JSON.stringify(r));
  console.log(JSON.stringify(stats, null, 2));
  db.close();
  if (!probe && !update && (!stats.dat_chi_tieu.vu_an || !stats.dat_chi_tieu.dieu_luat)) { console.error('CHƯA ĐẠT CHỈ TIÊU SEED'); process.exitCode = 2; }
  // Seed phải có bản ghi từ cả hai nguồn vụ án; nguồn nào trả 0 (ví dụ trang quá thời gian chờ) thì không đóng gói seed đó.
  const thieuNguon = !probe && !update ? ['anle', 'congbobanan'].filter((n) => !byNguon.some((x: any) => x.nguon === n && Number(x.n) > 0)) : [];
  if (thieuNguon.length) { console.error(`SEED THIẾU NGUỒN: ${thieuNguon.join(', ')}`); process.exitCode = 3; }
}
/** Chạy CLI. fetchImpl: dùng net.fetch của Electron (ngăn xếp mạng Chromium, chứng chỉ hệ thống Windows). */
export async function runCli(fetchImpl?: typeof fetch) { FETCH = fetchImpl; await main(); }
if (require.main === module && !process.versions.electron) runCli().catch((e) => { console.error(e); process.exit(1); });
