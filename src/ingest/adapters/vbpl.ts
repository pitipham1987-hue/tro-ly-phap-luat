// Adapter văn bản pháp luật: https://vbpl.vn — tìm văn bản được các vụ án trích dẫn,
// đọc thuộc tính (số hiệu, ngày, tình trạng hiệu lực) và toàn văn, tách thành từng Điều.
import { htmlToText, normalize, stripDiacritics } from '../../shared/text';
import { parseVnDate } from '../normalize';
import { labelValue } from '../sections';
import type { Adapter, IngestContext } from '../types';

export const VBPL_BASE = 'https://vbpl.vn';

/** Trang vbpl.vn (Next.js) gửi nội dung trong các đoạn self.__next_f.push([1,"..."]) ngay trong HTML: ghép và giải mã. */
export function decodeNextFlight(html: string): string {
  const parts: string[] = [];
  for (const m of String(html).matchAll(/self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)/g)) {
    try { parts.push(JSON.parse(m[1])); } catch { /* bỏ qua đoạn lỗi */ }
  }
  return parts.join('');
}
/** Sơ đồ trang (sitemap) — robots.txt của vbpl.vn cho phép, chỉ cấm /api/ và /Pages/. */
export const VBPL_SITEMAP = `${VBPL_BASE}/sitemap.xml`;

export function slugify(s: string): string {
  return stripDiacritics(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

/** Lấy đối tượng JSON bắt đầu tại vị trí dấu "{" (đếm ngoặc, bỏ qua chuỗi). */
export function jsonObjectAt(s: string, start: number): any {
  let depth = 0; let inStr = false;
  for (let i = start; i < s.length; i++) {
    const c = s[i];
    if (inStr) { if (c === '\\') i++; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true; else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) { try { return JSON.parse(s.slice(start, i + 1)); } catch { return null; } }
  }
  return null;
}

/** Bóc trang chi tiết văn bản vbpl.vn: thuộc tính (initialDoc) và toàn văn HTML. */
export function parseVbplPage(html: string) {
  const flight = decodeNextFlight(html);
  const k = flight.indexOf('"initialDoc":{');
  const doc = k >= 0 ? jsonObjectAt(flight, k + '"initialDoc":'.length) : null;
  let content = '';
  const ref = doc?.documentContent?.content;
  if (typeof ref === 'string' && /^\$[0-9a-f]+$/i.test(ref)) {
    const m = new RegExp(`(?:^|\\n|[\\]}])${ref.slice(1)}:T([0-9a-f]+),`).exec(flight);
    if (m) {
      const startIdx = m.index + m[0].length;
      const bytes = Buffer.from(flight.slice(startIdx, startIdx + parseInt(m[1], 16) + 16), 'utf8').subarray(0, parseInt(m[1], 16));
      content = bytes.toString('utf8');
    }
  } else if (typeof ref === 'string' && ref.length > 50) content = ref;
  if (!content) { const i = flight.search(/<html|<body|class=\\?"prov-/); const j = flight.indexOf('</html>', i); if (i >= 0) content = flight.slice(i, j > i ? j + 7 : undefined); }
  const links = [...new Set([...flight.matchAll(/\/van-ban\/chi-tiet\/([a-z0-9-]+)/g)].map((x) => `${VBPL_BASE}/van-ban/chi-tiet/${x[1]}`))];
  return {
    so_hieu: String(doc?.docNum || '').trim(),
    ten: String(doc?.title || '').trim(),
    loai: String(doc?.docType?.name || '').trim(),
    co_quan: String(doc?.agencyName || '').trim(),
    ngay_ban_hanh: String(doc?.issueDate || '').slice(0, 10),
    ngay_hieu_luc: String(doc?.effFrom || '').slice(0, 10),
    tinh_trang: String(doc?.effStatus?.name || '').trim(),
    text: content ? htmlToText(content) : '',
    links,
  };
}

/** Tên luật trong trích dẫn -> từ khóa tìm kiếm + năm (nếu có). */
export function lawKey(luat: string): { kw: string; nam: string; so: string } {
  const so = luat.match(/\d{1,4}\/\d{4}\/[A-ZĐ0-9-]+/u)?.[0] || '';
  const nam = luat.match(/năm\s+(\d{4})/i)?.[1] || so.split('/')[1] || '';
  const kw = luat.replace(/\(.*$/, '').replace(/\s+năm\s+\d{4}.*$/i, '').replace(/\s+(?:số|\d{1,3}\/\d{4}).*$/i, '').trim();
  return { kw, nam, so };
}

/** Chọn trang văn bản trên vbpl.vn khớp tên luật được trích dẫn (theo đường dẫn chuẩn của trang). Không đoán khi có nhiều ứng viên. */
export function pickLawUrl(urls: string[], luat: string): { url: string; note: string } {
  const { kw, nam, so } = lawKey(luat);
  const slugOf = (u: string) => u.slice(u.lastIndexOf('/') + 1);
  if (so) {
    const key = slugify(so);
    const hit = urls.filter((u) => slugOf(u).includes(`-${key}-`) || slugOf(u).includes(`-${key}--`));
    if (hit.length === 1) return { url: hit[0], note: '' };
  }
  const base = slugify(kw);
  if (!base) return { url: '', note: 'Không xác định được tên văn bản' };
  const re = new RegExp(`^${base}-so-[0-9a-z]+-${nam || '\\d{4}'}-[a-z0-9]+--[a-z0-9-]+$`);
  const hit = urls.filter((u) => re.test(slugOf(u)));
  if (hit.length === 1) return { url: hit[0], note: '' };
  if (!hit.length) return { url: '', note: 'Không tìm thấy trên vbpl.vn' };
  return { url: '', note: `Có ${hit.length} văn bản cùng tên, trích dẫn thiếu năm/số hiệu nên không chọn` };
}

export function splitArticles(text: string): { dieu: string; tieu_de: string; noi_dung: string }[] {
  const out: { dieu: string; tieu_de: string; noi_dung: string }[] = [];
  const re = /(?:^|\n)\s*Điều\s+(\d+[a-zđ]?)\s*\.\s*([^\n]*)/gu;
  const hits = [...text.matchAll(re)];
  hits.forEach((m, i) => {
    const end = i + 1 < hits.length ? hits[i + 1].index! : text.length;
    const body = text.slice(m.index! + m[0].length, end).replace(/\n(?:Chương|CHƯƠNG|Mục|MỤC|Phần|PHẦN)\s+[^\n]*\n[^\n]*$/u, '').trim();
    out.push({ dieu: `Điều ${m[1]}`, tieu_de: m[2].trim(), noi_dung: body.slice(0, 6000) });
  });
  return out;
}

export function parseThuocTinh(html: string) {
  const t = htmlToText(html);
  return {
    so_hieu: labelValue(t, ['Số ký hiệu', 'Số hiệu']).split(/\s{2,}|\t/)[0].trim(),
    ten: (t.match(/\n\s*((?:Bộ luật|Luật|Nghị định|Nghị quyết|Pháp lệnh|Thông tư)[^\n]{3,250})/u)?.[1] || '').trim(),
    loai: labelValue(t, ['Loại văn bản']).split(/\s{2,}/)[0],
    co_quan: labelValue(t, ['Cơ quan ban hành', 'Cơ quan ban hành/ Chức danh / Người ký']).split(/\s{2,}/)[0],
    ngay_ban_hanh: parseVnDate(labelValue(t, ['Ngày ban hành'])),
    ngay_hieu_luc: parseVnDate(labelValue(t, ['Ngày có hiệu lực', 'Ngày hiệu lực'])),
    tinh_trang: labelValue(t, ['Tình trạng hiệu lực', 'Trạng thái hiệu lực', 'Hiệu lực']).replace(/\s+(Ngày|Lý do).*$/u, '').trim(),
  };
}

export const vbplAdapter: Adapter = {
  id: 'vbpl', base: VBPL_BASE, kind: 'van_ban',
  async run(ctx: IngestContext) {
    const cited = ctx.citedLaws();
    const byLaw = new Map<string, { luat: string; dieu: Set<string>; count: number }>();
    for (const c of cited) {
      const k = normalize(c.luat);
      const g = byLaw.get(k) || { luat: c.luat, dieu: new Set<string>(), count: 0 };
      g.dieu.add(c.dieu); g.count += c.count; byLaw.set(k, g);
    }
    const laws = [...byLaw.values()].sort((a, b) => b.count - a.count).slice(0, 30);
    ctx.log(`vbpl: ${laws.length} văn bản được trích dẫn`);
    if (!laws.length) return;
    // Danh mục trang văn bản từ sơ đồ trang
    const urls = new Set<string>();
    const idx = await ctx.get(VBPL_SITEMAP);
    const maps = [...idx.text.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].trim());
    for (const sm of /<sitemapindex/i.test(idx.text) ? maps : []) {
      const r = await ctx.tryGet(sm); if (!r) continue;
      for (const m of r.text.matchAll(/<loc>([^<]+\/van-ban\/chi-tiet\/[^<]+)<\/loc>/g)) urls.add(m[1].trim());
    }
    if (!/<sitemapindex/i.test(idx.text)) for (const m of maps) if (m.includes('/van-ban/chi-tiet/')) urls.add(m);
    ctx.log(`vbpl: sơ đồ trang có ${urls.size} văn bản`);
    const pending = [...laws]; const done = new Map<string, ReturnType<typeof parseVbplPage>>();
    // Hai lượt: lượt 2 dùng thêm liên kết văn bản liên quan thu được từ các trang đã tải (văn bản không có trong sơ đồ trang).
    for (let pass = 0; pass < 2 && pending.length; pass++) {
      for (const law of [...pending]) {
        const pick = pickLawUrl([...urls], law.luat);
        if (!pick.url) {
          if (pass === 1) {
            // Không có trên vbpl.vn: để adapter vanban.chinhphu.vn tìm tiếp; nếu vẫn không thấy, adapter đó ghi bản ghi bị loại.
            if (/Không tìm thấy/.test(pick.note)) ctx.log(`vbpl: "${law.luat}" không có trên vbpl.vn, sẽ tìm trên vanban.chinhphu.vn`);
            else ctx.reject(VBPL_SITEMAP, `"${law.luat}": ${pick.note}`);
          }
          continue;
        }
        pending.splice(pending.indexOf(law), 1);
        // Nhiều cách trích dẫn có thể trỏ cùng một văn bản: tải trang một lần, lấy đủ các điều được trích.
        let d = done.get(pick.url);
        if (!d) {
          const res = await ctx.tryGet(pick.url); if (!res) continue;
          ctx.saveRaw?.(`vbpl-${slugify(law.luat).slice(0, 40)}.html`, res.text.slice(0, 300000));
          d = parseVbplPage(res.text); done.set(pick.url, d);
          for (const l of d.links) urls.add(l);
          if (!d.so_hieu) { ctx.reject(pick.url, 'Thiếu số hiệu văn bản'); continue; }
          const missing: string[] = [];
          if (!d.tinh_trang) missing.push('Tình trạng hiệu lực');
          if (!d.ngay_ban_hanh) missing.push('Ngày ban hành');
          ctx.emitVanBan({
            so_hieu: d.so_hieu, ten: d.ten, loai: d.loai, co_quan: d.co_quan, ngay_ban_hanh: d.ngay_ban_hanh, ngay_hieu_luc: d.ngay_hieu_luc,
            tinh_trang_hieu_luc: d.tinh_trang, nguon: 'vbpl', nguon_url: pick.url, noi_dung_trich: d.text.slice(0, 2000), truong_thieu: missing,
          });
        }
        if (!d.so_hieu) continue;
        ctx.mapLaw(law.luat, d.so_hieu);
        const arts = splitArticles(d.text);
        const wanted = new Set([...law.dieu].map((x) => x.replace(/\s+/g, ' ')));
        for (const a2 of arts) if (wanted.has(a2.dieu)) ctx.emitDieu({ so_hieu_van_ban: d.so_hieu, dieu: a2.dieu, khoan: '', tieu_de: a2.tieu_de, noi_dung: a2.noi_dung, nguon: 'vbpl', nguon_url: pick.url });
        for (const w of wanted) if (!arts.some((x) => x.dieu === w)) ctx.reject(pick.url, `Không tách được ${w} trong ${d.so_hieu}`);
      }
    }
  },
};
