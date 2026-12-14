// Adapter văn bản pháp luật: https://vbpl.vn — tìm văn bản được các vụ án trích dẫn,
// đọc thuộc tính (số hiệu, ngày, tình trạng hiệu lực) và toàn văn, tách thành từng Điều.
import { htmlToText, normalize, stripDiacritics } from '../../shared/text';
import { parseVnDate } from '../normalize';
import { labelValue } from '../sections';
import type { Adapter, IngestContext } from '../types';
import { links } from './common';

export const VBPL_BASE = 'https://vbpl.vn';

/** Trang vbpl.vn (Next.js) gửi nội dung trong các đoạn self.__next_f.push([1,"..."]) ngay trong HTML: ghép và giải mã. */
export function decodeNextFlight(html: string): string {
  const parts: string[] = [];
  for (const m of String(html).matchAll(/self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)/g)) {
    try { parts.push(JSON.parse(m[1])); } catch { /* bỏ qua đoạn lỗi */ }
  }
  return parts.join('');
}
export const vbplSearchUrl = (kw: string) => `${VBPL_BASE}/pages/vbpq-timkiem.aspx?type=0&s=1&SearchIn=Title,Title1&Keyword=${encodeURIComponent(kw)}`;

/** Tên luật trong trích dẫn -> từ khóa tìm kiếm + năm (nếu có). */
export function lawKey(luat: string): { kw: string; nam: string } {
  const nam = luat.match(/năm\s+(\d{4})/i)?.[1] || luat.match(/\b(19|20)\d{2}\b/)?.[0] || '';
  const kw = luat.replace(/\(.*$/, '').replace(/\s+năm\s+\d{4}.*$/i, '').replace(/\s+(?:số|\d{1,3}\/\d{4}).*$/i, '').trim();
  return { kw, nam };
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
    // Gom điều luật theo văn bản
    const byLaw = new Map<string, { luat: string; dieu: Set<string>; count: number }>();
    for (const c of cited) {
      const k = normalize(c.luat);
      const g = byLaw.get(k) || { luat: c.luat, dieu: new Set<string>(), count: 0 };
      g.dieu.add(c.dieu); g.count += c.count; byLaw.set(k, g);
    }
    const laws = [...byLaw.values()].sort((a, b) => b.count - a.count).slice(0, 25);
    ctx.log(`vbpl: ${laws.length} văn bản được trích dẫn`);
    for (const law of laws) {
      const { kw, nam } = lawKey(law.luat);
      if (!kw) continue;
      const res = await ctx.get(vbplSearchUrl(kw));
      ctx.saveRaw?.(`vbpl-search-${stripDiacritics(kw).replace(/\W+/g, '-').slice(0, 30)}.html`, res.text);
      const cands = links(res.text, res.url, /vbpq-(?:toanvan|thuoctinh)\.aspx\?.*ItemID=\d+/i);
      const want = stripDiacritics(normalize(kw));
      const pick = cands.find((c) => stripDiacritics(normalize(c.text)).includes(want) && (!nam || c.text.includes(nam))) || cands.find((c) => stripDiacritics(normalize(c.text)).includes(want));
      if (!pick) { ctx.reject(vbplSearchUrl(kw), `Không tìm thấy "${law.luat}" trên vbpl.vn`); continue; }
      const itemId = pick.url.match(/ItemID=(\d+)/i)![1];
      const prefix = pick.url.replace(/vbpq-(?:toanvan|thuoctinh)\.aspx.*$/i, '');
      const ttUrl = `${prefix}vbpq-thuoctinh.aspx?ItemID=${itemId}`;
      const tvUrl = `${prefix}vbpq-toanvan.aspx?ItemID=${itemId}`;
      const tt = parseThuocTinh((await ctx.get(ttUrl)).text);
      const tvRes = await ctx.get(tvUrl);
      ctx.saveRaw?.(`vbpl-toanvan-${itemId}.html`, tvRes.text.slice(0, 400000));
      const full = htmlToText(tvRes.text);
      const so_hieu = tt.so_hieu || (full.match(/(?:Luật|Bộ luật)\s+số\s*[:：]?\s*(\d+\/\d{4}\/QH\d+)/u)?.[1] || '');
      if (!so_hieu) { ctx.reject(tvUrl, 'Thiếu số hiệu văn bản'); continue; }
      const ten = tt.ten || pick.text;
      const missing: string[] = [];
      if (!tt.tinh_trang) missing.push('Tình trạng hiệu lực');
      if (!tt.ngay_ban_hanh) missing.push('Ngày ban hành');
      ctx.emitVanBan({
        so_hieu, ten, loai: tt.loai || (ten.match(/^(Bộ luật|Luật|Nghị định|Nghị quyết|Pháp lệnh|Thông tư)/)?.[1] || ''),
        co_quan: tt.co_quan, ngay_ban_hanh: tt.ngay_ban_hanh, ngay_hieu_luc: tt.ngay_hieu_luc,
        tinh_trang_hieu_luc: tt.tinh_trang, nguon: 'vbpl', nguon_url: tvUrl,
        noi_dung_trich: full.slice(0, 2000), truong_thieu: missing,
      });
      ctx.mapLaw(law.luat, so_hieu);
      const arts = splitArticles(full);
      // Lấy các Điều được trích dẫn; nếu chưa đủ thì lấy thêm các Điều liền kề đầu văn bản cho đủ chỉ tiêu.
      const wanted = new Set([...law.dieu].map((d) => d.replace(/\s+/g, ' ')));
      for (const a of arts) if (wanted.has(a.dieu)) ctx.emitDieu({ so_hieu_van_ban: so_hieu, dieu: a.dieu, khoan: '', tieu_de: a.tieu_de, noi_dung: a.noi_dung, nguon: 'vbpl', nguon_url: tvUrl });
      for (const d of wanted) if (!arts.some((a) => a.dieu === d)) ctx.reject(tvUrl, `Không tách được ${d} trong ${so_hieu}`);
    }
  },
};
