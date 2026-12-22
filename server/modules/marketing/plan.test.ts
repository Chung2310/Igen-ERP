import { afterEach, expect, it, vi } from "vitest";
import { CompanyModel } from "../../model/company.model";
import { MarketingSettingsModel } from "./models/marketing-settings.model";
import { getMarketingSettings, saveMarketingSettings } from "./services/marketing-settings.service";
import { marketingController } from "./controllers/marketing.controller";
import { checkMarketingPlan } from "./plan";

afterEach(() => vi.restoreAllMocks());

function tenant(plan: string) {
  const subscription = { status: "active", expiresAt: new Date(Date.now() + 60000), contract: { pricing: { plan } } };
  vi.spyOn(CompanyModel, "findOne").mockReturnValue({ select: () => ({ lean: async () => ({ serviceSubscription: subscription }) }) } as any);
  const stored = { enabled: true, channels: ["sms", "zalo", "email"], subject: "Custom", html: "Custom" };
  vi.spyOn(MarketingSettingsModel, "findOne").mockReturnValue({ lean: async () => ({
    birthday: stored, thank_you: stored, holiday: stored, remarketing: stored,
  }) } as any);
  return subscription;
}

it.each(["advanced", "complete"])("preserves campaigns for %s and rechecks on downgrade", async plan => {
  const subscription = tenant(plan);
  const paid = await getMarketingSettings("A");
  expect(paid.remarketing.enabled).toBe(true);
  expect(paid.holiday.subject).toBe("Custom");
  await checkMarketingPlan("A");
  subscription.contract.pricing.plan = "basic";
  const basic = await getMarketingSettings("A");
  expect(basic.holiday.enabled || basic.remarketing.enabled).toBe(false);
  for (const config of [basic.birthday, basic.thank_you]) {
    expect(config.enabled).toBe(true);
    expect(config.channels).toEqual(["email"]);
    expect(config.subject).not.toBe("Custom");
  }
  await expect(checkMarketingPlan("A")).rejects.toMatchObject({ statusCode: 403 });
  subscription.contract.pricing.plan = plan;
  subscription.status = "expired";
  await expect(checkMarketingPlan("A")).rejects.toMatchObject({ statusCode: 403 });
});

it("blocks restricted writes and preserves stored content on basic updates", async () => {
  tenant("basic");
  const write = vi.spyOn(MarketingSettingsModel, "updateOne").mockResolvedValue({} as any);
  for (const input of [{ holiday: {} }, { remarketing: { enabled: true } }, { birthday: { subject: "custom" } },
    { thank_you: { channels: ["sms"] } }, { birthday: { channels: ["zalo"] } }]) {
    await expect(saveMarketingSettings("A", input, "u")).rejects.toMatchObject({ status: 403 });
  }
  expect(write).not.toHaveBeenCalled();
  await saveMarketingSettings("A", { birthday: { enabled: false } }, "u");
  expect(write.mock.calls[0][1]).toEqual({ $set: { companyCode: "A", updatedBy: "u", "birthday.enabled": false } });
});

it("blocks basic campaign, history, retry and manual sends before execution", async () => {
  tenant("basic");
  for (const action of ["listCampaigns", "createCampaign", "updateCampaign", "deleteCampaign", "listRuns",
    "listDeliveries", "retryDelivery", "runScan", "sendTest"] as const) {
    const req = { user: { id: "u", companyCode: "A" }, query: { companyCode: "B" }, params: { type: "remarketing" }, body: { automationType: "holiday" } };
    const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };
    await marketingController[action](req as any, res as any, vi.fn());
    expect(res.status, action).toHaveBeenCalledWith(403);
  }
});
