// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import MarketingDeliveriesPage, { loadDeliveryPage } from "./MarketingDeliveriesPage";

const mocks = vi.hoisted(() => ({ history: vi.fn(), list: vi.fn(), retry: vi.fn(), permitted: true }));
vi.mock("../../../context/AuthContext", () => ({ useAuth: () => ({
  userProfile: { canUseCompleteFeatures: true, canUseCompanyCommunications: true },
  hasPermission: (code: string) => mocks.permitted && code === "settings:manage",
}) }));
vi.mock("../../../services/companyEmailService", () => ({ companyEmailApi: { history: mocks.history } }));
vi.mock("../api/marketing.api", () => ({ marketingApi: { listDeliveries: mocks.list, retryDelivery: mocks.retry } }));

const customer = { _id: "a", createdAt: "2026-12-01T01:00:00Z", customerName: "Minh", recipient: "minh@example.com", channel: "email", status: "failed", automationType: "birthday", attempt: 1, maxAttempts: 2 };
const employee = { _id: "b", createdAt: "2026-12-02T01:00:00Z", eventType: "birthday", eventDate: "2026-12-02", recipientEmail: "an@example.com", status: "failed" };
beforeEach(() => {
  mocks.permitted = true;
  mocks.list.mockResolvedValue([customer]);
  mocks.history.mockResolvedValue([employee]);
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

test("combines both sources newest first and only retries marketing", async () => {
  render(<MarketingDeliveriesPage canManage />);
  await screen.findByText("Minh");
  expect(screen.getAllByRole("row")[1].textContent).toContain("an@example.com");
  fireEvent.click(screen.getByRole("button", { name: "Gửi lại" }));
  await waitFor(() => expect(mocks.retry).toHaveBeenCalledWith("a"));
  fireEvent.change(screen.getByLabelText("Đối tượng nhận"), { target: { value: "staff" } });
  await screen.findByText("Nhân sự");
  expect(screen.queryByText("Minh")).toBeNull();
  fireEvent.change(screen.getByLabelText("Trạng thái"), { target: { value: "queued" } });
  await waitFor(() => expect(mocks.history).toHaveBeenLastCalledWith(expect.objectContaining({ status: "pending" })));
});
test("does not fetch employee records without permission", async () => {
  mocks.permitted = false;
  render(<MarketingDeliveriesPage canManage={false} />);
  await screen.findByText("Minh");
  expect(mocks.history).not.toHaveBeenCalled();
  expect(screen.queryByText("Gửi lại")).toBeNull();
});
test("staff-only view does not request marketing data", async () => {
  render(<MarketingDeliveriesPage canManage={false} staffOnly />);
  await screen.findByText("Nhân sự");
  expect(mocks.list).not.toHaveBeenCalled();
});
test("keeps customer rows on staff error and can reload", async () => {
  mocks.history.mockRejectedValueOnce(new Error());
  render(<MarketingDeliveriesPage canManage />);
  await screen.findByRole("alert");
  expect(screen.getByText("Minh")).toBeTruthy();
  fireEvent.click(screen.getByText("Thử lại"));
  await screen.findByText("Nhân sự");
});
test("advances only the consumed rows of each source", async () => {
  mocks.history.mockResolvedValueOnce(Array.from({ length: 50 }, (_, i) => ({ ...employee, _id: String(i).padStart(2, "0") }))).mockResolvedValueOnce([]);
  const filters = { staff: true, marketing: true, automationType: "", status: "" };
  const first = await loadDeliveryPage(filters, []);
  expect(first.more).toBe(true);
  const next = await loadDeliveryPage(filters, first.rows);
  expect(mocks.history).toHaveBeenLastCalledWith(expect.objectContaining({ before: employee.createdAt + "|00" }));
  expect(mocks.list).toHaveBeenLastCalledWith(expect.objectContaining({ before: "" }));
  expect(next.rows).toEqual([customer]);
});
