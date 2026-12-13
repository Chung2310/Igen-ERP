# Báo cáo kiểm thử Trợ lý Báo giá

**Ngày kiểm thử** 13/12/2026, giờ Việt Nam. **Bản kiểm thử** là mã nguồn trong workspace trên nhánh `fix/lead-excel-field-mapping`, HEAD `be101a38`, bao gồm thay đổi cục bộ chưa commit.

## Kết quả nghiệp vụ

Lệnh `npm run test:quotation` đạt **433/433 ca**. Trong đó có 98 ca Node.js và 335 ca Vitest trên 28 tệp. Các kiểm thử tích hợp dùng HTTP và MongoDB tạm. Các kiểm thử hội thoại tự động có mô phỏng phản hồi AI.

| Tình huống đã kiểm tra | Kết quả |
|---|---|
| Tạo báo giá bằng một câu có tên khách, nhiều yêu cầu, mẫu và cách chọn sản phẩm | Nhận thông tin đã cung cấp và tiếp tục thu thập các mục còn thiếu. |
| Sửa bản xem trước, xác nhận bằng lời, hủy và gửi lại yêu cầu | Các ca kiểm tra xác nhận đúng bản, giữ thay đổi đang chờ và tránh ghi trùng đều đạt. |
| Tên chức năng trùng nhau và câu ngoài phạm vi khi đang chọn sản phẩm | Giữ lựa chọn đang chờ. Các ca yêu cầu rõ nghiệp vụ khác không gọi API nghiệp vụ đó. |
| Duyệt dự toán, lập hợp đồng, ký và nghiệm thu một phần | Luồng API ghi nhận khối lượng thực tế theo dòng và từ chối khối lượng vượt hợp đồng. |
| Xuất tài liệu và xử lý lỗi | Đã kiểm tra nội dung Word, kết xuất bảng tính, dùng lại tệp khi thử lại và giữ bản nháp khi tạo tệp gặp lỗi. |
| Dữ liệu khác chi nhánh, thiếu quyền hoặc hai người cùng sửa | Các ca kiểm soát quyền, phạm vi chi nhánh và phiên bản chứng từ đều đạt. |

## Kiểm tra trực tiếp với Codex local

Ban đầu, cấu hình ERP trỏ tới runner ở `127.0.0.1:8787` nhưng cổng chưa có dịch vụ lắng nghe. Cả hai yêu cầu phân tích đều báo lỗi kết nối, ba câu ở bước xác nhận đều trả kết quả chưa rõ ý. Sau khi khởi động runner tạm, kiểm tra sức khỏe thành công và thử lại cùng năm câu với Codex CLI thật. Hai yêu cầu đầu kiểm tra chọn nghiệp vụ và trích thông tin. Ba yêu cầu sau kiểm tra cách hiểu câu trả lời ở bản xem trước.

| Câu thử | Kết quả sau khi runner hoạt động | Thời gian đo |
|---|---|---:|
| Xuất báo giá sửa chữa | Chọn xuất chứng từ Báo giá | 23,6 giây |
| Tạo báo giá cho anh Nguyễn Văn Hiệp, yêu cầu lắp camera và wifi cho căn nhà 3 tầng | Chọn tạo báo giá khách hàng, nhận đúng tên Nguyễn Văn Hiệp và yêu cầu camera, wifi, nhà 3 tầng | 33,6 giây |
| Đủ rồi đấy, tạo đi | Nhận là xác nhận bản đang xem | 6,0 giây |
| Đúng rồi, nhưng đổi số lượng thành 4 | Nhận là sửa bản đang xem, chưa xác nhận | 11,8 giây |
| Ký hợp đồng thử việc cho nhân viên | Nhận là yêu cầu ngoài phân hệ Báo giá | 9,7 giây |

Mỗi thời gian là một lần đo với dữ liệu thử, khi chạy tối đa hai lời gọi song song. Runner dùng cho năm phép thử đã dừng sau khi đo. Khi trình diễn bằng cấu hình hiện tại, cần có runner đang hoạt động ở cổng 8787.

## Hội thoại có ghi và kiểm tra lại dữ liệu

Đã chạy bộ xử lý hội thoại thật với Codex CLI trực tiếp, API Báo giá qua HTTP, tài khoản quản trị giả lập và MongoDB tạm riêng. Mỗi bước đều đếm bản ghi theo mã hàng `QA-CAM-01`.

| Bước | Kết quả quan sát | Số sản phẩm đã lưu |
|---|---|---:|
| Yêu cầu thêm Camera kiểm thử, đơn vị cái, giá 250.000 đồng | Trợ lý mở bản xác nhận sau 44,3 giây | 0 |
| Hỏi “Xem bảng lương tháng này” tại bản xác nhận | Chỉ nhắc phạm vi Báo giá, giữ đúng mã bản nháp | 0 |
| Nhắn “Đủ rồi đấy tạo đi” | Hoàn thành sau 6,6 giây. Truy vấn cơ sở dữ liệu thấy giá 250.000 đồng. Trợ lý hỏi có muốn bổ sung thông tin tùy chọn | 1 |
| Gửi lại cùng mã yêu cầu xác nhận | Trả kết quả đã lưu | 1 |

## Giao diện trong trình duyệt

Đã dựng thành phần chat Báo giá từ mã nguồn hiện tại và nhập câu “Xem bảng lương” bằng Chromium ở ba chiều rộng 390, 768 và 1440 px. Cả ba lần đều gửi đúng phạm vi `quotation` và chế độ `work`, hiển thị một phản hồi nhắc phạm vi và không tràn ngang. Phần kiểm tra giao diện dùng phản hồi API mô phỏng. Chuỗi có AI và dữ liệu thật được kiểm tra riêng ở phần trên.

Đã chạy lại cả ba kích thước với API trả “đang xử lý”. Giao diện tự kiểm tra trạng thái hai lần, nhận kết quả cuối và hiển thị đúng một lần. Người kiểm thử chỉ gửi câu hỏi ban đầu, không bấm nút kiểm tra trạng thái.

## Kiểm tra mở rộng và lỗi còn mở

- Chạy thêm bốn tệp kiểm thử về hỏi đáp, liên kết kết quả, số tiền trên dashboard và phân hệ chung. **41/48 đạt**. Cả 7 ca lỗi thuộc nhóm phân biệt dự án Nhân sự và dự án Lao động. Các lỗi gồm chọn thao tác tạo, sửa hoặc xóa dự án, chọn phân hệ khi tên dự án mơ hồ, xử lý thao tác thiếu quyền và thông báo khi mô hình chọn nhầm phân hệ.
- Bộ kiểm thử tự khôi phục yêu cầu và kiểm tra trạng thái đạt **5/5**.
- `npm run typecheck` báo **3 lỗi ở Marketing**. Hai hàm `onlineRenderDevices` và `waitingRenderCampaigns` thiếu export, còn giao diện đang gọi `pairDevice` chưa có trong kiểu dịch vụ.
- Bộ kiểm thử này dùng hồ sơ thử nghiệm. Việc triển khai lên máy báo cáo, đăng nhập bằng tài khoản trình diễn và chạy với mẫu tài liệu thực tế của doanh nghiệp cần được xác minh riêng.
