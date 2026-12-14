// Tách các phần của văn bản án theo tiêu đề (NỘI DUNG VỤ ÁN, NHẬN ĐỊNH CỦA TÒA ÁN, QUYẾT ĐỊNH...).
const HEADINGS: Record<string, RegExp> = {
  noi_dung_vu_an: /^\s*(?:NỘI DUNG VỤ ÁN|NỘI DUNG VỤ VIỆC)\s*:?\s*$/mu,
  nhan_dinh: /^\s*(?:NHẬN ĐỊNH CỦA (?:TÒA ÁN|TOÀ ÁN|HỘI ĐỒNG XÉT XỬ|HỘI ĐỒNG THẨM PHÁN|HỘI ĐỒNG GIÁM ĐỐC THẨM)|XÉT THẤY|NHẬN ĐỊNH)\s*:?\s*$/mu,
  quyet_dinh: /^\s*(?:QUYẾT ĐỊNH|VÌ CÁC LẼ TRÊN|QUYẾT ĐỊNH:)\s*:?\s*$/mu,
};

export function splitSections(text: string): Record<string, string> {
  const marks: { key: string; idx: number; len: number }[] = [];
  for (const [key, re] of Object.entries(HEADINGS)) {
    const m = re.exec(text);
    if (m) marks.push({ key, idx: m.index, len: m[0].length });
  }
  marks.sort((a, b) => a.idx - b.idx);
  const out: Record<string, string> = {};
  marks.forEach((m, i) => {
    const end = i + 1 < marks.length ? marks[i + 1].idx : text.length;
    out[m.key] = text.slice(m.idx + m.len, end).trim();
  });
  return out;
}

/** Lấy giá trị sau một nhãn "Nhãn: giá trị" trên cùng dòng. */
export function labelValue(text: string, labels: string[]): string {
  for (const l of labels) {
    const re = new RegExp(l.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&') + '\\s*[:：]?\\s*([^\\n]{1,300})', 'iu');
    const m = text.match(re);
    if (m && m[1].trim()) return m[1].trim();
  }
  return '';
}

/** Lấy khối chữ sau một nhãn tới nhãn kế tiếp trong danh sách stops. */
export function labelBlock(text: string, label: RegExp, stops: RegExp[], max = 4000): string {
  const m = label.exec(text);
  if (!m) return '';
  const rest = text.slice(m.index + m[0].length);
  let end = rest.length;
  for (const s of stops) { const x = s.exec(rest); if (x && x.index < end) end = x.index; }
  return rest.slice(0, Math.min(end, max)).trim();
}
