import type { DieuLuatInput, NguonId, VanBanInput, VuAnInput } from '../shared/types';
import type { FetchResult } from './http';

export interface IngestContext {
  get(url: string): Promise<FetchResult>;
  /** Như get nhưng trả null (và ghi log) khi trang lỗi; vẫn ném lỗi khi bị chặn hoặc mất mạng. */
  tryGet(url: string): Promise<FetchResult | null>;
  emitVuAn(r: VuAnInput): void;
  emitVanBan(r: VanBanInput): void;
  emitDieu(r: DieuLuatInput): void;
  /** Ghi nhận: tên luật trong trích dẫn của vụ án tương ứng với văn bản có số hiệu này. */
  mapLaw(tenTrichDan: string, soHieu: string): void;
  reject(url: string, ly_do: string): void;
  log(msg: string): void;
  /** Số hiệu vụ án đã có (để chỉ tải chi tiết bản mới khi chạy tăng dần). */
  knownCase(so_hieu: string, nguon: NguonId): boolean;
  /** Danh sách trích dẫn điều luật từ các vụ án trong kho, dùng cho adapter văn bản. */
  citedLaws(): { dieu: string; luat: string; count: number }[];
  limits: { maxCases: number; maxListPages: number; full: boolean };
  /** Chế độ thăm dò: lưu HTML thô để kiểm tra bộ bóc tách. */
  saveRaw?(name: string, body: string): void;
}

export interface Adapter {
  id: NguonId;
  base: string;
  kind: 'vu_an' | 'van_ban';
  run(ctx: IngestContext): Promise<void>;
}
