import { beforeEach, expect, it, vi } from "vitest";
vi.mock("../../../middleware/auth", () => ({ requirePermission: () => (_req: any, _res: any, next: any) => next() }));
vi.mock("../services/management.service", () => ({ createVoucher: vi.fn(), financeReport: vi.fn() }));
vi.mock("../../../service/erp-features", () => ({ hasAdvancedFeatures: vi.fn() }));
import { hasAdvancedFeatures } from "../../../service/erp-features";
import { createVoucher, financeReport } from "../services/management.service";
import { financeManagementRoutes } from "./management.routes";
const handler = financeManagementRoutes.stack.find((layer: any) => layer.route?.path === "/vouchers")!.route!.stack.at(-1)!.handle;
beforeEach(() => vi.clearAllMocks());
it("explains standalone MongoDB rejection without reporting a successful payment", async () => {
  vi.mocked(createVoucher).mockRejectedValue(Object.assign(new Error("Transaction numbers are only allowed on a replica set member or mongos"), { code: 20 }));
  const req = { user: { companyCode: "TEST", branchId: "B", role: "user" }, query: {}, body: { kind: "payment", category: "supplier", expenseClass: "none", amount: 400000000, date: "2026-09-28", method: "cash", payableId: "a".repeat(24), idempotencyKey: "late-payment" } };
  const res: any = { status: vi.fn().mockReturnThis(), json: vi.fn() }, next = vi.fn();
  await handler(req as any, res, next);
  expect(res.status).toHaveBeenCalledWith(503);
  expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ code: "FINANCE_TRANSACTIONS_REQUIRED", message: "Giao dịch gặp sự cố, vui lòng thử lại sau." }));
  expect(next).not.toHaveBeenCalled();
});

it("filters a shared report for Basic without losing cash records or changing the source", async () => {
  const get = financeManagementRoutes.stack.find((layer: any) => layer.route?.path === "/report")!.route!.stack.at(-1)!.handle;
  const source = { summary: { revenue: 200, expense: 100, grossProfit: 20, netProfit: -80, payable: 80 },
    cash: [{ amount: 100 }], debts: { receivables: [{ balance: 80 }] }, lines: [{ revenue: 200, grossProfit: 20 }], warnings: ["Lãi"] };
  vi.mocked(financeReport).mockResolvedValue(source as any);
  for (const enabled of [false, true]) {
    vi.mocked(hasAdvancedFeatures).mockResolvedValue(enabled);
    const res: any = { json: vi.fn() };
    await get({ user: { companyCode: "A", branchId: "B" }, query: {} } as any, res, vi.fn());
    const report = res.json.mock.calls[0][0].data;
    expect(report.cash).toEqual(source.cash);
    expect(report.summary).toMatchObject({ revenue: 200, expense: 100 });
    expect(report.summary.netProfit).toBe(enabled ? -80 : undefined);
    expect(report.lines[0].grossProfit).toBe(enabled ? 20 : undefined);
    expect(report.debts).toEqual(enabled ? source.debts : undefined);
  }
});
