import express from "express";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../middleware/auth", () => ({
  requireAuth: (req: any, _res: any, next: any) => { req.user = { id: "admin-1", role: "superadmin", sessionId: "session-1" }; next(); },
  requirePermission: () => (_req: any, _res: any, next: any) => next(),
}));
vi.mock("../middleware/super-admin-auth", () => ({
  requireRealSuperAdmin: (_req: any, _res: any, next: any) => next(),
  requirePrivilegedSession: (_req: any, _res: any, next: any) => next(),
}));

import { createTenantRouter } from "./super-admin-tenant.router";

const servers: Array<{ close: () => Promise<void> }> = [];
async function serve() {
  const actionCalls: any[] = [];
  const integrationCalls: any[] = [];
  const service = { get: async (code: string) => ({ code }) } as any;
  const app = express();
  app.use(express.json());
  app.use(createTenantRouter({
    service,
    integrations: {
      getSettings: async (code: string, baseUrl: string) => { integrationCalls.push(["read", code, baseUrl]); return { heygen: { companyCode: code } }; },
      saveLeadDestination: async (code: string, input: any) => { integrationCalls.push(["save", code, input]); return { targetModule: input.targetModule }; },
      simulatePageChat: async (code: string, userId: string, input: any) => { integrationCalls.push(["simulate", code, userId, input]); return { text: "Mô phỏng" }; },
      simulatePageChatReal: async (code: string, userId: string, input: any) => { integrationCalls.push(["simulate-real", code, userId, input]); return { text: "Đã lưu lượt mô phỏng" }; },
    },
    execute: async (_context: any, request: any, handler: any) => {
      if (request.definition.requiresReason && !request.reason?.trim()) throw new Error("A written reason is required");
      actionCalls.push(request);
      return { actionId: "action-1", result: await handler(request.input) };
    },
  }));
  const server = await new Promise<any>((resolve) => { const instance = app.listen(0, () => resolve(instance)); });
  const api = {
    actionCalls,
    integrationCalls,
    url: `http://127.0.0.1:${server.address().port}`,
    close: () => new Promise<void>((resolve) => server.close(resolve)),
  };
  servers.push(api);
  return api;
}

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => server.close()));
});

describe("SuperAdmin tenant integration routes", () => {
  it("reads and writes settings in the selected tenant scope with audited actions", async () => {
    const api = await serve();
    const settingsResponse = await fetch(`${api.url}/tenants/ACME/integrations`);
    expect(await settingsResponse.json()).toEqual({ heygen: { companyCode: "ACME" } });
    expect(api.integrationCalls[0][0]).toBe("read");
    expect(api.integrationCalls[0][1]).toBe("ACME");

    const response = await fetch(`${api.url}/tenants/ACME/integrations/lead-destinations`, {
      method: "PUT",
      headers: { "content-type": "application/json", "idempotency-key": "integration-1" },
      body: JSON.stringify({ platform: "facebook", accountId: "page-1", targetModule: "students", reason: "Set up tenant integration" }),
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ actionId: "action-1", result: { targetModule: "students" } });
    expect(api.actionCalls[0].definition.type).toBe("tenant.integration.config.update");
    expect(api.actionCalls[0].reason).toBe("Set up tenant integration");
    expect(api.integrationCalls[1]).toEqual(["save", "ACME", { platform: "facebook", accountId: "page-1", targetModule: "students" }]);
  });

  it("runs Page chat simulation within the selected tenant and records persistent turns as actions", async () => {
    const api = await serve();
    const simulationResponse = await fetch(`${api.url}/tenants/ACME/integrations/page-chat/simulate`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ message: "Xin chào", history: [], rule: "", documentText: "", pageId: "PAGE-1" }),
    });
    expect(simulationResponse.status).toBe(200);
    expect(await simulationResponse.json()).toEqual({ status: "success", data: { text: "Mô phỏng" } });
    expect(api.integrationCalls.at(-1)).toMatchObject(["simulate", "ACME", "admin-1", {
      message: "Xin chào", history: [], rule: "", documentText: "", pageId: "PAGE-1",
    }]);

    const persistentResponse = await fetch(`${api.url}/tenants/ACME/integrations/page-chat/simulate-real`, {
      method: "POST",
      headers: { "content-type": "application/json", "idempotency-key": "page-chat-turn-1" },
      body: JSON.stringify({ message: "Đặt một bánh", pageId: "PAGE-1", conversationKey: "conversation-1", turnId: "turn-1" }),
    });
    expect(persistentResponse.status).toBe(200);
    expect(await persistentResponse.json()).toEqual({ actionId: "action-1", result: { text: "Đã lưu lượt mô phỏng" } });
    expect(api.actionCalls.at(-1).definition.type).toBe("tenant.integration.page-chat.turn");
    expect(api.integrationCalls.at(-1)).toEqual(["simulate-real", "ACME", "admin-1", {
      message: "Đặt một bánh", pageId: "PAGE-1", conversationKey: "conversation-1", turnId: "turn-1",
    }]);
  });
});
