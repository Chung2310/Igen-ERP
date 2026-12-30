# Nhận dạng hợp đồng tiếng Việt

Trình duyệt chỉ tải công cụ khi người dùng chọn ảnh. Các tệp được phục vụ cùng miền ERP để xử lý ảnh trên thiết bị.

| Gói npm | Phiên bản | Tệp gốc |
| --- | --- | --- |
| tesseract.js | 6.0.1 | dist/tesseract.min.js, dist/worker.min.js và hai tệp LICENSE.txt tương ứng |
| tesseract.js-core | 6.1.2 | tesseract-core-lstm.wasm.js |
| @tesseract.js-data/vie | 1.0.0 | 4.0.0_best_int/vie.traineddata.gz |

Tesseract.js và Tesseract.js Core dùng Apache 2.0 (LICENSE.md). Gói dữ liệu tiếng Việt khai báo MIT. Dữ liệu nhận dạng gốc từ dự án Tesseract dùng Apache 2.0.
Khi nâng cấp, sao chép các tệp nguyên bản từ đúng phiên bản và kiểm tra lại tính năng Dùng ảnh mẫu.
