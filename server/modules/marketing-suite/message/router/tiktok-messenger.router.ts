/* eslint-disable @typescript-eslint/no-explicit-any */
import { Router } from "express";
import { tiktokCommentRouter } from "./tiktok-comment.router";
import { tiktokMessengerController } from "../controller/tiktok-messenger.controller.ts";
import { requireAuth, requirePermission } from "../../shared/middleware/auth";

export const tiktokMessengerRouter = Router();
tiktokMessengerRouter.use("/comments", tiktokCommentRouter);

tiktokMessengerRouter.get("/webhook", tiktokMessengerController.verifyWebhook);
tiktokMessengerRouter.post("/webhook", tiktokMessengerController.receiveWebhookEvent);

tiktokMessengerRouter.get("/conversations", requireAuth as any, requirePermission("omni-inbox:read") as any, tiktokMessengerController.getConversations);
tiktokMessengerRouter.get("/conversations/:conversationId/messages", requireAuth as any, tiktokMessengerController.getMessages);
tiktokMessengerRouter.post("/conversations/:conversationId/mark-read", requireAuth as any, tiktokMessengerController.markRead);
tiktokMessengerRouter.post("/conversations/:conversationId/resume-ai", requireAuth as any, tiktokMessengerController.resumeAI);
tiktokMessengerRouter.post("/reply", requireAuth as any, tiktokMessengerController.sendReply);
