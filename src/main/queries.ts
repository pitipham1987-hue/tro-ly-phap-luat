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
