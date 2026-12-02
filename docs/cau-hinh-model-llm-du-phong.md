# Model LLM chính và dự phòng

Chính sách tại `shared/llm-model.ts`:

- Chính: `openai/gpt-6-luna`.
- Dự phòng: `anthropic/claude-haiku-5.5`.
- Tạo ảnh, video và giọng nói giữ model riêng.

Các client dùng OpenRouter cho text ERP và Marketing/Chat Message đều theo chính sách này. Các tên model cũ do caller hoặc env truyền vào không thay đổi cặp model đã duyệt. Chat Message giữ API key riêng, kể cả khi dùng dự phòng. Marketing ghi nhận usage theo model thực sự được gọi. `.env` hiện chọn Codex CLI cho bước lập kế hoạch/chọn action và tổng hợp phân tích của trợ lý; model của CLI chưa được pin.

## Model theo chức năng

| Chức năng | Model |
| --- | --- |
| Trợ lý ERP: hỏi đáp, tài liệu/tệp, ghi nhớ, viết lại, mindmap, biểu đồ, slide | `openai/gpt-6-luna`; `anthropic/claude-haiku-5.5` |
| Trợ lý ERP: chọn action, tổng hợp phân tích | Codex CLI (model chưa xác định) |
| Quản lý học viên, Gym | `openai/gpt-6-luna`; `anthropic/claude-haiku-5.5` |
| Tra cứu pháp luật | `openai/gpt-6-luna`; `anthropic/claude-haiku-5.5` |
| Báo giá: đọc tệp, phân tích và tạo chứng từ | `openai/gpt-6-luna` |
| Marketing: nội dung, chiến dịch, nghiên cứu, kho tri thức, trả lời chat và phân tích | `openai/gpt-6-luna`; `anthropic/claude-haiku-5.5` |
| Tạo ảnh Campaign | `google/gemini-3.1-flash-image` |
| Tạo ảnh Gemini Flash không kèm ảnh tham chiếu | `google/gemini-3.1-flash-lite-image` |
| Chỉnh sửa ảnh AI Studio | `google/gemini-3.1-flash-lite-image` |
| Tạo ảnh Gemini Pro | `google/gemini-3-pro-image` |
| Chỉnh sửa ảnh Campaign có tham chiếu | `google/gemini-3.1-flash-image` |
| Tạo ảnh trong Trợ lý | `meta/muse-image` |
| Tạo ảnh Recraft | `recraft/recraft-v4.1-flash` |
| Ảnh dự phòng | `qwen/qwen3.6-flash` |
| Chỉnh ảnh nền trong suốt | `openai/gpt-image-2.6-flare` |
| Tạo video AI Studio | Gemini Omni 1.2 Flash (`google/gemini-omni-1.2-flash`) |
| Tạo video Marketing | `google/veo-3.1-fast`; `bytedance/seedance-2.0` |
| Kiến trúc: lên mặt bằng, phân tích bản vẽ | `openai/gpt-6-luna` |
| Kiến trúc: dựng ảnh | `google/gemini-3.1-flash-image` |
| Kiến trúc: dựng video | `google/veo-3.1` |
| Caption: chuyển giọng nói thành văn bản | `openai/whisper-large-v3` |
| Caption: phân tích ngữ cảnh | `openai/gpt-6-luna`; `anthropic/claude-haiku-5.5` |
| Trợ lý: đọc câu trả lời | Vbee TTS; `elevenlabs/eleven-flash-v2.5` |
| Marketing: tạo giọng đọc | `eleven_v3`; `eleven_turbo_v2_5`; `eleven_flash_v2_5`; `eleven_multilingual_v2` |

Khi Luna gặp lỗi khả dụng (404, 408, 429, 500, 502, 503, 504, lỗi mạng hoặc timeout còn thời gian), thử Haiku tối đa một lượt; không lặp lại chuỗi hai model. Lượt chính ưu tiên failover thay vì chờ nhiều retry cùng model. Giữ nguyên messages, schema, output cap, phạm vi và xác nhận. Không chuyển sang FreeLLM hay catalog rộng hơn.

Không fallback với sai request, sai key, hết credit hoặc lỗi quyền (400, 401, 402, 403). Trường hợp OpenRouter báo in-flight budget 402 vẫn giữ cơ chế retry có Retry-After của client ERP, không đổi model để vượt ngân sách. Hủy thao tác hoặc hết deadline tổng thì dừng, không bắt đầu Haiku. Caller có `allowFallback:false` vẫn được tôn trọng.

Luồng generateText của Marketing chỉ tự phục hồi riêng khi provider đã trả thành công nhưng JSON không hợp lệ; dùng Haiku một lượt và không khởi động lại chuỗi đã thất bại. Request có ảnh tôn trọng `allowImageFallback:false`.

Kiểm chứng offline: bộ `server/assistant/testing/llm-model-migration/vitest.config.mjs` gồm test model, fallback, giữ key riêng, JSON/schema, dừng chuỗi và hủy. Không gọi AI thật trong đợt đổi chính sách này; trần chi phí kiểm thử cũ không được reset.
