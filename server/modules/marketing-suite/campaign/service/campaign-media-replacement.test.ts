import mongoose, { Types } from "mongoose";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import { expect, it, vi } from "vitest";
import { MarketingCampaignModel } from "../model/marketing-campaign.model";
import { MarketingCampaignSlotModel } from "../model/marketing-campaign-slot.model";
import { MarketingContentModel } from "../model/marketing-content.model";
import { syncUploadedSlotMedia } from "./campaign-uploaded-media.service";
import { CampaignOrchestratorService } from "./agents/campaign-orchestrator.service";

const job = vi.hoisted(() => ({ slotId: "", enqueue: vi.fn(), publish: vi.fn() }));
vi.mock("../worker-access", () => ({ guardCampaignSlot: async () => true }));
vi.mock("../queue/campaign-queue", () => ({ campaignQueueService: { addMediaJob: job.enqueue } }));
vi.mock("./campaign-scheduler.service", () => ({ scanAndEnqueueDuePublishSlots: job.publish }));
vi.mock("./campaign-slot-edit", () => ({}));
vi.mock("./campaign-prepare-lease", () => ({}));
vi.mock("./campaign-content-sheet.service", () => ({}));
vi.mock("./campaign-knowledge", () => ({}));
vi.mock("./candidate-selection.service", () => ({}));
vi.mock("./approval-notifier.service", () => ({ approvalNotifierService: { notifyPendingApproval: async () => {} } }));
vi.mock("./agents/campaign-caption.service", () => ({ applyCampaignVideoCaption: vi.fn() }));
vi.mock("./agents/campaign-utils", () => ({ releaseWithFailure: async (_id: string, _lock: string, _phase: string, error: Error) => { throw error; } }));
vi.mock("../../shared/socket", () => ({ broadcastEvent: vi.fn() }));
vi.mock("../../shared/service/ai-subscription.service", () => ({ getAiUsageContext: () => job }));
vi.mock("../../shared/service/openrouter.service", () => ({}));
vi.mock("../../shared/service/wallet.service", () => ({}));
vi.mock("../../shared/service/agents/media-creator-agent.service", () => ({}));
vi.mock("../../shared/service/agents/publisher-agent.service", () => ({}));
vi.mock("../../shared/service/agents/researcher-agent.service", () => ({}));
vi.mock("../../shared/service/agents/visual-analyst-agent.service", () => ({}));

it("persists image to video and back on the same post and rejects stale saves", async () => {
  const mongo = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  try {
    await mongoose.connect(mongo.getUri());
    const campaign = new Types.ObjectId(), slot = new Types.ObjectId(), content = new Types.ObjectId();
    const companyCode = "TEST", campaignId = String(campaign), slotId = String(slot);
    job.slotId = slotId;
    const scheduledAt = new Date("2099-02-10T11:00:00Z"), original = new Date("2025-01-01");
    const copy = { title: "Demo", bodyText: "Nội dung gốc" };
    await MarketingCampaignModel.collection.insertOne({ _id: campaign, companyCode, status: "active", publishMode: "auto" });
    await MarketingCampaignSlotModel.collection.insertOne({ _id: slot, companyCode, campaignId: campaign,
      status: "ready_to_publish", platform: "Facebook", marketingContentId: content, scheduledAt, updatedAt: original,
      mediaType: "image", mediaSource: "ai", approvedAt: original, studioPlan: { tool: "image" } });
    await MarketingContentModel.collection.insertOne({ _id: content, companyCode, campaignId, campaignSlotId: slot,
      ...copy, channel: "Facebook", contentType: "post", imageUrl: "old.jpg", mediaType: "image" });
    const replace = (mediaType: "image" | "video", url: string, expectedUpdatedAt: Date) =>
      syncUploadedSlotMedia({ companyCode, campaignId, slotId, postMediaUpload: true, mediaType, urls: [url], expectedUpdatedAt });
    for (const type of ["video", "image"] as const) {
      const url = "https://res.cloudinary.com/test/" + (type === "video" ? "clip.mp4" : "new.png");
      const before = await MarketingCampaignSlotModel.findById(slot).lean();
      await replace(type, url, before!.updatedAt!);
      expect(job.enqueue).toHaveBeenCalledWith(slotId);
      await MarketingCampaignSlotModel.updateOne({ _id: slot, status: "generating_media" }, { $set: { lockId: "test" } });
      await CampaignOrchestratorService.orchestrateMedia(slotId, "test");
      await expect(replace("image", "https://res.cloudinary.com/test/stale.jpg", original)).rejects.toMatchObject({ statusCode: 409 });
      const saved = await MarketingCampaignSlotModel.findById(slot).lean();
      expect(saved).toMatchObject({ scheduledAt, status: "pending_approval", mediaType: type, realImageDirectUrls: [url] });
      expect(saved?.approvedAt).toBeUndefined();
      expect(saved?.studioPlan).toBeUndefined();
      expect(await MarketingContentModel.findById(content).lean()).toMatchObject({ ...copy, mediaType: type,
        mediaUrls: [url], videoUrl: type === "video" ? url : "", imageUrl: type === "image" ? url : "" });
    }
    expect(job.enqueue).toHaveBeenCalledTimes(2);
    expect(job.publish).not.toHaveBeenCalled();
  } finally {
    await mongoose.disconnect();
    await mongo.stop();
  }
}, 30000);
