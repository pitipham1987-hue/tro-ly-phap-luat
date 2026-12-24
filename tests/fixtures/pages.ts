// DỮ LIỆU GIẢ CHỈ DÙNG ĐỂ KIỂM THỬ BỘ BÓC TÁCH VÀ GIAO DIỆN. KHÔNG ĐÓNG GÓI VÀO BỘ CÀI, KHÔNG PHẢI DỮ LIỆU PHÁP LUẬT THẬT.
// Mọi số hiệu dùng năm 2099 và chữ "KIỂM THỬ" để không thể nhầm với dữ liệu thật.
const A = 'https://anle.toaan.gov.vn';
const C = 'https://congbobanan.toaan.gov.vn';
const V = 'https://vbpl.vn';
const G = 'https://vanban.chinhphu.vn';
const page = (body) => `<html><head><title>t</title></head><body>${body}</body></html>`;

/** Trang chi tiết án lệ theo cấu trúc thật của cổng (khối "Thuộc tính"); toàn văn nằm ở PDF riêng. */
const anleDetail = (so, ten, ngay, nguon, trangThai, linhVuc) => page(`
<div class="menu">Lĩnh vực<br>Hình sự<br>Hành chính<br>Dân sự</div>
<h2>${so}</h2><p>${ten}</p>
<table><tr><td>Số &aacute;n lệ</td><td>${so}</td></tr><tr><td>T&ecirc;n &aacute;n lệ</td><td>${ten}</td></tr>
<tr><td>Ng&agrave;y th&ocirc;ng qua</td><td>${ngay}</td></tr><tr><td>Ngày công bố</td><td>${ngay}</td></tr>
<tr><td>Quyết định công bố</td><td>Quyết định KIỂM THỬ về việc công bố án lệ</td></tr><tr><td>Ngày áp dụng</td><td>${ngay}</td></tr>
<tr><td>Nguồn &aacute;n lệ</td><td>${nguon}</td></tr><tr><td>Trạng th&aacute;i</td><td>${trangThai}</td></tr><tr><td>Lĩnh vực</td><td>${linhVuc}</td></tr></table>
<iframe class="viewpdf" src="/webcenter/pdfview?dDocName=X"></iframe>`);
/** Trang vbpl.vn dạng Next.js: thuộc tính và toàn văn nằm trong dữ liệu self.__next_f. */
const vbplPage = (doc, content, related = []) => {
  const html = `<html><body>${content}</body></html>`;
  const len = Buffer.byteLength(html, 'utf8').toString(16);
  const payload = `26:T${len},${html}5:["$","$L25",null,{"initialDoc":${JSON.stringify({ ...doc, documentContent: { id: doc.id, content: '$26' } })},"related":${JSON.stringify(related.map((r) => `/van-ban/chi-tiet/${r}`))}}]\n`;
  return `<html><body><div>Đang tải dữ liệu...</div><script>self.__next_f.push([1,${JSON.stringify(payload).replace(/</g, '\\u003c')}])</script></body></html>`;
};
const LIST = (h, p = 0) => `${A}/webcenter/portal/anle/anle?selectedPage=${p}&docType=AnLe&mucHienThi=9009&hieuLuc=${h}`;

export const PAGES: Record<string, { status: number; text: string; pdf?: string }> = {
  [`${A}/robots.txt`]: { status: 404, text: '<html>404</html>' },
  [`${C}/robots.txt`]: { status: 200, text: 'User-agent: *\nDisallow: /admin\n' },
  [`${V}/robots.txt`]: { status: 404, text: 'not found' },
  [`${G}/robots.txt`]: { status: 200, text: 'User-agent: *\nAllow: /' },
  [LIST(1)]: { status: 200, text: page(`<a href="http://anle.toaan.gov.vn/webcenter/portal/anle/chitietanle?dDocName=KT001">91/2099/AL</a> <a href="http://anle.toaan.gov.vn/webcenter/portal/anle/chitietanle?dDocName=KT001&Tab=vblq">vb</a> <a href="?selectedPage=1&docType=AnLe&mucHienThi=9009&hieuLuc=1">2</a>`) },
  [LIST(1, 1)]: { status: 200, text: page(`<a href="http://anle.toaan.gov.vn/webcenter/portal/anle/chitietanle?dDocName=KT002">92/2099/AL</a>`) },
  [LIST(2)]: { status: 200, text: page(`<a href="/webcenter/portal/anle/chitietanle?dDocName=KT003">Án lệ không số</a>`) },
  [LIST(3)]: { status: 200, text: page('') },
  [`${A}/webcenter/portal/anle/chitietanle?dDocName=KT001`]: { status: 200, text: anleDetail('91/2099/AL', 'Về việc KIỂM THỬ tranh chấp đặt cọc mua bán nhà', '01/02/2099',
    'Quyết định giám đốc thẩm số 99/2099/DS-GĐT ngày 01-02-2099 của Hội đồng Thẩm phán TANDTC', 'Đang có hiệu lực', 'Dân sự') },
  [`${A}/webcenter/ShowProperty?nodeId=/UCMServer/KT001`]: { status: 200, text: '', pdf: 'anle-KT001.pdf' },
  [`${A}/webcenter/portal/anle/chitietanle?dDocName=KT002`]: { status: 200, text: anleDetail('92/2099/AL', 'Về tội KIỂM THỬ cố ý gây thương tích', '03/04/2099',
    'Quyết định giám đốc thẩm số 98/2099/HS-GĐT ngày 03-04-2099 của Hội đồng Thẩm phán TANDTC', 'Đang có hiệu lực', 'Hình sự') },
  [`${A}/webcenter/ShowProperty?nodeId=/UCMServer/KT002`]: { status: 200, text: '', pdf: 'anle-KT002.pdf' },
  [`${A}/webcenter/portal/anle/chitietanle?dDocName=KT003`]: { status: 200, text: page('<p>Trang KIỂM THỬ không có số hiệu</p>') },

  [`${C}/0tat1cvn/ban-an-quyet-dinh`]: { status: 200, text: page(`<a href="/2ta900001t1cvn/chi-tiet-ban-an">BA1</a><a href="/2ta900002t1cvn/chi-tiet-ban-an">BA2</a><a href="/2ta900003t1cvn/chi-tiet-ban-an">BA3</a><a href="/2ta900004t1cvn/chi-tiet-ban-an">BA4</a>`) },
  [`${C}/`]: { status: 200, text: page('') },
  [`${C}/2ta900001t1cvn/chi-tiet-ban-an`]: { status: 200, text: page(`<h2>Bản án số: 501/2099/DS-PT</h2><div>Tên bản án: Tranh chấp KIỂM THỬ hợp đồng vay tài sản</div>
    <div>Cấp xét xử: Phúc thẩm</div><div>Loại vụ/việc: Dân sự</div><div>Tòa án xét xử: TAND tỉnh Kiểm Thử</div><div>Ngày tuyên án: 05/06/2099</div><div>Áp dụng án lệ: Không</div>
    <div>Thông tin về vụ/việc: Nguyên đơn KIỂM THỬ yêu cầu bị đơn trả nợ vay theo Điều 463 Bộ luật Dân sự năm 2015 và Điều 59 Luật Hôn nhân và gia đình năm 2014.</div>
    <iframe id="iframe_pub" src="/Resources/pdfjs/web/viewer.html?file=%2F3ta900001t1cvn/"></iframe><a href="/2ta900002t1cvn/chi-tiet-ban-an">liên quan</a>`) },
  [`${C}/3ta900001t1cvn/`]: { status: 200, text: '', pdf: 'banan-900001.pdf' },
  [`${C}/2ta900002t1cvn/chi-tiet-ban-an`]: { status: 200, text: page(`<h2>Bản án số: 502/2099/HS-ST</h2><div>Tên bản án: KIỂM THỬ tội trộm cắp tài sản</div>
    <div>Cấp xét xử: Sơ thẩm</div><div>Loại vụ/việc: Hình sự</div><div>Tòa án xét xử: TAND huyện Thử Nghiệm</div><div>Ngày tuyên án: 07/08/2099</div>
    <div>Thông tin về vụ/việc: Bị cáo KIỂM THỬ lén lút chiếm đoạt tài sản, bị truy tố theo Điều 173 Bộ luật Hình sự năm 2015.</div>
    <iframe id="iframe_pub" src="/Resources/pdfjs/web/viewer.html?file=%2F3ta900002t1cvn/"></iframe>`) },
  [`${C}/3ta900002t1cvn/`]: { status: 200, text: '', pdf: 'banan-900002.pdf' },
  [`${C}/2ta900004t1cvn/chi-tiet-ban-an`]: { status: 200, text: page(`<h2>Bản án số: 504/2099/HS-PT</h2><div>Tên bản án: KIỂM THỬ tội cố ý gây thương tích</div>
    <div>Cấp xét xử: Phúc thẩm</div><div>Loại vụ/việc: Hình sự</div><div>Tòa án xét xử: TAND tỉnh Kiểm Thử</div><div>Ngày tuyên án: 09/09/2099</div>
    <div>Thông tin về vụ/việc: Bị cáo KIỂM THỬ dùng hung khí gây thương tích cho bị hại, bị truy tố theo Điều 134 Bộ luật Hình sự năm 2015.</div>
    <iframe id="iframe_pub" src="/Resources/pdfjs/web/viewer.html?file=%2F3ta900004t1cvn/"></iframe>`) },
  [`${C}/3ta900004t1cvn/`]: { status: 200, text: '', pdf: 'banan-900004.pdf' },
  [`${C}/2ta900003t1cvn/chi-tiet-ban-an`]: { status: 200, text: page(`<h2>Bản án số: 503/2099/HC-ST</h2><div>Loại vụ/việc: Hành chính</div><div>Tòa án xét xử: TAND KIỂM THỬ</div>`) },

  [`${V}/sitemap.xml`]: { status: 200, text: `<?xml version="1.0"?><sitemapindex><sitemap><loc>${V}/sitemap/0.xml</loc></sitemap><sitemap><loc>${V}/sitemap/1.xml</loc></sitemap></sitemapindex>` },
  [`${V}/sitemap/0.xml`]: { status: 200, text: `<urlset><url><loc>${V}/</loc></url></urlset>` },
  [`${V}/sitemap/1.xml`]: { status: 200, text: `<urlset><url><loc>${V}/van-ban/chi-tiet/bo-luat-hinh-su-so-92-2015-qh13--990002</loc></url><url><loc>${V}/van-ban/chi-tiet/bo-luat-to-tung-dan-su-so-94-2015-qh13--990004</loc></url><url><loc>${V}/van-ban/chi-tiet/bo-luat-dan-su-so-33-2005-qh11--990009</loc></url></urlset>` },
  // Bản 1.5.0: phiên bản cũ đã hết hiệu lực toàn bộ (để kiểm thử luật theo thời điểm).
  [`${V}/van-ban/chi-tiet/bo-luat-dan-su-so-33-2005-qh11--990009`]: { status: 200, text: vbplPage({ id: '990009', docNum: '33/2005/QH11', title: 'Bộ luật Dân sự KIỂM THỬ số 33/2005/QH11', docType: { name: 'Bộ luật' }, issueDate: '2005-06-14T00:00:00', effFrom: '2006-01-01T00:00:00', effStatus: { name: 'Hết hiệu lực toàn bộ' }, agencyName: 'Quốc hội' },
    '<p class="prov-article"><strong>Điều 358. Đặt cọc KIỂM THỬ</strong></p><p>1. Đặt cọc KIỂM THỬ CŨ là việc một bên giao cho bên kia một khoản tiền trong một thời hạn để bảo đảm giao kết hoặc thực hiện hợp đồng dân sự.</p><p class="prov-article"><strong>Điều 471. Hợp đồng vay tài sản KIỂM THỬ</strong></p><p>Hợp đồng vay tài sản KIỂM THỬ CŨ là sự thỏa thuận giữa các bên.</p>') },
  // Bộ luật Dân sự KIỂM THỬ không có trong sơ đồ trang: tìm qua liên kết văn bản liên quan trên trang Bộ luật Tố tụng dân sự.
  [`${V}/van-ban/chi-tiet/bo-luat-to-tung-dan-su-so-94-2015-qh13--990004`]: { status: 200, text: vbplPage({ id: '990004', docNum: '94/2015/QH13', title: 'Bộ luật Tố tụng dân sự KIỂM THỬ số 94/2015/QH13', docType: { name: 'Bộ luật' }, issueDate: '2015-11-25T00:00:00', effFrom: '2099-07-01T00:00:00', effStatus: { name: 'Còn hiệu lực' }, agencyName: 'Quốc hội' },
    '<p class="prov-article"><strong>Điều 308. Thẩm quyền của Hội đồng xét xử phúc thẩm KIỂM THỬ</strong></p><p>Hội đồng xét xử phúc thẩm KIỂM THỬ có quyền giữ nguyên bản án sơ thẩm.</p><p class="prov-article"><strong>Điều 343. Thẩm quyền của Hội đồng giám đốc thẩm KIỂM THỬ</strong></p><p>Hội đồng giám đốc thẩm KIỂM THỬ có quyền hủy bản án.</p>', ['bo-luat-dan-su-so-91-2015-qh13--990001']) },
  [`${V}/van-ban/chi-tiet/bo-luat-dan-su-so-91-2015-qh13--990001`]: { status: 200, text: vbplPage({ id: '990001', docNum: '91/2015/QH13', title: 'Bộ luật Dân sự KIỂM THỬ số 91/2015/QH13', docType: { name: 'Bộ luật' }, issueDate: '2015-11-24T00:00:00', effFrom: '2099-01-01T00:00:00', effStatus: { name: 'Còn hiệu lực' }, agencyName: 'Quốc hội' },
    '<p class="prov-article"><strong>Điều 328. Đặt cọc KIỂM THỬ</strong></p><p>1. Đặt cọc KIỂM THỬ là việc một bên giao cho bên kia một khoản tiền để bảo đảm giao kết hợp đồng.</p><p class="prov-article"><strong>Điều 463. Hợp đồng vay tài sản KIỂM THỬ</strong></p><p>Hợp đồng vay tài sản KIỂM THỬ là sự thỏa thuận giữa các bên.</p>') },
  [`${V}/van-ban/chi-tiet/bo-luat-hinh-su-so-92-2015-qh13--990002`]: { status: 200, text: vbplPage({ id: '990002', docNum: '92/2015/QH13', title: 'Bộ luật Hình sự KIỂM THỬ số 92/2015/QH13', docType: { name: 'Bộ luật' }, issueDate: '2015-11-27T00:00:00', effFrom: '2099-01-01T00:00:00', effStatus: { name: 'Hết hiệu lực một phần' }, agencyName: 'Quốc hội' },
    '<p class="prov-article"><strong>Điều 134. Tội cố ý gây thương tích KIỂM THỬ</strong></p><p>1. Người nào cố ý gây thương tích KIỂM THỬ cho người khác dùng hung khí nguy hiểm thì bị phạt tù.</p><p class="prov-article"><strong>Điều 173. Tội trộm cắp tài sản KIỂM THỬ</strong></p><p>1. Người nào trộm cắp tài sản KIỂM THỬ của người khác thì bị phạt tù.</p>') },
  [`${G}/he-thong-van-ban?classid=1&mode=1&typegroupid=3`]: { status: 200, text: page(`<form method="post" action="/he-thong-van-ban?classid=1&amp;mode=1&amp;typegroupid=3" id="form1"><input type="hidden" name="__VIEWSTATE" value="KT" /><select name="ctrl_1$drdDocYear"><option selected="selected" value="0">Tất cả</option></select><input name="ctrl_1$txtSearchKeyword" type="text" /><input type="submit" name="ctrl_1$btnSearch" value="T&#236;m kiếm" />
    <table><tr><td><a href="/?pageid=27160&docid=99001">93/2099/QH99</a></td><td>01/01/2099</td><td><a href="/?pageid=27160&docid=99001">Luật KIỂM THỬ số 1</a></td></tr></table></form>`) },
  // Kết quả biểu mẫu tìm kiếm (POST) cho văn bản không có trên vbpl.vn.
  [`POST ${G}/he-thong-van-ban?classid=1&mode=1&typegroupid=3 Luật Hôn nhân và gia đình`]: { status: 200, text: page(`<table><tr><td><a href="/?pageid=27160&docid=99002">52/2014/QH13</a></td><td>19/06/2014</td><td><a href="/?pageid=27160&docid=99002">Luật Hôn nhân và gia đình KIỂM THỬ</a></td></tr></table>`) },
  [`${G}/?pageid=27160&docid=99002`]: { status: 200, text: page(`<table><tr><td>Số ký hiệu</td><td>52/2014/QH13</td></tr></table><a href="https://datafiles.chinhphu.vn/cpp/files/vbpq/2014/07/52.signed.pdf">Tải về</a>`) },
  [`https://datafiles.chinhphu.vn/cpp/files/vbpq/2014/07/52.signed.pdf`]: { status: 200, text: '', pdf: 'vbcp-52-2014.pdf' },
};

/** Bộ tải giả: phục vụ trang từ PAGES, ghi lại các URL đã tải. */
export function fakeFetcher(pages: Record<string, { status: number; text: string; pdf?: string }> = PAGES) {
  const hits: string[] = [];

  return {
    hits,
    async get(url: string) {
      hits.push(url);
      const p = pages[url];
      if (!p) throw new Error('HTTP 404: ' + url);
      if (p.status >= 400) throw new Error(`HTTP ${p.status}: ${url}`);
      if (p.pdf) {
        // eslint-disable-next-line @typescript-eslint/no-var-requires
        const fs = require('node:fs'); const path = require('node:path');
        const bytes = new Uint8Array(fs.readFileSync(path.join(process.cwd(), 'tests', 'fixtures', p.pdf)));
        return { url, status: p.status, text: '', contentType: 'application/pdf', bytes };
      }
      return { url, status: p.status, text: p.text, contentType: 'text/html' };
    },
    async post(url: string, form: Record<string, string>) {
      const kw = Object.entries(form).find(([k]) => /txtSearchKeyword$/.test(k))?.[1] || '';
      return this.get(`POST ${url} ${kw}`);
    },
  };
}
