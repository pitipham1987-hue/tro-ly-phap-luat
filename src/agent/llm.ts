// Gọi LLM (tùy chọn) để viết đoạn tóm tắt CHỈ từ các trích dẫn đã truy xuất.
// Bản 1.5.0: thêm Ollama chạy trên máy (không cần mạng, dữ liệu không rời máy). Ollama chỉ được gọi ở địa chỉ máy này
// (127.0.0.1, localhost, ::1); địa chỉ khác bị từ chối để giữ đúng cam kết "không rời máy".
import type { AgentAnswer } from '../shared/types';

export type LlmProvider = 'none' | 'openai' | 'anthropic' | 'ollama';
export interface LlmConfig { provider: LlmProvider; model: string; baseUrl: string }
export interface LlmClient {
  /** 'tren_may': Ollama trên máy; 'dam_may': dịch vụ qua Internet. */
  readonly noi_chay: 'tren_may' | 'dam_may';
  /** Nhãn hiện cho người dùng, ví dụ "Ollama trên máy · qwen2.5:7b". */
  readonly nhan: string;
  summarize(q: string, a: AgentAnswer): Promise<string>;
  /** Gọi chung: một lời dặn hệ thống + một nội dung. */
  complete(system: string, user: string, opts?: { maxTokens?: number; timeoutMs?: number; json?: boolean }): Promise<string>;
}

export const OLLAMA_DEFAULT_URL = 'http://127.0.0.1:11434';
/** Mô hình gợi ý cho máy 16 GB RAM: đọc tiếng Việt khá, chạy được không cần card đồ họa rời. */
export const OLLAMA_DEFAULT_MODEL = 'qwen2.5:7b';

const SYSTEM = 'Bạn là trợ lý pháp lý. Chỉ dùng các trích dẫn được cung cấp. Không thêm điều luật, số bản án, tên tòa, kết quả hay sự kiện nào không có trong trích dẫn. Viết tiếng Việt, tối đa 5 câu, tóm tắt kinh nghiệm xử lý liên quan đến câu hỏi. Nếu trích dẫn không đủ, trả lời đúng một câu: "Không đủ căn cứ để tóm tắt."';

function context(a: AgentAnswer) {
  return [
    ...a.luat.map((l) => `[Luật] ${l.dieu} ${l.tieu_de} — ${l.ten_van_ban} (${l.so_hieu}), hiệu lực: ${l.tinh_trang_hieu_luc}\n${l.trich.slice(0, 1500)}`),
    ...a.vu_an.map((v) => `[Vụ án] ${v.so_hieu} — ${v.loai_an}, ${v.cap_xet_xu}, ${v.toa_an}, ${v.nam ?? ''}. Kết quả: ${v.ket_qua}`),
    ...a.kinh_nghiem.map((k) => `[Trích ${k.phan} — ${k.so_hieu}] ${k.diem}`),
  ].join('\n\n');
}

/** Địa chỉ Ollama có phải máy này không (chỉ http(s), máy chủ 127.0.0.1 / localhost / ::1). */
export function isLocalUrl(url: string): boolean {
  try {
    const u = new URL(url || OLLAMA_DEFAULT_URL);
    return (u.protocol === 'http:' || u.protocol === 'https:') && ['127.0.0.1', 'localhost', '[::1]', '::1'].includes(u.hostname) && !u.username && !u.password;
  } catch { return false; }
}
export const ollamaBase = (url: string) => (url || OLLAMA_DEFAULT_URL).trim().replace(/\/+$/, '').replace(/\/api$/, '');

async function withTimeout<T>(ms: number, fn: (s: AbortSignal) => Promise<T>): Promise<T> {
  const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), ms);
  try { return await fn(ctrl.signal); } catch (e: any) { if (ctrl.signal.aborted) throw new Error(`Quá thời gian chờ (${Math.round(ms / 1000)} giây)`); throw e; } finally { clearTimeout(t); }
}

export interface OllamaStatus { ok: boolean; models: string[]; error?: string; url: string }
/** Kiểm tra Ollama trên máy: có chạy không, đã tải những mô hình nào. Chỉ gửi một yêu cầu đọc danh sách mô hình. */
export async function checkOllama(url = '', timeoutMs = 2500, fetchImpl: typeof fetch = fetch): Promise<OllamaStatus> {
  const base = ollamaBase(url);
  if (!isLocalUrl(base)) return { ok: false, models: [], url: base, error: 'Chỉ dùng Ollama trên máy này (127.0.0.1 hoặc localhost).' };
  try {
    return await withTimeout(timeoutMs, async (signal) => {
      const r = await fetchImpl(base + '/api/tags', { signal });
      if (!r.ok) return { ok: false, models: [], url: base, error: `Ollama trả lỗi HTTP ${r.status}` };
      const j: any = await r.json();
      return { ok: true, url: base, models: (j.models || []).map((m: any) => String(m.name || m.model || '')).filter(Boolean) };
    });
  } catch (e: any) {
    return { ok: false, models: [], url: base, error: /Quá thời gian/.test(String(e?.message)) ? 'Ollama không phản hồi.' : 'Không kết nối được Ollama trên máy (chưa cài hoặc chưa chạy).' };
  }
}

export function makeLlm(cfg: LlmConfig, apiKey: string | null, fetchImpl: typeof fetch = fetch): LlmClient | null {
  if (cfg.provider === 'none') return null;
  if (cfg.provider === 'ollama') {
    const base = ollamaBase(cfg.baseUrl);
    if (!isLocalUrl(base)) return null;
    const model = cfg.model || OLLAMA_DEFAULT_MODEL;
    const complete: LlmClient['complete'] = async (system, user, opts = {}) => withTimeout(opts.timeoutMs ?? 180000, async (signal) => {
      const r = await fetchImpl(base + '/api/chat', {
        method: 'POST', signal, headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ model, stream: false, ...(opts.json ? { format: 'json' } : {}), options: { temperature: 0, num_predict: opts.maxTokens ?? 700, num_ctx: 8192 },
          messages: [{ role: 'system', content: system }, { role: 'user', content: user }] }),
      });
      if (!r.ok) { const t = await r.text().catch(() => ''); throw new Error(`Ollama ${r.status}${/not found/i.test(t) ? `: chưa tải mô hình ${model}` : ''}`); }
      const j: any = await r.json();
      return String(j.message?.content || '');
    });
    return { noi_chay: 'tren_may', nhan: `Ollama trên máy · ${model}`, complete, summarize: (q, a) => complete(SYSTEM, `Câu hỏi: ${q}\n\nTrích dẫn:\n${context(a)}`, { maxTokens: 600, timeoutMs: 120000 }) };
  }
  if (!apiKey) return null;
  const complete: LlmClient['complete'] = async (system, user, opts = {}) => withTimeout(opts.timeoutMs ?? 30000, async (signal) => {
    if (cfg.provider === 'anthropic') {
      const r = await fetchImpl((cfg.baseUrl || 'https://api.anthropic.com') + '/v1/messages', {
        method: 'POST', signal,
        headers: { 'content-type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' },
        body: JSON.stringify({ model: cfg.model || 'claude-sonnet-5-5', max_tokens: opts.maxTokens ?? 600, system, messages: [{ role: 'user', content: user }] }),
      });
      if (!r.ok) throw new Error('LLM ' + r.status);
      const j: any = await r.json();
      return (j.content || []).map((c: any) => c.text || '').join('');
    }
    const r = await fetchImpl((cfg.baseUrl || 'https://api.openai.com/v1') + '/chat/completions', {
      method: 'POST', signal,
      headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({ model: cfg.model || 'gpt-4o-mini', temperature: 0, max_tokens: opts.maxTokens ?? 600, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] }),
    });
    if (!r.ok) throw new Error('LLM ' + r.status);
    const j: any = await r.json();
    return j.choices?.[0]?.message?.content || '';
  });
  return { noi_chay: 'dam_may', nhan: cfg.provider === 'anthropic' ? 'Anthropic (qua Internet)' : 'OpenAI hoặc tương thích (qua Internet)', complete, summarize: (q, a) => complete(SYSTEM, `Câu hỏi: ${q}\n\nTrích dẫn:\n${context(a)}`) };
}
