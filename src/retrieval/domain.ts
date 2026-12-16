// Nhận biết câu hỏi có thuộc lĩnh vực pháp luật hay không, bằng so sánh nghĩa với hai nhóm câu mẫu.
// Câu mẫu chỉ dùng để PHÂN LOẠI câu hỏi; không bao giờ xuất hiện trong câu trả lời và không phải dữ liệu pháp luật.
import type { Embedder } from './embed';
import { dot } from './embed';

export const LEGAL_PROTOTYPES = [
  'tranh chấp đất đai với hàng xóm', 'tranh chấp ranh giới thửa đất', 'cấp giấy chứng nhận quyền sử dụng đất', 'Nhà nước thu hồi đất và bồi thường',
  'chia di sản thừa kế khi không có di chúc', 'ly hôn và chia tài sản chung của vợ chồng', 'quyền nuôi con sau khi ly hôn', 'tiền cấp dưỡng nuôi con',
  'đòi nợ khi người vay không trả tiền', 'hợp đồng mua bán nhà bị vô hiệu', 'phạt cọc khi bên mua không thực hiện hợp đồng', 'bồi thường thiệt hại do tai nạn',
  'tội cố ý gây thương tích', 'tội trộm cắp tài sản', 'tội lừa đảo chiếm đoạt tài sản', 'hình phạt tù cho người phạm tội', 'tình tiết giảm nhẹ trách nhiệm hình sự',
  'khởi kiện vụ án dân sự ra tòa', 'thời hiệu khởi kiện', 'kháng cáo bản án sơ thẩm', 'thẩm quyền giải quyết của tòa án', 'án lệ của tòa án nhân dân tối cao',
  'bị công ty sa thải trái pháp luật', 'quyền lối đi qua bất động sản liền kề', 'thoát nước qua đất của người khác', 'xây nhà lấn sang đất người khác',
  'thế chấp quyền sử dụng đất để vay ngân hàng', 'công chứng hợp đồng chuyển nhượng đất', 'xử lý vật chứng trong vụ án hình sự', 'quyền và nghĩa vụ của đương sự',
];

export const OTHER_PROTOTYPES = [
  'cách nấu món ăn ngon', 'công thức làm bánh', 'dự báo thời tiết ngày mai', 'kết quả bóng đá', 'giá vàng hôm nay', 'lãi suất tiết kiệm ngân hàng hiện nay',
  'cách sửa xe máy bị hỏng', 'bảo dưỡng ô tô định kỳ', 'cách học tiếng Anh nhanh', 'ôn thi đại học môn toán', 'điện thoại bị nóng phải làm sao', 'cài đặt phần mềm máy tính',
  'lập trình ứng dụng di động', 'phóng tên lửa và vệ tinh vào không gian', 'triệu chứng bệnh cảm cúm', 'cách giảm cân hiệu quả', 'chăm sóc thú cưng chó mèo', 'trồng cây rau trong vườn',
  'địa điểm du lịch đẹp', 'đặt vé máy bay giá rẻ', 'cách trang trí nhà cửa', 'chọn mua điện thoại mới', 'cổ phiếu nào nên đầu tư', 'bài hát hay nhất năm nay',
  'phim hay để xem cuối tuần', 'cách chăm sóc da mặt', 'tập thể dục buổi sáng', 'lịch sử chiến tranh thế giới', 'công thức hóa học của nước', 'cách viết thư xin việc',
];

export interface DomainScore { legal: number; other: number; isLegal: boolean }

const top3 = (q: Float32Array, vs: Float32Array[]) => { const s = vs.map((v) => dot(q, v)).sort((a, b) => b - a); return (s[0] + s[1] + s[2]) / 3; };

export class DomainGate {
  private constructor(private legal: Float32Array[], private other: Float32Array[]) {}
  static async create(emb: Embedder) {
    return new DomainGate(await emb.embed(LEGAL_PROTOTYPES, 'query'), await emb.embed(OTHER_PROTOTYPES, 'query'));
  }
  score(qv: Float32Array): DomainScore {
    const legal = top3(qv, this.legal); const other = top3(qv, this.other);
    return { legal, other, isLegal: legal >= other };
  }
}
