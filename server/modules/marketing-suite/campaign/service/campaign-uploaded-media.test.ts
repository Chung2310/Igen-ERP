import { beforeEach, expect, it, vi } from "vitest";
import { syncUploadedSlotMedia } from "./campaign-uploaded-media.service";
import { CampaignOrchestratorService } from "./agents/campaign-orchestrator.service";

const db = vi.hoisted(() => ({
  slot: { _id: "post", companyCode: "ABC", campaignId: "campaign", platform: "Facebook",
    marketingContentId: "copy", status: "awaiting_assets", scheduledAt: new Date(), updatedAt: new Date(), transitions: [] as object[] },
  campaign: { _id: "campaign", publishMode: "auto", status: "active" },
  content: { bodyText: "Nội dung đã viết", save: vi.fn() },
  ai: vi.fn(), upload: vi.fn(), ready: vi.fn(), failed: vi.fn(), notify: vi.fn(async () => {}),
  checkMedia: vi.fn(), enqueue: vi.fn(), generate: vi.fn(), publishDue: vi.fn(),
}));
vi.mock("mongoose", () => ({ default: { startSession: async () => ({
  withTransaction: (run: () => Promise<void>) => run(), endSession: vi.fn(),
}) } }));
vi.mock("../model/marketing-campaign-slot.model", () => {
  function apply(_filter: unknown, change: { $set: object; $push?: { transitions: object } }) {
    Object.assign(db.slot, change.$set);
    if (change.$push) db.slot.transitions.push(change.$push.transitions);
    return { matchedCount: 1, modifiedCount: 1 };
  }
  return { MarketingCampaignSlotModel: {
    findOne: () => ({ ...db.slot, lean: () => ({ ...db.slot }) }),
    findOneAndUpdate: (filter: unknown, change: Parameters<typeof apply>[1]) => {
      apply(filter, change);
      return { lean: () => db.slot };
    },
    updateOne: apply,
  } };
});
vi.mock("../model/marketing-campaign.model", () => ({ MarketingCampaignModel: { findOne: () => db.campaign } }));
vi.mock("../model/marketing-content.model", () => ({ MarketingContentModel: {
  findOne: () => db.content,
  updateOne: (_filter: unknown, change: { $set: object }) => {
    Object.assign(db.content, change.$set);
    return { matchedCount: 1 };
  },
} }));
vi.mock("../model/campaign-asset-order.model", () => ({}));
vi.mock("../worker-access", () => ({ guardCampaignSlot: async () => true }));
vi.mock("../queue/campaign-queue", () => ({ campaignQueueService: { addMediaJob: db.enqueue } }));
vi.mock("./campaign-scheduler.service", () => ({ scanAndEnqueueDuePublishSlots: db.publishDue }));
vi.mock("./campaign-slot-edit", () => ({}));
vi.mock("./campaign-prepare-lease", () => ({}));
vi.mock("./campaign-content-sheet.service", () => ({}));
vi.mock("./campaign-knowledge", () => ({}));
vi.mock("./candidate-selection.service", () => ({}));
vi.mock("./approval-notifier.service", () => ({ approvalNotifierService: { notifyPendingApproval: db.notify } }));
vi.mock("./agents/campaign-caption.service", () => ({ applyCampaignVideoCaption: vi.fn() }));
vi.mock("./agents/campaign-media-readiness", () => ({ assertCampaignMediaReady: db.checkMedia }));
vi.mock("./agents/campaign-utils", () => ({
  resolveFacebookCredentials: vi.fn(), loadAgentSkill: vi.fn(), syncCampaignContentReady: db.ready,
  syncCampaignContentFailure: db.failed, releaseWithFailure: vi.fn(),
}));
vi.mock("../../knowledge/service/ai-knowledge.service", () => ({}));
vi.mock("../../shared/socket", () => ({ broadcastEvent: vi.fn() }));
vi.mock("../../shared/service/ai-subscription.service", () => ({ getAiUsageContext: () => ({ slotId: "post" }) }));
vi.mock("../../shared/service/cloudinary.service", () => ({ cloudinaryService: { uploadMedia: db.upload } }));
vi.mock("../../shared/service/openrouter.service", () => ({ openrouterChat: db.ai }));
vi.mock("../../shared/service/tiktok.service", () => ({}));
vi.mock("../../shared/service/wallet.service", () => ({}));
vi.mock("../../shared/service/agents/researcher-agent.service", () => ({}));
vi.mock("../../shared/service/agents/media-creator-agent.service", () => ({ MediaCreatorAgentService: { createMedia: db.generate } }));
vi.mock("../../shared/service/agents/publisher-agent.service", () => ({}));
vi.mock("../../shared/service/agents/visual-analyst-agent.service", () => ({}));

beforeEach(() => {
  vi.clearAllMocks();
  db.slot.status = "awaiting_assets";
  db.slot.platform = "Facebook";
  db.slot.scheduledAt = new Date("2099-01-01T10:00:00Z");
  db.slot.transitions = [];
  db.campaign.publishMode = "auto";
  db.campaign.status = "active";
});

async function attach(mediaType: "image" | "video" = "image") {
  await syncUploadedSlotMedia({
    companyCode: "ABC", campaignId: "campaign", slotId: "post", postMediaUpload: true,
    expectedUpdatedAt: db.slot.updatedAt, mediaType, urls: ["https://res.cloudinary.com/test/file"],
  });
  expect(db.enqueue).toHaveBeenCalledWith("post");
  await CampaignOrchestratorService.orchestrateMedia("post", "lease");
}

it.each(["image", "video"] as const)("finishes a waiting post with a supplied %s without regrading copy", async type => {
  await attach(type);
  expect(db.slot.status).toBe("ready_to_publish");
  expect(db.ready).toHaveBeenCalledOnce();
  expect(db.checkMedia).toHaveBeenCalledOnce();
  expect(db.ai).not.toHaveBeenCalled();
  expect(db.upload).not.toHaveBeenCalled();
});

it.each(["manual", "auto"])("queues a late attachment once after saving the ready state (%s)", async mode => {
  db.campaign.publishMode = mode;
  db.slot.scheduledAt = new Date(0);
  const start = Date.now();
  await attach();
  expect(db.slot.scheduledAt.getTime()).toBeGreaterThanOrEqual(start);
  expect(db.ready).toHaveBeenCalledBefore(db.publishDue);
  expect(db.publishDue).toHaveBeenCalledExactlyOnceWith({ campaignId: "campaign", slotId: "post", platform: "Facebook" });
  expect(db.notify).not.toHaveBeenCalled();
});

it("can finish a draft attachment but cannot dispatch it until launch", async () => {
  db.campaign.status = "draft";
  db.slot.scheduledAt = new Date(0);
  await attach();
  expect(db.slot.status).toBe("ready_to_publish");
  expect(db.publishDue).not.toHaveBeenCalled();
  expect(db.slot.scheduledAt).toEqual(new Date(0));
});

it("keeps a future post on schedule without requiring a publish click", async () => {
  db.campaign.publishMode = "manual";
  const scheduledAt = db.slot.scheduledAt;
  await attach();
  expect(db.slot.status).toBe("ready_to_publish");
  expect(db.slot.scheduledAt).toEqual(scheduledAt);
  expect(db.publishDue).not.toHaveBeenCalled();
  expect(db.notify).not.toHaveBeenCalled();
});

it("retains TikTok creator consent even on a late upload", async () => {
  db.slot.platform = "TikTok";
  db.slot.scheduledAt = new Date(0);
  await attach("video");
  expect(db.slot.status).toBe("pending_approval");
  expect(db.publishDue).not.toHaveBeenCalled();
  expect(db.notify).toHaveBeenCalledOnce();
  expect(db.ready).not.toHaveBeenCalled();
});

it("prepares a text post without editorial review", async () => {
  Object.assign(db.slot, { status: "verifying", mediaType: "text", mediaSource: "none" });
  await CampaignOrchestratorService.orchestrateVerify("post", "lease");
  expect(db.slot.status).toBe("ready_to_publish");
  expect(db.ai).not.toHaveBeenCalled();
  expect(db.checkMedia).toHaveBeenCalledOnce();
});

it("finishes generated media without scheduling a second AI review", async () => {
  Object.assign(db.slot, { status: "generating_media", mediaType: "image", mediaSource: "ai" });
  await CampaignOrchestratorService.orchestrateMedia("post", "lease");
  expect(db.generate).toHaveBeenCalledOnce();
  expect(db.slot.status).toBe("ready_to_publish");
  expect(db.ai).not.toHaveBeenCalled();
  expect(db.checkMedia).toHaveBeenCalledOnce();
});

it("keeps an unusable attachment out of the publish queue", async () => {
  db.slot.scheduledAt = new Date(0);
  db.checkMedia.mockRejectedValueOnce(new Error("Ảnh không hợp lệ"));
  await attach();
  expect(db.slot.status).toBe("needs_attention");
  expect(db.failed).toHaveBeenCalledOnce();
  expect(db.publishDue).not.toHaveBeenCalled();
  expect(db.ready).not.toHaveBeenCalled();
});

it.each(["image", "video"] as const)("replaces ready media with %s without reusing approval", async type => {
  const oldType = type === "image" ? "video" : "image";
  Object.assign(db.slot, { status: "ready_to_publish", mediaType: oldType, mediaSource: "ai" });
  Object.assign(db.content, { imageUrl: "old", videoUrl: "old" });
  const scheduledAt = db.slot.scheduledAt;
  const bodyText = db.content.bodyText;
  await attach(type);
  expect(db.slot).toMatchObject({ status: "pending_approval", mediaType: type, scheduledAt });
  expect(db.content).toMatchObject({ bodyText, mediaType: type, [oldType + "Url"]: "", [type + "Url"]: "https://res.cloudinary.com/test/file" });
  expect(db.publishDue).not.toHaveBeenCalled();
  expect(db.generate).not.toHaveBeenCalled();
});

it("keeps a replacement in draft ready for launch", async () => {
  db.slot.status = "ready_to_publish";
  db.campaign.status = "draft";
  db.campaign.publishMode = "manual";
  await attach("video");
  expect(db.slot.status).toBe("ready_to_publish");
  expect(db.publishDue).not.toHaveBeenCalled();
});

it("rejects a replacement after campaign completion", async () => {
  db.slot.status = "ready_to_publish";
  db.campaign.status = "completed";
  await expect(attach()).rejects.toThrow("Chiến dịch đã kết thúc");
  expect(db.enqueue).not.toHaveBeenCalled();
});

it("keeps a second replacement pending approval even in auto mode", async () => {
  db.slot.status = "pending_approval";
  await attach("video");
  expect(db.slot.status).toBe("pending_approval");
  expect(db.publishDue).not.toHaveBeenCalled();
});
