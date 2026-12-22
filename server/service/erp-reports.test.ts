import { afterEach, expect, it, vi } from "vitest";
import { CompanyModel } from "../model/company.model";
import { assertFinancialReports, basicRevenue } from "./erp-reports";

afterEach(() => { vi.restoreAllMocks(); });

it("redacts gross profit after cache lookup without mutating the paid report", () => {
  const revenue = { total: 400, goodsGrossProfit: 120, goodsBreakdown: [{ category: "A", grossProfit: 120, revenue: 400 }] };
  const basic = basicRevenue(revenue);
  expect(basic).toMatchObject({ total: 400, goodsGrossProfit: null, goodsBreakdown: [{ category: "A", grossProfit: null, revenue: 400 }] });
  expect(revenue.goodsGrossProfit).toBe(120);
  expect(revenue.goodsBreakdown[0].grossProfit).toBe(120);
});

it.each([["basic", false], ["advanced", true], ["complete", true]] as const)("checks active and expired %s plans", async (plan, allowed) => {
  const sub = { status: "active", contract: { pricing: { plan } }, expiresAt: new Date(Date.now() + 60000) };
  vi.spyOn(CompanyModel, "findOne").mockReturnValue({ select: () => ({ lean: async () => ({ serviceSubscription: sub }) }) } as any);
  if (allowed) await expect(assertFinancialReports("A")).resolves.toBeUndefined();
  else await expect(assertFinancialReports("A")).rejects.toMatchObject({ status: 403 });
  sub.expiresAt = new Date(0);
  await expect(assertFinancialReports("A")).rejects.toMatchObject({ status: 403 });
});
