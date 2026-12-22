// Truy vấn cho các màn hình. Mọi số liệu tính trực tiếp từ SQLite.
import type { Db } from './db';

const NEW_DAYS = 7;
const since = () => new Date(Date.now() - NEW_DAYS * 86400000).toISOString();

export function dashboard(db: Db) {
  const n = (sql: string, p: any[] = []) => Number(db.get(sql, p)?.n || 0);
  const s = since();
  const group = (col: string) => db.all(`SELECT COALESCE(NULLIF(${col},''),'Chưa xác định') AS k, COUNT(*) AS n FROM vu_an GROUP BY k ORDER BY n DESC`);
  return {
    kpi: {
      tong_vu_an: n('SELECT COUNT(*) n FROM vu_an'),
      dan_su: n("SELECT COUNT(*) n FROM vu_an WHERE nhom='dan_su'"),
      hinh_su: n("SELECT COUNT(*) n FROM vu_an WHERE nhom='hinh_su'"),
      tong_dieu_luat: n('SELECT COUNT(*) n FROM dieu_luat'),
      tong_van_ban: n('SELECT COUNT(*) n FROM van_ban'),
      moi_7_ngay: n('SELECT COUNT(*) n FROM vu_an WHERE ngay_thu_thap>=?', [s]) + n('SELECT COUNT(*) n FROM dieu_luat WHERE ngay_thu_thap>=?', [s]) + n('SELECT COUNT(*) n FROM van_ban WHERE ngay_thu_thap>=?', [s]),
    },
    theo_loai_an: group('loai_an'),
    theo_cap: group('cap_xet_xu'),
    theo_toa: db.all(`SELECT COALESCE(NULLIF(toa_an,''),'Chưa xác định') AS k, COUNT(*) AS n FROM vu_an GROUP BY k ORDER BY n DESC LIMIT 10`),
    theo_nam: db.all(`SELECT COALESCE(CAST(nam AS TEXT),'Chưa xác định') AS k, COUNT(*) AS n FROM vu_an GROUP BY k ORDER BY k`),
    theo_lan_cap_nhat: db.all(`SELECT substr(MIN(bat_dau),1,16) AS k, SUM(moi) AS n, SUM(cap_nhat) AS cap_nhat FROM lan_chay WHERE trang_thai!='dang_chay'
      GROUP BY substr(bat_dau,1,16) ORDER BY k DESC LIMIT 15`).reverse(),
    theo_nguon: db.all(`SELECT nguon AS k, COUNT(*) AS n FROM vu_an GROUP BY nguon`),
  };
}

export interface CaseFilter { q?: string; loai_an?: string; cap_xet_xu?: string; toa_an?: string; nam?: string; ket_qua_nhom?: string; page?: number }
export function listCases(db: Db, f: CaseFilter) {
  const where: string[] = []; const p: any[] = [];
  const eq = (col: string, v?: string) => { if (v) { where.push(`COALESCE(NULLIF(${col},''),'Chưa xác định')=?`); p.push(v); } };
  eq('loai_an', f.loai_an); eq('cap_xet_xu', f.cap_xet_xu); eq('toa_an', f.toa_an); eq('ket_qua_nhom', f.ket_qua_nhom);
  if (f.nam) { where.push("COALESCE(CAST(nam AS TEXT),'Chưa xác định')=?"); p.push(f.nam); }
  if (f.q) { where.push('(so_hieu LIKE ? OR ten LIKE ? OR tom_tat LIKE ? OR noi_dung_an_le LIKE ? OR toa_an LIKE ?)'); const l = `%${f.q}%`; p.push(l, l, l, l, l); }
  const w = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const rows = db.all(`SELECT id, so_hieu, loai_ban_ghi, ten, loai_an, cap_xet_xu, toa_an, nam, ket_qua_nhom, nguon, nguon_url, ngay_thu_thap,
    (ngay_thu_thap >= ?) AS moi FROM vu_an ${w} ORDER BY loai_ban_ghi='an_le' DESC, ngay_thu_thap DESC, id DESC LIMIT 200`, [since(), ...p]);
  const opts = (col: string, expr = col) => db.all(`SELECT DISTINCT COALESCE(NULLIF(${expr},''),'Chưa xác định') AS v FROM vu_an ORDER BY v`).map((r) => String(r.v));
  return {
    rows, total: Number(db.get(`SELECT COUNT(*) n FROM vu_an ${w}`, p)?.n || 0),
    options: { loai_an: opts('loai_an'), cap_xet_xu: opts('cap_xet_xu'), toa_an: opts('toa_an'), nam: opts('nam', 'CAST(nam AS TEXT)'), ket_qua_nhom: opts('ket_qua_nhom') },
  };
}

export function caseDetail(db: Db, id: number) {
  const r = db.get('SELECT * FROM vu_an WHERE id=?', [id]);
  if (r) { r.dieu_luat_trich = JSON.parse(r.dieu_luat_trich || '[]'); r.truong_thieu = JSON.parse(r.truong_thieu || '[]'); }
  return r;
}

export function listLaws(db: Db, q?: string) {
  const p: any[] = []; let w = '';
  if (q) { w = 'WHERE d.dieu LIKE ? OR d.tieu_de LIKE ? OR d.noi_dung LIKE ? OR d.so_hieu_van_ban LIKE ? OR v.ten LIKE ?'; const l = `%${q}%`; p.push(l, l, l, l, l); }
  const dieu = db.all(`SELECT d.id, d.so_hieu_van_ban, d.dieu, d.tieu_de, substr(d.noi_dung,1,400) AS trich, d.nguon_url, d.ngay_thu_thap, COALESCE(v.ten,'') AS ten_van_ban,
    COALESCE(NULLIF(v.tinh_trang_hieu_luc,''),'Chưa xác định') AS tinh_trang_hieu_luc, (d.ngay_thu_thap >= ?) AS moi
    FROM dieu_luat d LEFT JOIN van_ban v ON v.so_hieu_chuan = lower(d.so_hieu_van_ban) AND v.nguon=d.nguon ${w}
    ORDER BY d.so_hieu_van_ban, CAST(substr(d.dieu,6) AS INTEGER) LIMIT 300`, [since(), ...p]);
  const vb: any[] = []; let w2 = '';
  if (q) { w2 = 'WHERE so_hieu LIKE ? OR ten LIKE ?'; vb.push(`%${q}%`, `%${q}%`); }
  const vanBan = db.all(`SELECT id, so_hieu, ten, loai, co_quan, ngay_ban_hanh, ngay_hieu_luc, COALESCE(NULLIF(tinh_trang_hieu_luc,''),'Chưa xác định') AS tinh_trang_hieu_luc,
    nguon, nguon_url, (ngay_thu_thap >= ?) AS moi FROM van_ban ${w2} ORDER BY ngay_ban_hanh DESC LIMIT 300`, [since(), ...vb]);
  return { dieu, vanBan };
}

export function lawDetail(db: Db, id: number) {
  return db.get(`SELECT d.*, COALESCE(v.ten,'') AS ten_van_ban, COALESCE(NULLIF(v.tinh_trang_hieu_luc,''),'Chưa xác định') AS tinh_trang_hieu_luc FROM dieu_luat d
    LEFT JOIN van_ban v ON v.so_hieu_chuan = lower(d.so_hieu_van_ban) AND v.nguon=d.nguon WHERE d.id=?`, [id]);
}

export function runs(db: Db) {
  return {
    runs: db.all('SELECT * FROM lan_chay ORDER BY id DESC LIMIT 100'),
    rejected: db.all('SELECT nguon, ly_do, COUNT(*) AS n FROM ban_ghi_loai GROUP BY nguon, ly_do ORDER BY n DESC LIMIT 50'),
  };
}

/* ---------- Phản hồi 👍/👎 và bộ đo chất lượng (bản 1.3.0) ---------- */
export const LY_DO_PHAN_HOI = ['Sai điều luật', 'Thiếu căn cứ', 'Hết hiệu lực', 'Không liên quan'];

export function setFeedback(db: Db, tinNhanId: number, danhGia: number, lyDo: string[] = []) {
  const m = db.get("SELECT id, hoi_thoai_id FROM tin_nhan WHERE id=? AND vai_tro='tro_ly'", [tinNhanId]);
  if (!m) return { ok: false, error: 'Không tìm thấy câu trả lời.' };
  if (danhGia === 0) { db.run('DELETE FROM phan_hoi WHERE tin_nhan_id=?', [tinNhanId]); return { ok: true }; }
  const q = db.get("SELECT noi_dung FROM tin_nhan WHERE hoi_thoai_id=? AND vai_tro='nguoi_dung' AND id<? ORDER BY id DESC LIMIT 1", [m.hoi_thoai_id, tinNhanId])?.noi_dung || '';
  const ly = lyDo.filter((x) => LY_DO_PHAN_HOI.includes(x)).join('; ');
  const now = new Date().toISOString();
  db.run(`INSERT INTO phan_hoi (tin_nhan_id, hoi_thoai_id, danh_gia, ly_do, cau_hoi, tao_luc, cap_nhat_luc) VALUES (?,?,?,?,?,?,?)
    ON CONFLICT(tin_nhan_id) DO UPDATE SET danh_gia=excluded.danh_gia, ly_do=excluded.ly_do, cap_nhat_luc=excluded.cap_nhat_luc`, [tinNhanId, m.hoi_thoai_id, danhGia > 0 ? 1 : -1, danhGia > 0 ? '' : ly, q, now, now]);
  return { ok: true };
}

/** Tuần bắt đầu thứ Hai (yyyy-mm-dd) theo giờ máy. */
export function weekKey(iso: string): string {
  const d = new Date(iso); if (isNaN(+d)) return '';
  const day = (d.getDay() + 6) % 7; d.setDate(d.getDate() - day);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Theo tuần: số câu trả lời, tỉ lệ "không tìm thấy", số 👍/👎 và tỉ lệ 👎 trên số câu được đánh giá. */
export function quality(db: Db) {
  const fb = new Map(db.all('SELECT tin_nhan_id, danh_gia FROM phan_hoi').map((r) => [Number(r.tin_nhan_id), Number(r.danh_gia)]));
  const weeks = new Map<string, { tuan: string; tra_loi: number; khong_tim_thay: number; thich: number; khong_thich: number }>();
  for (const m of db.all("SELECT id, du_lieu, tao_luc FROM tin_nhan WHERE vai_tro='tro_ly'")) {
    const k = weekKey(String(m.tao_luc)); if (!k) continue;
    const w = weeks.get(k) || { tuan: k, tra_loi: 0, khong_tim_thay: 0, thich: 0, khong_thich: 0 };
    w.tra_loi++;
    let found = true; try { found = JSON.parse(m.du_lieu || '{}').found !== false; } catch { /* */ }
    if (!found) w.khong_tim_thay++;
    const f = fb.get(Number(m.id)); if (f === 1) w.thich++; else if (f === -1) w.khong_thich++;
    weeks.set(k, w);
  }
  const rows = [...weeks.values()].sort((a, b) => a.tuan.localeCompare(b.tuan)).slice(-12).map((w) => ({
    ...w, ti_le_khong_tim_thay: w.tra_loi ? Math.round((w.khong_tim_thay / w.tra_loi) * 100) : 0,
    ti_le_khong_thich: w.thich + w.khong_thich ? Math.round((w.khong_thich / (w.thich + w.khong_thich)) * 100) : 0,
  }));
  const ly_do = db.all("SELECT ly_do FROM phan_hoi WHERE danh_gia=-1").flatMap((r) => String(r.ly_do || '').split('; ').filter(Boolean));
  const theo_ly_do = LY_DO_PHAN_HOI.map((k) => ({ k, n: ly_do.filter((x) => x === k).length }));
  return { tuan: rows, theo_ly_do, tong_khong_thich: Number(db.get('SELECT COUNT(*) n FROM phan_hoi WHERE danh_gia=-1')?.n || 0) };
}

/** Các câu bị 👎, dạng dùng được để bổ sung bộ kiểm thử B5b (câu hỏi, lý do, điều luật app đã trả). */
export function dislikedForTests(db: Db) {
  return db.all(`SELECT p.cau_hoi, p.ly_do, p.cap_nhat_luc, t.du_lieu FROM phan_hoi p JOIN tin_nhan t ON t.id=p.tin_nhan_id WHERE p.danh_gia=-1 ORDER BY p.cap_nhat_luc`).map((r) => {
    let a: any = {}; try { a = JSON.parse(r.du_lieu || '{}'); } catch { /* */ }
    return { cau_hoi: r.cau_hoi, ly_do: String(r.ly_do || '').split('; ').filter(Boolean), luc: r.cap_nhat_luc, tim_thay: a.found !== false,
      dieu_luat_da_tra: (a.luat || []).map((l: any) => `${l.dieu} ${l.so_hieu}`), pham_vi: a.pham_vi || 'tat_ca', dang_hieu: a.dang_hieu || '' };
  });
}
