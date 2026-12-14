// Gọi LLM (tùy chọn) để viết đoạn tóm tắt kinh nghiệm CHỈ từ các trích dẫn đã truy xuất.
import type { AgentAnswer } from '../shared/types';

export type LlmProvider = 'none' | 'openai' | 'anthropic';
export interface LlmConfig { provider: LlmProvider; model: string; baseUrl: string }
export interface LlmClient { summarize(q: string, a: AgentAnswer): Promise<string> }

const SYSTEM = 'Bạn là trợ lý pháp lý. Chỉ dùng các trích dẫn được cung cấp. Không thêm điều luật, số bản án, tên tòa, kết quả hay sự kiện nào không có trong trích dẫn. Viết tiếng Việt, tối đa 5 câu, tóm tắt kinh nghiệm xử lý liên quan đến câu hỏi. Nếu trích dẫn không đủ, trả lời đúng một câu: "Không đủ căn cứ để tóm tắt."';

function context(a: AgentAnswer) {
  return [
    ...a.luat.map((l) => `[Luật] ${l.dieu} ${l.tieu_de} — ${l.ten_van_ban} (${l.so_hieu}), hiệu lực: ${l.tinh_trang_hieu_luc}\n${l.trich.slice(0, 1500)}`),
    ...a.vu_an.map((v) => `[Vụ án] ${v.so_hieu} — ${v.loai_an}, ${v.cap_xet_xu}, ${v.toa_an}, ${v.nam ?? ''}. Kết quả: ${v.ket_qua}`),
    ...a.kinh_nghiem.map((k) => `[Trích ${k.phan} — ${k.so_hieu}] ${k.diem}`),
  ].join('\n\n');
}

export function makeLlm(cfg: LlmConfig, apiKey: string | null): LlmClient | null {
  if (!apiKey || cfg.provider === 'none') return null;
  return {
    async summarize(q, a) {
      const user = `Câu hỏi: ${q}\n\nTrích dẫn:\n${context(a)}`;
      const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), 30000);
      try {
        if (cfg.provider === 'anthropic') {
          const r = await fetch((cfg.baseUrl || 'https://api.anthropic.com') + '/v1/messages', {
            method: 'POST', signal: ctrl.signal,
            headers: { 'content-type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' },
            body: JSON.stringify({ model: cfg.model || 'claude-sonnet-5-5', max_tokens: 600, system: SYSTEM, messages: [{ role: 'user', content: user }] }),
          });
          if (!r.ok) throw new Error('LLM ' + r.status);
          const j: any = await r.json();
          return (j.content || []).map((c: any) => c.text || '').join('');
        }
        const r = await fetch((cfg.baseUrl || 'https://api.openai.com/v1') + '/chat/completions', {
          method: 'POST', signal: ctrl.signal,
          headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
          body: JSON.stringify({ model: cfg.model || 'gpt-4o-mini', temperature: 0, messages: [{ role: 'system', content: SYSTEM }, { role: 'user', content: user }] }),
        });
        if (!r.ok) throw new Error('LLM ' + r.status);
        const j: any = await r.json();
        return j.choices?.[0]?.message?.content || '';
      } finally { clearTimeout(t); }
    },
  };
}
