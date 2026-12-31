// @vitest-environment jsdom
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import FinancialManagementPage from "./FinancialManagementPage";
// Load the lazy chart module before timing assertions on the period filter.
import "../components/FinanceOverviewDashboard";
import { financeManagement } from "../api/financeManagement.api";
vi.mock("../api/financeManagement.api", () => ({ financeManagement: vi.fn() }));
vi.mock("../../../context/AuthContext", () => ({ useAuth: () => ({ userProfile: { canUseCompleteFeatures: true } }) }));
const report = { canUseFinancialReports: true, summary: { cashIn: 1000, cashOut: 400, expense: 400 }, cash: [{ code: "PT-1", date: "2026-09-23", kind: "receipt", category: "retail", amount: 1000, method: "cash" }, { code: "PC-1", date: "2026-09-23", kind: "payment", category: "rent", amount: 400, method: "transfer" }], warnings: ["Dữ liệu trong chi nhánh đang chọn"], lines: [] };
beforeEach(() => { vi.clearAllMocks(); vi.mocked(financeManagement).mockResolvedValue(report); });
afterEach(cleanup);
describe("Finance management screens", () => {
  it("shows cash movements without accrued costs or debt warnings", async () => {
    vi.mocked(financeManagement).mockResolvedValue({
      ...report, summary: { ...report.summary, expense: 9000, missingCostCount: 1 },
      warnings: ["Còn khoản phải trả chưa thanh toán"],
      cash: [{ ...report.cash[0], category: "debt" }, report.cash[1]],
    });
    render(<FinancialManagementPage view="cash" />);
    expect(await screen.findByText("Thanh toán công nợ")).toBeTruthy();
    expect(screen.getByText("Số giao dịch trong kỳ")).toBeTruthy();
    expect(screen.queryByText("Chi phí đã ghi nhận")).toBeNull();
    expect(screen.queryByText("Còn khoản phải trả chưa thanh toán")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });
  it("shows Vietnamese categories for payments from other modules", async () => {
    const labels = { tuition: "Học phí", "labor-partner": "Đối tác lao động", treasury: "Sổ quỹ", pos: "Két POS", "retail-voucher": "Phiếu quỹ bán lẻ" };
    vi.mocked(financeManagement).mockResolvedValue({ ...report, cash: Object.keys(labels).map(category => ({ ...report.cash[0], category })) });
    render(<FinancialManagementPage view="cash" />);
    for (const label of Object.values(labels)) expect(await screen.findByText(label)).toBeTruthy();
  });
  it("keeps voucher data without CSV export for Basic", async () => {
    vi.mocked(financeManagement).mockResolvedValue({ ...report, canUseFinancialReports: false });
    render(<FinancialManagementPage view="cash" />);
    expect(await screen.findByText("PT-1")).toBeTruthy();
    expect(screen.queryByText("Xuất CSV")).toBeNull();
  });
  it("applies a quick period selected from the shared dropdown", async () => {
    render(<FinancialManagementPage view="overview" />);
    fireEvent.click(screen.getByRole("button", { name: "Kỳ nhanh" }));
    fireEvent.click(screen.getByRole("option", { name: "Năm nay" }));
    expect(screen.getByRole("button", { name: "Kỳ nhanh" }).textContent).toContain("Năm nay");
    await vi.waitFor(() => expect(vi.mocked(financeManagement).mock.calls.some(call => call[0].includes(`from=${new Date().getFullYear()}-01-01`))).toBe(true));
  });
  it("uses the top filter without a second chart period selector", async () => {
    render(<FinancialManagementPage view="overview" />);
    await screen.findByText("Doanh thu theo kỳ", {}, { timeout: 4000 });
    expect(screen.queryByLabelText("Kỳ biểu đồ doanh thu")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Kỳ nhanh" }));
    fireEvent.click(screen.getByRole("option", { name: "Năm nay" }));
    expect(screen.getByRole("button", { name: "Kỳ nhanh" }).textContent).toContain("Năm nay");
    await vi.waitFor(() => expect(vi.mocked(financeManagement).mock.calls.some(call => call[0].includes(`from=${new Date().getFullYear()}-01-01`))).toBe(true));
  });
  it("shows actual receipts and payments from the API and applies date filters", async () => {
    render(<FinancialManagementPage view="cash" />);
    expect(await screen.findByText("PT-1")).toBeTruthy();
    expect(screen.getByText("PC-1")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Từ ngày" }));
    const calendar = screen.getByRole("dialog", { name: "Chọn từ ngày" });
    fireEvent.click(within(calendar).getByRole("button", { name: "Tháng trước" }));
    const previousMonth = new Date(new Date().getFullYear(), new Date().getMonth() - 1, 15);
    fireEvent.click(within(calendar).getByRole("button", { name: `Chọn ngày ${previousMonth.toLocaleDateString("vi-VN")}` }));
    const selected = `${previousMonth.getFullYear()}-${String(previousMonth.getMonth() + 1).padStart(2, "0")}-15`;
    await vi.waitFor(() => expect(vi.mocked(financeManagement).mock.calls.some(c => c[0].includes(`from=${selected}`))).toBe(true));
  });
  it("preserves the form and retry key on a failed submission", async () => {
    render(<FinancialManagementPage view="cash" />); await screen.findByText("PT-1"); fireEvent.click(screen.getByText("Tạo phiếu thu / chi")); fireEvent.change(screen.getByLabelText("Số tiền (VND)"), { target: { value: "300" } });
    vi.mocked(financeManagement).mockRejectedValueOnce(new Error("Vui lòng thử lại.")); fireEvent.click(screen.getByRole("button", { name: "Lưu" })); expect(await screen.findByRole("alert")).toHaveProperty("textContent", "Vui lòng thử lại."); const first = vi.mocked(financeManagement).mock.calls.find(c => c[0] === "/vouchers")?.[1] as any; expect(first.amount).toBe(300); expect(first.expenseClass).toBe("fixed"); fireEvent.click(screen.getByRole("button", { name: "Lưu" })); await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull()); const attempts = vi.mocked(financeManagement).mock.calls.filter(c => c[0] === "/vouchers"); expect((attempts[1][1] as any).idempotencyKey).toBe(first.idempotencyKey);
  });
  it("does not display invented zero totals after an API failure", async () => { vi.mocked(financeManagement).mockRejectedValue(new Error("Bạn chưa được cấp quyền thực hiện nghiệp vụ tài chính này.")); render(<FinancialManagementPage view="cash" />); expect(await screen.findByRole("alert")).toBeTruthy(); expect(screen.queryByText("Tổng thu thực tế")).toBeNull(); });
});

it("does not turn unknown cost into profit while grouping products", async () => {
  vi.mocked(financeManagement).mockResolvedValue({ ...report, summary: { revenue: 500, cost: null, grossProfit: null, netProfit: null, missingCostCount: 1 }, expenses: [], inventory: [], lines: [{ productName: "Phone", quantity: 1, revenue: 200, cost: 100, grossProfit: 100 }, { productName: "Phone", quantity: 1, revenue: 300, cost: null, grossProfit: null }] });
  render(<FinancialManagementPage view="profit" />);
  expect(await screen.findByRole("alert")).toBeTruthy();
  expect(screen.getAllByText("Chưa có dữ liệu").length).toBeGreaterThanOrEqual(5);
  const row = screen.getByText("Phone").closest("tr");
  expect(row?.textContent).toContain("Chưa có dữ liệu");
});

it("opens a reversal form only for original Finance vouchers and submits a reason", async()=>{
 vi.mocked(financeManagement).mockResolvedValue({...report,cash:[{...report.cash[1],_id:"v1",source:"finance"}]});
 render(<FinancialManagementPage view="cash"/>);
 fireEvent.click(await screen.findByText("Đảo phiếu"));
 fireEvent.change(screen.getByLabelText("Lý do đảo phiếu"),{target:{value:"Nhập nhầm số tiền"}});
 fireEvent.click(screen.getByRole("button",{name:"Lưu"}));
 await vi.waitFor(()=>expect(vi.mocked(financeManagement).mock.calls.some(c=>c[0]==="/vouchers/v1/reversal" && (c[1] as any).reason==="Nhập nhầm số tiền")).toBe(true));
});

it("shows linked payment details without offering a second reversal", async () => {
  vi.mocked(financeManagement).mockResolvedValue({ ...report, cash: [{
    ...report.cash[1], source: "debt", method: "bank", counterparty: "Đối tác An", createdByName: "Nguyễn Mai", postedInTreasury: true,
  }] });
  render(<FinancialManagementPage view="cash" />);
  const row = within((await screen.findByText("Đối tác An")).closest("tr")!);
  for (const text of ["Chuyển khoản", "Nguyễn Mai", "Đã ghi sổ quỹ"]) expect(row.getByText(text)).toBeTruthy();
  expect(row.queryByText("Đảo phiếu")).toBeNull();
});
