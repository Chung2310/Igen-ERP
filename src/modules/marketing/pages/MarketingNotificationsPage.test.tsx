// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { NotificationComposer } from "./MarketingNotificationsPage";
import { broadcastApi, type Broadcast } from "../api/broadcast.api";

const draft: Broadcast = { _id: "batch1", source: "retail", title: "Chào {ten}", content: "Xin chào {ten}", createdAt: "2026-12-18T03:00:00.000Z", status: "draft", recipients: [
  { name: "An", email: "an@example.com", subject: "Chào An", text: "Xin chào An", status: "queued" },
  { name: "Bình", email: "", subject: "Chào Bình", text: "Xin chào Bình", status: "skipped", error: "Thiếu email." },
] };
beforeEach(() => {
  vi.spyOn(broadcastApi, "audience").mockResolvedValue({ total: 2, sendable: 1, skipped: 1 });
  vi.spyOn(broadcastApi, "list").mockResolvedValue([]);
  vi.spyOn(broadcastApi, "legacy").mockResolvedValue([]);
  vi.spyOn(broadcastApi, "preview").mockResolvedValue(draft);
  vi.spyOn(broadcastApi, "send").mockResolvedValue({ ...draft, status: "queued" });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });
const setup = () => {
  render(<NotificationComposer source="retail" branchId="b1" canManage />);
  fireEvent.change(screen.getByLabelText("Tiêu đề"), { target: { value: "Chào {ten}" } });
  fireEvent.change(screen.getByLabelText("Nội dung"), { target: { value: "Xin chào {ten}" } });
};
test("opens confirmation directly from Send after validating the recipient snapshot", async () => {
  setup();
  expect(screen.queryByRole("button", { name: "Xem trước người nhận" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Gửi thông báo" }));
  await screen.findByRole("alertdialog");
  expect(broadcastApi.preview).toHaveBeenCalledWith("retail", "b1", expect.objectContaining({ group: "all" }));
  expect(broadcastApi.send).not.toHaveBeenCalled();
  expect(screen.getByText("2 hồ sơ · 1 email sẽ gửi · 1 bỏ qua")).toBeTruthy();
  expect(broadcastApi.send).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Xác nhận gửi" }));
  await screen.findByText(/Đã tiếp nhận đợt gửi/);
  expect(broadcastApi.send).toHaveBeenCalledWith("retail", "b1", "batch1");
});
test("preserves the same batch after a network error so confirmation retry does not create another", async () => {
  vi.mocked(broadcastApi.send).mockRejectedValueOnce(new Error("Mất kết nối"));
  setup(); fireEvent.click(screen.getByRole("button", { name: "Gửi thông báo" }));
  await screen.findByRole("alertdialog");
  fireEvent.click(screen.getByRole("button", { name: "Xác nhận gửi" }));
  await waitFor(() => expect(screen.getAllByText("Mất kết nối").length).toBeGreaterThan(0));
  fireEvent.click(screen.getByRole("button", { name: "Xác nhận gửi" }));
  await screen.findByText(/Đã tiếp nhận đợt gửi/);
  expect(broadcastApi.preview).toHaveBeenCalledTimes(1);
  expect(vi.mocked(broadcastApi.send).mock.calls).toEqual([["retail", "b1", "batch1"], ["retail", "b1", "batch1"]]);
});
test("invalidates the preview when the content changes", async () => {
  setup(); fireEvent.click(screen.getByRole("button", { name: "Gửi thông báo" })); await screen.findByRole("alertdialog");
  fireEvent.click(screen.getByRole("button", { name: "Hủy" }));
  fireEvent.change(screen.getByLabelText("Nội dung"), { target: { value: "Nội dung khác" } });
  expect(screen.queryByText("Xin chào An")).toBeNull();
  expect(broadcastApi.send).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Gửi thông báo" }));
  await screen.findByRole("alertdialog");
  expect(broadcastApi.preview).toHaveBeenLastCalledWith("retail", "b1", expect.objectContaining({ content: "Nội dung khác" }));
});

test("does not send or open confirmation when recipient validation fails", async () => {
  vi.mocked(broadcastApi.preview).mockRejectedValue(new Error("Không có email hợp lệ."));
  setup(); fireEvent.click(screen.getByRole("button", { name: "Gửi thông báo" }));
  await screen.findByText("Không có email hợp lệ.");
  expect(screen.queryByRole("alertdialog")).toBeNull();
  expect(broadcastApi.send).not.toHaveBeenCalled();
});
test("keeps SMTP failures visible in history and hides compose for read-only users", async () => {
  vi.mocked(broadcastApi.list).mockResolvedValue([{ ...draft, status: "completed", recipients: [{ ...draft.recipients[0], status: "failed", error: "SMTP lỗi" }] }]);
  render(<NotificationComposer source="retail" branchId="b1" canManage={false} />);
  await screen.findByText(/0 đã gửi · 1 lỗi/);
  expect(screen.queryByLabelText("Tiêu đề")).toBeNull();
  expect(screen.getByText(/Gửi lỗi: SMTP lỗi/)).toBeTruthy();
});

test("inserts variables at the cursor and sends the selected audience group to preview", async () => {
  render(<NotificationComposer source="worker" branchId="b1" canManage />);
  fireEvent.click(screen.getByRole("button", { name: "Lịch ca làm" }));
  const content = screen.getByLabelText("Nội dung") as HTMLTextAreaElement;
  content.setSelectionRange(0, 0);
  fireEvent.click(screen.getByRole("button", { name: /\{loai\}/ }));
  expect(content.value.startsWith("{loai}")).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Đối tượng nhận" }));
  fireEvent.click(screen.getByRole("option", { name: "Lao động thời vụ" }));
  fireEvent.click(screen.getByRole("button", { name: "Gửi thông báo" }));
  await waitFor(() => expect(broadcastApi.preview).toHaveBeenCalledWith("worker", "b1", expect.objectContaining({ group: "seasonal", content: expect.stringContaining("{loai}") })));
});

test("the tuition reminder selects only students with outstanding fees", async () => {
  render(<NotificationComposer source="student" branchId="b1" canManage />);
  fireEvent.click(screen.getByRole("button", { name: "Nhắc phí" }));
  expect(screen.getByRole("button", { name: "Đối tượng nhận" }).textContent).toContain("Học viên còn nợ học phí");
  expect((screen.getByLabelText("Nội dung") as HTMLTextAreaElement).value).toContain("{sotien}");
  fireEvent.click(screen.getByRole("button", { name: "Gửi thông báo" }));
  await waitFor(() => expect(broadcastApi.preview).toHaveBeenCalledWith("student", "b1", expect.objectContaining({ group: "debt" })));
});

test.each(["Cảm ơn sau hóa đơn", "Chúc mừng sinh nhật", "Lễ Tết", "Nhắc khách cũ"])("uses the retail %s template without unsupported automation variables", async label => {
  render(<NotificationComposer source="retail" branchId="b1" canManage />);
  fireEvent.click(screen.getByRole("button", { name: label }));
  const content = (screen.getByLabelText("Nội dung") as HTMLTextAreaElement).value;
  expect(content).toContain("{ten}");
  expect(content).not.toContain("{{");
  fireEvent.click(screen.getByRole("button", { name: "Gửi thông báo" }));
  await waitFor(() => expect(broadcastApi.preview).toHaveBeenCalledWith("retail", "b1", expect.objectContaining({ content, sendAt: null })));
});

test("confirms the Vietnam schedule, persists it and invalidates it when the time changes", async () => {
  vi.mocked(broadcastApi.preview).mockImplementation(async (_source, _branch, input) => ({ ...draft, sendAt: input.sendAt }));
  setup();
  fireEvent.click(screen.getByLabelText("Hẹn giờ gửi"));
  const day = screen.getByLabelText("Ngày gửi");
  fireEvent.change(day, { target: { value: "02/01/2090" } }); fireEvent.blur(day);
  fireEvent.change(screen.getByLabelText("Giờ gửi"), { target: { value: "09:30" } });
  fireEvent.click(screen.getByRole("button", { name: "Hẹn gửi thông báo" }));
  await screen.findByRole("alertdialog");
  expect(broadcastApi.preview).toHaveBeenCalledWith("retail", "b1", expect.objectContaining({ sendAt: "2090-01-02T02:30:00.000Z" }));
  expect(screen.getByRole("alertdialog").textContent).toContain("09:30, 02/01/2090");
  expect(broadcastApi.send).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Hủy" }));
  fireEvent.change(screen.getByLabelText("Giờ gửi"), { target: { value: "10:00" } });
  fireEvent.click(screen.getByRole("button", { name: "Hẹn gửi thông báo" }));
  await screen.findByRole("alertdialog");
  expect(broadcastApi.preview).toHaveBeenLastCalledWith("retail", "b1", expect.objectContaining({ sendAt: "2090-01-02T03:00:00.000Z" }));
  fireEvent.click(screen.getByRole("button", { name: "Xác nhận hẹn gửi" }));
  await screen.findByText(/Đã hẹn gửi lúc 10:00, 02\/01\/2090/);
  expect(broadcastApi.send).toHaveBeenCalledTimes(1);
});

test("rejects a past scheduled time before creating a recipient snapshot", async () => {
  setup(); fireEvent.click(screen.getByLabelText("Hẹn giờ gửi"));
  vi.spyOn(Date, "now").mockReturnValue(Date.now() + 2 * 86_400_000);
  fireEvent.submit(screen.getByRole("button", { name: "Hẹn gửi thông báo" }).closest("form")!);
  expect(await screen.findByText(/chọn ngày và giờ gửi ở tương lai/)).toBeTruthy();
  expect(broadcastApi.preview).not.toHaveBeenCalled();
  expect(broadcastApi.send).not.toHaveBeenCalled();
});
