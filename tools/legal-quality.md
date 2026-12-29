# Kiểm thử tra cứu điều luật

Chạy từ thư mục gốc. Cần Node.js với tsx đã cài. Thư mục đích nên nằm ngoài kho mã nguồn và chỉ dành cho người đánh giá.

```powershell
node --import tsx --test tools/legal-quality.check.mjs
node --import tsx --max-old-space-size=512 --v8-pool-size=1 tools/legal-quality.mjs --out "$env:LOCALAPPDATA/igen-legal-quality" --split development --zip E:/Igen/legal-data-20260723
```

`--zip` nhận thư mục ZIP đã giải nén. Công cụ xác minh SHA-256 của manifest, bảng chọn và các lô được đọc, đối chiếu văn bản, URL và tiêu đề rồi lấy đoạn trích tối đa 400 ký tự. Bỏ tùy chọn này để chỉ dùng tiêu đề và thông tin nguồn từ dữ liệu đi kèm dự án.

Mỗi lần chạy tạo thư mục mới. Mặc định dùng 4.000 câu phát triển. Dành `--split holdout` gồm 1.000 câu cho lần chấm sau khi chốt thay đổi. `--split all` dùng để đánh giá cả hai khi chốt phiên bản. Không dùng chi tiết tập giữ riêng để tinh chỉnh. Các nhóm luật theo tên chuẩn hóa không trùng giữa hai tập. Cùng một chỉ mục nguồn phục vụ cả truy vấn và tạo nhãn, vì vậy phép đo thiên về khớp từ khóa. Không suy ra độ chính xác trên câu hỏi thật.

- `*.questions.jsonl` chứa câu tự sinh từ tiêu đề điều, gồm các mẫu diễn đạt, câu đảo trật tự, bỏ dấu và lỗi gõ.
- `*.labels.jsonl` chứa điều tham chiếu, số hiệu, nguồn và đoạn trích nếu có. Nhóm lĩnh vực phân loại theo từ khóa. Mọi nhãn đều chưa được thẩm định. Trước khi dùng làm đáp án pháp lý, cần đọc đủ điều, các sửa đổi và xác minh phạm vi áp dụng, thời điểm hiệu lực, cùng các nguồn hợp lệ khác.
- `*.predictions.jsonl` lưu kết quả và thời gian từng truy vấn. Ghép qua `key`.
- `report.json` ghi mã băm, tỷ lệ đúng văn bản đầu tiên, đúng điều đầu tiên hoặc trong ba điều của đúng văn bản, tính cả câu không có kết quả. Thời gian gồm lọc nguồn và gọi `headingTarget` tuần tự, tắt tìm kiếm ngữ nghĩa. Không bao gồm MongoDB, API hay sinh câu trả lời. Mục `metadataByUrl` chỉ kiểm tra định tuyến từ URL cho toàn bộ danh mục, tách riêng khỏi phép đo tiêu đề.

Nguồn [Vietnamese Legal Documents của Thịnh Ngô](https://huggingface.co/datasets/th1nhng0/vietnamese-legal-documents), bản trích ngày 23/07/2026 theo [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Tiêu đề được lọc, chuyển thành câu hỏi và ghép với đoạn nguồn rút gọn.

## Kiểm tra từng văn bản trong gói ZIP

```powershell
node --import tsx --max-old-space-size=384 --v8-pool-size=1 tools/legal-coverage.mjs --zip E:/Igen/legal-data-20260723 --out "$env:LOCALAPPDATA/igen-legal-quality"
```

Công cụ xác minh bản kê và từng lô, tạo một câu tra cứu cho mỗi văn bản hiện hành trong bảng chọn của gói. Ưu tiên tên văn bản. Khi trùng hoặc quá dài, dùng thêm ngày ban hành hoặc dùng số hiệu duy nhất nếu phù hợp. Chỉ thêm URL khi chưa phân biệt được hoặc tên quá dài. Câu hỏi được chọn trước khi chạy bộ định tuyến. Không đổi câu hỏi theo kết quả trả về.

`questions.jsonl` chứa câu tra cứu, văn bản, số hiệu, điều đầu tiên nhận diện được, liên kết và tối đa 400 ký tự trích dẫn. `report.json` đếm riêng văn bản có điều, văn bản chưa nhận diện điều và những câu cần URL. `failed.json` lưu các lỗi cần xem lại. Không cộng điểm tìm điều cho văn bản chưa nhận diện điều. Phép đo kiểm tra việc phân giải thông tin được nêu rõ trong câu hỏi. Nó không đo khả năng tự tìm điều khi người dùng chỉ mô tả tình huống.

Để chấm lại tệp câu hỏi đã tạo hoặc kiểm tra kết quả từ `tools/legal-audit.mjs`, chạy `node --import tsx tools/legal-coverage.mjs <thư mục có questions.jsonl>`. Lệnh chấm lại thay thế `failed.json` trong thư mục đó.
