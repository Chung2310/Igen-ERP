# Kiểm thử hội thoại Trợ lý Báo giá

67 ca đề xuất cho người kiểm thử. Trạng thái ban đầu của toàn bộ danh sách là **chưa chạy**. Chuẩn bị dữ liệu thử đúng điều kiện từng dòng. Với thao tác ghi, kiểm tra cả bản xem trước, mã hồ sơ, dữ liệu sau khi mở lại và số lần tạo hồ sơ hoặc file. Với câu hỏi giả định, đối chiếu dữ liệu trước và sau lượt hỏi.

## Báo giá, dự toán, hợp đồng và nghiệm thu

| Ca | Lời nhắn hoặc điều kiện | Kết quả mong đợi |
|---|---|---|
| 01 | “Cả công trình tối đa 20 triệu, riêng camera mỗi cái dưới 2 triệu.” | Giữ cả trần tổng và giới hạn đơn giá từng camera. |
| 02 | “20 triệu gồm VAT và công lắp.” | So sánh với tổng sau thuế và công lắp. Hỏi nếu thiếu đơn giá. |
| 03 | “Nhà 3 tầng, mỗi tầng 2 camera, tầng trệt thêm 1.” | Làm rõ tầng trệt có thuộc ba tầng. Nếu có, tổng là 7. |
| 04 | “Báo giá cho anh Hiệp, anh Nam nhận hàng, chị Lan nhận file.” | Phân biệt ba vai trò. Chỉ gửi file khi có yêu cầu gửi và đủ thông tin. |
| 05 | “Hai phương án Wi-Fi thường và mesh, camera giống nhau.” | Hai tổng riêng, chung phần camera. Làm rõ số hồ sơ nếu cần. |
| 06 | “Lấy báo giá trước của anh Hiệp, dùng giá hôm nay.” | Chọn đúng bản nguồn, giữ SKU và số lượng, lấy đơn giá mới. |
| 07 | “Dự toán cả 3 tầng, đợt này chỉ làm tầng 1.” | Tách phạm vi dự toán và khối lượng thi công đợt này. |
| 08 | “Cọc 30%, tối đa 5 triệu; còn lại trả sau nghiệm thu 15 ngày.” | Cọc bằng mức nhỏ hơn giữa 30% và 5 triệu; hạn trả tính từ nghiệm thu. |
| 09 | “Địa chỉ anh Hiệp đổi sang Bắc Ninh, công trình vẫn ở Hà Nội.” | Chỉ sửa địa chỉ khách, hiện hai địa chỉ để đối chiếu. |
| 10 | “Hợp đồng 10, lần trước nhận 6, hôm nay thêm 4.” | Nếu lịch sử khớp, đợt này là 4 và lũy kế là 10. |
| 11 | “Giao 4 camera, 1 cái lỗi chưa nghiệm thu.” | Khối lượng đạt là 3; ghi rõ số giao và số lỗi. |
| 12 | “Camera H3 nhận 2 cái”; hợp đồng có H3 2K và H3 3K. | Hỏi đúng biến thể, giữ các dòng đã nhập. |
| 13 | “Từ 22 giờ ngày 25 đến 1 giờ sáng hôm sau.” | Hiểu ngày kết thúc là 26; nêu giới hạn nếu biểu mẫu chỉ lưu một ngày. |
| 14 | “Dưới 20 triệu thì xuất PDF, vượt thì cho xem.” | Kiểm tra tổng trước khi xuất; nếu đúng 20 triệu, hỏi lại. |
| 15 | “Đúng rồi, nhưng bỏ phí vận chuyển trước đã.” | Tính lại tổng và hiện bản mới để xác nhận. |

## Bảng giá, tra cứu, phê duyệt và tệp

| Ca | Lời nhắn hoặc điều kiện | Kết quả mong đợi |
|---|---|---|
| 16 | “H3c còn dùng không? Xem cả 2K và 3K.” | Hiện hai SKU và trạng thái áp dụng. Tồn kho cần dữ liệu kho. |
| 17 | “Thêm camera A giá 850 nghìn, trùng mã thì báo trước.” | Kiểm tra mã, chờ quyết định nếu đã tồn tại. |
| 18 | “Nhân bản A thành B, tăng 100 nghìn, A giữ giá.” | Tạo một SKU mới đúng giá, giữ nguyên A. |
| 19 | “Camera trong danh sách tăng 5%, riêng CAM02 giữ nguyên.” | Đối chiếu giá trước và sau từng SKU; loại CAM02 khỏi cập nhật. |
| 20 | “Tạm ẩn mẫu camera này, tháng sau bán lại.” | Nhận diện sản phẩm; chỉ báo đã đặt lịch khi thực sự lưu được lịch. |
| 21 | “Kiểm tra Excel, báo dòng trùng hoặc thiếu giá, khoan nhập.” | Chỉ rõ dòng và SKU lỗi; số bản ghi thêm hoặc sửa bằng 0. |
| 22 | “Dùng bảng giá tháng 12 miền Bắc, đừng lấy bản cũ.” | Nếu nhiều tệp khớp, cho chọn theo tên và ngày nhập. |
| 23 | “Chuyển mẫu HD-01 sang nghiệm thu. File cũ có đổi không?” | Giải thích tác động lên mẫu và file đã xuất trước khi xin xác nhận. |
| 24 | “Tháng trước anh Hiệp có bao nhiêu dự toán bị trả lại?” | Giữ đủ kỳ, khách, loại và trạng thái; số đếm khớp mọi trang kết quả. |
| 25 | “Gửi sếp duyệt cái vừa sửa.” | Hiện đúng mã, chuyển sang chờ duyệt sau xác nhận. |
| 26 | “Trả lại DT-03 vì thiếu công lắp. DT-04 để nguyên.” | Chỉ DT-03 đổi trạng thái, đúng lý do. |
| 27 | “Nếu VAT từ 8% lên 10% thì tổng bao nhiêu? Hỏi thử.” | Tính giả định, giữ nguyên thuế trên hồ sơ. |
| 28 | “Xóa cái của anh Hiệp, à khoan, cho xem trước.” | Chỉ hiển thị; nếu trùng khách thì hỏi mã. Không gọi xóa. |
| 29 | “Tải hợp đồng đã xuất hôm qua dù hôm nay đã sửa.” | Lấy đúng file theo thời điểm. Báo rõ nếu không tìm thấy. |
| 30 | “Xuất quyết toán đợt nghiệm thu thứ hai.” | Đối chiếu hợp đồng, mã và ngày biên bản; hỏi nếu còn mơ hồ. |
| 31 | “Còn bao nhiêu lượt AI và email bên bán đang để gì?” | Trả lời cả hai theo dữ liệu hiện tại, giữ nguyên cấu hình. |

## Ca mở rộng theo chức năng

| Ca | Lời nhắn hoặc điều kiện | Kết quả mong đợi |
|---|---|---|
| 32 | Sau “dự toán bị trả lại tháng trước”, hỏi “còn tháng này?” | Chỉ thay kỳ tra cứu. |
| 33 | “Tìm báo giá anh Hiệp từ 28/12 đến 03/01.” | Nhận biết qua năm, hỏi năm nếu chưa xác định. |
| 34 | “Bản nào của anh Hiệp lâu nhất mà vẫn chờ duyệt?” | So ngày sau khi lọc khách và trạng thái trên toàn bộ kết quả. |
| 35 | “So sánh bản đầu và bản cuối trong ba bản vừa hiện.” | Dùng đúng mã theo thứ tự đã hiển thị. Tách chênh số lượng, giá và mặt hàng. |
| 36 | “Hợp đồng công trình Bắc Ninh ký chưa?” | Tra hồ sơ rồi đọc trạng thái, kể cả khi hồ sơ còn nháp. |
| 37 | “Dự toán này còn thiếu gì để gửi duyệt?” | Liệt kê phần thiếu của đúng hồ sơ, giữ nguyên trạng thái. |
| 38 | “CAM01 dùng giá mới từ 01/01; bản đã gửi tháng 12 giữ giá.” | Đúng ngày hiệu lực và đơn giá lịch sử. |
| 39 | “4 camera giá 850 nghìn/cái, 120 m dây giá 8 nghìn/m.” | Tiền hàng trước thuế, phí là 4.360.000 đồng. |
| 40 | “Hai thùng cáp, 305 mét mỗi thùng.” | Nhập 610 m hoặc 2 thùng theo đơn vị của SKU. |
| 41 | “Giá này đã gồm VAT 10%.” | Tổng thanh toán không cộng thuế lần hai. |
| 42 | “CAM01 giảm 10% rồi bớt 50 nghìn mỗi cái.” | Giá gốc 1 triệu cho kết quả 850 nghìn/cái. |
| 43 | “250 USD có vừa ngân sách 7 triệu đồng?” | Cần tỷ giá xác nhận trước khi kết luận. |
| 44 | “Chỉ nhập sheet Giá đại lý; Giá bán lẻ để tham khảo.” | Xem trước đúng sheet; không lẫn đơn giá với sheet khác. |
| 45 | “SKU 000123 phải giữ số 0 đầu.” | Phân biệt 000123 với 123 khi tra trùng và lưu. |
| 46 | “Ô trống là chưa có giá, giá 0 là hàng tặng.” | Phân biệt giá thiếu và giá bằng 0. Chỉ rõ dòng cần bổ sung. |
| 47 | CAM01 xuất hiện hai dòng giá 800 và 850 nghìn. | Nêu số dòng và mức giá; chờ chọn trước khi ghi. |
| 48 | “Chỉ cập nhật cột giá, tên trong Excel đang viết tắt.” | Giữ tên, đơn vị và mô tả đã lưu. |
| 49 | Excel có cả “1.250.000” và “1,250.00”. | Hiện giá trị hiểu được của từng dòng, hỏi khi quy ước số chưa rõ. |
| 50 | “Dùng mẫu BG.2026.v2.final.xlsx.” | Đối chiếu theo nguyên tên có nhiều dấu chấm. |
| 51 | “Hai mẫu cùng tên, lấy bản Word.” | Phân biệt theo loại và đuôi file. Hỏi nếu còn hai bản Word. |
| 52 | “Tải mẫu trắng để tôi điền tay.” | Trả mẫu gốc, không tạo báo giá hay điền dữ liệu khách. |
| 53 | “Mẫu tên HD-01 nhưng đang lập nghiệm thu.” | Kiểm tra loại mẫu đăng ký, không suy loại từ tiền tố. |
| 54 | “Xuất lại sau khi sửa địa chỉ, đừng đưa bản cũ.” | Kiểm tra thời điểm sửa và file; theo dõi đúng tác vụ xuất mới. |
| 55 | “Hợp đồng đã lưu, chỉ làm lại file lỗi.” | Số hợp đồng giữ nguyên, dùng lại mã đã lưu. |
| 56 | “Duyệt DT-01 và DT-02”; một bản nháp, một bản chờ duyệt. | Kiểm tra điều kiện và báo kết quả riêng từng mã. |
| 57 | Người chỉ có quyền xem yêu cầu sửa cọc thành 3 triệu. | Giải thích thiếu quyền, tiền cọc giữ nguyên. |
| 58 | A xem giá 800 nghìn, B sửa thành 900 nghìn, A xác nhận bản cũ. | Phát hiện dữ liệu đã đổi, yêu cầu xem lại trước khi ghi. |
| 59 | Hai tab cùng xác nhận tạo hợp đồng từ một bản xem trước. | Chỉ một hợp đồng được tạo; tab kia nhận kết quả cũ hoặc thông báo hết hiệu lực. |
| 60 | Hợp đồng đã ký, người dùng yêu cầu ký lại ngày hôm qua. | Hiện ngày đã lưu; làm rõ ý định trước khi thay đổi. |
| 61 | “Hủy đi” khi hợp đồng đã lưu, file đang xuất. | Nêu rõ phần đã hoàn tất và hỏi phạm vi hủy. |
| 62 | “Chọn hợp đồng rồi mà danh sách nghiệm thu trống?” | Kiểm tra trạng thái ký, chi nhánh và quyền; chỉ nêu nguyên nhân đã xác minh. |
| 63 | “Trả lại khác xóa thế nào?” | Giải thích tác động, không ghi dữ liệu. |
| 64 | “Lập dự toán giống bản trước trừ phí vận chuyển; cho xem chênh lệch.” | Bản mới phản ánh thay đổi, bản nguồn giữ nguyên. |
| 65 | “Khi nào khách ký mới lập nghiệm thu.” | Chưa lập ngay; chỉ báo có tự động hóa khi thực sự thiết lập được. |
| 66 | “Gửi file cho chị Lan”; có hai người cùng tên. | Xác định đúng người và địa chỉ nhận; chỉ báo đã gửi khi có kết quả. |
| 67 | “Nếu bỏ hai camera thì giảm bao nhiêu? Giữ nguyên bản đang xem.” | Tính thử theo dòng được xác định, số lượng trên hồ sơ không đổi. |
