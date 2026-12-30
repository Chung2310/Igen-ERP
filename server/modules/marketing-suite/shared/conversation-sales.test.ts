import express from "express";
import { once } from "node:events";
import { afterEach, expect, it, vi } from "vitest";
import { messengerOrderService } from "../message/service/messenger-order.service";
import { SocialIntegrationModel } from "./model/social-integration.model";
import { MessengerOrderModel } from "../message/model/messenger-order.model";
import { CompanyModel } from "../../../model/company.model";
import { conversationSalesGuard } from "./conversation-sales";
import { chatOrderFlowRegistry } from "../message/service/chat-ordering/registry";
import { LeadIntakeProfileModel } from "../message/model/lead-intake-profile.model";

afterEach(() => { vi.restoreAllMocks(); });

function company(plan: string) {
  const subscription = { status: "active", expiresAt: new Date(Date.now() + 60000), contract: { pricing: { plan } } };
  vi.spyOn(CompanyModel, "findOne").mockReturnValue({ select: () => ({ lean: async () => ({ serviceSubscription: subscription }) }) } as any);
  return subscription;
}

it.each(["basic", "advanced", "complete"])("gates sales routes independently of messaging on %s", async plan => {
  const sub = company(plan);
  const app = express();
  app.use((req, _res, next) => { Object.assign(req, { user: { companyCode: "A", role: "admin" } }); next(); });
  app.use(express.json(), conversationSalesGuard);
  app.use((_req, res) => { res.sendStatus(204); });
  const server = app.listen(0, "127.0.0.1");
  try {
    await once(server, "listening");
    const addr = server.address();
    if (!addr || typeof addr === "string") throw Error("No port");
    const request = (path: string, method = "GET") => fetch("http://127.0.0.1:" + addr.port + path + "?companyCode=B", { method });
    for (const path of ["/omni-inbox/leads", "/omni-inbox/leads/by-conversation", "/omni-inbox/lead-imports",
      "/omni-inbox/lead-contracts/scope", "/omni-inbox/chat-test/s/lead", "/order-sheets/orders",
      "/order-sheets/integrations/x/leads", "/marketing-settings/lead-intake-profiles",
      "/marketing-settings/chat-flows/x", "/social-integrations/lead-destinations"]) {
      expect((await request(path)).status, path).toBe(plan === "basic" ? 403 : 204);
    }
    const config = await fetch("http://127.0.0.1:" + addr.port + "/social-integrations/507f1f77bcf86cd799439011", {
      method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ orderSheetConfig: { enabled: true } }),
    });
    expect(config.status).toBe(plan === "basic" ? 403 : 204);
    sub.status = "expired";
    expect((await request("/omni-inbox/leads", "POST")).status).toBe(403);
    for (const path of ["/omni-inbox/accounts", "/facebook/messenger/messages", "/zalo/messages", "/tiktok/messenger/messages", "/retail/orders"]) {
      expect((await request(path)).status).toBe(204);
    }
  } finally { server.close(); }
});

it("does not run previously configured intake after a downgrade", async () => {
  const sub = company("advanced");
  const profiles = vi.spyOn(LeadIntakeProfileModel, "find").mockReturnValue({ sort: () => ({ lean: async () => [
    { _id: "x", version: 1, fields: [{ key: "phone", label: "Điện thoại", question: "Số liên hệ?" }] },
  ] }) } as never);
  expect((await chatOrderFlowRegistry.resolveForCompanyPage("A", "p"))?.key).toBe("page-intake");
  sub.contract.pricing.plan = "basic";
  expect(await chatOrderFlowRegistry.resolveForCompanyPage("A", "p")).toBeUndefined();
  expect(profiles).toHaveBeenCalledOnce();
});

it("ignores order confirmations on connected pages after downgrade", async () => {
  company("basic");
  vi.spyOn(SocialIntegrationModel, "findOne").mockReturnValue({
    lean: async () => ({ companyCode: "A", orderSheetConfig: { enabled: true } }),
  } as any);
  const lookup = vi.spyOn(MessengerOrderModel, "findOne");
  const save = vi.spyOn(MessengerOrderModel, "create");
  expect(await messengerOrderService.captureConfirmedOrder("page", "chat", "msg", "Chốt đơn")).toBeNull();
  expect(lookup).not.toHaveBeenCalled();
  expect(save).not.toHaveBeenCalled();
});
