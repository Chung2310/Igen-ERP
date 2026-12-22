// @vitest-environment node
import { afterEach, expect, it, vi } from "vitest";
import { CompanyModel } from "../model/company.model";
import { requireCompanyActivity, includesActivityHistory } from "./company-activity";

afterEach(() => { vi.restoreAllMocks(); });

const active = { status: "active", startsAt: new Date(0), expiresAt: new Date("2099-01-01") };
it.each([["basic", false], ["advanced", true], ["complete", true]] as const)(
  "checks the authenticated tenant's %s plan before reading history", async (plan, allowed) => {
    const find = vi.spyOn(CompanyModel, "findOne").mockReturnValue({
      select: () => ({ lean: async () => ({ serviceSubscription: { ...active, contract: { pricing: { plan } } } }) }),
    } as any);
    const next = vi.fn();
    const response = { status: vi.fn().mockReturnThis(), json: vi.fn() };
    await requireCompanyActivity({ user: { role: "admin", companyCode: "ERP" }, query: { companyCode: "OTHER" } } as any, response as any, next);
    expect(find).toHaveBeenCalledWith({ code: "ERP" });
    if (allowed) expect(next).toHaveBeenCalledWith();
    else {
      expect(next).not.toHaveBeenCalled();
      expect(response.status).toHaveBeenCalledWith(403);
    }
  },
);

it("preserves legacy access and rejects inactive subscriptions", () => {
  expect(includesActivityHistory(null)).toBe(true);
  expect(includesActivityHistory(active)).toBe(true);
  expect(includesActivityHistory({ ...active, status: "cancelled" })).toBe(false);
  expect(includesActivityHistory(active, active.expiresAt)).toBe(false);
  expect(includesActivityHistory(active, new Date(-1))).toBe(false);
});
