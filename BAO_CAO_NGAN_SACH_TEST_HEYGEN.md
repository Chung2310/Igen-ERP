# Báo cáo ngân sách kiểm thử tích hợp HeyGen

**Ngày:** 10/12/2026

**Phạm vi:** Kiểm thử tạo avatar từ ảnh và video, consent, voice, cảnh nền và dựng video trong Igen ERP.

## Kết luận ngân sách

Với một lượt kiểm thử gồm một digital twin, một photo avatar, hai video thử dài khoảng 10 giây và một lần TTS preview 1.000 ký tự, chi phí HeyGen tính được khoảng **5,05 USD**. Nếu tạo thêm một ảnh bằng HeyGen Image Model, tổng phần đã biết khoảng **5,33 USD**.

Nên nạp **10 USD API credits HeyGen** để bắt đầu bộ test một lượt và có phần dự phòng. Mức này chưa bảo đảm bao gồm phí tạo voice clone, upload tài nguyên hoặc các lần chạy lại vì bảng giá hiện không nêu mức phí riêng cho các thao tác đó. HeyGen cho phép mua API credits theo số tiền tùy chọn; API credits tách biệt với gói web HeyGen.

Ngoài ví HeyGen, ERP cần khoảng **42 AI credits** cho hai video dài 10 giây theo mức tính hiện tại 2,1 credit/giây. Nếu chỉ chạy một video digital twin 10 giây thì cần khoảng 21 ERP credits. Đây là số dư riêng, không quy đổi thành USD trong báo cáo này.

## Cách tính chi phí HeyGen

| Hạng mục | Giả định kiểm thử | Chi phí ước tính |
|---|---:|---:|
| Tạo digital twin | 1 lần | 2,13 USD |
| Dựng video Avatar V | Digital twin, 10 giây | 1,20 USD |
| Tạo photo avatar | 1 lần | 1,32 USD |
| Dựng video Avatar IV | Photo avatar, 10 giây | 0,385 USD |
| TTS preview | 1.000 ký tự, model thường | 0,015 USD |
| **Tổng phần đã biết** | Không gồm ảnh sinh mới | **5,05 USD** |
| Ảnh HeyGen Image Model | Tùy chọn, 1 ảnh | +0,28 USD |
| **Tổng nếu tạo thêm ảnh** |  | **5,33 USD** |

Avatar V được tính theo 7,20 USD/phút cho digital twin; Avatar IV photo avatar theo 2,31 USD/phút. HeyGen tính theo thời lượng thực tế được tạo. TTS preview hiện được niêm yết 15 USD/1 triệu ký tự cho model thường và 4 USD/1 triệu ký tự cho Turbo.

Tài liệu giá tổng hợp trước đó ghi TTS là 0,03 USD và 0,008 USD mỗi 1.000 ký tự, cao gấp đôi mức quy đổi từ bảng API HeyGen hiện tại. Phần tính trong báo cáo dùng bảng giá API hiện tại; nên đối chiếu lịch sử sử dụng của tài khoản sau lần chạy đầu.

## Các khoản chưa thể cộng chính xác

Tài liệu API hiện tại không nêu giá riêng cho upload ảnh/video/audio và tạo voice clone từ bản ghi âm. Vì vậy, tổng 5,05–5,33 USD chỉ bao gồm các hạng mục có giá công bố. Link consent không có mức phí riêng trong bảng giá. Cần kiểm tra mục API usage của HeyGen sau từng thao tác tạo voice hoặc upload để xác nhận mức trừ thực tế.

Luồng tạo video theo HeyGen template chưa có trong phiên bản ERP hiện tại nên chưa nằm trong ngân sách kiểm thử. ERP đang hỗ trợ preset giọng đọc, cảnh nền và các engine avatar.

## Hành vi trừ và hoàn credit

- Nếu HeyGen từ chối yêu cầu đồng bộ, chẳng hạn trả lỗi thiếu API credits, ERP giải phóng credit đã giữ và không lưu video.
- Khi HeyGen nhận job video và trả mã job, ERP ghi nhận đã dùng credit. Nếu job chuyển sang lỗi sau đó, ERP hiện không tự hoàn credit.
- Nếu HeyGen đã nhận job nhưng ERP lỗi khi lưu bản ghi, ERP có thể hoàn credit vì thao tác trả lỗi, trong khi HeyGen có thể đã bắt đầu xử lý. Cần kiểm tra lịch sử HeyGen trước khi thử lại để tránh tạo job trùng.
- ERP hiện chỉ tính AI credits cho thao tác dựng video HeyGen. Upload tài nguyên, tạo avatar và tạo voice không đi qua bộ tính credit ERP.

## Kiểm thử đã chạy

Đã chạy 26 test giả lập trên 5 file test; tất cả đều qua. Các ca bao gồm upload nhiều loại tài nguyên, kiểm tra định dạng và dung lượng, tạo photo avatar và digital twin, xin link consent, dựng video bằng TTS hoặc audio có sẵn, chọn cảnh nền, voice settings, phụ đề, lỗi thiếu API credits và xử lý credit ERP khi yêu cầu lỗi hoặc được HeyGen nhận.

`npm run typecheck` cũng hoàn tất thành công. Các test này mock API HeyGen nên không tạo job hoặc trừ tiền thật.

## Nguồn giá

- [HeyGen API Pricing & Credits Explained](https://help.heygen.com/en/articles/10060327-heygen-api-pricing-credits-explained), cập nhật ngày 09/12/2026.
- [Tài liệu tổng hợp giá do Igen cung cấp](https://docs.google.com/document/d/1W4-wrP_1cCzQ2_6JZ4YMg1liPhvKeZ73fcFu36J4Ct8/edit).
- Mức ERP 2,1 credit/giây lấy từ cấu hình `AI_CREDIT_PRICES.video.heygenPerSecond` trong Igen ERP.
