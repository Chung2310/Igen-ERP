// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import ZaloZbsTab from "./ZaloZbsTab";
import ZaloLeadSendDialog from "./ZaloLeadSendDialog";
import { zbsService } from "../../services/zbsService";
import { crmService } from "../../services/crmService";
import { countZbsRows, type ZbsBatch, type ZbsTemplate } from "../../../../../../shared/marketing-suite/zbs";
vi.mock("../../services/zbsService", () => ({ zbsService: { accounts: vi.fn(), templates: vi.fn(), sync: vi.fn(), draft: vi.fn(), confirm: vi.fn(), batches: vi.fn(), batch: vi.fn(), control: vi.fn(), reconcile: vi.fn(), deleteBatch: vi.fn(), saveMapping: vi.fn() } }));
vi.mock("../../services/crmService", () => ({ crmService: { getLeadPage: vi.fn() } }));
const template: ZbsTemplate = { templateId: "123", name: "Thông báo báo giá", status: "ENABLE", params: [], buttons: [], previewUrl: "", uidSupported: true, phoneSupported: true, priceUid: 200, pricePhone: 300, mapping: {} };
const batch: ZbsBatch = { id: "preview-1", name: "Đợt gửi", oaId: "123456", templateId: "123", templateName: template.name, method: "uid", status: "draft", test: false, development: false, createdAt: "2026-11-28T03:00:00.000Z", expiresAt: "2026-11-29T03:00:00.000Z", estimatedCost: 200,
  rows: [{ id: "r1", leadId: "lead-1", name: "Khách thử", recipient: "0012345", method: "uid", data: {}, status: "pending", reason: "", trackingId: "track1" }] };
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(zbsService.accounts).mockResolvedValue({ data: [{ oaId: "123456", name: "OA thử" }] });
  vi.mocked(zbsService.templates).mockResolvedValue({ data: [template] });
  vi.mocked(zbsService.sync).mockResolvedValue({ data: [template] });
  vi.mocked(zbsService.draft).mockResolvedValue({ data: batch });
  vi.mocked(zbsService.confirm).mockResolvedValue({ data: { ...batch, status: "queued" } });
  vi.mocked(zbsService.batches).mockResolvedValue({ data: [], hasMore: false });
  vi.mocked(crmService.getLeadPage).mockResolvedValue({ data: [{ id: "lead-1", customerName: "Khách thử", phone: "0912345678", zaloIdentity: { oaId: "123456", uid: "0012345" } } as never], total: 1, page: 1, limit: 50, totalPages: 1 });
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });
it("sends the selected Leads immediately after template selection, using their existing mapping", async () => {
  const param = { name: "ma", required: true, type: "STRING", minLength: 0, maxLength: 50, acceptNull: false };
  const first: ZbsTemplate = { ...template, params: [param], mapping: { ma: { source: "answer", key: "ma" } } };
  const second: ZbsTemplate = { ...first, templateId: "456", name: "Nhắc thanh toán", previewUrl: "https://account.zalo.cloud/znspreview/second", mapping: { ma: { source: "answer", key: "ma" } } };
  vi.mocked(zbsService.sync).mockResolvedValue({ data: [first, second] });
  vi.mocked(zbsService.draft).mockResolvedValue({ data: { ...batch, rows: [
    batch.rows[0], { ...batch.rows[0], id: "r2", leadId: "selected-2", name: "Khách đã lọc B", recipient: "0098765" },
  ] } });
  const close = vi.fn();
  render(<ZaloLeadSendDialog leadIds={["selected-1", "selected-2"]} leads={[
    { id: "selected-1", customerName: "Khách đã lọc A", phone: "0912345678", answers: { ma: "A-01" } },
    { id: "selected-2", customerName: "Khách đã lọc B", phone: "0987654321", answers: { ma: "B-02" } },
  ] as never} onClose={close} />);
  await screen.findByText("Gửi cho 2 khách đã chọn");
  await waitFor(() => expect(screen.getByRole("button", { name: "Chọn mẫu tin Zalo" }).hasAttribute("disabled")).toBe(false));
  fireEvent.click(screen.getByRole("button", { name: "Chọn mẫu tin Zalo" }));
  const templatePicker = await screen.findByRole("dialog", { name: "Chọn mẫu tin Zalo" });
  fireEvent.click(within(templatePicker).getByRole("button", { name: /Nhắc thanh toán/ }));
  expect(within(templatePicker).getByTitle("Bản xem trước mẫu Nhắc thanh toán").getAttribute("src")).toBe(second.previewUrl);
  fireEvent.click(within(templatePicker).getByRole("button", { name: "Chọn mẫu này" }));
  expect(screen.getAllByRole("dialog")).toHaveLength(1);
  expect(screen.getByTitle("Bản xem trước mẫu Nhắc thanh toán").getAttribute("src")).toBe(second.previewUrl);
  expect(screen.getByText("Khách đã lọc A · 0912345678")).toBeTruthy();
  expect(screen.getByText("Khách đã lọc B · 0987654321")).toBeTruthy();
  expect(screen.queryByRole("textbox", { name: "Tìm Lead nhận tin" })).toBeNull();
  expect(crmService.getLeadPage).not.toHaveBeenCalled();
  expect(screen.queryByText("Thiết lập nâng cao")).toBeNull();
  expect(screen.queryByRole("textbox", { name: "Giá trị cố định cho ma" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Gửi ngay" }));
  expect(zbsService.draft).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ leadIds: ["selected-1", "selected-2"], templateId: "456", method: "uid", test: false, mapping: second.mapping }));
  await waitFor(() => expect(zbsService.confirm).toHaveBeenCalledExactlyOnceWith("preview-1"));
  expect(screen.queryByRole("alertdialog", { name: "Xác nhận gửi mẫu Zalo" })).toBeNull();
  expect(screen.queryByRole("dialog", { name: "Xem trước tin nhắn" })).toBeNull();
});
it("sends from selected Leads with one click and defaults to UID", async () => {
  render(<ZaloZbsTab mode="lead-send" canManage initialLeadIds={["lead-1"]} onBackToLeads={() => {}} />);
  await screen.findByRole("button", { name: "Gửi ngay" });
  fireEvent.click(screen.getByRole("button", { name: "Gửi ngay" }));
  expect(zbsService.draft).toHaveBeenCalledWith(expect.objectContaining({ method: "uid", leadIds: ["lead-1"], test: false, development: false }));
  await waitFor(() => expect(zbsService.confirm).toHaveBeenCalledExactlyOnceWith("preview-1"));
  expect(screen.queryByRole("alertdialog", { name: "Xác nhận gửi mẫu Zalo" })).toBeNull();
  expect(screen.queryByRole("dialog", { name: "Xem trước tin nhắn" })).toBeNull();
});
it("stops without sending when any selected Lead is not eligible", async () => {
  vi.mocked(zbsService.draft).mockResolvedValue({ data: { ...batch, rows: [batch.rows[0], {
    ...batch.rows[0], id: "r2", leadId: "lead-2", status: "blocked", reason: "Lead chưa có UID Zalo",
  }] } });
  render(<ZaloZbsTab mode="lead-send" canManage initialLeadIds={["lead-1", "lead-2"]} onBackToLeads={() => {}} />);
  fireEvent.click(await screen.findByRole("button", { name: "Gửi ngay" }));
  expect(await screen.findByText("Chưa gửi. Kiểm tra lý do từng Lead bên dưới, bổ sung hồ sơ rồi gửi lại.")).toBeTruthy();
  expect(zbsService.confirm).not.toHaveBeenCalled();
  expect(screen.queryByRole("button", { name: "Gửi lại 1 tin" })).toBeNull();
});
it("keeps sending actions unavailable to read-only users", async () => {
  render(<ZaloZbsTab canManage={false} onBackToLeads={() => {}} />);
  fireEvent.click(await screen.findByRole("button", { name: `Xem chi tiết ${template.name}` }));
  await screen.findByRole("dialog", { name: template.name });
  expect(screen.queryByRole("button", { name: "Gửi thử mẫu" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Tạo đợt gửi" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Đồng bộ mẫu" })).toBeNull();
  expect(zbsService.sync).not.toHaveBeenCalled();
});
it("shows a recoverable no-OA state and inline provider errors", async () => {
  vi.mocked(zbsService.accounts).mockResolvedValue({ data: [] });
  const view = render(<ZaloZbsTab canManage onBackToLeads={() => {}} />);
  await screen.findByRole("link", { name: "Mở Kết nối mạng xã hội" });
  view.unmount();
  vi.mocked(zbsService.accounts).mockRejectedValue(new Error("Không thể kết nối"));
  render(<ZaloZbsTab canManage onBackToLeads={() => {}} />);
  expect((await screen.findByRole("alert")).textContent).toContain("Không thể kết nối");
});
it("auto-syncs templates and keeps sample sending in Lead management", async () => {
  vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
  const param = { name: "ma", required: true, type: "STRING", minLength: 0, maxLength: 50, acceptNull: false };
  const first: ZbsTemplate = { ...template, params: [param], mapping: { ma: { source: "constant", key: "MA-A" } } };
  const second: ZbsTemplate = { ...first, templateId: "456", name: "Nhắc thanh toán", mapping: { ma: { source: "constant", key: "MA-B" } } };
  const pending: ZbsTemplate = { ...first, templateId: "789", name: "Mẫu đang duyệt", status: "PENDING_REVIEW" };
  vi.mocked(zbsService.sync).mockResolvedValueOnce({ data: [first, second, pending] });
  render(<ZaloZbsTab canManage initialLeadIds={["lead-1"]} onBackToLeads={() => {}} />);
  await screen.findByRole("button", { name: "Xem chi tiết Nhắc thanh toán" });
  expect(zbsService.sync).toHaveBeenCalledWith("123456", false, expect.any(AbortSignal));
  expect(screen.queryByRole("button", { name: "Xem trước tin nhắn" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Xem chi tiết Mẫu đang duyệt" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Xem chi tiết Nhắc thanh toán" }));
  const detail = await screen.findByRole("dialog", { name: second.name });
  expect(within(detail).getByText("Zalo chưa cung cấp bản xem trước cho mẫu này.")).toBeTruthy();
  expect(within(detail).queryByRole("button", { name: "Gửi thử mẫu" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Xem trước tin nhắn" })).toBeNull();
  vi.mocked(zbsService.sync).mockResolvedValue({ data: [second, first, { ...first, templateId: "999", name: "Mẫu vừa được duyệt" }] });
  fireEvent(document, new Event("visibilitychange"));
  await screen.findByRole("button", { name: "Xem chi tiết Mẫu vừa được duyệt" });
  expect(screen.getByRole("dialog", { name: second.name })).toBeTruthy();
  expect(zbsService.draft).not.toHaveBeenCalled();
});
it("retains cached templates and shows the provider error if automatic refresh fails", async () => {
  vi.mocked(zbsService.sync).mockRejectedValue(new Error("Zalo tạm thời không phản hồi"));
  render(<ZaloZbsTab canManage onBackToLeads={() => {}} />);
  await screen.findByRole("button", { name: `Xem chi tiết ${template.name}` });
  expect(screen.getByRole("alert").textContent).toContain("Zalo tạm thời không phản hồi");
  expect(zbsService.draft).not.toHaveBeenCalled();
});
it("shows a discovered template error while keeping send actions in Lead management", async () => {
  vi.mocked(zbsService.sync).mockResolvedValueOnce({ data: [{ ...template, detailsError: "App chưa có quyền truy cập mẫu (mã -117).", uidSupported: false, phoneSupported: false }] });
  render(<ZaloZbsTab canManage onBackToLeads={() => {}} />);
  fireEvent.click(await screen.findByRole("button", { name: `Xem chi tiết ${template.name}` }));
  expect(screen.getByRole("alert").textContent).toContain("1 mẫu chưa tải được chi tiết");
  expect(screen.getByRole("alert").textContent).toContain("mã -117");
  expect(screen.queryByRole("button", { name: "Gửi thử mẫu" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Đóng" }));
  fireEvent.click(screen.getByRole("button", { name: "Đồng bộ mẫu" }));
  await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  fireEvent.click(screen.getByRole("button", { name: `Xem chi tiết ${template.name}` }));
  expect(screen.queryByRole("button", { name: "Gửi thử mẫu" })).toBeNull();
  expect(screen.queryByRole("alert")).toBeNull();
});
it("filters the compact table by name, ID and status and restores results after clearing filters", async () => {
  vi.mocked(zbsService.sync).mockResolvedValue({ data: [template, { ...template, templateId: "456", name: "Mẫu chờ kiểm duyệt", status: "PENDING_REVIEW" }] });
  render(<ZaloZbsTab canManage onBackToLeads={() => {}} />);
  await screen.findByRole("button", { name: `Xem chi tiết ${template.name}` });
  expect(screen.queryByRole("button", { name: "Xem chi tiết Mẫu chờ kiểm duyệt" })).toBeNull();
  fireEvent.change(screen.getByRole("textbox", { name: "Tìm mẫu tin" }), { target: { value: "456" } });
  expect(screen.getByText("Không có mẫu khớp bộ lọc")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Xóa bộ lọc mẫu" }));
  expect(screen.getByRole("button", { name: "Xem chi tiết Mẫu chờ kiểm duyệt" })).toBeTruthy();
  fireEvent.change(screen.getByRole("textbox", { name: "Tìm mẫu tin" }), { target: { value: "báo giá" } });
  expect(screen.getByRole("button", { name: `Xem chi tiết ${template.name}` })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Xem chi tiết Mẫu chờ kiểm duyệt" })).toBeNull();
});
it("opens the provider preview in a sandboxed detail dialog and closes it with Escape", async () => {
  const previewUrl = "https://account.zalo.solutions/znspreview/example";
  vi.mocked(zbsService.sync).mockResolvedValue({ data: [{ ...template, previewUrl }] });
  render(<ZaloZbsTab canManage onBackToLeads={() => {}} />);
  fireEvent.click(await screen.findByRole("button", { name: `Xem chi tiết ${template.name}` }));
  const dialog = await screen.findByRole("dialog", { name: template.name });
  const frame = within(dialog).getByTitle(`Bản xem trước mẫu ${template.name}`);
  expect(frame.getAttribute("src")).toBe(previewUrl);
  expect(frame.getAttribute("sandbox")).toBe("allow-scripts allow-same-origin");
  const previewLink = within(dialog).getByRole("link", { name: "Mở bản xem trước trên Zalo" });
  expect(previewLink.getAttribute("href")).toBe(previewUrl);
  expect(previewLink.getAttribute("target")).toBe("_blank");
  fireEvent.keyDown(dialog, { key: "Escape" });
  expect(screen.queryByRole("dialog", { name: template.name })).toBeNull();
});
it("does not embed or link an untrusted preview URL", async () => {
  vi.mocked(zbsService.sync).mockResolvedValue({ data: [{ ...template, previewUrl: "https://account.zalo.solutions.example.test/preview" }] });
  render(<ZaloZbsTab canManage onBackToLeads={() => {}} />);
  fireEvent.click(await screen.findByRole("button", { name: `Xem chi tiết ${template.name}` }));
  const dialog = await screen.findByRole("dialog", { name: template.name });
  expect(within(dialog).queryByTitle(`Bản xem trước mẫu ${template.name}`)).toBeNull();
  expect(within(dialog).queryByRole("link", { name: "Mở bản xem trước trên Zalo (tab mới)" })).toBeNull();
  expect(within(dialog).getByText("Zalo chưa cung cấp bản xem trước cho mẫu này.")).toBeTruthy();
});

it("keeps saved mappings automatic and shows only missing required customer values without overwriting other recipients", async () => {
  const param = { name: "code", required: true, type: "STRING", minLength: 0, maxLength: 50, acceptNull: false };
  const mapped: ZbsTemplate = { ...template, params: [param, { ...param, name: "amount", type: "NUMBER" }, { ...param, name: "nullable", acceptNull: true }, { ...param, name: "optional", required: false }], mapping: {
    code: { source: "answer", key: "ma" }, amount: { source: "lead", key: "value" }, nullable: { source: "constant", key: "" },
  } };
  vi.mocked(zbsService.sync).mockResolvedValue({ data: [mapped] });
  render(<ZaloLeadSendDialog leadIds={["a", "b"]} leads={[
    { id: "a", customerName: "Khách A", value: 0, answers: { ma: "A-001" }, intakeFields: [{ key: "ma", label: "Mã yêu cầu" }] },
    { id: "b", customerName: "Khách B", value: 0, answers: {}, intakeFields: [{ key: "ma", label: "Mã yêu cầu" }] },
  ] as never} onClose={() => {}} />);
  const send = await screen.findByRole("button", { name: "Gửi ngay" });
  expect(screen.getByText(/thiếu ở 1 khách/)).toBeTruthy();
  expect(screen.queryByText("Thiết lập nâng cao")).toBeNull();
  expect(screen.queryByRole("textbox", { name: "Tên lần gửi" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Nguồn code" })).toBeNull();
  const missing = within(screen.getByRole("region", { name: "Thông tin cần bổ sung" }));
  expect(missing.queryByText("Giá trị")).toBeNull();
  expect(missing.queryByText("nullable")).toBeNull();
  expect(missing.queryByText("optional")).toBeNull();
  expect(send).toHaveProperty("disabled", true);
  fireEvent.click(send);
  expect(zbsService.draft).not.toHaveBeenCalled();
  expect(zbsService.confirm).not.toHaveBeenCalled();
  expect(zbsService.saveMapping).not.toHaveBeenCalled();
  expect(crmService.getLeadPage).not.toHaveBeenCalled();
});
it("automatically maps template variables to Lead fields and collected answers without exposing advanced setup", async () => {
  const params = [
    { name: "ten", required: true, type: "STRING", minLength: 0, maxLength: 50, acceptNull: false },
    { name: "phone", required: true, type: "STRING", minLength: 0, maxLength: 50, acceptNull: false },
    { name: "ma_dat_lich", required: true, type: "STRING", minLength: 0, maxLength: 50, acceptNull: false },
  ];
  vi.mocked(zbsService.sync).mockResolvedValue({ data: [{ ...template, params, mapping: { ten: { source: "constant", key: "Giá trị cũ" } } }] });
  render(<ZaloLeadSendDialog leadIds={["a"]} leads={[{
    id: "a", customerName: "Khách A", phone: "0912345678", answers: { ma_dat_lich: "L-01" },
    intakeFields: [{ key: "ma_dat_lich", label: "Mã đặt lịch" }],
  }] as never} onClose={() => {}} />);
  const send = await screen.findByRole("button", { name: "Gửi ngay" });
  expect(screen.queryByText("Thiết lập nâng cao")).toBeNull();
  expect(screen.queryByRole("textbox", { name: "Tên lần gửi" })).toBeNull();
  fireEvent.click(send);
  await waitFor(() => expect(zbsService.draft).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
    name: `Gửi ${template.name}`, leadIds: ["a"], mapping: {
      ten: { source: "lead", key: "customerName" },
      phone: { source: "lead", key: "phone" },
      ma_dat_lich: { source: "answer", key: "ma_dat_lich" },
    }, development: false, test: false,
  })));
  await waitFor(() => expect(zbsService.confirm).toHaveBeenCalledExactlyOnceWith("preview-1"));
});
it("shows missing required Lead data without exposing mapping or constant-value controls", async () => {
  const param = { name: "ma", required: true, type: "STRING", minLength: 0, maxLength: 50, acceptNull: false };
  vi.mocked(zbsService.sync).mockResolvedValue({ data: [{ ...template, params: [param], mapping: {} }] });
  render(<ZaloLeadSendDialog leadIds={["a", "b"]} onClose={() => {}} />);
  const send = await screen.findByRole("button", { name: "Gửi ngay" });
  expect(screen.getByText(/Mã · thiếu ở 2 khách/)).toBeTruthy();
  expect(screen.queryByText("Thiết lập nâng cao")).toBeNull();
  expect(screen.queryByRole("textbox", { name: "Bổ sung Mã cho tất cả khách" })).toBeNull();
  expect(send).toHaveProperty("disabled", true);
  fireEvent.click(send);
  expect(zbsService.draft).not.toHaveBeenCalled();
  expect(zbsService.confirm).not.toHaveBeenCalled();
});

it("uses one sending history including drafts without a duplicate batches tab", async () => {
  vi.mocked(zbsService.batches).mockResolvedValue({ data: [{ ...batch, name: "Phiên nháp còn giữ", total: 1, delivered: 0 }], hasMore: false });
  render(<ZaloZbsTab canManage onBackToLeads={() => {}} />);
  expect(screen.queryByRole("button", { name: "Đợt gửi" })).toBeNull();
  fireEvent.click(await screen.findByRole("button", { name: "Lịch sử gửi" }));
  expect(await screen.findByRole("button", { name: "Phiên nháp còn giữ" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Xóa phiên Phiên nháp còn giữ" })).toHaveProperty("disabled", false);
});

it("keeps history concise and distinguishes accepted messages from delivery while preserving full guidance in details", async () => {
  const accepted = { ...batch, status: "completed" as const, rows: [{ ...batch.rows[0], status: "accepted" as const }] };
  const failed = { ...batch, id: "failed", name: "Phiên thất bại", status: "completed" as const, rows: [{ ...batch.rows[0], status: "failed" as const, reason: "Zalo từ chối yêu cầu (mã -127). Kiểm tra quyền OA, mẫu, dữ liệu, số dư và hạn mức." }] };
  vi.mocked(zbsService.batches).mockResolvedValue({ data: [accepted, failed].map(b => ({ ...b, total: 1, delivered: 0, counts: countZbsRows(b.rows), issues: b.rows.map(row => row.reason).filter(Boolean) })), hasMore: false });
  render(<ZaloZbsTab canManage onBackToLeads={() => {}} />);
  fireEvent.click(await screen.findByRole("button", { name: "Lịch sử gửi" }));
  const history = within(screen.getByRole("region", { name: "Danh sách đợt gửi" }));
  expect(await history.findByText("Chờ xác nhận giao")).toBeTruthy();
  expect(history.getByText("Thất bại")).toBeTruthy();
  expect(history.getAllByText("0/1 đã gửi")).toHaveLength(2);
  expect(history.queryByText(/\d+ lỗi/)).toBeNull();
  expect(history.getByText("Chỉ quản trị viên")).toBeTruthy();
  expect(history.queryByText("(-127)")).toBeNull();
  expect(history.queryByText(/Tin thử chỉ gửi được tới số điện thoại quản trị viên/)).toBeNull();
  expect(history.queryByText(/tin Zalo đã tiếp nhận, chờ xác nhận giao/)).toBeNull();
  expect(history.queryByText("Hoàn tất")).toBeNull();
  vi.mocked(zbsService.batch).mockResolvedValue({ data: failed });
  fireEvent.click(history.getByRole("button", { name: failed.name }));
  const detail = within(await screen.findByRole("dialog", { name: failed.name }));
  expect(detail.getAllByText(/Tin thử chỉ gửi được tới số điện thoại quản trị viên/).length).toBeGreaterThan(0);
  expect(detail.queryByText(/\(-127\)/)).toBeNull();
  expect(detail.queryByText(/\d+ tin thất bại/)).toBeNull();
});
it("hides provider codes and error counts in Zalo sending history", async () => {
  const failed = { ...batch, status: "completed" as const, rows: [{ ...batch.rows[0], status: "failed" as const, reason: "Zalo từ chối yêu cầu (mã -201). Kiểm tra mẫu gửi." }] };
  vi.mocked(zbsService.batches).mockResolvedValue({ data: [{ ...failed, total: 1, delivered: 0, counts: countZbsRows(failed.rows), issues: [failed.rows[0].reason] }], hasMore: false });
  vi.mocked(zbsService.batch).mockResolvedValue({ data: failed });
  render(<ZaloZbsTab canManage onBackToLeads={() => {}} />);
  fireEvent.click(await screen.findByRole("button", { name: "Lịch sử gửi" }));
  const history = within(screen.getByRole("region", { name: "Danh sách đợt gửi" }));
  expect(await history.findByText("0/1 đã gửi")).toBeTruthy();
  expect(history.getByText("Zalo từ chối yêu cầu")).toBeTruthy();
  expect(history.queryByText(/-201|\d+ lỗi/)).toBeNull();
  fireEvent.click(history.getByRole("button", { name: failed.name }));
  const detail = within(await screen.findByRole("dialog", { name: failed.name }));
  expect(detail.queryByText(/-201/)).toBeNull();
});
it("confirms deletion, preserves the session when cancelled, and refreshes history only after success", async () => {
  const completed = { ...batch, status: "completed" as const, total: 1, delivered: 1, counts: countZbsRows([{ status: "delivered" }]) };
  vi.mocked(zbsService.batches).mockResolvedValue({ data: [completed], hasMore: false });
  vi.mocked(zbsService.deleteBatch).mockImplementation(async () => { vi.mocked(zbsService.batches).mockResolvedValue({ data: [], hasMore: false }); return { success: true }; });
  render(<ZaloZbsTab canManage onBackToLeads={() => {}} />);
  fireEvent.click(await screen.findByRole("button", { name: "Lịch sử gửi" }));
  fireEvent.click(await screen.findByRole("button", { name: "Xóa phiên Đợt gửi" }));
  const dialog = await screen.findByRole("alertdialog", { name: "Xóa phiên gửi?" });
  expect(zbsService.deleteBatch).not.toHaveBeenCalled();
  fireEvent.click(within(dialog).getByRole("button", { name: "Hủy" }));
  expect(screen.getByRole("button", { name: "Xóa phiên Đợt gửi" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Xóa phiên Đợt gửi" }));
  fireEvent.click(within(screen.getByRole("alertdialog", { name: "Xóa phiên gửi?" })).getByRole("button", { name: "Xóa phiên" }));
  await waitFor(() => expect(zbsService.deleteBatch).toHaveBeenCalledExactlyOnceWith(batch.id));
  await waitFor(() => expect(screen.queryByRole("button", { name: "Xóa phiên Đợt gửi" })).toBeNull());
});
it("does not offer deletion to readers and disables deletion while a session is active", async () => {
  vi.mocked(zbsService.batches).mockResolvedValue({ data: [{ ...batch, status: "queued", total: 1, delivered: 0 }], hasMore: false });
  const view = render(<ZaloZbsTab canManage onBackToLeads={() => {}} />);
  fireEvent.click(await screen.findByRole("button", { name: "Lịch sử gửi" }));
  expect(await screen.findByRole("button", { name: "Xóa phiên Đợt gửi" })).toHaveProperty("disabled", true);
  view.unmount();
  render(<ZaloZbsTab canManage={false} onBackToLeads={() => {}} />);
  fireEvent.click(await screen.findByRole("button", { name: "Lịch sử gửi" }));
  await screen.findByText("0/1 đã gửi");
  expect(screen.queryByRole("button", { name: "Xóa phiên Đợt gửi" })).toBeNull();
});

it("summarizes partial and complete delivery truthfully without shortening accessible history names", async () => {
  const longName = "Phiên chăm sóc khách hàng theo lịch hẹn và xác nhận thông tin sau giao dịch tháng này";
  const partialRows = [{ ...batch.rows[0], status: "delivered" as const }, { ...batch.rows[0], id: "r2", status: "accepted" as const }];
  const allRows = [{ ...batch.rows[0], status: "read" as const }];
  vi.mocked(zbsService.batches).mockResolvedValue({ data: [
    { ...batch, name: longName, status: "completed", total: 2, delivered: 1, counts: countZbsRows(partialRows) },
    { ...batch, id: "all", name: "Giao thành công", status: "completed", total: 1, delivered: 1, counts: countZbsRows(allRows) },
  ], hasMore: false });
  vi.mocked(zbsService.batch).mockResolvedValue({ data: { ...batch, name: longName, status: "completed", rows: partialRows } });
  render(<ZaloZbsTab canManage onBackToLeads={() => {}} />);
  fireEvent.click(await screen.findByRole("button", { name: "Lịch sử gửi" }));
  const history = within(screen.getByRole("region", { name: "Danh sách đợt gửi" }));
  expect(await history.findByText("1/2 đã gửi")).toBeTruthy();
  expect(history.getByText("Chờ xác nhận giao")).toBeTruthy();
  expect(history.getByText("Đã gửi")).toBeTruthy();
  expect(history.getByText("1/1 đã gửi")).toBeTruthy();
  fireEvent.click(history.getByRole("button", { name: longName }));
  expect(await screen.findByRole("dialog", { name: longName })).toBeTruthy();
  expect(zbsService.batch).toHaveBeenCalledWith(batch.id);
});
