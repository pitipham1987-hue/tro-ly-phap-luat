// In tóm tắt các trang HTML thô trong probe/ (tiêu đề, liên kết cùng trang, đoạn chữ đầu) để đối chiếu bộ bóc tách.
import fs from 'node:fs';
import path from 'node:path';
const dir = path.resolve(process.argv[2] || 'probe');
const strip = (h) => h.replace(/<(script|style|head)[\s\S]*?<\/\1>/gi, ' ').replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|tr|li|h\d|td|th)>/gi, '\n').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim();
for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.html')).sort()) {
  const h = fs.readFileSync(path.join(dir, f), 'utf8');
  const title = (h.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '').trim().replace(/\s+/g, ' ');
  const hrefs = [...new Set([...h.matchAll(/href\s*=\s*["']([^"'#]+)["']/gi)].map((m) => m[1]).filter((x) => !/^(https?:)?\/\/(?!anle|congbobanan|vbpl|vanban)/i.test(x) && !/\.(css|js|png|jpe?g|gif|svg|ico|woff2?)(\?|$)/i.test(x) && !/^javascript/i.test(x)))];
  console.log(`\n===== ${f} (${h.length} B) title="${title}"`);
  console.log('HREFS', hrefs.length, JSON.stringify(hrefs.slice(0, 60)));
  const t = strip(h);
  console.log('TEXT', JSON.stringify(t.slice(0, Number(process.env.PROBE_CHARS || 2500))));
  const forms = [...h.matchAll(/<(form|iframe|embed|object)\b[^>]*>/gi)].map((m) => m[0].slice(0, 200));
  if (forms.length) console.log('EMBED', JSON.stringify(forms.slice(0, 8)));
}
