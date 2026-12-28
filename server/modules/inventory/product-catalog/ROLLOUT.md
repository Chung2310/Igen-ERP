# Danh mục Kho dùng chung

## Trước khi bật cho một chi nhánh

1. Tạo danh mục trong Kho. Bật sản phẩm, biến thể và giá bán tại chi nhánh. Với dịch vụ, kiểm tra danh sách cơ sở cung cấp. Bộ sản phẩm chưa tham gia đợt này.
2. Dùng tài khoản MongoDB chỉ đọc trên bản sao dữ liệu hoặc môi trường thử nghiệm. Đặt biến `INVENTORY_AUDIT_MONGODB_URI` trong môi trường chạy. Không lưu chuỗi kết nối trong mã nguồn.
3. Chạy `node_modules/.bin/tsx tools/audit-company-catalog.ts COMPANY_CODE DATABASE` từ thư mục dự án. Lưu kết quả JSON Lines trong vùng nội bộ của doanh nghiệp. Chỉ sử dụng khi dòng cuối có `complete: true`. Kiểm kê đọc tuần tự, nên dùng bản sao nhất quán nếu hệ thống đang có giao dịch.
4. Báo cáo bao gồm biến thể Kho, sản phẩm cũ, bảng giá Báo giá, linh kiện sửa chữa, vật tư y tế, mã sàn TikTok và mã từng xuất hiện trên đơn tin nhắn. Một dòng linh kiện là một lần sử dụng, một dòng tin nhắn là một mã kèm số lần xuất hiện. Không cộng các dòng này để tính số sản phẩm duy nhất.
5. Các trạng thái `linked`, `candidate`, `missing`, `review`, `manual` lần lượt chỉ mã đã liên kết, gợi ý ghép, thiếu SKU, cần rà soát và dòng nhập tay. Đây là đối chiếu sơ bộ theo mã. Vẫn cần kiểm tra quy cách, đơn vị, trạng thái và giá tại từng chi nhánh. Công cụ không ghi vào cơ sở dữ liệu.

## Liên kết bảng giá

Trong **Kho & Sản phẩm → Bảng giá**, người quản lý bảng giá có thể tìm trong Kho theo tên, SKU hoặc mã vạch khi thêm hoặc sửa dòng. Chọn mặt hàng để điền thông tin. Giá mới lấy từ giá bán chi nhánh bằng VND. Khi sửa dòng cũ, giữ nguyên giá thỏa thuận và tiền tệ. Quyền quản lý bảng giá không cấp quyền sửa Kho hoặc xem giá vốn.

Để chuyển dữ liệu cũ, chọn tối đa 200 dòng rồi bấm **Liên kết Kho → Xem trước thay đổi → Xác nhận**. Thao tác kiểm tra SKU, tên, đơn vị, phạm vi và trạng thái. Cả lô bị từ chối khi có mã không hợp lệ. Từng lần ghi giữ ID dòng, ghi nhật ký trước và sau trong cùng giao dịch. Không thay thế SKU của dòng đã liên kết. Mở lại dòng để cập nhật khi tên hoặc đơn vị trong Kho thay đổi.

API dành cho người quản lý bảng giá dưới `/api/v1/quotation` gồm `GET /catalog/inventory?q=...` và `GET /catalog/inventory/review?page=1`. Tra cứu trả tối đa 30 kết quả, báo cáo trả 100 dòng mỗi trang. Trạng thái `unavailable` trong báo cáo có thể do thiếu giá, sai chi nhánh, SKU ngừng bán hoặc bộ sản phẩm chưa hỗ trợ. Kiểm tra hết các trang trước khi bật bắt buộc.

## Bật theo từng chi nhánh

Cấu hình `INVENTORY_CATALOG_SCOPES=COMPANY_CODE:BRANCH_ID,SECOND_COMPANY:SECOND_BRANCH_ID` trên các tiến trình API và worker rồi khởi động lại. Dùng mã doanh nghiệp và ID chi nhánh thực, không dùng tên. Giá trị trống giữ cách vận hành cũ cho các dòng chưa liên kết. Dòng đã liên kết tiếp tục được kiểm tra với Kho.

- Báo giá chỉ cho phép chọn dòng đã liên kết còn hợp lệ. Tạo mới, sao chép, sửa và nhập bảng giá kiểm tra mã với Kho. Dòng được tạo từ SKU khớp chính xác có thể giữ giá bán riêng. Các chứng từ cũ không bị cập nhật.
- Chatbot đặt bánh phải có sẵn SKU và giá phù hợp. Không tự tạo sản phẩm và giá mới ở chi nhánh thí điểm.
- Chặn tạo, sửa, xóa qua API sản phẩm cũ và chặn thao tác nhập từ TikTok có thể ghi đè sản phẩm, giá và tồn. Dùng đồng bộ sản phẩm TikTok để đối chiếu SKU hiện có.
- Linh kiện kho trên phiếu sửa chữa cũ lấy mã biến thể theo Kho và lưu để hoàn lại đúng biến thể. Dòng ngoài kho vẫn tách riêng. Quy trình sửa chữa tổng quát tiếp tục dùng bộ tra cứu sẵn có.
- Gói tập, khóa học và chứng từ cũ giữ nguyên.

## Chuyển từng chi nhánh

Các biến sau nhận danh sách cặp `COMPANY_CODE:BRANCH_ID` phân cách bằng dấu phẩy. Khởi động lại máy chủ sau khi thay đổi.

- `INVENTORY_CATALOG_TRANSITION_SCOPES` áp dụng kiểm tra SKU khi ghi danh mục, nhập bảng giá, đồng bộ sàn và tạo đơn tin nhắn. Báo giá vẫn chọn được dòng cũ chưa liên kết. Sau khi đối soát, chuyển chi nhánh sang `INVENTORY_CATALOG_SCOPES` để chỉ cho chọn dòng đã liên kết. Cấu hình đầy đủ được ưu tiên nếu khai báo cả hai.
- `INVENTORY_MEDICAL_SCOPES` áp dụng riêng cho chi nhánh có cả Y tế và Kho. Chỉ bật sau khi kiểm tra số dư cũ. Tạo hàng hóa theo lô trong Kho, sau đó chọn SKU tại **Kho & Sản phẩm → Vật tư y tế**. Tên và đơn vị lấy từ SKU. Hồ sơ y tế giữ hạn dùng, quy đổi và thông tin kiểm định.
- Phiếu vật tư liên kết ghi số lượng và giá trị theo lô cùng giao dịch với sổ Kho. Số dư lô là chi tiết của số dư Kho, không cộng hai nguồn khi báo cáo. Các giao dịch qua dịch vụ ghi kho chung bị chặn nếu dùng SKU vật tư ngoài phiếu theo lô. Gỡ biến cấu hình không tách liên kết đã ghi.
- Hồ sơ chưa liên kết và SKU có tồn khác 0 cần đối soát trước khi gắn mã. Không tự nhập số dư đầu kỳ lần hai. Người dùng chỉ có quyền Y tế vẫn dùng được nghiệp vụ theo quyền hiện có.

## Kiểm tra và hoàn tác

Trước và sau liên kết, so số lượng, giá trị tồn, doanh thu và công nợ. Kiểm tra giá khác nhau giữa hai chi nhánh, mã sai, SKU ngừng bán, nhập lại cùng tệp và báo giá đã chốt. Nếu có sai lệch, tạm dừng ghi và gỡ cặp doanh nghiệp/chi nhánh khỏi cấu hình để dừng bắt buộc. Thao tác này không xóa liên kết đã lưu. Khôi phục liên kết sai dựa trên nhật ký đã rà soát, không xóa chứng từ. Không bật cho toàn hệ thống khi chưa hoàn tất đối soát từng chi nhánh.
