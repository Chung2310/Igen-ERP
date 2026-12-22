import express from "express";
import { once } from "node:events";
import { afterEach, expect, it, vi } from "vitest";
import { CompanyModel } from "../../../model/company.model";
import { getNewPageAiCareConfig } from "./ai-care-defaults";
import { accountBotGuard } from "./account-bot";
import { includesCompleteFeatures } from "../../../service/erp-features";

afterEach(() => { vi.restoreAllMocks(); });

it("requires an assigned, active Complete subscription", () => {
  const sub = { status: "active", expiresAt: new Date(Date.now() + 60000), contract: { pricing: { plan: "complete" } } };
  expect(includesCompleteFeatures(undefined)).toBe(false);
  expect(includesCompleteFeatures({ ...sub, contract: {} })).toBe(false);
  expect(includesCompleteFeatures({ ...sub, status: "suspended" })).toBe(false);
  expect(includesCompleteFeatures({ ...sub, startsAt: sub.expiresAt })).toBe(false);
  expect(includesCompleteFeatures(sub, sub.expiresAt)).toBe(false);
});

it.each(["basic", "advanced", "complete"])("separates account bots from manual messaging on %s", async plan => {
  const subscription = { status: "active", expiresAt: new Date(Date.now() + 60000), contract: { pricing: { plan } } };
  const lookup = vi.spyOn(CompanyModel, "findOne").mockReturnValue({ select: () => ({ lean: async () => ({ serviceSubscription: subscription }) }) } as any);
  const app = express();
  app.use((req, _res, next) => { Object.assign(req, { user: { companyCode: "A", role: "admin" } }); next(); });
  app.use(express.json(), accountBotGuard);
  app.use((_req, res) => { res.json({ hidden: res.locals.hideAccountBot }); });
  const server = app.listen(0, "127.0.0.1");
  try {
    await once(server, "listening");
    const addr = server.address();
    if (!addr || typeof addr === "string") throw Error("No port");
    const request = (path: string, method = "GET", body?: object) => fetch("http://127.0.0.1:" + addr.port + path + "?companyCode=B", {
      method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    });
    const status = plan === "complete" ? 200 : 403;
    for (const platform of ["Facebook", "Zalo", "TikTok"] as const) {
      expect((await getNewPageAiCareConfig(platform, "A")).enabled).toBe(plan === "complete");
    }
    for (const path of ["/marketing-settings/auto-reply", "/omni-inbox/accounts/1/ai-config", "/gemini/test-reply",
      "/gemini/ai-reply-logs", "/omni-inbox/chat-test/1/messages", "/facebook/messenger/conversations/1/resume-ai",
      "/tiktok/messenger/conversations/1/resume-ai", "/zalo/conversations/1/resume-ai"]) {
      expect((await request(path, "POST")).status, path).toBe(status);
    }
    expect((await request("/social-integrations/1", "PATCH", { aiAutoReplyConfig: { enabled: true } })).status).toBe(status);
    for (const path of ["/social-integrations", "/omni-inbox/accounts/1"]) {
      expect(await (await request(path)).json()).toEqual({ hidden: plan !== "complete" });
    }
    expect(lookup).toHaveBeenCalledWith({ code: "A" });
    for (const path of ["/facebook/messenger/reply", "/omni-inbox/leads", "/zalo/reply", "/tiktok/messenger/reply"]) {
      expect((await request(path)).status).toBe(200);
    }
    subscription.expiresAt = new Date(0);
    expect((await request("/gemini/test-reply", "POST")).status).toBe(403);
  } finally { server.close(); }
});
