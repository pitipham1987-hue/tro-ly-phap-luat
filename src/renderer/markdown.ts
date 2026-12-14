// Bộ hiển thị markdown tối giản và an toàn (escape trước, chỉ hỗ trợ cú pháp cần dùng).
export function esc(s: unknown): string {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
}
function inline(s: string): string {
  return esc(s)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[\s(])\*([^*\s][^*]*)\*(?=[\s).,;:]|$)/g, '$1<em>$2</em>');
}
export function renderMarkdown(md: string): string {
  const lines = String(md || '').split('\n');
  const out: string[] = []; const stack: number[] = [];
  const closeTo = (lvl: number) => { while (stack.length && stack[stack.length - 1] >= lvl) { out.push('</ul>'); stack.pop(); } };
  let para: string[] = [];
  const flush = () => { if (para.length) { out.push(`<p>${inline(para.join(' '))}</p>`); para = []; } };
  for (const raw of lines) {
    const li = raw.match(/^(\s*)[-*]\s+(.*)$/);
    const h = raw.match(/^(#{1,4})\s+(.*)$/);
    if (li) {
      flush();
      const lvl = li[1].length;
      if (!stack.length || lvl > stack[stack.length - 1]) { out.push('<ul>'); stack.push(lvl); } else closeTo(lvl + 1);
      if (!stack.length) { out.push('<ul>'); stack.push(lvl); }
      out.push(`<li>${inline(li[2])}</li>`);
    } else if (h) { flush(); closeTo(0); out.push(`<h${h[1].length + 1}>${inline(h[2])}</h${h[1].length + 1}>`); }
    else if (!raw.trim()) { flush(); closeTo(0); }
    else { closeTo(0); para.push(raw.trim()); }
  }
  flush(); closeTo(0);
  return out.join('');
}
