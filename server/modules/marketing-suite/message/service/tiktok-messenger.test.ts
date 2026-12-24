import { afterEach, expect, it, vi } from "vitest";
import { tiktokService } from "../../shared/service/tiktok.service";
import { SocialIntegrationModel } from "../../shared/model/social-integration.model";
import { UserModel } from "../../../../model/user.model";
import { TikTokConversationModel, TikTokMessageModel } from "../model/tiktok-messenger.model";
import { aiAutoReplyService } from "./ai-auto-reply.service";
import { canProcessMessengerWebhook } from "../webhook-access";
import { emitToMessengerAccount } from "../../shared/socket";
import { tiktokMessengerController } from "../controller/tiktok-messenger.controller";
import type { Request, Response } from "express";

vi.mock("./ai-auto-reply.service", () => ({ aiAutoReplyService: { triggerAutoReply: vi.fn(async () => {}) } }));
vi.mock("../webhook-access", () => ({ canProcessMessengerWebhook: vi.fn() }));
vi.mock("../../shared/socket", () => ({ emitToMessengerAccount: vi.fn() }));

afterEach(() => { vi.restoreAllMocks(); vi.clearAllMocks(); });

const body = { event: "receive_message", user_openid: "business-id",
  content: JSON.stringify({ sender_id: "customer", message_id: "m1", text: "hello" }) };

function setup(names = ["shop"]) {
  vi.spyOn(SocialIntegrationModel, "distinct").mockResolvedValue(names as never);
  vi.spyOn(UserModel, "distinct").mockResolvedValue([] as never);
  vi.mocked(canProcessMessengerWebhook).mockResolvedValue(true);
  vi.spyOn(TikTokMessageModel, "findOne").mockResolvedValue(null);
  vi.spyOn(TikTokConversationModel, "findOne").mockResolvedValue(null);
  vi.spyOn(TikTokConversationModel.prototype, "save").mockResolvedValue(undefined);
  vi.spyOn(TikTokMessageModel.prototype, "save").mockResolvedValue(undefined);
}

it("routes a serialized message from the shared webhook into CRM and triggers AI once", async () => {
  setup();
  await tiktokService.processWebhook(body);
  expect(SocialIntegrationModel.distinct).toHaveBeenCalledWith("username", expect.objectContaining({
    $or: expect.arrayContaining([{ tiktokOpenId: "business-id" }]),
  }));
  expect(canProcessMessengerWebhook).toHaveBeenCalledWith("TikTok", "shop");
  expect(emitToMessengerAccount).toHaveBeenCalledWith("tiktok", "shop", "new_message",
    expect.objectContaining({ message: expect.objectContaining({ text: "hello", recipientId: "shop" }) }));
  vi.mocked(TikTokMessageModel.findOne).mockResolvedValue({ messageId: "m1" } as never);
  await tiktokService.processWebhook(body);
  expect(TikTokMessageModel.prototype.save).toHaveBeenCalledTimes(1);
  expect(aiAutoReplyService.triggerAutoReply).toHaveBeenCalledExactlyOnceWith("tiktok", "shop", expect.any(String), "hello", "m1");
});

it("rejects ambiguous, missing and unauthorized recipients", async () => {
  setup(["one", "two"]);
  await tiktokService.processWebhook(body);
  await tiktokService.processWebhook({ ...body, user_openid: "" });
  vi.mocked(SocialIntegrationModel.distinct).mockResolvedValue(["shop"] as never);
  vi.mocked(canProcessMessengerWebhook).mockResolvedValue(false);
  await tiktokService.processWebhook(body);
  expect(TikTokMessageModel.prototype.save).not.toHaveBeenCalled();
  expect(aiAutoReplyService.triggerAutoReply).not.toHaveBeenCalled();
});

it("does not acknowledge a message when storage fails", async () => {
  setup();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.mocked(TikTokMessageModel.findOne).mockRejectedValueOnce(new Error("storage unavailable"));
  await expect(tiktokService.processWebhook(body)).rejects.toThrow("storage unavailable");
  expect(aiAutoReplyService.triggerAutoReply).not.toHaveBeenCalled();
});

it("passes TikTok-Signature to the verifier on the messenger route", async () => {
  const verify = vi.spyOn(tiktokService, "verifyWebhookRequest").mockReturnValue(false);
  const status = vi.fn().mockReturnValue({ json: vi.fn() });
  await tiktokMessengerController.receiveWebhookEvent({
    body, get: (name: string) => name === "tiktok-signature" ? "bad" : undefined,
  } as unknown as Request, { status } as unknown as Response);
  expect(verify).toHaveBeenCalledWith(expect.objectContaining({ signature: "bad" }));
  expect(status).toHaveBeenCalledWith(401);
});
