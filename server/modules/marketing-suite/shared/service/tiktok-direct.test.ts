import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { MarketingContentModel } from "../../campaign/model/marketing-content.model";
import { MarketingCampaignSlotModel } from "../../campaign/model/marketing-campaign-slot.model";
import { SocialIntegrationModel } from "../model/social-integration.model";
import { UserModel } from "../../../../model/user.model";
import { notificationService } from "../../../../service/notification.service";
import { cloudinaryService } from "./cloudinary.service";
import { tiktokService } from "./tiktok.service";

vi.mock("../socket", () => ({ broadcastEvent: vi.fn() }));
vi.mock("../../campaign/service/marketing-campaign.service", () => ({
  marketingCampaignService: { syncCampaignStatusAndStats: vi.fn() },
}));
let mongo: MongoMemoryServer;
const oid = () => new mongoose.Types.ObjectId();
const videoUrl = "https://res.cloudinary.com/demo/video/upload/video.mp4";
const base = {
  companyCode: "ERP", userId: String(oid()), caption: "Caption", videoUrl, privacyLevel: "SELF_ONLY",
  options: { videoDurationSeconds: 20, consentAccepted: true, allowComment: false, isAigc: true },
  integrationIds: [String(oid())],
};
const cardData = { companyCode: "ERP", title: "Demo", channel: "TikTok" as const, contentType: "Video", bodyText: "Caption", videoUrl };
const request = vi.fn();
const response = (data: unknown) => Response.json({ data, error: { code: "ok" } });
const creator = () => response({ creator_nickname: "Tester", creator_username: "test",
  privacy_level_options: ["SELF_ONLY"], max_video_post_duration_sec: 60 });
const publish = (id: string) => request.mockResolvedValueOnce(creator()).mockResolvedValueOnce(response({ publish_id: id }));
const event = (id: string, status: string) => tiktokService.processWebhook({
  event: "post.publish." + status, content: JSON.stringify({ publish_id: id, fail_reason: "bad video" }),
});
beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
}, 60000);
afterAll(async () => { await mongoose.disconnect(); await mongo.stop(); });
beforeEach(() => {
  vi.stubEnv("APP_URL", "https://erp.example.test");
  vi.stubEnv("DISABLE_LOCAL_MOCKS", "true");
  vi.stubEnv("TELEGRAM_CHAT_ID", "");
  vi.stubGlobal("fetch", request.mockReset());
  vi.spyOn(SocialIntegrationModel, "findById").mockResolvedValue({
    isConnected: true, companyCode: "ERP", platform: "TikTok", accessToken: "test-token", username: "demo",
  } as never);
  vi.spyOn(cloudinaryService, "getVideoDurationSeconds").mockResolvedValue(20);
});
afterEach(async () => {
  vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks();
  await MarketingContentModel.deleteMany({});
});

it("claims a video once and reconciles a missing webhook without submitting a second video", async () => {
  const card = await MarketingContentModel.create(cardData);
  const input = { ...base, cardId: String(card._id) };
  publish("pending-1");
  const results = await Promise.allSettled([tiktokService.submitPost(input), tiktokService.submitPost(input)]);
  expect(results.filter(item => item.status === "fulfilled")).toHaveLength(1);
  expect(request).toHaveBeenCalledTimes(2);
  expect(JSON.parse(request.mock.calls[1][1].body)).toMatchObject({
    post_info: { title: "Caption", privacy_level: "SELF_ONLY", disable_comment: true, is_aigc: true },
    source_info: { source: "PULL_FROM_URL" },
  });
  expect(await MarketingContentModel.findById(card._id)).toMatchObject({ status: "processing", tiktokPublishId: "pending-1" });
  request.mockResolvedValueOnce(response({ status: "PUBLISH_COMPLETE" }));
  expect(await tiktokService.reconcilePendingPublishes()).toMatchObject({ published: 1, errors: 0 });
  await event("pending-1", "failed");
  expect((await MarketingContentModel.findById(card._id))?.status).toBe("published");
  await expect(tiktokService.submitPost(input)).rejects.toMatchObject({ statusCode: 409 });
});

it("keeps campaign outcomes separate and retries only the failed account", async () => {
  const slot = oid();
  const card = await MarketingContentModel.create({ ...cardData, campaignSlotId: slot, campaignId: String(oid()) });
  await MarketingCampaignSlotModel.collection.insertOne({ _id: slot, companyCode: "ERP", status: "publishing",
    marketingContentId: card._id, lockId: "lease", campaignId: oid() } as never);
  const input = { ...base, cardId: String(card._id), integrationIds: [...base.integrationIds, String(oid())] };
  await expect(tiktokService.submitPost(input)).rejects.toMatchObject({ statusCode: 409 });
  const campaignInput = { ...input, slotId: String(slot), userId: undefined };
  publish("first"); publish("second");
  expect(await tiktokService.submitPost(campaignInput)).toMatchObject({ status: "pending" });
  await event("first", "complete");
  expect((await MarketingContentModel.findById(card._id))?.status).toBe("processing");
  await event("second", "failed");
  expect(await MarketingCampaignSlotModel.findById(slot)).toMatchObject({ status: "needs_attention", lockId: null });
  await MarketingCampaignSlotModel.updateOne({ _id: slot }, { $set: { status: "publishing" } });
  publish("retry");
  await tiktokService.submitPost(campaignInput);
  expect(request).toHaveBeenCalledTimes(6);
  await event("second", "failed");
  await event("retry", "complete");
  expect((await MarketingContentModel.findById(card._id))?.status).toBe("published");
  expect((await MarketingCampaignSlotModel.findById(slot))?.status).toBe("published");
});

it("rejects another company, changed video and missing consent without contacting TikTok", async () => {
  const card = await MarketingContentModel.create(cardData);
  const input = { ...base, cardId: String(card._id) };
  await expect(tiktokService.submitPost({ ...input, companyCode: "B" })).rejects.toMatchObject({ statusCode: 409 });
  await expect(tiktokService.submitPost({ ...input, videoUrl: videoUrl + "2" })).rejects.toMatchObject({ statusCode: 409 });
  await expect(tiktokService.submitPost({ ...input, options: {} })).rejects.toThrow("điều khoản");
  expect(request).not.toHaveBeenCalled();
});

it("notifies the company account owner on lost posting rights without submitting a video", async () => {
  const card = await MarketingContentModel.create(cardData);
  const owner = oid();
  await SocialIntegrationModel.collection.insertOne({ _id: new mongoose.Types.ObjectId(base.integrationIds[0]),
    platform: "TikTok", companyCode: "ERP", displayName: "Demo", createdBy: String(owner) } as never);
  await UserModel.collection.insertOne({ _id: owner, email: "test@example.com", companyCode: "ERP" } as never);
  const notify = vi.spyOn(notificationService, "createNotification").mockResolvedValue({} as never);
  request.mockResolvedValueOnce(Response.json({ error: { code: "scope_not_authorized" } }, { status: 401 }));
  await expect(tiktokService.submitPost({ ...base, cardId: String(card._id) })).rejects.toThrow("video.publish");
  expect(request).toHaveBeenCalledTimes(1);
  expect(notify).toHaveBeenCalledWith(expect.objectContaining({ recipientUid: String(owner), companyCode: "ERP" }));
  expect((await MarketingContentModel.findById(card._id))?.status).toBe("failed");
});

it("keeps the account connected when refreshing a token temporarily fails", async () => {
  const card = await MarketingContentModel.create(cardData);
  vi.mocked(SocialIntegrationModel.findById).mockResolvedValue({
    isConnected: true, companyCode: "ERP", platform: "TikTok", accessToken: "old", refreshToken: "refresh",
    tokenExpiredAt: new Date(1), username: "demo",
  } as never);
  const disconnect = vi.spyOn(SocialIntegrationModel, "findByIdAndUpdate");
  const notify = vi.spyOn(notificationService, "createNotification");
  request.mockRejectedValueOnce(new Error("timeout"));
  await expect(tiktokService.submitPost({ ...base, cardId: String(card._id) })).rejects.toThrow("thử lại sau");
  expect(disconnect).not.toHaveBeenCalled();
  expect(notify).not.toHaveBeenCalled();
  expect(request).toHaveBeenCalledTimes(1);
});
