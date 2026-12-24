import { createHmac } from "node:crypto";
import type { Request, Response } from "express";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { tiktokController } from "../../shared/controller/tiktok.controller";
import { tiktokMessengerController } from "../controller/tiktok-messenger.controller";
import { SocialIntegrationModel } from "../../shared/model/social-integration.model";
import { UserModel } from "../../../../model/user.model";
import { TikTokConversationModel, TikTokMessageModel } from "../model/tiktok-messenger.model";
import { aiAutoReplyService } from "./ai-auto-reply.service";

vi.mock("../../shared/access", () => ({ companyModuleEnabled: async () => true }));
vi.mock("./ai-auto-reply.service", () => ({ aiAutoReplyService: { triggerAutoReply: vi.fn(async () => {}) } }));
vi.mock("../../shared/socket", () => ({ emitToMessengerAccount: vi.fn() }));

let mongo: MongoMemoryServer;
const userId = new mongoose.Types.ObjectId();
const incoming = {
  from: "customer", to: "shop", from_user: { id: "buyer-id", role: "personal_account" },
  to_user: { id: "business-id", role: "business_account" }, type: "text", text: { body: "Xin chào" },
  timestamp: 1780000000123, message_id: "msg-1", conversation_id: "thread-1",
};

beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  vi.stubEnv("TIKTOK_BUSINESS_CLIENT_SECRET", "example-secret");
  await UserModel.collection.insertOne({ _id: userId, companyCode: "TEST" });
}, 60000);

afterAll(async () => {
  vi.unstubAllEnvs();
  await mongoose.disconnect();
  await mongo?.stop();
});

beforeEach(async () => {
  vi.clearAllMocks();
  await Promise.all([SocialIntegrationModel.deleteMany({}), TikTokConversationModel.deleteMany({}), TikTokMessageModel.deleteMany({})]);
  await SocialIntegrationModel.create({ companyCode: "TEST", platform: "TikTok", username: "shop",
    isConnected: true, createdBy: "tester", displayName: "Shop" });
});

async function deliver(content = incoming, direct = false, event = "im_receive_msg") {
  const t = Math.floor(Date.now() / 1000);
  const body = { event, user_openid: "business-id", create_time: t, content: JSON.stringify(content) };
  const rawBody = JSON.stringify(body);
  const signature = createHmac("sha256", "example-secret").update(t + "." + rawBody).digest("hex");
  const headers: Record<string, string> = { "tiktok-signature": "t=" + t + ",s=" + signature };
  const req = { body, headers, rawBody, get: (key: string) => headers[key] } as unknown as Request;
  const status = vi.fn().mockReturnValue({ send: vi.fn(), json: vi.fn() });
  const res = { status } as unknown as Response;
  if (direct) await tiktokMessengerController.receiveWebhookEvent(req, res);
  else await tiktokController.receiveWebhook(req, res);
  expect(status).toHaveBeenCalledWith(200);
}

it.each([true, false])("lists new messages on a previously linked company account via direct webhook = %s", async direct => {
  await deliver(incoming, direct);
  await deliver(incoming, !direct);
  const json = vi.fn();
  await tiktokMessengerController.getConversations({ user: { id: userId.toString() }, query: { accountId: "shop" } },
    { status: () => ({ json }) } as unknown as Response);
  expect(json.mock.calls[0][0].data).toMatchObject([{
    openId: "buyer-id", businessAccountId: "shop", senderName: "customer", tiktokConversationId: "thread-1",
    lastMessageText: "Xin chào", lastMessageAt: new Date(incoming.timestamp), unreadCount: 1,
  }]);
  expect(await TikTokMessageModel.countDocuments()).toBe(1);
  expect(aiAutoReplyService.triggerAutoReply).toHaveBeenCalledExactlyOnceWith("tiktok", "shop", expect.any(String), "Xin chào", "msg-1");
});

it("ignores outbound echoes, conflicting recipients and unrecognized account IDs", async () => {
  await deliver(incoming, true, "im_send_msg");
  await deliver({ ...incoming, to_user: { ...incoming.to_user, id: "another" } });
  await deliver({ ...incoming, to: "unknown" });
  await SocialIntegrationModel.updateOne({ username: "shop" }, { $set: { tiktokOpenId: "different-owner" } });
  await deliver();
  expect(await TikTokConversationModel.countDocuments()).toBe(0);
  expect(aiAutoReplyService.triggerAutoReply).not.toHaveBeenCalled();
});
