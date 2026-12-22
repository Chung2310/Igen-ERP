import { expect, it, vi } from "vitest";
import XLSX from "xlsx";
import { analyticsController } from "./analytics.controller";

vi.mock("../service/analytics.service", () => ({
  analyticsService: {
    getCombinedRevenue: async () => ({ series: [], goodsBreakdown: [], tuitionTotal: 1000, goodsTotal: 500, goodsGrossProfit: 200 }),
    getReceivables: async () => ({ aging: [] }),
    getExpenses: async () => ({ payroll: { amount: 300, count: 1 }, commission: { amount: 100, count: 1 },
      operating: { amount: 50, count: 1 }, total: 450 }),
  },
}));

it("includes operating costs in both the expense sheet and the full workbook P&L", async () => {
  const req = { user: { companyCode: "A" }, query: { from: "2026-01-01", to: "2026-01-31", report: "overview", format: "xlsx" } };
  const res = { setHeader: vi.fn(), send: vi.fn() };
  await analyticsController.exportReport(req as any, res as any);
  const workbook = XLSX.read(res.send.mock.calls[0][0], { type: "buffer" });
  const amount = (sheet: string, label: string) =>
    XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets[sheet], { header: 1 }).find(row => row[0] === label)?.[1];
  expect(amount("Chi phí", "Chi phí vận hành chung")).toBe(50);
  expect(amount("Chi phí", "Tổng chi phí")).toBe(450);
  expect(amount("Kết quả vận hành", "Chi phí vận hành chung")).toBe(-50);
  expect(amount("Kết quả vận hành", "Kết quả vận hành")).toBe(750);
});
