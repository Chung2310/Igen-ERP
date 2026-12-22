import { once } from "node:events";
import express from "express";
import { afterEach, expect, it, vi } from "vitest";
import { CompanyModel } from "../../../model/company.model";
import { financeManagementRoutes } from "./management.routes";

const loadReport = vi.hoisted(() => vi.fn(async () => ({
  trends: [{ date: "2026-02-04", revenue: 100, cost: 50, expense: 12 }],
})));
vi.mock("../services/management.service", () => ({ financeReport: loadReport }));
vi.mock("../../../middleware/auth", () => ({
  requirePermission: (permission: string) => (req: any, res: any, next: () => void) =>
    req.user.permissions.includes(permission) ? next() : res.sendStatus(403),
}));
afterEach(() => { vi.restoreAllMocks(); vi.clearAllMocks(); });

it.each([
  ["basic", true, 403], ["advanced", true, 403], ["complete", true, 200],
  ["complete", false, 403], ["expired", true, 403],
] as const)("checks the plan %s and finance management permission %s for custom reports", async (plan, manager, status) => {
  vi.spyOn(CompanyModel, "findOne").mockReturnValue({ select: () => ({ lean: async () => ({
    serviceSubscription: { status: "active", expiresAt: new Date(Date.now() + (plan === "expired" ? -60000 : 60000)),
      contract: { pricing: { plan: plan === "expired" ? "complete" : plan } } },
  }) }) } as any);
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    Object.assign(req, { user: { id: "user", role: "user", companyCode: "ERP", branchId: "branch",
      permissions: manager ? ["finance-wallet:manage"] : ["finance-wallet:read"] } });
    next();
  });
  const server = app.use(financeManagementRoutes).listen(0, "127.0.0.1");
  try {
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("No port");
    const url = "http://127.0.0.1:" + address.port + "/custom-reports";
    const response = await fetch(url + "/run", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ from: "2026-02-01", to: "2026-02-28", group: "month", columns: ["netProfit"] }) });
    expect(response.status).toBe(status);
    if (status === 200) {
      expect(await response.json()).toEqual({ success: true, data: [{ period: "02/2026", values: [38] }] });
      expect(loadReport).toHaveBeenCalledWith({ companyCode: "ERP", branchId: "branch" }, { from: "2026-02-01", to: "2026-02-28" });
    } else {
      expect(loadReport).not.toHaveBeenCalled();
      expect((await fetch(url + "/templates")).status).toBe(403);
    }
  } finally { server.close(); }
});
