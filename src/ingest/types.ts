import type { DieuLuatInput, NguonId, VanBanInput, VuAnInput } from '../shared/types';
import type { FetchResult } from './http';

export interface IngestContext {
  get(url: string): Promise<FetchResult>;
  /** Như get nhưng trả null (và ghi log) khi trang lỗi; vẫn ném lỗi khi bị chặn hoặc mất mạng. */
  tryGet(url: string): Promise<FetchResult | null>;
  /** Gửi biểu mẫu tìm kiếm công khai; trả null khi lỗi (vẫn ném lỗi khi bị chặn hoặc mất mạng). */
  tryPost?(url: string, form: Record<string, string>): Promise<FetchResult | null>;
  /** Số hiệu văn bản đã ứng với tên luật trích dẫn (nếu đã tìm được ở nguồn trước). */
  mappedLaw?(tenTrichDan: string): string;
  /** Nhận dạng chữ từ PDF ảnh quét (có thể không có nếu thiếu dữ liệu ngôn ngữ). */
  ocr?(bytes: Uint8Array, label?: string): Promise<string>;
  emitVuAn(r: VuAnInput): void;
  emitVanBan(r: VanBanInput): void;
  emitDieu(r: DieuLuatInput): void;
  /** Ghi nhận: tên luật trong trích dẫn của vụ án tương ứng với văn bản có số hiệu này. */
  mapLaw(tenTrichDan: string, soHieu: string): void;
  reject(url: string, ly_do: string): void;
  /** Đánh dấu văn bản cũ (hết hiệu lực toàn bộ) chỉ dùng cho tra luật theo thời điểm (bản 1.5.0). */
  markOld?(soHieu: string, ghiChu: string): void;
  /** Văn bản cũ cần lấy để tra luật theo thời điểm: văn bản mà luật/bộ luật trong kho ghi rõ "hết hiệu lực" (bản 1.5.0). */
  oldTargets?(): OldTarget[];
  /** Bản 1.6.0: bộ luật lấy từ vanban.chinhphu.vn mà kho chưa đủ điều (thiếu điều "hiệu lực thi hành" hoặc thiếu nhiều điều). */
  incompleteCodes?(): IncompleteCode[];
  log(msg: string): void;
  /** Số hiệu vụ án đã có (để chỉ tải chi tiết bản mới khi chạy tăng dần). */
  knownCase(so_hieu: string, nguon: NguonId): boolean;
  /** Bản 1.6.0: vụ án đã có nhưng cần lấy lại (án lệ chưa có mục "Quy định của pháp luật liên quan"). */
  caseNeedsRefresh?(so_hieu: string, nguon: NguonId): boolean;
  /** Danh sách trích dẫn điều luật từ các vụ án trong kho, dùng cho adapter văn bản. */
  citedLaws(): { dieu: string; luat: string; count: number }[];
  limits: { maxCases: number; maxListPages: number; full: boolean };
  /** Chế độ thăm dò: lưu HTML thô để kiểm tra bộ bóc tách. */
  saveRaw?(name: string, body: string): void;
}

export interface IncompleteCode { so_hieu: string; ten: string; nguon_url: string; co: number[]; ly_do: string }

export interface OldTarget { so_hieu: string; thay_bang: string; ten_moi: string; can_cu: string }

export interface Adapter {
  id: NguonId;
  base: string;
  kind: 'vu_an' | 'van_ban';
  run(ctx: IngestContext): Promise<void>;
}
