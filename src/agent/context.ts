// Hỏi tiếp theo ngữ cảnh (bản 1.3.0): câu hỏi ngắn hoặc có từ chỉ lại ("họ", "việc đó", "nếu...thì") được ghép
// chủ đề của câu hỏi trước để tìm. App hiện dòng "Đang hiểu: ..." để người dùng thấy và bấm "Hỏi riêng câu này" nếu sai.
// Chỉ đổi CÂU DÙNG ĐỂ TÌM; không thêm thông tin vào câu trả lời.
import { cleanQuestion } from '../retrieval/query';
import { normalize } from '../shared/text';

/** Từ chỉ lại câu trước hoặc mở đầu câu hỏi tiếp. */
const ANAPHOR = [
  'họ', 'người đó', 'người này', 'bên kia', 'bên đó', 'việc đó', 'việc này', 'vụ đó', 'vụ này', 'trường hợp đó', 'trường hợp này', 'điều đó', 'điều này',
  'như vậy', 'như trên', 'vậy thì', 'khi đó', 'lúc đó', 'sau đó', 'thế còn', 'còn nếu', 'nếu', 'còn', 'vậy', 'nó', 'ông ấy', 'bà ấy', 'anh ấy', 'chị ấy',
  'cái đó', 'chuyện đó', 'chuyện này', 'tiếp theo', 'thêm nữa',
];
/** Phần hỏi chung chung, không mang chủ đề (bỏ khi lấy chủ đề câu trước). */
const GENERIC = ['kinh nghiệm xét xử', 'tòa án xử lý', 'tòa án', 'khi', 'giải quyết', 'xử lý', 'quy định', 'pháp luật', 'thế nào', 'ra sao', 'bao lâu', 'bao nhiêu', 'ở đâu', 'cơ quan nào', 'tòa nào', 'được không', 'có được', 'có phải', 'phải', 'thì', 'sao', 'gì', 'nào', 'của', 'là'];

function esc(s: string) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
const hasWord = (s: string, w: string) => new RegExp(`(^|[^\\p{L}\\p{N}])${esc(w)}(?=$|[^\\p{L}\\p{N}])`, 'u').test(s);

/** Câu hỏi có phải câu hỏi tiếp (dựa vào câu trước) không. */
export function isFollowUp(question: string): boolean {
  const q = normalize(question).replace(/[?!.,;:"“”()]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!q) return false;
  if (ANAPHOR.some((w) => hasWord(q, w))) return true;
  // Câu rất ngắn sau khi bỏ lời mở đầu ("khởi kiện ở đâu?", "mất bao lâu?") thường nối tiếp câu trước.
  return cleanQuestion(question).split(' ').filter(Boolean).length <= 3;
}

/** Chủ đề của câu hỏi trước: bỏ lời mở đầu, từ hỏi chung chung và từ chỉ lại. */
export function topicOf(prev: string): string {
  let s = ' ' + cleanQuestion(prev) + ' ';
  for (const w of [...ANAPHOR, ...GENERIC].sort((a, b) => b.length - a.length)) s = s.replace(new RegExp(`(^|[^\\p{L}\\p{N}])${esc(w)}(?=$|[^\\p{L}\\p{N}])`, 'gu'), '$1 ');
  // "không" giữ nguyên trong câu ("không có di chúc"), chỉ bỏ khi là tiểu từ hỏi ở cuối câu.
  s = s.replace(/\s+/g, ' ').trim().replace(/\s+không$/u, '');
  return s.split(' ').slice(0, 12).join(' ');
}

export interface Contextualized { query: string; understood: string; topic: string }

/**
 * Ghép ngữ cảnh. `history` là các câu dùng để tìm của các câu hỏi trước trong cùng cuộc trò chuyện (cũ -> mới).
 * Trả về query = câu dùng để tìm; understood rỗng nếu câu hỏi độc lập.
 */
export function contextualize(question: string, history: string[]): Contextualized {
  const prev = [...history].reverse().find((h) => h && h.trim());
  if (!prev || !isFollowUp(question)) return { query: question, understood: '', topic: '' };
  const topic = topicOf(prev);
  if (!topic) return { query: question, understood: '', topic: '' };
  const cur = cleanQuestion(question);
  // Câu hỏi đã chứa đủ chủ đề thì không ghép lặp lại.
  if (topic.split(' ').every((w) => hasWord(normalize(cur), w))) return { query: question, understood: '', topic: '' };
  return { query: `${topic} ${question}`.trim(), understood: `${cur.charAt(0).toUpperCase()}${cur.slice(1)} — về: ${topic}`, topic };
}
