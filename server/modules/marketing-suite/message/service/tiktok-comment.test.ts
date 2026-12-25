import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import mongoose from "mongoose";
import { createHmac } from "node:crypto";
import type { Request, Response as ExpressResponse } from "express";
import { tiktokController } from "../../shared/controller/tiktok.controller";
import { startMessengerBackgroundWorkers } from "./messenger-background-jobs";
import { MongoMemoryServer } from "mongodb-memory-server";
import { TikTokComment, TikTokCommentSync } from "../model/tiktok-comment.model";
import { SocialIntegrationModel } from "../../shared/model/social-integration.model";
import { accountKey, acceptCommentWebhook, commentStart, type CommentEvent } from "./tiktok-comment-webhook";
import { MessengerBackgroundJobModel } from "../model/messenger-background-job.model";
import { processCommentEvent, replyToComment } from "./tiktok-comment.service";
import { commentAccounts } from "./tiktok-comment-api";
import { aiKnowledgeService } from "../../knowledge/service/ai-knowledge.service";

vi.mock("../webhook-access", () => ({ canProcessMessengerWebhook: async () => true }));
vi.mock("../../shared/service/ai-subscription.service", () => ({ withAiUsage: (_scope: unknown, fn: () => unknown) => fn() }));
vi.mock("../../shared/service/gemini/core", () => ({ AI_REPLY_COMMENT_MODEL: "test", generateText: async () => ({ text: "Giá 50.000 đồng" }) }));
vi.mock("../../knowledge/service/ai-knowledge.service", () => ({
  aiKnowledgeService: { prepareChatContext: vi.fn(async () => ({ contextText: "Giá 50.000 đồng" })) },
}));

let mongo: MongoMemoryServer;
const a = { companyCode: "TEST", username: "shop", businessId: "biz", accessToken: "test" };
const account = accountKey(a);
const event = (commentId = "c"): CommentEvent => ({ account, videoId: "v", commentId, timestamp: Date.now(), action: "insert" });
const sent: Record<string, string>[] = [];
let fail = false;
beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await SocialIntegrationModel.create({ companyCode: a.companyCode, username: a.username,
    platform: "TikTok", displayName: "Shop", createdBy: "tester", isConnected: true });
}, 60000);
afterAll(async () => { await mongoose.disconnect(); await mongo?.stop(); });
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.clearAllMocks(); });
beforeEach(async () => {
  await TikTokComment.deleteMany({});
  await TikTokCommentSync.deleteMany({});
  await MessengerBackgroundJobModel.deleteMany({});
  vi.stubEnv("TIKTOK_COMMENT_ACCOUNTS", JSON.stringify([a]));
  await TikTokCommentSync.create({ _id: account, startedAt: new Date(Date.now() - 60000) });
  sent.length = 0;
  fail = false;
  const now = Math.floor(Date.now() / 1000);
  const base = { owner: false, text: "Giá?", comment_id: "c", create_time: String(now), status: "PUBLIC" };
  vi.stubGlobal("fetch", async (url: URL, options: RequestInit) => {
    expect(new Headers(options.headers).get("Access-Token")).toBe("test");
    if (url.pathname.endsWith("/comment/list/")) expect(url.searchParams.get("comment_ids")).toBeTruthy();
    if (url.pathname.endsWith("/video/list/")) expect(url.searchParams.get("filters")).toBeTruthy();
    if (url.pathname.endsWith("/video/list/")) return Response.json({ code: 0, data: { videos: [{ item_id: "v", caption: "Áo" }] } });
    if (url.pathname.endsWith("/comment/list/")) return Response.json({ code: 0, data: { comments: [
      base, { ...base, comment_id: "123", video_id: "456" }, { ...base, comment_id: "old", create_time: String(now - 86400) },
      { ...base, comment_id: "own", owner: true }, { ...base, comment_id: "hidden", status: "HIDDEN" },
      { ...base, comment_id: "answered", replies: 1, reply_list: [{ owner: true, text: "Đã trả lời" }] },
    ] } });
    expect(url.pathname).toBe("/open_api/v1.3/business/comment/reply/create/");
    sent.push(JSON.parse(String(options.body)));
    if (fail) throw new Error("timeout");
    return Response.json({ code: 0, data: { comment_id: "reply" } });
  });
});

it("imports public comments once and only auto-replies to new unanswered comments with scoped knowledge", async () => {
  await TikTokCommentSync.updateOne({ _id: account }, { $set: { enabledAt: new Date(Date.now() - 10000) } });
  for (const id of ["old", "own", "hidden", "answered", "c", "c"]) await processCommentEvent(event(id));
  expect(await TikTokComment.countDocuments()).toBe(2);
  expect(await TikTokComment.exists({ commentId: "old" })).toBeNull();
  expect(aiKnowledgeService.prepareChatContext).toHaveBeenCalledWith(expect.objectContaining({
    companyCode: "TEST", channel: "tiktok", pageId: "shop", message: "Áo\nGiá?",
  }));
  expect(sent).toEqual([{ business_id: "biz", video_id: "v", comment_id: "c", text: "Giá 50.000 đồng" }]);
  expect(await TikTokComment.findOne({ commentId: "c" })).toMatchObject({ status: "sent", source: "ai" });
});

it("defaults AI off and atomically allows one manual reply only in the correct account", async () => {
  await processCommentEvent(event());
  expect(sent).toHaveLength(0);
  const id = (await TikTokComment.findOne({ commentId: "c" }))!._id;
  await expect(replyToComment({ ...a, companyCode: "OTHER" }, id, "ok")).rejects.toThrow();
  await expect(replyToComment(a, id, "x".repeat(151))).rejects.toThrow();
  await Promise.allSettled([replyToComment(a, id, "ok"), replyToComment(a, id, "ok")]);
  expect(sent).toHaveLength(1);
  expect(await TikTokComment.findById(id)).toMatchObject({ status: "sent", source: "human" });
});

it("does not repost on ambiguous network failure", async () => {
  await processCommentEvent(event());
  const id = (await TikTokComment.findOne({ commentId: "c" }))!._id;
  fail = true;
  await expect(replyToComment(a, id, "ok")).rejects.toThrow();
  await expect(replyToComment(a, id, "ok")).rejects.toThrow();
  expect(sent).toHaveLength(1);
  expect(await TikTokComment.findById(id)).toMatchObject({ status: "unknown" });
});

it("rejects a business ID mapped to multiple tenants", () => {
  vi.stubEnv("TIKTOK_COMMENT_ACCOUNTS", JSON.stringify([a, { ...a, companyCode: "OTHER" }]));
  expect(commentAccounts).toThrow();
});

it("verifies a signed callback, queues it once and processes it without scanning history", async () => {
  vi.stubEnv("TIKTOK_BUSINESS_CLIENT_SECRET", "secret");
  const t = Math.floor(Date.now() / 1000);
  const body = { event: "comment.update", create_time: t, user_openid: "biz",
    content: JSON.stringify({ comment_action: "insert", comment_id: "123", video_id: "456" }) };
  const rawBody = JSON.stringify(body);
  const signature = createHmac("sha256", "secret").update(t + "." + rawBody).digest("hex");
  const deliver = async (s: string) => {
    const status = vi.fn().mockReturnValue({ json: vi.fn() });
    await tiktokController.receiveWebhook({ rawBody, body, headers: { "tiktok-signature": "t=" + t + ",s=" + s } } as unknown as Request,
      { status } as unknown as ExpressResponse);
    return status.mock.calls[0][0];
  };
  expect(await deliver("bad")).toBe(401);
  expect(await MessengerBackgroundJobModel.countDocuments()).toBe(0);
  expect(await deliver(signature)).toBe(200);
  expect(await deliver(signature)).toBe(200);
  expect(await MessengerBackgroundJobModel.countDocuments()).toBe(1);
  expect(await TikTokComment.countDocuments()).toBe(0);
  const stop = startMessengerBackgroundWorkers();
  try {
    await vi.waitFor(async () => {
      expect(await MessengerBackgroundJobModel.countDocuments({ status: "completed" })).toBe(1);
    }, { timeout: 10000 });
    expect(await TikTokComment.findOne({ commentId: "123" })).toMatchObject({ videoId: "456", status: "open" });
  } finally { stop(); }
}, 20000);

it("queues only new events with exact numeric IDs and no raw content or credentials", async () => {
  const start = await commentStart(account);
  const content = '{"comment_action":"insert","comment_type":"comment","video_id":7411111111111111111,"comment_id":7422222222222222222,"text":"private"}';
  const body = { user_openid: "biz", content, create_time: Math.floor(Date.now() / 1000) };
  expect(await acceptCommentWebhook({ ...body, create_time: Math.floor(start.getTime() / 1000) - 1 })).toBe(false);
  expect(await acceptCommentWebhook({ ...body, user_openid: "unknown" })).toBe(false);
  expect(await acceptCommentWebhook({ ...body, content: "{" })).toBe(false);
  expect(await acceptCommentWebhook({ ...body, content: content.replace('"comment"', '"reply"') })).toBe(false);
  await Promise.all([acceptCommentWebhook(body), acceptCommentWebhook(body)]);
  const jobs = await MessengerBackgroundJobModel.find().lean();
  expect(jobs).toHaveLength(1);
  expect(jobs[0].payload).toEqual({ account, videoId: "7411111111111111111", commentId: "7422222222222222222",
    action: "insert", timestamp: body.create_time * 1000 });
  expect(await commentStart(account)).toEqual(start);
  expect(sent).toHaveLength(0);
});

it("does not answer a delayed event from before AI was enabled", async () => {
  await TikTokCommentSync.updateOne({ _id: account }, { $set: { enabledAt: new Date(Date.now() - 2000) } });
  await processCommentEvent({ ...event(), timestamp: Date.now() - 4000 });
  expect(sent).toHaveLength(0);
  expect(await TikTokComment.countDocuments()).toBe(1);
});

it("removes hidden comments, rejects stale events and does not auto-reply upon restoration", async () => {
  const incoming = event();
  await processCommentEvent(incoming);
  const id = (await TikTokComment.findOne({ commentId: "c" }))!._id;
  await processCommentEvent({ ...incoming, action: "set_to_hidden", timestamp: incoming.timestamp + 1000 });
  await processCommentEvent(incoming);
  expect(await TikTokComment.findById(id)).toMatchObject({ hidden: true, text: "" });
  await expect(replyToComment(a, id, "ok")).rejects.toThrow();
  await processCommentEvent({ ...incoming, action: "set_to_public", timestamp: incoming.timestamp + 2000 });
  expect(await TikTokComment.findById(id)).toMatchObject({ hidden: false });
  await processCommentEvent({ ...incoming, action: "delete", timestamp: incoming.timestamp + 3000 });
  expect(await TikTokComment.findById(id)).toMatchObject({ hidden: true });
  expect(sent).toHaveLength(0);
});
