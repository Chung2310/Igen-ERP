# Báo cáo rà soát chức năng và quyền lợi theo bảng giá ERP v11

**Ngày rà soát:** 23/12/2026  
**Tài liệu đối chiếu:** `iGen_ERP_Bang_gia_va_Mo_hinh_tai_chinh_v11.xlsx` trong Downloads  
**Nhánh cập nhật:** `codex/erp-pricing-v11-push`  
**Trạng thái:** Đã đẩy các chỉnh sửa đợt đầu; còn các điểm lệch được ghi rõ bên dưới.

## 1. Tóm tắt

Đã sửa quyền tải mẫu báo giá theo gói, khóa một số luồng dự toán ở gói Toàn diện, áp dụng mức credit theo từng loại thao tác AI và giới hạn phần video dùng từ ví sáng tạo. Các thay đổi đã được đẩy lên nhánh nêu trên.

Hệ thống **chưa khớp hoàn toàn với bảng giá v11**. Các chênh lệch lớn còn lại là ví dịch vụ và tích hợp SMS/ZNS/S-Invoice chưa có, một số module ngành chưa được phân quyền tách riêng, model video thực tế không trùng với model được định giá trong file, và phí đọc mẫu khách tải lên chưa được thu một lần theo từng mẫu.

## 2. Các phần đã chỉnh

| Hạng mục | Quy định trong bảng giá | Hành vi sau chỉnh |
|---|---|---|
| Mẫu báo giá tải lên | Cơ bản: không có mẫu tùy chọn; Nâng cao: tối đa 5; Toàn diện: không giới hạn | API đọc đúng gói đăng ký của công ty, áp giới hạn tương ứng và trả thông báo riêng cho gói Cơ bản. |
| Dự toán | AI dự toán thuộc gói Toàn diện | Tạo dự toán trực tiếp và tạo từ báo giá khách hàng yêu cầu gói Toàn diện. |
| Báo giá AI | 2 credit/lần | Tính một mức 2 credit cho thao tác báo giá, kể cả khi cần nhiều lượt gọi AI bên trong. |
| Hợp đồng thương mại | 3 credit/lần | Tính 3 credit cho thao tác AI thuộc nhóm hợp đồng. |
| Nghiệm thu và quyết toán | Mỗi loại 3 credit/lần | Tính 3 credit cho từng thao tác AI nghiệm thu hoặc quyết toán. |
| Dự toán AI | 5 credit/lần chạy hoặc điều chỉnh | Tính 5 credit cho nhóm chạy và điều chỉnh dự toán/kế hoạch ngân sách. |
| Nhập bảng giá bằng AI | 10 credit/lần nhập | Khi file cần AI đọc cấu trúc tự do, thu 10 credit một lần cho lần nhập, không nhân theo số đoạn AI xử lý. File có cột chuẩn và được đọc theo quy tắc không dùng AI thì không bị tính phí AI này. |
| Tạo voice ElevenLabs | V4: 3,24; Turbo: 1,62 credit/1.000 ký tự, tối thiểu 1 credit/lần | Tính theo số ký tự thực tế và hỗ trợ bước credit 0,01. |
| Video dùng ví sáng tạo | Tối đa 20% ví sáng tạo mỗi tháng | Đã giới hạn lượng video được trừ từ phần ví sáng tạo bao gồm trong gói. |
| Quà video khi kích hoạt | Cơ bản 60; Nâng cao 150; Toàn diện 300 credit, dùng trong 60 ngày | Tự cấp một lần theo lần kích hoạt; quà hiển thị số dư và ngày hết hạn, chỉ dùng cho video. |
| Fallback AI chiến dịch khi gặp 403 | Có model dự phòng theo cấu hình OpenRouter | Luồng nghiên cứu và lập kế hoạch thử `anthropic/claude-haiku-5.5` sau khi model chính bị OpenRouter từ chối 403. Nếu 403 do ngân sách chung hoặc chính sách áp dụng cho cả API key, fallback vẫn có thể bị từ chối. |

Các mức nạp credit theo tháng/năm và hạn mức tài khoản mạng xã hội 3/10 tài khoản ở Nâng cao/Toàn diện đã được đối chiếu với code hiện có; đợt này không thay cấu hình đang khớp đó.

## 3. Chênh lệch còn lại

### 3.1. Ví dịch vụ và kênh gửi tin chưa hoàn thiện — ưu tiên cao

Bảng giá v11 mô tả credit mua thêm dùng cho ví AI và ví dịch vụ; SMS Brandname là 1.000 đồng/tin, ZNS tính theo giá Zalo công bố khoảng 300–600 đồng/tin và không markup, S-Invoice bán theo giá Viettel cộng 15% với phí khởi tạo 500.000 đồng/tài khoản.

Trong code hiện tại, adapter SMS và Zalo ZNS vẫn là `notImplemented`; chưa thấy luồng ví dịch vụ hoặc tích hợp S-Invoice tương ứng. Do đó quyền gửi SMS/ZNS ở gói Nâng cao hiện chưa thể thực thi đầy đủ theo bảng giá. Cần hoàn thiện ví, kết nối nhà cung cấp, đối soát số dư và xử lý hoàn/không hoàn khi nhà cung cấp báo lỗi.

### 3.2. Quyền module ngành chưa tách đúng đơn vị bán — ưu tiên cao

Bảng `Module` bán một số chức năng ngành thành các module riêng. Code hiện ánh xạ nhiều module con về một khóa quyền chung, chẳng hạn:

- Bán lẻ/POS và ca POS cùng khóa `retail`.
- Học viên/lớp và điểm danh/học phí cùng khóa `student`.
- Tuyển dụng và lao động cùng khóa `worker`.
- Các module con Y tế cùng khóa `healthcare`; các module con Gym cùng khóa `gym`.

Nếu khách chỉ mua một module con nhưng quyền được cấp qua khóa chung, họ có thể truy cập nhiều chức năng hơn module đã mua. Cần tách entitlement theo module bán hoặc kiểm tra danh sách module con được mua ở từng route/API.

### 3.3. Giá video không khớp model ứng dụng — ưu tiên cao

Workbook tính Gemini Omni 1.2 Flash 1080p ở 3 credit/giây. Giao diện và controller hiện sử dụng các lựa chọn model khác, gồm Veo 3.1 Fast và một số model video khác. Bộ định giá hiện tại chỉ khớp chính xác chuỗi `google/gemini-omni-1.2-flash`; model khác có thể rơi về giá mặc định thay vì 3 credit/giây.

Workbook chỉ bán HeyGen Avatar 6 Standard ở 1,45 credit/giây và Avatar III Custom ở 0,29 credit/giây; Avatar 6 Pro và Avatar III Studio/Photo được đánh dấu tham khảo. Giao diện đang cho chọn thêm model ngoài hai model bán chính. Cần quyết định rõ model nào được bán, model nào bị khóa/tham khảo và gắn đúng công thức credit cho từng model được bật.

### 3.4. Phí đọc mẫu khách tải lên chưa được thu một lần — ưu tiên vừa

Hạn mức số lượng mẫu theo gói đã được chỉnh, nhưng bảng giá quy định đọc mẫu tùy chọn do khách tải lên tốn 5 credit **một lần trên mỗi mẫu**. Chưa có sổ ghi nhận mẫu nào đã bị tính phí, nên hiện chưa đảm bảo thu đúng một lần và không thu lặp khi mẫu được sử dụng lại.

### 3.5. Loại ví AI cũ có thể làm người dùng hiểu nhầm — ưu tiên vừa

Code vẫn có loại nạp “Credit Trợ lý AI” bên cạnh “Credit AI chung”. Workbook mô tả ví Chat/tài liệu và ví Sáng tạo. Cần xác nhận loại “Credit Trợ lý AI” chỉ là tương thích dữ liệu cũ hay còn tạo ra số dư tách riêng; nếu là luồng đang dùng, giao diện và quy tắc trừ credit cần được đồng bộ với mô hình ví trong bảng giá.

## 4. Rà soát luồng duyệt dự toán và dự án/giao việc

Hiện route duyệt báo giá chỉ cập nhật trạng thái duyệt; **chưa tự tạo dự án hoặc giao việc**. Vì vậy ví dụ “duyệt dự toán rồi lập dự án/giao việc” chưa phải luồng đang chạy và chưa thể gây lỗi do tự động tạo bản ghi.

Về quyền gói, dự toán AI thuộc Toàn diện, còn dự án/giao việc yêu cầu tối thiểu Nâng cao. Toàn diện bao gồm quyền Nâng cao nên nếu bổ sung tự động tạo dự án và giao việc sau khi duyệt dự toán, hai quyền không xung đột theo gói. Tuy nhiên, luồng mới cần tạo liên kết với dự toán và chống tạo trùng khi người dùng duyệt lại hoặc hệ thống retry.

## 5. Kiểm tra sau cập nhật

- Kiểm thử `server/modules/quotation/ai-transport.test.ts`: **7/7 đạt**.
- TypeScript toàn dự án (`tsc --noEmit`): đạt, không có lỗi.
- `git diff --check`: đạt.
- Chưa thực hiện kiểm tra giao diện bằng trình duyệt ở các kích thước màn hình.

## 6. Lịch sử đẩy nhánh

- `23d60ab6 fix(erp): align pricing v11 quotas and AI credits`
- `4daf976f fix(quotation): charge document AI fees once per operation`

Nhánh `codex/erp-pricing-v11-push` đã được đẩy lên `origin` và sạch tại thời điểm lập báo cáo.
