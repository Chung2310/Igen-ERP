import { beforeEach, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => {
  const recoveryQuery = { select: vi.fn(), limit: vi.fn(), lean: vi.fn() };
  return {
    userFindOne: vi.fn(), userFindOneAndUpdate: vi.fn(), periodFindOneAndUpdate: vi.fn(),
    usageFind: vi.fn(), usageUpdateOne: vi.fn(), usageUpdateMany: vi.fn(), usageCreate: vi.fn(), transaction: vi.fn(),
    creditBalance: vi.fn(), reserveCredit: vi.fn(), recoveryQuery,
    writeSettlementIntent: vi.fn(), removeSettlementIntent: vi.fn(),
  };
});

vi.mock("../model/ai-subscription.model", () => ({
  AiSubscriptionPeriodModel: { findOneAndUpdate: mocks.periodFindOneAndUpdate },
  AiSubscriptionPlanModel: {},
  AiUsageModel: {
    db: { transaction: mocks.transaction },
    find: mocks.usageFind,
    updateOne: mocks.usageUpdateOne,
    updateMany: mocks.usageUpdateMany,
    create: mocks.usageCreate,
  },
}));
vi.mock("../model/ai-user-subscription.model", () => ({ AiUserSubscriptionModel: {
  findOne: mocks.userFindOne,
  findOneAndUpdate: mocks.userFindOneAndUpdate,
} }));
vi.mock("../../../../model/company.model", () => ({ CompanyModel: {} }));
vi.mock("../../campaign/model/marketing-campaign.model", () => ({ MarketingCampaignModel: { updateOne: vi.fn() } }));
vi.mock("../../campaign/model/marketing-campaign-slot.model", () => ({ MarketingCampaignSlotModel: { updateOne: vi.fn() } }));
vi.mock("./ai-credit.service", () => ({ aiCreditService: {
  balance: mocks.creditBalance,
  reserveCredit: mocks.reserveCredit,
} }));
vi.mock("./ai-settlement-journal", () => ({
  readAiSettlementIntents: vi.fn().mockResolvedValue([]),
  removeAiSettlementIntent: mocks.removeSettlementIntent,
  writeAiSettlementIntent: mocks.writeSettlementIntent,
}));

import { aiSubscriptionService, billAiCall, getAiUsageContext, withAiUsage } from "./ai-subscription.service";

beforeEach(() => {
  vi.resetAllMocks();
  mocks.recoveryQuery.select.mockReturnValue(mocks.recoveryQuery);
  mocks.recoveryQuery.limit.mockReturnValue(mocks.recoveryQuery);
  mocks.recoveryQuery.lean.mockResolvedValue([]);
  mocks.usageFind.mockReturnValue(mocks.recoveryQuery);
  mocks.usageUpdateOne.mockResolvedValue({ matchedCount: 1 });
  mocks.usageUpdateMany.mockResolvedValue({ acknowledged: true });
  mocks.transaction.mockImplementation(async (work: (session?: undefined) => unknown) => work(undefined));
  mocks.reserveCredit.mockResolvedValue({ _id: "credit-purchase-1" });
  mocks.usageCreate.mockResolvedValue([{ _id: "usage-1" }]);
  mocks.writeSettlementIntent.mockResolvedValue(undefined);
  mocks.removeSettlementIntent.mockResolvedValue(undefined);
});

test("credit-only usage bypasses personal and company AI package quotas", async () => {
  const usage = await withAiUsage({
    companyCode: "igen",
    userId: "507f1f77bcf86cd799439011",
    creditOnly: true,
  }, () => aiSubscriptionService.reserve(getAiUsageContext()!, "image", "google/gemini-nano-banana-2.1", { resolution: "1K" }));

  expect(mocks.userFindOne).not.toHaveBeenCalled();
  expect(mocks.userFindOneAndUpdate).not.toHaveBeenCalled();
  expect(mocks.periodFindOneAndUpdate).not.toHaveBeenCalled();
  expect(mocks.reserveCredit).toHaveBeenCalledWith("IGEN", 2, undefined);
  expect(mocks.usageCreate).toHaveBeenCalledWith([expect.objectContaining({
    companyCode: "IGEN", billingScope: "credit", creditPurchaseId: "credit-purchase-1", creditCost: 2,
  })], {});
  expect(usage).toEqual({ _id: "usage-1" });
});

test("nested assistant usage contexts retain the credit-only policy", () => {
  const creditOnly = withAiUsage({ companyCode: "igen", creditOnly: true }, () =>
    withAiUsage({ companyCode: "igen", userId: "user-1" }, () => getAiUsageContext()?.creditOnly));

  expect(creditOnly).toBe(true);
});

test("credit-only availability checks Credit even when package quota may exist", async () => {
  mocks.creditBalance.mockResolvedValue({ credits: 0 });

  await expect(withAiUsage({ companyCode: "igen", creditOnly: true }, () => aiSubscriptionService.available("igen", 1)))
    .rejects.toMatchObject({ code: "AI_SUBSCRIPTION_LIMIT" });
  expect(mocks.userFindOne).not.toHaveBeenCalled();
});

test("an already reserved assistant operation skips the legacy whole-unit precheck", async () => {
  mocks.creditBalance.mockResolvedValue({ credits: 0 });

  await expect(withAiUsage({ companyCode: "igen", creditOnly: true, billingDepth: 1 }, () => aiSubscriptionService.available("igen", 1)))
    .resolves.toMatchObject({ billingScope: "credit" });
});

test("releases ERP credits when the provider rejects the request", async () => {
  const reserve = vi.spyOn(aiSubscriptionService, "reserve").mockResolvedValue({ _id: "usage-failed" } as any);
  const finish = vi.spyOn(aiSubscriptionService, "finish").mockResolvedValue(undefined);

  await expect(withAiUsage({ companyCode: "acme", userId: "user-1" }, () =>
    billAiCall("video", "heygen:avatar_v", async () => {
      throw new Error("Insufficient API credits at provider");
    }, { durationSeconds: 10 }),
  )).rejects.toThrow("Insufficient API credits at provider");

  expect(reserve).toHaveBeenCalledWith(expect.objectContaining({ companyCode: "ACME", userId: "user-1" }), "video", "heygen:avatar_v", { durationSeconds: 10 });
  expect(mocks.writeSettlementIntent).toHaveBeenCalledWith(expect.objectContaining({ usageId: "usage-failed", companyCode: "ACME", success: false }));
  expect(finish).toHaveBeenCalledExactlyOnceWith("usage-failed", false);
  expect(mocks.removeSettlementIntent).toHaveBeenCalledWith("usage-failed");
});

test("commits ERP credits once HeyGen accepts the asynchronous video job", async () => {
  const reserve = vi.spyOn(aiSubscriptionService, "reserve").mockResolvedValue({ _id: "usage-accepted" } as any);
  const finish = vi.spyOn(aiSubscriptionService, "finish").mockResolvedValue(undefined);

  const accepted = await withAiUsage({ companyCode: "acme", userId: "user-1" }, () =>
    billAiCall("video", "heygen:avatar_v", async () => ({ videoId: "video-accepted", jobStatus: "processing" }), { durationSeconds: 10 }),
  );

  expect(accepted).toEqual({ videoId: "video-accepted", jobStatus: "processing" });
  expect(reserve).toHaveBeenCalledOnce();
  expect(mocks.writeSettlementIntent).toHaveBeenCalledWith(expect.objectContaining({ usageId: "usage-accepted", success: true }));
  expect(finish).toHaveBeenCalledExactlyOnceWith("usage-accepted", true);
});
