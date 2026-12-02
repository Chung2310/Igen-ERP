# Thiết kế nạp AI Credit theo tháng và năm

## Bối cảnh

- Mục tiêu: cho doanh nghiệp chọn gói AI Credit theo tháng hoặc năm, xem tổng phí trước thanh toán và nạp qua cổng thanh toán hiện có.
- Tham chiếu nghiệp vụ: MISA AMIS OneAI, nơi doanh nghiệp chọn lượng Credit và chu kỳ tháng/năm.
- MISA Store hiện công khai giá tháng: 500 Credit/tháng = 500.000đ; 1.000 = 1.000.000đ; 3.000 = 3.000.000đ; 5.000 = 5.000.000đ; 10.000 = 10.000.000đ; 20.000 = 20.000.000đ; 25.000 = 25.000.000đ. Mức tối thiểu là 500 Credit/tháng.
- Tài liệu hỗ trợ MISA nêu mức tối thiểu 6.000 Credit/năm và đơn giá quy đổi 1.000đ/Credit. MISA lưu ý bảng giá có thể thay đổi; giá năm cụ thể cần xác nhận trên báo giá tại thời điểm mua.

## Bảng giá đề xuất cho iGen

Dùng đơn giá tham chiếu 1.000đ/Credit. Danh mục tháng có các mức tăng mỗi 500 Credit từ 500 đến 25.000 Credit/tháng; giá bằng Credit × 1.000đ và số người dùng gợi ý bằng Credit ÷ 100. Ảnh tham chiếu hiển thị trang đầu từ 0.5K đến 4K Credit. Gói 1.5K được đánh dấu khuyên dùng.

Gói năm tương ứng cấp 12 lần hạn mức tháng và tính 12 lần giá tháng: từ 6.000 đến 300.000 Credit/năm, giá từ 6.000.000đ đến 300.000.000đ/năm. Đây là giá iGen đề xuất tính theo đơn giá tham chiếu, không phải bảng giá năm chính thức của MISA.

Không tự thêm chiết khấu năm: nguồn MISA được tra cứu không công bố bảng giá năm hoàn chỉnh. Nếu iGen muốn có ưu đãi năm, cần đặt mức giảm riêng và thể hiện rõ giá niêm yết, giá giảm, số tiền tiết kiệm.

## Cấu trúc màn hình

1. Tiêu đề căn giữa, theo sau là bộ chọn **Theo tháng / Theo năm** dùng token `primary` của iGen.
2. Hiển thị 8 thẻ mỗi trang, 4 cột trên màn hình rộng, điều hướng bằng mũi tên; màn hình nhỏ dùng 1–2 cột và nút trang trước/sau.
3. Mỗi thẻ hiển thị Credit, quy mô người dùng gợi ý, giá theo kỳ và nút **Nạp Credit**. Gói 1.5K được đánh dấu khuyên dùng.
4. Nút trên thẻ tạo đơn nạp theo giá phía máy chủ và hiện QR VietQR cùng mã chuyển khoản SePay.
5. Chỉ webhook SePay đã xác thực, đúng tài khoản nhận, mã đơn và số tiền mới ghi nhận thanh toán. Giao dịch lặp không cộng Credit lần hai.
6. Hiển thị số dư Credit doanh nghiệp, trạng thái chờ/xác nhận và ngày hết hạn gần nhất. Lỗi tạo đơn hiển thị cạnh bước thanh toán.

## Quy tắc gói

- Kỳ bắt đầu từ lúc thanh toán được xác nhận.
- Gói tháng cấp Credit theo tháng; số dư còn lại hết hạn khi kỳ kết thúc.
- Gói năm cấp hạn mức cho một năm; số dư còn lại hết hạn cuối kỳ năm.
- Không tự gia hạn trong phiên bản đầu. Ghi rõ ngày hết hạn trước khi xác nhận.
- Mỗi lần mua tạo một lô Credit riêng, bắt đầu khi SePay xác nhận giao dịch và hết hạn sau một tháng hoặc một năm theo gói đó. Mua thêm giữa kỳ không kéo dài hạn của các lô cũ.
- Hạn mức/lượt AI đã có được dùng trước; sau đó mỗi lần gọi AI thành công trừ một Credit đã nạp. Chi phí theo từng mô hình chưa được phân biệt.

## Tách khỏi ví hiện tại

Không nối trực tiếp gói này vào `src/pages/WalletTab.tsx` hoặc API nạp ví hiện tại. `server/controller/wallet.controller.ts` đang quy đổi 100đ thành 1 Credit, trong khi giá tham chiếu MISA là 1.000đ/Credit. Ví hiện tại còn là số dư cá nhân, không có chu kỳ làm mới hay hạn dùng.

Gói mới dùng sổ Credit riêng ở phạm vi doanh nghiệp, không nhập vào ví cá nhân. Máy chủ cấu hình tài khoản nhận và API key cho đơn Credit AI. Bộ tính hạn mức ưu tiên lượt trong gói AI đã cấp; khi hết lượt mới tiêu Credit đã nạp, một Credit cho một lần gọi AI thành công.

## Đã triển khai

- API danh mục và tạo đơn lấy giá từ server.
- QR nạp SePay được nối vào webhook cố định của máy chủ; đối chiếu đúng mã, tài khoản và số tiền, chống cấp trùng theo mã giao dịch.
- Lô Credit lưu hạn dùng; số dư và việc giữ/trả Credit khi gọi AI chỉ tính lô còn hiệu lực.
- Giao diện hiển thị số dư, QR, mã chuyển khoản, trạng thái webhook và ngày hết hạn.
- Đơn vị đang dùng: một lần gọi AI thành công trừ một Credit đã nạp sau khi lượt trong gói hiện có cạn. Có thể thay bảng đơn giá từng mô hình sau.

Đăng ký một lần URL HTTPS của máy chủ với đường dẫn /api/v1/webhook/sepay/ai-credit, giao dịch tiền vào, xác thực API Key (Authorization: Apikey <khóa>) và mã IGERP + 12 ký tự chữ hoặc số (17 ký tự, tối đa 30). Đặt các biến AI_CREDIT_SEPAY_* trong môi trường máy chủ theo .env.example.

## Nguồn tham khảo

- [Báo giá OneAI trên MISA Store](https://store.misa.vn/quote?lang=vi&pid=190) — các mức giá gói tháng công khai.
- [Hướng dẫn gia hạn, quản lý và nạp Credit AMIS OneAI](https://helpamis.misa.vn/misa-store/kb/quan-ly-va-nap-credit-tren-amis-oneai/) — mức tối thiểu tháng/năm, hạn dùng, làm mới Credit và ghi chú giá có thể thay đổi.
- [Trang AMIS OneAI](https://amis.misa.vn/amis-OneAI/) — mô tả Credit và cách tính mức sử dụng theo mô hình AI.
- [Tài liệu webhook SePay](https://developer.sepay.vn/vi/sepay-webhooks/tich-hop-webhook) — payload giao dịch, phản hồi webhook và chống xử lý trùng.
