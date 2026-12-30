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

## Đối chiếu văn bản sửa đổi và câu hỏi đời thường

Chạy với bản ZIP đã giải nén và một thư mục kết quả riêng.

```powershell
$env:LEGAL_TEST_ARCHIVE = "E:/Igen/legal-data-20260723"
$out = Join-Path $env:LOCALAPPDATA "igen-legal-quality/audit"
node tools/legal-audit.mjs $env:LEGAL_TEST_ARCHIVE $out
node --import tsx tools/legal-gaps.mjs $out
node_modules/.bin/vitest.cmd run tools/legal-title-replay.test.ts
```

Trong `gaps.json`, kiểm tra `explicitReferences` để phân biệt số hiệu không tìm thấy với trường hợp chỉ tìm thấy nghị quyết cùng số. Trường `records` ghép tên luật trong tiêu đề sửa đổi với danh mục. Không khớp tên chỉ là dấu hiệu cần đối chiếu vì tiêu đề có thể ghi khác nhau hoặc bị cắt ngắn. Báo cáo dùng dữ liệu của ZIP ngày 23/07/2026, không bao gồm văn bản đồng bộ bổ sung trên máy chủ.

Mục `results` ghi từng câu tình huống, điều dự kiến, kết quả của hàm tìm tiêu đề và thời gian. Các nhãn do người viết bộ thử chọn, có thể có nguồn hợp lệ khác. Cần thẩm định nội dung và ngoại lệ trước khi dùng để chấm câu trả lời. Không cộng tỷ lệ của phép đo này với tỷ lệ câu tự sinh.

Bài thử tên luật dùng MongoDB tạm thời với phần trích Điều 1 của những luật có tên không trùng trong tập đã chọn. Ngày tra cứu cố định là 29/12/2026. Bài thử đối chiếu tên gốc, cách viết không dấu và yêu cầu tìm bản mới nhất. Văn bản quá ngày hết hiệu lực trong dữ liệu phải bị loại. Mỗi lượt chỉ đo đường tìm nguồn cục bộ. Bài thử tự bỏ qua khi chưa khai báo `LEGAL_TEST_ARCHIVE`.

Để đo riêng API tìm kiếm trên staging, cấp biến môi trường `LEGAL_STAGING_TOKEN` qua phiên kiểm thử và chạy `node tools/legal-situations.mjs`. Công cụ gửi tuần tự 18 câu hỏi trong `tools/legal-situations.json`, chỉ kiểm tra năm đoạn nguồn đầu. Nhãn là nguồn dự kiến để rà soát, chưa được thẩm định pháp lý. Không đưa mã truy cập vào tệp kết quả.

## Kiểm tra 10.000 câu hội thoại

```powershell
node --import tsx --test tools/legal-conversation.check.mjs
node --import tsx --max-old-space-size=512 --v8-pool-size=1 tools/legal-conversation.mjs --out "$env:LOCALAPPDATA/igen-legal-quality" --split development
```

Bộ câu lấy 2.000 chủ đề từ tập 5.000 câu trên, ưu tiên tiêu đề có thể đảo cách diễn đạt. Mỗi chủ đề tạo năm biến thể bằng mẫu tiếng Việt. Chúng có tương quan và không đại diện cho 10.000 tình huống thực tế độc lập. Tập phát triển có 1.600 chủ đề, tập giữ riêng có 400 chủ đề. Các nhóm văn bản được giữ nguyên giữa hai đợt kiểm thử. Chọn `--split holdout` để chấm phần giữ riêng hoặc `--split all` khi chốt so sánh.

- Câu kể chuyện có thêm bối cảnh. Báo cáo phân biệt câu tự động đảo ý và câu vẫn giữ cụm từ chính của tiêu đề.
- Câu không dấu và câu lỗi gõ dùng mẫu riêng. Câu nhiều lượt ghi cả hai tin nhắn và chuỗi ghép để chấm tra cứu khi có ngữ cảnh. Phép đo không kiểm tra khả năng lưu phiên của ứng dụng.
- Mỗi câu thiếu thông tin nêu chủ đề và hỏi về xử phạt khi chưa mô tả hành vi. Nhãn dự kiến là hỏi lại. Báo cáo đếm riêng số lượt có hoặc không có gợi ý văn bản và số lượt hàm `clarificationFor` chủ động hỏi lại trước khi tìm nguồn (`askedBeforeRetrieval`). Phép đo chưa đánh giá được các câu hỏi lại do mô hình tạo sau khi tìm nguồn, vì vậy `clarificationAccuracy` là `null`.
- 8.000 lượt còn lại được chấm theo văn bản và điều tham chiếu. Chỉ chạy `naturalTarget` trên tập ứng viên QH của bản trích và `headingTarget` cục bộ. Không gọi dịch vụ vector, API, MongoDB hoặc mô hình sinh. Chưa có luật sư thẩm định nhãn. Không suy ra chất lượng trả lời cuối cùng từ phép đo này.

Khi so sánh hai phiên bản cần xác nhận `questionsHash` và `labelsHash` giống nhau cho từng tập. Chỉ dùng số tổng hợp của tập giữ riêng trong quá trình phát triển.


## Tra cứu tình huống chuyên ngành

Tạo lại chỉ mục sau khi giải nén bản trích ngày 23/07/2026 bằng lệnh `node --import tsx tools/legal-article-index.mjs <thu-muc-chua-manifest>`. Chạy từ thư mục gốc dự án. Công cụ đối chiếu SHA-256 của manifest, danh sách lựa chọn và các tệp dữ liệu được dùng. Nguồn là [Vietnamese Legal Documents của Thịnh Ngô](https://huggingface.co/datasets/th1nhng0/vietnamese-legal-documents), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

Chỉ mục lưu các cặp từ đã chuẩn hóa và vị trí điều trong danh sách tiêu đề. Máy chủ bỏ qua chỉ mục nếu danh sách tiêu đề đổi. Điểm xếp hạng ưu tiên cụm từ ít gặp, các cặp liên tiếp và cụm trùng tiêu đề. Truy vấn ngắn dưới 14 từ hoặc dài trên 100 từ dùng luồng tiêu đề cũ. Khi hai luật có điểm sát nhau, hệ thống giữ cách chọn theo tiêu đề. Kết quả phải lấy từ các đoạn nguồn trong kho theo bộ lọc đang áp dụng.

Chạy `node_modules/.bin/vitest run server/modules/legal-reference/services/legal-cross-domain.test.ts` để kiểm tra chọn nguồn. Kết quả đo khả năng tìm đúng văn bản và điều trong bản trích. Cần đánh giá riêng độ chính xác của câu trả lời sinh ra và hiệu lực tại ngày áp dụng.
