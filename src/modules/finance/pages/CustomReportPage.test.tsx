// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import CustomReportPage from "./CustomReportPage";

const request = vi.hoisted(() => vi.fn());
vi.mock("../api/financeManagement.api", () => ({ financeManagement: request }));
vi.mock("../../../context/BranchContext", () => ({ useBranchOptional: () => ({ activeBranchId: "branch" }) }));
vi.mock("../../../context/AuthContext", () => ({ useAuth: () => ({ userProfile: { uid: "employee", companyCode: "ERP" } }) }));
afterEach(() => { cleanup(); request.mockReset(); });

it("runs a saved report in the selected branch and drops stale data when the period changes", async () => {
  request.mockResolvedValueOnce([{ name: "Lãi quý", group: "quarter", columns: ["netProfit"] }])
    .mockResolvedValueOnce([{ period: "Quý 1/2026", values: [null] }]);
  render(<CustomReportPage />);
  await screen.findByRole("option", { name: "Lãi quý" });
  fireEvent.change(screen.getByLabelText(/Mẫu cá nhân/), { target: { value: "Lãi quý" } });
  fireEvent.click(screen.getByRole("button", { name: "Xem báo cáo" }));
  await screen.findByText("Thiếu giá vốn");
  expect(request).toHaveBeenLastCalledWith("/custom-reports/run?branchId=branch", expect.objectContaining({
    group: "quarter", columns: ["netProfit"],
  }));
  fireEvent.change(screen.getByLabelText(/Nhóm theo/), { target: { value: "month" } });
  expect(screen.queryByText("Thiếu giá vốn")).toBeNull();
  expect((screen.getByRole("button", { name: "Xuất CSV" }) as HTMLButtonElement).disabled).toBe(true);
});

it("handles empty results and query errors without enabling export", async () => {
  request.mockResolvedValueOnce([]).mockResolvedValueOnce([]).mockRejectedValueOnce(new Error("Không có quyền"));
  render(<CustomReportPage />);
  const run = screen.getByRole("button", { name: "Xem báo cáo" }) as HTMLButtonElement;
  await waitFor(() => expect(run.disabled).toBe(false));
  fireEvent.click(run);
  await screen.findByText("Không có giao dịch trong kỳ đã chọn.");
  fireEvent.click(run);
  await screen.findByText("Không có quyền");
  expect(screen.queryByText("Không có giao dịch trong kỳ đã chọn.")).toBeNull();
});
