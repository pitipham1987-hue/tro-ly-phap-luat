// Giao diện: 6 màn hình (Chat, Tổng quan, Kho vụ án, Kho điều luật, Trạng thái thu thập, Cài đặt) + Giới thiệu.
import { barChart, donut } from './charts';
import { esc, renderMarkdown } from './markdown';

declare global { interface Window { api: any } }
const api = window.api;
const $ = <T extends HTMLElement = HTMLElement>(s: string, r: ParentNode = document) => r.querySelector(s) as T;
const $$ = <T extends HTMLElement = HTMLElement>(s: string, r: ParentNode = document) => [...r.querySelectorAll(s)] as T[];

type View = 'chat' | 'dashboard' | 'cases' | 'laws' | 'runs' | 'settings' | 'about';
const state = { view: 'chat' as View, convId: null as number | null, busy: false, theme: 'sang', settings: null as any };
const TITLES: Record<View, string> = { chat: '', dashboard: 'Tổng quan', cases: 'Kho vụ án', laws: 'Kho điều luật', runs: 'Trạng thái thu thập', settings: 'Cài đặt', about: 'Giới thiệu' };
const NGUON: Record<string, string> = { anle: 'Án lệ – TANDTC', congbobanan: 'Công bố bản án', vbpl: 'vbpl.vn', vanbanchinhphu: 'vanban.chinhphu.vn', tat_ca: 'Tất cả nguồn' };

const fmtTime = (iso: string) => { if (!iso) return 'chưa có'; const d = new Date(iso); return isNaN(+d) ? iso : d.toLocaleString('vi-VN', { hour12: false }); };
const pill = (t: string) => { const l = (t || '').toLowerCase(); const c = /^còn hiệu lực/.test(l) ? 'ok' : /hết hiệu lực|bãi bỏ|thay thế|ngưng/.test(l) ? 'bad' : 'unk'; return `<span class="pill ${c}">${esc(t || 'Chưa xác định')}</span>`; };
const srcLink = (url: string) => url ? `<a class="src" data-href="${esc(url)}" role="link" tabindex="0">${esc(url)}</a>` : '<span class="err">Thiếu link nguồn</span>';

document.addEventListener('click', (e) => {
  const a = (e.target as HTMLElement).closest('a.src') as HTMLElement | null;
  if (a) { e.preventDefault(); api.openExternal(a.dataset.href); }
});

/* ---------- Khung chung ---------- */
async function refreshHeader() {
  const info = await api.info();
  const t = `Dữ liệu cập nhật lần cuối: ${fmtTime(info.lastUpdate || info.seedAt)}`;
  $('#last-updated').textContent = t; $('#last-updated').title = t;
}

/* ---------- Nút "Cập nhật dữ liệu" trên thanh trên cùng ---------- */
let badgeTimer: any = null;
function resultText(r: any): { text: string; warn: boolean } {
  if (!r) return { text: 'Đã cập nhật xong', warn: false };
  if (r.offline) return { text: 'Không có mạng, vẫn dùng dữ liệu cũ', warn: true };
  if (!r.ok) return { text: 'Cập nhật lỗi, xem màn Trạng thái thu thập', warn: true };
  const parts = [`${r.moi || 0} bản ghi mới`, `${r.capNhat || 0} bản ghi thay đổi`];
  return { text: `Đã cập nhật: ${parts.join(', ')}${r.nguonLoi ? `, ${r.nguonLoi} nguồn lỗi` : ''}`, warn: !!r.nguonLoi };
}
function setUpdating(running: boolean, message?: string, result?: any) {
  const btn = $('#btn-update') as HTMLButtonElement; const b = $('#ingest-badge');
  btn.disabled = running; btn.classList.toggle('busy', running);
  btn.textContent = running ? '⏳ Đang cập nhật…' : '🔄 Cập nhật dữ liệu';
  btn.dataset.state = running ? 'running' : 'idle';
  clearTimeout(badgeTimer); b.classList.remove('done', 'warn');
  if (running) { b.hidden = false; b.textContent = message || 'Đang cập nhật…'; return; }
  if (result === undefined && !message) { b.hidden = true; return; }
  const r = resultText(result); b.hidden = false; b.textContent = r.text; b.classList.add(r.warn ? 'warn' : 'done');
  b.dataset.result = r.warn ? 'warn' : 'ok';
  badgeTimer = setTimeout(() => { b.hidden = true; }, 15000);
}
function setTheme(t: string) { state.theme = t; document.documentElement.dataset.theme = t === 'toi' ? 'dark' : 'light'; }

function nav(v: View) {
  state.view = v;
  $$('.nav button').forEach((b) => b.classList.toggle('active', b.dataset.nav === v));
  $('#page-title').textContent = TITLES[v];
  $('#scope-wrap').style.display = v === 'chat' ? '' : 'none';
  closePanel();
  ({ chat: viewChat, dashboard: viewDashboard, cases: viewCases, laws: viewLaws, runs: viewRuns, settings: viewSettings, about: viewAbout } as Record<View, () => void>)[v]();
}

function openPanel(title: string, html: string) { $('#panel-title').textContent = title; $('#panel-body').innerHTML = html; $('#panel').hidden = false; }
function closePanel() { $('#panel').hidden = true; }

async function loadHistory() {
  const q = ($('#conv-search') as HTMLInputElement).value.trim();
  const list = await api.listConversations(q || undefined);
  $('#history').innerHTML = list.length ? list.map((c: any) => `<div class="item ${c.id === state.convId ? 'active' : ''}"><button class="open" data-id="${c.id}" title="${esc(c.tieu_de)}">${esc(c.tieu_de)}</button><button class="del" data-del="${c.id}" title="Xóa" aria-label="Xóa cuộc trò chuyện">🗑</button></div>`).join('')
    : `<div class="hint" style="padding:6px 10px">${q ? 'Không tìm thấy cuộc trò chuyện.' : 'Chưa có cuộc trò chuyện.'}</div>`;
}

/* ---------- Chat ---------- */
function answerHtml(a: any): string {
  if (!a.found) return `<div class="notfound">${esc(a.markdown)}</div>`;
  const luat = a.luat.map((l: any, i: number) => `<button class="card" data-card="luat" data-i="${i}" data-so-hieu="${esc(l.so_hieu)}" data-dieu="${esc(l.dieu)}">
    <div class="t">${esc(l.dieu)}${l.tieu_de ? '. ' + esc(l.tieu_de) : ''}</div>
    <div class="m">${esc(l.ten_van_ban || 'Văn bản')} · Số hiệu ${esc(l.so_hieu)}</div>
    <div class="m">Tình trạng hiệu lực: ${pill(l.tinh_trang_hieu_luc)}</div>
    ${l.canh_bao_hieu_luc ? `<div class="w">⚠️ ${esc(l.canh_bao_hieu_luc)}</div>` : ''}${l.canh_bao_ocr ? `<div class="w">⚠️ ${esc(l.canh_bao_ocr)}</div>` : ''}</button>`).join('');
  const vu = a.vu_an.map((v: any, i: number) => `<button class="card" data-card="vu_an" data-i="${i}" data-so-hieu="${esc(v.so_hieu)}" data-nhom="${esc(v.nhom || '')}">
    <div class="t">${esc(v.so_hieu)}</div>
    <div class="m">${esc(v.loai_ban_ghi)} · ${esc(v.loai_an)} · ${esc(v.cap_xet_xu)}</div>
    <div class="m">${esc(v.toa_an)}${v.nam ? ' · ' + v.nam : ''}</div>
    <div class="m">Kết quả: ${esc(v.ket_qua.length > 140 ? v.ket_qua.slice(0, 140) + '…' : v.ket_qua)}</div>${v.canh_bao_ocr ? `<div class="w">⚠️ ${esc(v.canh_bao_ocr)}</div>` : ''}</button>`).join('');
  const sumMatch = a.che_do === 'llm' ? (a.markdown.split('### Kinh nghiệm xử lý')[1] || '').split('*Các trích dẫn nguyên văn:*')[0] : '';
  const kn = a.kinh_nghiem.map((k: any, i: number) => `<div class="kn" data-card="kn" data-i="${i}" role="button" tabindex="0">“${esc(k.diem)}” <small>(${esc(k.so_hieu)}, ${esc(k.phan)}${k.ocr ? ', bản nhận dạng chữ OCR' : ''})</small></div>`).join('');
  return `<div class="sec"><h4>Căn cứ pháp luật</h4>${luat ? `<div class="cards">${luat}</div>` : '<div class="notfound">Không tìm thấy điều luật phù hợp trong kho dữ liệu.</div>'}</div>
    <div class="sec"><h4>Vụ án tương tự</h4>${vu ? `<div class="cards">${vu}</div>` : '<div class="notfound">Không tìm thấy vụ án phù hợp trong kho dữ liệu với phạm vi đã chọn.</div>'}</div>
    <div class="sec"><h4>Kinh nghiệm xử lý</h4>${sumMatch.trim() ? `<div class="md">${renderMarkdown(sumMatch)}</div>` : ''}${kn || '<div class="notfound">Chưa có đoạn “nội dung án lệ” hoặc “nhận định của Tòa” phù hợp trong kho dữ liệu.</div>'}</div>`;
}

function bindCards(root: HTMLElement, a: any) {
  root.querySelectorAll<HTMLElement>('[data-card]').forEach((el) => el.addEventListener('click', () => {
    const i = Number(el.dataset.i);
    if (el.dataset.card === 'luat') {
      const l = a.luat[i];
      openPanel('Căn cứ pháp luật', `<h3>${esc(l.dieu)}${l.tieu_de ? '. ' + esc(l.tieu_de) : ''}</h3><div class="hint">${esc(l.ten_van_ban)} · Số hiệu ${esc(l.so_hieu)}</div>
        <p>Tình trạng hiệu lực: ${pill(l.tinh_trang_hieu_luc)}</p>${l.canh_bao_hieu_luc ? `<p class="card w" style="cursor:default">⚠️ ${esc(l.canh_bao_hieu_luc)}</p>` : ''}${l.canh_bao_ocr ? `<p class="card w" style="cursor:default">⚠️ ${esc(l.canh_bao_ocr)}</p>` : ''}
        <h4>Nguyên văn</h4><div class="quote">${esc(l.trich)}</div><h4>Nguồn</h4>${srcLink(l.nguon_url)}`);
    } else if (el.dataset.card === 'vu_an') {
      const v = a.vu_an[i];
      openPanel('Vụ án tương tự', `<h3>${esc(v.so_hieu)}</h3><div class="hint">${esc(v.loai_ban_ghi)} · ${esc(v.loai_an)} · ${esc(v.cap_xet_xu)} · ${esc(v.toa_an)}${v.nam ? ' · ' + v.nam : ''}</div>${v.canh_bao_ocr ? `<p class="card w" style="cursor:default">⚠️ ${esc(v.canh_bao_ocr)}</p>` : ''}
        <h4>Kết quả</h4><div class="quote">${esc(v.ket_qua)}</div><h4>Nguyên văn trích</h4><div class="quote">${esc(v.trich)}</div><h4>Nguồn</h4>${srcLink(v.nguon_url)}`);
    } else {
      const k = a.kinh_nghiem[i]; const v = a.vu_an.find((x: any) => x.id === k.vu_an_id);
      openPanel('Kinh nghiệm xử lý', `<h3>${esc(k.so_hieu)}</h3><div class="hint">${esc(k.phan)}</div>${k.ocr ? `<p class="card w" style="cursor:default">⚠️ ${esc(v?.canh_bao_ocr || 'Bản nhận dạng chữ (OCR) từ ảnh quét, có thể sai chính tả.')}</p>` : ''}<h4>Nguyên văn</h4><div class="quote">${esc(k.diem)}</div><h4>Nguồn</h4>${srcLink(v?.nguon_url || '')}`);
    }
  }));
}

function msgUser(text: string) { return `<div class="msg user"><div class="bubble">${esc(text)}</div></div>`; }
function msgBot(inner: string) { return `<div class="msg bot"><div class="who"><img src="logo.svg" width="22" height="22" alt="">Trợ lý</div><div class="body">${inner}</div></div>`; }

async function viewChat() {
  const v = $('#view');
  v.innerHTML = `<div class="chat"><div class="messages" id="messages"><div class="col" id="col"></div></div>
    <div class="composer"><div class="box"><textarea id="q" rows="1" placeholder="Nhập câu hỏi về pháp luật, xét xử…" aria-label="Câu hỏi"></textarea><button class="send" id="send" aria-label="Gửi" title="Gửi" disabled>↑</button></div>
    <div class="disclaimer">Thông tin chỉ để tham khảo, không thay thế tư vấn pháp lý chính thức.</div></div></div>`;
  const col = $('#col');
  if (state.convId) {
    const { conv, messages } = await api.getConversation(state.convId);
    if (conv) ($('#scope') as HTMLSelectElement).value = conv.pham_vi;
    for (const m of messages) {
      if (m.vai_tro === 'nguoi_dung') col.insertAdjacentHTML('beforeend', msgUser(m.noi_dung));
      else { col.insertAdjacentHTML('beforeend', msgBot(m.du_lieu ? answerHtml(m.du_lieu) : `<div class="md">${renderMarkdown(m.noi_dung)}</div>`)); if (m.du_lieu) bindCards(col.lastElementChild as HTMLElement, m.du_lieu); }
    }
    $('#messages').scrollTop = 1e9;
  } else {
    const sug = await api.suggestions();
    col.innerHTML = `<div class="welcome"><img src="logo.svg" width="56" height="56" alt=""><h1>Trợ lý Pháp luật &amp; Xét xử</h1>
      <p>Hỏi về điều luật, căn cứ áp dụng và kinh nghiệm xử lý từ án lệ, bản án đã công bố.</p>
      <div class="suggest" id="suggest">${sug.map((s: any) => `<button data-q="${esc(s.cau_hoi)}" data-scope="${esc(s.pham_vi)}"><small>${esc(s.nhom)}</small>${esc(s.cau_hoi)}</button>`).join('') || '<div class="hint">Chưa đủ dữ liệu để gợi ý câu hỏi.</div>'}</div></div>`;
    $$('#suggest button').forEach((b) => b.addEventListener('click', () => { ($('#scope') as HTMLSelectElement).value = b.dataset.scope || 'tat_ca'; ask(b.dataset.q || ''); }));
  }
  const ta = $<HTMLTextAreaElement>('#q'); const send = $<HTMLButtonElement>('#send');
  const sync = () => { send.disabled = !ta.value.trim() || state.busy; ta.style.height = 'auto'; ta.style.height = Math.min(180, ta.scrollHeight) + 'px'; };
  ta.addEventListener('input', sync);
  ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); if (!send.disabled) ask(ta.value); } });
  send.addEventListener('click', () => ask(ta.value));
  ta.focus();
}

async function ask(q: string) {
  q = q.trim(); if (!q || state.busy) return;
  state.busy = true;
  const col = $('#col'); if (!state.convId) col.innerHTML = '';
  ($('#q') as HTMLTextAreaElement).value = ''; ($('#send') as HTMLButtonElement).disabled = true;
  col.insertAdjacentHTML('beforeend', msgUser(q));
  col.insertAdjacentHTML('beforeend', msgBot('<div class="md cursor" data-stream></div>'));
  const box = col.lastElementChild!.querySelector('.body') as HTMLElement;
  const stream = box.querySelector('[data-stream]') as HTMLElement;
  const reqId = Math.random().toString(36).slice(2);
  let text = '';
  const off1 = api.onDelta((p: any) => { if (p.reqId !== reqId) return; text += p.delta; stream.innerHTML = renderMarkdown(text); $('#messages').scrollTop = 1e9; });
  const done = new Promise<any>((resolve) => { const off2 = api.onDone((p: any) => { if (p.reqId === reqId) { off2(); resolve(p); } }); });
  try {
    await api.ask(reqId, state.convId, q, ($('#scope') as HTMLSelectElement).value);
    const p = await done;
    state.convId = p.convId;
    box.innerHTML = answerHtml(p.answer);
    box.dataset.mode = p.answer.found ? 'found' : 'notfound';
    bindCards(box, p.answer);
    loadHistory();
  } catch (e: any) { box.innerHTML = `<div class="notfound err">Lỗi: ${esc(e?.message || e)}</div>`; }
  finally { off1(); state.busy = false; $('#messages').scrollTop = 1e9; }
}

/* ---------- Tổng quan ---------- */
async function viewDashboard() {
  const d = await api.dashboard();
  const k = d.kpi;
  $('#view').innerHTML = `<div class="page"><div class="kpis">
    <div class="kpi" data-kpi="tong_vu_an"><div class="v">${k.tong_vu_an}</div><div class="l">Tổng số vụ án</div></div>
    <div class="kpi" data-kpi="dan_su"><div class="v">${k.dan_su}</div><div class="l">Vụ dân sự</div></div>
    <div class="kpi" data-kpi="hinh_su"><div class="v">${k.hinh_su}</div><div class="l">Vụ hình sự</div></div>
    <div class="kpi" data-kpi="tong_dieu_luat"><div class="v">${k.tong_dieu_luat}</div><div class="l">Tổng số điều luật</div></div>
    <div class="kpi" data-kpi="moi_7_ngay"><div class="v">${k.moi_7_ngay}</div><div class="l">Bản ghi mới trong 7 ngày</div></div></div>
    <div class="charts">
      <div class="chart"><h3>Theo loại án</h3>${donut(d.theo_loai_an, { id: 'loai_an', label: 'Số vụ án theo loại án' })}</div>
      <div class="chart"><h3>Theo cấp xét xử</h3>${donut(d.theo_cap, { id: 'cap_xet_xu', label: 'Số vụ án theo cấp xét xử' })}</div>
      <div class="chart"><h3>Theo tòa án (10 tòa nhiều nhất)</h3>${barChart(d.theo_toa, { id: 'toa_an', label: 'Số vụ án theo tòa', horizontal: true })}</div>
      <div class="chart"><h3>Theo năm</h3>${barChart(d.theo_nam, { id: 'nam', label: 'Số vụ án theo năm' })}</div>
      <div class="chart" style="grid-column:1/-1"><h3>Số bản ghi mới theo từng lần cập nhật</h3>${barChart(d.theo_lan_cap_nhat.map((x: any) => ({ k: fmtTime(x.k).replace(/:\d\d$/, ''), n: Number(x.n) })), { id: 'lan_cap_nhat', label: 'Bản ghi mới theo lần cập nhật', horizontal: true })}</div>
    </div></div>`;
}

/* ---------- Kho vụ án ---------- */
const caseFilter: any = {};
async function viewCases() {
  $('#view').innerHTML = `<div class="page"><div class="filters" id="cf"></div><div class="hint" id="ccount"></div><table class="grid" id="ctable"></table></div>`;
  await renderCases(true);
}
async function renderCases(buildFilters = false) {
  const r = await api.listCases(caseFilter);
  if (buildFilters) {
    const sel = (key: string, label: string) => `<select data-f="${key}" aria-label="${label}"><option value="">${label}: tất cả</option>${r.options[key].map((o: string) => `<option>${esc(o)}</option>`).join('')}</select>`;
    $('#cf').innerHTML = `<input type="search" data-f="q" placeholder="Tìm theo số hiệu, nội dung, tòa…" aria-label="Tìm kiếm vụ án">${sel('loai_an', 'Loại án')}${sel('cap_xet_xu', 'Cấp xét xử')}${sel('toa_an', 'Tòa')}${sel('nam', 'Năm')}${sel('ket_qua_nhom', 'Kết quả')}`;
    $$('#cf [data-f]').forEach((el) => el.addEventListener(el.tagName === 'INPUT' ? 'input' : 'change', () => { caseFilter[(el as HTMLElement).dataset.f!] = (el as HTMLInputElement).value; renderCases(); }));
  }
  $('#ccount').textContent = `${r.total} vụ án`;
  $('#ctable').innerHTML = `<thead><tr><th>Số hiệu</th><th>Loại</th><th>Loại án</th><th>Cấp xét xử</th><th>Tòa</th><th>Năm</th><th>Kết quả</th></tr></thead><tbody>${r.rows.map((x: any) => `<tr class="click" data-id="${x.id}">
    <td><b>${esc(x.so_hieu)}</b>${x.moi ? '<span class="badge-new">Mới</span>' : ''}<div class="hint">${esc((x.ten || '').slice(0, 110))}</div></td><td>${x.loai_ban_ghi === 'an_le' ? 'Án lệ' : 'Bản án'}</td>
    <td>${esc(x.loai_an || 'Chưa xác định')}</td><td>${esc(x.cap_xet_xu || 'Chưa xác định')}</td><td>${esc(x.toa_an || 'Chưa xác định')}</td><td>${x.nam ?? '—'}</td><td>${esc(x.ket_qua_nhom || 'Chưa xác định')}</td></tr>`).join('') || '<tr><td colspan="7">Không có vụ án phù hợp.</td></tr>'}</tbody>`;
  $$('#ctable tr.click').forEach((tr) => tr.addEventListener('click', () => caseDetail(Number(tr.dataset.id))));
}
async function caseDetail(id: number) {
  const c = await api.getCase(id);
  const missing = (c.truong_thieu || []).length ? `<p class="hint">Trường chưa bóc tách được (để trống): ${esc(c.truong_thieu.join(', '))}</p>` : '';
  $('#view').innerHTML = `<div class="page detail"><button class="btn" id="back">← Quay lại kho vụ án</button><h2 style="margin-top:14px">${esc(c.so_hieu)}</h2><div>${esc(c.ten)}</div>
    <div class="meta"><div>Loại</div><div>${c.loai_ban_ghi === 'an_le' ? 'Án lệ' : 'Bản án'}</div><div>Loại án</div><div>${esc(c.loai_an || '—')}</div><div>Cấp xét xử</div><div>${esc(c.cap_xet_xu || '—')}</div>
    <div>Tòa án</div><div>${esc(c.toa_an || '—')}</div><div>Năm</div><div>${c.nam ?? '—'}</div><div>Kết quả</div><div>${esc(stripOcr(c.ket_qua) || '—')}</div>
    <div>Điều luật viện dẫn</div><div>${esc((c.dieu_luat_trich || []).join('; ') || '—')}</div><div>Ngày thu thập</div><div>${fmtTime(c.ngay_thu_thap)}</div><div>Ngày cập nhật</div><div>${fmtTime(c.ngay_cap_nhat)}</div>
    <div>Link nguồn</div><div>${srcLink(c.nguon_url)}</div></div>${missing}${ocrNote(c.noi_dung_an_le, c.nhan_dinh, c.ket_qua)}
    ${c.tom_tat ? `<h3>Tóm tắt (nguyên văn)</h3><div class="quote">${esc(c.tom_tat)}</div>` : ''}
    ${c.noi_dung_an_le ? `<h3>Nội dung án lệ (nguyên văn)</h3><div class="quote">${esc(stripOcr(c.noi_dung_an_le))}</div>` : ''}
    ${c.nhan_dinh ? `<h3>Nhận định của Tòa (nguyên văn)</h3><div class="quote">${esc(stripOcr(c.nhan_dinh))}</div>` : ''}</div>`;
  $('#back').addEventListener('click', () => nav('cases'));
}

const OCR_MARK = '[Bản nhận dạng chữ (OCR) từ ảnh quét';
function stripOcr(s: string): string { if (!s || !s.startsWith(OCR_MARK)) return s; const i = s.indexOf(']'); return s.slice(i + 1).replace(/^\s+/, ''); }
function ocrNote(...p: string[]): string {
  return p.some((x) => x && x.startsWith(OCR_MARK)) ? `<p class="card w" style="cursor:default">⚠️ Bản nhận dạng chữ (OCR) từ ảnh quét, có thể sai chính tả. Hãy đối chiếu với tệp PDF gốc ở link nguồn.</p>` : '';
}

/* ---------- Kho điều luật ---------- */
let lawTab: 'dieu' | 'vanBan' = 'dieu';
async function viewLaws() {
  $('#view').innerHTML = `<div class="page"><div class="tabs"><button data-t="dieu">Điều luật</button><button data-t="vanBan">Văn bản</button></div>
    <div class="filters"><input type="search" id="lq" placeholder="Tìm điều luật, văn bản, số hiệu…" aria-label="Tìm kiếm điều luật"></div><div class="hint" id="lcount"></div><table class="grid" id="ltable"></table></div>`;
  $$('.tabs button').forEach((b) => b.addEventListener('click', () => { lawTab = b.dataset.t as any; renderLaws(); }));
  $('#lq').addEventListener('input', () => renderLaws());
  renderLaws();
}
async function renderLaws() {
  $$('.tabs button').forEach((b) => b.classList.toggle('active', b.dataset.t === lawTab));
  const r = await api.listLaws(($('#lq') as HTMLInputElement).value.trim());
  if (lawTab === 'dieu') {
    $('#lcount').textContent = `${r.dieu.length} điều luật`;
    $('#ltable').innerHTML = `<thead><tr><th>Điều</th><th>Văn bản</th><th>Tình trạng hiệu lực</th><th>Nguồn</th></tr></thead><tbody>${r.dieu.map((x: any) => `<tr class="click" data-id="${x.id}">
      <td><b>${esc(x.dieu)}</b>${x.moi ? '<span class="badge-new">Mới</span>' : ''}<div>${esc(x.tieu_de)}</div></td><td>${esc(x.ten_van_ban || '—')}<div class="hint">${esc(x.so_hieu_van_ban)}</div></td>
      <td>${pill(x.tinh_trang_hieu_luc)}</td><td>${srcLink(x.nguon_url)}</td></tr>`).join('') || '<tr><td colspan="4">Không có điều luật phù hợp.</td></tr>'}</tbody>`;
    $$('#ltable tr.click').forEach((tr) => tr.addEventListener('click', async (e) => {
      if ((e.target as HTMLElement).closest('a.src')) return;
      const l = await api.getLaw(Number(tr.dataset.id));
      openPanel('Điều luật', `<h3>${esc(l.dieu)}. ${esc(l.tieu_de)}</h3><div class="hint">${esc(l.ten_van_ban)} · ${esc(l.so_hieu_van_ban)}</div><p>Tình trạng hiệu lực: ${pill(l.tinh_trang_hieu_luc)}</p>${ocrNote(l.noi_dung)}<div class="quote">${esc(stripOcr(l.noi_dung))}</div><h4>Nguồn</h4>${srcLink(l.nguon_url)}`);
    }));
  } else {
    $('#lcount').textContent = `${r.vanBan.length} văn bản`;
    $('#ltable').innerHTML = `<thead><tr><th>Số hiệu</th><th>Tên văn bản</th><th>Ngày ban hành</th><th>Tình trạng hiệu lực</th><th>Nguồn</th></tr></thead><tbody>${r.vanBan.map((x: any) => `<tr>
      <td><b>${esc(x.so_hieu)}</b>${x.moi ? '<span class="badge-new">Mới</span>' : ''}</td><td>${esc(x.ten)}</td><td>${esc(x.ngay_ban_hanh || '—')}</td><td>${pill(x.tinh_trang_hieu_luc)}</td><td>${srcLink(x.nguon_url)}</td></tr>`).join('') || '<tr><td colspan="5">Không có văn bản phù hợp.</td></tr>'}</tbody>`;
  }
}

/* ---------- Trạng thái thu thập ---------- */
async function viewRuns() {
  const r = await api.runs();
  $('#view').innerHTML = `<div class="page"><div style="display:flex;gap:10px;align-items:center;margin-bottom:12px"><button class="btn primary" id="run-now" ${r.running ? 'disabled' : ''}>${r.running ? 'Đang cập nhật…' : 'Cập nhật ngay'}</button><span class="hint">Mỗi lần chạy chỉ thêm bản ghi mới và cập nhật bản ghi có nội dung thay đổi.</span></div>
    <table class="grid"><thead><tr><th>Thời gian</th><th>Nguồn</th><th>Mới</th><th>Cập nhật</th><th>Bị loại</th><th>Trạng thái</th><th>Lỗi</th></tr></thead><tbody>${r.runs.map((x: any) => `<tr>
      <td>${fmtTime(x.bat_dau)}</td><td>${esc(NGUON[x.nguon] || x.nguon)}</td><td>${x.moi}</td><td>${x.cap_nhat}</td><td>${x.bi_loai}</td>
      <td>${({ xong: 'Hoàn tất', loi: 'Lỗi', dang_chay: 'Đang chạy', bo_qua: 'Bỏ qua', seed: 'Gói seed' } as any)[x.trang_thai] || esc(x.trang_thai)}</td><td class="${x.loi ? 'err' : ''}">${esc(x.loi || '')}</td></tr>`).join('') || '<tr><td colspan="7">Chưa có lần chạy.</td></tr>'}</tbody></table>
    <h3 style="margin-top:22px">Bản ghi bị loại (theo lý do)</h3><table class="grid"><thead><tr><th>Nguồn</th><th>Lý do</th><th>Số lượng</th></tr></thead><tbody>${r.rejected.map((x: any) => `<tr><td>${esc(NGUON[x.nguon] || x.nguon)}</td><td>${esc(x.ly_do)}</td><td>${x.n}</td></tr>`).join('') || '<tr><td colspan="3">Không có.</td></tr>'}</tbody></table></div>`;
  $('#run-now').addEventListener('click', async () => { await api.runIngest(); viewRuns(); });
}

/* ---------- Cài đặt ---------- */
async function viewSettings() {
  const s = await api.getSettings(); state.settings = s;
  $('#view').innerHTML = `<div class="page"><form class="form" id="sf">
    <label>Giờ cập nhật hằng ngày<input type="time" id="s-time" value="${esc(s.gio_cap_nhat)}"></label>
    <label class="row"><input type="checkbox" id="s-tray" ${s.chay_nen_khay ? 'checked' : ''}> Chạy nền ở khay hệ thống khi đóng cửa sổ</label>
    <label class="row"><input type="checkbox" id="s-boot" ${s.khoi_dong_cung_windows ? 'checked' : ''}> Khởi động cùng Windows</label>
    <label class="row"><input type="checkbox" id="s-dark" ${s.giao_dien === 'toi' ? 'checked' : ''}> Giao diện tối</label>
    <h3 style="margin:8px 0 0">Cấu hình LLM (tùy chọn)</h3>
    <div class="hint">Không có API key, ứng dụng vẫn trả lời bằng tìm kiếm cục bộ, kể cả khi không có mạng. LLM chỉ viết đoạn tóm tắt từ các trích dẫn đã tìm được.</div>
    <label>Nhà cung cấp<select id="s-prov"><option value="none">Không dùng</option><option value="openai">OpenAI hoặc tương thích OpenAI</option><option value="anthropic">Anthropic</option></select></label>
    <label>Tên model<input type="text" id="s-model" value="${esc(s.llm_model)}" placeholder="Để trống để dùng mặc định"></label>
    <label>Địa chỉ API (tùy chọn)<input type="text" id="s-base" value="${esc(s.llm_base_url)}" placeholder="Để trống để dùng mặc định"></label>
    <label>API key<input type="password" id="s-key" placeholder="${s.co_api_key ? 'Đã lưu trong Windows Credential Manager' : 'Chưa có'}" autocomplete="off"></label>
    <div class="hint">API key được lưu trong Windows Credential Manager, không lưu trong file hay cơ sở dữ liệu.</div>
    <div style="display:flex;gap:8px"><button type="button" class="btn primary" id="s-save">Lưu cài đặt</button><button type="button" class="btn" id="s-delkey">Xóa API key</button></div>
    <div id="s-msg" class="hint"></div></form></div>`;
  ($('#s-prov') as HTMLSelectElement).value = s.llm_provider;
  $('#s-dark').addEventListener('change', async (e) => { const t = (e.target as HTMLInputElement).checked ? 'toi' : 'sang'; setTheme(t); await api.setSettings({ giao_dien: t }); });
  $('#s-save').addEventListener('click', async () => {
    const prov = ($('#s-prov') as HTMLSelectElement).value;
    await api.setSettings({ gio_cap_nhat: ($('#s-time') as HTMLInputElement).value, chay_nen_khay: ($('#s-tray') as HTMLInputElement).checked, khoi_dong_cung_windows: ($('#s-boot') as HTMLInputElement).checked, llm_provider: prov, llm_model: ($('#s-model') as HTMLInputElement).value.trim(), llm_base_url: ($('#s-base') as HTMLInputElement).value.trim() });
    const key = ($('#s-key') as HTMLInputElement).value;
    let msg = 'Đã lưu cài đặt.';
    if (key && prov !== 'none') { const r = await api.setApiKey(prov, key); msg = r.ok ? 'Đã lưu cài đặt và API key vào Windows Credential Manager.' : r.error; }
    $('#s-msg').textContent = msg; ($('#s-key') as HTMLInputElement).value = '';
  });
  $('#s-delkey').addEventListener('click', async () => { const prov = ($('#s-prov') as HTMLSelectElement).value; const r = await api.setApiKey(prov, ''); $('#s-msg').textContent = r.ok ? 'Đã xóa API key.' : r.error; });
}

async function viewAbout() {
  const i = await api.info(); const d = await api.dashboard();
  $('#view').innerHTML = `<div class="page detail"><h2>Trợ lý Pháp luật &amp; Xét xử</h2><div class="meta">
    <div>Phiên bản</div><div id="app-version">${esc(i.version)}</div><div>Dữ liệu cập nhật lần cuối</div><div>${fmtTime(i.lastUpdate || i.seedAt)}</div>
    <div>Kho dữ liệu</div><div>${d.kpi.tong_vu_an} vụ án, ${d.kpi.tong_dieu_luat} điều luật, ${d.kpi.tong_van_ban} văn bản</div><div>Thư mục dữ liệu</div><div>${esc(i.dataDir)}</div>
    <div>Nguồn dữ liệu</div><div>anle.toaan.gov.vn · congbobanan.toaan.gov.vn · vbpl.vn · vanban.chinhphu.vn</div></div>
    <p class="hint">Thông tin chỉ để tham khảo, không thay thế tư vấn pháp lý chính thức.</p></div>`;
}

/* ---------- Khởi động ---------- */
async function init() {
  const s = await api.getSettings(); setTheme(s.giao_dien);
  $$('[data-nav]').forEach((b) => b.addEventListener('click', () => { if (b.id === 'btn-new') { state.convId = null; loadHistory(); } nav(b.dataset.nav as View); }));
  $('#history').addEventListener('click', async (e) => {
    const t = e.target as HTMLElement;
    if (t.dataset.del) { await api.deleteConversation(Number(t.dataset.del)); if (state.convId === Number(t.dataset.del)) { state.convId = null; nav('chat'); } loadHistory(); return; }
    if (t.dataset.id) { state.convId = Number(t.dataset.id); loadHistory(); nav('chat'); }
  });
  $('#conv-search').addEventListener('input', () => loadHistory());
  $('#theme-toggle').addEventListener('click', async () => { const t = state.theme === 'toi' ? 'sang' : 'toi'; setTheme(t); await api.setSettings({ giao_dien: t }); });
  $('#panel-close').addEventListener('click', closePanel);
  api.onIngest((p: any) => { setUpdating(!!p.running, p.message, p.result); if (!p.running) { refreshHeader(); if (state.view === 'runs' || state.view === 'dashboard') nav(state.view); } });
  $('#btn-update').addEventListener('click', async () => { setUpdating(true, 'Đang bắt đầu cập nhật…'); await api.runIngest(); });
  const st = await api.runs(); if (st.running) setUpdating(true, 'Đang cập nhật…');
  await refreshHeader(); loadHistory(); nav('chat');
}
init();
