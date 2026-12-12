/* eslint-disable @typescript-eslint/no-explicit-any */
import { Router } from "express";
import { zaloMessengerController } from "../controller/zalo-messenger.controller.ts";
import { requireAuth, requirePermission } from "../../shared/middleware/auth";
import { messengerAttachmentMulter } from "../service/messenger-attachment-upload";

export const zaloMessengerRouter = Router();

zaloMessengerRouter.post("/webhook", zaloMessengerController.receiveWebhookEvent);

zaloMessengerRouter.post("/validate-integration", requireAuth as any, zaloMessengerController.validateIntegration);
zaloMessengerRouter.post("/save-integration", requireAuth as any, zaloMessengerController.saveIntegration);
zaloMessengerRouter.delete("/integration", requireAuth as any, zaloMessengerController.removeIntegration);
zaloMessengerRouter.get("/diagnostics/oa", requireAuth as any, zaloMessengerController.diagnoseOaConfig);
zaloMessengerRouter.get("/diagnostics/:conversationId", requireAuth as any, zaloMessengerController.diagnoseConversation);
zaloMessengerRouter.get("/conversations", requireAuth as any, requirePermission("omni-inbox:read") as any, zaloMessengerController.getConversations);
zaloMessengerRouter.get("/conversations/:recipientId/messages", requireAuth as any, zaloMessengerController.getMessages);
zaloMessengerRouter.post("/conversations/:recipientId/mark-read", requireAuth as any, zaloMessengerController.markRead);
zaloMessengerRouter.post("/conversations/:recipientId/resume-ai", requireAuth as any, zaloMessengerController.resumeAI);
zaloMessengerRouter.post("/reply", requireAuth as any, zaloMessengerController.sendReply);
zaloMessengerRouter.post("/reply-attachments", requireAuth as any, messengerAttachmentMulter.array("files", 10) as any, zaloMessengerController.sendAttachments);
zaloMessengerRouter.post("/messages/:messageId/recall", requireAuth as any, zaloMessengerController.recallMessage);
