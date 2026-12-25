import mongoose from "mongoose";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import { expect, it, vi } from "vitest";
import { marketingCampaignService } from "./marketing-campaign.service";
import { CampaignOrchestratorService } from "./agents/campaign-orchestrator.service";
import { MarketingCampaignSlotModel } from "../model/marketing-campaign-slot.model";
import { MarketingContentModel } from "../model/marketing-content.model";
import { scanAndEnqueueDuePublishSlots, scanAndEnqueueDueSlots } from "./campaign-scheduler.service";
import { marketingCampaignFacebookWorkerService } from "./marketing-campaign-facebook-worker.service";
import { defaultStudioPlan } from "../../../../../shared/marketing-suite/campaign-studio";

const mocks = vi.hoisted(() => ({
  prepare: vi.fn(), publish: vi.fn(), write: vi.fn(async () => ({
    title: "Bình Trúc", bodyText: "Cách vệ sinh bình giữ nhiệt.", outline: "", mediaPrompt: "", voiceScript: "",
  })),
}));
vi.mock("../../shared/access", () => ({ companyModuleEnabled: async () => true }));
vi.mock("../../../../model/company.model", () => ({ CompanyModel: {
  find: () => ({ select: () => ({ lean: async () => [{ code: "TEST" }] }) }),
} }));
vi.mock("../../../../service/erp-features", () => ({ includesCompleteFeatures: () => true }));
vi.mock("../../shared/socket", () => ({ broadcastEvent: vi.fn() }));
vi.mock("../queue/campaign-queue", () => ({ campaignQueueService: {
  addPrepareJob: mocks.prepare, addPublishJob: mocks.publish,
} }));
vi.mock("../../shared/service/metrics-sync.service", () => ({}));
vi.mock("../../shared/service/ai-subscription.service", () => ({
  aiSubscriptionService: { available: async () => ({ remaining: 500 }) },
  attachAiUsageToCampaign: vi.fn(), getAiUsageContext: () => ({ slotId: mocks.prepare.mock.calls[0]?.[0] }),
}));
vi.mock("../../shared/service/gemini.service", () => ({ geminiService: {
  conductWebResearch: async () => "",
  generateScheduledCampaign: async () => ({
    campaignTitle: "Bình Trúc", contentPillars: ["Hướng dẫn"],
    slots: [{ topicBrief: "Vệ sinh bình", pillar: "Hướng dẫn", objective: "Hỗ trợ", mediaType: "text" }],
  }),
} }));
vi.mock("./agents/campaign-matrix-generator.service", () => ({ CampaignMatrixGeneratorService: { generateMatrix: async () => [] } }));
vi.mock("./campaign-knowledge", () => ({ campaignKnowledgeScope: () => ({}), loadCampaignKnowledge: () => "", withCampaignKnowledge: (s: string) => s }));
vi.mock("../../knowledge/service/ai-knowledge.service", () => ({ aiKnowledgeService: { searchRelevantContext: async () => ({ items: [] }) } }));
vi.mock("./campaign-content-sheet.service", () => ({ campaignContentSheetService: { getWorkerInput: async () => ({}) } }));
vi.mock("../../shared/service/wallet.service", () => ({ API_COSTS: {}, walletService: { checkBalance: vi.fn() } }));
vi.mock("../../shared/service/agents/researcher-agent.service", () => ({ ResearcherAgentService: {
  fingerprint: () => "test", research: async () => ({ fingerprint: "test", context: "", billedAt: new Date() }),
} }));
vi.mock("./candidate-selection.service", () => ({ CandidateSelectionService: { write: mocks.write } }));
vi.mock("./approval-notifier.service", () => ({}));
vi.mock("../../shared/service/agents/media-creator-agent.service", () => ({}));
vi.mock("../../shared/service/agents/publisher-agent.service", () => ({}));
vi.mock("../../shared/service/agents/visual-analyst-agent.service", () => ({}));
vi.mock("../../shared/service/agents/qc-agent.service", () => ({ QcAgentService: { verify: async () => ({ passed: true }) } }));

it.each([
  { campaignType: "campaign", publishOnLaunch: false, publishNow: false },
  { campaignType: "single", publishOnLaunch: true, publishNow: false },
  { campaignType: "single", publishOnLaunch: false, publishNow: true },
] as const)("prepares a draft and publishes only after launch for %o", async input => {
  vi.clearAllMocks();
  const mongo = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  vi.stubEnv("DISABLE_LOCAL_MOCKS", "true");
  try {
    await mongoose.connect(mongo.getUri());
    const { campaign } = await marketingCampaignService.create("TEST", "tester", {
      ...input, startDate: "2099-01-01", endDate: "2099-01-01", postingTimes: ["09:00"],
      postsPerDay: 1, platforms: ["Facebook"], sourceBrief: "Bình Trúc", imageMode: "order", mediaPolicy: "text", publishMode: "auto",
    });
    expect(campaign).toMatchObject({ status: "draft", prepareInDraft: true });
    expect(mocks.prepare).toHaveBeenCalledOnce();
    const id = mocks.prepare.mock.calls[0][0];
    const campaignId = String(campaign._id);
    const lease = { lockId: "test", lockExpiresAt: new Date(Date.now() + 60000) };
    await MarketingCampaignSlotModel.updateOne({ _id: id, status: "queued" }, { $set: { ...lease, status: "generating" } });
    await CampaignOrchestratorService.orchestratePrepare(id, lease.lockId);
    const post = await MarketingContentModel.findOne({ campaignSlotId: id }).lean();
    expect(post?.bodyText).toBe("Cách vệ sinh bình giữ nhiệt.");
    await MarketingCampaignSlotModel.updateOne({ _id: id, status: "verifying" }, { $set: lease });
    await CampaignOrchestratorService.orchestrateVerify(id, lease.lockId);
    const slot = await MarketingCampaignSlotModel.findById(id).lean();
    expect(slot?.status).toBe("ready_to_publish");
    await MarketingCampaignSlotModel.updateOne({ _id: id }, { $set: { scheduledAt: new Date(0) } });
    expect((await scanAndEnqueueDuePublishSlots({ campaignId })).enqueued).toBe(0);
    expect((await marketingCampaignFacebookWorkerService.publishDueSlots()).claimed).toBe(0);
    expect(mocks.publish).not.toHaveBeenCalled();
    if (input.campaignType === "campaign") {
      await MarketingCampaignSlotModel.updateOne({ _id: id }, { $set: { scheduledAt: slot!.scheduledAt } });
    }
    const launched = await marketingCampaignService.activate("TEST", campaignId);
    expect(launched.campaign.status).toBe("active");
    expect(mocks.publish).toHaveBeenCalledTimes(input.campaignType === "single" ? 1 : 0);
    expect(mocks.prepare).toHaveBeenCalledOnce();
    expect(mocks.write).toHaveBeenCalledOnce();
    await MarketingCampaignSlotModel.updateOne({ _id: id }, { $set: { scheduledAt: new Date(0) } });
    await scanAndEnqueueDuePublishSlots({ campaignId });
    expect(mocks.publish).toHaveBeenCalledExactlyOnceWith(id);
    expect(await MarketingContentModel.countDocuments({ campaignSlotId: id })).toBe(1);

    if (input.campaignType === "single") return;
    const studio = await marketingCampaignService.create("TEST", "tester", {
      campaignType: "campaign", startDate: "2099-01-02", endDate: "2099-01-02", postingTimes: ["09:00"],
      postsPerDay: 1, platforms: ["Facebook"], sourceBrief: "Bình Trúc", imageMode: "ai", publishMode: "auto",
      aiMediaTypes: ["image"], studioPlans: [defaultStudioPlan(1, "image", "1:1")],
    });
    expect(studio.campaign).toMatchObject({ status: "draft", prepareInDraft: true });
    const studioId = String(studio.campaign._id);
    const writing = await MarketingCampaignSlotModel.findOneAndUpdate(
      { campaignId: studioId, status: "queued" }, { $set: { ...lease, status: "writing" } }, { returnDocument: "after" },
    );
    expect(writing).toBeTruthy();
    await marketingCampaignService.activate("TEST", studioId);
    expect(await MarketingCampaignSlotModel.findById(writing!._id).lean()).toMatchObject({ status: "writing", lockId: "test" });
    expect(mocks.prepare).toHaveBeenCalledTimes(2);
    expect(mocks.publish).toHaveBeenCalledTimes(1);
  } finally {
    vi.unstubAllEnvs();
    await mongoose.disconnect();
    await mongo.stop();
  }
}, 120000);

it("stops automatic preparation after a provider timeout and waits for manual retry", async () => {
  vi.clearAllMocks();
  const mongo = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  vi.stubEnv("DISABLE_LOCAL_MOCKS", "true");
  try {
    await mongoose.connect(mongo.getUri());
    const { campaign } = await marketingCampaignService.create("TEST", "tester", {
      campaignType: "campaign", startDate: "2099-01-01", endDate: "2099-01-01", postingTimes: ["09:00"],
      postsPerDay: 1, platforms: ["Facebook"], sourceBrief: "Test", imageMode: "order", mediaPolicy: "text", publishMode: "auto",
    });
    const id = mocks.prepare.mock.calls[0][0];
    mocks.write.mockRejectedValueOnce(new DOMException("timed out", "TimeoutError"));
    await MarketingCampaignSlotModel.updateOne({ _id: id }, { $set: { status: "generating", lockId: "test", lockExpiresAt: new Date(Date.now() + 60000) } });
    await CampaignOrchestratorService.orchestratePrepare(id, "test");
    expect(await MarketingCampaignSlotModel.findById(id).lean()).toMatchObject({
      status: "needs_attention", lockId: null, lastError: { type: "provider", message: expect.stringContaining("phí AI") },
    });
    await MarketingCampaignSlotModel.updateOne({ _id: id }, { $set: { prepareAt: new Date(0) } });
    await scanAndEnqueueDueSlots({ campaignId: String(campaign._id) });
    expect(mocks.prepare).toHaveBeenCalledOnce();
    expect(mocks.publish).not.toHaveBeenCalled();
  } finally {
    vi.unstubAllEnvs();
    await mongoose.disconnect();
    await mongo.stop();
  }
}, 120000);
