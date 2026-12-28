import mongoose, { Types } from "mongoose";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import { expect, it, vi } from "vitest";
import { campaignContentSheetService as sheet } from "./campaign-content-sheet.service";
import { MarketingCampaignModel } from "../model/marketing-campaign.model";
import { MarketingCampaignSlotModel } from "../model/marketing-campaign-slot.model";
import { MarketingContentModel } from "../model/marketing-content.model";
import { CampaignSheetRevisionModel, CampaignSheetRowModel } from "../model/campaign-content-sheet.model";

vi.mock("../../knowledge/service/ai-knowledge.service", () => ({ aiKnowledgeService: {} }));
vi.mock("../../shared/service/openrouter.service", () => ({}));
vi.mock("../../shared/service/ai-subscription.service", () => ({}));
vi.mock("../../shared/service/wallet.service", () => ({ walletService: {} }));

it("saves initial and repeated post edits atomically and rejects stale edits", async () => {
  const mongo = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  try {
    await mongoose.connect(mongo.getUri());
    const campaign = new Types.ObjectId(), slot = new Types.ObjectId(), content = new Types.ObjectId();
    const companyCode = "TEST", campaignId = String(campaign), slotId = String(slot);
    await MarketingCampaignModel.collection.insertOne({ _id: campaign, companyCode, title: "Demo", status: "draft",
      prepareInDraft: true, timezone: "Asia/Ho_Chi_Minh", platforms: ["Facebook"] });
    await MarketingCampaignSlotModel.collection.insertOne({ _id: slot, companyCode, campaignId: campaign,
      status: "ready_to_publish", platform: "Facebook", marketingContentId: content, scheduledAt: new Date(), updatedAt: new Date() });
    await MarketingContentModel.collection.insertOne({ _id: content, companyCode, campaignId, campaignSlotId: slot,
      title: "Tiêu đề", bodyText: "Bản đầu" });
    const save = (expectedRevision: number, value: string) => sheet.updateRow(companyCode, campaignId, slotId, "tester", {
      expectedRevision, changes: [{ key: "bodyText", value }],
    });
    expect((await sheet.getSheet(companyCode, campaignId)).rows[0].revision).toBe(0);
    const sibling = new Types.ObjectId();
    await MarketingCampaignSlotModel.collection.insertOne({ _id: sibling, companyCode, campaignId: campaign,
      status: "writing", platform: "Facebook", lockId: "worker", lockExpiresAt: new Date(Date.now() + 60000),
      scheduledAt: new Date(Date.now() + 3600000), updatedAt: new Date() });
    await expect(save(0, "Bản mới")).resolves.toMatchObject({ revision: 1 });
    expect((await MarketingCampaignSlotModel.findById(sibling).lean())?.lockId).toBe("worker");
    await MarketingCampaignSlotModel.updateOne({ _id: sibling }, { $set: { status: "ready_to_publish", lockId: null, lockExpiresAt: null } });
    await expect(save(1, "Bản cuối")).resolves.toMatchObject({ revision: 2 });
    await expect(save(1, "Bản cũ")).rejects.toMatchObject({ statusCode: 409 });
    expect((await sheet.getSheet(companyCode, campaignId)).rows[0].system.bodyText).toBe("Bản cuối");
    expect(await CampaignSheetRowModel.findOne({ slotId }).lean()).toMatchObject({ revision: 2 });
    expect(await CampaignSheetRevisionModel.countDocuments({ campaignId })).toBe(2);
    expect((await MarketingCampaignSlotModel.findById(slot).lean())?.lockId).toBeFalsy();
  } finally {
    await mongoose.disconnect();
    await mongo.stop();
  }
}, 30000);
