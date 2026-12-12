/* eslint-disable @typescript-eslint/no-explicit-any */
import { Request, Response } from "express";
import { zaloMessengerService } from "../service/zalo-messenger.service.ts";
import { UserModel } from "../../../../model/user.model.ts";
import { SocialIntegrationModel } from "../../shared/model/social-integration.model.ts";
import { enqueueZaloWebhook } from "../service/messenger-background-jobs";
import { classifyAttachmentType, uploadMessengerAttachmentToCloudinary } from "../service/messenger-attachment-upload";

async function getZaloOaConfig(userId: string, requestedOaId?: string): Promise<{ isConnected: boolean; oaId?: string }> {
  const dbUser = await UserModel.findById(userId).lean();
  if (!dbUser) {
    console.warn(`[Zalo Config] Khong tim thay user voi userId=${userId}`);
    return { isConnected: false };
  }

  const cleanRequestedOaId = requestedOaId ? String(requestedOaId).trim() : "";
  if (cleanRequestedOaId) {
    if (dbUser.zaloIntegration?.isConnected && dbUser.zaloIntegration.oaId === cleanRequestedOaId) {
      return { isConnected: true, oaId: cleanRequestedOaId };
    }
    const requestedCompanyIntegration = dbUser.companyCode
      ? await SocialIntegrationModel.findOne({
          companyCode: dbUser.companyCode,
          platform: "Zalo",
          username: cleanRequestedOaId,
          isConnected: true,
        }).select("username").lean()
      : null;
    return requestedCompanyIntegration
      ? { isConnected: true, oaId: cleanRequestedOaId }
      : { isConnected: false };
  }

  if (dbUser.zaloIntegration?.isConnected && dbUser.zaloIntegration.oaId) {
    console.log(`[Zalo Config] Dung Zalo integration ca nhan cua user=${dbUser.email}, oaId=${dbUser.zaloIntegration.oaId}`);
    return { isConnected: true, oaId: dbUser.zaloIntegration.oaId };
  }

  // Try company integration lookup

  const companyIntegration = await SocialIntegrationModel.findOne({
    companyCode: dbUser.companyCode,
    platform: "Zalo",
    isConnected: true
  }).lean();

  if (companyIntegration && companyIntegration.username) {
    console.log(`[Zalo Config] Dung Zalo company integration cua company=${dbUser.companyCode}, oaId=${companyIntegration.username}, displayName=${companyIntegration.displayName}`);
    return { isConnected: true, oaId: companyIntegration.username };
  }

  console.warn(`[Zalo Config] Khong tim thay Zalo integration hoat dong cho user=${dbUser.email}, company=${dbUser.companyCode}`);
  return { isConnected: false };
}

export const zaloMessengerController = {
  /**
   * POST /api/v1/zalo/webhook
   * Endpoint nhận sự kiện Webhook từ Zalo OA
   */
  async receiveWebhookEvent(req: Request, res: Response): Promise<any> {
    try {
      const body = req.body;
      const eventName = typeof body?.event_name === "string" ? body.event_name.trim().toLowerCase() : "";
      // Zalo's developer-console webhook probe uses a fixed fake recipient ID.
      // Acknowledge that probe without processing it; real OA events still need a valid signature.
      const isDeveloperConsoleProbe = String(body?.recipient?.id || "") === "579745863508352884";
      if (!eventName || ["test", "verify", "webhook_test", "test_webhook"].includes(eventName) || isDeveloperConsoleProbe) {
        return res.status(200).json({ success: true, message: "WEBHOOK_REACHABLE" });
      }

      const { verifyZaloConnectionWebhook } = await import("../../shared/zalo-app-config");
      const rawBody = (req as Request & { rawBody?: string }).rawBody;
      const verifiedBinding = await verifyZaloConnectionWebhook({ signature: req.get("x-zevent-signature"), rawBody, body });
      if (!verifiedBinding) {
        console.warn("[Zalo Webhook] Signature rejected", {
          eventName,
          hasRawBody: Boolean(rawBody), hasSignature: Boolean(req.get("x-zevent-signature")),
        });
        return res.status(401).json({ success: false, message: "Invalid Zalo webhook signature." });
      }

      if (eventName === "change_template_status") {
        const templateId = String(body?.template_id || "");
        const newStatus = String(body?.status?.new_status || "").toUpperCase();
        const allowedStatuses = ["ENABLE", "PENDING_REVIEW", "DELETE", "REJECT", "DISABLE"] as const;
        if (/^[0-9]{1,100}$/.test(templateId) && (allowedStatuses as readonly string[]).includes(newStatus)) {
          const { enqueueZbsTemplateStatusWebhook } = await import("../service/messenger-background-jobs");
          await enqueueZbsTemplateStatusWebhook({ ...verifiedBinding, templateId, newStatus: newStatus as typeof allowedStatuses[number], timestamp: String(body?.timestamp || Date.now()) });
          return res.status(200).json({ success: true, message: "ZBS_TEMPLATE_STATUS_QUEUED" });
        }
        console.warn("[Zalo Webhook] Invalid template status event", { eventName, oaId: verifiedBinding.oaId });
        return res.status(200).json({ success: true, message: "EVENT_IGNORED" });
      }

      const { receiveZbsReceipt } = await import("../zbs/webhook");
      if (await receiveZbsReceipt(body, req.get("x-zevent-server"))) {
        return res.status(200).json({ success: true, message: "ZBS_RECEIPT_RECEIVED" });
      }
      const outcome = await enqueueZaloWebhook(body, rawBody);
      if (eventName.startsWith("oa_send_")) {
        // Metadata only: never log message content, signature, or credentials.
        console.info("[Zalo Webhook] OA send received", {
          eventName, oaId: String(body?.sender?.id || ""), messageId: String(body?.message?.msg_id || ""),
          hasAdminId: typeof body?.sender?.admin_id === "string" && Boolean(body.sender.admin_id.trim()), outcome,
        });
      }
      return res.status(200).json({ success: true, message: "EVENT_RECEIVED" });
    } catch (error) {
      console.error("[Zalo Webhook Event] Lỗi tiếp nhận webhook:", error instanceof Error ? error.name : "Unknown error");
      return res.status(503).json({ success: false, message: "Webhook temporarily unavailable." });
    }
  },

  /**
   * GET /api/v1/zalo/conversations
   * API lấy danh sách hội thoại Zalo OA
   */
  async getConversations(req: any, res: Response): Promise<any> {
    try {
      const userId = req.user?.id;
      if (!userId) {
        return res.status(401).json({ success: false, message: "Người dùng chưa đăng nhập." });
      }

      const requestedOaId = typeof req.query.accountId === "string" ? req.query.accountId : undefined;
      const { isConnected, oaId } = await getZaloOaConfig(userId, requestedOaId);
      if (!isConnected || !oaId) {
        return res.status(200).json({ success: true, data: [] });
      }

      const limit = req.query.limit !== undefined ? Number(req.query.limit) : 20;
      const skip = req.query.skip !== undefined ? Number(req.query.skip) : 0;

      const conversations = await zaloMessengerService.getConversations(oaId, { limit, skip });
      res.status(200).json({ success: true, data: conversations });
    } catch (error: any) {
      console.error("[Zalo Controller getConversations] Lỗi khi xử lý:", error);
      res.status(500).json({ success: false, message: error.message || "Không thể lấy danh sách cuộc hội thoại." });
    }
  },

  /**
   * GET /api/v1/zalo/conversations/:recipientId/messages
   * API lấy lịch sử tin nhắn của một khách hàng
   */
  async getMessages(req: any, res: Response): Promise<any> {
    try {
      const { recipientId } = req.params;
      const conversationId = req.params.conversationId || recipientId;
      const userId = req.user?.id;
      const limit = Number(req.query.limit || 20);
      const before = typeof req.query.before === "string" ? req.query.before : undefined;
      const shouldSync = req.query.sync === "1" || req.query.sync === "true";

      if (!userId) {
        return res.status(401).json({ success: false, message: "Người dùng chưa đăng nhập." });
      }

      const requestedOaId = typeof req.query.accountId === "string" ? req.query.accountId : undefined;
      const { isConnected, oaId } = await getZaloOaConfig(userId, requestedOaId);

      if (!isConnected || !oaId) {
        return res.status(403).json({ success: false, message: "Bạn chưa cấu hình tích hợp Zalo OA." });
      }

      const result = await zaloMessengerService.getMessages(oaId, conversationId, { limit, before, sync: shouldSync });

      res.status(200).json({
        success: true,
        data: result.messages,
        pagination: result.pagination
      });
    } catch (error: any) {
      console.error("[Zalo Controller getMessages] Lỗi khi lấy lịch sử tin nhắn:", error);
      res.status(500).json({ success: false, message: error.message || "Không thể lấy lịch sử tin nhắn." });
    }
  },

  /**
   * POST /api/v1/zalo/reply
   * API nhân viên / Bot AI phản hồi tin nhắn Zalo OA
   */
  async markRead(req: any, res: Response): Promise<any> {
    try {
      const { recipientId } = req.params;
      const conversationId = req.params.conversationId || recipientId;
      const userId = req.user?.id;

      if (!userId) {
        return res.status(401).json({ success: false, message: "Người dùng chưa đăng nhập." });
      }

      const requestedOaId = typeof req.query.accountId === "string" ? req.query.accountId : undefined;
      const { isConnected, oaId } = await getZaloOaConfig(userId, requestedOaId);

      if (!isConnected || !oaId) {
        return res.status(403).json({ success: false, message: "Bạn chưa cấu hình tích hợp Zalo OA." });
      }

      const conversation = await zaloMessengerService.markConversationRead(oaId, conversationId);

      res.status(200).json({
        success: true,
        message: "Đã đánh dấu đã đọc cuộc hội thoại Zalo.",
        data: conversation
      });
    } catch (error: any) {
      console.error("[Zalo Controller markRead] Lỗi khi đánh dấu đã đọc:", error);
      res.status(500).json({
        success: false,
        message: error.message || "Không thể đánh dấu đã đọc cuộc hội thoại Zalo."
      });
    }
  },

  async resumeAI(req: any, res: Response): Promise<any> {
    try {
      const { recipientId } = req.params;
      const conversationId = req.params.conversationId || recipientId;
      const userId = req.user?.id;

      if (!userId) {
        return res.status(401).json({ success: false, message: "Người dùng chưa đăng nhập." });
      }

      const requestedOaId = typeof req.query.accountId === "string" ? req.query.accountId : undefined;
      const { isConnected, oaId } = await getZaloOaConfig(userId, requestedOaId);

      if (!isConnected || !oaId) {
        return res.status(403).json({ success: false, message: "Bạn chưa cấu hình tích hợp Zalo OA." });
      }

      const conversation = await zaloMessengerService.resumeAIAutoReply(oaId, conversationId);

      res.status(200).json({
        success: true,
        message: "Đã kích hoạt lại AI cho cuộc hội thoại này.",
        data: conversation
      });
    } catch (error: any) {
      console.error("[Zalo Controller resumeAI] Lỗi:", error);
      res.status(500).json({
        success: false,
        message: error.message || "Không thể kích hoạt lại AI cho cuộc hội thoại Zalo."
      });
    }
  },

  async sendReply(req: any, res: Response): Promise<any> {
    try {
      const { text, replyTo } = req.body;
      const conversationId = req.body.conversationId || req.body.recipientId;
      const userId = req.user?.id;

      if (!userId) {
        return res.status(401).json({ success: false, message: "Người dùng chưa đăng nhập." });
      }

      const requestedOaId = typeof req.body.accountId === "string" ? req.body.accountId : undefined;
      const { isConnected, oaId } = await getZaloOaConfig(userId, requestedOaId);

      if (!isConnected || !oaId) {
        return res.status(403).json({ success: false, message: "Bạn chưa cấu hình tích hợp Zalo OA." });
      }

      if (!conversationId || !text) {
        return res.status(400).json({ success: false, message: "Thiếu conversationId hoặc nội dung text." });
      }

      const normalizedReplyTo = replyTo && typeof replyTo === "object"
        ? {
            messageId: typeof replyTo.messageId === "string" ? replyTo.messageId : undefined,
            senderLabel: typeof replyTo.senderLabel === "string" ? replyTo.senderLabel : undefined,
            text: typeof replyTo.text === "string" ? replyTo.text : undefined,
          }
        : undefined;
      const result = await zaloMessengerService.sendReply(oaId, conversationId, text, "human", undefined, normalizedReplyTo);

      res.status(200).json({
        success: true,
        message: "Đã gửi tin nhắn phản hồi Zalo thành công.",
        data: result
      });
    } catch (error: any) {
      console.error("[Zalo Controller sendReply] Gửi tin nhắn thất bại:", error);
      res.status(500).json({ success: false, message: error.message || "Gửi tin nhắn Zalo thất bại." });
    }
  },

  async sendAttachments(req: any, res: Response): Promise<any> {
    try {
      const userId = req.user?.id;
      if (!userId) {
        return res.status(401).json({ success: false, message: "Người dùng chưa đăng nhập." });
      }
      const conversationId = String(req.body?.conversationId || req.body?.recipientId || "").trim();
      const requestedOaId = typeof req.body?.accountId === "string" ? req.body.accountId : undefined;
      const files = (Array.isArray(req.files) ? req.files : []) as Express.Multer.File[];
      if (!conversationId || files.length === 0) {
        return res.status(400).json({ success: false, message: "Thiếu conversationId hoặc tệp đính kèm." });
      }
      const { isConnected, oaId } = await getZaloOaConfig(userId, requestedOaId);
      if (!isConnected || !oaId) {
        return res.status(403).json({ success: false, message: "Bạn chưa cấu hình tích hợp Zalo OA." });
      }

      const results = [];
      for (const file of files) {
        const type = classifyAttachmentType(file.mimetype, file.originalname);
        let publicUrl = "";
        try {
          const uploaded = await uploadMessengerAttachmentToCloudinary(file, "igen_erp/zalo_attachments");
          publicUrl = uploaded.url;
        } catch (uploadErr) {
          console.warn("[Zalo Controller sendAttachments] Cloudinary preview upload skipped:", uploadErr);
        }
        const sent = await zaloMessengerService.sendAttachment(oaId, conversationId, {
          type,
          buffer: file.buffer,
          filename: file.originalname || "attachment",
          mimeType: file.mimetype || "application/octet-stream",
          publicUrl,
        });
        results.push(sent);
      }

      return res.status(200).json({
        success: true,
        message: "Đã gửi tệp đính kèm Zalo thành công.",
        data: results,
      });
    } catch (error: any) {
      console.error("[Zalo Controller sendAttachments] Gửi tệp thất bại:", error);
      return res.status(500).json({ success: false, message: error.message || "Gửi tệp đính kèm Zalo thất bại." });
    }
  },

  async recallMessage(req: any, res: Response): Promise<any> {
    try {
      const userId = req.user?.id;
      if (!userId) return res.status(401).json({ success: false, message: "Người dùng chưa đăng nhập." });
      const messageId = String(req.params?.messageId || "").trim();
      const conversationId = String(req.body?.conversationId || "").trim();
      const requestedOaId = typeof req.body?.accountId === "string" ? req.body.accountId : undefined;
      if (!messageId || !conversationId) {
        return res.status(400).json({ success: false, message: "Thiếu conversationId hoặc messageId." });
      }
      const { isConnected, oaId } = await getZaloOaConfig(userId, requestedOaId);
      if (!isConnected || !oaId) {
        return res.status(403).json({ success: false, message: "Bạn chưa cấu hình tích hợp Zalo OA." });
      }
      const result = await zaloMessengerService.recallMessage(oaId, conversationId, messageId);
      return res.status(200).json({ success: true, data: result });
    } catch (error: any) {
      console.error("[Zalo Controller recallMessage] Thu hồi tin nhắn thất bại:", error);
      return res.status(500).json({ success: false, message: error.message || "Thu hồi tin nhắn Zalo thất bại." });
    }
  },

  /**
   * POST /api/v1/zalo/save-integration
   * API cấu hình lưu tích hợp Zalo thủ công (Mock/Real)
   */
  async saveIntegration(req: any, res: Response): Promise<any> {
    try {
      const userId = req.user?.id;
      const { oaId, oaName, accessToken, refreshToken, isMock } = req.body;

      if (!userId) {
        return res.status(401).json({ success: false, message: "Người dùng chưa đăng nhập." });
      }

      if (!oaId || !oaName || !accessToken) {
        return res.status(400).json({ success: false, message: "Vui lòng nhập đầy đủ các trường bắt buộc." });
      }

      const integration = await zaloMessengerService.saveIntegrationManual(userId, {
        oaId,
        oaName,
        accessToken,
        refreshToken: refreshToken || "",
        isMock: !!isMock
      });

      res.status(200).json({
        success: true,
        message: "Cập nhật tích hợp Zalo OA thành công.",
        data: integration
      });
    } catch (error: any) {
      console.error("[Zalo Controller saveIntegration] Thất bại:", error);
      res.status(500).json({ success: false, message: error.message || "Lưu tích hợp thất bại." });
    }
  },

  async validateIntegration(req: any, res: Response): Promise<any> {
    try {
      const { oaId, oaName, accessToken } = req.body;
      if (!oaId || !accessToken) {
        return res.status(400).json({ success: false, message: "Vui long nhap OA ID va Access Token." });
      }

      const result = await zaloMessengerService.validateIntegrationToken({
        oaId,
        oaName,
        accessToken,
      });

      return res.status(200).json({
        success: true,
        message: "Xac thuc Zalo OA voi ben thu 3 thanh cong.",
        data: result,
      });
    } catch (error: any) {
      console.error("[Zalo Controller validateIntegration] That bai:", error);
      return res.status(500).json({
        success: false,
        message: error.message || "Khong the xac thuc Zalo OA.",
      });
    }
  },

  /**
   * DELETE /api/v1/zalo/integration
   * API hủy tích hợp Zalo OA
   */
  async removeIntegration(req: any, res: Response): Promise<any> {
    try {
      const userId = req.user?.id;
      if (!userId) {
        return res.status(401).json({ success: false, message: "Người dùng chưa đăng nhập." });
      }

      await zaloMessengerService.removeIntegration(userId);
      res.status(200).json({ success: true, message: "Đã hủy liên kết Zalo OA thành công." });
    } catch (error: any) {
      console.error("[Zalo Controller removeIntegration] Thất bại:", error);
      res.status(500).json({ success: false, message: error.message || "Hủy liên kết thất bại." });
    }
  },

  async diagnoseOaConfig(req: any, res: Response): Promise<any> {
    try {
      const userId = req.user?.id;
      if (!userId) {
        return res.status(401).json({ success: false, message: "Người dùng chưa đăng nhập." });
      }

      const { isConnected, oaId } = await getZaloOaConfig(userId);
      const diagnostic = await zaloMessengerService.diagnoseOaConfig(userId, oaId);
      return res.status(200).json({
        success: true,
        data: {
          isConnected,
          oaId: oaId || null,
          ...diagnostic,
        }
      });
    } catch (error: any) {
      console.error("[Zalo Controller diagnoseOaConfig] Loi:", error);
      return res.status(500).json({
        success: false,
        message: error.message || "Không thể chẩn đoán cấu hình Zalo OA.",
      });
    }
  },

  async diagnoseConversation(req: any, res: Response): Promise<any> {
    try {
      const userId = req.user?.id;
      const { conversationId } = req.params;
      if (!userId) {
        return res.status(401).json({ success: false, message: "Nguoi dung chua dang nhap." });
      }

      const { isConnected, oaId } = await getZaloOaConfig(userId);
      if (!isConnected || !oaId) {
        return res.status(403).json({ success: false, message: "Ban chua cau hinh tich hop Zalo OA." });
      }

      const diagnostic = await zaloMessengerService.diagnoseConversation(oaId, conversationId);
      return res.status(200).json({ success: true, data: diagnostic });
    } catch (error: any) {
      console.error("[Zalo Controller diagnoseConversation] Loi:", error);
      return res.status(500).json({
        success: false,
        message: error.message || "Khong the chan doan hoi thoai Zalo.",
      });
    }
  }
};
