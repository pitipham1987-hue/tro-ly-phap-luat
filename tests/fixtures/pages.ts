// DỮ LIỆU GIẢ CHỈ DÙNG ĐỂ KIỂM THỬ BỘ BÓC TÁCH VÀ GIAO DIỆN. KHÔNG ĐÓNG GÓI VÀO BỘ CÀI, KHÔNG PHẢI DỮ LIỆU PHÁP LUẬT THẬT.
// Mọi số hiệu dùng năm 2099 và chữ "KIỂM THỬ" để không thể nhầm với dữ liệu thật.
const A = 'https://anle.toaan.gov.vn';
const C = 'https://congbobanan.toaan.gov.vn';
const V = 'https://vbpl.vn';
const G = 'https://vanban.chinhphu.vn';
const page = (body) => `<html><head><title>t</title></head><body>${body}</body></html>`;

const anleDetail = (so, ve, loai, nguon, khaiQuat, phapLuat, noiDung, nhanDinh, quyetDinh) => page(`
<h1>Án lệ số ${so}</h1><p>${ve}</p>
<p>Nguồn án lệ: ${nguon}</p>
<p>Khái quát nội dung của án lệ: ${khaiQuat}</p>
<p>Quy định của pháp luật liên quan đến án lệ: ${phapLuat}</p>
<p>Từ khóa của án lệ: kiểm thử</p>
<p>Nội dung án lệ: ${noiDung}</p>
<h2>NỘI DUNG VỤ ÁN</h2><p>Nội dung vụ án kiểm thử (${loai}).</p>
<h2>NHẬN ĐỊNH CỦA TÒA ÁN</h2><p>${nhanDinh}</p>
<h2>QUYẾT ĐỊNH</h2><p>${quyetDinh}</p>`);

export const PAGES: Record<string, { status: number; text: string }> = {
  [`${A}/robots.txt`]: { status: 404, text: '<html>404</html>' },
  [`${C}/robots.txt`]: { status: 200, text: 'User-agent: *\nDisallow: /admin\n' },
  [`${V}/robots.txt`]: { status: 404, text: 'not found' },
  [`${G}/robots.txt`]: { status: 200, text: 'User-agent: *\nAllow: /' },
  [`${A}/webcenter/portal/anle/anle`]: { status: 200, text: page(`<a href="/webcenter/portal/anle/chitietanle?dDocName=KT001">Án lệ số 91/2099/AL</a> <a href="/webcenter/portal/anle/chitietanle?dDocName=KT002">Án lệ số 92/2099/AL</a> <a href="?selectedPage=2">2</a>`) },
  [`${A}/webcenter/portal/anle/anle?selectedPage=2`]: { status: 200, text: page(`<a href="/webcenter/portal/anle/chitietanle?dDocName=KT003">Án lệ không số</a>`) },
  [`${A}/webcenter/portal/anle/home`]: { status: 200, text: page('') },
  [`${A}/webcenter/portal/anle/chitietanle?dDocName=KT001`]: { status: 200, text: anleDetail('91/2099/AL', 'Về việc KIỂM THỬ tranh chấp đặt cọc mua bán nhà', 'dân sự',
    'Quyết định giám đốc thẩm số 99/2099/DS-GĐT ngày 01-02-2099 của Hội đồng Thẩm phán Tòa án nhân dân tối cao về vụ án dân sự kiểm thử.',
    'Trường hợp KIỂM THỬ bên nhận đặt cọc vi phạm thỏa thuận đặt cọc thì phải trả lại tiền đặt cọc và một khoản tiền tương đương.',
    'Điều 328 Bộ luật Dân sự năm 2015.',
    'Xét thấy bên nhận đặt cọc KIỂM THỬ đã không thực hiện việc giao kết hợp đồng mua bán nhà nên phải chịu phạt cọc theo thỏa thuận.',
    'Theo hồ sơ KIỂM THỬ, ông Nguyễn Văn Kiểm trú tại số 12 đường Thử Nghiệm có số CCCD 001099000123 đã nhận tiền đặt cọc. Tòa án nhận định bên nhận đặt cọc vi phạm nghĩa vụ giao kết hợp đồng nên phải chịu phạt cọc.',
    'Hủy bản án dân sự phúc thẩm KIỂM THỬ và giao hồ sơ cho Tòa án xét xử lại.') },
  [`${A}/webcenter/portal/anle/chitietanle?dDocName=KT002`]: { status: 200, text: anleDetail('92/2099/AL', 'Về tội KIỂM THỬ cố ý gây thương tích', 'hình sự',
    'Quyết định giám đốc thẩm số 98/2099/HS-GĐT ngày 03-04-2099 của Hội đồng Thẩm phán Tòa án nhân dân tối cao về vụ án hình sự kiểm thử.',
    'Trường hợp KIỂM THỬ bị cáo dùng hung khí nguy hiểm gây thương tích cho người khác thì định tội cố ý gây thương tích.',
    'Điều 134 Bộ luật Hình sự năm 2015.',
    'Hành vi KIỂM THỬ dùng hung khí nguy hiểm gây thương tích cho bị hại cấu thành tội cố ý gây thương tích theo quy định.',
    'Tòa án nhận định hành vi KIỂM THỬ dùng dao là hung khí nguy hiểm gây thương tích cho bị hại đã cấu thành tội cố ý gây thương tích.',
    'Không chấp nhận kháng nghị giám đốc thẩm KIỂM THỬ, giữ nguyên bản án hình sự phúc thẩm.') },
  [`${A}/webcenter/portal/anle/chitietanle?dDocName=KT003`]: { status: 200, text: page('<p>Trang KIỂM THỬ không có số hiệu</p>') },

  [`${C}/0tat1cvn/ban-an-quyet-dinh`]: { status: 200, text: page(`<a href="/2ta900001t1cvn/chi-tiet-ban-an">BA1</a><a href="/2ta900002t1cvn/chi-tiet-ban-an">BA2</a><a href="/2ta900003t1cvn/chi-tiet-ban-an">BA3</a>`) },
  [`${C}/`]: { status: 200, text: page('') },
  [`${C}/2ta900001t1cvn/chi-tiet-ban-an`]: { status: 200, text: page(`<h2>Bản án số: 501/2099/DS-PT</h2><div>Tên bản án: Tranh chấp KIỂM THỬ hợp đồng vay tài sản</div>
    <div>Cấp xét xử: Phúc thẩm</div><div>Loại vụ/việc: Dân sự</div><div>Tòa án xét xử: TAND tỉnh Kiểm Thử</div><div>Ngày tuyên án: 05/06/2099</div><div>Áp dụng án lệ: Không</div>
    <div>Thông tin về vụ/việc: Nguyên đơn KIỂM THỬ yêu cầu bị đơn trả nợ vay theo Điều 463 Bộ luật Dân sự năm 2015.</div>
    <h3>NHẬN ĐỊNH CỦA TÒA ÁN</h3><p>Bị đơn KIỂM THỬ đã nhận tiền vay nhưng không trả đúng hạn nên phải trả nợ gốc và lãi theo thỏa thuận hợp đồng vay tài sản.</p>
    <h3>QUYẾT ĐỊNH</h3><p>Không chấp nhận kháng cáo KIỂM THỬ của bị đơn, giữ nguyên bản án sơ thẩm.</p>`) },
  [`${C}/2ta900002t1cvn/chi-tiet-ban-an`]: { status: 200, text: page(`<h2>Bản án số: 502/2099/HS-ST</h2><div>Tên bản án: KIỂM THỬ tội trộm cắp tài sản</div>
    <div>Cấp xét xử: Sơ thẩm</div><div>Loại vụ/việc: Hình sự</div><div>Tòa án xét xử: TAND huyện Thử Nghiệm</div><div>Ngày tuyên án: 07/08/2099</div>
    <div>Thông tin về vụ/việc: Bị cáo KIỂM THỬ lén lút chiếm đoạt tài sản, bị truy tố theo Điều 173 Bộ luật Hình sự năm 2015.</div>
    <h3>NHẬN ĐỊNH CỦA TÒA ÁN</h3><p>Hành vi KIỂM THỬ lén lút chiếm đoạt chiếc xe máy của bị hại đủ yếu tố cấu thành tội trộm cắp tài sản.</p>
    <h3>QUYẾT ĐỊNH</h3><p>Tuyên bố bị cáo KIỂM THỬ phạm tội trộm cắp tài sản, xử phạt 12 tháng tù.</p>`) },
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
export function fakeFetcher(pages: Record<string, { status: number; text: string }> = PAGES) {
  const hits: string[] = [];

  return {
    hits,
    async get(url: string) {
      hits.push(url);
      const p = pages[url];
      if (!p) throw new Error('HTTP 404: ' + url);
      if (p.status >= 400) throw new Error(`HTTP ${p.status}: ${url}`);
      return { url, status: p.status, text: p.text, contentType: 'text/html' };
    },
  };
}
