# Nhận tin nhắn TikTok Business trong CRM

## Điều kiện

- Trong ERP, kết nối đúng tài khoản ở **Tích hợp Marketing → MXH doanh nghiệp** và bật phân hệ hộp thư cho doanh nghiệp.
- Trong [TikTok API for Business](https://business-api.tiktok.com/portal/bm-api/education-hub), kiểm tra ứng dụng có quyền Business Messaging và tài khoản TikTok đã cấp quyền nhắn tin cho ứng dụng đó. Đăng nhập bằng Login Kit và cấp quyền đăng video không tự đăng ký nhận tin nhắn.
- Trên máy chủ, đặt `TIKTOK_BUSINESS_CLIENT_SECRET` bằng Secret của ứng dụng gửi webhook nếu khác với `TIKTOK_CLIENT_SECRET`. Với quy trình triển khai hiện tại, cập nhật trong `ENV_FILE_PROD` và triển khai lại. Giữ nguyên các biến khác. Không đưa Secret vào Git, URL callback, ảnh chụp hay tin nhắn.
- `TIKTOK_COMMENT_ACCOUNTS` dùng cho bình luận. ERP không đọc biến này để nhận tin nhắn riêng.

## Đăng ký và kiểm tra

1. Kiểm tra [cấu hình webhook](https://business-api.tiktok.com/portal/docs/get-tiktok-account-webhook-configurations/v1.3) của ứng dụng cho `DIRECT_MESSAGE`. Nếu đã dùng dịch vụ khác, xác minh việc chuyển callback trước khi thay đổi.
2. Đăng ký qua [API webhook của TikTok](https://business-api.tiktok.com/portal/docs/accounts-api-webhooks-guide/v1.3) với loại sự kiện `DIRECT_MESSAGE`. Dùng một callback HTTPS. Trên hệ thống chính thức, chọn `https://erp.igentechnology.net/api/v1/tiktok/messenger/webhook`. Địa chỉ chung `/api/v1/tiktok/webhook` cũng xử lý được tin nhắn. Proxy phải giữ nguyên nội dung yêu cầu và tiêu đề `TikTok-Signature`.
3. Dùng tài khoản TikTok khác gửi tin nhắn văn bản **mới** tới tài khoản đã cấp quyền. Kiểm tra sự kiện `im_receive_msg` và phản hồi HTTP trong lịch sử giao webhook nếu có. Kiểm tra bằng GET chỉ xác nhận callback có thể truy cập.
4. Mở **CRM → Chatbot → TikTok**, chọn đúng tài khoản. Nếu không có sự kiện gửi đến, kiểm tra quyền ứng dụng, tài khoản được ủy quyền và đăng ký webhook. Nếu HTTP 401, đối chiếu Secret, chữ ký và đồng hồ máy chủ. Nếu HTTP 200 mà vẫn trống, kiểm tra tài khoản nhận và quyền hộp thư. Khi cần hỗ trợ, cung cấp thời điểm gửi cùng mã yêu cầu, không gửi khóa hoặc nội dung riêng tư.

ERP đối chiếu mã người nhận và quyền truy cập của doanh nghiệp. Tài khoản doanh nghiệp cũ chưa lưu Open ID có thể khớp qua tên người nhận trong sự kiện đã xác thực. ERP bỏ qua trường hợp mơ hồ. Quy trình này không tải lại tin nhắn cũ.
