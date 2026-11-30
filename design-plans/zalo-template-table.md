# Duyệt mẫu Zalo bằng bảng gọn và hộp thoại chi tiết

Written against: cdee570327021baceb7b3acd634d69242f31cca3, cùng bản sửa đồng bộ đang làm ngày 30/11/2026.

Status: Người dùng đã chọn bảng gọn + bấm xem chi tiết. Đã thực hiện và xác minh bằng 33 Vitest, typecheck, production build, browser 390/768/1440px, light/dark, mở/đóng bằng bàn phím, empty/error/partial và preview công khai thật từ tài liệu Zalo. Chưa xác minh trực tiếp OA trên prod vì database local đang cấu hình không có kết nối OA.

## Design language
- Audited surface: CRM → Zalo ZBS → Mẫu tin; `src/modules/marketing-suite/message/pages/CRMTab.tsx` renders `ZaloZbsTab`.
- Design sources: `DESIGN.md`, `src/index.css`, các component chung được import trực tiếp trong `ZaloZbsTab.tsx`.
- Documented decisions: tiếng Việt, token ngữ nghĩa, `HrPageTitle`, `TableFilterToolbar`, `StyledSelect`, `ErpTableHead`, `ErpRefreshButton`, `primaryCreateButtonClass`.
- Governing owners and consumers: `ZaloZbsTab.tsx` sở hữu chọn mẫu/soạn tin; API `zbsService` cung cấp dữ liệu; `ErpModal native` sở hữu hộp thoại, Escape và focus.
- Explicit exceptions: None documented.

## Findings
| # | Problem | Evidence | Proposed change | Scope | Confidence |
| --- | --- | --- | --- | --- | --- |
| 1 | Danh sách mẫu nằm sau một dropdown và thông tin chi tiết chen trực tiếp vào trang, không phù hợp cách duyệt mẫu người dùng đã chọn. | Ảnh người dùng cung cấp cho thấy ô chọn mẫu trải gần hết chiều ngang và vùng trống lớn. `ZaloZbsTab.tsx` dùng `StyledSelect` cho `visibleTemplates`, rồi render chi tiết ngay bên dưới. Người dùng đã chọn rõ “Bảng gọn + bấm xem chi tiết”. | Thay ô chọn mẫu bằng bảng gọn; mở chi tiết trong `ErpModal native` khi bấm tên mẫu. | Tab Mẫu tin trong CRM, gồm entry từ Lead. | Cao |

## Improve first
Thực hiện finding 1 trong đúng tab Mẫu tin; các tab đợt gửi/lịch sử tiếp tục dùng luồng hiện tại.

## Evidence chain
- Surface: ảnh `codex-clipboard-f56e86c2-490f-4285-bf89-3b8f322fb303.png` do người dùng cung cấp; `ZaloZbsTab.tsx`.
- Problem: không có bảng để duyệt mẫu, các bộ lọc xếp nhiều hàng trước vùng nội dung.
- Design evidence: người dùng chọn bảng + hộp thoại; DESIGN.md yêu cầu dùng component chung, token theme, tiêu đề nghiệp vụ 18px.
- Owner: `src/modules/marketing-suite/message/components/zbs/ZaloZbsTab.tsx`.
- Scope: component trên và Vitest tương ứng, fixture `tools/zbs-web-qa` nếu cần.
- Uncertainty: Zalo có thể chặn nhúng trang preview; luôn có liên kết mở preview chính thức, không giả lập nội dung template.

## Design decision
Dùng bảng để xem nhanh nhiều mẫu, hộp thoại cho thông tin từng mẫu, toolbar chung cho OA/tìm kiếm/trạng thái/đồng bộ. Không tạo ngôn ngữ màu hoặc bộ component mới.

## Reuse
- `TableFilterToolbar`, `StyledSelect`, `ErpTableHead`, `ErpRefreshButton`, `HrPageTitle`, `ErpModal native`, `primaryCreateButtonClass` và `crmFormStyles` đã có.
- Exemplar: toolbar/bảng `src/modules/marketing-suite/message/components/crm/LeadTable.tsx`; hộp thoại xem trước đợt gửi đang có trong `ZaloZbsTab.tsx`.

## Changes
1. `ZaloZbsTab.tsx`: gom toolbar OA, tìm tên/mã mẫu, trạng thái, đếm mẫu và nút Đồng bộ. Bỏ helper lặp; báo rõ loading, lỗi, không có mẫu và không khớp bộ lọc.
2. Bảng cột tên/mã mẫu, trạng thái, UID, SĐT, cập nhật; có nút mở chi tiết bằng bàn phím. Mobile cho cuộn ngang trong vùng có tên truy cập.
3. Hộp thoại chi tiết: tên/mã, trạng thái, đơn giá, biến dữ liệu, CTA, preview từ `previewUrl` nếu có. Chỉ dùng URL HTTPS chính thức đã được backend lọc. Nếu nhúng, iframe có title, sandbox phù hợp và luôn có liên kết mở ngoài; không có URL thì nói rõ chưa có bản xem trước.
4. Đặt Gửi thử/Tạo đợt gửi trong hộp thoại; khi chọn thì đóng chi tiết và mở phần soạn hiện có. Giữ entry từ Lead, chọn mẫu đang soạn, mapping riêng từng mẫu, xác nhận trước gửi và không gửi tự động.
5. Giữ cảnh báo đồng bộ một phần từ `detailsError`. Mẫu lỗi chi tiết không được gửi; thử lại đồng bộ thành công phải xóa cảnh báo và khôi phục thao tác phù hợp.

## Scope
- Inherit: CRM tab Zalo, entry từ Lead và gửi thử.
- Verify: quyền chỉ đọc, auto-sync, đổi OA, giữ mapping đang sửa, modal xác nhận.
- Exclude: cấu hình App, env, backend sender/worker, các tab lịch sử/đợt gửi và các phân hệ khác.

## Validation
- Product: bảng hiển thị nhiều mẫu, lọc/tìm, mở chi tiết đúng mẫu, gửi theo mẫu đã chọn; trường hợp partial vẫn nhìn thấy mẫu và không gửi được mẫu lỗi.
- Interface: 390/768/1440px, light/dark, loading/empty/error/disabled, mở/đóng bằng bàn phím và trả focus; nhiều tên dài.
- System: review baseline-ui và fixing-accessibility; không thêm palette màu mới hoặc component nút/select/modal riêng.
- Repository: Vitest UI liên quan; `npm run typecheck`; `npm run build`.

## Stop conditions
- Không thể lấy preview thật: hiển thị liên kết và trạng thái chưa có preview, không bịa nội dung.
- Cần thay đổi behavior gửi/phân quyền: báo lại root; không sửa ngoài phạm vi UI được giao.

## Design documentation
Không cần thay đổi DESIGN.md cho bố cục riêng của tab này.
