import { afterEach, expect, it, vi } from "vitest";
import { CompanyModel } from "../model/company.model";
import { warehouseLimit } from "../service/erp-features";
import { resolveProfileEnabledModules } from "../service/auth-profile-modules";
import { requireAdvancedPlan, requireCompletePlan } from "./feature-plan";

afterEach(() => { vi.restoreAllMocks(); });

it.each([
  [undefined, true, false, Infinity],
  ["basic", false, false, 1],
  ["advanced", true, false, 3],
  ["complete", true, true, Infinity],
  ["expired", false, false, 1],
] as const)("enforces tenant plan %s for route access and warehouse limits", async (plan, advanced, complete, limit) => {
  const serviceSubscription = plan && {
    status: "active", expiresAt: new Date(Date.now() + (plan === "expired" ? -1 : 1) * 86400000),
    contract: { pricing: { plan: plan === "expired" ? "complete" : plan } },
  };
  vi.spyOn(CompanyModel, "findOne").mockReturnValue({
    select: () => ({ lean: async () => ({ serviceSubscription }) }),
  } as any);
  for (const [guard, allowed] of [[requireAdvancedPlan, advanced], [requireCompletePlan, complete]] as const) {
    const next = vi.fn();
    const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };
    await guard({ user: { companyCode: "ERP" } } as any, res as any, next);
    if (allowed) expect(next).toHaveBeenCalledWith();
    else {
      expect(next).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(403);
    }
  }
  expect(warehouseLimit(serviceSubscription)).toBe(limit);
  expect(resolveProfileEnabledModules(["company-knowledge"], undefined, undefined, complete, advanced).includes("company-knowledge")).toBe(advanced);
});
