import mongoose from "mongoose";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CampaignOrchestratorService } from "./campaign-orchestrator.service";

const m = vi.hoisted(() => ({
  slot: vi.fn(), campaign: vi.fn(), verify: vi.fn(), update: vi.fn(), due: vi.fn(),
  claim: vi.fn(), enqueue: vi.fn(), end: vi.fn(), failure: vi.fn(),
}));
vi.mock("../../../shared/service/ai-subscription.service", () => ({ getAiUsageContext: () => ({ slotId: "s" }) }));
vi.mock("../../worker-access", () => ({ guardCampaignSlot: async () => true }));
vi.mock("../../../shared/socket", () => ({ broadcastEvent: vi.fn() }));
vi.mock("../../../shared/service/agents/qc-agent.service", () => ({ QcAgentService: { verify: m.verify } }));
vi.mock("./campaign-utils", () => ({
  syncCampaignContentReady: vi.fn(), syncCampaignContentFailure: vi.fn(), releaseWithFailure: m.failure,
}));
vi.mock("../../model/marketing-campaign-slot.model", () => ({ MarketingCampaignSlotModel: {
  findOne: m.slot, updateOne: m.update, find: m.due, findOneAndUpdate: m.claim,
} }));
vi.mock("../../model/marketing-campaign.model", () => ({ MarketingCampaignModel: {
  findOne: m.campaign, find: () => ({ select: () => ({ lean: async () => [{ _id: "c", companyCode: "org" }] }) }),
} }));
vi.mock("../../../../../model/company.model", () => ({ CompanyModel: {
  find: () => ({ select: () => ({ lean: async () => [{ code: "org" }] }) }),
} }));
vi.mock("../../../../../service/erp-features", () => ({ includesCompleteFeatures: () => true }));
vi.mock("../../queue/campaign-queue", () => ({ campaignQueueService: { addPublishJob: m.enqueue } }));
vi.mock("../campaign-recovery.service", () => ({ recoverCampaignSlots: vi.fn() }));
vi.mock("../../../shared/service/metrics-sync.service", () => ({ MetricsSyncService: {} }));

const verify = () => CampaignOrchestratorService.orchestrateVerify("s", "lock");
const slot = { _id: "s", campaignId: "c", companyCode: "org", platform: "Facebook", scheduledAt: new Date(0) };
const campaign = { status: "active", publishWhenReady: true, campaignType: "single", publishMode: "auto" };

beforeEach(() => {
  vi.spyOn(mongoose, "startSession").mockResolvedValue({
    withTransaction: (fn: () => Promise<void>) => fn(), endSession: m.end,
  } as unknown as mongoose.ClientSession);
  m.slot.mockResolvedValue(slot);
  m.campaign.mockResolvedValue(campaign);
  m.verify.mockResolvedValue({ passed: true, score: 9 });
  m.update.mockResolvedValue({ modifiedCount: 1 });
  m.due.mockReturnValue({ sort: () => ({ limit: async () => [slot] }) });
  m.claim.mockResolvedValue(slot);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
  expect(m.failure).not.toHaveBeenCalled();
});

it.each(["Facebook", "Zalo"])("queues only the verified %s slot after commit even after long generation", async platform => {
  m.slot.mockResolvedValue({ ...slot, platform });
  const start = Date.now();
  await verify();
  expect(m.update.mock.calls[0][1].$set.scheduledAt.getTime()).toBeGreaterThanOrEqual(start);
  expect(m.due).toHaveBeenCalledWith(expect.objectContaining({ _id: "s", platform, status: "ready_to_publish" }));
  expect(m.end).toHaveBeenCalledBefore(m.enqueue);
  expect(m.enqueue).toHaveBeenCalledExactlyOnceWith("s");
});

it.each([
  [{ publishWhenReady: false }, {}], [{ publishMode: "manual" }, {}], [{ campaignType: "campaign" }, {}],
  [{}, { platform: "TikTok" }], [{}, { awaitingIgenCut: true }], [{}, { scheduledAt: new Date("2100-01-01") }],
])("respects campaign mode and schedule %o %o", async (mode, overrides) => {
  m.campaign.mockResolvedValue({ ...campaign, ...mode });
  m.slot.mockResolvedValue({ ...slot, ...overrides });
  await verify();
  expect(m.update.mock.calls[0][1].$set).not.toHaveProperty("scheduledAt");
  expect(m.due).not.toHaveBeenCalled();
});

it("holds failed QC for review", async () => {
  m.verify.mockResolvedValue({ passed: false, reasons: ["check"] });
  await verify();
  expect(m.update.mock.calls[0][1].$set.status).toBe("needs_attention");
  expect(m.enqueue).not.toHaveBeenCalled();
});

it("does not duplicate publication when another scan claims the post first", async () => {
  m.claim.mockResolvedValue(null);
  await verify();
  expect(m.claim).toHaveBeenCalledOnce();
  expect(m.enqueue).not.toHaveBeenCalled();
});

it("releases an unstarted reservation when enqueue fails", async () => {
  m.enqueue.mockRejectedValueOnce(new Error("queue unavailable"));
  await verify();
  expect(m.update).toHaveBeenLastCalledWith(
    { _id: "s", status: "publishing", lockId: null, publishRequestedAt: { $exists: false } },
    expect.objectContaining({ $set: { status: "ready_to_publish" } }),
  );
});
