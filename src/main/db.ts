// Lớp lưu trữ SQLite (sql.js, không cần biên dịch native). Ghi xuống file theo kiểu atomic.
import fs from 'node:fs';
import path from 'node:path';
import initSqlJs, { type Database, type SqlValue } from 'sql.js';
import type { DieuLuatInput, NguonId, VanBanInput, VuAnInput } from '../shared/types';
import { normSoHieu, normalize } from '../shared/text';
import { sha256 } from '../ingest/normalize';

export const SCHEMA_VERSION = 1;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS meta (khoa TEXT PRIMARY KEY, gia_tri TEXT);
CREATE TABLE IF NOT EXISTS cai_dat (khoa TEXT PRIMARY KEY, gia_tri TEXT);
CREATE TABLE IF NOT EXISTS lan_chay (
  id INTEGER PRIMARY KEY AUTOINCREMENT, bat_dau TEXT, ket_thuc TEXT, nguon TEXT,
  moi INTEGER DEFAULT 0, cap_nhat INTEGER DEFAULT 0, bi_loai INTEGER DEFAULT 0, loi TEXT DEFAULT '', trang_thai TEXT, kich_hoat TEXT);
CREATE TABLE IF NOT EXISTS ban_ghi_loai (id INTEGER PRIMARY KEY AUTOINCREMENT, lan_chay_id INTEGER, nguon TEXT, url TEXT, ly_do TEXT, thoi_gian TEXT);
CREATE TABLE IF NOT EXISTS vu_an (
  id INTEGER PRIMARY KEY AUTOINCREMENT, so_hieu TEXT NOT NULL, so_hieu_chuan TEXT NOT NULL, loai_ban_ghi TEXT, ten TEXT,
  loai_an TEXT, nhom TEXT, cap_xet_xu TEXT, toa_an TEXT, nam INTEGER, ngay TEXT, ket_qua TEXT, ket_qua_nhom TEXT,
  tom_tat TEXT, noi_dung_an_le TEXT, nhan_dinh TEXT, dieu_luat_trich TEXT, nguon TEXT NOT NULL, nguon_url TEXT NOT NULL,
  noi_dung_trich TEXT, truong_thieu TEXT, ngay_thu_thap TEXT, ngay_cap_nhat TEXT, hash_noi_dung TEXT, lan_chay_dau INTEGER,
  UNIQUE (so_hieu_chuan, nguon));
CREATE TABLE IF NOT EXISTS van_ban (
  id INTEGER PRIMARY KEY AUTOINCREMENT, so_hieu TEXT NOT NULL, so_hieu_chuan TEXT NOT NULL, ten TEXT, loai TEXT, co_quan TEXT,
  ngay_ban_hanh TEXT, ngay_hieu_luc TEXT, tinh_trang_hieu_luc TEXT, nguon TEXT NOT NULL, nguon_url TEXT NOT NULL,
  noi_dung_trich TEXT, truong_thieu TEXT, ngay_thu_thap TEXT, ngay_cap_nhat TEXT, hash_noi_dung TEXT, lan_chay_dau INTEGER,
  UNIQUE (so_hieu_chuan, nguon));
CREATE TABLE IF NOT EXISTS dieu_luat (
  id INTEGER PRIMARY KEY AUTOINCREMENT, so_hieu_van_ban TEXT NOT NULL, dieu TEXT NOT NULL, khoan TEXT DEFAULT '', tieu_de TEXT,
  noi_dung TEXT, nguon TEXT NOT NULL, nguon_url TEXT NOT NULL, ngay_thu_thap TEXT, ngay_cap_nhat TEXT, hash_noi_dung TEXT, lan_chay_dau INTEGER,
  UNIQUE (so_hieu_van_ban, dieu, khoan, nguon));
CREATE TABLE IF NOT EXISTS hoi_thoai (id INTEGER PRIMARY KEY AUTOINCREMENT, tieu_de TEXT, pham_vi TEXT, tao_luc TEXT, cap_nhat_luc TEXT);
CREATE TABLE IF NOT EXISTS tin_nhan (id INTEGER PRIMARY KEY AUTOINCREMENT, hoi_thoai_id INTEGER, vai_tro TEXT, noi_dung TEXT, du_lieu TEXT, tao_luc TEXT);
CREATE INDEX IF NOT EXISTS ix_tin_nhan ON tin_nhan(hoi_thoai_id);
CREATE TABLE IF NOT EXISTS phan_hoi (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tin_nhan_id INTEGER NOT NULL UNIQUE, hoi_thoai_id INTEGER, danh_gia INTEGER NOT NULL, ly_do TEXT DEFAULT '',
  cau_hoi TEXT, tao_luc TEXT, cap_nhat_luc TEXT);
CREATE TABLE IF NOT EXISTS anh_xa_luat (luat_chuan TEXT PRIMARY KEY, ten_trich_dan TEXT, so_hieu_van_ban TEXT);
CREATE TABLE IF NOT EXISTS vec_dieu_luat (ref_id INTEGER PRIMARY KEY, hash TEXT, v BLOB);
CREATE TABLE IF NOT EXISTS vec_vu_an (ref_id INTEGER PRIMARY KEY, hash TEXT, v BLOB);
CREATE TABLE IF NOT EXISTS lien_ket (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tu_loai TEXT NOT NULL, tu TEXT NOT NULL, den_loai TEXT NOT NULL, den TEXT NOT NULL, loai TEXT NOT NULL,
  can_cu TEXT DEFAULT '', nguon_du_lieu TEXT NOT NULL, tao_luc TEXT);
CREATE INDEX IF NOT EXISTS ix_lien_ket_den ON lien_ket(den_loai, den);
CREATE INDEX IF NOT EXISTS ix_lien_ket_tu ON lien_ket(tu_loai, tu);
CREATE TABLE IF NOT EXISTS tai_lieu (
  id INTEGER PRIMARY KEY AUTOINCREMENT, ten_tep TEXT, loai TEXT, kich_thuoc INTEGER, sha256 TEXT, ocr INTEGER DEFAULT 0, so_trang INTEGER,
  noi_dung TEXT, phan_tich TEXT, tao_luc TEXT);
CREATE TABLE IF NOT EXISTS ho_so (id INTEGER PRIMARY KEY AUTOINCREMENT, ten TEXT NOT NULL, mo_ta TEXT DEFAULT '', tao_luc TEXT, cap_nhat_luc TEXT);
CREATE TABLE IF NOT EXISTS ho_so_muc (
  id INTEGER PRIMARY KEY AUTOINCREMENT, ho_so_id INTEGER NOT NULL, loai TEXT NOT NULL, ref_id INTEGER, noi_dung TEXT DEFAULT '', tao_luc TEXT, cap_nhat_luc TEXT);
CREATE INDEX IF NOT EXISTS ix_ho_so_muc ON ho_so_muc(ho_so_id);
CREATE TABLE IF NOT EXISTS phien_ban_cu (so_hieu_chuan TEXT PRIMARY KEY, so_hieu TEXT NOT NULL, ghi_chu TEXT DEFAULT '', tao_luc TEXT);
CREATE TABLE IF NOT EXISTS nghien_cuu (id INTEGER PRIMARY KEY AUTOINCREMENT, cau_hoi TEXT NOT NULL, pham_vi TEXT, ngay_su_viec TEXT DEFAULT '', du_lieu TEXT, tao_luc TEXT);
CREATE TABLE IF NOT EXISTS mau_don (id INTEGER PRIMARY KEY AUTOINCREMENT, loai TEXT NOT NULL, ten TEXT, du_lieu TEXT, tao_luc TEXT, cap_nhat_luc TEXT);
`;

/** Bảng dữ liệu thu thập (không phải dữ liệu riêng của người dùng như hội thoại, cài đặt). */
export const DATA_TABLES = ['vu_an', 'van_ban', 'dieu_luat', 'anh_xa_luat', 'vec_dieu_luat', 'vec_vu_an', 'lien_ket', 'phien_ban_cu'];

export type Row = Record<string, any>;
export type UpsertResult = 'moi' | 'cap_nhat' | 'khong_doi';

export class Db {
  private dirty = false;
  private timer: NodeJS.Timeout | null = null;
  private constructor(public db: Database, public file: string | null) {}

  static async open(file: string | null, wasmPath: string, seedFile?: string): Promise<Db> {
    const SQL = await initSqlJs({ locateFile: () => wasmPath });
    let data: Uint8Array | undefined;
    if (file && fs.existsSync(file)) data = fs.readFileSync(file);
    else if (seedFile && fs.existsSync(seedFile)) data = fs.readFileSync(seedFile);
    const d = new Db(new SQL.Database(data), file);
    d.db.exec(SCHEMA);
    if (!d.meta('schema_version')) d.setMeta('schema_version', String(SCHEMA_VERSION));
    if (data && !file) {/* bộ nhớ */}
    if (file && !fs.existsSync(file)) d.flushNow();
    return d;
  }

  /**
   * Nâng cấp: gói seed đi kèm bản mới hơn dữ liệu đang dùng -> thay các bảng dữ liệu thu thập bằng bản trong seed.
   * Hội thoại, tin nhắn, cài đặt của người dùng giữ nguyên. Lần cập nhật sau sẽ lấy tiếp các bản ghi mới hơn seed.
   * Trả về true nếu đã nạp.
   */
  async mergeSeedIfNewer(seedFile: string, wasmPath: string): Promise<boolean> {
    if (!this.file || !fs.existsSync(seedFile)) return false;
    const SQL = await initSqlJs({ locateFile: () => wasmPath });
    const seed = new SQL.Database(fs.readFileSync(seedFile));
    try {
      const seedAt = String(seed.exec("SELECT gia_tri FROM meta WHERE khoa='seed_tao_luc'")[0]?.values[0]?.[0] ?? '');
      const mine = this.meta('seed_da_nap') || this.meta('seed_tao_luc') || '';
      if (!seedAt || seedAt <= mine) return false;
      seed.exec(SCHEMA);
      this.db.exec('BEGIN');
      for (const t of DATA_TABLES) {
        this.db.exec(`DELETE FROM ${t}`);
        const cols = (seed.exec(`PRAGMA table_info(${t})`)[0]?.values || []).map((r) => String(r[1]));
        const st = seed.prepare(`SELECT ${cols.join(',')} FROM ${t}`);
        const ins = this.db.prepare(`INSERT OR REPLACE INTO ${t} (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`);
        while (st.step()) ins.run(st.get() as SqlValue[]);
        st.free(); ins.free();
      }
      this.db.exec('COMMIT');
      this.setMeta('seed_da_nap', seedAt);
      this.setMeta('seed_tao_luc', seedAt);
      this.setMeta('chi_muc_can_xay_lai', '1');
      this.flushNow();
      return true;
    } catch (e) { try { this.db.exec('ROLLBACK'); } catch { /* */ } throw e; } finally { seed.close(); }
  }

  all(sql: string, params: SqlValue[] = []): Row[] {
    const st = this.db.prepare(sql);
    try { st.bind(params); const out: Row[] = []; while (st.step()) out.push(st.getAsObject()); return out; } finally { st.free(); }
  }
  get(sql: string, params: SqlValue[] = []): Row | undefined { return this.all(sql, params)[0]; }
  run(sql: string, params: SqlValue[] = []) { this.db.run(sql, params); this.markDirty(); }
  lastId(): number { return Number(this.get('SELECT last_insert_rowid() AS id')!.id); }

  meta(k: string): string | undefined { return this.get('SELECT gia_tri FROM meta WHERE khoa=?', [k])?.gia_tri; }
  setMeta(k: string, v: string) { this.run('INSERT INTO meta(khoa,gia_tri) VALUES(?,?) ON CONFLICT(khoa) DO UPDATE SET gia_tri=excluded.gia_tri', [k, v]); }
  setting(k: string): string | undefined { return this.get('SELECT gia_tri FROM cai_dat WHERE khoa=?', [k])?.gia_tri; }
  setSetting(k: string, v: string) { this.run('INSERT INTO cai_dat(khoa,gia_tri) VALUES(?,?) ON CONFLICT(khoa) DO UPDATE SET gia_tri=excluded.gia_tri', [k, v]); }

  markDirty() {
    this.dirty = true;
    if (!this.file || this.timer) return;
    this.timer = setTimeout(() => { this.timer = null; this.flushNow(); }, 800);
  }
  flushNow() {
    if (!this.file) return;
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, Buffer.from(this.db.export()));
    // Windows: đổi tên đè lên tệp đang được chương trình khác đọc (sao lưu, diệt virus) có thể lỗi EPERM/EBUSY.
    // Thử lại vài lần; vẫn lỗi thì giữ trạng thái chưa lưu và hẹn lưu lại, không làm mất dữ liệu.
    for (let lan = 0; ; lan++) {
      try { fs.renameSync(tmp, this.file); break; } catch (e: any) {
        if (!/^(EPERM|EBUSY|EACCES)$/.test(String(e?.code)) || lan >= 9) {
          this.dirty = true;
          if (!this.timer) this.timer = setTimeout(() => { this.timer = null; this.flushNow(); }, 1500);
          return;
        }
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50 * (lan + 1));
      }
    }
    this.dirty = false;
  }
  exportTo(file: string) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, Buffer.from(this.db.export())); }
  close() { if (this.dirty) this.flushNow(); if (this.timer) { clearTimeout(this.timer); this.timer = null; } this.db.close(); }

  /* ---------- Ghi dữ liệu thu thập (tăng dần, chống trùng theo số hiệu + nguồn) ---------- */
  upsertVuAn(r: VuAnInput, runId: number, now: string): UpsertResult {
    const key = normSoHieu(r.so_hieu).toLowerCase();
    const hash = sha256(r.noi_dung_trich + '|' + r.so_hieu + '|' + r.loai_an + '|' + r.toa_an + '|' + r.cap_xet_xu + '|' + r.ket_qua);
    const cur = this.get('SELECT id, hash_noi_dung FROM vu_an WHERE so_hieu_chuan=? AND nguon=?', [key, r.nguon]);
    const vals: SqlValue[] = [r.so_hieu, r.loai_ban_ghi, r.ten, r.loai_an, r.nhom, r.cap_xet_xu, r.toa_an, r.nam, r.ngay, r.ket_qua, r.ket_qua_nhom,
      r.tom_tat, r.noi_dung_an_le, r.nhan_dinh, JSON.stringify(r.dieu_luat_trich), r.nguon_url, r.noi_dung_trich, JSON.stringify(r.truong_thieu)];
    if (!cur) {
      this.run(`INSERT INTO vu_an (so_hieu, loai_ban_ghi, ten, loai_an, nhom, cap_xet_xu, toa_an, nam, ngay, ket_qua, ket_qua_nhom, tom_tat, noi_dung_an_le, nhan_dinh,
        dieu_luat_trich, nguon_url, noi_dung_trich, truong_thieu, so_hieu_chuan, nguon, ngay_thu_thap, ngay_cap_nhat, hash_noi_dung, lan_chay_dau)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, [...vals, key, r.nguon, now, now, hash, runId]);
      return 'moi';
    }
    if (cur.hash_noi_dung === hash) return 'khong_doi';
    this.run(`UPDATE vu_an SET so_hieu=?, loai_ban_ghi=?, ten=?, loai_an=?, nhom=?, cap_xet_xu=?, toa_an=?, nam=?, ngay=?, ket_qua=?, ket_qua_nhom=?, tom_tat=?,
      noi_dung_an_le=?, nhan_dinh=?, dieu_luat_trich=?, nguon_url=?, noi_dung_trich=?, truong_thieu=?, ngay_cap_nhat=?, hash_noi_dung=? WHERE id=?`, [...vals, now, hash, cur.id]);
    return 'cap_nhat';
  }

  upsertVanBan(r: VanBanInput, runId: number, now: string): UpsertResult {
    const key = normSoHieu(r.so_hieu).toLowerCase();
    const hash = sha256([r.so_hieu, r.ten, r.ngay_ban_hanh, r.ngay_hieu_luc, r.tinh_trang_hieu_luc, r.noi_dung_trich].join('|'));
    const cur = this.get('SELECT id, hash_noi_dung FROM van_ban WHERE so_hieu_chuan=? AND nguon=?', [key, r.nguon]);
    const vals: SqlValue[] = [r.so_hieu, r.ten, r.loai, r.co_quan, r.ngay_ban_hanh, r.ngay_hieu_luc, r.tinh_trang_hieu_luc, r.nguon_url, r.noi_dung_trich, JSON.stringify(r.truong_thieu)];
    if (!cur) {
      this.run(`INSERT INTO van_ban (so_hieu, ten, loai, co_quan, ngay_ban_hanh, ngay_hieu_luc, tinh_trang_hieu_luc, nguon_url, noi_dung_trich, truong_thieu,
        so_hieu_chuan, nguon, ngay_thu_thap, ngay_cap_nhat, hash_noi_dung, lan_chay_dau) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, [...vals, key, r.nguon, now, now, hash, runId]);
      return 'moi';
    }
    if (cur.hash_noi_dung === hash) return 'khong_doi';
    this.run(`UPDATE van_ban SET so_hieu=?, ten=?, loai=?, co_quan=?, ngay_ban_hanh=?, ngay_hieu_luc=?, tinh_trang_hieu_luc=?, nguon_url=?, noi_dung_trich=?, truong_thieu=?,
      ngay_cap_nhat=?, hash_noi_dung=? WHERE id=?`, [...vals, now, hash, cur.id]);
    return 'cap_nhat';
  }

  upsertDieu(r: DieuLuatInput, runId: number, now: string): UpsertResult {
    const sh = normSoHieu(r.so_hieu_van_ban);
    const hash = sha256([r.dieu, r.khoan, r.tieu_de, r.noi_dung].join('|'));
    const cur = this.get('SELECT id, hash_noi_dung FROM dieu_luat WHERE so_hieu_van_ban=? AND dieu=? AND khoan=? AND nguon=?', [sh, r.dieu, r.khoan, r.nguon]);
    if (!cur) {
      this.run(`INSERT INTO dieu_luat (so_hieu_van_ban, dieu, khoan, tieu_de, noi_dung, nguon, nguon_url, ngay_thu_thap, ngay_cap_nhat, hash_noi_dung, lan_chay_dau)
        VALUES (?,?,?,?,?,?,?,?,?,?,?)`, [sh, r.dieu, r.khoan, r.tieu_de, r.noi_dung, r.nguon, r.nguon_url, now, now, hash, runId]);
      return 'moi';
    }
    if (cur.hash_noi_dung === hash) return 'khong_doi';
    this.run('UPDATE dieu_luat SET tieu_de=?, noi_dung=?, nguon_url=?, ngay_cap_nhat=?, hash_noi_dung=? WHERE id=?', [r.tieu_de, r.noi_dung, r.nguon_url, now, hash, cur.id]);
    return 'cap_nhat';
  }

  /** Văn bản cũ (đã hết hiệu lực toàn bộ) chỉ lưu để tra luật theo thời điểm; không dùng làm căn cứ trả lời thường. */
  markOld(soHieu: string, ghiChu = '') {
    this.run('INSERT INTO phien_ban_cu(so_hieu_chuan, so_hieu, ghi_chu, tao_luc) VALUES(?,?,?,?) ON CONFLICT(so_hieu_chuan) DO UPDATE SET ghi_chu=excluded.ghi_chu',
      [normSoHieu(soHieu).toLowerCase(), normSoHieu(soHieu), ghiChu, new Date().toISOString()]);
  }

  mapLaw(tenTrichDan: string, soHieu: string) {
    this.run('INSERT INTO anh_xa_luat(luat_chuan, ten_trich_dan, so_hieu_van_ban) VALUES(?,?,?) ON CONFLICT(luat_chuan) DO UPDATE SET so_hieu_van_ban=excluded.so_hieu_van_ban', [normalize(tenTrichDan), tenTrichDan, normSoHieu(soHieu)]);
  }

  mappedLaw(tenTrichDan: string): string {
    return this.get('SELECT so_hieu_van_ban FROM anh_xa_luat WHERE luat_chuan=?', [normalize(tenTrichDan)])?.so_hieu_van_ban || '';
  }

  knownCase(so_hieu: string, nguon: NguonId): boolean {
    return !!this.get('SELECT 1 FROM vu_an WHERE so_hieu_chuan=? AND nguon=?', [normSoHieu(so_hieu).toLowerCase(), nguon]);
  }

  citedLaws(): { dieu: string; luat: string; count: number }[] {
    const m = new Map<string, { dieu: string; luat: string; count: number }>();
    for (const r of this.all('SELECT dieu_luat_trich FROM vu_an')) {
      for (const c of JSON.parse(r.dieu_luat_trich || '[]') as string[]) {
        const mm = c.match(/^(Điều \S+)\s+(.*)$/u); if (!mm) continue;
        const k = normalize(c);
        const cur = m.get(k) || { dieu: mm[1], luat: mm[2], count: 0 }; cur.count++; m.set(k, cur);
      }
    }
    return [...m.values()];
  }
}
