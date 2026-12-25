// Adapter án lệ: https://anle.toaan.gov.vn — danh sách án lệ đã công bố -> trang chi tiết -> bóc tách.
import { htmlToText } from '../../shared/text';
import { capXetXuFromText, loaiAnFromText, parseVnDate } from '../normalize';
import { labelBlock, labelValue, splitSections } from '../sections';
import type { Adapter, IngestContext } from '../types';
import { finishCase, ketQuaFrom, links, pdfTextOrOcr, tagOcrCase } from './common';

export const ANLE_BASE = 'https://anle.toaan.gov.vn';
/** Trang danh sách án lệ (có phân trang). Sửa tại đây nếu cổng đổi đường dẫn. */
/** Danh sách án lệ theo trạng thái: 1 = đang có hiệu lực, 2 = chưa có hiệu lực, 3 = bị bãi bỏ (có phân trang selectedPage). */
export const ANLE_LIST_URLS = [
  ...[1, 2, 3].map((h) => `${ANLE_BASE}/webcenter/portal/anle/anle?selectedPage=0&docType=AnLe&mucHienThi=9009&hieuLuc=${h}`),
  // Bản 1.6.0: danh sách theo lĩnh vực (Hình sự, Hành chính, Dân sự, Hôn nhân và gia đình, Kinh doanh thương mại, Lao động),
  // lấy từ thanh "Lĩnh vực" của chính trang án lệ. Mỗi trang danh sách chỉ hiện 10 án lệ mới nhất: trang 2 trở đi do
  // JavaScript của cổng tải, không mở được bằng đường dẫn (thăm dò ngày 25/12/2026).
  ...[33, 49, 34, 35, 41, 36].map((v) => `${ANLE_BASE}/webcenter/portal/anle/anle?linhVuc=${v}`),
];
/** Bản 1.6.0: danh mục trang chi tiết của 90 án lệ đã công bố (số 01 đến 90), mã tài liệu dDocName trên trang án lệ.
 *  Danh mục đọc từ các danh sách án lệ theo lĩnh vực trên anle.toaan.gov.vn ngày 25/12/2026 (kênh trợ lý văn bản của người dùng).
 *  Chỉ dùng làm chỉ mục: mọi trường của án lệ vẫn đọc từ trang chi tiết và toàn văn PDF trên cổng; án lệ mới vẫn lấy từ danh sách. */
export const ANLE_DANH_MUC: [string, string][] = [
  ['90/2026', '377340'], ['89/2026', '377339'], ['88/2026', '377338'], ['87/2026', '377337'], ['86/2026', '377336'], ['85/2026', '377357'],
  ['84/2026', '377305'], ['83/2026', '377334'], ['82/2025', '373133'], ['81/2025', '373132'], ['80/2025', '373131'], ['79/2025', '373130'],
  ['78/2025', '373129'], ['77/2025', '373128'], ['76/2025', '373124'], ['75/2025', '373123'], ['74/2025', '373121'], ['73/2025', '373117'],
  ['72/2024', '332760'], ['71/2024', '332756'], ['70/2023', '315867'], ['69/2023', '315866'], ['68/2023', '315865'], ['67/2023', '315864'],
  ['66/2023', '315863'], ['65/2023', '315862'], ['64/2023', '315861'], ['63/2023', '292162'], ['62/2023', '292161'], ['61/2023', '292160'],
  ['60/2023', '292159'], ['59/2023', '292158'], ['58/2023', '292157'], ['57/2023', '292156'], ['56/2022', '281187'], ['55/2022', '281186'],
  ['54/2022', '281185'], ['53/2022', '281184'], ['52/2021', '199122'], ['51/2021', '199121'], ['50/2021', '199120'], ['49/2021', '199119'],
  ['48/2021', '199118'], ['47/2021', '199117'], ['46/2021', '199116'], ['45/2021', '199115'], ['44/2021', '199114'], ['43/2021', '165081'],
  ['42/2021', '165080'], ['41/2021', '165079'], ['40/2021', '165077'], ['39/2020', '144392'], ['38/2020', '144391'], ['37/2020', '104203'],
  ['36/2020', '104202'], ['35/2020', '104201'], ['34/2020', '104200'], ['33/2020', '104199'], ['32/2020', '104198'], ['31/2020', '104197'],
  ['30/2020', '104196'], ['29/2019', '083639'], ['28/2019', '083638'], ['27/2019', '083636'], ['26/2018', '057547'], ['25/2018', '057546'],
  ['24/2018', '057545'], ['23/2018', '057544'], ['22/2018', '057543'], ['21/2018', '057542'], ['20/2018', '057541'], ['19/2018', '057540'],
  ['18/2018', '057539'], ['17/2018', '057532'], ['16/2017', '014329'], ['15/2017', '014326'], ['14/2017', '014323'], ['13/2017', '014320'],
  ['12/2017', '014316'], ['11/2017', '014315'], ['10/2016', '014312'], ['09/2016', '014309'], ['08/2016', '014308'], ['07/2016', '014305'],
  ['06/2016', '014302'], ['05/2016', '014301'], ['04/2016', '014300'], ['03/2016', '014299'], ['02/2016', '014298'], ['01/2016', '014297'],
];
export const anleDetailUrl = (id: string) => `${ANLE_BASE}/webcenter/portal/anle/chitietanle?dDocName=TAND${id}`;
/** Dòng ghi mục "Quy định của pháp luật liên quan đến án lệ" trong phần tóm tắt (bản 1.6.0, căn cứ liên kết án lệ - điều luật). */
export const PL_LIEN_QUAN = 'Quy định của pháp luật liên quan đến án lệ:';
export const PL_KHONG_CO = '(không thấy mục này trong toàn văn)';
/** Trang chi tiết án lệ (không lấy các thẻ phụ &Tab=...). */
const DETAIL_RE = /\/anle\/chitietanle\?dDocName=[A-Z0-9]+$/i;
const PAGE_RE = /[?&]selectedPage=\d+.*docType=AnLe/i;
/** Toàn văn án lệ (PDF) theo mã tài liệu. */
export const anlePdfUrl = (doc: string) => `${ANLE_BASE}/webcenter/ShowProperty?nodeId=/UCMServer/${doc}`;

/** Thuộc tính án lệ trên trang chi tiết (HTML). */
export function parseAnLeMeta(html: string) {
  const all = htmlToText(html);
  // Chỉ đọc khối thuộc tính (bắt đầu từ nhãn "Số án lệ"), tránh trùng nhãn ở thanh menu ("Lĩnh vực"...).
  const i = all.search(/\n\s*Số án lệ\s*\n/u);
  const t = i >= 0 ? all.slice(i) : '';
  const v = (l: string) => (t ? labelValue(t, [l]).trim() : '');
  return {
    so: (v('Số án lệ').match(/\d{1,3}\/\d{4}\/AL/i)?.[0] || '').toUpperCase(),
    ten: v('Tên án lệ'), ngay_thong_qua: parseVnDate(v('Ngày thông qua')), ngay_cong_bo: parseVnDate(v('Ngày công bố')),
    qd_cong_bo: v('Quyết định công bố'), ngay_ap_dung: v('Ngày áp dụng'), nguon: v('Nguồn án lệ'),
    trang_thai: v('Trạng thái'), linh_vuc: v('Lĩnh vực'),
  };
}

/** Bóc tách án lệ từ thuộc tính trang chi tiết và toàn văn (chữ bóc từ PDF; rỗng nếu PDF là ảnh quét). */
export function parseAnLe(html: string, url: string, fullText = '') {
  const meta = parseAnLeMeta(html);
  const text = fullText ? fullText : htmlToText(html);
  const soM = text.match(/Án lệ số\s*(\d{1,3}\s*\/\s*\d{4}\s*\/\s*AL)/i);
  const so_hieu = meta.so ? 'Án lệ số ' + meta.so : soM ? 'Án lệ số ' + soM[1].replace(/\s+/g, '') : '';
  const veM = text.match(/\n\s*(Về\s+(?:việc|vụ án|vụ việc|tranh chấp|tội|yêu cầu)[^\n]{3,250})/u);
  const nguonAL = meta.nguon || labelBlock(text, /Nguồn án lệ\s*[:：]?/iu, [/Vị trí nội dung án lệ/iu, /Khái quát nội dung/iu, /\n\n/], 800);
  const khaiQuat = labelBlock(text, /Khái quát nội dung của án lệ\s*[:：]?/iu, [/Quy định của pháp luật liên quan/iu, /Từ khóa của án lệ/iu, /NỘI DUNG VỤ ÁN/u], 3000);
  const phapLuat = labelBlock(text, /Quy định của pháp luật liên quan đến án lệ\s*[:：]?/iu, [/Từ khóa của án lệ/iu, /NỘI DUNG VỤ ÁN/u], 2000);
  const noiDung = labelBlock(text, /Nội dung án lệ\s*[:：]/iu, [/NỘI DUNG VỤ ÁN/u, /NỘI DUNG VỤ VIỆC/u, /\n\s*(?:NHẬN ĐỊNH|QUYẾT ĐỊNH)/u, /\n(?:Nguồn án lệ|Vị trí nội dung)/iu], 5000);
  const sec = splitSections(text);
  const toaM = nguonAL.match(/của\s+((?:Hội đồng Thẩm phán|Tòa án nhân dân|Toà án nhân dân|Ủy ban Thẩm phán|TAND|Tòa)[^,;.\n]{2,150}?)(?=\s+về\s|[,;.]|$)/u);
  const loaiNguon = loaiAnFromText(meta.linh_vuc) || loaiAnFromText((veM?.[1] || '') + ' ' + nguonAL);
  const ngayNguon = parseVnDate(nguonAL.replace(/(\d{1,2})-(\d{1,2})-(\d{4})/g, '$1/$2/$3'));
  const ngay = meta.ngay_thong_qua || ngayNguon;
  const thuocTinh = [meta.nguon && `Nguồn án lệ: ${meta.nguon}`, meta.ngay_ap_dung && `Ngày áp dụng: ${meta.ngay_ap_dung}`,
    meta.trang_thai && `Trạng thái: ${meta.trang_thai}`, meta.qd_cong_bo && `Quyết định công bố: ${meta.qd_cong_bo}`].filter(Boolean).join('\n');
  return finishCase({
    so_hieu,
    loai_ban_ghi: 'an_le',
    ten: so_hieu ? `${so_hieu} ${meta.ten || veM?.[1]?.trim() || ''}`.trim() : '',
    loai_an: loaiNguon,
    cap_xet_xu: capXetXuFromText(nguonAL),
    toa_an: toaM ? toaM[1].trim() : '',
    nam: ngay ? +ngay.slice(0, 4) : (so_hieu.match(/\/(\d{4})\//) ? +so_hieu.match(/\/(\d{4})\//)![1] : null),
    ngay,
    ket_qua: ketQuaFrom(sec.quyet_dinh || ''),
    // Bản 1.6.0: giữ mục "Quy định của pháp luật liên quan" trong tóm tắt (căn cứ liên kết án lệ - điều luật trong đồ thị).
    tom_tat: [khaiQuat, thuocTinh, `${PL_LIEN_QUAN} ${fullText ? phapLuat.replace(/\s+/g, ' ').trim() || PL_KHONG_CO : '(không đọc được toàn văn PDF)'}`].filter(Boolean).join('\n'),
    noi_dung_an_le: noiDung,
    nhan_dinh: sec.nhan_dinh || '',
    phap_luat_lien_quan: phapLuat,
    nguon: 'anle',
    nguon_url: url,
  });
}

export const anleAdapter: Adapter = {
  id: 'anle', base: ANLE_BASE, kind: 'vu_an',
  async run(ctx: IngestContext) {
    const detail = new Map<string, string>();
    const queue = [...ANLE_LIST_URLS]; const seen = new Set<string>();
    const maxPages = Math.max(ctx.limits.maxListPages * 4, 3);
    while (queue.length && seen.size < maxPages) {
      const u = queue.shift()!; if (seen.has(u)) continue; seen.add(u);
      const res = await ctx.tryGet(u); if (!res) continue;
      ctx.saveRaw?.(`anle-list-${seen.size}.html`, res.text);
      for (const l of links(res.text, res.url, DETAIL_RE)) { const k = l.url.replace(/^http:/, 'https:'); if (!detail.has(k)) detail.set(k, l.text); }
      for (const l of links(res.text, res.url, PAGE_RE)) { const k = l.url.replace(/^http:/, 'https:'); if (!seen.has(k) && k.startsWith(ANLE_BASE)) queue.push(k); }
    }
    // Bản 1.6.0: thêm án lệ trong danh mục mà danh sách (chỉ 10 án lệ mới nhất mỗi trang) không hiện.
    for (const [so, id] of ANLE_DANH_MUC) { const u = anleDetailUrl(id); if (!detail.has(u)) detail.set(u, `${so}/AL`); }
    ctx.log(`anle: tìm thấy ${detail.size} án lệ (danh sách và danh mục)`);
    // Lấy hết án lệ (gói seed: án lệ trước, bản án sau); chế độ thăm dò giới hạn theo maxCases.
    const cap = ctx.limits.maxCases >= 20 ? 500 : ctx.limits.maxCases;
    let n = 0;
    for (const [url, label] of detail) {
      if (n >= cap) break;
      const soLabel = label.match(/\d{1,3}\/\d{4}\/AL/i);
      // Án lệ đã có thì bỏ qua, trừ bản ghi trước 1.6.0 chưa có mục "Quy định của pháp luật liên quan" (lấy lại một lần).
      const soAL = soLabel ? 'Án lệ số ' + soLabel[0].replace(/^(\d)\//, '0$1/').toUpperCase() : '';
      if (!ctx.limits.full && soLabel && (ctx.knownCase(soAL, 'anle') || ctx.knownCase('Án lệ số ' + soLabel[0].toUpperCase(), 'anle'))
        && !ctx.caseNeedsRefresh?.(soAL, 'anle') && !ctx.caseNeedsRefresh?.('Án lệ số ' + soLabel[0].toUpperCase(), 'anle')) continue;
      const res = await ctx.tryGet(url); if (!res) continue;
      if (n < 3) ctx.saveRaw?.(`anle-detail-${n + 1}.html`, res.text);
      const doc = url.match(/dDocName=([A-Z0-9]+)/i)?.[1] || '';
      let full = ''; let ocr = false;
      if (doc) {
        const pdf = await ctx.tryGet(anlePdfUrl(doc));
        if (pdf?.bytes) ({ text: full, ocr } = await pdfTextOrOcr(ctx, pdf.bytes, `án lệ ${doc}`));
      }
      const rec = parseAnLe(res.text, url, full);
      if (!rec.so_hieu) { ctx.reject(url, 'Thiếu số hiệu án lệ'); continue; }
      if (ocr) tagOcrCase(rec);
      if (!full) rec.truong_thieu.push('Nội dung án lệ (toàn văn PDF là ảnh quét, không bóc được chữ)');
      ctx.emitVuAn(rec); n++;
    }
  },
};
