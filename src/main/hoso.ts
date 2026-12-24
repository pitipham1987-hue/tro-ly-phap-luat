// Hồ sơ vụ việc (bản 1.4.0): gom hội thoại, tài liệu đã nạp, ghi chú, điều luật và vụ án đã ghim theo từng vụ việc.
// Lưu trong CSDL trên máy (bảng ho_so, ho_so_muc). Xuất ra Word/PDF bằng bộ xuất của bản 1.3.0.
import type { Db } from './db';
import type { AgentAnswer } from '../shared/types';
import type { ExportBlock, ExportDoc, ExportItem } from './export';

export type LoaiMuc = 'hoi_thoai' | 'tai_lieu' | 'ghi_chu' | 'dieu_luat' | 'vu_an';
export const LOAI_MUC: LoaiMuc[] = ['hoi_thoai', 'tai_lieu', 'ghi_chu', 'dieu_luat', 'vu_an'];

const now = () => new Date().toISOString();

export function createHoSo(db: Db, ten: string, moTa = ''): number {
  const t = String(ten || '').trim().slice(0, 120);
  if (!t) throw new Error('Hãy đặt tên hồ sơ.');
  const n = now();
  db.run('INSERT INTO ho_so (ten, mo_ta, tao_luc, cap_nhat_luc) VALUES (?,?,?,?)', [t, String(moTa || '').slice(0, 2000), n, n]);
  return db.lastId();
}

export function renameHoSo(db: Db, id: number, ten: string, moTa?: string) {
  const t = String(ten || '').trim().slice(0, 120); if (!t) throw new Error('Hãy đặt tên hồ sơ.');
  db.run('UPDATE ho_so SET ten=?, mo_ta=COALESCE(?, mo_ta), cap_nhat_luc=? WHERE id=?', [t, moTa === undefined ? null : String(moTa).slice(0, 2000), now(), id]);
}

export function deleteHoSo(db: Db, id: number) {
  db.run('DELETE FROM ho_so_muc WHERE ho_so_id=?', [id]);
  db.run('DELETE FROM ho_so WHERE id=?', [id]);
}

export function listHoSo(db: Db) {
  return db.all(`SELECT h.*, (SELECT COUNT(*) FROM ho_so_muc m WHERE m.ho_so_id=h.id) AS so_muc FROM ho_so h ORDER BY h.cap_nhat_luc DESC`);
}

/** Thêm một mục; mục đã có (cùng loại, cùng bản ghi) thì không thêm lại. Ghi chú luôn thêm mới. */
export function addMuc(db: Db, hoSoId: number, loai: LoaiMuc, refId: number | null, noiDung = ''): { id: number; da_co: boolean } {
  if (!LOAI_MUC.includes(loai)) throw new Error('Loại mục không hợp lệ.');
  if (!db.get('SELECT 1 FROM ho_so WHERE id=?', [hoSoId])) throw new Error('Không tìm thấy hồ sơ.');
  if (loai !== 'ghi_chu') {
    const ok = loai === 'hoi_thoai' ? db.get('SELECT 1 FROM hoi_thoai WHERE id=?', [refId]) : loai === 'tai_lieu' ? db.get('SELECT 1 FROM tai_lieu WHERE id=?', [refId])
      : loai === 'dieu_luat' ? db.get('SELECT 1 FROM dieu_luat WHERE id=?', [refId]) : db.get('SELECT 1 FROM vu_an WHERE id=?', [refId]);
    if (!ok) throw new Error('Không tìm thấy bản ghi để ghim.');
    const cur = db.get('SELECT id FROM ho_so_muc WHERE ho_so_id=? AND loai=? AND ref_id=?', [hoSoId, loai, refId]);
    if (cur) return { id: Number(cur.id), da_co: true };
  } else if (!String(noiDung || '').trim()) throw new Error('Ghi chú trống.');
  const n = now();
  db.run('INSERT INTO ho_so_muc (ho_so_id, loai, ref_id, noi_dung, tao_luc, cap_nhat_luc) VALUES (?,?,?,?,?,?)', [hoSoId, loai, loai === 'ghi_chu' ? null : refId, String(noiDung || '').slice(0, 20000), n, n]);
  const id = db.lastId();
  db.run('UPDATE ho_so SET cap_nhat_luc=? WHERE id=?', [n, hoSoId]);
  return { id, da_co: false };
}

export function updateGhiChu(db: Db, mucId: number, noiDung: string) {
  if (!String(noiDung || '').trim()) throw new Error('Ghi chú trống.');
  const m = db.get("SELECT ho_so_id FROM ho_so_muc WHERE id=? AND loai='ghi_chu'", [mucId]); if (!m) throw new Error('Không tìm thấy ghi chú.');
  const n = now();
  db.run('UPDATE ho_so_muc SET noi_dung=?, cap_nhat_luc=? WHERE id=?', [String(noiDung).slice(0, 20000), n, mucId]);
  db.run('UPDATE ho_so SET cap_nhat_luc=? WHERE id=?', [n, m.ho_so_id]);
}

export function removeMuc(db: Db, mucId: number) {
  const m = db.get('SELECT ho_so_id FROM ho_so_muc WHERE id=?', [mucId]);
  db.run('DELETE FROM ho_so_muc WHERE id=?', [mucId]);
  if (m) db.run('UPDATE ho_so SET cap_nhat_luc=? WHERE id=?', [now(), m.ho_so_id]);
}

/** Hồ sơ đầy đủ: mỗi mục kèm thông tin bản ghi gốc (bản ghi đã bị xóa thì ghi rõ). */
export function getHoSo(db: Db, id: number): (Record<string, any> & { muc: Record<LoaiMuc, any[]>; so_muc: number }) | null {
  const hs = db.get('SELECT * FROM ho_so WHERE id=?', [id]); if (!hs) return null;
  const muc = db.all('SELECT * FROM ho_so_muc WHERE ho_so_id=? ORDER BY id', [id]);
  const group: Record<LoaiMuc, any[]> = { hoi_thoai: [], tai_lieu: [], ghi_chu: [], dieu_luat: [], vu_an: [] };
  for (const m of muc) {
    const base = { muc_id: Number(m.id), ref_id: m.ref_id == null ? null : Number(m.ref_id), tao_luc: m.tao_luc };
    if (m.loai === 'ghi_chu') { group.ghi_chu.push({ ...base, noi_dung: m.noi_dung, cap_nhat_luc: m.cap_nhat_luc }); continue; }
    if (m.loai === 'hoi_thoai') {
      const c = db.get('SELECT id, tieu_de, cap_nhat_luc, (SELECT COUNT(*) FROM tin_nhan t WHERE t.hoi_thoai_id=hoi_thoai.id AND vai_tro=\'nguoi_dung\') AS so_cau FROM hoi_thoai WHERE id=?', [m.ref_id]);
      group.hoi_thoai.push(c ? { ...base, tieu_de: c.tieu_de, so_cau: Number(c.so_cau), cap_nhat_luc: c.cap_nhat_luc } : { ...base, mat: true, tieu_de: 'Cuộc trò chuyện đã bị xóa' });
    } else if (m.loai === 'tai_lieu') {
      const t = db.get('SELECT id, ten_tep, loai, kich_thuoc, ocr, tao_luc FROM tai_lieu WHERE id=?', [m.ref_id]);
      group.tai_lieu.push(t ? { ...base, ten_tep: t.ten_tep, loai: t.loai, kich_thuoc: Number(t.kich_thuoc), ocr: !!t.ocr } : { ...base, mat: true, ten_tep: 'Tài liệu đã bị xóa' });
    } else if (m.loai === 'dieu_luat') {
      const l = db.get(`SELECT d.id, d.dieu, d.tieu_de, d.so_hieu_van_ban, d.nguon_url, COALESCE(v.ten,'') AS ten_van_ban FROM dieu_luat d LEFT JOIN van_ban v ON v.so_hieu_chuan=lower(d.so_hieu_van_ban) AND v.nguon=d.nguon WHERE d.id=?`, [m.ref_id]);
      group.dieu_luat.push(l ? { ...base, dieu: l.dieu, tieu_de: l.tieu_de, so_hieu: l.so_hieu_van_ban, ten_van_ban: l.ten_van_ban, nguon_url: l.nguon_url } : { ...base, mat: true, dieu: 'Điều luật không còn trong kho' });
    } else if (m.loai === 'vu_an') {
      const v = db.get('SELECT id, so_hieu, ten, loai_an, cap_xet_xu, toa_an, nam, ket_qua, nguon_url FROM vu_an WHERE id=?', [m.ref_id]);
      group.vu_an.push(v ? { ...base, so_hieu: v.so_hieu, ten: v.ten, loai_an: v.loai_an, cap_xet_xu: v.cap_xet_xu, toa_an: v.toa_an, nam: v.nam, ket_qua: v.ket_qua, nguon_url: v.nguon_url } : { ...base, mat: true, so_hieu: 'Vụ án không còn trong kho' });
    }
  }
  return { ...hs, muc: group, so_muc: muc.length };
}

/** Các hồ sơ đang chứa một bản ghi (để hiện "Đã ghim vào ..."). */
export function hoSoChua(db: Db, loai: LoaiMuc, refId: number) {
  return db.all('SELECT h.id, h.ten FROM ho_so h JOIN ho_so_muc m ON m.ho_so_id=h.id WHERE m.loai=? AND m.ref_id=? ORDER BY h.ten', [loai, refId]);
}

function parse(s: string | null): AgentAnswer | null { try { return s ? JSON.parse(s) : null; } catch { return null; } }

/** Dựng nội dung xuất Word/PDF cho cả hồ sơ: ghi chú, điều luật, vụ án, tài liệu (tóm tắt + dòng thời gian), rồi các hội thoại. */
export function hoSoExport(db: Db, id: number): Pick<ExportDoc, 'tieu_de' | 'items' | 'mo_dau'> | null {
  const hs = getHoSo(db, id); if (!hs) return null;
  const b: ExportBlock[] = [];
  b.push({ k: 'h2', t: 'Thông tin hồ sơ' });
  b.push({ k: 'p', t: `Tên hồ sơ: ${hs.ten}` });
  if (hs.mo_ta) b.push({ k: 'p', t: `Mô tả: ${hs.mo_ta}` });
  b.push({ k: 'p', t: `Tạo lúc: ${hs.tao_luc} · Cập nhật: ${hs.cap_nhat_luc} · ${hs.so_muc} mục` });
  if (hs.muc.ghi_chu.length) { b.push({ k: 'h2', t: 'Ghi chú' }); for (const g of hs.muc.ghi_chu) b.push({ k: 'quote', t: g.noi_dung }); }
  if (hs.muc.dieu_luat.length) {
    b.push({ k: 'h2', t: 'Điều luật đã ghim' });
    for (const l of hs.muc.dieu_luat) {
      if (l.mat) { b.push({ k: 'li', t: l.dieu }); continue; }
      const nd = db.get('SELECT noi_dung FROM dieu_luat WHERE id=?', [l.ref_id])?.noi_dung || '';
      b.push({ k: 'li', t: `${l.dieu}${l.tieu_de ? '. ' + l.tieu_de : ''} — ${l.ten_van_ban || 'Văn bản'} (số hiệu ${l.so_hieu})` });
      b.push({ k: 'quote', t: String(nd).length > 1500 ? String(nd).slice(0, 1500) + '…' : String(nd) });
    }
    b.push({ k: 'table', head: ['Điều luật', 'Văn bản', 'Loại', 'Nguồn'], rows: hs.muc.dieu_luat.filter((l: any) => !l.mat).map((l: any) => ({ cells: [l.dieu, l.so_hieu, 'Điều luật', l.nguon_url || 'Thiếu link nguồn'], link: l.nguon_url })) });
  }
  if (hs.muc.vu_an.length) {
    b.push({ k: 'h2', t: 'Vụ án đã ghim' });
    for (const v of hs.muc.vu_an) b.push({ k: 'li', t: v.mat ? v.so_hieu : `${v.so_hieu} — ${v.loai_an || ''}, ${v.cap_xet_xu || ''}, ${v.toa_an || ''}${v.nam ? ', năm ' + v.nam : ''}. Kết quả: ${String(v.ket_qua || '').slice(0, 400)}` });
    b.push({ k: 'table', head: ['Vụ án', 'Tòa', 'Năm', 'Nguồn'], rows: hs.muc.vu_an.filter((v: any) => !v.mat).map((v: any) => ({ cells: [v.so_hieu, v.toa_an || '—', String(v.nam ?? '—'), v.nguon_url || 'Thiếu link nguồn'], link: v.nguon_url })) });
  }
  if (hs.muc.tai_lieu.length) {
    b.push({ k: 'h2', t: 'Tài liệu đã nạp' });
    for (const t of hs.muc.tai_lieu) {
      b.push({ k: 'h3', t: t.ten_tep });
      if (t.mat) continue;
      const pt = (() => { try { return JSON.parse(db.get('SELECT phan_tich FROM tai_lieu WHERE id=?', [t.ref_id])?.phan_tich || 'null'); } catch { return null; } })();
      if (!pt) continue;
      for (const w of pt.canh_bao || []) b.push({ k: 'note', t: w });
      for (const p of pt.tom_tat || []) { b.push({ k: 'p', t: `${p.phan}:` }); for (const c of p.cau) b.push({ k: 'quote', t: c }); }
      if ((pt.dong_thoi_gian || []).length) { b.push({ k: 'p', t: 'Dòng thời gian:' }); for (const e of pt.dong_thoi_gian) b.push({ k: 'li', t: `${e.hien_thi}: ${e.su_kien}` }); }
      const td = (pt.trich_dan || []).filter((r: any) => r.loai === 'dieu_luat');
      if (td.length) b.push({ k: 'table', head: ['Trích dẫn', 'Kết quả', 'Hiệu lực', 'Nguồn'], rows: td.map((r: any) => ({ cells: [r.trich_dan, r.muc === 'khop' ? 'Khớp' : r.muc === 'khong_khop' ? 'Không khớp nội dung' : 'Không tìm thấy', r.hieu_luc?.nhan || '—', r.nguon_url || '—'], link: r.nguon_url })) });
    }
  }
  const items: ExportItem[] = [];
  for (const c of hs.muc.hoi_thoai) {
    if (c.mat) continue;
    for (const m of db.all('SELECT vai_tro, noi_dung, du_lieu FROM tin_nhan WHERE hoi_thoai_id=? ORDER BY id', [c.ref_id])) {
      if (m.vai_tro === 'nguoi_dung') items.push({ cau_hoi: m.noi_dung, tra_loi: null });
      else if (items.length) items[items.length - 1].tra_loi = parse(m.du_lieu);
    }
  }
  return { tieu_de: `Hồ sơ vụ việc — ${hs.ten}`, mo_dau: b, items };
}
