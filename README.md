# Trợ lý Pháp luật & Xét xử

Ứng dụng Windows (Electron + TypeScript) tra cứu điều luật, án lệ và bản án đã công bố, chạy hoàn toàn trên máy, không cần mạng để tra cứu.

## Cài đặt

1. Tải `TroLyPhapLuat-Setup-<phiên bản>.exe` và đối chiếu mã SHA-256 trong file `.sha256` đi kèm:
   `Get-FileHash .\TroLyPhapLuat-Setup-1.0.0.exe -Algorithm SHA256`
2. Mở file cài đặt. **[SmartScreen]** Bộ cài chưa ký số nên Windows có thể hiện "Windows protected your PC". Bấm **More info** (Thông tin thêm) rồi **Run anyway** (Vẫn chạy).
3. Chọn thư mục cài (mặc định trong `%LOCALAPPDATA%\Programs`), không cần quyền quản trị.
4. Mở ứng dụng từ lối tắt Desktop hoặc Start Menu. Lần đầu, dữ liệu mẫu đi kèm được nạp vào `%APPDATA%\TroLyPhapLuat\` rồi ứng dụng tự cập nhật tăng dần nếu có mạng.

Cài bản mới đè lên bản cũ giữ nguyên dữ liệu và cài đặt. Khi gỡ trong "Apps & features", ứng dụng hỏi có xóa dữ liệu đã thu thập hay không.

## Dữ liệu và nguồn

Chỉ thu thập từ 4 nguồn chính thức: anle.toaan.gov.vn, congbobanan.toaan.gov.vn, vbpl.vn, vanban.chinhphu.vn.
Tuân thủ robots.txt, chờ tối thiểu 2 giây giữa 2 yêu cầu tới cùng nguồn, User-Agent `TroLyPhapLuat/1.0`. Gặp CAPTCHA hoặc bị chặn thì dừng nguồn đó và ghi lỗi, không vượt.
Bản ghi thiếu số hiệu hoặc link nguồn bị loại và ghi lý do. Họ tên đầy đủ, số giấy tờ, địa chỉ cụ thể của đương sự được che trước khi lưu.
Một số tệp gốc chỉ là ảnh quét (toàn văn án lệ trên anle.toaan.gov.vn, Bộ luật Dân sự 2015 và một số luật trên vanban.chinhphu.vn). Ứng dụng nhận dạng chữ (OCR) tiếng Việt ngay trên máy bằng Tesseract (dữ liệu `vie` của tessdata_best, giấy phép Apache-2.0). Mọi nội dung lấy theo cách này đều có dòng "Bản nhận dạng chữ (OCR) từ ảnh quét, có thể sai chính tả" trên thẻ, trong khung chi tiết và trong câu trả lời, để người dùng đối chiếu với PDF gốc ở link nguồn.

API key của nhà cung cấp LLM lưu trong Windows Credential Manager (mục `TroLyPhapLuat`), không lưu trong file hay SQLite.

## Cấu trúc mã

```
src/ingest/        thu thập: http.ts (robots, giãn cách), adapters/<nguồn>.ts, runner.ts, ocr.ts (nhận dạng chữ PDF ảnh quét)
src/main/          tiến trình chính: db.ts (SQLite qua sql.js), lịch cập nhật, IPC, khay hệ thống
src/retrieval/     2 bộ truy xuất BM25: điều luật và vụ án
src/agent/         ghép câu trả lời 3 phần; LLM (tùy chọn) chỉ viết đoạn tóm tắt và bị kiểm tra trích dẫn
src/renderer/      giao diện
tests/             unit, e2e (Playwright _electron), windows (cài/gỡ)
```

## Build lại bộ cài (trên Windows)

```
npm ci
npm run build         # tự tải dữ liệu OCR vào resources\ocr (kiểm tra SHA-256)
npm run seed          # thu thập seed: >= 30 vụ án, >= 50 điều luật (có OCR, mất khoảng 1,5-2 giờ)
npm run test:unit
npm run dist          # kiểm tra seed rồi tạo release\TroLyPhapLuat-Setup-<phiên bản>.exe
npx playwright test   # kiểm thử giao diện; đặt TLPL_E2E_DB=seed\seed.sqlite
```

Hoặc chạy workflow **Build va kiem thu** trên GitHub (runner `self-hosted, windows, vn`): nó tạo/nạp seed, chạy kiểm thử A, B, C và đính kèm bộ cài.

## Thêm một nguồn mới

1. Tạo `src/ingest/adapters/<ten>.ts` xuất một `Adapter` { id, base, kind, run(ctx) }. Trong `run`: tải danh sách bằng `ctx.get`, tải trang chi tiết, bóc tách, gọi `ctx.emitVuAn` / `ctx.emitVanBan` / `ctx.emitDieu`. Trường không bóc tách được để trống và ghi tên trường vào `truong_thieu`. PDF ảnh quét: dùng `pdfTextOrOcr(ctx, bytes, nhãn)` trong `adapters/common.ts` và đánh dấu kết quả bằng `withOcrTag` / `tagOcrCase`.
2. Thêm id nguồn vào `NguonId` và `TEN_NGUON` trong `src/shared/types.ts`.
3. Thêm adapter vào `ADAPTERS` trong `src/ingest/runner.ts` và host vào danh sách được phép mở trong `src/main/main.ts`.
4. Thêm trang mẫu vào `tests/fixtures/pages.ts` và kiểm thử trong `tests/unit/`.
5. Chạy `npm run probe` để lưu HTML thô vào `probe/` và đối chiếu bộ bóc tách.
