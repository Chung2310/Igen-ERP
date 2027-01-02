/* eslint-disable @typescript-eslint/no-explicit-any */
import { Router } from "express";
import { facebookComments } from "./facebook-comments";
import { fbMessengerController } from "../controller/fb-messenger.controller.ts";
import { requireAuth, requirePermission } from "../../shared/middleware/auth";
import { messengerAttachmentMulter } from "../service/messenger-attachment-upload";

export const fbMessengerRouter = Router();
fbMessengerRouter.get("/comments", requireAuth, requirePermission(["omni-inbox:read", "omni-inbox:manage"]), facebookComments);
fbMessengerRouter.post("/comments", requireAuth, requirePermission("omni-inbox:manage"), facebookComments);
fbMessengerRouter.post("/comments/reply", requireAuth, requirePermission("omni-inbox:manage"), facebookComments);

// Routes dành cho Webhook của Meta (Facebook) - Phải công khai (public) �Ồ Facebook gọi t�:i
fbMessengerRouter.get("/webhook", fbMessengerController.verifyWebhook);
fbMessengerRouter.post("/webhook", fbMessengerController.receiveWebhookEvent);

// Authenticated diagnostic endpoint for AI auto-reply logs.
fbMessengerRouter.get("/debug-ai-logs", requireAuth as any, fbMessengerController.debugAILogs);

// Routes dành cho Igen-ERP Client (Frontend) - Bắt bu�"c yêu cầu �Ēng nhập (requireAuth)
fbMessengerRouter.get("/messenger/conversations", requireAuth as any, requirePermission("omni-inbox:read") as any, fbMessengerController.getConversations);
fbMessengerRouter.get("/messenger/conversations/:recipientId/messages", requireAuth as any, fbMessengerController.getMessages);
fbMessengerRouter.post("/messenger/conversations/:recipientId/mark-read", requireAuth as any, fbMessengerController.markRead);
fbMessengerRouter.post("/messenger/conversations/:recipientId/resume-ai", requireAuth as any, fbMessengerController.resumeAI);
fbMessengerRouter.get("/messenger/diagnostics/page", requireAuth as any, fbMessengerController.diagnosePageConfig);
fbMessengerRouter.get("/messenger/diagnostics/:conversationId", requireAuth as any, fbMessengerController.diagnoseConversation);
fbMessengerRouter.post("/messenger/reply", requireAuth as any, fbMessengerController.sendReply);
fbMessengerRouter.post("/messenger/reply-attachments", requireAuth as any, messengerAttachmentMulter.array("files", 10) as any, fbMessengerController.sendAttachments);
fbMessengerRouter.post("/messenger/messages/:messageId/recall", requireAuth as any, fbMessengerController.recallMessage);
fbMessengerRouter.get("/messenger/post-detail/:postId", requireAuth as any, fbMessengerController.getPostDetail);
