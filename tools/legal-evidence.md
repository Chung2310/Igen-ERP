# Kiểm tra chỉ mục nguồn Pháp luật

Dùng Node.js 22 trở lên trong thư mục gốc dự án. Giải nén bộ dữ liệu ngày 23/07/2026 vào thư mục riêng, giữ nguyên manifest, selection.jsonl và rag. Hai lệnh sau kiểm tra SHA-256 trước khi ghi các tệp chỉ mục trong server/assets/legal.

```sh
node tools/legal-relationship-index.mjs <thu-muc-da-giai-nen>
node --import tsx tools/legal-domain-index.mjs <thu-muc-da-giai-nen>
```

Chạy lại lệnh thứ hai khi đổi quy tắc lĩnh vực. Kiểm tra cả hai tệp nén cùng code trước khi triển khai. Khi thay đổi bộ dữ liệu cần cập nhật riêng mã kiểm tra và số lượng kỳ vọng.

## Giới hạn sử dụng

- Nhãn lĩnh vực gợi ý giúp xếp hạng và lọc danh mục. Trường lĩnh vực gốc và bộ lọc nguồn chính thức vẫn giữ nguyên. Khi tiêu đề và nhãn gốc không đủ, chỉ gợi ý từ tối đa 24 đoạn đầu, mỗi đoạn tối đa 400 ký tự. Chủ đề cần xuất hiện ở ít nhất hai điều riêng biệt. Nếu quá ba chủ đề cùng đạt điều kiện, để lại cho người rà soát.
- Chỉ mục quan hệ giữ mã văn bản, loại liên kết, số điều và dấu hiệu cần đối chiếu. Số liên kết đếm theo dòng gốc, có thể gồm hai chiều. Một đề cập trong lệnh sửa đổi có thể chỉ là dẫn chiếu. Không có đề cập cũng chưa chứng minh điều đó còn hiệu lực.
- Chi tiết rà soát trong Superadmin trả về suggestedDomains và articleReview cho văn bản hết hiệu lực một phần. approved chỉ dành cho điều thuộc phạm vi đã công bố của bản ghi. check_change đánh dấu nơi cần ưu tiên đối chiếu, pending cần xác minh, unknown thiếu dữ liệu chỉ mục. Đối chiếu điều gốc, văn bản thay đổi, ngày áp dụng và phạm vi trước khi duyệt.
- Liên kết từ ảnh chụp dữ liệu chỉ dùng tìm ứng viên. Truy vấn Hỏi đáp vẫn kiểm tra ngày, phạm vi và trạng thái công bố. Sau khi triển khai, lần lập lại chỉ mục điều trên Superadmin sẽ tính cả ứng viên liên kết mới. Không cần tải lại ZIP cho hai tệp chỉ mục có sẵn.

## Kiểm thử ngoại tuyến

```sh
node --import tsx tools/legal-title-coverage.mjs
node --import tsx tools/legal-retrieval-check.mjs
```

Có thể truyền đường dẫn JSON đầu ra cho lệnh thứ hai để lưu danh sách gợi ý và từng câu kiểm thử. Bài kiểm tra dùng sáu cách hỏi trên cùng 1.200 tiêu đề điều, giữ nguyên cụm từ chủ đề. Hai mẫu ban đầu có quy tắc nhận diện riêng. Bốn mẫu bổ sung được báo cáo riêng, gồm ba cách diễn đạt khác và một truy vấn chỉ có tên chủ đề. Mỗi nhóm so sánh kết quả đứng đầu với mốc develop 8381e755 và ghi thêm kết quả trong ba vị trí đầu. Đây là phép đo định tuyến trên chỉ mục, không đánh giá câu trả lời sinh bởi AI, độ đầy đủ của sửa đổi hay độ chính xác của nhãn suy luận.

Danh mục, tra cứu và Hỏi đáp dùng chung bộ lọc lĩnh vực theo nhãn gốc hoặc gợi ý. Khi người dùng nhập có dấu, hệ thống giữ dấu để phân biệt các từ như “thuế” và “thuê”. Hai mã của cùng một văn bản được gộp khi xác định đích sửa đổi. Phạm vi điều được duyệt vẫn kiểm tra riêng theo từng bản ghi. Cần lập lại chỉ mục điều sau triển khai để bổ sung những liên kết mà lần lập trước đã bỏ sót.
