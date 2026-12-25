// Giao diện: 6 màn hình (Chat, Tổng quan, Kho vụ án, Kho điều luật, Trạng thái thu thập, Cài đặt) + Giới thiệu.
import { barChart, donut } from './charts';
import { esc, renderMarkdown } from './markdown';
import { LINH_VUC } from '../shared/scope';
import { dongDon, LUU_Y_DON, MAU_DON, truongThieu, type LoaiDon } from '../shared/forms';

declare global { interface Window { api: any } }
const api = window.api;
const $ = <T extends HTMLElement = HTMLElement>(s: string, r: ParentNode = document) => r.querySelector(s) as T;
const $$ = <T extends HTMLElement = HTMLElement>(s: string, r: ParentNode = document) => [...r.querySelectorAll(s)] as T[];

type View = 'chat' | 'dashboard' | 'cases' | 'laws' | 'cite' | 'similar' | 'docs' | 'hoso' | 'research' | 'forms' | 'runs' | 'settings' | 'about';
const state = { view: 'chat' as View, convId: null as number | null, busy: false, theme: 'sang', settings: null as any, ngay: '' };
const TITLES: Record<View, string> = { chat: '', dashboard: 'Tổng quan', cases: 'Kho vụ án', laws: 'Kho điều luật', cite: 'Kiểm tra trích dẫn', similar: 'Vụ án tương tự theo tình huống', docs: 'Phân tích tài liệu', hoso: 'Hồ sơ vụ việc', research: 'Nghiên cứu sâu nhiều bước', forms: 'Mẫu đơn điền sẵn', runs: 'Trạng thái thu thập', settings: 'Cài đặt', about: 'Giới thiệu' };
const NGUON: Record<string, string> = { anle: 'Án lệ – TANDTC', congbobanan: 'Công bố bản án', vbpl: 'vbpl.vn', vanbanchinhphu: 'vanban.chinhphu.vn', tat_ca: 'Tất cả nguồn' };

const fmtTime = (iso: string) => { if (!iso) return 'chưa có'; const d = new Date(iso); return isNaN(+d) ? iso : d.toLocaleString('vi-VN', { hour12: false }); };
const pill = (t: string) => { const l = (t || '').toLowerCase(); const c = /^còn hiệu lực/.test(l) ? 'ok' : /hết hiệu lực|bãi bỏ|thay thế|ngưng/.test(l) ? 'bad' : 'unk'; return `<span class="pill ${c}">${esc(t || 'Chưa xác định')}</span>`; };
/** Huy hiệu hiệu lực (bản 1.3.0): xanh còn hiệu lực, vàng đã sửa đổi, đỏ hết hiệu lực, xám chưa xác định. */
const HL_CLASS: Record<string, string> = { con: 'ok', sua_doi: 'mid', het: 'bad', chua_co: 'unk', chua_ro: 'unk' };
function hlBadge(hl: any, fallback?: string): string {
  if (!hl) return pill(fallback || '');
  const date = hl.ngay_du_lieu ? ` title="Dữ liệu hiệu lực lấy ngày ${esc(hl.ngay_du_lieu)}"` : '';
  return `<span class="pill ${HL_CLASS[hl.muc] || 'unk'}" data-hl="${esc(hl.muc)}"${date}>${esc(hl.nhan)}</span>`;
}
function hlLinks(hl: any): string {
  if (!hl) return '';
  const rows = [...(hl.thay_the || []).map((x: any) => ['Văn bản thay thế', x]), ...(hl.sua_doi_boi || []).map((x: any) => ['Văn bản sửa đổi', x]),
    ...(hl.moi_lien_quan || []).map((x: any) => ['Văn bản mới hơn, chưa rõ hiệu lực', x])];
  if (!rows.length && !hl.ngay_du_lieu) return '';
  return `<div class="hl-links">${rows.map(([k, x]: any) => `<div><b>${k}:</b> ${esc(x.ten || 'Văn bản')} số ${esc(x.so_hieu)} <button class="btn mini" data-open-vb="${esc(x.so_hieu)}">Mở ${esc(x.so_hieu)}</button><div class="hint">Căn cứ: ${esc(x.can_cu)}</div></div>`).join('')}
    ${hl.ngay_du_lieu ? `<div class="hint">Dữ liệu hiệu lực lấy ngày ${esc(hl.ngay_du_lieu)}.</div>` : ''}</div>`;
}
const srcLink = (url: string) => url ? `<a class="src" data-href="${esc(url)}" role="link" tabindex="0">${esc(url)}</a>` : '<span class="err">Thiếu link nguồn</span>';

document.addEventListener('click', (e) => {
  const a = (e.target as HTMLElement).closest('a.src') as HTMLElement | null;
  if (a) { e.preventDefault(); api.openExternal(a.dataset.href); return; }
  const vb = (e.target as HTMLElement).closest('[data-open-vb]') as HTMLElement | null;
  if (vb) { e.preventDefault(); e.stopPropagation(); lawSearch = vb.dataset.openVb || ''; lawTab = 'dieu'; lawAutoTab = true; nav('laws'); }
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
  ({ chat: viewChat, dashboard: viewDashboard, cases: viewCases, laws: viewLaws, cite: viewCite, similar: viewSimilar, docs: viewDocs, hoso: viewHoSo, research: viewResearch, forms: viewForms, runs: viewRuns, settings: viewSettings, about: viewAbout } as Record<View, () => void>)[v]();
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
const LY_DO = ['Sai điều luật', 'Thiếu căn cứ', 'Hết hiệu lực', 'Không liên quan'];
function lawCardHtml(l: any, i: number): string {
  return `<button class="card${l.gan_dung ? ' near' : ''}" data-card="luat" data-i="${i}" data-so-hieu="${esc(l.so_hieu)}" data-dieu="${esc(l.dieu)}"${l.gan_dung ? ' data-gan-dung="1"' : ''}>
    ${l.gan_dung ? '<div class="near-tag">Gần đúng</div>' : ''}<div class="t">${esc(l.dieu)}${l.tieu_de ? '. ' + esc(l.tieu_de) : ''}</div>
    <div class="m">${esc(l.ten_van_ban || 'Văn bản')} · Số hiệu ${esc(l.so_hieu)}</div>
    <div class="m">Hiệu lực: ${hlBadge(l.hieu_luc, l.tinh_trang_hieu_luc)}</div>
    ${l.canh_bao_hieu_luc ? `<div class="w">⚠️ ${esc(l.canh_bao_hieu_luc)}</div>` : ''}${l.canh_bao_ocr ? `<div class="w">⚠️ ${esc(l.canh_bao_ocr)}</div>` : ''}</button>`;
}
/** Hàng thao tác dưới câu trả lời: 👍/👎 (kèm lý do), xuất Word/PDF. */
function actionsHtml(id: number | null, fb?: { danh_gia?: number; ly_do?: string }): string {
  if (!id) return '';
  const d = Number(fb?.danh_gia || 0); const chosen = String(fb?.ly_do || '').split('; ').filter(Boolean);
  return `<div class="ans-actions" data-tin-nhan="${id}">
    <button class="icon-btn fb${d === 1 ? ' on' : ''}" data-fb="1" title="Câu trả lời hữu ích" aria-label="Hữu ích" aria-pressed="${d === 1}">👍</button>
    <button class="icon-btn fb${d === -1 ? ' on' : ''}" data-fb="-1" title="Câu trả lời chưa đạt" aria-label="Chưa đạt" aria-pressed="${d === -1}">👎</button>
    <span class="sep"></span>
    <button class="btn mini" data-export="docx" title="Xuất câu trả lời ra Word">⤓ Word</button>
    <button class="btn mini" data-export="pdf" title="Xuất câu trả lời ra PDF">⤓ PDF</button>
    <span class="ans-msg hint" aria-live="polite"></span>
    <div class="fb-reasons" ${d === -1 ? '' : 'hidden'}>Lý do: ${LY_DO.map((r) => `<button class="chip${chosen.includes(r) ? ' on' : ''}" data-ly-do="${esc(r)}">${esc(r)}</button>`).join('')}</div></div>`;
}

function answerHtml(a: any, id: number | null = null, fb?: any): string {
  const ctx = a.dang_hieu ? `<div class="ctx" data-dang-hieu>Đang hiểu: <b>${esc(a.dang_hieu)}</b> <button class="btn mini" data-hoi-rieng title="Bỏ ngữ cảnh câu trước, chỉ tìm theo câu này">Hỏi riêng câu này</button></div>` : '';
  if (!a.found) {
    const goiY = (a.goi_y_hoi_lai || []).map((g: string) => `<button class="chip" data-reask="${esc(g)}">${esc(g)}</button>`).join('');
    const near = (a.luat || []).map((l: any, i: number) => lawCardHtml(l, i)).join('');
    return `${ctx}<div class="notfound">${esc((a.markdown || '').split('\n')[0])}</div>
      ${goiY ? `<div class="sec"><h4>Có thể hỏi lại theo cách khác</h4><div class="chips" data-goi-y>${goiY}</div></div>` : ''}
      ${near ? `<div class="sec"><h4>Điều luật gần nhất (gần đúng, chưa đủ căn cứ)</h4><div class="cards">${near}</div></div>` : ''}${actionsHtml(id, fb)}`;
  }
  const luat = a.luat.map((l: any, i: number) => lawCardHtml(l, i)).join('');
  const vu = a.vu_an.map((v: any, i: number) => `<button class="card" data-card="vu_an" data-i="${i}" data-so-hieu="${esc(v.so_hieu)}" data-nhom="${esc(v.nhom || '')}">
    <div class="t">${esc(v.so_hieu)}</div>
    <div class="m">${esc(v.loai_ban_ghi)} · ${esc(v.loai_an)} · ${esc(v.cap_xet_xu)}</div>
    <div class="m">${esc(v.toa_an)}${v.nam ? ' · ' + v.nam : ''}</div>
    <div class="m">Kết quả: ${esc(v.ket_qua.length > 140 ? v.ket_qua.slice(0, 140) + '…' : v.ket_qua)}</div>${v.canh_bao_ocr ? `<div class="w">⚠️ ${esc(v.canh_bao_ocr)}</div>` : ''}</button>`).join('');
  const sumMatch = a.che_do === 'llm' ? (a.markdown.split('### Kinh nghiệm xử lý')[1] || '').split('*Các trích dẫn nguyên văn:*')[0] : '';
  const kn = a.kinh_nghiem.map((k: any, i: number) => `<div class="kn" data-card="kn" data-i="${i}" role="button" tabindex="0">“${esc(k.diem)}” <small>(${esc(k.so_hieu)}, ${esc(k.phan)}${k.ocr ? ', bản nhận dạng chữ OCR' : ''})</small></div>`).join('');
  const het = a.tat_ca_het_hieu_luc ? '<div class="banner bad" data-het-hieu-luc>⚠️ Mọi điều luật tìm được cho câu hỏi này đều đã hết hiệu lực. Không dùng các điều này làm căn cứ; hãy xem văn bản thay thế trên từng thẻ.</div>' : '';
  const kt = a.kiem_tra ? `<div class="hint kiem-tra" data-kiem-tra="${a.kiem_tra.khop}/${a.kiem_tra.tong}">✔ Đã đối chiếu ${a.kiem_tra.khop}/${a.kiem_tra.tong} trích dẫn với kho dữ liệu.</div>` : '';
  const llmNote = a.llm_nhan ? `<div class="hint llm-nhan" data-llm-nhan="${esc(a.llm_nhan)}">🖥 Đoạn tóm tắt viết bởi ${esc(a.llm_nhan)}, chỉ từ các trích dẫn bên dưới.</div>` : a.llm_ghi_chu ? `<div class="hint llm-ghi-chu" data-llm-ghi-chu>ℹ️ ${esc(a.llm_ghi_chu)}</div>` : '';
  return `${ctx}${het}<div class="sec"><h4>Căn cứ pháp luật</h4>${luat ? `<div class="cards">${luat}</div>` : '<div class="notfound">Không tìm thấy điều luật phù hợp trong kho dữ liệu.</div>'}</div>${thoiDiemHtml(a.thoi_diem)}
    <div class="sec"><h4>Vụ án tương tự <button class="btn mini" data-sim-from title="Tìm 5 vụ gần nhất theo tình huống, có đếm kết quả và vụ ngược chiều">🔎 5 vụ gần nhất theo tình huống</button></h4>${vu ? `<div class="cards">${vu}</div>` : '<div class="notfound">Không tìm thấy vụ án phù hợp trong kho dữ liệu với phạm vi đã chọn.</div>'}</div>
    <div class="sec"><h4>Kinh nghiệm xử lý</h4>${llmNote}${sumMatch.trim() ? `<div class="md">${renderMarkdown(sumMatch)}</div>` : ''}${kn || '<div class="notfound">Chưa có đoạn “nội dung án lệ” hoặc “nhận định của Tòa” phù hợp trong kho dữ liệu.</div>'}</div>${kt}${actionsHtml(id, fb)}`;
}

/** Gắn sự kiện cho hàng thao tác, gợi ý hỏi lại và nút "Hỏi riêng câu này". */
function bindAnswer(root: HTMLElement, a: any, question: string) {
  bindCards(root, a);
  root.querySelectorAll<HTMLElement>('[data-reask]').forEach((b) => b.addEventListener('click', () => ask(b.dataset.reask || '')));
  root.querySelector<HTMLElement>('[data-hoi-rieng]')?.addEventListener('click', () => ask(question, { khongNguCanh: true }));
  root.querySelector<HTMLElement>('[data-sim-from]')?.addEventListener('click', () => { simPrefill = { text: question, scope: a.pham_vi || 'tat_ca' }; nav('similar'); });
  const bar = root.querySelector<HTMLElement>('.ans-actions'); if (!bar) return;
  const id = Number(bar.dataset.tinNhan); const msg = bar.querySelector('.ans-msg') as HTMLElement;
  const reasons = () => [...bar.querySelectorAll<HTMLElement>('.chip.on')].map((c) => c.dataset.lyDo || '');
  bar.querySelectorAll<HTMLElement>('[data-fb]').forEach((b) => b.addEventListener('click', async () => {
    const v = Number(b.dataset.fb); const on = b.classList.contains('on');
    const next = on ? 0 : v;
    await api.setFeedback(id, next, next === -1 ? reasons() : []);
    bar.querySelectorAll<HTMLElement>('[data-fb]').forEach((x) => { const sel = Number(x.dataset.fb) === next; x.classList.toggle('on', sel); x.setAttribute('aria-pressed', String(sel)); });
    (bar.querySelector('.fb-reasons') as HTMLElement).hidden = next !== -1;
    msg.textContent = next === 1 ? 'Cảm ơn, đã ghi nhận.' : next === -1 ? 'Đã ghi nhận. Chọn lý do để giúp cải thiện.' : 'Đã bỏ đánh giá.';
  }));
  bar.querySelectorAll<HTMLElement>('[data-ly-do]').forEach((c) => c.addEventListener('click', async () => { c.classList.toggle('on'); await api.setFeedback(id, -1, reasons()); msg.textContent = 'Đã lưu lý do.'; }));
  bar.querySelectorAll<HTMLElement>('[data-export]').forEach((b) => b.addEventListener('click', async () => {
    msg.textContent = 'Đang xuất…';
    const r = await api.exportAnswer(id, b.dataset.export);
    msg.textContent = r.ok ? `Đã lưu: ${r.file}` : r.canceled ? '' : (r.error || 'Không xuất được tệp.');
    if (r.ok) msg.dataset.file = r.file;
  }));
}

/* ---------- Luật theo thời điểm (bản 1.5.0) ---------- */
const TD_TEN: Record<string, string> = { ap_dung: 'Áp dụng', chua_hieu_luc: 'Chưa có hiệu lực', het_hieu_luc: 'Đã hết hiệu lực', khong_ro: 'Không xác định được' };
const TD_CLS: Record<string, string> = { ap_dung: 'ok', chua_hieu_luc: 'bad', het_hieu_luc: 'bad', khong_ro: 'unk' };
const vnD = (iso: string) => { const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${m[3]}/${m[2]}/${m[1]}` : iso; };
function tdItemHtml(k: any): string {
  return `<div class="td-item" data-td-muc="${esc(k.muc)}" data-td-law="${k.law_id}"><div><span class="pill ${TD_CLS[k.muc] || 'unk'}">${esc(TD_TEN[k.muc] || k.muc)}</span> <b>${esc(k.dieu)}</b>${k.tieu_de ? '. ' + esc(k.tieu_de) : ''} — văn bản số ${esc(k.so_hieu)}</div>
    <div class="hint">${esc(k.nhan)}</div>${(k.ghi_chu || []).map((g: string) => `<div class="td-note">⚠️ ${esc(g)}</div>`).join('')}
    ${(k.tuong_ung || []).length ? `<div class="hint">Điều áp dụng vào ngày đó:</div><div class="cards">${k.tuong_ung.map((t: any) => `<button class="card" data-td-open="${t.id}"><div class="t">${esc(t.dieu)}${t.tieu_de ? '. ' + esc(t.tieu_de) : ''}</div><div class="m">${esc(t.ten_van_ban || 'Văn bản')} · số hiệu ${esc(t.so_hieu)}${t.phien_ban_cu ? ' · phiên bản cũ' : ''}</div><div class="m">${esc(t.cach_tim)}</div></button>`).join('')}</div>` : ''}
    ${(k.sua_doi || []).map((x: any) => `<div class="td-sd" data-td-sd="${x.ap_dung === true ? 'ap_dung' : x.ap_dung === false ? 'sau' : 'khong_ro'}"><b>Văn bản sửa đổi số ${esc(x.so_hieu)}:</b> ${esc(x.ghi_chu)}<div class="quote">${esc(x.doan)}</div></div>`).join('')}</div>`;
}
function thoiDiemHtml(td: any): string {
  if (!td) return '';
  return `<div class="sec td" data-thoi-diem="${esc(td.ngay)}"><h4>📅 Luật tại thời điểm ${esc(vnD(td.ngay))}</h4><div class="hint">${esc(td.tom_tat)} Dựa trên ngày có hiệu lực ghi trên nguồn; thiếu dữ liệu thì ghi "không xác định được", không đoán.</div>${td.ket_qua.map(tdItemHtml).join('')}</div>`;
}
function bindTd(root: HTMLElement) {
  root.querySelectorAll<HTMLElement>('[data-td-open]').forEach((b) => b.addEventListener('click', async (e) => { e.stopPropagation(); openLawPanel(await api.getLaw(Number(b.dataset.tdOpen))); }));
}

function bindCards(root: HTMLElement, a: any) {
  bindTd(root);
  root.querySelectorAll<HTMLElement>('[data-card]').forEach((el) => el.addEventListener('click', () => {
    const i = Number(el.dataset.i);
    if (el.dataset.card === 'luat') {
      const l = a.luat[i];
      openLawPanel({ ...l, so_hieu_van_ban: l.so_hieu, noi_dung: l.trich }, !!l.gan_dung);
    } else if (el.dataset.card === 'vu_an') {
      openCasePanel(a.vu_an[i].id);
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
  v.innerHTML = `<div class="chat">${state.convId ? convBar() : ''}<div class="messages" id="messages"><div class="col" id="col"></div></div>
    <div class="composer"><div class="when"><label title="Nhập ngày xảy ra sự việc để app chọn đúng văn bản có hiệu lực vào ngày đó">📅 Ngày xảy ra sự việc (tùy chọn) <input type="date" id="ngay-su-viec" value="${esc(state.ngay)}" min="1945-01-01" max="2100-12-31"></label>${state.ngay ? '<button class="btn mini" id="ngay-xoa">Bỏ ngày</button>' : ''}</div><div class="box"><textarea id="q" rows="1" placeholder="Nhập câu hỏi về pháp luật, xét xử…" aria-label="Câu hỏi"></textarea><button class="send" id="send" aria-label="Gửi" title="Gửi" disabled>↑</button></div>
    <div class="disclaimer">Thông tin chỉ để tham khảo, không thay thế tư vấn pháp lý chính thức.</div></div></div>`;
  const col = $('#col');
  if (state.convId) {
    const { conv, messages } = await api.getConversation(state.convId);
    if (conv) ($('#scope') as HTMLSelectElement).value = conv.pham_vi;
    let lastQ = '';
    for (const m of messages) {
      if (m.vai_tro === 'nguoi_dung') { lastQ = m.noi_dung; col.insertAdjacentHTML('beforeend', msgUser(m.noi_dung)); }
      else {
        col.insertAdjacentHTML('beforeend', msgBot(m.du_lieu ? answerHtml(m.du_lieu, m.id, { danh_gia: m.danh_gia, ly_do: m.ly_do_phan_hoi }) : `<div class="md">${renderMarkdown(m.noi_dung)}</div>`));
        if (m.du_lieu) bindAnswer(col.lastElementChild as HTMLElement, m.du_lieu, lastQ);
      }
    }
    bindConvExport();
    $('#messages').scrollTop = 1e9;
  } else {
    const sug = await api.suggestions();
    col.innerHTML = `<div class="welcome"><img src="logo.svg" width="56" height="56" alt=""><h1>Trợ lý Pháp luật &amp; Xét xử</h1>
      <p>Hỏi về điều luật, căn cứ áp dụng và kinh nghiệm xử lý từ án lệ, bản án đã công bố.</p>
      <div class="suggest" id="suggest">${sug.map((s: any) => `<button data-q="${esc(s.cau_hoi)}" data-scope="${esc(s.pham_vi)}"><small>${esc(s.nhom)}</small>${esc(s.cau_hoi)}</button>`).join('') || '<div class="hint">Chưa đủ dữ liệu để gợi ý câu hỏi.</div>'}</div></div>`;
    $$('#suggest button').forEach((b) => b.addEventListener('click', () => { ($('#scope') as HTMLSelectElement).value = b.dataset.scope || 'tat_ca'; ask(b.dataset.q || ''); }));
  }
  const nd = $<HTMLInputElement>('#ngay-su-viec');
  nd.addEventListener('change', () => { state.ngay = /^\d{4}-\d{2}-\d{2}$/.test(nd.value) ? nd.value : ''; });
  $('#ngay-xoa')?.addEventListener('click', () => { state.ngay = ''; nd.value = ''; ($('#ngay-xoa') as HTMLElement).remove(); });
  const ta = $<HTMLTextAreaElement>('#q'); const send = $<HTMLButtonElement>('#send');
  const sync = () => { send.disabled = !ta.value.trim() || state.busy; ta.style.height = 'auto'; ta.style.height = Math.min(180, ta.scrollHeight) + 'px'; };
  ta.addEventListener('input', sync);
  ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); if (!send.disabled) ask(ta.value); } });
  send.addEventListener('click', () => ask(ta.value));
  ta.focus();
}

function convBar() {
  return `<div class="conv-bar"><span class="hint">Xuất cả cuộc trò chuyện:</span><button class="btn mini" data-export-conv="docx">⤓ Word</button><button class="btn mini" data-export-conv="pdf">⤓ PDF</button><span class="hint" id="conv-msg" aria-live="polite"></span>${pinWidget('hoi_thoai', state.convId!)}</div>`;
}
function bindConvExport() {
  const bar = $('.conv-bar'); if (bar) bindPins(bar);
  $$('[data-export-conv]').forEach((b) => b.addEventListener('click', async () => {
    const m = $('#conv-msg'); m.textContent = 'Đang xuất…';
    const r = await api.exportConversation(state.convId, b.dataset.exportConv);
    m.textContent = r.ok ? `Đã lưu: ${r.file}` : r.canceled ? '' : (r.error || 'Không xuất được tệp.');
  }));
}

async function ask(q: string, opts?: { khongNguCanh?: boolean }) {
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
    const wasNew = !state.convId;
    await api.ask(reqId, state.convId, q, ($('#scope') as HTMLSelectElement).value, { ...(opts || {}), ...(state.ngay ? { ngay: state.ngay } : {}) });
    const p = await done;
    state.convId = p.convId;
    box.innerHTML = answerHtml(p.answer, p.tinNhanId);
    box.dataset.mode = p.answer.found ? 'found' : 'notfound';
    bindAnswer(box, p.answer, q);
    if (wasNew && !$('.conv-bar')) { $('.chat').insertAdjacentHTML('afterbegin', convBar()); bindConvExport(); }
    loadHistory();
  } catch (e: any) { box.innerHTML = `<div class="notfound err">Lỗi: ${esc(e?.message || e)}</div>`; }
  finally { off1(); state.busy = false; $('#messages').scrollTop = 1e9; }
}

/* ---------- Tổng quan ---------- */
async function viewDashboard() {
  const d = await api.dashboard(); const ql = await api.quality();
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
      <div class="chart" style="grid-column:1/-1" data-quality><h3>Chất lượng câu trả lời theo tuần</h3>${qualityTable(ql)}
        <div style="display:flex;gap:8px;align-items:center;margin-top:8px"><button class="btn mini" id="export-disliked" ${ql.tong_khong_thich ? '' : 'disabled'}>⤓ Xuất ${ql.tong_khong_thich} câu bị 👎 để bổ sung kiểm thử</button><span class="hint" id="q-msg" aria-live="polite"></span></div></div>
      <div class="chart" style="grid-column:1/-1"><h3>Số bản ghi mới theo từng lần cập nhật</h3>${barChart(d.theo_lan_cap_nhat.map((x: any) => ({ k: fmtTime(x.k).replace(/:\d\d$/, ''), n: Number(x.n) })), { id: 'lan_cap_nhat', label: 'Bản ghi mới theo lần cập nhật', horizontal: true })}</div>
    </div></div>`;
  $('#export-disliked')?.addEventListener('click', async () => { const r = await api.exportDisliked(); $('#q-msg').textContent = r.ok ? `Đã lưu: ${r.file}` : r.canceled ? '' : (r.error || 'Không xuất được tệp.'); });
}

function qualityTable(ql: any): string {
  if (!ql.tuan.length) return '<div class="chart-empty">Chưa có câu hỏi nào. Tỉ lệ "không tìm thấy" và tỉ lệ 👎 sẽ hiện ở đây theo từng tuần.</div>';
  const ly = ql.theo_ly_do.filter((x: any) => x.n).map((x: any) => `${esc(x.k)}: ${x.n}`).join(' · ');
  return `<table class="grid" id="quality-table"><thead><tr><th>Tuần bắt đầu</th><th>Số câu trả lời</th><th>Không tìm thấy</th><th>👍</th><th>👎</th><th>Tỉ lệ 👎</th></tr></thead><tbody>${ql.tuan.map((w: any) => `<tr data-tuan="${esc(w.tuan)}">
    <td>${esc(w.tuan.split('-').reverse().join('/'))}</td><td>${w.tra_loi}</td><td data-ktt="${w.khong_tim_thay}">${w.khong_tim_thay} (${w.ti_le_khong_tim_thay}%)</td><td>${w.thich}</td><td data-kt="${w.khong_thich}">${w.khong_thich}</td><td>${w.thich + w.khong_thich ? w.ti_le_khong_thich + '%' : '—'}</td></tr>`).join('')}</tbody></table>
    ${ly ? `<div class="hint" style="margin-top:6px">Lý do 👎: ${ly}</div>` : ''}`;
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
    ${c.nhan_dinh ? `<h3>Nhận định của Tòa (nguyên văn)</h3><div class="quote">${esc(stripOcr(c.nhan_dinh))}</div>` : ''}
    <h3>Liên kết</h3><div id="case-links" data-case-links="${c.id}"><div class="hint">Đang tải…</div></div>${pinWidget('vu_an', c.id)}</div>`;
  $('#back').addEventListener('click', () => nav('cases'));
  bindPins($('#view'));
  const lk = await api.caseLinks(c.id); $('#case-links').innerHTML = caseLinksHtml(lk); bindLinkClicks($('#case-links'));
}

const OCR_MARK = '[Bản nhận dạng chữ (OCR) từ ảnh quét';
function stripOcr(s: string): string { if (!s || !s.startsWith(OCR_MARK)) return s; const i = s.indexOf(']'); return s.slice(i + 1).replace(/^\s+/, ''); }
function ocrNote(...p: string[]): string {
  return p.some((x) => x && x.startsWith(OCR_MARK)) ? `<p class="card w" style="cursor:default">⚠️ Bản nhận dạng chữ (OCR) từ ảnh quét, có thể sai chính tả. Hãy đối chiếu với tệp PDF gốc ở link nguồn.</p>` : '';
}

/* ---------- Kho điều luật ---------- */
let lawTab: 'dieu' | 'vanBan' = 'dieu';
/** Từ khóa đặt sẵn khi mở Kho điều luật từ nút "Mở văn bản thay thế". */
let lawSearch = '';
let lawAutoTab = false;
async function viewLaws() {
  $('#view').innerHTML = `<div class="page"><div class="tabs"><button data-t="dieu">Điều luật</button><button data-t="vanBan">Văn bản</button></div>
    <div class="filters"><input type="search" id="lq" placeholder="Tìm điều luật, văn bản, số hiệu…" aria-label="Tìm kiếm điều luật"></div><div class="hint" id="lcount"></div><table class="grid" id="ltable"></table></div>`;
  $$('.tabs button').forEach((b) => b.addEventListener('click', () => { lawTab = b.dataset.t as any; renderLaws(); }));
  $('#lq').addEventListener('input', () => renderLaws());
  if (lawSearch) { ($('#lq') as HTMLInputElement).value = lawSearch; lawSearch = ''; }
  renderLaws();
}
async function renderLaws() {
  $$('.tabs button').forEach((b) => b.classList.toggle('active', b.dataset.t === lawTab));
  const r = await api.listLaws(($('#lq') as HTMLInputElement).value.trim());
  // Mở từ nút "Mở văn bản ...": văn bản chưa có điều nào trong kho thì hiện ở thẻ "Văn bản".
  if (lawAutoTab) { lawAutoTab = false; if (!r.dieu.length && r.vanBan.length) { lawTab = 'vanBan'; $$('.tabs button').forEach((b) => b.classList.toggle('active', b.dataset.t === lawTab)); } }
  if (lawTab === 'dieu') {
    $('#lcount').textContent = `${r.dieu.length} điều luật`;
    $('#ltable').innerHTML = `<thead><tr><th>Điều</th><th>Văn bản</th><th>Tình trạng hiệu lực</th><th title="Số vụ án trong kho áp dụng hoặc trích dẫn điều này">Vụ án</th><th>Nguồn</th></tr></thead><tbody>${r.dieu.map((x: any) => `<tr class="click" data-id="${x.id}">
      <td><b>${esc(x.dieu)}</b>${x.moi ? '<span class="badge-new">Mới</span>' : ''}<div>${esc(x.tieu_de)}</div></td><td>${esc(x.ten_van_ban || '—')}<div class="hint">${esc(x.so_hieu_van_ban)}</div></td>
      <td>${hlBadge(x.hieu_luc, x.tinh_trang_hieu_luc)}</td><td data-so-vu-an="${x.so_vu_an || 0}">${x.so_vu_an ? `${x.so_vu_an} vụ` : '—'}</td><td>${srcLink(x.nguon_url)}</td></tr>`).join('') || '<tr><td colspan="5">Không có điều luật phù hợp.</td></tr>'}</tbody>`;
    $$('#ltable tr.click').forEach((tr) => tr.addEventListener('click', async (e) => {
      if ((e.target as HTMLElement).closest('a.src')) return;
      openLawPanel(await api.getLaw(Number(tr.dataset.id)));
    }));
  } else {
    $('#lcount').textContent = `${r.vanBan.length} văn bản`;
    $('#ltable').innerHTML = `<thead><tr><th>Số hiệu</th><th>Tên văn bản</th><th>Ngày ban hành</th><th>Tình trạng hiệu lực</th><th>Nguồn</th></tr></thead><tbody>${r.vanBan.map((x: any) => `<tr>
      <td><b>${esc(x.so_hieu)}</b>${x.moi ? '<span class="badge-new">Mới</span>' : ''}</td><td>${esc(x.ten)}</td><td>${esc(x.ngay_ban_hanh || '—')}</td><td>${hlBadge(x.hieu_luc, x.tinh_trang_hieu_luc)}</td><td>${srcLink(x.nguon_url)}</td></tr>`).join('') || '<tr><td colspan="5">Không có văn bản phù hợp.</td></tr>'}</tbody>`;
  }
}

/* ---------- Kiểm tra trích dẫn ---------- */
const MUC_TD: Record<string, [string, string]> = { khop: ['Khớp', 'ok'], khong_khop: ['Không khớp nội dung', 'mid'], khong_tim_thay: ['Không tìm thấy', 'bad'] };
async function viewCite() {
  $('#view').innerHTML = `<div class="page cite"><p class="hint">Dán một đoạn đơn, bản luận cứ hoặc văn bản có trích dẫn. App tách mọi cụm "Điều X Luật/Bộ luật Y", "Bản án số …", "Án lệ số …" rồi đối chiếu với kho dữ liệu trên máy: có tồn tại không, còn hiệu lực không, nội dung điều có chứa ý mà đoạn văn nêu không.</p>
    <textarea id="cite-text" rows="8" placeholder="Ví dụ: Căn cứ Điều 357 Bộ luật Dân sự năm 2015, bên chậm trả tiền phải trả lãi đối với số tiền chậm trả…" aria-label="Đoạn văn cần kiểm tra"></textarea>
    <div style="display:flex;gap:8px;align-items:center;margin:10px 0"><button class="btn primary" id="cite-run">Kiểm tra trích dẫn</button><span class="hint" id="cite-msg" aria-live="polite"></span></div>
    <div id="cite-result"></div><p class="hint">Kết quả chỉ để tham khảo, không thay thế tư vấn pháp lý chính thức.</p></div>`;
  $('#cite-run').addEventListener('click', async () => {
    const t = ($('#cite-text') as HTMLTextAreaElement).value.trim();
    if (!t) { $('#cite-msg').textContent = 'Hãy dán đoạn văn cần kiểm tra.'; return; }
    $('#cite-msg').textContent = 'Đang đối chiếu…'; ($('#cite-run') as HTMLButtonElement).disabled = true;
    try {
      const rs = await api.checkCitations(t);
      const n = (m: string) => rs.filter((r: any) => r.muc === m).length;
      $('#cite-msg').textContent = rs.length ? `${rs.length} trích dẫn: ${n('khop')} khớp, ${n('khong_khop')} không khớp nội dung, ${n('khong_tim_thay')} không tìm thấy.` : 'Không thấy cụm trích dẫn nào (ví dụ "Điều 357 Bộ luật Dân sự").';
      $('#cite-result').innerHTML = rs.length ? `<table class="grid" id="cite-table"><thead><tr><th>Trích dẫn</th><th>Kết quả</th><th>Hiệu lực</th><th>Giải thích</th></tr></thead><tbody>${rs.map((r: any, i: number) => `<tr data-muc="${esc(r.muc)}" data-i="${i}" class="${r.id && r.loai === 'dieu_luat' ? 'click' : ''}">
        <td><b>${esc(r.trich_dan)}</b>${r.ten ? `<div class="hint">${esc(r.ten)}${r.so_hieu ? ' · ' + esc(r.so_hieu) : ''}</div>` : ''}<div class="hint">“${esc(r.doan_van.length > 180 ? r.doan_van.slice(0, 180) + '…' : r.doan_van)}”</div></td>
        <td><span class="pill ${MUC_TD[r.muc][1]}">${MUC_TD[r.muc][0]}</span>${r.diem != null ? `<div class="hint">trùng từ khóa ${Math.round(r.diem * 100)}%</div>` : ''}</td>
        <td>${r.hieu_luc ? hlBadge(r.hieu_luc) : '—'}</td><td>${esc(r.ly_do)}${r.nguon_url ? `<div>${srcLink(r.nguon_url)}</div>` : ''}</td></tr>`).join('')}</tbody></table>` : '';
      $$('#cite-table tr.click').forEach((tr) => tr.addEventListener('click', async (e) => {
        if ((e.target as HTMLElement).closest('a.src,button')) return;
        const r = rs[Number(tr.dataset.i)]; openLawPanel(await api.getLaw(r.id));
      }));
    } catch (e: any) { $('#cite-msg').textContent = 'Lỗi: ' + (e?.message || e); }
    finally { ($('#cite-run') as HTMLButtonElement).disabled = false; }
  });
}

/* ================= Giai đoạn 2 (bản 1.4.0) ================= */

/* ---------- Ghim vào hồ sơ ---------- */
const TEN_LOAI_MUC: Record<string, string> = { hoi_thoai: 'cuộc trò chuyện', tai_lieu: 'tài liệu', dieu_luat: 'điều luật', vu_an: 'vụ án' };
function pinWidget(loai: string, refId: number): string {
  return `<div class="pin" data-pin-loai="${esc(loai)}" data-pin-id="${refId}"><button class="btn mini" data-pin-open title="Ghim ${TEN_LOAI_MUC[loai] || ''} này vào một hồ sơ vụ việc">📌 Ghim vào hồ sơ</button>
    <span class="pin-menu" hidden><select data-pin-select aria-label="Chọn hồ sơ"></select><input data-pin-new placeholder="Tên hồ sơ mới" aria-label="Tên hồ sơ mới" hidden><button class="btn mini primary" data-pin-save>Ghim</button></span>
    <span class="hint pin-state" aria-live="polite"></span></div>`;
}
function bindPins(root: ParentNode) {
  root.querySelectorAll<HTMLElement>('.pin').forEach(async (w) => {
    if (w.dataset.bound) return; w.dataset.bound = '1';
    const loai = w.dataset.pinLoai!; const refId = Number(w.dataset.pinId);
    const st = w.querySelector('.pin-state') as HTMLElement; const menu = w.querySelector('.pin-menu') as HTMLElement;
    const sel = w.querySelector('[data-pin-select]') as HTMLSelectElement; const inp = w.querySelector('[data-pin-new]') as HTMLInputElement;
    const showOf = async () => { const of = await api.hoSoOf(loai, refId); st.textContent = of.length ? `Đã ghim vào: ${of.map((x: any) => x.ten).join(', ')}` : ''; };
    showOf();
    w.querySelector('[data-pin-open]')!.addEventListener('click', async () => {
      const list = await api.listHoSo();
      sel.innerHTML = list.map((h: any) => `<option value="${h.id}">${esc(h.ten)}</option>`).join('') + '<option value="__new">＋ Tạo hồ sơ mới…</option>';
      menu.hidden = !menu.hidden; inp.hidden = sel.value !== '__new'; if (!inp.hidden) inp.focus();
    });
    sel.addEventListener('change', () => { inp.hidden = sel.value !== '__new'; if (!inp.hidden) inp.focus(); });
    w.querySelector('[data-pin-save]')!.addEventListener('click', async () => {
      let id = Number(sel.value); let ten = sel.selectedOptions[0]?.textContent || '';
      if (sel.value === '__new') {
        ten = inp.value.trim(); if (!ten) { st.textContent = 'Hãy nhập tên hồ sơ mới.'; return; }
        const c = await api.createHoSo(ten); if (!c.ok) { st.textContent = c.error; return; } id = c.id;
      }
      const r = await api.addToHoSo(id, loai, refId);
      if (!r.ok) { st.textContent = r.error; return; }
      menu.hidden = true; inp.value = '';
      await showOf(); st.dataset.pinned = String(id);
      st.textContent = `${r.da_co ? 'Đã có sẵn trong' : 'Đã ghim vào'} «${ten}». ` + st.textContent;
    });
  });
}

/* ---------- Đồ thị pháp lý: thẻ "Liên kết" ---------- */
const cut = (s: string, n: number) => (s || '').length > n ? s.slice(0, n - 1) + '…' : (s || '');
function graphSvg(center: string, left: { t: string; s: string }[], right: { t: string; s: string }[]): string {
  // Sơ đồ dọc cho khung bên phải (hẹp): nút điều luật ở trên, cột trái văn bản sửa đổi/thay thế, cột phải vụ án.
  const L = left.slice(0, 6); const R = right.slice(0, 8);
  const W = 380; const top = 22; const y0 = 78; const rows = Math.max(L.length, R.length, 1); const H = y0 + rows * 34;
  const node = (cx: number, y: number, t: string, s: string, cls: string, w = 172) => `<g class="gn ${cls}"><rect x="${cx - w / 2}" y="${y - 13}" width="${w}" height="26" rx="8"></rect><text x="${cx}" y="${y + 4}" text-anchor="middle"><title>${esc(t + (s ? ' — ' + s : ''))}</title>${esc(cut(t, 26))}</text></g>`;
  const lx = 94; const rx = 286;
  const lines = [...L.map((_, i) => `<line x1="${W / 2}" y1="${top + 13}" x2="${lx}" y2="${y0 + i * 34 - 13}"></line>`), ...R.map((_, i) => `<line x1="${W / 2}" y1="${top + 13}" x2="${rx}" y2="${y0 + i * 34 - 13}"></line>`)].join('');
  const head = `${L.length ? `<text class="gh" x="${lx}" y="${y0 - 26}" text-anchor="middle">Văn bản</text>` : ''}${R.length ? `<text class="gh" x="${rx}" y="${y0 - 26}" text-anchor="middle">Vụ án</text>` : ''}`;
  return `<svg class="graph" viewBox="0 0 ${W} ${H}" width="100%" style="max-width:${W * 1.3}px" role="img" aria-label="Sơ đồ liên kết">${lines}${head}${L.map((n, i) => node(lx, y0 + i * 34, n.t, n.s, 'vb')).join('')}${R.map((n, i) => node(rx, y0 + i * 34, n.t, n.s, 'va')).join('')}${node(W / 2, top, center, '', 'ct', 200)}</svg>
    ${left.length > 6 || right.length > 8 ? '<div class="hint">Sơ đồ chỉ vẽ tối đa 6 văn bản và 8 vụ án; danh sách đầy đủ ở dưới.</div>' : ''}`;
}
function lawLinksHtml(g: any): string {
  if (!g.vu_an.length && !g.van_ban.length) return '<div class="notfound" data-lk-empty>Chưa có liên kết trong kho. Liên kết được dựng từ các bản án đã thu thập và câu chữ của văn bản; kho càng nhiều bản án thì càng nhiều liên kết.</div>';
  const vb = g.van_ban.map((x: any) => `<div class="lk-row" data-lk-vb="${esc(x.so_hieu)}"><span class="pill ${x.loai === 'thay_the' ? 'bad' : 'mid'}">${esc(x.ten_loai)}</span> ${esc(x.ten || 'Văn bản')} số <b>${esc(x.so_hieu)}</b>${x.nhac_dieu ? ' <span class="pill ok" data-nhac-dieu>Nhắc đúng điều này</span>' : ''}
    ${x.co_trong_kho ? `<button class="btn mini" data-open-vb="${esc(x.so_hieu)}">Mở</button>` : ''}<div class="hint">Căn cứ: ${esc(x.can_cu)}</div></div>`).join('');
  const va = g.vu_an.map((x: any) => `<div class="lk-row click" data-lk-case="${x.id}" data-lk-loai="${esc(x.loai)}" role="button" tabindex="0"><span class="pill ${x.loai === 'ap_dung' || x.loai === 'an_le_dieu' ? 'ok' : 'unk'}">${esc(x.ten_loai)}</span> <b>${esc(x.so_hieu)}</b> · ${esc(x.loai_ban_ghi)}${x.toa_an ? ' · ' + esc(x.toa_an) : ''}${x.nam ? ' · ' + x.nam : ''}${x.ket_qua_nhom ? ` · Kết quả: ${esc(x.ket_qua_nhom)}` : ''}<div class="hint">${esc(cut(x.ten, 140))}</div></div>`).join('');
  return `${graphSvg(g.dieu || 'Điều luật', g.van_ban.map((x: any) => ({ t: `${x.ten_loai}: ${x.so_hieu}`, s: x.ten })), g.vu_an.map((x: any) => ({ t: x.so_hieu, s: x.ten_loai })))}
    <h4>Vụ án áp dụng hoặc trích dẫn điều này (${g.vu_an.length})</h4>${va || '<div class="hint">Chưa có vụ án nào trong kho viện dẫn điều này.</div>'}
    <h4>Văn bản sửa đổi, thay thế (${g.van_ban.length})</h4>${vb || '<div class="hint">Không thấy văn bản sửa đổi hoặc thay thế trong kho.</div>'}
    <div class="hint">Liên kết suy từ câu chữ trong dữ liệu đã thu thập (phần quyết định, nhận định của bản án; điều "hiệu lực thi hành", tên văn bản sửa đổi). Mỗi dòng ghi rõ căn cứ.</div>`;
}
function caseLinksHtml(g: any): string {
  if (!g.dieu_luat.length && !g.vu_an.length) return '<div class="notfound" data-lk-empty>Chưa có liên kết: điều luật vụ án viện dẫn chưa có trong kho, hoặc không nêu bản án liên quan.</div>';
  const dl = g.dieu_luat.map((x: any) => `<div class="lk-row click" data-lk-law="${x.id}" role="button" tabindex="0"><span class="pill ${x.loai === 'ap_dung' || x.loai === 'an_le_dieu' ? 'ok' : 'unk'}">${esc(x.ten_loai)}</span> <b>${esc(x.dieu)}</b>${x.tieu_de ? '. ' + esc(cut(x.tieu_de, 90)) : ''} — ${esc(x.ten_van_ban || 'Văn bản')} (${esc(x.so_hieu)})</div>`).join('');
  const va = g.vu_an.map((x: any) => `<div class="lk-row click" data-lk-case="${x.id}" role="button" tabindex="0"><span class="pill mid">${esc(x.ten_loai)}</span> <b>${esc(x.so_hieu)}</b>${x.toa_an ? ' · ' + esc(x.toa_an) : ''}<div class="hint">Căn cứ: ${esc(cut(x.can_cu, 220))}</div></div>`).join('');
  return `${dl ? `<h4>Điều luật (${g.dieu_luat.length})</h4>${dl}` : ''}${va ? `<h4>Vụ án liên quan (${g.vu_an.length})</h4>${va}` : ''}`;
}
function bindLinkClicks(root: HTMLElement) {
  root.querySelectorAll<HTMLElement>('[data-lk-case]').forEach((el) => el.addEventListener('click', () => openCasePanel(Number(el.dataset.lkCase))));
  root.querySelectorAll<HTMLElement>('[data-lk-law]').forEach((el) => el.addEventListener('click', async () => openLawPanel(await api.getLaw(Number(el.dataset.lkLaw)))));
}
function panelTabs(nd: string, lkLabel = 'Liên kết'): string {
  return `<div class="ptabs" role="tablist"><button data-ptab="nd" class="active" role="tab">Nội dung</button><button data-ptab="lk" role="tab">${lkLabel}</button></div><div data-pane="nd">${nd}</div><div data-pane="lk" hidden><div class="hint">Đang tải…</div></div>`;
}
function bindPanelTabs(onLk: () => Promise<string>) {
  const body = $('#panel-body'); let loaded = false;
  body.querySelectorAll<HTMLElement>('[data-ptab]').forEach((b) => b.addEventListener('click', async () => {
    body.querySelectorAll<HTMLElement>('[data-ptab]').forEach((x) => x.classList.toggle('active', x === b));
    body.querySelectorAll<HTMLElement>('[data-pane]').forEach((p) => { p.hidden = p.dataset.pane !== b.dataset.ptab; });
    if (b.dataset.ptab === 'lk' && !loaded) { loaded = true; const p = body.querySelector('[data-pane="lk"]') as HTMLElement; p.innerHTML = await onLk(); bindLinkClicks(p); }
  }));
}
/** Panel điều luật dùng chung (chat, kho điều luật, kiểm tra trích dẫn, đồ thị, hồ sơ): Nội dung | Liên kết. */
function openLawPanel(l: any, ganDung = false) {
  if (!l) return;
  const so = l.so_hieu_van_ban || l.so_hieu;
  const nd = `${ganDung ? '<p class="card w" style="cursor:default">Điều luật gần nhất, chưa đủ căn cứ để trả lời câu hỏi. Chỉ để tự xem thêm.</p>' : ''}<h3>${esc(l.dieu)}${l.tieu_de ? '. ' + esc(l.tieu_de) : ''}</h3><div class="hint">${esc(l.ten_van_ban || '')} · Số hiệu ${esc(so)}</div>
    <p>Hiệu lực: ${hlBadge(l.hieu_luc, l.tinh_trang_hieu_luc)}</p>${hlLinks(l.hieu_luc)}${l.canh_bao_hieu_luc ? `<p class="card w" style="cursor:default">⚠️ ${esc(l.canh_bao_hieu_luc)}</p>` : ''}${l.canh_bao_ocr ? `<p class="card w" style="cursor:default">⚠️ ${esc(l.canh_bao_ocr)}</p>` : ocrNote(l.noi_dung || '')}
    ${l.id ? `<div class="td-check"><label>📅 Áp dụng vào ngày <input type="date" data-td-date value="${esc(state.ngay)}" min="1945-01-01" max="2100-12-31"></label> <button class="btn mini" data-td-run>Xem</button><div data-td-out></div></div>` : ''}
    <h4>Nguyên văn</h4><div class="quote">${esc(stripOcr(l.noi_dung || l.trich || ''))}</div><h4>Nguồn</h4>${srcLink(l.nguon_url)}${l.id ? pinWidget('dieu_luat', l.id) : ''}`;
  openPanel(ganDung ? 'Điều luật gần đúng' : 'Điều luật', l.id ? panelTabs(nd) : nd);
  $('#panel-body').dataset.lawId = String(l.id || '');
  bindPins($('#panel-body'));
  const tdBtn = $('#panel-body').querySelector<HTMLElement>('[data-td-run]');
  tdBtn?.addEventListener('click', async () => {
    const d = ($('#panel-body').querySelector('[data-td-date]') as HTMLInputElement).value; const out = $('#panel-body').querySelector('[data-td-out]') as HTMLElement;
    if (!d) { out.innerHTML = '<div class="hint">Hãy chọn ngày.</div>'; return; }
    const r = await api.lawAtDate(l.id, d);
    out.innerHTML = r.ok ? tdItemHtml(r.ket_qua) : `<div class="hint err">${esc(r.error)}</div>`; bindTd(out);
  });
  if (l.id) bindPanelTabs(async () => lawLinksHtml(await api.lawLinks(l.id)));
}
/** Panel vụ án dùng chung: Nội dung | Liên kết. */
async function openCasePanel(id: number) {
  const c = await api.getCase(id); if (!c) return;
  const nd = `<h3>${esc(c.so_hieu)}</h3><div class="hint">${c.loai_ban_ghi === 'an_le' ? 'Án lệ' : 'Bản án'} · ${esc(c.loai_an || '')} · ${esc(c.cap_xet_xu || '')} · ${esc(c.toa_an || '')}${c.nam ? ' · ' + c.nam : ''}</div>${ocrNote(c.noi_dung_an_le, c.nhan_dinh, c.ket_qua)}
    <h4>Kết quả</h4><div class="quote">${esc(stripOcr(c.ket_qua) || 'Chưa bóc tách được')}</div>
    <h4>Nguyên văn trích</h4><div class="quote">${esc([c.ten, c.tom_tat, c.noi_dung_an_le && 'Nội dung án lệ: ' + stripOcr(c.noi_dung_an_le)].filter(Boolean).join('\n\n'))}</div><h4>Nguồn</h4>${srcLink(c.nguon_url)}${pinWidget('vu_an', c.id)}`;
  openPanel('Vụ án', panelTabs(nd));
  $('#panel-body').dataset.caseId = String(c.id);
  bindPins($('#panel-body'));
  bindPanelTabs(async () => caseLinksHtml(await api.caseLinks(c.id)));
}

/* ---------- Vụ án tương tự theo tình huống ---------- */
let simPrefill: { text: string; scope: string } | null = null;
const CHIEU_CLS: Record<string, string> = { chap_nhan: 'ok', bac: 'bad', giu_nguyen: 'unk', sua_huy: 'mid', co_toi: 'bad', khong_toi: 'ok', dinh_chi: 'unk', khac: 'unk' };
function similarHtml(r: any): string {
  if (!r) return '';
  const mau = `<div class="banner mau" data-mau>⚠️ ${esc(r.mau.ghi_chu)}</div>`;
  if (!r.tim_thay) return `${mau}<div class="notfound" data-sim-empty>Không tìm thấy vụ án đủ gần với tình huống trong kho dữ liệu. Có thể mô tả rõ hơn: ai tranh chấp với ai, về việc gì, đã yêu cầu gì.</div>`;
  const tk = r.thong_ke.map((x: any) => `<span class="pill ${CHIEU_CLS[x.chieu] || 'unk'}" data-tk-chieu="${esc(x.chieu)}" data-tk-n="${x.n}">${esc(x.ten)}: ${x.n}</span>`).join(' ');
  const cards = r.vu_an.map((v: any, i: number) => `<button class="card sim${v.nguoc_chieu ? ' nguoc' : ''}" data-sim-card="${v.id}" data-i="${i}" data-chieu="${esc(v.chieu)}"${v.nguoc_chieu ? ' data-nguoc="1"' : ''}${v.ngoai_top ? ' data-ngoai-top="1"' : ''}>
    ${v.nguoc_chieu ? `<div class="near-tag nguoc-tag">${v.ngoai_top ? 'Vụ ngược chiều (thêm để đối chiếu)' : 'Ngược chiều'}</div>` : ''}<div class="t">${esc(v.so_hieu)}</div>
    <div class="m">${esc(v.loai_ban_ghi)} · ${esc(v.loai_an)} · ${esc(v.cap_xet_xu)}</div><div class="m">${esc(v.toa_an)}${v.nam ? ' · ' + v.nam : ''}</div>
    <div class="m">Kết quả: <span class="pill ${CHIEU_CLS[v.chieu] || 'unk'}">${esc(v.ten_chieu)}</span></div>
    <ul class="why">${v.ly_do.map((x: string) => `<li>${esc(x)}</li>`).join('')}</ul></button>`).join('');
  const dl = r.dieu_luat.length ? `<div class="hint">Điều luật dùng để so: ${r.dieu_luat.map((d: any) => `<a class="lk-law" data-lk-law="${d.id}" role="button" tabindex="0">${esc(d.dieu)} (${esc(d.so_hieu)})</a>`).join(', ')}</div>` : '';
  return `${mau}<div class="sim-stats" data-thong-ke><b>Kết quả ${Math.min(5, r.vu_an.filter((v: any) => !v.ngoai_top).length)} vụ gần nhất:</b> ${tk}</div>
    <div class="hint" data-nguoc-note>${esc(r.nguoc_chieu.ghi_chu)}</div><div class="cards">${cards}</div>${dl}
    <p class="hint">Kết quả của các vụ trước không bảo đảm kết quả vụ của anh/chị; mỗi vụ có tình tiết riêng. Thông tin chỉ để tham khảo, không thay thế tư vấn pháp lý chính thức.</p>`;
}
function bindSimilar(root: HTMLElement) {
  root.querySelectorAll<HTMLElement>('[data-sim-card]').forEach((el) => el.addEventListener('click', () => openCasePanel(Number(el.dataset.simCard))));
  bindLinkClicks(root);
}
async function viewSimilar() {
  $('#view').innerHTML = `<div class="page sim-page"><p class="hint">Mô tả sự việc bằng lời của anh/chị: ai, việc gì, đã yêu cầu gì. App tìm 5 vụ án gần nhất trong kho trên máy, đếm kết quả và luôn hiện ít nhất 1 vụ ngược chiều nếu kho có.</p>
    <textarea id="sim-text" rows="5" placeholder="Ví dụ: Hàng xóm xây tường lấn sang đất nhà tôi khoảng 0,5 m, tôi yêu cầu tháo dỡ nhưng họ không đồng ý…" aria-label="Mô tả tình huống"></textarea>
    <div style="display:flex;gap:8px;align-items:center;margin:10px 0"><select id="sim-scope" aria-label="Phạm vi">${LINH_VUC.map((x) => `<option value="${x.id}">${esc(x.ten)}</option>`).join('')}</select>
    <button class="btn primary" id="sim-run">Tìm vụ án tương tự</button><span class="hint" id="sim-msg" aria-live="polite"></span></div><div id="sim-result"></div></div>`;
  const run = async () => {
    const t = ($('#sim-text') as HTMLTextAreaElement).value.trim();
    if (!t) { $('#sim-msg').textContent = 'Hãy mô tả tình huống.'; return; }
    $('#sim-msg').textContent = 'Đang tìm…'; ($('#sim-run') as HTMLButtonElement).disabled = true;
    try { const r = await api.findSimilar(t, ($('#sim-scope') as HTMLSelectElement).value); $('#sim-result').innerHTML = similarHtml(r); $('#sim-result').dataset.done = '1'; bindSimilar($('#sim-result')); $('#sim-msg').textContent = ''; }
    catch (e: any) { $('#sim-msg').textContent = 'Lỗi: ' + (e?.message || e); }
    finally { ($('#sim-run') as HTMLButtonElement).disabled = false; }
  };
  $('#sim-run').addEventListener('click', run);
  if (simPrefill) { ($('#sim-text') as HTMLTextAreaElement).value = simPrefill.text; ($('#sim-scope') as HTMLSelectElement).value = simPrefill.scope; simPrefill = null; run(); }
}

/* ---------- Phân tích tài liệu ---------- */
const MUC_TD2: Record<string, [string, string]> = { khop: ['Khớp', 'ok'], khong_khop: ['Không khớp nội dung', 'mid'], khong_tim_thay: ['Không tìm thấy', 'bad'] };
function docResultHtml(d: any): string {
  const p = d.phan_tich; const tt = p.thong_tin;
  const info = [['Số hiệu', tt.so_hieu], ['Tòa án', tt.toa_an], ['Ngày', tt.ngay], ['Cấp xét xử', tt.cap_xet_xu], ['Loại án', tt.loai_an]].filter((x) => x[1]);
  const tom = p.tom_tat.map((s: any) => `<h4>${esc(s.phan)}</h4>${s.cau.map((c: string) => `<div class="quote">${esc(c)}</div>`).join('')}`).join('');
  const tl = p.dong_thoi_gian.length ? `<table class="grid" id="doc-timeline"><thead><tr><th style="width:110px">Thời điểm</th><th>Sự kiện (câu trong tài liệu)</th></tr></thead><tbody>${p.dong_thoi_gian.map((e: any) => `<tr data-ngay="${esc(e.ngay)}"><td>${esc(e.hien_thi)}</td><td>${esc(e.su_kien)}</td></tr>`).join('')}</tbody></table>${p.tong_su_kien > p.dong_thoi_gian.length ? `<div class="hint">Hiện ${p.dong_thoi_gian.length}/${p.tong_su_kien} mốc thời gian.</div>` : ''}` : '<div class="hint" id="doc-timeline-empty">Không thấy ngày tháng nào trong tài liệu.</div>';
  const td = p.trich_dan.length ? `<table class="grid" id="doc-cite"><thead><tr><th>Trích dẫn</th><th>Kết quả</th><th>Hiệu lực</th><th>Giải thích</th></tr></thead><tbody>${p.trich_dan.map((r: any) => `<tr data-muc="${esc(r.muc)}" ${r.id && r.loai === 'dieu_luat' ? `class="click" data-lk-law="${r.id}"` : r.id && r.loai === 'vu_an' ? `class="click" data-lk-case="${r.id}"` : ''}>
    <td><b>${esc(r.trich_dan)}</b>${r.ten ? `<div class="hint">${esc(r.ten)}${r.so_hieu ? ' · ' + esc(r.so_hieu) : ''}</div>` : ''}</td><td><span class="pill ${MUC_TD2[r.muc][1]}">${MUC_TD2[r.muc][0]}</span></td><td>${r.hieu_luc ? hlBadge(r.hieu_luc) : '—'}</td><td>${esc(r.ly_do)}</td></tr>`).join('')}</tbody></table>` : '<div class="hint">Không thấy cụm trích dẫn điều luật hoặc bản án nào.</div>';
  return `<div class="doc-result" data-doc-id="${d.id}"><h3>${esc(d.ten_tep)}</h3><div class="hint">${esc(String(d.loai).toUpperCase())}${d.ocr ? ' · chữ nhận dạng từ ảnh quét (OCR)' : ''} · ${p.so_ky_tu.toLocaleString('vi-VN')} ký tự · lưu trên máy này, không gửi đi đâu</div>
    ${p.canh_bao.map((w: string) => `<p class="card w" style="cursor:default" data-canh-bao>⚠️ ${esc(w)}</p>`).join('')}${pinWidget('tai_lieu', d.id)}
    ${info.length ? `<div class="meta">${info.map(([k, v]) => `<div>${esc(k)}</div><div>${esc(v)}</div>`).join('')}</div>` : ''}
    <div class="sec" data-doc-sec="tom_tat"><h3>Tóm tắt</h3><div class="hint">Các câu trích nguyên văn từ tài liệu, chọn tự động theo từng phần.</div>${tom || '<div class="hint">Không chọn được câu tóm tắt.</div>'}</div>
    <div class="sec" data-doc-sec="dong_thoi_gian"><h3>Dòng thời gian</h3>${tl}</div>
    <div class="sec" data-doc-sec="trich_dan"><h3>Điều luật và bản án được trích dẫn</h3>${td}</div>
    <div class="sec" data-doc-sec="vu_an"><h3>Vụ án tương tự trong kho</h3><div id="doc-similar">${similarHtml(p.vu_an_tuong_tu)}</div></div>
    <p class="hint">Thông tin chỉ để tham khảo, không thay thế tư vấn pháp lý chính thức.</p></div>`;
}
let docOpenId: number | null = null;
async function viewDocs() {
  $('#view').innerHTML = `<div class="page docs-page"><div class="drop" id="drop" tabindex="0" role="button" aria-label="Kéo thả hoặc chọn tài liệu">
      <div style="font-size:28px">📄</div><div><b>Kéo thả bản án, quyết định hoặc đơn vào đây</b></div><div class="hint">PDF (kể cả ảnh quét), Word .docx hoặc .txt, tối đa 30 MB. Tài liệu được xử lý và lưu trên máy này, không gửi đi đâu.</div>
      <div style="margin-top:8px"><button class="btn primary" id="doc-choose">Chọn tệp…</button><input type="file" id="doc-file" accept=".pdf,.docx,.txt" hidden></div></div>
    <div class="hint" id="doc-msg" aria-live="polite"></div><div id="doc-result"></div><h3>Tài liệu đã phân tích</h3><div id="doc-list"></div></div>`;
  const show = (d: any) => { $('#doc-result').innerHTML = docResultHtml(d); bindPins($('#doc-result')); bindSimilar($('#doc-result')); };
  const handle = async (f: File) => {
    $('#doc-msg').textContent = `Đang đọc và phân tích ${f.name}… (PDF ảnh quét cần nhận dạng chữ, có thể mất vài phút)`; $('#doc-msg').dataset.state = 'busy';
    try {
      const buf = new Uint8Array(await f.arrayBuffer());
      const r = await api.analyzeDocument(f.name, buf);
      if (!r.ok) { $('#doc-msg').textContent = r.error; $('#doc-msg').dataset.state = 'error'; return; }
      $('#doc-msg').textContent = 'Đã phân tích xong.'; $('#doc-msg').dataset.state = 'done'; show(r); listDocs();
    } catch (e: any) { $('#doc-msg').textContent = 'Lỗi: ' + (e?.message || e); $('#doc-msg').dataset.state = 'error'; }
  };
  const drop = $('#drop');
  drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); const f = e.dataTransfer?.files?.[0]; if (f) handle(f); });
  $('#doc-choose').addEventListener('click', (e) => { e.stopPropagation(); ($('#doc-file') as HTMLInputElement).click(); });
  $('#doc-file').addEventListener('change', () => { const f = ($('#doc-file') as HTMLInputElement).files?.[0]; if (f) handle(f); ($('#doc-file') as HTMLInputElement).value = ''; });
  const listDocs = async () => {
    const ls = await api.listDocuments();
    $('#doc-list').innerHTML = ls.length ? `<table class="grid"><tbody>${ls.map((x: any) => `<tr data-doc-row="${x.id}"><td><b>${esc(x.ten_tep)}</b><div class="hint">${esc(String(x.loai).toUpperCase())}${x.ocr ? ' · OCR' : ''} · ${fmtTime(x.tao_luc)}</div></td>
      <td style="width:170px;text-align:right"><button class="btn mini" data-doc-open="${x.id}">Mở</button> <button class="btn mini" data-doc-del="${x.id}">Xóa</button></td></tr>`).join('')}</tbody></table>` : '<div class="hint">Chưa có tài liệu nào.</div>';
    $$('[data-doc-open]').forEach((b) => b.addEventListener('click', async () => show(await api.getDocument(Number(b.dataset.docOpen)))));
    $$('[data-doc-del]').forEach((b) => b.addEventListener('click', async () => {
      if (b.dataset.confirm !== '1') { b.dataset.confirm = '1'; b.textContent = 'Bấm lần nữa để xóa'; return; }
      await api.deleteDocument(Number(b.dataset.docDel)); if ($('.doc-result')?.dataset.docId === b.dataset.docDel) $('#doc-result').innerHTML = ''; listDocs();
    }));
  };
  await listDocs();
  if (docOpenId) { const id = docOpenId; docOpenId = null; const d = await api.getDocument(id); if (d) show(d); }
}

/* ---------- Hồ sơ vụ việc ---------- */
let hoSoOpenId: number | null = null;
async function viewHoSo(): Promise<void> {
  if (hoSoOpenId) return hoSoDetail(hoSoOpenId);
  const ls = await api.listHoSo();
  $('#view').innerHTML = `<div class="page"><p class="hint">Mỗi hồ sơ gom các cuộc trò chuyện, tài liệu đã nạp, ghi chú, điều luật và vụ án đã ghim của một vụ việc. Ghim bằng nút 📌 trên điều luật, vụ án, tài liệu hoặc cuộc trò chuyện. Dữ liệu chỉ lưu trên máy này.</p>
    <div class="filters"><input id="hs-new-name" placeholder="Tên hồ sơ mới, ví dụ: Tranh chấp ranh giới với nhà bên" aria-label="Tên hồ sơ mới" style="flex:1"><button class="btn primary" id="hs-create">＋ Tạo hồ sơ</button></div><div class="hint" id="hs-msg"></div>
    <table class="grid" id="hs-list"><thead><tr><th>Hồ sơ</th><th>Số mục</th><th>Cập nhật</th></tr></thead><tbody>${ls.map((h: any) => `<tr class="click" data-hs-id="${h.id}"><td><b>${esc(h.ten)}</b>${h.mo_ta ? `<div class="hint">${esc(cut(h.mo_ta, 120))}</div>` : ''}</td><td>${h.so_muc}</td><td>${fmtTime(h.cap_nhat_luc)}</td></tr>`).join('') || '<tr><td colspan="3">Chưa có hồ sơ nào.</td></tr>'}</tbody></table></div>`;
  $('#hs-create').addEventListener('click', async () => {
    const r = await api.createHoSo(($('#hs-new-name') as HTMLInputElement).value);
    if (!r.ok) { $('#hs-msg').textContent = r.error; return; }
    hoSoDetail(r.id);
  });
  $$('[data-hs-id]').forEach((tr) => tr.addEventListener('click', () => hoSoDetail(Number(tr.dataset.hsId))));
}
async function hoSoDetail(id: number): Promise<void> {
  hoSoOpenId = null;
  const h = await api.getHoSo(id); if (!h) return viewHoSo();
  const m = h.muc;
  const rm = (x: any) => `<button class="btn mini" data-hs-rm="${x.muc_id}" title="Bỏ khỏi hồ sơ (không xóa bản ghi gốc)">Bỏ</button>`;
  const sec = (key: string, title: string, rows: string, empty: string) => `<div class="sec hs-sec" data-hs-sec="${key}"><h3>${title}</h3>${rows || `<div class="hint">${empty}</div>`}</div>`;
  $('#view').innerHTML = `<div class="page hoso" data-hs-detail="${h.id}"><button class="btn" id="hs-back">← Danh sách hồ sơ</button>
    <h2 style="margin:14px 0 4px" id="hs-title">${esc(h.ten)}</h2>${h.mo_ta ? `<div class="hint">${esc(h.mo_ta)}</div>` : ''}
    <div class="filters" style="margin-top:10px"><button class="btn mini" id="hs-rename">Đổi tên</button><button class="btn mini" data-hs-export="docx">⤓ Xuất Word</button><button class="btn mini" data-hs-export="pdf">⤓ Xuất PDF</button><button class="btn mini" id="hs-del">Xóa hồ sơ</button><span class="hint" id="hs-msg" aria-live="polite"></span></div>
    ${sec('ghi_chu', `Ghi chú (${m.ghi_chu.length})`, m.ghi_chu.map((g: any) => `<div class="lk-row" data-hs-note="${g.muc_id}"><div class="note-text">${esc(g.noi_dung)}</div><div class="hint">${fmtTime(g.cap_nhat_luc)} <button class="btn mini" data-hs-edit="${g.muc_id}">Sửa</button> ${rm(g)}</div></div>`).join(''), 'Chưa có ghi chú.')}
    <div class="note-add"><textarea id="hs-note" rows="3" placeholder="Thêm ghi chú: tình tiết, việc cần làm, mốc thời hạn…" aria-label="Ghi chú mới"></textarea><button class="btn primary" id="hs-note-add">Thêm ghi chú</button></div>
    ${sec('dieu_luat', `Điều luật đã ghim (${m.dieu_luat.length})`, m.dieu_luat.map((x: any) => `<div class="lk-row"><span ${x.mat ? '' : `class="click" data-lk-law="${x.ref_id}" role="button" tabindex="0"`}><b>${esc(x.dieu)}</b>${x.tieu_de ? '. ' + esc(cut(x.tieu_de, 90)) : ''}${x.so_hieu ? ` — ${esc(x.ten_van_ban || 'Văn bản')} (${esc(x.so_hieu)})` : ''}</span> ${rm(x)}</div>`).join(''), 'Chưa ghim điều luật nào. Mở một điều luật và bấm 📌.')}
    ${sec('vu_an', `Vụ án đã ghim (${m.vu_an.length})`, m.vu_an.map((x: any) => `<div class="lk-row"><span ${x.mat ? '' : `class="click" data-lk-case="${x.ref_id}" role="button" tabindex="0"`}><b>${esc(x.so_hieu)}</b>${x.toa_an ? ' · ' + esc(x.toa_an) : ''}${x.nam ? ' · ' + x.nam : ''}</span> ${rm(x)}</div>`).join(''), 'Chưa ghim vụ án nào.')}
    ${sec('tai_lieu', `Tài liệu (${m.tai_lieu.length})`, m.tai_lieu.map((x: any) => `<div class="lk-row"><span ${x.mat ? '' : `class="click" data-hs-doc="${x.ref_id}" role="button" tabindex="0"`}><b>${esc(x.ten_tep)}</b>${x.loai ? ` · ${esc(String(x.loai).toUpperCase())}` : ''}${x.ocr ? ' · OCR' : ''}</span> ${rm(x)}</div>`).join(''), 'Chưa có tài liệu. Phân tích một tài liệu rồi bấm 📌.')}
    ${sec('hoi_thoai', `Cuộc trò chuyện (${m.hoi_thoai.length})`, m.hoi_thoai.map((x: any) => `<div class="lk-row"><span ${x.mat ? '' : `class="click" data-hs-conv="${x.ref_id}" role="button" tabindex="0"`}><b>${esc(x.tieu_de)}</b>${x.so_cau ? ` · ${x.so_cau} câu hỏi` : ''}</span> ${rm(x)}</div>`).join(''), 'Chưa có cuộc trò chuyện. Trong màn chat, bấm 📌 ở thanh trên cùng.')}
    <p class="hint">Thông tin chỉ để tham khảo, không thay thế tư vấn pháp lý chính thức.</p></div>`;
  const v = $('#view'); const msg = $('#hs-msg');
  $('#hs-back').addEventListener('click', () => viewHoSo());
  bindLinkClicks(v);
  $$('[data-hs-doc]').forEach((el) => el.addEventListener('click', () => { docOpenId = Number(el.dataset.hsDoc); nav('docs'); }));
  $$('[data-hs-conv]').forEach((el) => el.addEventListener('click', () => { state.convId = Number(el.dataset.hsConv); loadHistory(); nav('chat'); }));
  $$('[data-hs-rm]').forEach((b) => b.addEventListener('click', async () => { await api.removeFromHoSo(Number(b.dataset.hsRm)); hoSoDetail(id); }));
  $('#hs-note-add').addEventListener('click', async () => { const t = ($('#hs-note') as HTMLTextAreaElement).value; const r = await api.addToHoSo(id, 'ghi_chu', null, t); if (!r.ok) { msg.textContent = r.error; return; } hoSoDetail(id); });
  $$('[data-hs-edit]').forEach((b) => b.addEventListener('click', () => {
    const row = b.closest('[data-hs-note]') as HTMLElement; const cur = (row.querySelector('.note-text') as HTMLElement).textContent || '';
    row.innerHTML = `<textarea rows="3" data-hs-edit-text style="width:100%">${esc(cur)}</textarea><button class="btn mini primary" data-hs-edit-save>Lưu</button>`;
    row.querySelector('[data-hs-edit-save]')!.addEventListener('click', async () => { const r = await api.updateNote(Number(b.dataset.hsEdit), (row.querySelector('textarea') as HTMLTextAreaElement).value); if (!r.ok) { msg.textContent = r.error; return; } hoSoDetail(id); });
  }));
  $('#hs-rename').addEventListener('click', () => {
    const t = $('#hs-title'); t.innerHTML = `<input id="hs-name-input" value="${esc(h.ten)}" aria-label="Tên hồ sơ"> <button class="btn mini primary" id="hs-name-save">Lưu tên</button>`;
    $('#hs-name-save').addEventListener('click', async () => { const r = await api.renameHoSo(id, ($('#hs-name-input') as HTMLInputElement).value); if (!r.ok) { msg.textContent = r.error; return; } hoSoDetail(id); });
  });
  $('#hs-del').addEventListener('click', async () => {
    const b = $('#hs-del'); if (b.dataset.confirm !== '1') { b.dataset.confirm = '1'; b.textContent = 'Bấm lần nữa để xóa hồ sơ (không xóa hội thoại, tài liệu gốc)'; return; }
    await api.deleteHoSo(id); viewHoSo();
  });
  $$('[data-hs-export]').forEach((b) => b.addEventListener('click', async () => {
    msg.textContent = 'Đang xuất…'; const r = await api.exportHoSo(id, b.dataset.hsExport);
    msg.textContent = r.ok ? `Đã lưu: ${r.file}` : r.canceled ? '' : (r.error || 'Không xuất được tệp.'); if (r.ok) msg.dataset.file = r.file;
  }));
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

/* ---------- Nghiên cứu sâu nhiều bước (bản 1.5.0) ---------- */
const refsHtml = (ns: number[]) => ns.map((n) => `<a class="cite" data-cite="${n}" role="button" tabindex="0">[${n}]</a>`).join('');
function researchHtml(id: number, b: any): string {
  const steps = b.buoc.map((k: any) => `<div class="rs-step" data-rs-step="${k.buoc.so}" data-rs-found="${k.tim_thay ? 1 : 0}"><h4>Bước ${k.buoc.so}. ${esc(k.buoc.tieu_de)}</h4>
    ${k.tim_thay ? `<ul>${k.diem.map((d: any) => `<li>${esc(d.text)} ${refsHtml(d.nguon)}</li>`).join('')}</ul>${k.ghi_chu ? `<div class="hint">${esc(k.ghi_chu)}</div>` : ''}` : `<div class="notfound">${esc(k.ghi_chu || 'Không tìm thấy.')}</div>`}</div>`).join('');
  const kl = `<div class="sec rs-ket-luan" data-rs-ket-luan="${esc(b.ket_luan_che_do)}"><h4>Tổng hợp ${b.ket_luan_che_do === 'mo_hinh' ? `<span class="pill ok">viết bởi ${esc(b.mo_hinh)}, đã kiểm tra trích dẫn</span>` : '<span class="pill unk">ghép từ các phát hiện</span>'}</h4>
    <ul>${b.ket_luan.map((d: any) => `<li>${esc(d.text)} ${refsHtml(d.nguon)}</li>`).join('')}</ul>${b.ghi_chu_mo_hinh ? `<div class="hint" data-rs-ghi-chu>ℹ️ ${esc(b.ghi_chu_mo_hinh)}</div>` : ''}</div>`;
  const src = `<div class="sec"><h4>Nguồn (${b.nguon.length})</h4><ol class="rs-nguon">${b.nguon.map((s: any) => `<li data-nguon="${s.so}" data-kind="${s.kind}" data-ref-id="${s.id}" class="click" role="button" tabindex="0">${esc(s.nhan)} ${s.hieu_luc ? hlBadge(s.hieu_luc) : ''}</li>`).join('')}</ol></div>`;
  return `<div class="rs-report" data-rs-id="${id}"><div class="rs-head"><b>${esc(b.cau_hoi)}</b>${b.ngay_su_viec ? ` · 📅 ${esc(vnD(b.ngay_su_viec))}` : ''}<div class="hint">Kế hoạch ${b.ke_hoach.length} bước (${b.lap_ke_hoach === 'mo_hinh' ? 'do mô hình đề xuất' : 'theo quy tắc'}) · ${fmtTime(b.tao_luc)}</div></div>
    ${kl}${steps}${src}${thoiDiemHtml(b.thoi_diem)}
    <div class="ans-actions"><button class="btn mini" data-rs-export="docx">⤓ Word</button><button class="btn mini" data-rs-export="pdf">⤓ PDF</button><span class="hint" id="rs-exp-msg" aria-live="polite"></span></div>
    <div class="disclaimer">Thông tin chỉ để tham khảo, không thay thế tư vấn pháp lý chính thức.</div></div>`;
}
function bindResearch(root: HTMLElement, id: number, b: any) {
  bindTd(root);
  const openSrc = async (n: number) => { const s = b.nguon[n - 1]; if (!s) return; if (s.kind === 'luat') openLawPanel(await api.getLaw(s.id)); else openCasePanel(s.id); };
  root.querySelectorAll<HTMLElement>('[data-cite]').forEach((a) => a.addEventListener('click', () => openSrc(Number(a.dataset.cite))));
  root.querySelectorAll<HTMLElement>('[data-nguon]').forEach((a) => a.addEventListener('click', () => openSrc(Number(a.dataset.nguon))));
  root.querySelectorAll<HTMLElement>('[data-rs-export]').forEach((x) => x.addEventListener('click', async () => {
    const m = $('#rs-exp-msg'); m.textContent = 'Đang xuất…';
    const r = await api.exportResearch(id, x.dataset.rsExport);
    m.textContent = r.ok ? `Đã lưu: ${r.file}` : r.canceled ? '' : (r.error || 'Không xuất được tệp.'); if (r.ok) m.dataset.file = r.file;
  }));
}
async function loadResearchList() {
  const ls = await api.listResearch();
  $('#rs-list').innerHTML = ls.length ? `<table class="grid"><tbody>${ls.map((r: any) => `<tr class="click" data-rs-open="${r.id}"><td>${esc(r.cau_hoi)}${r.ngay_su_viec ? ` <span class="hint">· 📅 ${esc(vnD(r.ngay_su_viec))}</span>` : ''}</td><td style="width:160px">${fmtTime(r.tao_luc)}</td><td style="width:40px"><button class="icon-btn" data-rs-del="${r.id}" title="Xóa báo cáo" aria-label="Xóa báo cáo">🗑</button></td></tr>`).join('')}</tbody></table>` : '<div class="hint">Chưa có báo cáo nào.</div>';
  $$('[data-rs-open]').forEach((tr) => tr.addEventListener('click', async (e) => {
    if ((e.target as HTMLElement).dataset.rsDel) { await api.deleteResearch(Number((e.target as HTMLElement).dataset.rsDel)); loadResearchList(); return; }
    const r = await api.getResearch(Number(tr.dataset.rsOpen)); if (!r) return;
    $('#rs-result').innerHTML = researchHtml(r.id, r.bao_cao); bindResearch($('#rs-result'), r.id, r.bao_cao); $('#rs-result').scrollIntoView();
  }));
}
async function viewResearch() {
  $('#view').innerHTML = `<div class="page research"><p class="hint">Dành cho câu hỏi phức tạp, nhiều vấn đề. App lập kế hoạch 3–6 bước, tra từng bước trong kho trên máy, rồi viết báo cáo có trích dẫn đánh số. Mọi trích dẫn trỏ về điều luật, vụ án có trong kho. Nếu đã bật mô hình trong Cài đặt, mô hình giúp lập kế hoạch và viết phần tổng hợp; phần tổng hợp phải qua kiểm tra trích dẫn.</p>
    <textarea id="rs-q" rows="4" placeholder="Ví dụ: Hàng xóm xây tường lấn sang đất nhà tôi từ năm 2018. Tôi muốn khởi kiện thì còn thời hiệu không và nộp đơn ở tòa nào?" aria-label="Câu hỏi nghiên cứu"></textarea>
    <div style="display:flex;gap:8px;align-items:center;margin:10px 0;flex-wrap:wrap"><select id="rs-scope" aria-label="Phạm vi">${LINH_VUC.map((x) => `<option value="${x.id}">${esc(x.ten)}</option>`).join('')}</select>
    <label class="hint">📅 Ngày xảy ra sự việc (tùy chọn) <input type="date" id="rs-ngay" value="${esc(state.ngay)}" min="1945-01-01" max="2100-12-31"></label>
    <button class="btn primary" id="rs-run">Bắt đầu nghiên cứu</button><span class="hint" id="rs-msg" aria-live="polite"></span></div>
    <ol id="rs-plan" class="rs-plan"></ol><div id="rs-result"></div><h3 style="margin-top:18px">Báo cáo đã lưu</h3><div id="rs-list"></div></div>`;
  loadResearchList();
  let reqId = '';
  const off = api.onResearch((p: any) => {
    if (p.reqId !== reqId || !document.body.contains($('#rs-plan'))) return;
    if (p.ke_hoach) $('#rs-plan').innerHTML = p.ke_hoach.map((s: any) => `<li data-plan-step="${s.so}" data-state="cho">${esc(s.tieu_de)}</li>`).join('');
    if (p.buoc) $$('#rs-plan [data-plan-step]').forEach((li) => { const n = Number(li.dataset.planStep); li.dataset.state = n < p.buoc ? 'xong' : n === p.buoc ? 'dang' : 'cho'; });
    $('#rs-msg').textContent = p.trang_thai || '';
  });
  $('#rs-run').addEventListener('click', async () => {
    const q = ($('#rs-q') as HTMLTextAreaElement).value.trim(); if (!q) { $('#rs-msg').textContent = 'Hãy nhập câu hỏi.'; return; }
    const ngay = ($('#rs-ngay') as HTMLInputElement).value;
    reqId = Math.random().toString(36).slice(2); ($('#rs-run') as HTMLButtonElement).disabled = true; $('#rs-result').innerHTML = ''; $('#rs-plan').innerHTML = '';
    try {
      const r = await api.runResearch(reqId, q, ($('#rs-scope') as HTMLSelectElement).value, ngay);
      if (!r.ok) { $('#rs-msg').textContent = r.error || 'Không chạy được.'; return; }
      $$('#rs-plan [data-plan-step]').forEach((li) => { li.dataset.state = 'xong'; });
      $('#rs-msg').textContent = 'Xong.'; $('#rs-result').dataset.done = '1';
      $('#rs-result').innerHTML = researchHtml(r.id, r.bao_cao); bindResearch($('#rs-result'), r.id, r.bao_cao); loadResearchList();
    } catch (e: any) { $('#rs-msg').textContent = 'Lỗi: ' + (e?.message || e); }
    finally { ($('#rs-run') as HTMLButtonElement).disabled = false; }
  });
  const obs = new MutationObserver(() => { if (!document.body.contains($('#rs-plan'))) { off(); obs.disconnect(); } });
  obs.observe($('#view'), { childList: true });
}

/* ---------- Mẫu đơn điền sẵn (bản 1.5.0) ---------- */
const formState = { loai: 'khoi_kien' as LoaiDon, id: null as number | null, data: {} as Record<string, string> };
function formPreviewHtml(loai: LoaiDon, d: Record<string, string>): string {
  return dongDon(loai, d).map((l) => `<div class="fl ${l.can || ''}${l.dam ? ' b' : ''}${l.nghieng ? ' i' : ''}${l.thut ? ' in' : ''}">${esc(l.t)}</div>`).join('');
}
async function viewForms() {
  const L = formState.loai; const m = MAU_DON[L];
  const [info, hs, docs, drafts] = await Promise.all([api.formInfo(L), api.listHoSo(), api.listDocuments(), api.listForms()]);
  const field = (t: any) => {
    const val = esc(formState.data[t.id] || '');
    const inp = t.kieu === 'ngay' ? `<input type="date" data-f="${t.id}" value="${val}">` : t.kieu === 'chon' ? `<select data-f="${t.id}"><option value="">— chọn —</option>${t.lua_chon.map((o: string) => `<option${formState.data[t.id] === o ? ' selected' : ''}>${esc(o)}</option>`).join('')}</select>`
      : t.nhieu_dong ? `<textarea data-f="${t.id}" rows="3" placeholder="${esc(t.goi_y)}">${val}</textarea>` : `<input type="text" data-f="${t.id}" value="${val}" placeholder="${esc(t.goi_y)}">`;
    return `<label class="ff">${t.so ? `<span class="hint">(${t.so})</span> ` : ''}${esc(t.nhan)}${t.bat_buoc ? ' <span class="req" title="Bắt buộc">*</span>' : ''}${inp}</label>`;
  };
  const cc = info.can_cu;
  $('#view').innerHTML = `<div class="page forms-page"><div class="tabs">${(['khoi_kien', 'khang_cao'] as LoaiDon[]).map((x) => `<button data-loai="${x}" class="${x === L ? 'active' : ''}">${esc(MAU_DON[x].ten)}</button>`).join('')}</div>
    <div class="banner mau" data-luu-y>⚠️ ${esc(LUU_Y_DON)}</div>
    <div class="filters"><select id="fm-hoso" aria-label="Hồ sơ vụ việc"><option value="">Điền từ hồ sơ vụ việc…</option>${hs.map((h: any) => `<option value="${h.id}">${esc(h.ten)}</option>`).join('')}</select>
      ${L === 'khang_cao' ? `<select id="fm-tailieu" aria-label="Bản án đã phân tích"><option value="">Lấy số, ngày bản án từ tài liệu đã phân tích…</option>${docs.map((d: any) => `<option value="${d.id}">${esc(d.ten_tep)}</option>`).join('')}</select>` : ''}
      <button class="btn" id="fm-prefill">Điền sẵn</button><span class="hint" id="fm-prefill-msg" aria-live="polite"></span></div>
    <div class="forms-grid"><form class="form" id="fm-form" onsubmit="return false"><label class="ff">Tên bản nháp<input type="text" id="fm-ten" value="${esc(String(formState.data.__ten || m.ten))}"></label>${m.truong.map(field).join('')}
      <div style="display:flex;gap:8px;flex-wrap:wrap"><button type="button" class="btn" id="fm-save">Lưu bản nháp</button><button type="button" class="btn primary" id="fm-export">⤓ Xuất Word</button><button type="button" class="btn" id="fm-new">Đơn mới</button></div>
      <div class="hint" id="fm-msg" aria-live="polite"></div></form>
      <div><h4>Xem trước <span class="hint">(${esc(m.mau_so)})</span></h4><div class="form-preview" id="fm-preview">${formPreviewHtml(L, formState.data)}</div>
      <h4>Căn cứ trong kho</h4><div id="fm-cancu" data-can-cu="${cc.co.map((c: any) => c.dieu).join(',')}">${cc.co.map((c: any) => `<button class="card" data-fm-law="${c.id}"><div class="t">${esc(c.dieu)}${c.tieu_de ? '. ' + esc(c.tieu_de) : ''}</div><div class="m">${esc(c.ten_van_ban)} · số hiệu ${esc(c.so_hieu)}</div><div class="m">${esc(cut(c.trich, 220))}</div></button>`).join('')}
        ${cc.thieu.length ? `<div class="hint" data-can-cu-thieu>Kho chưa có ${esc(cc.thieu.join(', '))} Bộ luật Tố tụng dân sự; anh/chị tự đối chiếu văn bản chính thức.</div>` : ''}</div></div></div>
    <h3 style="margin-top:18px">Bản nháp đã lưu</h3><div id="fm-list">${formListHtml(drafts)}</div></div>`;
  const collect = () => { const d: Record<string, string> = {}; $$<HTMLInputElement>('[data-f]').forEach((el) => { d[el.dataset.f!] = el.value; }); d.__ten = ($('#fm-ten') as HTMLInputElement).value; formState.data = d; return d; };
  const strip = (d: Record<string, string>) => { const o = { ...d }; delete o.__ten; return o; };
  $('#fm-form').addEventListener('input', () => { $('#fm-preview').innerHTML = formPreviewHtml(L, collect()); });
  $$('[data-loai]').forEach((b) => b.addEventListener('click', () => { if (b.dataset.loai === L) return; formState.loai = b.dataset.loai as LoaiDon; formState.id = null; formState.data = {}; viewForms(); }));
  $$('[data-fm-law]').forEach((b) => b.addEventListener('click', async () => openLawPanel(await api.getLaw(Number(b.dataset.fmLaw)))));
  $('#fm-prefill').addEventListener('click', async () => {
    const hoSoId = Number(($('#fm-hoso') as HTMLSelectElement).value) || null; const taiLieuId = Number(($('#fm-tailieu') as HTMLSelectElement | null)?.value || 0) || null;
    if (!hoSoId && !taiLieuId) { $('#fm-prefill-msg').textContent = 'Hãy chọn hồ sơ hoặc tài liệu.'; return; }
    const r = await api.formPrefill(L, { hoSoId, taiLieuId }); const cur = collect();
    for (const [k, val] of Object.entries(r.du_lieu as Record<string, string>)) if (!String(cur[k] || '').trim()) { const el = $(`[data-f="${k}"]`) as HTMLInputElement | null; if (el) el.value = val; }
    $('#fm-preview').innerHTML = formPreviewHtml(L, collect());
    $('#fm-prefill-msg').textContent = r.ghi_chu.join(' ') || 'Không có thông tin để điền.'; $('#fm-prefill-msg').dataset.done = '1';
  });
  $('#fm-save').addEventListener('click', async () => { const d = collect(); const r = await api.saveForm(formState.id, L, d.__ten, strip(d)); if (r.ok) { formState.id = r.id; renderFormList(); } $('#fm-msg').textContent = r.ok ? 'Đã lưu bản nháp trên máy.' : r.error; });
  $('#fm-export').addEventListener('click', async () => {
    const d = collect(); $('#fm-msg').textContent = 'Đang xuất…';
    const r = await api.exportForm(formState.id, L, d.__ten, strip(d)); formState.id = r.id || formState.id;
    const thieu = truongThieu(L, strip(d));
    $('#fm-msg').textContent = r.ok ? `Đã lưu: ${r.file}.${thieu.length ? ` Mục bắt buộc còn trống: ${thieu.join('; ')}.` : ''} Anh/chị tự kiểm tra, ký và nộp.` : r.canceled ? '' : (r.error || 'Không xuất được tệp.');
    if (r.ok) $('#fm-msg').dataset.file = r.file;
    renderFormList();
  });
  $('#fm-new').addEventListener('click', () => { formState.id = null; formState.data = {}; viewForms(); });
  bindFormList();
}
function bindFormList() {
  $$('[data-fm-open]').forEach((tr) => tr.addEventListener('click', async (e) => {
    const del = (e.target as HTMLElement).dataset.fmDel; if (del) { await api.deleteForm(Number(del)); if (formState.id === Number(del)) { formState.id = null; formState.data = {}; } viewForms(); return; }
    const f = await api.getForm(Number(tr.dataset.fmOpen)); if (!f) return;
    formState.loai = f.loai === 'khang_cao' ? 'khang_cao' : 'khoi_kien'; formState.id = f.id; formState.data = { ...f.du_lieu, __ten: f.ten }; viewForms();
  }));
}
function formListHtml(drafts: any[]): string {
  return drafts.length ? `<table class="grid"><tbody>${drafts.map((d: any) => `<tr class="click" data-fm-open="${d.id}"><td>${esc(d.ten)}</td><td>${esc(MAU_DON[(d.loai === 'khang_cao' ? 'khang_cao' : 'khoi_kien') as LoaiDon].ten)}</td><td style="width:160px">${fmtTime(d.cap_nhat_luc)}</td><td style="width:40px"><button class="icon-btn" data-fm-del="${d.id}" title="Xóa bản nháp" aria-label="Xóa bản nháp">🗑</button></td></tr>`).join('')}</tbody></table>` : '<div class="hint">Chưa có bản nháp nào.</div>';
}
async function renderFormList() { const el = $('#fm-list'); if (!el) return; el.innerHTML = formListHtml(await api.listForms()); bindFormList(); }

/* ---------- Cài đặt ---------- */
async function viewSettings() {
  const s = await api.getSettings(); state.settings = s;
  $('#view').innerHTML = `<div class="page"><form class="form" id="sf">
    <label>Giờ cập nhật hằng ngày<input type="time" id="s-time" value="${esc(s.gio_cap_nhat)}"></label>
    <label class="row"><input type="checkbox" id="s-tray" ${s.chay_nen_khay ? 'checked' : ''}> Chạy nền ở khay hệ thống khi đóng cửa sổ</label>
    <label class="row"><input type="checkbox" id="s-boot" ${s.khoi_dong_cung_windows ? 'checked' : ''}> Khởi động cùng Windows</label>
    <label class="row"><input type="checkbox" id="s-dark" ${s.giao_dien === 'toi' ? 'checked' : ''}> Giao diện tối</label>
    <h3 style="margin:8px 0 0">Mô hình viết tóm tắt (tùy chọn)</h3>
    <div class="hint">Không bật mô hình, ứng dụng vẫn trả lời bằng tìm kiếm trên máy, kể cả khi không có mạng. Mô hình chỉ viết đoạn tóm tắt từ các trích dẫn đã tìm được, và giúp nghiên cứu sâu lập kế hoạch.</div>
    <label>Nhà cung cấp<select id="s-prov"><option value="none">Không dùng</option><option value="ollama">Ollama trên máy (không cần mạng, dữ liệu không rời máy)</option><option value="openai">OpenAI hoặc tương thích OpenAI (qua Internet)</option><option value="anthropic">Anthropic (qua Internet)</option></select></label>
    <div id="s-ollama" class="card" style="cursor:default" hidden><b>Ollama trên máy</b>
      <div class="hint">Cần cài Ollama (trang ollama.com) và tải một mô hình, ví dụ gõ lệnh <code>ollama pull qwen2.5:7b</code>. Máy nên có khoảng 16 GB RAM. Ứng dụng chỉ gọi Ollama ở máy này (127.0.0.1); câu hỏi và trích dẫn không gửi ra Internet.</div>
      <div style="display:flex;gap:8px;align-items:center;margin-top:6px"><button type="button" class="btn" id="s-ollama-check">Kiểm tra Ollama</button><span class="hint" id="s-ollama-status" aria-live="polite"></span></div>
      <div id="s-ollama-models"></div></div>
    <label>Tên model<input type="text" id="s-model" value="${esc(s.llm_model)}" placeholder="Để trống để dùng mặc định" list="s-model-list"><datalist id="s-model-list"></datalist></label>
    <label>Địa chỉ API (tùy chọn)<input type="text" id="s-base" value="${esc(s.llm_base_url)}" placeholder="Để trống để dùng mặc định"></label>
    <div id="s-key-row"><label>API key<input type="password" id="s-key" placeholder="${s.co_api_key ? 'Đã lưu trong Windows Credential Manager' : 'Chưa có'}" autocomplete="off"></label>
    <div class="hint">API key được lưu trong Windows Credential Manager, không lưu trong file hay cơ sở dữ liệu.</div></div>
    <div style="display:flex;gap:8px"><button type="button" class="btn primary" id="s-save">Lưu cài đặt</button><button type="button" class="btn" id="s-delkey">Xóa API key</button></div>
    <div id="s-msg" class="hint"></div></form></div>`;
  ($('#s-prov') as HTMLSelectElement).value = s.llm_provider;
  const syncProv = () => {
    const p = ($('#s-prov') as HTMLSelectElement).value; const ol = p === 'ollama';
    $('#s-ollama').hidden = !ol; $('#s-key-row').hidden = ol || p === 'none'; ($('#s-delkey') as HTMLElement).hidden = ol || p === 'none';
    ($('#s-base') as HTMLInputElement).placeholder = ol ? 'http://127.0.0.1:11434' : 'Để trống để dùng mặc định';
    ($('#s-model') as HTMLInputElement).placeholder = ol ? 'qwen2.5:7b' : 'Để trống để dùng mặc định';
  };
  syncProv(); $('#s-prov').addEventListener('change', syncProv);
  $('#s-ollama-check').addEventListener('click', async () => {
    const st = $('#s-ollama-status'); st.textContent = 'Đang kiểm tra…';
    const r = await api.checkOllama(($('#s-base') as HTMLInputElement).value.trim());
    st.dataset.ok = r.ok ? '1' : '0';
    st.textContent = r.ok ? `Ollama đang chạy. ${r.models.length ? `Đã có ${r.models.length} mô hình.` : `Chưa có mô hình nào: gõ lệnh ollama pull ${r.mo_hinh_goi_y}.`}` : r.error;
    $('#s-model-list').innerHTML = r.models.map((m: string) => `<option value="${esc(m)}">`).join('');
    $('#s-ollama-models').innerHTML = r.models.length ? `<div class="chips">${r.models.map((m: string) => `<button type="button" class="chip" data-model="${esc(m)}">${esc(m)}</button>`).join('')}</div><div class="hint">Bấm để chọn mô hình.</div>` : '';
    $$('[data-model]').forEach((b) => b.addEventListener('click', () => { ($('#s-model') as HTMLInputElement).value = b.dataset.model || ''; }));
  });
  $('#s-dark').addEventListener('change', async (e) => { const t = (e.target as HTMLInputElement).checked ? 'toi' : 'sang'; setTheme(t); await api.setSettings({ giao_dien: t }); });
  $('#s-save').addEventListener('click', async () => {
    const prov = ($('#s-prov') as HTMLSelectElement).value;
    const r = await api.setSettings({ gio_cap_nhat: ($('#s-time') as HTMLInputElement).value, chay_nen_khay: ($('#s-tray') as HTMLInputElement).checked, khoi_dong_cung_windows: ($('#s-boot') as HTMLInputElement).checked, llm_provider: prov, llm_model: ($('#s-model') as HTMLInputElement).value.trim(), llm_base_url: ($('#s-base') as HTMLInputElement).value.trim() });
    if (r.loi) { $('#s-msg').textContent = r.loi; return; }
    const key = ($('#s-key') as HTMLInputElement).value;
    let msg = 'Đã lưu cài đặt.';
    if (key && prov !== 'none' && prov !== 'ollama') { const k = await api.setApiKey(prov, key); msg = k.ok ? 'Đã lưu cài đặt và API key vào Windows Credential Manager.' : k.error; }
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
  ($('#scope') as HTMLSelectElement).innerHTML = LINH_VUC.map((x) => `<option value="${x.id}">${esc(x.ten)}</option>`).join('');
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
