# Vận hành và đối soát hạn mức ERP

## Trước khi phát hành

- Dùng MongoDB hỗ trợ giao dịch đa tài liệu, ví dụ replica set. Kiểm tra thử một lần cấp gói, tạo tài khoản và tải tệp trên môi trường thử nghiệm trước khi nhận thanh toán. MongoDB standalone không đáp ứng luồng này.
- Đồng bộ frontend và backend vì API mua mới nhận thêm danh sách quyền lợi ngành bắt buộc. Kiểm tra PayOS thử nghiệm, địa chỉ quay lại và webhook trên đúng môi trường. Bộ kiểm thử cục bộ thay PayOS bằng đối tượng mô phỏng.
- Lệnh `npx tsx tools/erp-limit-report.ts` đọc `MONGODB_URI` đã cấu hình trong môi trường và in từng doanh nghiệp một dòng JSON. Công cụ không cập nhật dữ liệu hoặc tạo chỉ mục. Chỉ lưu báo cáo trong phạm vi quản trị được phân quyền.
- Đối chiếu các trường hợp chưa có gói, chưa xác định hạn mức, nhiều đơn và vượt mức. Các đơn cũ không có bản chụp quyền lợi cần đối chiếu hợp đồng trước khi gán. Tránh suy ra gói từ số tiền.

## Cấp và điều chỉnh

Trong **Super Admin → Gói dịch vụ**, chọn doanh nghiệp, kiểm tra mức dùng rồi mở **Điều chỉnh hạn mức và chế độ kiểm soát**. Hạn mức lưu trữ nhập theo GB thập phân. Nhập lý do và lưu. Có thể bật riêng chế độ chỉ theo dõi cho nhân viên, vận hành, Sales, chi nhánh và lưu trữ. Khi cập nhật gói cũ lần đầu các mục này mặc định chỉ theo dõi. AI luôn dùng ngân sách hữu hạn.

Doanh nghiệp có thể xem các chỉ báo 80%, 90%, 100% trong **Gói dịch vụ và hạn mức**. Các chỉ báo xuất hiện khi tải dữ liệu. Tài khoản admin doanh nghiệp có quyền quản lý cài đặt được yêu cầu báo giá hoặc thanh toán. Ngưỡng 100% chặn tăng thêm ở các mục đang kiểm soát, vẫn cho phép giảm.

- Nhân viên được đếm theo tài khoản đang hoạt động, trừ Super Admin. Khóa truy cập không tự xóa nhân sự. Tài khoản bị vô hiệu hóa bằng disabledAt không chiếm suất theo vai trò. Xem quy tắc vai trò tại `seatOf` trong `server/service/erp-usage.ts`. Rà quyền tùy chỉnh trước khi bật chặn cho khách hàng cũ.
- Chi nhánh được đếm theo bản ghi đang hoạt động, gồm trụ sở khi đã khởi tạo.
- Lưu trữ dùng kích thước tệp, gộp theo URL và tính cả thùng rác. Luồng media qua máy chủ và tải Drive chung giữ dung lượng trước khi truyền. Tệp tải trực tiếp lên bên thứ ba, tệp có URL thay đổi, tệp cũ không có kích thước và tệp xóa ngoài ERP cần đối soát riêng. Không nên dùng số đo này làm hóa đơn tự động.
- AI áp dụng trên các tác vụ qua dịch vụ giữ và quyết toán credit dùng chung. Credit ERP được ưu tiên trước nguồn có sẵn. Số đã dùng trên bảng bao gồm phần đang giữ chỗ. Lượt thất bại được giải phóng khi có kết quả xác định. Credit tặng được tính lại theo mốc tháng bắt đầu hợp đồng theo giờ Việt Nam.
- Gói cấp tay thiếu thông tin giá công khai không hỗ trợ mua thêm tự phục vụ. Super Admin điều chỉnh hạn mức sau khi đối chiếu.

## Nạp thêm ngoài gói

Quản trị viên doanh nghiệp vào **Gói AI & lượt sử dụng → Nạp thêm ngoài gói**. Tạo đơn cần quyền quản lý cài đặt. Trang hiển thị số dư riêng và 30 giao dịch gần nhất. Dung lượng yêu cầu gói ERP có hạn mức lưu trữ còn hiệu lực.

Nguồn giá là bảng **So sánh gói** trong `iGen_ERP_Bang_gia_va_Mo_hinh_tai_chinh_v5.xlsx`, các dòng 79, 83 và 102–105. Mã nguồn lưu giá tại `src/shared/erpTopUp.ts`. Không cần đưa file tài chính lên máy chủ.

| Hạng mục | Giá trước VAT | Hiệu lực |
|---|---|---|
| Credit Trợ lý AI hoặc credit AI chung, gói tháng | 1.000 đ/credit, từ 500 đến 10.000, bước 500 | 30 ngày |
| Credit Trợ lý AI hoặc credit AI chung, gói năm | 1.000 đ/credit, từ 6.000 đến 120.000, bước 6.000 | 365 ngày |
| Lưu trữ thêm | 15.000 đ/GB, riêng 50 GB là 675.000 đ và 100 GB là 1.275.000 đ | 1 tháng theo lịch |

Hai loại credit dùng cùng đơn giá. Sau khi sử dụng hết quyền lợi trong gói, Trợ lý ưu tiên số dư dành riêng cho Trợ lý trước số dư AI chung. Các tác vụ AI khác chỉ dùng số dư chung trong hai loại nạp thêm này. Mỗi lần nạp có thời hạn riêng. Hệ thống ưu tiên các khoản sắp hết hạn trong từng loại. Phần đã giữ cho một tác vụ thất bại chỉ được trả về khoản nạp còn hiệu lực.

Kiểm tra cấu hình PayOS và URL ứng dụng. Hệ thống dùng mã đơn 9 chữ số để phân biệt với đơn mua ERP và nạp ví. Chỉ webhook đã xác thực, khớp mã liên kết, số tiền, tiền tệ VND và mã thành công mới cộng quyền lợi. Địa chỉ quay lại không xác nhận thanh toán. Nếu đã chuyển tiền mà đơn còn chờ, đối chiếu mã đơn PayOS và trạng thái nhận webhook trước khi thanh toán lần nữa.

## Đổi gói và xử lý sự cố

Báo giá có hiệu lực 10 phút. Mua thêm trong kỳ tính phần chênh lệch theo thời gian còn lại, tối thiểu 2.000 đồng. Gia hạn cùng quy mô cộng thêm kỳ hạn. Đổi gói từ kỳ sau tính lại quyền lợi theo gói mới và giữ nguyên quyền hiện tại đến ngày hết hạn. Máy chủ kiểm tra kỳ đến hạn mỗi 30 giây. Bộ nhớ đệm module trên máy chủ khác có thể cần thêm tối đa 60 giây.

Khi đã trả trước một gói khác cho kỳ tiếp theo, hệ thống giữ nguyên lịch chuyển kỳ và ngăn ghi đè bằng đơn mới. Nếu hai đơn thay đổi cùng phiên bản đã thanh toán, chỉ đơn đầu hợp lệ được áp dụng. Đơn còn lại chờ đối soát. Kiểm tra mã đơn, số tiền PayOS, công ty và quyền đã cấp trước khi xử lý hoàn tiền hay điều chỉnh thủ công. Không dùng thao tác kích hoạt doanh nghiệp mới cho đơn thay đổi gói.

Nếu phát hiện chặn nhầm, bật chỉ theo dõi cho chỉ tiêu liên quan, chạy lại báo cáo và đối chiếu lịch sử trước khi bật lại. Với AI, đối chiếu sổ sử dụng và điều chỉnh số credit qua Super Admin. Không xóa hồ sơ để giảm mức dùng.
