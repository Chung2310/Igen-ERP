# Kho văn bản pháp luật

## Nhập lần đầu

1. Triển khai bản có mục **Superadmin → Kho văn bản pháp luật**. Kiểm tra dung lượng trống của MongoDB cho khoảng 1 GB dữ liệu nén, 1.886.096 đoạn, chỉ mục toàn văn, bản sao và nhật ký. Đo dung lượng thực tế trên staging trước khi nhập production.
2. Chọn tệp gốc `Igen-Legal-RAG-20260723.zip` (1.818.441.175 byte). Mã SHA-256 của tệp gốc là `5a14bc708f7fb81bf4ce61ab7946196cf686b38b623b7ce1bd000b4f780c5c24`. Không giải nén hoặc đóng gói lại.
3. Chọn **Tải lên và nhập dữ liệu**. Trình duyệt chỉ gửi 1.111 phần đã định trước cho danh sách chọn, bảng kiểm và RAG. Máy chủ kiểm tra SHA-256 từng phần, kiểm tra lại từng lô và đối chiếu số lượng trước khi công bố. Giữ trang mở khi tải lên. Nếu mất mạng hoặc hết phiên, đăng nhập và chọn lại tệp để gửi các phần còn thiếu.
4. Khi thấy **Đang nhập ngầm**, có thể đóng trang. Nếu quá trình nhập báo lỗi, kiểm tra dung lượng, quyền tạo chỉ mục và nhật ký `[LegalSeed]`, sau đó chọn **Tiếp tục nhập**. Khi máy chủ khởi động lại, tác vụ đang chạy sẽ được tiếp quản sau khi khóa hết hạn. Mỗi lô có mã đoạn cố định để tránh trùng khi chạy lại.
5. Kiểm tra **Đã đưa vào Hỏi đáp**, 171/171 lô và 53.204 văn bản. Thử hỏi ở doanh nghiệp đã bật Pháp luật, kiểm tra nguồn và ngày áp dụng, kiểm tra doanh nghiệp chưa bật module. Không dùng nút quét toàn kho APIBox cũ để nhập ZIP.

Bản trích đã lọc và chia đoạn từ [Vietnamese Legal Documents của Thịnh Ngô](https://huggingface.co/datasets/th1nhng0/vietnamese-legal-documents/tree/8977887f17be2defae4c5171d55562e1cde7d695), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Hiệu lực được đánh giá theo dữ liệu ngày 23/07/2026. Nhóm hết hiệu lực, hiệu lực một phần hoặc cần rà soát không đưa vào kho trả lời. Các tệp riêng của doanh nghiệp vẫn tách biệt.

## Cập nhật hằng ngày

Chỉ cần đặt `APIBOX_API_KEY` trên máy chủ rồi khởi động lại dịch vụ. Lịch mặc định chạy một lượt chung từ 02:00 giờ Việt Nam. Nếu máy chủ khởi động muộn, hệ thống kiểm tra và chạy bù trong ngày. **Cập nhật ngay** cũng tính vào lượt ngày đó. **Tắt lịch** ngừng các lượt sau, không xóa kho.

Mỗi lượt dùng tối đa 30 yêu cầu APIBox, thường gồm 4 trang danh mục và tối đa 26 lần lấy toàn văn. Quét trang mới nhất của trung ương và địa phương, đồng thời luân phiên các trang theo năm từ hiện tại về 2026. Các lượt thủ công của doanh nghiệp hoặc ứng dụng khác dùng cùng khóa vẫn tiêu hao hạn mức riêng. Kiểm tra lịch sử, số văn bản chờ và cảnh báo hạn mức ở Superadmin. Khi nhận HTTP 429, lịch tôn trọng thời gian chờ của nguồn.

Có thể thiếu văn bản khi APIBox chưa lập chỉ mục, không hỗ trợ mã tra cứu, thiếu toàn văn, vượt giới hạn phân trang hoặc thay đổi ngoài phạm vi đã quét. Việc kiểm tra mỗi ngày không bảo đảm phát hiện ngay mọi sửa đổi hoặc bãi bỏ. Cần đối chiếu nguồn chính thức trước khi áp dụng.
