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
<table><tr><td>Số án lệ</td><td>${so}</td></tr><tr><td>Tên án lệ</td><td>${ten}</td></tr>
<tr><td>Ngày thông qua</td><td>${ngay}</td></tr><tr><td>Ngày công bố</td><td>${ngay}</td></tr>
<tr><td>Quyết định công bố</td><td>Quyết định KIỂM THỬ về việc công bố án lệ</td></tr><tr><td>Ngày áp dụng</td><td>${ngay}</td></tr>
<tr><td>Nguồn án lệ</td><td>${nguon}</td></tr><tr><td>Trạng thái</td><td>${trangThai}</td></tr><tr><td>Lĩnh vực</td><td>${linhVuc}</td></tr></table>
<iframe class="viewpdf" src="/webcenter/pdfview?dDocName=X"></iframe>`);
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

  [`${C}/0tat1cvn/ban-an-quyet-dinh`]: { status: 200, text: page(`<a href="/2ta900001t1cvn/chi-tiet-ban-an">BA1</a><a href="/2ta900002t1cvn/chi-tiet-ban-an">BA2</a><a href="/2ta900003t1cvn/chi-tiet-ban-an">BA3</a>`) },
  [`${C}/`]: { status: 200, text: page('') },
  [`${C}/2ta900001t1cvn/chi-tiet-ban-an`]: { status: 200, text: page(`<h2>Bản án số: 501/2099/DS-PT</h2><div>Tên bản án: Tranh chấp KIỂM THỬ hợp đồng vay tài sản</div>
    <div>Cấp xét xử: Phúc thẩm</div><div>Loại vụ/việc: Dân sự</div><div>Tòa án xét xử: TAND tỉnh Kiểm Thử</div><div>Ngày tuyên án: 05/06/2099</div><div>Áp dụng án lệ: Không</div>
    <div>Thông tin về vụ/việc: Nguyên đơn KIỂM THỬ yêu cầu bị đơn trả nợ vay theo Điều 463 Bộ luật Dân sự năm 2015.</div>
    <iframe id="iframe_pub" src="/Resources/pdfjs/web/viewer.html?file=%2F3ta900001t1cvn/"></iframe><a href="/2ta900002t1cvn/chi-tiet-ban-an">liên quan</a>`) },
  [`${C}/3ta900001t1cvn/`]: { status: 200, text: '', pdf: 'banan-900001.pdf' },
  [`${C}/2ta900002t1cvn/chi-tiet-ban-an`]: { status: 200, text: page(`<h2>Bản án số: 502/2099/HS-ST</h2><div>Tên bản án: KIỂM THỬ tội trộm cắp tài sản</div>
    <div>Cấp xét xử: Sơ thẩm</div><div>Loại vụ/việc: Hình sự</div><div>Tòa án xét xử: TAND huyện Thử Nghiệm</div><div>Ngày tuyên án: 07/08/2099</div>
    <div>Thông tin về vụ/việc: Bị cáo KIỂM THỬ lén lút chiếm đoạt tài sản, bị truy tố theo Điều 173 Bộ luật Hình sự năm 2015.</div>
    <iframe id="iframe_pub" src="/Resources/pdfjs/web/viewer.html?file=%2F3ta900002t1cvn/"></iframe>`) },
  [`${C}/3ta900002t1cvn/`]: { status: 200, text: '', pdf: 'banan-900002.pdf' },
  [`${C}/2ta900003t1cvn/chi-tiet-ban-an`]: { status: 200, text: page(`<h2>Bản án số: 503/2099/HC-ST</h2><div>Loại vụ/việc: Hành chính</div><div>Tòa án xét xử: TAND KIỂM THỬ</div>`) },

  [`${V}/pages/vbpq-timkiem.aspx?type=0&s=1&SearchIn=Title,Title1&Keyword=${encodeURIComponent('Bộ luật Dân sự')}`]: { status: 200, text: page(`<a href="/TW/Pages/vbpq-toanvan.aspx?ItemID=990001">Bộ luật Dân sự năm 2015 (KIỂM THỬ)</a>`) },
  [`${V}/pages/vbpq-timkiem.aspx?type=0&s=1&SearchIn=Title,Title1&Keyword=${encodeURIComponent('Bộ luật Hình sự')}`]: { status: 200, text: page(`<a href="/TW/Pages/vbpq-toanvan.aspx?ItemID=990002">Bộ luật Hình sự năm 2015 (KIỂM THỬ)</a>`) },
  [`${V}/TW/Pages/vbpq-thuoctinh.aspx?ItemID=990001`]: { status: 200, text: page(`<h1>Bộ luật Dân sự năm 2015 (KIỂM THỬ)</h1><table><tr><td>Số ký hiệu</td><td>91/2099/QH99</td></tr><tr><td>Ngày ban hành</td><td>24/11/2099</td></tr><tr><td>Ngày có hiệu lực</td><td>01/01/2099</td></tr><tr><td>Tình trạng hiệu lực</td><td>Còn hiệu lực</td></tr></table>`) },
  [`${V}/TW/Pages/vbpq-thuoctinh.aspx?ItemID=990002`]: { status: 200, text: page(`<h1>Bộ luật Hình sự năm 2015 (KIỂM THỬ)</h1><table><tr><td>Số ký hiệu</td><td>92/2099/QH99</td></tr><tr><td>Ngày ban hành</td><td>27/11/2099</td></tr><tr><td>Tình trạng hiệu lực</td><td>Hết hiệu lực một phần</td></tr></table>`) },
  [`${V}/TW/Pages/vbpq-toanvan.aspx?ItemID=990001`]: { status: 200, text: page(`<p>Điều 328. Đặt cọc KIỂM THỬ</p><p>1. Đặt cọc KIỂM THỬ là việc một bên giao cho bên kia một khoản tiền để bảo đảm giao kết hợp đồng.</p><p>Điều 463. Hợp đồng vay tài sản KIỂM THỬ</p><p>Hợp đồng vay tài sản KIỂM THỬ là sự thỏa thuận giữa các bên.</p>`) },
  [`${V}/TW/Pages/vbpq-toanvan.aspx?ItemID=990002`]: { status: 200, text: page(`<p>Điều 134. Tội cố ý gây thương tích KIỂM THỬ</p><p>1. Người nào cố ý gây thương tích KIỂM THỬ cho người khác dùng hung khí nguy hiểm thì bị phạt tù.</p><p>Điều 173. Tội trộm cắp tài sản KIỂM THỬ</p><p>1. Người nào trộm cắp tài sản KIỂM THỬ của người khác thì bị phạt tù.</p>`) },
  [`${G}/he-thong-van-ban?classid=1&mode=1&typegroupid=3`]: { status: 200, text: page(`<table><tr><td><a href="/?pageid=27160&docid=99001">93/2099/QH99</a></td><td>01/01/2099</td><td><a href="/?pageid=27160&docid=99001">Luật KIỂM THỬ số 1</a></td></tr></table>`) },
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
  };
}
