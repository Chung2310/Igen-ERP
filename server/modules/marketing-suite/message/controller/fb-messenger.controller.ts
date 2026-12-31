import { pageRequest } from "../../shared/service/facebook-token";
/* eslint-disable @typescript-eslint/no-explicit-any */
import { createHmac, timingSafeEqual } from "node:crypto";
import { Request, Response } from "express";
import { fbMessengerService, type FacebookTokenContext } from "../service/fb-messenger.service.ts";
import { FacebookMessengerError } from "../service/fb-messenger-error";
import { UserModel } from "../../../../model/user.model.ts";
import { AIReplyLogModel } from "../model/ai-reply-log.model.ts";
import { SocialIntegrationModel } from "../../shared/model/social-integration.model.ts";
import { uploadMessengerAttachmentToCloudinary } from "../service/messenger-attachment-upload";

export async function getFacebookPageConfig(userId: string, requestedPageId?: string): Promise<{
  isConnected: boolean;
  pageId?: string;
  tokenContext?: FacebookTokenContext;
}> {
  const dbUser = await UserModel.findById(userId).lean();
  if (!dbUser) {
    console.warn(`[FB Config] Khong tim thay user voi userId=${userId}`);
    return { isConnected: false };
  }

  const cleanRequestedPageId = requestedPageId ? String(requestedPageId).trim() : "";
  const companyCode = String(
    dbUser.companyCode || (dbUser.role === "superadmin" ? "SYSTEM" : "")
  ).trim();

  if (cleanRequestedPageId) {
    // 1. Check user's personal integration
    if (
      dbUser.facebookIntegration?.isConnected &&
      dbUser.facebookIntegration.pageId === cleanRequestedPageId
    ) {
      console.log(`[FB Config] Dung Facebook integration ca nhan theo yeu cau cua user=${dbUser.email}, pageId=${cleanRequestedPageId}`);
      return {
        isConnected: true,
        pageId: cleanRequestedPageId,
        tokenContext: { companyCode, userId, source: "personal" },
      };
    }

    // 2. Check company integrations

    const companyIntegration = companyCode
      ? await SocialIntegrationModel.findOne({
          companyCode,
          platform: "Facebook",
          username: cleanRequestedPageId,
          isConnected: true,
        }).lean()
      : null;

    if (companyIntegration) {
      console.log(`[FB Config] Dung Facebook integration doanh nghiep theo yeu cau cua company=${dbUser.companyCode}, pageId=${cleanRequestedPageId}`);
      return {
        isConnected: true,
        pageId: cleanRequestedPageId,
        tokenContext: { companyCode, userId, source: "company" },
      };
    }

    // An explicit but inaccessible Page must never fall through to another Page.
    return { isConnected: false };
  }

  // Fallback: original logic
  if (dbUser.facebookIntegration?.isConnected && dbUser.facebookIntegration.pageId) {
    console.log(`[FB Config] Dung Facebook integration ca nhan cua user=${dbUser.email}, pageId=${dbUser.facebookIntegration.pageId}`);
    return {
      isConnected: true,
      pageId: dbUser.facebookIntegration.pageId,
      tokenContext: { companyCode, userId, source: "personal" },
    };
  }


  const companyIntegration = companyCode
    ? await SocialIntegrationModel.findOne({
        companyCode,
        platform: "Facebook",
        isConnected: true,
      }).lean()
    : null;

  if (companyIntegration && companyIntegration.username) {
    console.log(`[FB Config] Fallback Facebook company integration cua company=${dbUser.companyCode}, pageId=${companyIntegration.username}, displayName=${companyIntegration.displayName}`);
    return {
      isConnected: true,
      pageId: companyIntegration.username,
      tokenContext: { companyCode, userId, source: "company" },
    };
  }

  console.warn(`[FB Config] Khong tim thay Facebook integration hoat dong cho user=${dbUser.email}, company=${dbUser.companyCode}`);
  return { isConnected: false };
}

async function verifyFacebookWebhookSignature(req: Request) {
  const rawBody = (req as Request & { rawBody?: string }).rawBody;
  const signature = req.get("x-hub-signature-256") || "";
  const signatureMatch = /^sha256=([a-f0-9]{64})$/i.exec(signature);
  const pageIds = Array.isArray(req.body?.entry)
    ? req.body.entry.map((entry: any) => String(entry?.id || "").trim()).filter(Boolean)
    : [];

  if (!rawBody || !signatureMatch || pageIds.length === 0) return false;

  const [companyIntegrations, personalSecrets] = await Promise.all([
    // Read through the model so its secret getters decrypt the stored App Secret.
    SocialIntegrationModel.find({
      platform: "Facebook",
      isConnected: true,
      username: { $in: pageIds },
    }).select("appSecret"),
    UserModel.distinct("facebookIntegration.appSecret", {
      "facebookIntegration.isConnected": true,
      "facebookIntegration.pageId": { $in: pageIds },
    }),
  ]);
  const secrets = Array.from(new Set([
    ...companyIntegrations.map(integration => integration.appSecret),
    ...personalSecrets,
    process.env.FB_APP_SECRET || "",
  ].filter((secret): secret is string => typeof secret === "string" && !!secret)));
  if (secrets.length === 0) return false;

  const suppliedDigest = Buffer.from(signatureMatch[1], "hex");
  return secrets.some((secret) => {
    const expectedDigest = createHmac("sha256", secret).update(rawBody).digest();
    return suppliedDigest.length === expectedDigest.length && timingSafeEqual(suppliedDigest, expectedDigest);
  });
}


export const fbMessengerController = {
  /**
   * GET /api/v1/facebook/webhook
   * Facebook gọi endpoint này để kiểm tra xem Webhook URL có hoạt động đúng và an toàn không
   */
  async verifyWebhook(req: Request, res: Response): Promise<any> {
    const mode = req.query["hub.mode"] as string;
    const token = req.query["hub.verify_token"] as string;
    const challenge = req.query["hub.challenge"] as string;

    try {
      const result = await fbMessengerService.verifyWebhook(mode, token, challenge);
      console.log("[Facebook Webhook Verification] Xác thực thành công! Phản hồi challenge về Meta.");
      // Phản hồi lại chuỗi challenge bằng plain text
      res.status(200).send(result);
    } catch (error: any) {
      console.error("[Facebook Webhook Verification] Xác thực thất bại:", error.message || error);
      res.status(403).send(error.message || "Xác thực thất bại");
    }
  },

  /**
   * POST /api/v1/facebook/webhook
   * Facebook gọi endpoint này mỗi khi có sự kiện tin nhắn mới
   */
  async receiveWebhookEvent(req: Request, res: Response): Promise<any> {
    try {
      const body = req.body;
      const entryCount = Array.isArray(body?.entry) ? body.entry.length : 0;
      const messageEvents = Array.isArray(body?.entry) ? body.entry.reduce((count: number, entry: any) =>
        count + (Array.isArray(entry?.messaging) ? entry.messaging.length : 0), 0) : 0;
      console.log(`[Facebook Webhook Event] Nhan webhook object=${body?.object || "unknown"}, entries=${entryCount}, messageEvents=${messageEvents}`);

      if (!(await verifyFacebookWebhookSignature(req))) {
        console.warn("[Facebook Webhook Event] Rejected delivery", {
          reason: "invalid_signature",
          pageIds: Array.isArray(body?.entry) ? body.entry.map((entry: any) => String(entry?.id || "")).slice(0, 20) : [],
        });
        return res.status(401).send("INVALID_SIGNATURE");
      }

      // Acknowledge only after the jobs have been saved so Meta can retry a failed write.
      await Promise.all([
        fbMessengerService.enqueueIncomingMessengerEvents(body),
        fbMessengerService.enqueueIncomingCommentEvents(body),
      ]);
      void fbMessengerService.processPendingComments();
      return res.status(200).send("EVENT_RECEIVED");
    } catch (error: any) {
      console.error("[Facebook Webhook Event] Lỗi tiếp nhận webhook:", error);
      if (!res.headersSent) return res.status(503).send("WEBHOOK_TEMPORARILY_UNAVAILABLE");
    }
  },

  /**
   * GET /api/v1/facebook/messenger/conversations
   * API để Frontend lấy danh sách hội thoại của trang
   */
  async getConversations(req: any, res: Response): Promise<any> {
    try {
      const userId = req.user?.id;
      const requestedPageId = typeof req.query.pageId === "string" ? req.query.pageId : undefined;

      if (!userId) {
        return res.status(401).json({
          success: false,
          message: "Người dùng chưa đăng nhập."
        });
      }

      const { isConnected, pageId, tokenContext } = await getFacebookPageConfig(userId, requestedPageId);

      // Nếu người dùng hiện tại chưa kết nối Facebook Page, trả về mảng rỗng ngay lập tức
      if (!isConnected || !pageId) {
        return res.status(200).json({
          success: true,
          data: []
        });
      }

      const limit = req.query.limit !== undefined ? Number(req.query.limit) : 20;
      const skip = req.query.skip !== undefined ? Number(req.query.skip) : 0;
      const shouldSync = req.query.sync === "1" || req.query.sync === "true";
      
      const conversations = await fbMessengerService.getConversations(pageId, { 
        sync: shouldSync,
        limit,
        skip,
        tokenContext,
      });
      
      res.status(200).json({
        success: true,
        data: conversations
      });
    } catch (error: any) {
      console.error("[FB Controller getConversations] Lỗi khi xử lý:", error);
      res.status(500).json({
        success: false,
        message: error.message || "Không thể lấy danh sách cuộc hội thoại."
      });
    }
  },

  /**
   * GET /api/v1/facebook/messenger/conversations/:recipientId/messages
   * API lấy lịch sử tin nhắn của một khách hàng
   */
  async getMessages(req: any, res: Response): Promise<any> {
    try {
      const { recipientId: conversationId } = req.params;
      const userId = req.user?.id;
      const limit = Number(req.query.limit || 20);
      const before = typeof req.query.before === "string" ? req.query.before : undefined;
      const shouldSync = req.query.sync === "1" || req.query.sync === "true";
      const requestedPageId = typeof req.query.pageId === "string" ? req.query.pageId : undefined;

      if (!userId) {
        return res.status(401).json({
          success: false,
          message: "Người dùng chưa đăng nhập."
        });
      }

      const { isConnected, pageId, tokenContext } = await getFacebookPageConfig(userId, requestedPageId);

      // Bảo vệ: Đảm bảo khách hàng này thuộc về Page ID của người dùng hiện tại
      if (!isConnected || !pageId) {
        return res.status(403).json({
          success: false,
          message: "Quyền truy cập bị từ chối. Bạn chưa cấu hình tích hợp Facebook."
        });
      }

      const result = await fbMessengerService.getMessages(pageId, conversationId, {
        limit,
        before,
        sync: shouldSync,
        tokenContext,
      });

      res.status(200).json({
        success: true,
        data: result.messages,
        pagination: result.pagination
      });
    } catch (error: any) {
      console.error("[FB Controller getMessages] Lỗi khi lấy lịch sử tin nhắn:", error);
      res.status(500).json({
        success: false,
        message: error.message || "Không thể lấy lịch sử tin nhắn."
      });
    }
  },

  /**
   * POST /api/v1/facebook/messenger/reply
   * API để nhân viên/AI gửi tin nhắn trả lời khách hàng
   */
  async markRead(req: any, res: Response): Promise<any> {
    try {
      const { recipientId: conversationId } = req.params;
      const userId = req.user?.id;
      const requestedPageId = typeof req.query.pageId === "string" ? req.query.pageId : undefined;

      if (!userId) {
        return res.status(401).json({
          success: false,
          message: "Người dùng chưa đăng nhập."
        });
      }

      const { isConnected, pageId } = await getFacebookPageConfig(userId, requestedPageId);

      if (!isConnected || !pageId) {
        return res.status(403).json({
          success: false,
          message: "Quyền truy cập bị từ chối. Bạn chưa cấu hình tích hợp Facebook."
        });
      }

      const conversation = await fbMessengerService.markConversationRead(pageId, conversationId);

      res.status(200).json({
        success: true,
        message: "Đã đánh dấu đã đọc cuộc hội thoại Facebook.",
        data: conversation
      });
    } catch (error: any) {
      console.error("[FB Controller markRead] Lỗi khi đánh dấu đã đọc:", error);
      res.status(500).json({
        success: false,
        message: error.message || "Không thể đánh dấu đã đọc cuộc hội thoại."
      });
    }
  },

  async resumeAI(req: any, res: Response): Promise<any> {
    try {
      const { recipientId: conversationId } = req.params;
      const userId = req.user?.id;
      const requestedPageId = typeof req.query.pageId === "string" ? req.query.pageId : undefined;

      if (!userId) {
        return res.status(401).json({
          success: false,
          message: "Người dùng chưa đăng nhập."
        });
      }

      const { isConnected, pageId } = await getFacebookPageConfig(userId, requestedPageId);

      if (!isConnected || !pageId) {
        return res.status(403).json({
          success: false,
          message: "Quyền truy cập bị từ chối. Bạn chưa cấu hình tích hợp Facebook."
        });
      }

      const conversation = await fbMessengerService.resumeAIAutoReply(pageId, conversationId);

      res.status(200).json({
        success: true,
        message: "Đã kích hoạt lại AI cho cuộc hội thoại này.",
        data: conversation
      });
    } catch (error: any) {
      console.error("[FB Controller resumeAI] Lỗi:", error);
      res.status(500).json({
        success: false,
        message: error.message || "Không thể kích hoạt lại AI cho cuộc hội thoại này."
      });
    }
  },

  async sendReply(req: any, res: Response): Promise<any> {
    try {
      const { recipientId: conversationId, text, pageId: requestedPageId, replyTo } = req.body;
      const userId = req.user?.id;

      if (!userId) {
        return res.status(401).json({
          success: false,
          message: "Người dùng chưa đăng nhập."
        });
      }

      const { isConnected, pageId, tokenContext } = await getFacebookPageConfig(userId, requestedPageId);

      if (!isConnected || !pageId) {
        return res.status(403).json({
          success: false,
          message: "Quyền truy cập bị từ chối. Bạn chưa cấu hình tích hợp Facebook."
        });
      }

      if (!conversationId || !text) {
        return res.status(400).json({
          success: false,
          message: "Thiếu recipientId hoặc nội dung text."
        });
      }

      const normalizedReplyTo = replyTo && typeof replyTo === "object"
        ? {
            messageId: typeof replyTo.messageId === "string" ? replyTo.messageId : undefined,
            senderLabel: typeof replyTo.senderLabel === "string" ? replyTo.senderLabel : undefined,
            text: typeof replyTo.text === "string" ? replyTo.text : undefined,
          }
        : undefined;
      const result = await fbMessengerService.sendReply(pageId, conversationId, text, "human", tokenContext, undefined, undefined, normalizedReplyTo);

      res.status(200).json({
        success: true,
        message: "Đã gửi tin nhắn phản hồi thành công.",
        data: result
      });
    } catch (error: any) {
      console.error("[FB Controller sendReply] Gửi tin nhắn thất bại:", error);
      const statusCode = error instanceof FacebookMessengerError ? error.statusCode : 500;
      const code = error instanceof FacebookMessengerError ? error.code : "FB_SEND_FAILED";
      res.status(statusCode).json({
        success: false,
        code,
        message: error.message || "Gửi tin nhắn thất bại."
      });
    }
  },

  async sendAttachments(req: any, res: Response): Promise<any> {
    try {
      const userId = req.user?.id;
      if (!userId) {
        return res.status(401).json({ success: false, message: "Người dùng chưa đăng nhập." });
      }
      const conversationId = String(req.body?.conversationId || req.body?.recipientId || "").trim();
      const requestedPageId = typeof req.body?.pageId === "string" ? req.body.pageId : undefined;
      const files = (Array.isArray(req.files) ? req.files : []) as Express.Multer.File[];
      if (!conversationId || files.length === 0) {
        return res.status(400).json({ success: false, message: "Thiếu recipientId hoặc tệp đính kèm." });
      }
      const { isConnected, pageId, tokenContext } = await getFacebookPageConfig(userId, requestedPageId);
      if (!isConnected || !pageId) {
        return res.status(403).json({ success: false, message: "Quyền truy cập bị từ chối. Bạn chưa cấu hình tích hợp Facebook." });
      }

      const results = [];
      for (const file of files) {
        const uploaded = await uploadMessengerAttachmentToCloudinary(file, "igen_erp/facebook_attachments");
        const sent = await fbMessengerService.sendAttachment(
          pageId,
          conversationId,
          { type: uploaded.type, url: uploaded.url, filename: uploaded.filename },
          tokenContext,
        );
        results.push(sent);
      }

      return res.status(200).json({
        success: true,
        message: "Đã gửi tệp đính kèm Facebook thành công.",
        data: results,
      });
    } catch (error: any) {
      console.error("[FB Controller sendAttachments] Gửi tệp thất bại:", error);
      const statusCode = error instanceof FacebookMessengerError ? error.statusCode : 500;
      const code = error instanceof FacebookMessengerError ? error.code : "FB_SEND_FAILED";
      return res.status(statusCode).json({ success: false, code, message: error.message || "Gửi tệp đính kèm Facebook thất bại." });
    }
  },

  async recallMessage(req: any, res: Response): Promise<any> {
    try {
      const userId = req.user?.id;
      if (!userId) return res.status(401).json({ success: false, message: "Người dùng chưa đăng nhập." });
      const messageId = String(req.params?.messageId || "").trim();
      const conversationId = String(req.body?.conversationId || "").trim();
      const requestedPageId = typeof req.body?.pageId === "string" ? req.body.pageId : undefined;
      if (!messageId || !conversationId) {
        return res.status(400).json({ success: false, message: "Thiếu conversationId hoặc messageId." });
      }
      const { isConnected, pageId } = await getFacebookPageConfig(userId, requestedPageId);
      if (!isConnected || !pageId) {
        return res.status(403).json({ success: false, message: "Quyền truy cập bị từ chối. Bạn chưa cấu hình tích hợp Facebook." });
      }
      const result = await fbMessengerService.recallMessage(pageId, conversationId, messageId);
      return res.status(200).json({ success: true, data: result });
    } catch (error: any) {
      console.error("[FB Controller recallMessage] Thu hồi tin nhắn thất bại:", error);
      return res.status(500).json({ success: false, message: error.message || "Thu hồi tin nhắn Facebook thất bại." });
    }
  },

  /**
   * GET /api/v1/facebook/messenger/diagnostics/:conversationId
   * Kiểm tra nhanh vì sao Facebook auto-reply không gửi.
   */
  async diagnoseConversation(req: any, res: Response): Promise<any> {
    try {
      const userId = req.user?.id;
      const { conversationId } = req.params;
      const requestedPageId = typeof req.query.pageId === "string" ? req.query.pageId : undefined;
      if (!userId) {
        return res.status(401).json({ success: false, message: "Người dùng chưa đăng nhập." });
      }

      const { isConnected, pageId, tokenContext } = await getFacebookPageConfig(userId, requestedPageId);
      if (!isConnected || !pageId) {
        return res.status(403).json({ success: false, message: "Bạn chưa cấu hình tích hợp Facebook." });
      }

      const diagnostic = await fbMessengerService.diagnoseConversation(pageId, conversationId, tokenContext);
      return res.status(200).json({ success: true, data: diagnostic });
    } catch (error: any) {
      console.error("[FB Controller diagnoseConversation] Lỗi:", error);
      return res.status(500).json({
        success: false,
        message: error.message || "Không thể chẩn đoán hội thoại Facebook.",
      });
    }
  }

  ,

  /**
   * GET /api/v1/facebook/messenger/diagnostics/page
   * Kiem tra nhanh cau hinh page/token/webhook mapping cua user hien tai.
   */
  async diagnosePageConfig(req: any, res: Response): Promise<any> {
    try {
      const userId = req.user?.id;
      const requestedPageId = typeof req.query.pageId === "string" ? req.query.pageId : undefined;
      if (!userId) {
        return res.status(401).json({ success: false, message: "Người dùng chưa đăng nhập." });
      }

      const { isConnected, pageId } = await getFacebookPageConfig(userId, requestedPageId);
      const diagnostic = await fbMessengerService.diagnosePageConfig(userId, pageId);
      return res.status(200).json({
        success: true,
        data: {
          isConnected,
          pageId: pageId || null,
          ...diagnostic,
        }
      });
    } catch (error: any) {
      console.error("[FB Controller diagnosePageConfig] Loi:", error);
      return res.status(500).json({
        success: false,
        message: error.message || "Không thể chẩn đoán cấu hình Facebook page.",
      });
    }
  },

  /**
   * GET /api/v1/facebook/debug-ai-logs
   * Authenticated diagnostic endpoint scoped to the current user's company.
   */
  async debugAILogs(req: any, res: Response): Promise<any> {
    try {
      const userId = req.user?.id;
      if (!userId) {
        return res.status(401).json({ success: false, message: "Nguoi dung chua dang nhap." });
      }

      const user = await UserModel.findById(userId).select("companyCode role email").lean();
      if (!user) {
        return res.status(404).json({ success: false, message: "Khong tim thay user." });
      }

      const limit = Math.min(Number(req.query.limit || 10), 100);
      const page = Math.max(Number(req.query.page || 1), 1);
      const skip = (page - 1) * limit;

      const baseFilter = user.role === "superadmin" && req.query.companyCode
        ? { companyCode: String(req.query.companyCode).trim().toUpperCase() }
        : { companyCode: String(user.companyCode || "SYSTEM").trim().toUpperCase() };
      const rawChannel = typeof req.query.channel === "string" ? req.query.channel.trim() : "";
      const channelFilter = rawChannel === "facebook" || rawChannel === "zalo" || rawChannel === "test" || rawChannel === "facebook_comment"
        ? rawChannel
        : undefined;
      const filter = {
        ...baseFilter,
        ...(req.query.conversationId ? { conversationId: String(req.query.conversationId).trim() } : {}),
        ...(channelFilter ? { channel: channelFilter } : {}),
      };

      const totalCount = await AIReplyLogModel.countDocuments(filter);
      const logs = await AIReplyLogModel.find(filter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean();

      return res.status(200).json({
        success: true,
        filter,
        count: logs.length,
        total: totalCount,
        page,
        hasMore: skip + logs.length < totalCount,
        logs: logs.map(l => ({
          _id: l._id,
          companyCode: l.companyCode,
          channel: l.channel,
          conversationId: l.conversationId,
          commentId: l.commentId,
          postId: l.postId,
          status: l.status,
          customerMessage: l.customerMessage,
          aiResponse: l.aiResponse,
          contextPreview: l.contextPreview,
          contextMatches: l.contextMatches,
          feedback: l.feedback,
          latencyMs: l.latencyMs,
          createdAt: l.createdAt,
        })),
      });
    } catch (error: any) {
      return res.status(500).json({ success: false, message: error.message });
    }
  },

  /**
   * GET /api/v1/facebook/messenger/post-detail/:postId
   * Fetch a Facebook post's text message, created time, and media URL
   */
  async getPostDetail(req: any, res: Response): Promise<any> {
    const { postId } = req.params;
    try {
      const { pageId } = req.query;
      const userId = req.user?.id;

      if (!postId) {
        return res.status(400).json({ success: false, message: "Thiếu Post ID." });
      }

      if (!userId) {
        return res.status(401).json({ success: false, message: "Người dùng chưa đăng nhập." });
      }

      // Resolve the page access token
      const extractedPageId = postId.includes("_") ? postId.split("_")[0] : undefined;
      const requestedPageId = pageId ? String(pageId) : extractedPageId;
      const pageConfig = await getFacebookPageConfig(userId, requestedPageId);
      const token = pageConfig.isConnected && pageConfig.pageId
        ? await fbMessengerService.getPageAccessTokenByPageId(pageConfig.pageId, pageConfig.tokenContext)
        : null;

      if (!token) {
        return res.status(400).json({
          success: false,
          message: `Không tìm thấy Access Token để xem chi tiết bài viết ID: ${postId}`
        });
      }

      // Query Facebook Graph API
      const url = `https://graph.facebook.com/v25.0/${postId}?fields=message,story,created_time,full_picture&access_token=${token}`;
      const response = await pageRequest(pageConfig.pageId || "", token)(url);
      
      if (!response.ok) {
        const errText = await response.text();
        console.warn(`[FB Controller getPostDetail] Graph API error: ${response.status} - ${errText}`);
        return res.status(400).json({
          success: false,
          message: `Lỗi Facebook Graph API khi tải chi tiết bài viết: ${errText}`
        });
      }

      const data = await response.json();
      return res.status(200).json({
        success: true,
        data: {
          message: data.message || data.story || "Bài viết không có nội dung chữ.",
          created_time: data.created_time || new Date().toISOString(),
          full_picture: data.full_picture || null,
        }
      });
    } catch (error: any) {
      console.error("[FB Controller getPostDetail] Error:", error);
      return res.status(500).json({
        success: false,
        message: error.message || "Lỗi hệ thống khi tải chi tiết bài viết."
      });
    }
  }
};
