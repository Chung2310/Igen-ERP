import express from "express";
import { once } from "node:events";
import { afterEach, expect, it, vi } from "vitest";
import { CompanyModel } from "../model/company.model";
import { payrollRouter } from "./payroll.router";

vi.mock("../middleware/auth", async (original) => ({
  ...await original<typeof import("../middleware/auth")>(),
  requireAuth(req: any, _res: any, next: () => void) {
    req.user = { id: "me", companyCode: "A", branchId: "b", role: "admin" };
    next();
  },
  getEffectivePermissions: async () => new Set(["*"]),
  requirePermission: () => (_req: any, res: any) => res.sendStatus(204),
}));

afterEach(() => { vi.restoreAllMocks(); });

it.each([
  ["basic", 403, 403], ["advanced", 204, 403], ["complete", 204, 204], ["expired", 403, 403],
] as const)("guards payroll routes for %s before role checks", async (plan, payroll, reconciliation) => {
  vi.spyOn(CompanyModel, "findOne").mockReturnValue({ select: () => ({ lean: async () => ({
    serviceSubscription: { status: "active", expiresAt: new Date(Date.now() + (plan === "expired" ? -60000 : 60000)),
      contract: { pricing: { plan: plan === "expired" ? "complete" : plan } } },
  }) }) } as any);
  const server = express().use(payrollRouter).listen(0, "127.0.0.1");
  try {
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string") throw Error("No bound port");
    const request = (path: string, method = "GET") => fetch("http://127.0.0.1:" + address.port + path, { method });
    expect((await request("/runs?companyCode=B")).status).toBe(payroll);
    expect((await request("/runs/r/payslips/publish", "POST")).status).toBe(payroll);
    // Internal review remains part of the normal payroll closing workflow.
    expect((await request("/runs/r/review", "POST")).status).toBe(payroll);
    for (const [method, path] of [
      ["GET", "/reconciliation-schedule"],
      ["PUT", "/reconciliation-schedule"],
      ["GET", "/runs/r/reconciliation"],
      ["POST", "/runs/r/reconciliation/publish"],
      ["POST", "/runs/r/reconciliation/me/actions"],
      ["GET", "/runs/r/payslip-review-requests"],
      ["POST", "/runs/r/payslip-review-requests/q/resolve"],
    ]) {
      expect((await request(path, method)).status, path).toBe(reconciliation);
    }
    if (reconciliation === 403) {
      for (const [method, path] of [
        ["GET", "/employee/me/reconciliation"],
        ["POST", "/employee/me/reconciliation/r/actions"],
        ["GET", "/employee/me/payslip-review-requests"],
        ["POST", "/employee/me/payslips/r/review-requests"],
      ]) {
        const response = await request(path, method);
        expect(response.status, path).toBe(403);
        expect(await response.json()).toMatchObject({
          code: payroll === 403 ? "ERP_PAYROLL_UNAVAILABLE" : "ERP_PAYROLL_RECONCILIATION_UNAVAILABLE",
        });
      }
    }
    if (payroll === 403) {
      for (const path of ["/employee/me/payslips", "/runs/r/lines/me", "/runs/r/payslips/me/print"]) {
        const response = await request(path);
        expect(response.status).toBe(403);
        expect(await response.json()).toMatchObject({ code: "ERP_PAYROLL_UNAVAILABLE" });
      }
      expect((await request("/runs/r/lines/other")).status).toBe(403);
      expect((await request("/runs/r/payslips/other/print")).status).toBe(403);
    }
  } finally { server.close(); }
});
