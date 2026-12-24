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

/** Chủ đề bổ sung: lấy trọn văn bản trung ương còn hiệu lực theo chủ đề (không chỉ các điều được bản án trích dẫn).
 *  Văn bản được chọn theo đường dẫn chuẩn trên sơ đồ trang vbpl.vn, không tự đặt số hiệu. */
export const CHU_DE_BO_SUNG: { ten: string; re: RegExp; toiDa: number; cu?: { namToiDa: number } }[] = [
  { ten: 'Đất đai và tài sản gắn liền với đất', re: /luat-dat-dai|tai-san-gan-lien-voi-dat/, toiDa: 12 },
  // Các bộ luật nền tảng người dân hay hỏi (thừa kế, vay nợ, ranh giới, lao động, hôn nhân...): lấy trọn, không chỉ điều được trích.
  { ten: 'Bộ luật và luật nền tảng', re: /^(bo-luat-(dan-su|hinh-su|to-tung-dan-su|to-tung-hinh-su|lao-dong)|luat-hon-nhan-va-gia-dinh)-/, toiDa: 12 },
  // Bản 1.5.0, luật theo thời điểm: phiên bản cũ (đã hết hiệu lực toàn bộ) của các bộ luật, luật nền tảng, để trả lời
  // "sự việc xảy ra năm 2012 thì áp dụng điều nào". Chỉ nhận trang mà nguồn ghi rõ hết hiệu lực toàn bộ; đánh dấu là
  // phiên bản cũ, không dùng làm căn cứ trả lời thông thường. Năm ≤ 2014: trước các bộ luật hiện hành (2015, 2019, 2024).
  { ten: 'Phiên bản cũ của bộ luật, luật nền tảng (tra luật theo thời điểm)', re: /^(bo-luat-(dan-su|hinh-su|to-tung-dan-su|to-tung-hinh-su|lao-dong)|luat-hon-nhan-va-gia-dinh|luat-dat-dai)-/, toiDa: 14, cu: { namToiDa: 2014 } },
];
/** Hết hiệu lực toàn bộ (không phải "một phần", không phải "chưa có hiệu lực"). */
export const HET_TOAN_BO = /^(?!.*(một phần|chưa có)).*(hết hiệu lực|bãi bỏ|bị thay thế)/i;
const LOAI_TRUNG_UONG = /^(bo-luat|luat|nghi-dinh|nghi-quyet|thong-tu|thong-tu-lien-tich|phap-lenh)-/;
const DIA_PHUONG = /-(qd-ubnd|nq-hdnd|ct-ubnd|ubnd|hdnd)-/;
// "Hết hiệu lực một phần" vẫn còn phần lớn nội dung áp dụng: giữ lại, ứng dụng hiện cảnh báo hiệu lực khi trích dẫn.
const HET_HIEU_LUC = /^(?!.*một phần).*(hết hiệu lực|bãi bỏ|ngưng hiệu lực|chưa có hiệu lực)/i;

/** Chọn trang văn bản trung ương khớp chủ đề, mới nhất trước (năm lấy từ đường dẫn). */
export function pickTopicUrls(urls: string[], re: RegExp, max: number, namToiDa?: number): string[] {
  const slugOf = (u: string) => u.slice(u.lastIndexOf('/') + 1);
  const year = (u: string) => Number(slugOf(u).match(/-(?:so-)?[0-9a-z]+-((?:19|20)\d{2})-/)?.[1] || 0);
  return [...new Set(urls)].filter((u) => { const s = slugOf(u); return re.test(s) && LOAI_TRUNG_UONG.test(s) && !DIA_PHUONG.test(s) && (!namToiDa || (year(u) > 0 && year(u) <= namToiDa)); })
    .sort((a, b) => year(b) - year(a)).slice(0, max);
}

/** Thu thập theo chủ đề. phienBanCu=false: các chủ đề thường; true: chỉ chủ đề phiên bản cũ (chạy sau cùng, khi đã có thêm
 *  liên kết "văn bản liên quan" từ các trang đã tải, vì sơ đồ trang thường không có văn bản cũ). */
async function collectTopics(ctx: IngestContext, urls: Set<string>, phienBanCu: boolean, daTai = new Set<string>(), lienQuan = new Set<string>()) {
  for (const cd of CHU_DE_BO_SUNG.filter((c) => !!c.cu === phienBanCu)) {
    const picks = pickTopicUrls([...urls], cd.re, cd.toiDa, cd.cu?.namToiDa).filter((u) => !daTai.has(u));
    ctx.log(`vbpl: chủ đề "${cd.ten}": ${picks.length} văn bản trung ương trên sơ đồ trang và liên kết văn bản liên quan`);
    if (cd.cu) ctx.log(`vbpl: phiên bản cũ: các trang cùng họ văn bản (mọi năm): ${pickTopicUrls([...urls], cd.re, 30).map((u) => u.slice(u.lastIndexOf('/') + 1).slice(0, 60)).join(', ') || 'không có'}`);
    for (const u of picks) {
      const res = await ctx.tryGet(u); if (!res) continue;
      ctx.saveRaw?.(`vbpl-chude-${u.slice(u.lastIndexOf('/') + 1).slice(0, 40)}.html`, res.text.slice(0, 300000));
      const d = parseVbplPage(res.text);
      for (const l of d.links) lienQuan.add(l);
      if (!d.so_hieu) { ctx.reject(u, 'Thiếu số hiệu văn bản'); continue; }
      if (!d.tinh_trang) { ctx.reject(u, `${d.so_hieu}: không bóc được tình trạng hiệu lực, không đưa vào chủ đề`); continue; }
      if (cd.cu) {
        if (!HET_TOAN_BO.test(d.tinh_trang)) { ctx.log(`vbpl: phiên bản cũ: bỏ qua ${d.so_hieu} (${d.tinh_trang}), không phải hết hiệu lực toàn bộ`); continue; }
        if (!d.ngay_hieu_luc) ctx.log(`vbpl: phiên bản cũ ${d.so_hieu}: nguồn không ghi ngày có hiệu lực, chỉ dùng được khi biết khoảng thời gian`);
      } else if (HET_HIEU_LUC.test(d.tinh_trang)) { ctx.log(`vbpl: bỏ qua ${d.so_hieu} (${d.tinh_trang})`); continue; }
      const missing: string[] = [];
      if (!d.ngay_ban_hanh) missing.push('Ngày ban hành');
      daTai.add(u);
      ctx.emitVanBan({
        so_hieu: d.so_hieu, ten: d.ten, loai: d.loai, co_quan: d.co_quan, ngay_ban_hanh: d.ngay_ban_hanh, ngay_hieu_luc: d.ngay_hieu_luc,
        tinh_trang_hieu_luc: d.tinh_trang, nguon: 'vbpl', nguon_url: u, noi_dung_trich: d.text.slice(0, 2000), truong_thieu: missing,
      });
      const arts = splitArticles(d.text); const seen = new Set<string>();
      if (!arts.length) { ctx.reject(u, `Không tách được điều nào trong ${d.so_hieu}`); continue; }
      for (const a of arts) {
        if (seen.has(a.dieu)) continue; seen.add(a.dieu);
        ctx.emitDieu({ so_hieu_van_ban: d.so_hieu, dieu: a.dieu, khoan: '', tieu_de: a.tieu_de, noi_dung: a.noi_dung, nguon: 'vbpl', nguon_url: u });
      }
      if (cd.cu) ctx.markOld?.(d.so_hieu, `Phiên bản cũ (${d.tinh_trang}), lấy để tra luật theo thời điểm`);
      ctx.log(`vbpl: ${d.so_hieu}: ${seen.size} điều${cd.cu ? ' (phiên bản cũ)' : ''}`);
    }
  }
}

/** Văn bản là Bộ luật (lấy trọn mọi điều). */
export function isBoLuat(ten: string, url = ''): boolean {
  return /^\s*bộ luật\b/iu.test(ten || '') || /\/bo-luat-/.test(url);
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
    // Liên kết "văn bản liên quan" của các trang chủ đề: chỉ dùng để tìm phiên bản cũ, không đổi cách chọn văn bản được trích.
    const daTai = new Set<string>(); const lienQuan = new Set<string>();
    await collectTopics(ctx, urls, false, daTai, lienQuan);
    const fullDone = new Set<string>();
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
        // Bộ luật (Dân sự, Tố tụng dân sự, Hình sự...): lấy trọn mọi điều, vì người dùng hỏi cả những điều chưa bản án nào trích.
        const full = isBoLuat(d.ten, pick.url);
        if (full && !fullDone.has(d.so_hieu)) { fullDone.add(d.so_hieu); ctx.log(`vbpl: ${d.so_hieu} lấy trọn ${arts.length} điều`); }
        for (const a2 of arts) if (full || wanted.has(a2.dieu)) ctx.emitDieu({ so_hieu_van_ban: d.so_hieu, dieu: a2.dieu, khoan: '', tieu_de: a2.tieu_de, noi_dung: a2.noi_dung, nguon: 'vbpl', nguon_url: pick.url });
        for (const w of wanted) if (!arts.some((x) => x.dieu === w)) ctx.reject(pick.url, `Không tách được ${w} trong ${d.so_hieu}`);
      }
    }
    await collectTopics(ctx, new Set([...urls, ...lienQuan]), true, daTai);
  },
};
