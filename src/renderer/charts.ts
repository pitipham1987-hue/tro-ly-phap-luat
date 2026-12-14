// Biểu đồ SVG tự vẽ (không tải thư viện ngoài, tương thích CSP).
import { esc } from './markdown';

export interface Datum { k: string; n: number }
const PALETTE = ['#2563eb', '#0d9488', '#d97706', '#9333ea', '#dc2626', '#16a34a', '#db2777', '#4b5563'];

export function barChart(data: Datum[], opts: { horizontal?: boolean; id: string; label: string }): string {
  if (!data.length) return `<div class="chart-empty">Chưa có dữ liệu</div>`;
  const max = Math.max(1, ...data.map((d) => d.n));
  if (opts.horizontal) {
    const rowH = 26; const h = data.length * rowH + 8; const labelW = 190; const w = 520;
    const bars = data.map((d, i) => {
      const bw = Math.max(2, ((w - labelW - 50) * d.n) / max);
      return `<g data-k="${esc(d.k)}" data-n="${d.n}" transform="translate(0,${i * rowH + 4})"><title>${esc(d.k)}: ${d.n}</title>
        <text x="${labelW - 8}" y="15" text-anchor="end" class="ax">${esc(d.k.length > 30 ? d.k.slice(0, 29) + '…' : d.k)}</text>
        <rect x="${labelW}" y="3" width="${bw}" height="16" rx="3" fill="${PALETTE[0]}"></rect>
        <text x="${labelW + bw + 6}" y="15" class="val">${d.n}</text></g>`;
    }).join('');
    return `<svg data-chart="${opts.id}" role="img" aria-label="${esc(opts.label)}" viewBox="0 0 ${w} ${h}" width="100%" style="max-width:${w * 1.25}px">${bars}</svg>`;
  }
  const w = 520; const h = 220; const pad = 28; const bw = Math.min(48, (w - pad * 2) / data.length - 8);
  const bars = data.map((d, i) => {
    const x = pad + i * ((w - pad * 2) / data.length) + 4; const bh = ((h - 60) * d.n) / max;
    return `<g data-k="${esc(d.k)}" data-n="${d.n}"><title>${esc(d.k)}: ${d.n}</title><rect x="${x}" y="${h - 36 - bh}" width="${bw}" height="${bh}" rx="3" fill="${PALETTE[1]}"></rect>
      <text x="${x + bw / 2}" y="${h - 40 - bh}" text-anchor="middle" class="val">${d.n}</text>
      <text x="${x + bw / 2}" y="${h - 18}" text-anchor="middle" class="ax">${esc(d.k.length > 10 ? d.k.slice(0, 10) : d.k)}</text></g>`;
  }).join('');
  return `<svg data-chart="${opts.id}" role="img" aria-label="${esc(opts.label)}" viewBox="0 0 ${w} ${h}" width="100%"><line x1="${pad}" y1="${h - 36}" x2="${w - pad}" y2="${h - 36}" class="axis"></line>${bars}</svg>`;
}

export function donut(data: Datum[], opts: { id: string; label: string }): string {
  const total = data.reduce((a, d) => a + d.n, 0);
  if (!total) return `<div class="chart-empty">Chưa có dữ liệu</div>`;
  let acc = 0; const r = 70; const c = 2 * Math.PI * r;
  const segs = data.map((d, i) => {
    const len = (d.n / total) * c; const s = `<circle data-k="${esc(d.k)}" data-n="${d.n}" r="${r}" cx="90" cy="90" fill="none" stroke="${PALETTE[i % PALETTE.length]}" stroke-width="28"
      stroke-dasharray="${len} ${c - len}" stroke-dashoffset="${-acc}" transform="rotate(-90 90 90)"><title>${esc(d.k)}: ${d.n}</title></circle>`;
    acc += len; return s;
  }).join('');
  const legend = data.map((d, i) => `<div class="lg"><span style="background:${PALETTE[i % PALETTE.length]}"></span>${esc(d.k)} <b>${d.n}</b></div>`).join('');
  return `<div class="donut"><svg data-chart="${opts.id}" role="img" aria-label="${esc(opts.label)}" viewBox="0 0 180 180" width="180" height="180">${segs}
    <text x="90" y="96" text-anchor="middle" class="donut-total">${total}</text></svg><div class="legend">${legend}</div></div>`;
}
