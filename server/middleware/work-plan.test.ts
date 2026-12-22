import { afterEach, expect, it, vi } from "vitest";
import { CompanyModel } from "../model/company.model";
import { requireWorkPlan } from "./work-plan";

afterEach(() => { vi.restoreAllMocks(); });

it.each(["basic", "advanced", "complete"])("checks the authenticated company's %s subscription on every request", async plan => {
  const sub = { status: "active", expiresAt: new Date(Date.now() + 60000), contract: { pricing: { plan } } };
  const find = vi.spyOn(CompanyModel, "findOne").mockReturnValue({ select: () => ({ lean: async () => ({ serviceSubscription: sub }) }) } as any);
  const req = { user: { companyCode: "A", role: "admin" }, body: { companyCode: "B" }, query: { companyCode: "B" } };
  const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };
  const next = vi.fn();
  await requireWorkPlan(req as any, res as any, next);
  expect(find).toHaveBeenCalledWith({ code: "A" });
  if (plan === "basic") {
    expect(res.status).toHaveBeenCalledWith(403);
    expect(next).not.toHaveBeenCalled();
  } else expect(next).toHaveBeenCalledWith();
  sub.expiresAt = new Date(0);
  next.mockClear();
  await requireWorkPlan(req as any, res as any, next);
  expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ code: "ERP_WORK_UNAVAILABLE" }));
  expect(next).not.toHaveBeenCalled();
});
