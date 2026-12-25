# Trợ lý Pháp luật & Xét xử

Ứng dụng Windows (Electron + TypeScript) tra cứu điều luật, án lệ và bản án đã công bố, chạy hoàn toàn trên máy, không cần mạng để tra cứu.

## Cài đặt

1. Tải `TroLyPhapLuat-Setup-<phiên bản>.exe` và đối chiếu mã SHA-256 trong file `.sha256` đi kèm:
   `Get-FileHash .\TroLyPhapLuat-Setup-1.0.0.exe -Algorithm SHA256`
2. Mở file cài đặt. **[SmartScreen]** Bộ cài chưa ký số nên Windows có thể hiện "Windows protected your PC". Bấm **More info** (Thông tin thêm) rồi **Run anyway** (Vẫn chạy).
3. Chọn thư mục cài (mặc định trong `%LOCALAPPDATA%\Programs`), không cần quyền quản trị.
4. Mở ứng dụng từ lối tắt Desktop hoặc Start Menu. Lần đầu, dữ liệu mẫu đi kèm được nạp vào `%APPDATA%\TroLyPhapLuat\` rồi ứng dụng tự cập nhật tăng dần nếu có mạng.

Cài bản mới đè lên bản cũ giữ nguyên dữ liệu và cài đặt. Khi gỡ trong "Apps & features", ứng dụng hỏi có xóa dữ liệu đã thu thập hay không.

## Có gì mới trong bản 1.6.0

- **Phần thừa kế Bộ luật Dân sự:** toàn văn Bộ luật Dân sự 91/2015/QH13 trên vanban.chinhphu.vn gồm 2 tệp PDF ảnh quét (91.signed.pdf: Điều 1–365; 91_.pdf: phần còn lại). Bản trước chỉ nhận dạng tệp đầu nên kho thiếu từ Điều 366, trong đó có phần thừa kế (Điều 609–687). Bộ thu thập nay đọc mọi tệp đính kèm của bộ luật và gộp điều theo số. Bộ luật đã có trong kho mà thiếu điều "Hiệu lực thi hành" hoặc thiếu từ 5% số điều được tự bổ sung ở lần cập nhật sau, chỉ thêm điều còn thiếu, không ghi đè điều đã có. Tách điều từ chữ OCR chịu lỗi tiêu đề ("Điêu 26", thiếu dấu chấm) và bỏ dòng viện dẫn nằm đầu dòng.
- **Án lệ:** trang án lệ chỉ hiện 10 án lệ mới nhất mỗi danh sách (trang sau do JavaScript tải), nên kho trước chỉ có 50 án lệ. Bộ thu thập đọc thêm 6 danh sách theo lĩnh vực và danh mục trang chi tiết của 90 án lệ đã công bố (số 01 đến 90); mọi trường vẫn đọc từ trang chi tiết và toàn văn PDF trên cổng. Án lệ giữ mục "Quy định của pháp luật liên quan đến án lệ"; án lệ đã có trong kho được lấy lại một lần để có mục này.
- **Đồ thị pháp lý:** liên kết mới "Án lệ về điều này" (án lệ -> điều luật), căn cứ là mục pháp luật liên quan của án lệ hoặc điều luật nêu trong nội dung án lệ; "Nguồn án lệ" (án lệ -> bản án nguồn, khi kho có đúng bản án cùng số và cùng tòa); "Áp dụng án lệ" nhận cả cách ghi "Án lệ số 06/2016" (không có /AL). Câu trả lời có điều luật gắn với án lệ thì thêm án lệ đó vào phần vụ án.
- **Thứ hạng:** câu hỏi đời thường (đất đai, thừa kế…) xếp luật của Quốc hội trước nghị định, thông tư, nghị quyết của Chính phủ khi mức khớp gần bằng nhau; điều thủ tục ban hành (tổ chức thực hiện, hiệu lực thi hành, chuyển tiếp…) lùi xuống, trừ khi câu hỏi hỏi về chính các nội dung đó. Câu hỏi nêu rõ "nghị định", "nghị quyết", "thông tư" hoặc số hiệu thì không áp dụng. Chỉ đổi thứ tự, ngưỡng "đủ căn cứ" giữ nguyên.

## Có gì mới trong bản 1.5.2

- **Đọc thêm tệp luật cũ:** nhiều luật cũ trên vanban.chinhphu.vn chỉ đính kèm tệp Word 97-2003 (.doc) hoặc RTF, gõ bằng phông TCVN3 (.VnTime). Bộ thu thập nay đọc được .doc, .docx, RTF; đổi chữ phông TCVN3 ("§iÒu") sang Unicode; PDF có lớp chữ hỏng thì nhận dạng chữ (OCR). Khi không đưa vào kho, lý do ghi rõ từng tệp đã thử. Các lần loại của bản 1.5.1 (chưa đọc được các tệp này) được thử lại.
- Ngày có hiệu lực của bản cũ: đọc cả khi tiêu đề điều bị OCR đọc sai hoặc ngày viết dạng số (01/7/2014).
- Phiên bản cũ có chỉ mục từ khóa riêng: thêm văn bản cũ không làm lệch kết quả tìm kiếm của kho hiện hành.
- Lưu dữ liệu: khi Windows tạm khóa tệp dữ liệu (phần mềm sao lưu, diệt virus đang đọc), ứng dụng thử lại và hẹn lưu sau, không bỏ lỡ lần lưu.
- Thanh bên trên màn hình thấp (ví dụ 1366×768): danh sách lịch sử hội thoại luôn còn ít nhất 150px, cả thanh bên cuộn được (trước đây danh sách có thể bị ép gần hết, không bấm được).

## Có gì mới trong bản 1.5.1

- **Phiên bản luật cũ từ vanban.chinhphu.vn:** vbpl.vn không có các phiên bản cũ của bộ luật, luật nền tảng. Bộ thu thập đọc điều "Hiệu lực thi hành" của các luật, bộ luật lớn trong kho (≥ 50 điều) để biết văn bản nào đã bị thay thế (chỉ văn bản của Quốc hội, năm ≤ 2014), tìm đúng số hiệu đó trên cổng vanban.chinhphu.vn, lấy toàn văn từ tệp PDF đính kèm (thường là ảnh quét, nhận dạng chữ OCR, có đánh dấu), đọc ngày có hiệu lực trong chính văn bản, rồi lưu là phiên bản cũ. Tách được dưới 10 điều thì không đưa vào kho và không thử lại trong 30 ngày. Kho đã có văn bản thì không tải lại.

## Có gì mới trong bản 1.5.0 (giai đoạn 3)

1. **Mô hình chạy trên máy (Ollama):** Cài đặt > Mô hình viết tóm tắt > "Ollama trên máy". Cần cài Ollama và tải một mô hình (gợi ý `ollama pull qwen2.5:7b`, máy khoảng 16 GB RAM). Nút "Kiểm tra Ollama" liệt kê mô hình đã tải. App chỉ gọi Ollama ở `127.0.0.1` / `localhost`; địa chỉ khác bị từ chối, nên câu hỏi và trích dẫn không rời máy. Không có Ollama, hoặc Ollama tắt, app vẫn trả lời bằng tìm kiếm trên máy và ghi chú lý do dưới câu trả lời. Đoạn tóm tắt của mô hình vẫn phải qua kiểm tra trích dẫn (mọi "Điều X", số hiệu phải có trong trích dẫn), và ghi rõ tên mô hình.
2. **Nghiên cứu sâu nhiều bước:** màn "Nghiên cứu sâu". App lập kế hoạch 3–6 bước (theo quy tắc: căn cứ chính, các khía cạnh như thời hiệu, thẩm quyền, thủ tục, bồi thường, án phí; vụ án tương tự; kiểm tra hiệu lực; có mô hình thì mô hình đề xuất câu hỏi con và kế hoạch được kiểm tra lại), chạy từng bước trên kho, rồi viết báo cáo có trích dẫn đánh số [n] trỏ về điều luật / vụ án trong kho. Phần tổng hợp do mô hình viết chỉ được dùng khi câu nào cũng dẫn nguồn hợp lệ và không nêu điều luật ngoài nguồn; nếu không, dùng tổng hợp ghép từ các phát hiện. Báo cáo lưu trên máy (bảng `nghien_cuu`), xuất Word/PDF.
3. **Luật theo thời điểm:** nhập "Ngày xảy ra sự việc" ở ô chat, màn nghiên cứu, hoặc ô "Áp dụng vào ngày" trên khung điều luật. App dùng ngày có hiệu lực ghi trên nguồn và liên kết thay thế / sửa đổi để xếp mỗi điều vào: áp dụng, chưa có hiệu lực (kèm điều tương ứng trong văn bản trước, nếu kho có), đã hết hiệu lực (kèm điều tương ứng trong văn bản thay thế), không xác định được. Văn bản sửa đổi có nhắc đúng "Điều N" thì hiện đoạn sửa và cho biết sửa trước hay sau ngày sự việc. Thiếu ngày hoặc thiếu phiên bản cũ thì ghi rõ, không đoán. Bộ thu thập lấy thêm phiên bản cũ đã hết hiệu lực toàn bộ của các bộ luật, luật nền tảng (năm ≤ 2014, bảng `phien_ban_cu`); các văn bản này không dùng làm căn cứ trả lời thông thường. Quy trình build có lựa chọn `seed: cap_nhat` để bổ sung vào seed đã lưu.
4. **Mẫu đơn điền sẵn:** màn "Mẫu đơn": đơn khởi kiện (theo bố cục Mẫu số 23-DS) và đơn kháng cáo (Mẫu số 54-DS) vụ án dân sự, Nghị quyết 01/2017/NQ-HĐTP. Điền từ hồ sơ vụ việc (danh mục tài liệu) và từ bản án đã phân tích (số, ngày, tòa án). Xem trước, lưu bản nháp trên máy (bảng `mau_don`), xuất Word; trang cuối là ghi chú của ứng dụng (hướng dẫn từng mục, Điều 189 / 272, 273 Bộ luật Tố tụng dân sự nếu kho có), xóa trước khi in nộp. Chỗ trống để dấu chấm, phần ký để trống. **App không ký, không nộp thay:** người dùng tự kiểm tra, đối chiếu mẫu chính thức, ký và nộp.

## Có gì mới trong bản 1.4.0 (giai đoạn 2)

Đưa app từ hỏi đáp sang xử lý vụ việc. Mọi tính năng chạy trên máy; tài liệu của người dùng không rời khỏi máy.

1. **Đồ thị pháp lý cục bộ:** bảng `lien_ket` (vụ án, điều luật, văn bản) dựng lại mỗi lần xây chỉ mục. Loại liên kết: áp dụng (điều luật nêu ở phần quyết định / pháp luật liên quan của bản án), viện dẫn trong nhận định, sửa đổi, thay thế (từ thẻ hiệu lực), phúc thẩm của / giám đốc thẩm của (bản án cấp dưới được nêu số và đúng tên tòa), áp dụng án lệ. Mỗi liên kết ghi căn cứ. Khung điều luật và vụ án có thẻ "Liên kết" kèm sơ đồ; Kho điều luật có cột số vụ án viện dẫn. Không nối khi tên luật trùng nhiều văn bản hoặc cùng số bản án mà khác tòa.
2. **Vụ án tương tự theo tình huống:** màn "Vụ án tương tự" (hoặc nút "5 vụ gần nhất theo tình huống" dưới câu trả lời). Gộp 3 tín hiệu: từ khóa, theo nghĩa (vector e5), và đồ thị (vụ án áp dụng cùng điều luật). Hiện 5 vụ gần nhất, lý do gần (điều luật chung, cụm từ trùng), đếm kết quả theo chiều (chấp nhận / không chấp nhận, giữ nguyên / sửa hoặc hủy, có tội / không phạm tội) và luôn thêm 1 vụ ngược chiều nếu kho có. Luôn ghi "Mẫu N vụ án trong kho trên máy, không đại diện cho toàn quốc".
3. **Phân tích tài liệu:** kéo thả hoặc chọn tệp PDF (kể cả ảnh quét, nhận dạng bằng Tesseract đi kèm), Word .docx, .txt, tối đa 30 MB. App tóm tắt bằng câu trích nguyên văn theo từng phần (nội dung vụ việc, nhận định, quyết định), lập dòng thời gian từ các ngày tháng (bỏ ngày ban hành văn bản luật), kiểm tra điều luật được trích (có trong kho, thẻ hiệu lực, nội dung) và tìm vụ án tương tự bằng chính các điều đó. Chữ và kết quả lưu trong bảng `tai_lieu`; tệp gốc không bị sao chép. Tệp .doc (Word 97-2003) chưa đọc được: lưu lại thành .docx hoặc PDF.
4. **Hồ sơ vụ việc:** màn "Hồ sơ vụ việc" (bảng `ho_so`, `ho_so_muc`). Mỗi hồ sơ gom cuộc trò chuyện, tài liệu, ghi chú, điều luật và vụ án đã ghim (nút 📌 trên khung điều luật, vụ án, tài liệu và thanh cuộc trò chuyện). Xuất cả hồ sơ ra Word/PDF. Xóa hồ sơ không xóa bản ghi gốc. Nâng cấp gói seed không đụng tới hồ sơ và tài liệu.

## Có gì mới trong bản 1.3.0 (giai đoạn 1)

Mọi tính năng chạy trên máy, không gửi dữ liệu của người dùng ra ngoài.

1. **Hỏi tiếp theo ngữ cảnh:** câu hỏi ngắn hoặc có từ chỉ lại ("họ", "việc đó", "nếu…thì") được ghép chủ đề câu trước. App hiện dòng "Đang hiểu: …"; bấm "Hỏi riêng câu này" để bỏ ngữ cảnh.
2. **Thẻ hiệu lực có văn bản thay thế:** huy hiệu xanh (còn hiệu lực), vàng (đã sửa đổi bởi …), đỏ (hết hiệu lực, thay bằng …), xám (chưa xác định), kèm ngày lấy dữ liệu và nút mở văn bản thay thế. Văn bản thay thế lấy từ chính câu chữ của văn bản mới (điều "Hiệu lực thi hành", tên "sửa đổi, bổ sung … số X"); nếu không có căn cứ chữ thì chỉ dùng luật cùng tên mới hơn và ghi rõ là suy theo tên. Khi mọi điều luật tìm được đều hết hiệu lực, câu trả lời nói rõ điều đó.
3. **Kiểm tra trích dẫn:** màn "Kiểm tra trích dẫn" tách các cụm "Điều X Luật/Bộ luật Y", "Bản án số …", "Án lệ số …" trong đoạn văn dán vào, đối chiếu kho: Khớp, Không khớp nội dung, Không tìm thấy, kèm tình trạng hiệu lực. Câu trả lời của app cũng qua cổng kiểm tra (điều luật có trong kho, câu trích có nguyên văn trong bản án).
4. **Xuất Word/PDF:** nút "Word", "PDF" dưới mỗi câu trả lời và trên đầu cuộc trò chuyện. Tệp có câu hỏi, 3 phần trả lời, bảng trích dẫn có link nguồn, ngày cập nhật dữ liệu, dòng "chỉ để tham khảo".
5. **Phản hồi 👍/👎:** kèm lý do chọn nhanh, lưu trên máy (bảng `phan_hoi`). Trang Tổng quan có bảng chất lượng theo tuần (tỉ lệ "không tìm thấy", tỉ lệ 👎) và nút xuất các câu bị 👎 ra JSON để bổ sung kiểm thử B5b.
6. **Mở rộng lĩnh vực, gợi ý hỏi lại:** bộ lọc thêm Lao động, Hôn nhân và gia đình, Đất đai, Hành chính. Khi không tìm thấy, app gợi ý tối đa 3 cách hỏi khác và điều luật gần nhất đánh dấu "gần đúng".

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
src/agent/         ghép câu trả lời 3 phần; context.ts (hỏi tiếp), citecheck.ts (kiểm tra trích dẫn); LLM (tùy chọn) chỉ viết đoạn tóm tắt và bị kiểm tra trích dẫn
src/retrieval/validity.ts  thẻ hiệu lực, văn bản thay thế / sửa đổi
src/shared/scope.ts        lĩnh vực (phạm vi) khi hỏi
src/main/export.ts         xuất Word (.docx tự ghi) và PDF
src/retrieval/graph.ts     đồ thị pháp lý cục bộ (bảng lien_ket)
src/retrieval/outcome.ts   chiều kết quả vụ án, chiều ngược
src/agent/similar.ts       vụ án tương tự theo tình huống
src/agent/docanalysis.ts   phân tích tài liệu (src/ingest/docx.ts đọc .docx)
src/main/hoso.ts           hồ sơ vụ việc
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
