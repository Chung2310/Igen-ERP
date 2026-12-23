import jwt from "jsonwebtoken";
import { afterEach, expect, it, vi } from "vitest";
import { CompanyModel } from "../../../model/company.model";
import { MODULE_KEYS, sanitizeModuleKeys } from "../../../config/module-keys";
import { resolveProfileEnabledModules } from "../../../service/auth-profile-modules";
import { includesCompleteFeatures } from "../../../service/erp-features";
import { companyModuleEnabled } from "../shared/access";
import { marketingCampaignService } from "./service/marketing-campaign.service";
import { MarketingCampaignModel } from "./model/marketing-campaign.model";
import { MarketingCampaignSlotModel } from "./model/marketing-campaign-slot.model";
import { scanAndEnqueueDuePublishSlots, scanAndEnqueueDueSlots } from "./service/campaign-scheduler.service";
import { guardCampaignSlot } from "./worker-access";

vi.mock("../../../middleware/require-module", async importOriginal => ({
  ...await importOriginal<typeof import("../../../middleware/require-module")>(),
  getModuleStateForCompany: async () => ({ exists: true, modules: ["social-marketing", "omni-inbox"] }),
}));
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });

function tenant(plan: string) {
  const sub = { status: "active", expiresAt: new Date(Date.now() + 60000), contract: { pricing: { plan } } };
  const company = { code: "ERP", serviceSubscription: sub };
  vi.spyOn(CompanyModel, "findOne").mockReturnValue(query(company));
  vi.spyOn(CompanyModel, "find").mockReturnValue(query([company]));
  return sub;
}

function query(value: unknown): any {
  return { select: () => ({ lean: async () => value }), lean: async () => value };
}

it("allows content campaigns on a full custom grant until it expires", async () => {
  const sub = { status: "active", modules: sanitizeModuleKeys(MODULE_KEYS), expiresAt: new Date(Date.now() + 60000) };
  vi.spyOn(CompanyModel, "findOne").mockReturnValue(query({ serviceSubscription: sub }));
  expect(resolveProfileEnabledModules(sub.modules, "general", undefined, includesCompleteFeatures(sub))).toContain("social-marketing");
  expect(await companyModuleEnabled("ERP", "social-marketing")).toBe(true);
  sub.expiresAt = new Date(0);
  expect(await companyModuleEnabled("ERP", "social-marketing")).toBe(false);
});

it.each(["basic", "advanced", "complete"])("checks the live plan with an old module grant on %s", async plan => {
  const sub = tenant(plan);
  const modules = resolveProfileEnabledModules(["social-marketing", "marketing", "omni-inbox"], "general", undefined, includesCompleteFeatures(sub));
  expect(modules.includes("social-marketing")).toBe(plan === "complete");
  expect(modules).toContain("marketing");
  expect(await companyModuleEnabled("ERP", "social-marketing")).toBe(plan === "complete");
  sub.expiresAt = new Date(0);
  expect(await companyModuleEnabled("ERP", "social-marketing")).toBe(false);
  expect(await companyModuleEnabled("ERP", "omni-inbox")).toBe(true);
});

it("skips both queue scans and blocks a previously claimed slot on downgrade", async () => {
  tenant("advanced");
  const campaign = { _id: "campaign", companyCode: "ERP", status: "active" };
  vi.spyOn(MarketingCampaignModel, "find").mockReturnValue(query([campaign]));
  const slots = vi.spyOn(MarketingCampaignSlotModel, "find");
  expect((await scanAndEnqueueDueSlots()).enqueued).toBe(0);
  expect((await scanAndEnqueueDuePublishSlots()).enqueued).toBe(0);
  expect(slots).not.toHaveBeenCalled();
  vi.spyOn(MarketingCampaignModel, "findOne").mockReturnValue(query(campaign));
  vi.spyOn(MarketingCampaignSlotModel, "findOne").mockReturnValue(query({ campaignId: "campaign", companyCode: "ERP", status: "publishing" }));
  const release = vi.spyOn(MarketingCampaignSlotModel, "updateOne").mockResolvedValue({} as any);
  expect(await guardCampaignSlot("slot", "lock")).toBe(false);
  expect(release).toHaveBeenCalledOnce();
});

it("rejects existing approval links after expiry before reading or modifying content", async () => {
  const sub = tenant("complete");
  vi.stubEnv("MARKETING_APPROVAL_SECRET", "test-signing-key");
  const token = jwt.sign({ companyCode: "ERP", campaignId: "c", slotId: "s" }, "test-signing-key");
  sub.expiresAt = new Date(0);
  for (const operation of [
    () => marketingCampaignService.getPublicSlotDetail(token),
    () => marketingCampaignService.executePublicSlotAction(token, "approve"),
    () => marketingCampaignService.getPublicDailySlotsDetail(token),
    () => marketingCampaignService.updatePublicDailySlotContent(token, "s", { title: "New" }),
    () => marketingCampaignService.getPublicMonthlySlotsDetail(token),
    () => marketingCampaignService.executePublicMonthlyBulkAction(token, ["s"], "approve"),
  ]) await expect(operation()).rejects.toThrow(/chiến dịch nội dung AI/);
});
