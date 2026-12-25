// Adapter Hệ thống văn bản Chính phủ: https://vanban.chinhphu.vn — theo dõi Luật, Bộ luật, Pháp lệnh mới.
import { decodeEntities, htmlToText, normSoHieu, normalize, withOcrTag } from '../../shared/text';
import { pdfTextOrOcr } from './common';
import { doc97ToText, isDoc97 } from '../../shared/doc97';
import { fixLegacyVn } from '../../shared/legacyvn';
import { isRtf, rtfToText } from '../../shared/rtf';
import { docxToText } from '../docx';
import { pdfToText } from '../pdf';
import { isBoLuat, lawKey, splitArticles } from './vbpl';
import type { Adapter, IngestContext } from '../types';

export const VBCP_BASE = 'https://vanban.chinhphu.vn';
/** typegroupid=3: Luật, Pháp lệnh (theo phân loại của cổng). */
export const VBCP_LIST_URLS = [`${VBCP_BASE}/he-thong-van-ban?classid=1&mode=1&typegroupid=3`];

export function parseListing(html: string) {
  const rows: { docid: string; so_hieu: string; ngay: string; trich_yeu: string; url: string }[] = [];
  for (const tr of String(html).split(/<tr[\s>]/i).slice(1)) {
    const ls = [...tr.matchAll(/<a\b[^>]*href\s*=\s*["']([^"']*docid=(\d+)[^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi)];
    if (!ls.length) continue;
    const d = tr.match(/\b(\d{2})\/(\d{2})\/(\d{4})\b/);
    // Ô số hiệu có khi dính liền ngày ban hành ("64/2026/L-CTN03/12/2026"): tách phần số hiệu.
    const raw = htmlToText(ls[0][3]).replace(/\s+/g, ' ').trim();
    const so = normSoHieu(raw.match(/^(\d+\/\d{4}\/[A-ZĐa-zđ0-9-]+?)(?=\s*\d{1,2}\/\d{1,2}\/\d{4}|\s|$)/u)?.[1] || raw);
    const ty = htmlToText(ls.length > 1 ? ls[ls.length - 1][3] : '');
    if (!so || !/\d/.test(so)) continue;
    rows.push({ docid: ls[0][2], so_hieu: so, ngay: d ? `${d[3]}-${d[2]}-${d[1]}` : '', trich_yeu: ty, url: `${VBCP_BASE}/?pageid=27160&docid=${ls[0][2]}` });
  }
  return rows;
}

/** Lấy các trường của biểu mẫu ASP.NET trên trang danh sách (trường ẩn, ô chọn để mặc định). */
export function formFields(html: string): Record<string, string> {
  const f: Record<string, string> = {};
  for (const m of String(html).matchAll(/<input\b([^>]*)>/gi)) {
    const a = m[1];
    const name = a.match(/\bname="([^"]+)"/)?.[1]; if (!name) continue;
    const type = (a.match(/\btype="([^"]+)"/)?.[1] || 'text').toLowerCase();
    if (type === 'hidden') f[name] = decodeEntities(a.match(/\bvalue="([^"]*)"/)?.[1] || '');
  }
  for (const m of String(html).matchAll(/<select\b[^>]*name="([^"]+)"[^>]*>([\s\S]*?)<\/select>/gi)) {
    const sel = m[2].match(/<option[^>]*selected[^>]*value="([^"]*)"/i) || m[2].match(/<option[^>]*value="([^"]*)"/i);
    f[m[1]] = sel ? decodeEntities(sel[1]) : '';
  }
  return f;
}

/** Tìm văn bản bằng biểu mẫu "Tìm kiếm văn bản" công khai của cổng (không đăng nhập). */
export async function searchVbcp(ctx: IngestContext, keyword: string, listUrl = VBCP_LIST_URLS[0]) {
  const page = await ctx.tryGet(listUrl); if (!page || !ctx.tryPost) return [];
  const f = formFields(page.text);
  const kw = Object.keys(f).length ? (page.text.match(/name="([^"]*\$txtSearchKeyword)"/)?.[1] || '') : '';
  const btn = page.text.match(/<input[^>]*type="submit"[^>]*name="([^"]*\$btnSearch)"[^>]*value="([^"]*)"/)?.[1] ? page.text.match(/<input[^>]*type="submit"[^>]*name="([^"]*\$btnSearch)"[^>]*value="([^"]*)"/)! : null;
  if (!kw || !btn) { ctx.log('vanbanchinhphu: không thấy biểu mẫu tìm kiếm'); return []; }
  f[kw] = keyword; f[btn[1]] = decodeEntities(btn[2]);
  const action = decodeEntities(page.text.match(/<form[^>]*id="form1"[^>]*action="([^"]+)"/)?.[1] || page.text.match(/<form[^>]*action="([^"]+)"/)?.[1] || '');
  const res = await ctx.tryPost(new URL(action || listUrl, listUrl).toString(), f);
  if (!res) return [];
  ctx.saveRaw?.(`vbcp-search-${normalize(keyword).replace(/\W+/g, '-').slice(0, 30)}.html`, res.text);
  return parseListing(res.text);
}

/** Đường dẫn tệp toàn văn đính kèm trên trang chi tiết (máy chủ tệp datafiles.chinhphu.vn của cổng). */
export function attachmentUrls(html: string, url: string): string[] {
  const out: string[] = [];
  for (const m of String(html).matchAll(/href\s*=\s*["']([^"']+\.(?:pdf|doc|docx|rtf))["']/gi)) {
    try {
      const u = new URL(decodeEntities(m[1]), url);
      if (u.protocol === 'https:' && (u.host === 'datafiles.chinhphu.vn' || u.host === 'vanban.chinhphu.vn') && !out.includes(u.toString())) out.push(u.toString());
    } catch { /* bỏ qua */ }
  }
  return out.sort((a, b) => Number(!/\.pdf$/i.test(a)) - Number(!/\.pdf$/i.test(b)));
}


/** Bản 1.6.0: tách điều từ chữ nhận dạng (OCR) chịu lỗi tiêu đề: "Điêu 26", "Ðiều 51", thiếu dấu chấm sau số.
 *  Chỉ nhận chuỗi tiêu đề tăng dần dài nhất, mỗi bước tăng 1–8, để loại dòng viện dẫn "Điều 5 của Bộ luật này" nằm đầu dòng. */
export function splitArticlesOcr(text: string): { dieu: string; so: number; tieu_de: string; noi_dung: string }[] {
  const re = /(?:^|\n)[ \t]*(?:Điều|Điêu|Điểu|Điễu|Điếu|Ðiều|Diều|Diêu|Dieu|ĐIỀU)[ \t]+(\d{1,4})([a-zđ]?)[ \t]*[.:,]?[ \t]*([^\n]*)/gu;
  const hits = [...String(text || '').matchAll(re)].map((m) => ({ n: Number(m[1]), suf: m[2] || '', idx: m.index!, len: m[0].length, title: m[3] }))
    .filter((h) => h.n > 0 && !h.suf);
  // Chuỗi tăng dần dài nhất với bước 1..8.
  const best = hits.map(() => 1); const prev = hits.map(() => -1);
  for (let i = 0; i < hits.length; i++) for (let j = Math.max(0, i - 60); j < i; j++) {
    const d = hits[i].n - hits[j].n;
    if (d >= 1 && d <= 8 && best[j] + 1 > best[i]) { best[i] = best[j] + 1; prev[i] = j; }
  }
  let end = -1; for (let i = 0; i < hits.length; i++) if (end < 0 || best[i] > best[end]) end = i;
  const chain: typeof hits = [];
  for (let i = end; i >= 0; i = prev[i]) chain.unshift(hits[i]);
  return chain.map((h, k) => {
    const stop = k + 1 < chain.length ? chain[k + 1].idx : text.length;
    const body = text.slice(h.idx + h.len, stop).replace(/\n(?:Chương|CHƯƠNG|Mục|MỤC|Phần|PHẦN)\s+[^\n]*\n[^\n]*$/u, '').trim();
    return { dieu: `Điều ${h.n}`, so: h.n, tieu_de: h.title.trim().replace(/^[.:,\s]+/, ''), noi_dung: body.slice(0, 6000) };
  });
}

/** Bản 1.6.0: đọc MỌI tệp đính kèm của một bộ luật (toàn văn có khi chia nhiều tệp, mỗi tệp một phần) và gộp điều theo số.
 *  Tệp ảnh quét được nhận dạng chữ (OCR). Điều đã có ở tệp trước thì giữ bản của tệp trước. */
export async function docToanVanBoLuat(ctx: IngestContext, urls: string[], label: string) {
  const theoSo = new Map<number, { dieu: string; tieu_de: string; noi_dung: string; ocr: boolean }>();
  const thu: string[] = []; let ocrAny = false;
  for (const a of urls.slice(0, 6)) {
    const ten = a.split('/').pop() || a;
    const f = await ctx.tryGet(a);
    if (f && !f.bytes && /^\{\\rtf/.test(f.text || '')) f.bytes = new Uint8Array(Buffer.from(f.text, 'utf8'));
    if (!f?.bytes) { thu.push(`${ten}: không tải được`); continue; }
    let text = ''; let ocr = false;
    try {
      if (isDoc97(f.bytes)) text = fixLegacyVn(doc97ToText(f.bytes)).text;
      else if (/^%PDF-/.test(Buffer.from(f.bytes.subarray(0, 5)).toString('latin1'))) ({ text, ocr } = await pdfTextOrOcr(ctx, f.bytes, `${label} (${ten})`));
      else if (isRtf(f.bytes)) text = fixLegacyVn(rtfToText(f.bytes)).text;
      else if (f.bytes[0] === 0x50 && f.bytes[1] === 0x4b) text = fixLegacyVn(docxToText(f.bytes)).text;
      else { thu.push(`${ten}: không phải PDF, Word hoặc RTF`); continue; }
    } catch (e: any) { thu.push(`${ten}: lỗi đọc (${e?.message || e})`); continue; }
    const arts = splitArticlesOcr(text);
    let moi = 0;
    for (const x of arts) if (!theoSo.has(x.so)) { theoSo.set(x.so, { dieu: x.dieu, tieu_de: x.tieu_de, noi_dung: x.noi_dung, ocr }); moi++; }
    if (ocr) ocrAny = true;
    thu.push(`${ten}: ${ocr ? 'OCR' : 'lớp chữ'}, ${arts.length} điều${arts.length ? ` (Điều ${arts[0].so}–${arts[arts.length - 1].so})` : ''}, ${moi} điều mới`);
  }
  const arts = [...theoSo.entries()].sort((a, b) => a[0] - b[0]).map(([so, x]) => ({ so, ...x }));
  return { arts, ocr: ocrAny, thu };
}

/** Bản 1.6.0: bổ sung điều còn thiếu của bộ luật đã có trong kho (đọc lại toàn bộ tệp đính kèm trên cổng).
 *  Chỉ thêm điều chưa có, không ghi đè điều đã có. */
export async function fillIncompleteCodes(ctx: IngestContext) {
  const ds = ctx.incompleteCodes?.() || [];
  ctx.log(`vbcp: bộ luật chưa đủ điều: ${ds.map((d) => `${d.so_hieu} (${d.ly_do})`).join('; ') || 'không có'}`);
  for (const d of ds) {
    const page = await ctx.tryGet(d.nguon_url); if (!page) continue;
    const urls = attachmentUrls(page.text, d.nguon_url);
    const { arts, thu } = await docToanVanBoLuat(ctx, urls, d.so_hieu);
    const co = new Set(d.co);
    const them = arts.filter((a) => !co.has(a.so));
    for (const a of them) ctx.emitDieu({ so_hieu_van_ban: d.so_hieu, dieu: a.dieu, khoan: '', tieu_de: a.tieu_de, noi_dung: a.ocr ? withOcrTag(a.noi_dung) : a.noi_dung, nguon: 'vanbanchinhphu', nguon_url: d.nguon_url });
    ctx.log(`vbcp: ${d.so_hieu} bổ sung ${them.length} điều (${thu.join('; ')})`);
    if (!them.length) ctx.reject(d.nguon_url, `Bổ sung điều ${d.so_hieu}: không tách thêm được điều nào (${thu.join('; ') || 'không có tệp đính kèm'})`);
  }
}

/** Văn bản được trích dẫn nhưng chưa tìm được ở vbpl.vn: tìm trên cổng, lấy toàn văn PDF và các điều được trích. */
async function fillMissingLaws(ctx: IngestContext) {
  const byLaw = new Map<string, { luat: string; dieu: Set<string> }>();
  for (const c of ctx.citedLaws()) {
    if (ctx.mappedLaw?.(c.luat)) continue;
    const k = normalize(c.luat);
    const g = byLaw.get(k) || { luat: c.luat, dieu: new Set<string>() };
    g.dieu.add(c.dieu); byLaw.set(k, g);
  }
  const done = new Map<string, { so_hieu: string; arts: ReturnType<typeof splitArticles>; url: string; ocr: boolean; full?: boolean } | null>();
  for (const law of [...byLaw.values()].slice(0, 10)) {
    const { kw, nam } = lawKey(law.luat);
    if (!/^(Bộ luật|Luật|Pháp lệnh)\s/iu.test(kw) || kw.length < 8) continue;
    const rows = (await searchVbcp(ctx, kw)).filter((r) => normalize(r.trich_yeu).includes(normalize(kw)) && (!nam || r.so_hieu.includes(`/${nam}/`) || r.ngay.startsWith(nam)));
    if (rows.length !== 1) {
      ctx.reject(VBCP_BASE, `"${law.luat}": ${rows.length ? `có ${rows.length} văn bản cùng tên trên vanban.chinhphu.vn, trích dẫn thiếu năm/số hiệu nên không chọn` : 'không tìm thấy trên vbpl.vn và vanban.chinhphu.vn'}`);
      continue;
    }
    const r = rows[0];
    let d = done.get(r.url);
    if (d === undefined) {
      d = null;
      const page = await ctx.tryGet(r.url);
      if (page) {
        let text = ''; let ocr = false; let firstScan: Uint8Array | null = null;
        for (const a of attachmentUrls(page.text, r.url)) {
          if (!/\.pdf$/i.test(a)) continue;
          const f = await ctx.tryGet(a);
          if (!f?.bytes) continue;
          text = await pdfToText(f.bytes).catch(() => '');
          if (text.replace(/\s+/g, '').length >= 200) break;
          text = ''; firstScan ??= f.bytes;
        }
        // Tất cả tệp đính kèm là ảnh quét: nhận dạng chữ một tệp (các tệp thường là cùng một văn bản).
        if (!text && firstScan && ctx.ocr) {
          ({ text, ocr } = await pdfTextOrOcr(ctx, firstScan, r.so_hieu));
        }
        ctx.emitVanBan({
          so_hieu: r.so_hieu, ten: r.trich_yeu, loai: /^Bộ luật/i.test(r.trich_yeu) ? 'Bộ luật' : /^Luật/i.test(r.trich_yeu) ? 'Luật' : /^Pháp lệnh/i.test(r.trich_yeu) ? 'Pháp lệnh' : '',
          co_quan: /QH\d+/.test(r.so_hieu) ? 'Quốc hội' : '', ngay_ban_hanh: r.ngay, ngay_hieu_luc: '', tinh_trang_hieu_luc: '', nguon: 'vanbanchinhphu', nguon_url: r.url,
          noi_dung_trich: text ? (ocr ? withOcrTag(text.slice(0, 2000)) : text.slice(0, 2000)) : r.trich_yeu, truong_thieu: ['Tình trạng hiệu lực', 'Ngày hiệu lực', ...(text ? [] : ['Toàn văn (không bóc được chữ từ tệp đính kèm)'])],
        });
        d = { so_hieu: r.so_hieu, arts: text ? splitArticles(text) : [], url: r.url, ocr, full: isBoLuat(r.trich_yeu) };
        // Bản 1.6.0: bộ luật có thể chia nhiều tệp đính kèm: đọc và gộp mọi tệp (trước đây chỉ đọc tệp đầu).
        if (d.full) {
          const g = await docToanVanBoLuat(ctx, attachmentUrls(page.text, r.url), r.so_hieu);
          if (g.arts.length > d.arts.length) { d.arts = g.arts.map((a) => ({ dieu: a.dieu, tieu_de: a.tieu_de, noi_dung: a.noi_dung })); d.ocr = g.ocr; }
          ctx.log(`vbcp: ${r.so_hieu} các tệp đính kèm: ${g.thu.join('; ')}`);
        }
        // Bộ luật: lấy trọn mọi điều tách được.
        if (d.full) {
          ctx.log(`vbcp: ${d.so_hieu} lấy trọn ${d.arts.length} điều`);
          for (const a of d.arts) ctx.emitDieu({ so_hieu_van_ban: d.so_hieu, dieu: a.dieu, khoan: '', tieu_de: a.tieu_de, noi_dung: d.ocr ? withOcrTag(a.noi_dung) : a.noi_dung, nguon: 'vanbanchinhphu', nguon_url: d.url });
        }
      }
      done.set(r.url, d);
    }
    if (!d) continue;
    ctx.mapLaw(law.luat, d.so_hieu);
    for (const w of law.dieu) {
      const a = d.arts.find((x) => x.dieu === w.replace(/\s+/g, ' '));
      if (a && d.full) continue; // đã lấy trọn ở trên
      if (a) ctx.emitDieu({ so_hieu_van_ban: d.so_hieu, dieu: a.dieu, khoan: '', tieu_de: a.tieu_de, noi_dung: d.ocr ? withOcrTag(a.noi_dung) : a.noi_dung, nguon: 'vanbanchinhphu', nguon_url: d.url });
      else ctx.reject(d.url, `Không tách được ${w} trong ${d.so_hieu}`);
    }
  }
}

/** Ngày có hiệu lực ghi trong chính văn bản (điều "Hiệu lực thi hành"): "có hiệu lực (thi hành) (kể) từ ngày dd tháng mm năm yyyy". */
export function ngayHieuLucTrongVanBan(arts: { tieu_de: string; noi_dung: string }[]): string {
  const doc = (t: string) => {
    const x = String(t || '').replace(/\s+/g, ' ');
    const m = x.match(/có hiệu lực(?: thi hành)?(?: kể)? từ ngày (\d{1,2}) tháng (\d{1,2}) năm (\d{4})/iu)
      || x.match(/có hiệu lực(?: thi hành)?(?: kể)? từ ngày (\d{1,2})\s*[/.-]\s*(\d{1,2})\s*[/.-]\s*(\d{4})/iu);
    return m && +m[1] >= 1 && +m[1] <= 31 && +m[2] >= 1 && +m[2] <= 12 ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : '';
  };
  // Điều có tiêu đề "Hiệu lực thi hành" trước; bản OCR có thể đọc sai tiêu đề nên thử tiếp các điều ghi "(Bộ) luật này có hiệu lực".
  for (const a of arts) if (/hiệu lực|thi hành/i.test(a.tieu_de || '')) { const d = doc(a.noi_dung); if (d) return d; }
  for (const a of arts) if (/luật này có hiệu lực/iu.test(String(a.noi_dung || '').replace(/\s+/g, ' '))) { const d = doc(a.noi_dung); if (d) return d; }
  return '';
}

/** Bản 1.5.1: đọc toàn văn bản cũ từ các tệp đính kèm, chọn tệp tách được nhiều điều nhất.
 *  - PDF: lớp chữ; chữ phông TCVN3 được đổi sang Unicode; tách được dưới 10 điều thì nhận dạng chữ (OCR).
 *  - Word 97-2003 (.doc), Word .docx, RTF: bóc chữ, đổi TCVN3 nếu cần.
 *  thu: ghi lại từng tệp đã thử để báo lý do khi không đưa vào kho. */
export async function docToanVanCu(ctx: IngestContext, urls: string[], label: string) {
  let best = { text: '', ocr: false, arts: [] as ReturnType<typeof splitArticles> };
  const thu: string[] = [];
  for (const a of urls.slice(0, 4)) {
    const ten = a.split('/').pop() || a;
    const f = await ctx.tryGet(a);
    // Tệp RTF có thể được trả về dạng chữ (text/rtf): dùng lại dạng byte.
    if (f && !f.bytes && /^\{\\rtf/.test(f.text || '')) f.bytes = new Uint8Array(Buffer.from(f.text, 'utf8'));
    if (!f?.bytes) { thu.push(`${ten}: không tải được`); continue; }
    let text = ''; let ocr = false; let ghi = '';
    try {
      if (isDoc97(f.bytes)) {
        const fx = fixLegacyVn(doc97ToText(f.bytes)); text = fx.text; ghi = `Word 97-2003${fx.doi ? ', đổi phông TCVN3' : ''}`;
      } else if (/^%PDF-/.test(Buffer.from(f.bytes.subarray(0, 5)).toString('latin1'))) {
        ({ text, ocr } = await pdfTextOrOcr(ctx, f.bytes, label));
        ghi = ocr ? 'PDF ảnh quét, OCR' : 'PDF có lớp chữ';
        if (!ocr && splitArticles(text).length < 10 && ctx.ocr) {
          ctx.log(`${label}: lớp chữ PDF tách được ít điều, nhận dạng chữ (OCR)`);
          const o = await ctx.ocr(f.bytes, label);
          if (splitArticles(o).length > splitArticles(text).length) { text = o; ocr = true; ghi = 'PDF có lớp chữ hỏng, OCR'; }
        }
      } else if (isRtf(f.bytes)) {
        const fx = fixLegacyVn(rtfToText(f.bytes)); text = fx.text; ghi = `RTF${fx.doi ? ', đổi phông TCVN3' : ''}`;
      } else if (f.bytes[0] === 0x50 && f.bytes[1] === 0x4b) {
        const fx = fixLegacyVn(docxToText(f.bytes)); text = fx.text; ghi = `Word .docx${fx.doi ? ', đổi phông TCVN3' : ''}`;
      } else { thu.push(`${ten}: không phải PDF, Word hoặc RTF`); continue; }
    } catch (e: any) { thu.push(`${ten}: lỗi đọc (${e?.message || e})`); continue; }
    const arts = splitArticles(text);
    thu.push(`${ten}: ${ghi}, ${text.replace(/\s+/g, '').length} ký tự, ${arts.length} điều`);
    if (arts.length > best.arts.length) best = { text, ocr, arts };
    if (arts.length >= 10) break;
  }
  return { ...best, thu };
}

/** Bản 1.5.0, luật theo thời điểm: lấy phiên bản cũ mà luật/bộ luật trong kho ghi rõ là hết hiệu lực (vbpl.vn không có các bản
 *  này). Tìm trên biểu mẫu tìm kiếm của cổng theo tên luật mới và theo số hiệu, chỉ nhận dòng có đúng số hiệu; lấy toàn văn từ
 *  tệp đính kèm (thường là ảnh quét, nhận dạng chữ OCR, có đánh dấu). Kho đã có văn bản thì không tải lại. */
export async function fillOldVersions(ctx: IngestContext) {
  const targets = ctx.oldTargets?.() || [];
  ctx.log(`vbcp: phiên bản cũ cần lấy: ${targets.map((t) => `${t.so_hieu} (thay bằng ${t.thay_bang})`).join(', ') || 'không có'}`);
  for (const t of targets) {
    const want = normSoHieu(t.so_hieu).toLowerCase();
    const tenGoc = (t.ten_moi || '').replace(/\s+(số|năm)\s+.*$/iu, '').replace(/\(.*$/, '').trim();
    let row: ReturnType<typeof parseListing>[number] | undefined;
    for (const kw of [t.so_hieu, tenGoc].filter((x) => x && x.length >= 6)) {
      row = (await searchVbcp(ctx, kw)).find((r) => normSoHieu(r.so_hieu).toLowerCase() === want);
      if (row) break;
    }
    if (!row) { ctx.reject(VBCP_BASE, `Phiên bản cũ ${t.so_hieu}: không tìm thấy đúng số hiệu trên vanban.chinhphu.vn`); continue; }
    const page = await ctx.tryGet(row.url); if (!page) continue;
    const { text, ocr, arts, thu } = await docToanVanCu(ctx, attachmentUrls(page.text, row.url), row.so_hieu);
    if (arts.length < 10) { ctx.reject(row.url, `Phiên bản cũ ${row.so_hieu}: chỉ tách được ${arts.length} điều từ tệp đính kèm${ocr ? ' (OCR)' : ''}, không đưa vào kho (${thu.join('; ') || 'không có tệp PDF hoặc Word'})`); continue; }
    const hl = ngayHieuLucTrongVanBan(arts);
    ctx.emitVanBan({
      so_hieu: row.so_hieu, ten: row.trich_yeu, loai: /^Bộ luật/i.test(row.trich_yeu) ? 'Bộ luật' : /^Luật/i.test(row.trich_yeu) ? 'Luật' : '',
      co_quan: 'Quốc hội', ngay_ban_hanh: row.ngay, ngay_hieu_luc: hl, tinh_trang_hieu_luc: '', nguon: 'vanbanchinhphu', nguon_url: row.url,
      noi_dung_trich: ocr ? withOcrTag(text.slice(0, 2000)) : text.slice(0, 2000), truong_thieu: ['Tình trạng hiệu lực', ...(hl ? [] : ['Ngày hiệu lực'])],
    });
    const seen = new Set<string>();
    for (const a of arts) { if (seen.has(a.dieu)) continue; seen.add(a.dieu); ctx.emitDieu({ so_hieu_van_ban: row.so_hieu, dieu: a.dieu, khoan: '', tieu_de: a.tieu_de, noi_dung: ocr ? withOcrTag(a.noi_dung) : a.noi_dung, nguon: 'vanbanchinhphu', nguon_url: row.url }); }
    ctx.markOld?.(row.so_hieu, `Phiên bản cũ, ${t.can_cu} ghi hết hiệu lực; toàn văn từ vanban.chinhphu.vn${ocr ? ' (OCR)' : ''}`);
    ctx.log(`vbcp: phiên bản cũ ${row.so_hieu}: ${seen.size} điều${ocr ? ' (OCR)' : ''}, ngày có hiệu lực ${hl || 'không đọc được trong văn bản'}`);
  }
}

export const vanbanchinhphuAdapter: Adapter = {
  id: 'vanbanchinhphu', base: VBCP_BASE, kind: 'van_ban',
  async run(ctx: IngestContext) {
    for (const u of VBCP_LIST_URLS) {
      const res = await ctx.get(u);
      ctx.saveRaw?.('vbcp-list.html', res.text);
      for (const r of parseListing(res.text)) {
        if (!r.url) { ctx.reject(u, 'Thiếu link nguồn'); continue; }
        const loai = /^Bộ luật/i.test(r.trich_yeu) ? 'Bộ luật' : /^Luật/i.test(r.trich_yeu) ? 'Luật' : /^Pháp lệnh/i.test(r.trich_yeu) ? 'Pháp lệnh' : '';
        ctx.emitVanBan({
          so_hieu: r.so_hieu, ten: r.trich_yeu, loai, co_quan: /UBTVQH/.test(r.so_hieu) ? 'Ủy ban Thường vụ Quốc hội' : /QH\d+/.test(r.so_hieu) ? 'Quốc hội' : '',
          ngay_ban_hanh: r.ngay, ngay_hieu_luc: '', tinh_trang_hieu_luc: '', nguon: 'vanbanchinhphu', nguon_url: r.url,
          noi_dung_trich: r.trich_yeu, truong_thieu: ['Tình trạng hiệu lực', 'Ngày hiệu lực'],
        });
      }
    }
    await fillMissingLaws(ctx);
    await fillIncompleteCodes(ctx);
    await fillOldVersions(ctx);
  },
};
