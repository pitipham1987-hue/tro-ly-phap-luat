// Hiểu câu hỏi đời thường: bỏ lời mở đầu/kết thúc, đổi từ thường dùng sang thuật ngữ pháp lý.
// Chỉ thay đổi CÂU HỎI để tìm kiếm; không thêm, không sửa dữ liệu trong kho.
import { normalize } from '../shared/text';

/** Cụm từ lịch sự / xưng hô không mang nội dung pháp lý (chỉ bỏ trong câu hỏi, không bỏ trong kho). */
const FILLER = [
  'xin hãy', 'làm ơn', 'hãy', 'xin', 'tư vấn giúp', 'tư vấn cho', 'tư vấn', 'giúp đỡ', 'giúp', 'cho hỏi', 'hỏi', 'muốn biết', 'cho biết',
  'tôi', 'mình', 'chúng tôi', 'gia đình tôi', 'nhà tôi', 'ạ', 'nhỉ', 'nhé', 'ơi', 'vậy', 'với ạ',
  'giải quyết thế nào', 'giải quyết ra sao', 'xử lý thế nào', 'tối đa là bao nhiêu', 'là bao nhiêu', 'phải làm sao', 'làm sao', 'làm thế nào', 'như thế nào', 'ra sao', 'được không', 'có được không', 'không ạ',
];

/** Từ đời thường -> thuật ngữ trong văn bản pháp luật. Vế trái là cụm trong câu hỏi, vế phải là cách văn bản thường viết. */
export const SYNONYMS: [string, string][] = [
  ['đường thoát nước', 'thoát nước'], ['mương thoát nước', 'thoát nước'], ['rãnh thoát nước', 'thoát nước'], ['cống thoát nước', 'thoát nước'],
  ['mương', 'thoát nước'], ['rãnh nước', 'thoát nước'], ['cống', 'thoát nước'], ['ống nước', 'cấp thoát nước'], ['đường ống nước', 'cấp thoát nước'],
  ['nước thải', 'thoát nước'], ['nước mưa', 'thoát nước mưa'],
  ['lấp', 'cản trở'], ['bịt', 'cản trở'], ['chặn', 'cản trở'], ['rào', 'cản trở'], ['xây chắn', 'cản trở'],
  ['hàng xóm', 'bất động sản liền kề'], ['nhà bên cạnh', 'bất động sản liền kề'], ['nhà kế bên', 'bất động sản liền kề'], ['giáp ranh', 'liền kề'],
  ['sát vách', 'liền kề'], ['hai thửa đất', 'bất động sản liền kề'], ['2 thửa đất', 'bất động sản liền kề'], ['thửa đất', 'bất động sản'],
  ['lối đi chung', 'lối đi qua'], ['ngõ đi', 'lối đi qua'], ['đường đi', 'lối đi qua'], ['lối đi', 'lối đi qua'],
  ['ranh giới đất', 'ranh giới giữa các bất động sản'], ['mốc giới', 'mốc giới ngăn cách'], ['tường chung', 'mốc giới ngăn cách'],
  ['lấn đất', 'lấn chiếm đất'], ['lấn chiếm', 'lấn chiếm đất'],
  ['sổ đỏ', 'giấy chứng nhận quyền sử dụng đất'], ['sổ hồng', 'giấy chứng nhận quyền sử dụng đất'], ['bìa đỏ', 'giấy chứng nhận quyền sử dụng đất'],
  ['nhà xây trên đất người khác', 'tài sản gắn liền với đất'], ['nhà xây trên đất của người khác', 'tài sản gắn liền với đất'],
  ['xây trên đất của người khác', 'xây dựng trên đất không thuộc quyền sử dụng tài sản gắn liền với đất'], ['xây trên đất người khác', 'xây dựng trên đất không thuộc quyền sử dụng tài sản gắn liền với đất'],
  ['xây nhà trên đất người khác', 'tài sản gắn liền với đất'], ['xây nhà trên đất của người khác', 'tài sản gắn liền với đất'], ['xây nhà trên đất', 'tài sản gắn liền với đất'], ['nhà trên đất', 'tài sản gắn liền với đất'],
  ['giải tỏa', 'thu hồi đất'], ['đền bù', 'bồi thường'], ['tiền cọc', 'đặt cọc'], ['mất cọc', 'phạt cọc'],
  ['lãi suất vay ngân hàng', 'lãi suất'], ['lãi suất cho vay của ngân hàng', 'lãi suất'], ['lãi suất ngân hàng', 'lãi suất'], ['lãi suất vay', 'lãi suất'], ['lãi vay', 'lãi suất'], ['tiền lãi', 'lãi suất'], ['cho vay nặng lãi', 'cho vay lãi nặng'],
  ['vay tiền', 'hợp đồng vay tài sản'], ['mượn tiền', 'hợp đồng vay tài sản'], ['đòi nợ', 'trả nợ hợp đồng vay'], ['nợ tiền', 'hợp đồng vay tài sản'], ['quỵt nợ', 'nghĩa vụ trả nợ'],
  ['bỏ vợ', 'ly hôn'], ['bỏ chồng', 'ly hôn'], ['giành con', 'nuôi con'], ['quyền nuôi con', 'trực tiếp nuôi con'], ['tiền nuôi con', 'cấp dưỡng'],
  ['tài sản bố mẹ để lại', 'thừa kế'], ['chia gia tài', 'chia di sản thừa kế'], ['của cha mẹ để lại', 'thừa kế'], ['không có di chúc', 'thừa kế theo pháp luật'], ['không để lại di chúc', 'thừa kế theo pháp luật'], ['chết không để lại di chúc', 'thừa kế theo pháp luật'],
  ['bố mẹ mất không để lại di chúc', 'thừa kế quyền sử dụng đất theo pháp luật'], ['cha mẹ mất không để lại di chúc', 'thừa kế quyền sử dụng đất theo pháp luật'],
  ['bố mẹ mất', 'thừa kế'], ['cha mẹ mất', 'thừa kế'],
  ['đánh nhau', 'cố ý gây thương tích'], ['đánh người', 'cố ý gây thương tích'], ['lừa tiền', 'lừa đảo chiếm đoạt tài sản'], ['ăn trộm', 'trộm cắp tài sản'],
  ['đâm xe', 'bồi thường thiệt hại ngoài hợp đồng'], ['tai nạn giao thông', 'bồi thường thiệt hại'], ['gây thiệt hại', 'bồi thường thiệt hại'],
  ['đuổi việc', 'đơn phương chấm dứt hợp đồng lao động'], ['sa thải', 'kỷ luật sa thải'], ['nợ lương', 'tiền lương'],
  ['thưa kiện', 'khởi kiện'], ['hết hạn kiện', 'thời hiệu khởi kiện'],
];

function esc(s: string) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
const W = (s: string) => new RegExp(`(^|[^\\p{L}\\p{N}])${esc(s)}(?=$|[^\\p{L}\\p{N}])`, 'gu');

/** Bỏ lời mở đầu/kết thúc và số đếm rời (2 thửa đất) không có nghĩa pháp lý. */
export function cleanQuestion(q: string): string {
  let s = ' ' + normalize(q).replace(/[?!.,;:"“”()]/g, ' ') + ' ';
  for (const f of [...FILLER].sort((a, b) => b.length - a.length)) s = s.replace(W(f), '$1 ');
  s = s.replace(/(^|\s)(?<!(điều|khoản|điểm)\s)\d{1,2}(?=\s)/gu, ' ');
  return s.replace(/\s+/g, ' ').trim() || normalize(q).trim();
}

/** Câu hỏi đã đổi từ đời thường sang thuật ngữ; trả lại chuỗi rỗng nếu không có cụm nào khớp. */
export function legalRewrite(q: string): string {
  let s = ' ' + q + ' '; let changed = false;
  // Cụm dài trước, mỗi vị trí chỉ thay một lần (đánh dấu bằng ký tự riêng để không thay lồng nhau).
  const marks: string[] = [];
  for (const [from, to] of [...SYNONYMS].sort((a, b) => b[0].length - a[0].length)) {
    s = s.replace(W(from), (_m, pre) => { changed = true; marks.push(to); return `${pre}\u0001${marks.length - 1}\u0001`; });
  }
  if (!changed) return '';
  return s.replace(/\u0001(\d+)\u0001/g, (_m, i) => marks[+i]).replace(/\s+/g, ' ').trim();
}

/** Các biến thể câu hỏi dùng để tìm: câu đã làm sạch, và câu đã đổi sang thuật ngữ (nếu có). */
export function queryVariants(q: string): string[] {
  const c = cleanQuestion(q);
  const r = legalRewrite(c);
  return [...new Set([c, r].filter(Boolean))];
}

/** Cách hỏi khác gợi ý khi không tìm thấy: theo cụm từ đời thường đã biết (vế phải là các cách hỏi bằng thuật ngữ). */
export const REPHRASE: [string, string[]][] = [
  ['nhà xây trên đất', ['tranh chấp tài sản gắn liền với đất', 'xây dựng trên đất không thuộc quyền sử dụng của mình', 'bồi thường giá trị nhà khi trả lại đất']],
  ['xây trên đất', ['tranh chấp tài sản gắn liền với đất', 'xây dựng trên đất không thuộc quyền sử dụng của mình']],
  ['lãi suất', ['lãi suất trong hợp đồng vay tài sản', 'mức lãi suất tối đa theo Bộ luật Dân sự', 'trả lãi khi chậm trả tiền']],
  ['thoát nước', ['quyền về cấp, thoát nước qua bất động sản liền kề', 'nghĩa vụ tôn trọng quy tắc xây dựng giữa các bất động sản liền kề']],
  ['lối đi', ['quyền về lối đi qua bất động sản liền kề', 'mở lối đi qua bất động sản liền kề']],
  ['ranh giới', ['xác định ranh giới giữa các bất động sản', 'tranh chấp ranh giới thửa đất']],
  ['thừa kế', ['chia di sản thừa kế theo pháp luật', 'người thừa kế theo hàng thừa kế', 'thời hiệu yêu cầu chia di sản']],
  ['ly hôn', ['chia tài sản chung khi ly hôn', 'quyền nuôi con sau khi ly hôn', 'cấp dưỡng nuôi con sau ly hôn']],
  ['sa thải', ['đơn phương chấm dứt hợp đồng lao động trái pháp luật', 'xử lý kỷ luật sa thải người lao động']],
  ['đuổi việc', ['đơn phương chấm dứt hợp đồng lao động trái pháp luật', 'trợ cấp thôi việc']],
  ['đặt cọc', ['phạt cọc khi không thực hiện hợp đồng', 'hợp đồng đặt cọc mua bán nhà đất']],
  ['vay', ['hợp đồng vay tài sản', 'nghĩa vụ trả nợ của bên vay']],
  ['đánh', ['tội cố ý gây thương tích', 'bồi thường thiệt hại do sức khỏe bị xâm phạm']],
];

/** Tối đa n cách hỏi khác: từ bảng REPHRASE, rồi từ tiêu đề các điều luật gần nhất (không trùng nhau, không trùng câu hỏi). */
export function rephraseSuggestions(q: string, nearTitles: string[], n = 3): string[] {
  const s = ' ' + cleanQuestion(q) + ' ';
  const out: string[] = [];
  const add = (x: string) => { const t = x.replace(/\s+/g, ' ').trim(); if (t.length >= 6 && !out.some((o) => normalize(o) === normalize(t)) && normalize(t) !== normalize(q).trim()) out.push(t); };
  for (const [k, alts] of REPHRASE) if (W(k).test(s)) alts.forEach(add);
  for (const t of nearTitles) add(t.charAt(0).toUpperCase() + t.slice(1));
  return out.slice(0, n);
}
