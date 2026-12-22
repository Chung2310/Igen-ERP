import { once } from "node:events";
import http from "node:http";
import express from "express";
import { describe, expect, it, vi } from "vitest";

const access = vi.hoisted(() => ({ enabled: true }));
vi.mock("../service/erp-features", () => ({ hasAdvancedFeatures: async () => access.enabled }));
vi.mock("../middleware/auth", () => ({
  requireAuth: (req: any, _res: any, next: any) => {
    req.user = { id: "user-1", role: "user", companyCode: "ACME" };
    next();
  },
  requirePermission: (required: string) => (req: any, res: any, next: any) => {
    const granted = String(req.headers["x-permissions"] || "").split(",").filter(Boolean);
    return granted.includes(required) || granted.includes("*")
      ? next()
      : res.status(403).json({ message: "Forbidden" });
  },
}));
vi.mock("../controller/analytics.controller", () => ({
  analyticsController: new Proxy({}, { get: () => (_req: any, res: any) => res.status(200).json({ ok: true }) }),
}));

const { analyticsRouter } = await import("./analytics.router");

async function withServer(run: (base: string) => Promise<void>) {
  const app = express();
  app.use(express.json());
  app.use("/analytics", analyticsRouter);
  const server = http.createServer(app);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Test server did not start");
  try { await run(`http://127.0.0.1:${address.port}/analytics`); }
  finally { server.close(); await once(server, "close"); }
}

describe("analytics permission behavior", () => {
  it("requires the plan in addition to dashboard read for debt, profit and all exports", async () => {
    const range = "from=2026-01-01&to=2026-01-31";
    const options = { headers: { "x-permissions": "dashboard:read" } };
    await withServer(async base => {
      for (const enabled of [false, true]) {
        access.enabled = enabled;
        for (const path of ["receivables?asOf=2026-01-31", "pnl?" + range, "export?report=revenue&format=csv&" + range, "export?report=overview&format=xlsx&" + range]) {
          expect((await fetch(base + "/" + path, options)).status).toBe(enabled ? 200 : 403);
        }
        for (const path of ["revenue", "expenses"]) expect((await fetch(base + "/" + path + "?" + range, options)).status).toBe(200);
      }
    });
  });

  it("allows dashboard read users to GET and denies operating-expense mutations", async () => {
    await withServer(async (base) => {
      const list = await fetch(`${base}/meta`, { headers: { "x-permissions": "dashboard:read" } });
      expect(list.status).toBe(200);
      const create = await fetch(`${base}/operating-expenses`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-permissions": "dashboard:read" },
        body: JSON.stringify({ category: "office", description: "supplies", amount: 10, incurredOn: "2026-08-14" }),
      });
      expect(create.status).toBe(403);
    });
  });

  it("allows dashboard manage users to create operating expenses", async () => {
    await withServer(async (base) => {
      const create = await fetch(`${base}/operating-expenses`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-permissions": "dashboard:manage" },
        body: JSON.stringify({ category: "office", description: "supplies", amount: 10, incurredOn: "2026-08-14" }),
      });
      expect(create.status).toBe(200);
    });
  });
});
