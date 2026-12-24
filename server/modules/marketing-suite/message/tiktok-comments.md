# Bình luận TikTok trong CRM

## Kết nối

1. Liên kết tài khoản TikTok doanh nghiệp trong Tích hợp Marketing. Dùng đúng giá trị `username` của tài khoản trong ERP.
2. Trên TikTok API for Business, cấp cho ứng dụng quyền liệt kê video, đọc bình luận và trả lời công khai trên tài khoản đó. Kiểm tra đúng cặp `business_id` và Access-Token của cùng một tài khoản. Quyền đăng video của TikTok Login Kit không xác nhận quyền bình luận.
3. Đặt biến môi trường `TIKTOK_COMMENT_ACCOUNTS` trên máy chủ API và tiến trình chạy tác vụ tin nhắn. Giá trị là mảng JSON. Thay các giá trị mẫu trong kho bí mật của môi trường chạy. Không đưa token thật vào Git, trình duyệt hoặc nhật ký.

```json
[
  {
    "companyCode": "DEMO",
    "username": "shop",
    "businessId": "BUSINESS_ID",
    "accessToken": "BUSINESS_ACCESS_TOKEN"
  }
]
```

4. Đặt `TIKTOK_BUSINESS_CLIENT_SECRET` trên máy chủ API bằng secret của ứng dụng TikTok API for Business. Khởi động lại các tiến trình trên. Khi token hết hạn, cập nhật bí mật và khởi động lại.
5. Đăng ký [webhook TikTok Accounts](https://business-api.tiktok.com/portal/docs/accounts-api-webhooks-guide/v1.3) cho loại `COMMENT` qua `POST /open_api/v1.3/business/webhook/update/`. Đặt `callback_url` là `https://<tên-miền-ERP>/api/v1/tiktok/webhook`. Kiểm tra cấu hình hiện tại trước khi thay đổi vì một ứng dụng có thể đang gửi sự kiện này sang dịch vụ khác. Proxy phải giữ nguyên nội dung JSON và tiêu đề `TikTok-Signature`.
6. Trong **CRM → Bình luận TikTok**, chọn tài khoản. Dùng tài khoản khác viết một bình luận mới trên video công khai. Kiểm tra bình luận trong CRM rồi bật **AI trả lời công khai** khi muốn tự động phản hồi. Việc bật AI không kích hoạt trả lời các bình luận trước đó. Nhân viên cần quyền quản lý hộp thư để gửi phản hồi hoặc đổi cài đặt.

## Phạm vi

- Máy chủ ghi nhận mốc triển khai lần đầu cho mỗi tài khoản đã cấu hình và giữ lại qua các lần khởi động. Chỉ tiếp nhận sự kiện `comment.update` mới. ERP không quét video, nhập lịch sử hoặc truy tìm bình luận bị bỏ lỡ.
- Máy chủ xác thực webhook và lưu mã sự kiện vào hàng đợi trước khi trả HTTP 200. Các lần gửi lặp của cùng sự kiện được gộp lại. Máy chủ chỉ kiểm tra đúng bình luận và video được thông báo. Bình luận văn bản cấp đầu của khách phải còn công khai và được tạo sau mốc triển khai. Sự kiện xóa, ẩn hoặc giới hạn người xem sẽ gỡ bình luận khỏi danh sách. Khi bình luận được công khai trở lại, AI không tự trả lời.
- AI mặc định tắt. Khi bật, AI chỉ xử lý sự kiện tạo mới cho bình luận được đăng sau thời điểm bật và chưa có phản hồi. AI dùng kho tri thức và dữ liệu sản phẩm của doanh nghiệp. Phản hồi công khai giới hạn 150 ký tự. Nếu chưa xác nhận được kết quả gửi, kiểm tra trực tiếp trên TikTok để tránh trả lời trùng.
- CRM cập nhật danh sách từ ERP mỗi 30 giây khi đang mở và không soạn phản hồi. Nếu không thấy bình luận mới, kiểm tra đăng ký sự kiện, chữ ký, quyền API, tài khoản doanh nghiệp và tiến trình xử lý hàng đợi. Để dừng nhận, hủy đăng ký webhook của ứng dụng và bỏ cấu hình tài khoản tương ứng.

## API sử dụng

- GET `/open_api/v1.3/business/video/list/` với bộ lọc mã video
- GET [Bình luận trên video của tài khoản](https://business-api.tiktok.com/portal/docs/get-comments-on-an-owned-video/v1.3) với bộ lọc mã bình luận
- POST [Business comment reply create](https://www.postman.com/tiktok/tiktok-api-for-business/request/14hkgzd/business-comment-reply-create)
