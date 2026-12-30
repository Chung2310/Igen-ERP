import { pageRequest } from "../../shared/service/facebook-token";
/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-require-imports, @typescript-eslint/no-unused-vars */
import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import mongoose from "mongoose";
import { FBConversationModel, FBMessageModel } from "../model/fb-messenger.model.ts";
import { AI_REPLY_PRIMARY_MODEL } from "../../../../../shared/marketing-suite/ai-reply-models";
import { UserModel } from "../../../../model/user.model.ts";
import { emitToMessengerAccount } from "../../shared/socket";
import { aiAutoReplyService } from "./ai-auto-reply.service.ts";
import { scheduleHumanAutoResume } from "./human-auto-resume";
import { FACEBOOK_INBOUND_DISPATCH_LEASE_MS, MESSENGER_REPLY_RETRY_BASE_MS } from "./facebook-auto-reply-queue";
import { facebookCommentService } from "./facebook-comment.service.ts";
import { SocialIntegrationModel } from "../../shared/model/social-integration.model.ts";
import { messengerOrderService } from "./messenger-order.service.ts";
import { companyProductCatalogService } from "./company-product-catalog.service.ts";
import { AmbiguousAutoReplyOwnerError, selectAutoReplyCompanyIntegration } from "./auto-reply-owner";
import { facebookSendRequest } from "../../shared/service/facebook-send-request";
import { subscribePageWebhooks } from "../../shared/service/facebook-webhook-subscription";
import { enqueueFacebookWebhook, enqueueLeadContractOcr } from "./messenger-background-jobs";
import {
  FacebookMessengerError,
  createFacebookIntegrationNotFoundError,
  createFacebookReplyWindowExpiredError,
  isFacebookReplyWindowOpen,
  translateFacebookSendError,
} from "./fb-messenger-error";

const profileDenials = new Map<string, number>();
const profileRequests = new Map<string, Promise<any>>();
const PROFILE_DENIAL_TTL_MS = 30 * 60_000;
const PROFILE_DENIAL_CACHE_LIMIT = 4096;
const FACEBOOK_SENDER_ACTION_TIMEOUT_MS = 1500;

export type FacebookTokenContext = {
  companyCode?: string;
  userId?: string;
  source?: "company" | "personal";
};

function normalizeFacebookId(value: any) {
  return String(value || "").trim();
}

function createPostbackMessageId(pageId: string, event: any, title: string, payload: string) {
  const identity = [pageId, event.sender?.id, event.timestamp, title, payload]
    .map((value) => String(value || "").trim())
    .join("\u0000");
  return `fb_postback_${createHash("sha256").update(identity).digest("hex")}`;
}

export const fbMessengerService = {
  normalizeWebhookBody(body: any) {
    if (body?.object === "page" && Array.isArray(body?.entry)) {
      return body;
    }

    const sample = body?.sample;
    if (sample?.field === "messages" && sample?.value?.sender?.id && sample?.value?.recipient?.id) {
      console.log("[FB Service normalizeWebhookBody] Phát hiện payload test từ Meta Webhooks UI. Chuẩn hóa về định dạng page webhook.");
      const sampleValue = sample.value;
      const timestampNumber = Number(sampleValue.timestamp);
      const normalizedEvent = {
        sender: { id: sampleValue.sender.id },
        recipient: { id: sampleValue.recipient.id },
        timestamp: Number.isFinite(timestampNumber) ? timestampNumber * 1000 : Date.now(),
        message: {
          mid: sampleValue.message?.mid || `sample_${createHash("sha256").update(JSON.stringify(sampleValue)).digest("hex")}`,
          text: sampleValue.message?.text || "",
          attachments: sampleValue.message?.attachments || [],
          is_echo: sampleValue.message?.is_echo || false,
        },
      };

      return {
        object: "page",
        entry: [
          {
            id: sampleValue.recipient.id,
            messaging: [normalizedEvent],
          },
        ],
      };
    }

    return body;
  },

  /**
   * Xác thực Webhook (GET request) từ Facebook gửi qua
   */
  async verifyWebhook(mode: string | undefined, token: string | undefined, challenge: string | undefined) {
    const verifyToken = process.env.FB_VERIFY_TOKEN || "igen_erp_fb_verify_2026";

    if (mode === "subscribe" && typeof token === "string" && token && typeof challenge === "string" && challenge) {
      if (token === verifyToken) {
        console.log("[FB Service verifyWebhook] Trùng khớp với Default Verify Token trong biến môi trường!");
        return challenge;
      }

      // Check if any user in DB has configured this verifyToken
      const user = await UserModel.findOne({
        "facebookIntegration.isConnected": true,
        "facebookIntegration.verifyToken": token
      });

      if (user) {
        console.log(`[FB Service verifyWebhook] Trùng khớp với Verify Token được cấu hình bởi user: ${user.email}`);
        return challenge;
      }

      // Randomized encryption means the token must be read through the model getter before comparing.
      const integrations = await SocialIntegrationModel.find({
        platform: "Facebook",
        isConnected: true,
        verifyToken: { $type: "string", $ne: "" },
      }).select("verifyToken");
      const received = Buffer.from(token);
      const matches = integrations.some(integration => {
        const expected = Buffer.from(integration.verifyToken || "");
        return received.length === expected.length && timingSafeEqual(received, expected);
      });

      if (matches) return challenge;
    }

    throw new Error("Mã xác minh không chính xác");
  },

  /**
   * Xử lý dữ liệu Webhook Event (POST request) từ Facebook gửi tới khi có tin nhắn mới
   */
  async enqueueIncomingMessengerEvents(body: any) {
    const normalizedBody = this.normalizeWebhookBody(body);
    if (normalizedBody?.object !== "page") return;
    const { canProcessMessengerWebhook } = await import("../webhook-access");
    for (const entry of normalizedBody.entry || []) {
      const pageId = normalizeFacebookId(entry?.id);
      if (!pageId || !Array.isArray(entry?.messaging)) continue;
      const messaging = entry.messaging.filter((event: any) => event?.message || event?.postback || event?.read);
      if (!messaging.length) continue;
      if (!await canProcessMessengerWebhook("Facebook", pageId)) {
        console.warn("[Facebook Webhook Event] Skipped Page entry", {
          pageId, reason: "page_access_denied", messageEvents: messaging.length,
        });
        continue;
      }
      await enqueueFacebookWebhook(pageId, messaging);
      console.info("[Facebook Webhook Event][MESSENGER_QUEUED]", { pageId, messageEvents: messaging.length });
    }
  },

  async enqueueIncomingCommentEvents(body: any) {
    const normalizedBody = this.normalizeWebhookBody(body);
    if (normalizedBody.object !== "page") return;
    const { canProcessMessengerWebhook } = await import("../webhook-access");
    for (const entry of normalizedBody.entry || []) {
      if (!Array.isArray(entry?.changes)) continue;
      const comments = entry.changes.filter((change: any) =>
        change?.field === "feed" && change.value?.item === "comment" && change.value?.verb === "add");
      if (!comments.length || !await canProcessMessengerWebhook("Facebook", String(entry.id || ""))) continue;
      for (const change of comments) {
        await facebookCommentService.enqueueIncomingComment(String(entry.id || ""), change.value);
      }
    }
  },

  async processPendingComments() {
    return facebookCommentService.processPendingComments();
  },

  async handleWebhookEvent(body: any, options: { commentsAlreadyQueued?: boolean } = {}) {
    const normalizedBody = this.normalizeWebhookBody(body);

    if (normalizedBody.object !== "page") {
      console.warn(`[FB Service handleWebhookEvent] Nhận đối tượng webhook không phải page: "${normalizedBody.object}"`);
      throw new Error("Sự kiện webhook không hợp lệ.");
    }

    const entries = normalizedBody.entry || [];

    for (const entry of entries) {
      const { canProcessMessengerWebhook } = await import("../webhook-access");
      if (!await canProcessMessengerWebhook("Facebook", String(entry.id || ""))) {
        console.warn("[Facebook Webhook Event] Skipped Page entry", {
          pageId: String(entry.id || ""), reason: "page_access_denied", messageEvents: entry.messaging?.length ?? 0,
        });
        continue;
      }
      // 1. Xử lý sự kiện tin nhắn (Messenger)
      const messagingEvents = entry.messaging || [];
      if (messagingEvents.length > 0) {
        for (const event of messagingEvents) {
          if (event.message?.is_echo) {
            await this.processMessageEcho(event, String(entry.id || ""));
          } else if (event.message) {
            const attachmentCount = Array.isArray(event.message?.attachments) ? event.message.attachments.length : 0;
            console.log(
              `[FB Service] Nhận tin nhắn mới: sender=${event.sender?.id}, textLength=${String(event.message.text || "").length}, attachments=${attachmentCount}`
            );
            await this.processIncomingMessage(event, entry.id);
          } else if (event.postback) {
            const title = String(event.postback?.title || "").trim();
            const payload = String(event.postback?.payload || "").trim();
            if (!title && !payload) {
              console.warn(`[FB Service] Bỏ qua postback rỗng: sender=${event.sender?.id || "unknown"}`);
              continue;
            }
            const messageId = createPostbackMessageId(String(entry.id || ""), event, title, payload);
            console.log(
              `[FB Service] Nhận postback: sender=${event.sender?.id || "unknown"}, payloadLength=${payload.length}`
            );
            await this.processIncomingMessage({
              ...event,
              message: {
                mid: messageId,
                text: title,
                actionPayload: payload,
              },
            }, entry.id);
          } else if (event.read) {
            await this.processReadReceipt(event);
          }
        }
      }

      // 2. Xử lý sự kiện thay đổi trên feed bài viết (Bình luận / Post)
      const changesEvents = entry.changes || [];
      if (changesEvents.length > 0) {
        for (const change of changesEvents) {
          if (change.field === "feed") {
            const value = change.value;
            if (value && value.item === "comment" && value.verb === "add") {
              if (!options.commentsAlreadyQueued) {
                await facebookCommentService.enqueueIncomingComment(String(entry.id || ""), value);
              }
            }
          }
        }
      }
    }
    void facebookCommentService.processPendingComments();
  },

  /**
   * Lấy Page Access Token của một User bất kỳ đang liên kết với Page ID này
   */
  async getPageAccessTokenByPageId(pageId: string, context?: FacebookTokenContext): Promise<string | null> {
    const resolvedPageId = normalizeFacebookId(pageId);
    console.log(`[FB Service Token] Đang tìm Access Token cho Page ID: raw=${pageId}, resolved=${resolvedPageId}`);

    if (context?.source === "company" && !String(context.companyCode || "").trim()) {
      console.warn(`[FB Service Token] Từ chối tìm token company cho pageId=${resolvedPageId} vì thiếu companyCode.`);
      return null;
    }
    if (context?.source === "personal" && !String(context.userId || "").trim()) {
      console.warn(`[FB Service Token] Từ chối tìm token cá nhân cho pageId=${resolvedPageId} vì thiếu userId.`);
      return null;
    }

    if (context?.source !== "personal") {
      const companyIntegration = await SocialIntegrationModel.findOne({
        ...(context?.companyCode ? { companyCode: context.companyCode } : {}),
        platform: "Facebook",
        isConnected: true,
        username: resolvedPageId,
      });

      if (companyIntegration?.accessToken) {
        console.log(`[FB Service Token] Đã tìm thấy Page Access Token từ Company Integration: ${companyIntegration.displayName}, company=${companyIntegration.companyCode}, pageId=${resolvedPageId}`);
        return companyIntegration.accessToken;
      }
    }

    if (context?.source !== "company") {
      const user = await UserModel.findOne({
        ...(context?.userId ? { _id: context.userId } : {}),
        ...(context?.companyCode && !context?.userId ? { companyCode: context.companyCode } : {}),
        "facebookIntegration.isConnected": true,
        "facebookIntegration.pageId": resolvedPageId,
      });

      if (user?.facebookIntegration?.pageAccessToken) {
        console.log(`[FB Service Token] Đã tìm thấy Page Access Token từ tài khoản User: ${user.email}, company=${user.companyCode || "SYSTEM"}, pageId=${resolvedPageId}`);
        return user.facebookIntegration.pageAccessToken;
      }
    }

    if (context?.companyCode || context?.userId || context?.source) {
      console.warn(`[FB Service Token] Không tìm thấy token đúng phạm vi cho pageId=${resolvedPageId}, company=${context.companyCode || "none"}, userId=${context.userId || "none"}, source=${context.source || "none"}. Từ chối fallback chéo tenant.`);
      return null;
    }
    
    const samePlatformIntegrations = await SocialIntegrationModel.find({
      platform: "Facebook",
      isConnected: true,
    }).select("companyCode displayName username").lean();
    console.warn(`[FB Service Token] Khong tim thay config khop chinh xac cho Page ID=${pageId}. Cac company integration Facebook dang co: ${samePlatformIntegrations.map((item: any) => `${item.companyCode}:${item.displayName}:${item.username}`).join(" | ") || "none"}`);
    const envPageId = normalizeFacebookId(process.env.FB_PAGE_ID);
    const envToken = process.env.FB_PAGE_ACCESS_TOKEN || "";
    if (envToken && envPageId && envPageId === resolvedPageId) {
      console.log(`[FB Service Token] Dùng Page Access Token từ env vì FB_PAGE_ID khớp: pageId=${resolvedPageId}`);
      return envToken;
    }

    console.warn(`[FB Service Token] Từ chối fallback token env vì không có FB_PAGE_ID khớp với Page ID=${resolvedPageId}.`);
    return null;
  },

  subscribePageWebhooks,

  async enrichConversationProfile(pageId: string, senderId: string, conversationId: string) {
    try {
      const token = await this.getPageAccessTokenByPageId(pageId);
      if (!token) {
        return;
      }

      const profile = await this.getSenderProfile(senderId, token);
      if (!profile) {
        return;
      }

      const updatedConversation = await FBConversationModel.findOneAndUpdate(
        { _id: conversationId, pageId },
        {
          senderName: `${profile.first_name || ""} ${profile.last_name || ""}`.trim() || "Khach hang Facebook",
          avatarUrl: profile.profile_pic || "",
        },
        { new: true }
      );

      if (updatedConversation) {
        emitToMessengerAccount("facebook", pageId, "conversation_updated", updatedConversation);
      }
    } catch (error) {
      console.error("[FB Service enrichConversationProfile] Khong the cap nhat profile Facebook:", error);
    }
  },

  /** Save Page sends received through webhook without treating them as new customer input. */
  async processMessageEcho(event: any, pageId: string) {
    const senderId = String(event.sender?.id || "").trim();
    const recipientId = String(event.recipient?.id || "").trim();
    const messageId = String(event.message?.mid || "").trim();
    if (!event.message?.is_echo || senderId !== pageId || !recipientId || recipientId === pageId || !messageId) return;
    const text = String(event.message.text || "");
    const attachments = (Array.isArray(event.message.attachments) ? event.message.attachments : [])
      .map((item: any) => ({ type: item.type || "attachment", url: item.payload?.url || "" }));
    if (!text && !attachments.length) return;
    const rawTimestamp = Number(event.timestamp);
    const timestamp = Number.isFinite(rawTimestamp) && rawTimestamp > 0
      ? new Date(Math.min(rawTimestamp, Date.now())) : new Date();
    const metadata = event.message.metadata;
    const senderType = metadata === "igen-erp:ai" ? "ai" : metadata === "igen-erp:human" ? "human" : undefined;
    let conversation = await FBConversationModel.findOneAndUpdate({ pageId, recipientId }, {
      $setOnInsert: { pageId, recipientId, lastMessageText: text || "[Đính kèm]", lastMessageAt: timestamp },
    }, { upsert: true, new: true, setDefaultsOnInsert: true });
    if (!conversation) throw new Error(`Không thể tạo hội thoại từ echo messageId=${messageId}`);
    // Meta can echo before Send API returns. Preserve AI/session fields on existing rows.
    const message = await FBMessageModel.findOneAndUpdate({ messageId }, { $setOnInsert: {
      conversationId: conversation._id, senderId, recipientId, direction: "outbound", text, attachments,
      messageId, timestamp, status: "delivered", ...(senderType ? { senderType } : {}),
    } }, { upsert: true, new: true, setDefaultsOnInsert: true });
    if (!message) throw new Error(`Không thể lưu Facebook echo messageId=${messageId}`);
    // Native Facebook/Page replies have no ERP metadata. Trust persisted AI
    // attribution too: a delayed echo of our own reply must not pause the bot.
    if (senderType !== "ai" && message.senderType !== "ai") {
      const sentAt = message.timestamp;
      const pauseUntil = await aiAutoReplyService.getHumanReplyPauseUntil?.("facebook", pageId, sentAt)
        || new Date(sentAt.getTime() + 30 * 60_000);
      const resumeScheduled = await scheduleHumanAutoResume({ channel: "facebook", platformId: pageId,
        conversationId: String(conversation._id), messageId, messageAt: sentAt, dueAt: pauseUntil });
      if (resumeScheduled) {
        if (pauseUntil > new Date()) {
          aiAutoReplyService.cancelPendingReply(String(conversation._id), "human_reply");
        }
        await FBConversationModel.updateOne({
          _id: conversation._id, pageId,
          $or: [{ lastAssistantMessageAt: null }, { lastAssistantMessageAt: { $lte: sentAt } }],
        }, { $set: { followUpStatus: "responded" } });
        // Publish the pause even if a newer inbound owns the conversation preview.
        const current = await FBConversationModel.findOne({ _id: conversation._id, pageId });
        if (current) {
          conversation = current;
          await emitToMessengerAccount("facebook", pageId, "conversation_updated", current);
        }
      }
    }
    await emitToMessengerAccount("facebook", pageId, "new_message", { message, conversation });
    // Delayed echoes must not replace the preview of a newer customer message.
    const updated = await FBConversationModel.findOneAndUpdate({ _id: conversation._id, pageId, lastMessageAt: { $lte: timestamp } }, {
      $set: { lastMessageText: text || "[Đính kèm]", lastMessageAt: timestamp },
    }, { new: true });
    if (updated) await emitToMessengerAccount("facebook", pageId, "conversation_updated", updated);
    console.info(`[FB Service echo] Outbound synchronized: pageId=${pageId}, conversationId=${conversation._id}, messageId=${messageId}`);
  },

  /**
   * Lưu tin nhắn đến vào DB và tạo cuộc hội thoại nếu chưa có
   */
  async processIncomingMessage(event: any, pageId?: string) {
    const senderId = String(event.sender?.id || "").trim(); // PSID của khách hàng
    const recipientId = String(event.recipient?.id || pageId || "").trim(); // ID của Fanpage mình (pageId)
    if (!senderId || !recipientId) {
      console.warn("[FB Service processIncomingMessage] Bỏ qua event thiếu sender hoặc recipient.");
      return;
    }
    const message = event.message;
    const messageId = normalizeFacebookId(message?.mid) || `fb_in_${createHash("sha256")
      .update(JSON.stringify([recipientId, senderId, event.timestamp, message])).digest("hex")}`;
    const eventTimestamp = Number(event.timestamp);
    const timestamp = Number.isFinite(eventTimestamp) ? new Date(eventTimestamp) : new Date();

    const resolvedPageId = pageId || recipientId;
    if (senderId === resolvedPageId || event.message?.is_echo) {
      console.log(`[FB Service processIncomingMessage] Bỏ qua tin nhắn outbound từ Page ${resolvedPageId}`);
      return;
    }

    const messageText = String(message?.text || "").trim();
    const rawAttachments = Array.isArray(message?.attachments) ? message.attachments : [];
    const attachments = rawAttachments.map((att: any) => ({
      type: att?.type || "attachment",
      url: att?.payload?.url || "",
    }));
    const actionPayload = String(message?.actionPayload || message?.quick_reply?.payload || "").trim();
    const text = messageText || (actionPayload ? "Đã chọn tùy chọn" : "");

    if (!text && attachments.length === 0 && !actionPayload) {
      return;
    }

    const token = await this.getPageAccessTokenByPageId(resolvedPageId);
    const duplicateMsg = await FBMessageModel.exists({ messageId });
    if (duplicateMsg) {
      console.log(`[FB Service processIncomingMessage] Bỏ qua webhook trùng messageId=${messageId}`);
      return;
    }

    // Lấy token động từ DB dựa theo Page ID của tin nhắn đến

    // 1. Kiểm tra xem đã có cuộc hội thoại với khách hàng này chưa
    let conversation = await FBConversationModel.findOne({ recipientId: senderId, pageId: resolvedPageId });

    if (!conversation) {
      let senderName = "Khách hàng Facebook";
      let avatarUrl = "";

      if (token) {
        try {
          const profile = await Promise.race([
            this.getSenderProfile(senderId, token),
            new Promise<null>((resolve) => setTimeout(() => resolve(null), 350))
          ]);
          if (profile) {
            senderName = `${profile.first_name || ""} ${profile.last_name || ""}`.trim() || "Khách hàng Facebook";
            avatarUrl = profile.profile_pic || "";
          }
        } catch (err: any) {
          console.error("[FB Service] Thất bại khi lấy thông tin profile từ Graph API:", err.message || err);
        }
      }

      conversation = new FBConversationModel({
        recipientId: senderId,
        senderName,
        avatarUrl,
        pageId: resolvedPageId,
        lastMessageText: text || "[Đính kèm]",
        lastMessageAt: timestamp,
        unreadCount: 0,
        status: "open",
      });
      try {
        await conversation.save();
      } catch (err: any) {
        if (err?.code === 11000) {
          conversation = await FBConversationModel.findOne({ recipientId: senderId, pageId: resolvedPageId });
          if (!conversation) {
            throw err;
          }
        } else {
          throw err;
        }
      }
      console.log(`[FB Service processIncomingMessage] 💾 CONVERSATION NEW: Đã tạo cuộc hội thoại mới _id=${conversation._id.toString()}`);
    }

    // Claim atomically because Meta may deliver the same webhook concurrently.
    const dispatchAfter = new Date(Date.now() + FACEBOOK_INBOUND_DISPATCH_LEASE_MS);
    let insertResult;
    try {
      insertResult = await FBMessageModel.updateOne(
        { messageId },
        {
          $setOnInsert: {
            conversationId: conversation._id,
            senderId,
            recipientId,
            direction: "inbound",
            text,
            ...(actionPayload ? { actionPayload } : {}),
            attachments,
            messageId,
            timestamp,
            status: "delivered",
            autoReplyDispatchPending: true,
            autoReplyDispatchAfter: dispatchAfter,
          },
        },
        { upsert: true },
      );
    } catch (error: any) {
      if (error?.code === 11000) {
        console.log(`[FB Service processIncomingMessage] Bỏ qua webhook trùng messageId=${messageId}`);
        return;
      }
      throw error;
    }

    if (insertResult.upsertedCount !== 1) {
      console.log(`[FB Service processIncomingMessage] Bỏ qua webhook trùng messageId=${messageId}`);
      return;
    }

    const newMsg = await FBMessageModel.findOne({ messageId });
    if (!newMsg) {
      throw new Error(`Không thể đọc lại tin nhắn Facebook vừa lưu: ${messageId}`);
    }

    const updatedConversation = await FBConversationModel.findByIdAndUpdate(
      conversation._id,
      {
        $set: {
          lastMessageText: text || "[Đính kèm]",
          lastMessageAt: timestamp,
          status: "open",
        },
        $inc: { unreadCount: 1 },
      },
      { new: true },
    );
    if (updatedConversation) {
      conversation = updatedConversation;
    }

    console.log(`[FB Service processIncomingMessage] 💾 CONVERSATION UPDATE: Đã cập nhật hội thoại _id=${conversation._id.toString()}, unreadCount=${conversation.unreadCount}`);
    console.log("[FB Service][INBOUND_SAVED]", JSON.stringify({
      source: "webhook", pageId: resolvedPageId, conversationId: String(conversation._id), messageId,
      messageAgeMs: Date.now() - timestamp.getTime(),
    }));

    // Realtime update via Socket.IO
    emitToMessengerAccount("facebook", resolvedPageId, "new_message", {
      message: newMsg,
      conversation: conversation
    });
    emitToMessengerAccount("facebook", resolvedPageId, "conversation_updated", conversation);

    const conversationId = conversation._id.toString();
    const contractOcr = enqueueLeadContractOcr({ platform: "facebook", pageId: resolvedPageId, conversationId, messageId }, attachments);
    const handleOrderMessage = async () => {
      try {
        const { chatOrderFlowRegistry } = await import("./chat-ordering/registry");
        const orderFlow = await chatOrderFlowRegistry.resolveForPage(resolvedPageId);
        const orderFlowEnabled = orderFlow?.key === "page-intake" || Boolean(await orderFlow?.isEnabled(resolvedPageId));
        const orderFlowActive = orderFlow ? await orderFlow.isActive(resolvedPageId, conversationId) : false;
        const receiptOrder = orderFlowActive ? null : await messengerOrderService.capturePaymentReceipt(
          resolvedPageId,
          conversationId,
          messageId,
          attachments,
          token || undefined,
        );
        if (receiptOrder) {
          await this.sendReply(
            resolvedPageId,
            conversationId,
            `Shop đã nhận biên lai cho đơn ${receiptOrder.orderId}. Shop sẽ kiểm tra và xác nhận sau khi đối soát giao dịch.`,
            "ai",
          );
          return;
        }

        const productSelection = orderFlowActive ? null : await messengerOrderService.captureProductSelection(
          resolvedPageId,
          conversationId,
          messageId,
          attachments,
          token || undefined,
        );
        if (productSelection) {
          await this.sendReply(resolvedPageId, conversationId, `Shop đã lưu ảnh ${productSelection.itemLabel} bạn chọn.`, "ai");
          return;
        }

        if (!orderFlowEnabled && !orderFlowActive && messengerOrderService.isConfirmationMessage(text, actionPayload)) {
          const order = await messengerOrderService.captureConfirmedOrder(resolvedPageId, conversationId, messageId, text, actionPayload);
          if (order) {
            const depositRequest = await messengerOrderService.getDepositRequest(order.orderId);
            if (depositRequest) {
              await this.sendReply(resolvedPageId, conversationId, depositRequest, "ai");
              await messengerOrderService.markDepositRequested(order.orderId);
              const paymentQr = await messengerOrderService.getDepositPaymentQr(order.orderId);
              if (paymentQr) {
                try {
                  await this.sendImage(resolvedPageId, conversationId, paymentQr.imageUrl, undefined, "[Mã VietQR thanh toán]");
                } catch (qrError) {
                  console.error(`[FB Service processIncomingMessage] Khong the gui VietQR orderId=${order.orderId}:`, qrError);
                }
              }
              return;
            }
          }
        }

        if (text && !orderFlowActive) {
          const suggestions = await companyProductCatalogService.findSuggestionsForPage(resolvedPageId, text);
          if (suggestions?.images.length) {
            let sentCount = 0;
            for (const image of suggestions.images) {
              try {
                await this.sendImage(resolvedPageId, conversationId, image.imageUrl, undefined, `[Ảnh ${suggestions.itemLabel}]`);
                sentCount += 1;
              } catch (imageError) {
                console.error(`[FB Service processIncomingMessage] Không thể gửi ảnh mẫu ${image.id}:`, imageError);
              }
            }
            if (sentCount) {
              conversation.productCatalogSentAt = new Date();
              conversation.productCatalogCategory = suggestions.categoryName;
              conversation.productCatalogItemLabel = suggestions.itemLabel;
              conversation.productSelectionStatus = "awaiting_selection";
              await conversation.save();
              await this.sendReply(resolvedPageId, conversationId, suggestions.selectionMessage, "ai");
              return;
            }
          }
        }
      } catch (error) {
        console.error(`[FB Service processIncomingMessage] Khong the xu ly don/bien lai Messenger messageId=${messageId}:`, error);
      }

      console.log(
        `[FB Service processIncomingMessage] TRIGGER AI: conversationId=${conversationId}, ` +
        `pageId=${resolvedPageId}, messageId=${messageId}, textLength=${text.length}`
      );
      await aiAutoReplyService.triggerAutoReply("facebook", resolvedPageId, conversationId, text, messageId, { propagateError: true });
    };
    const dispatchLease = { messageId, conversationId, autoReplyDispatchPending: true, autoReplyDispatchAfter: dispatchAfter };
    void handleOrderMessage().then(async () => {
      // Clear only after a custom response or a durable AI dispatch succeeds.
      await FBMessageModel.updateOne(dispatchLease, {
        $unset: { autoReplyDispatchPending: 1, autoReplyDispatchAfter: 1 },
      });
    }).catch(async (error) => {
      console.error(`[FB Service processIncomingMessage] Chờ worker khôi phục phản hồi messageId=${messageId}:`, error);
      // The dispatch has ended, so recovery need not wait for the crash lease to expire.
      const retryAt = new Date(Date.now() + MESSENGER_REPLY_RETRY_BASE_MS);
      await FBMessageModel.updateOne(dispatchLease, {
        $set: { autoReplyDispatchAfter: retryAt },
      }).then(result => {
        if (result.matchedCount) {
          console.info("[FB Service][DISPATCH_RETRY]", JSON.stringify({ conversationId, messageId, retryAt }));
        }
      }).catch(() => console.error(`[FB Service] Không thể lên lịch thử lại cho messageId=${messageId}`));
    });
    await contractOcr;
  },

  /**
   * Cập nhật trạng thái đã đọc của tin nhắn
   */
  async processReadReceipt(event: any) {
    const senderId = event.sender?.id;
    const pageId = event.recipient?.id;
    if (!senderId || !pageId) {
      console.warn("[FB Read Receipt] Bỏ qua receipt thiếu sender hoặc page ID.");
      return;
    }
    await FBConversationModel.findOneAndUpdate(
      { recipientId: senderId, pageId },
      { unreadCount: 0 }
    );
  },

  async markConversationRead(pageId: string, conversationId: string) {
    const conversation = await FBConversationModel.findOne({ _id: conversationId, pageId });
    if (!conversation) {
      throw new Error("Không tìm thấy hội thoại Facebook.");
    }

    if (conversation.unreadCount !== 0) {
      conversation.unreadCount = 0;
      await conversation.save();
      emitToMessengerAccount("facebook", pageId, "conversation_updated", conversation);
    }

    return { success: true };
  },

  async resumeAIAutoReply(pageId: string, conversationId: string) {
    const conversation = await FBConversationModel.findOne({ _id: conversationId, pageId });
    if (!conversation) {
      throw new Error("Không tìm thấy hội thoại Facebook.");
    }
    conversation.aiPausedUntil = undefined;
    await conversation.save();
    emitToMessengerAccount("facebook", pageId, "conversation_updated", conversation);
    return conversation;
  },

  /**
   * Gọi Graph API lấy Profile từ PSID bằng Token động
   */
  getSenderProfile(psid: string, token: string): Promise<any> {
    const key = `${createHash("sha256").update(token).digest("hex")}:${psid}`;
    const expiresAt = profileDenials.get(key) ?? 0;
    if (expiresAt > Date.now()) return Promise.resolve(null);
    if (expiresAt) profileDenials.delete(key);
    const inFlight = profileRequests.get(key);
    if (inFlight) return inFlight;
    const request = this.fetchSenderProfile(psid, token, key).finally(() => profileRequests.delete(key));
    profileRequests.set(key, request);
    return request;
  },

  async fetchSenderProfile(psid: string, token: string, cacheKey: string): Promise<any> {
    const url = `https://graph.facebook.com/v25.0/${encodeURIComponent(psid)}?fields=first_name,last_name,profile_pic&access_token=${encodeURIComponent(token)}`;
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(5000) });
      if (!response.ok) {
        const errText = await response.text();
        const denied = response.status >= 400 && response.status < 500 && response.status !== 429
          && (/"error_subcode"\s*:\s*33\b/.test(errText) || /"code"\s*:\s*(10|100|200)\b/.test(errText));
        if (denied) {
          if (profileDenials.size >= PROFILE_DENIAL_CACHE_LIMIT) {
            const oldest = profileDenials.keys().next().value;
            if (oldest !== undefined) profileDenials.delete(oldest);
          }
          profileDenials.set(cacheKey, Date.now() + PROFILE_DENIAL_TTL_MS);
          console.warn("[FB Service GraphAPI] Facebook từ chối lấy profile; giữ thông tin hội thoại hiện tại.");
        } else {
          console.error(`[FB Service GraphAPI] Lỗi phản hồi từ Graph API: ${response.status} - ${errText}`);
        }
        return null;
      }
      return await response.json();
    } catch (error) {
      console.error("[FB Service GraphAPI] Lỗi kết nối Graph API:", error);
      return null;
    }
  },

  /**
   * Gửi tin nhắn phản hồi tới khách hàng qua Facebook Send API (sử dụng Token của Page tương ứng)
   */
  async sendReply(
    pageId: string,
    conversationId: string,
    text: string,
    senderType: "human" | "ai" = "human",
    tokenContext?: FacebookTokenContext,
    consultationSessionId?: string,
    beforeSend?: () => Promise<void>,
    replyTo?: { messageId?: string; senderLabel?: string; text?: string },
  ) {
    const conversation = await FBConversationModel.findOne({ _id: conversationId, pageId });
    if (!conversation) {
      throw new Error("Không tìm thấy cuộc hội thoại để gửi phản hồi.");
    }

    // Hủy các phản hồi AI đang lên lịch do nhân viên đã can thiệp
    if (senderType === "human") {
      aiAutoReplyService.cancelPendingReply(conversationId, "human_reply");
      await FBConversationModel.updateOne({ _id: conversation._id, pageId }, {
        $set: { aiPausedUntil: await aiAutoReplyService.getHumanReplyPauseUntil?.("facebook", pageId)
          || new Date(Date.now() + 30 * 60_000), followUpStatus: "responded" },
      });
    }

    const recipientPsid = conversation.recipientId;
    const resolvedPageId = conversation.pageId || pageId || process.env.FB_PAGE_ID || "";
    console.log(
      `[FB Service sendReply] Chuẩn bị gửi reply: conversationId=${conversationId}, pageId=${resolvedPageId}, ` +
      `recipientPsid=${recipientPsid}, textLength=${String(text || "").length}`
    );
    
    // Lấy token động của Page này từ DB
    const token = await this.getPageAccessTokenByPageId(resolvedPageId, tokenContext);
    
    if (!token) {
      console.error(`[FB Service sendReply] Lỗi: Không thể tìm thấy Access Token cấu hình cho Page ID: ${resolvedPageId}`);
      throw createFacebookIntegrationNotFoundError();
    }

    const latestInbound = await FBMessageModel.findOne({
      conversationId: conversation._id,
      direction: "inbound",
    }).sort({ timestamp: -1 });

    if (!isFacebookReplyWindowOpen(latestInbound?.timestamp)) {
      throw createFacebookReplyWindowExpiredError();
    }

    const url = `https://graph.facebook.com/v25.0/me/messages?access_token=${token}`;
    
    const body = {
      recipient: { id: recipientPsid },
      message: { text, metadata: `igen-erp:${senderType}` },
      messaging_type: "RESPONSE"
    };

    // Check the follow-up guard immediately before delivery.
    if (beforeSend) await beforeSend();
    const graphStartedAt = Date.now();
    try {
      const response = await pageRequest(tokenContext?.source === "personal" ? "" : resolvedPageId, token, facebookSendRequest, beforeSend)(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });

      if (!response.ok) {
        const textErr = await response.text();
        console.error(`[FB Service sendReply] Send API phản hồi lỗi: ${response.status} - ${textErr}`);
        
        const translatedError = translateFacebookSendError(textErr, response.status);

        if (translatedError.code === "FB_ACCESS_TOKEN_INVALID") {
          const integration = await SocialIntegrationModel.findOne({
            ...(tokenContext?.companyCode ? { companyCode: tokenContext.companyCode } : {}),
            platform: "Facebook",
            username: resolvedPageId,
          });
          const { telegramService } = require("../../shared/service/telegram.service.ts");
          await telegramService.sendIntegrationDisconnectAlert(
            "Facebook",
            integration?.displayName || "Facebook Page",
            resolvedPageId,
            integration?.companyCode || "SYSTEM",
            `Mã lỗi Facebook: ${response.status}. Chi tiết: ${textErr.slice(0, 150)}`
          ).catch((e: any) => console.error("[FB Service] Không thể gửi cảnh báo lỗi Token về Telegram:", e));
        }

        throw translatedError;
      }

      const data = await response.json();
      console.log(
        `[FB Service sendReply] Send API thành công: conversationId=${conversationId}, ` +
        `facebookMessageId=${data.message_id || "n/a"}, senderType=${senderType}, graphMs=${Date.now() - graphStartedAt}`
      );

      conversation.lastMessageText = text;
      conversation.lastMessageAt = new Date();
      conversation.unreadCount = 0;
      if (senderType === "human") {
        conversation.aiPausedUntil = await aiAutoReplyService.getHumanReplyPauseUntil?.("facebook", resolvedPageId)
          || new Date(Date.now() + 30 * 60_000);
        conversation.followUpStatus = "responded";
      }
      const outboundMessageId = data.message_id || `out_${conversation._id.toString()}_${randomUUID()}`;
      const newMsg = await FBMessageModel.findOneAndUpdate(
        { messageId: outboundMessageId },
        {
          ...(consultationSessionId ? { $set: { consultationSessionId } } : {}),
          $setOnInsert: {
            conversationId: conversation._id,
            senderId: resolvedPageId,
            recipientId: recipientPsid,
            direction: "outbound",
            senderType,
            text,
            attachments: [],
            messageId: outboundMessageId,
            timestamp: new Date(),
            status: "sent",
            ...(replyTo ? { replyTo } : {}),
          },
        },
        { upsert: true, new: true, setDefaultsOnInsert: true },
      );
      if (!newMsg) {
        throw new Error(`Không thể lưu phản hồi Facebook messageId=${outboundMessageId}`);
      }
      if (senderType === "human") {
        const dueAt = await aiAutoReplyService.getHumanReplyPauseUntil?.("facebook", resolvedPageId, newMsg.timestamp)
          || new Date(newMsg.timestamp.getTime() + 30 * 60_000);
        const resumeScheduled = await scheduleHumanAutoResume({ channel: "facebook", platformId: resolvedPageId,
          conversationId: String(conversation._id), messageId: newMsg.messageId, messageAt: newMsg.timestamp, dueAt });
        if (resumeScheduled) {
          conversation.lastHumanReplyAt = newMsg.timestamp;
          conversation.aiPausedUntil = dueAt;
          conversation.aiResumeStatus = "pending";
          conversation.aiResumeAt = dueAt;
          conversation.aiResumeSourceMessageId = newMsg.messageId;
          conversation.aiResumeAttempts = 0;
        }
      }
      console.log(
        `[FB Service sendReply] Đã lưu outbound message: conversationId=${conversationId}, messageId=${newMsg.messageId}`
      );

      // Realtime update via Socket.IO
      await emitToMessengerAccount("facebook", resolvedPageId, "new_message", {
        message: newMsg,
        conversation: conversation
      }).catch((error) => console.error(`[FB Service sendReply] Outbound saved but realtime delivery failed: messageId=${outboundMessageId}`, error));
      // A summary failure must never hide a message already accepted by Facebook.
      await conversation.save().catch((error: unknown) => console.error(`[FB Service sendReply] Outbound saved but conversation summary failed: messageId=${outboundMessageId}`, error));
      await emitToMessengerAccount("facebook", resolvedPageId, "conversation_updated", conversation)
        .catch((error) => console.error(`[FB Service sendReply] Conversation event failed: messageId=${outboundMessageId}`, error));

      return {
        status: "success",
        messageId: newMsg.messageId,
      };
    } catch (error: any) {
      console.error("[FB Service sendReply] Thất bại khi gửi hoặc lưu phản hồi:", error);
      if (error instanceof FacebookMessengerError) {
        throw error;
      }
      throw new FacebookMessengerError(
        "Không thể hoàn tất việc gửi tin nhắn Facebook lúc này. Vui lòng thử lại.",
        500,
        "FB_SEND_FAILED",
      );
    }
  },

  async sendAttachment(
    pageId: string,
    conversationId: string,
    attachment: { type: "image" | "video" | "file"; url: string; filename?: string },
    tokenContext?: FacebookTokenContext,
    beforeSend?: () => Promise<void>,
  ) {
    const conversation = await FBConversationModel.findOne({ _id: conversationId, pageId });
    if (!conversation) throw new Error("Không tìm thấy cuộc hội thoại để gửi tệp đính kèm.");
    if (!beforeSend) {
      aiAutoReplyService.cancelPendingReply(conversationId, "human_reply", "facebook");
    }
    const recipientPsid = conversation.recipientId;
    const resolvedPageId = conversation.pageId || pageId || process.env.FB_PAGE_ID || "";
    const token = await this.getPageAccessTokenByPageId(resolvedPageId, tokenContext);
    if (!token) throw createFacebookIntegrationNotFoundError();
    const url = `https://graph.facebook.com/v25.0/me/messages?access_token=${token}`;
    if (beforeSend) await beforeSend();
    const response = await pageRequest(tokenContext?.source === "personal" ? "" : resolvedPageId, token, facebookSendRequest, beforeSend)(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        recipient: { id: recipientPsid },
        message: {
          metadata: `igen-erp:${beforeSend ? "ai" : "human"}`,
          attachment: {
            type: attachment.type,
            payload: { url: attachment.url, is_reusable: true },
          },
        },
        messaging_type: "RESPONSE",
      }),
    });
    if (!response.ok) {
      const responseText = await response.text();
      throw translateFacebookSendError(responseText, response.status);
    }
    const data = await response.json();
    const messageLabel = attachment.type === "image"
      ? "[Hình ảnh]"
      : attachment.type === "video"
        ? "[Video]"
        : attachment.filename ? `[Tệp: ${attachment.filename}]` : "[Tệp đính kèm]";
    conversation.lastMessageText = messageLabel;
    conversation.lastMessageAt = new Date();
    conversation.unreadCount = 0;
    if (!beforeSend) {
      conversation.aiPausedUntil = (await aiAutoReplyService.getHumanReplyPauseUntil?.("facebook", resolvedPageId))
        || new Date(Date.now() + 30 * 60_000);
    }
    const outboundMessageId = data.message_id || `out_${attachment.type}_${conversation._id.toString()}_${randomUUID()}`;
    const newMsg = await FBMessageModel.findOneAndUpdate(
      { messageId: outboundMessageId },
      {
        $setOnInsert: {
          conversationId: conversation._id,
          senderId: resolvedPageId,
          recipientId: recipientPsid,
          direction: "outbound",
          senderType: beforeSend ? "ai" : "human",
          text: "",
          attachments: [{ type: attachment.type, url: attachment.url }],
          messageId: outboundMessageId,
          timestamp: new Date(),
          status: "sent",
        },
      },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    );
    if (!newMsg) throw new Error(`Không thể lưu tệp Facebook messageId=${outboundMessageId}`);
    if (!beforeSend) {
      const dueAt = await aiAutoReplyService.getHumanReplyPauseUntil?.("facebook", resolvedPageId, newMsg.timestamp)
        || new Date(newMsg.timestamp.getTime() + 30 * 60_000);
      const resumeScheduled = await scheduleHumanAutoResume({ channel: "facebook", platformId: resolvedPageId,
        conversationId: String(conversation._id), messageId: newMsg.messageId, messageAt: newMsg.timestamp, dueAt });
      if (resumeScheduled) {
        conversation.lastHumanReplyAt = newMsg.timestamp;
        conversation.aiPausedUntil = dueAt;
        conversation.aiResumeStatus = "pending";
        conversation.aiResumeAt = dueAt;
        conversation.aiResumeSourceMessageId = newMsg.messageId;
        conversation.aiResumeAttempts = 0;
      }
    }
    await emitToMessengerAccount("facebook", resolvedPageId, "new_message", { message: newMsg, conversation })
      .catch((error) => console.error(`[FB Service sendAttachment] Outbound saved but realtime delivery failed: messageId=${outboundMessageId}`, error));
    await conversation.save().catch((error: unknown) => console.error(`[FB Service sendAttachment] Outbound saved but conversation summary failed: messageId=${outboundMessageId}`, error));
    await emitToMessengerAccount("facebook", resolvedPageId, "conversation_updated", conversation)
      .catch((error) => console.error(`[FB Service sendAttachment] Conversation event failed: messageId=${outboundMessageId}`, error));
    return { status: "success", messageId: outboundMessageId, attachment: { type: attachment.type, url: attachment.url } };
  },

  async recallMessage(pageId: string, conversationId: string, targetMessageId: string) {
    const conversation = await FBConversationModel.findOne({ _id: conversationId, pageId });
    if (!conversation) {
      throw new Error("Không tìm thấy cuộc hội thoại Facebook.");
    }
    const query = mongoose.Types.ObjectId.isValid(targetMessageId)
      ? { conversationId: conversation._id, $or: [{ _id: targetMessageId }, { messageId: targetMessageId }] }
      : { conversationId: conversation._id, messageId: targetMessageId };
    const message = await FBMessageModel.findOne(query);
    if (!message) {
      throw new Error("Không tìm thấy tin nhắn cần thu hồi.");
    }
    if (message.direction !== "outbound") {
      throw new Error("Chỉ có thể thu hồi tin nhắn do Page gửi đi.");
    }

    message.isRecalled = true;
    message.text = "Tin nhắn đã được thu hồi";
    message.attachments = [];
    await message.save();

    const latest = await FBMessageModel.findOne({ conversationId: conversation._id })
      .sort({ timestamp: -1, _id: -1 })
      .select("_id")
      .lean();
    if (latest && String(latest._id) === String(message._id)) {
      await FBConversationModel.updateOne(
        { _id: conversation._id },
        { $set: { lastMessageText: "Tin nhắn đã được thu hồi" } },
      );
    }
    const updatedConversation = await FBConversationModel.findById(conversation._id);
    if (updatedConversation) {
      await emitToMessengerAccount("facebook", conversation.pageId || pageId, "conversation_updated", updatedConversation)
        .catch((error) => console.error("[FB Service recallMessage] Conversation event failed:", error));
    }
    return { id: String(message._id), messageId: message.messageId, isRecalled: true, text: message.text };
  },

  async sendImage(
    pageId: string,
    conversationId: string,
    imageUrl: string,
    tokenContext?: FacebookTokenContext,
    messageLabel = "[Hình ảnh]",
    beforeSend?: () => Promise<void>,
  ) {
    const conversation = await FBConversationModel.findOne({ _id: conversationId, pageId });
    if (!conversation) throw new Error("Không tìm thấy cuộc hội thoại để gửi ảnh.");
    const recipientPsid = conversation.recipientId;
    const resolvedPageId = conversation.pageId || pageId || process.env.FB_PAGE_ID || "";
    const token = await this.getPageAccessTokenByPageId(resolvedPageId, tokenContext);
    if (!token) throw createFacebookIntegrationNotFoundError();
    const url = `https://graph.facebook.com/v25.0/me/messages?access_token=${token}`;
    if (beforeSend) await beforeSend();
    const response = await pageRequest(tokenContext?.source === "personal" ? "" : resolvedPageId, token, facebookSendRequest, beforeSend)(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        recipient: { id: recipientPsid },
        message: {
          metadata: `igen-erp:${beforeSend ? "ai" : "human"}`,
          attachment: {
            type: "image",
            payload: { url: imageUrl, is_reusable: true },
          },
        },
        messaging_type: "RESPONSE",
      }),
    });
    if (!response.ok) {
      const responseText = await response.text();
      throw translateFacebookSendError(responseText, response.status);
    }
    const data = await response.json();
    conversation.lastMessageText = messageLabel;
    conversation.lastMessageAt = new Date();
    conversation.unreadCount = 0;
    const outboundMessageId = data.message_id || `out_image_${conversation._id.toString()}_${randomUUID()}`;
    const newMsg = await FBMessageModel.findOneAndUpdate(
      { messageId: outboundMessageId },
      {
        $setOnInsert: {
          conversationId: conversation._id,
          senderId: resolvedPageId,
          recipientId: recipientPsid,
          direction: "outbound",
          senderType: beforeSend ? "ai" : "human",
          text: "",
          attachments: [{ type: "image", url: imageUrl }],
          messageId: outboundMessageId,
          timestamp: new Date(),
          status: "sent",
        },
      },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    );
    if (!newMsg) throw new Error(`Không thể lưu ảnh Facebook messageId=${outboundMessageId}`);
    await emitToMessengerAccount("facebook", resolvedPageId, "new_message", { message: newMsg, conversation })
      .catch((error) => console.error(`[FB Service sendImage] Outbound saved but realtime delivery failed: messageId=${outboundMessageId}`, error));
    await conversation.save().catch((error: unknown) => console.error(`[FB Service sendImage] Outbound saved but conversation summary failed: messageId=${outboundMessageId}`, error));
    await emitToMessengerAccount("facebook", resolvedPageId, "conversation_updated", conversation)
      .catch((error) => console.error(`[FB Service sendImage] Conversation event failed: messageId=${outboundMessageId}`, error));
    return { status: "success", messageId: outboundMessageId };
  },

  /**
   * Gửi sender_action (ví dụ: typing_on, typing_off, mark_seen) tới khách hàng qua Facebook Graph API
   */
  async sendSenderAction(
    pageId: string,
    conversationId: string,
    action: "typing_on" | "typing_off" | "mark_seen",
    tokenContext?: FacebookTokenContext,
    signal?: AbortSignal,
  ) {
    if (signal?.aborted) return;
    const conversation = await FBConversationModel.findOne({ _id: conversationId, pageId });
    if (!conversation || signal?.aborted) return;

    const recipientPsid = conversation.recipientId;
    const resolvedPageId = conversation.pageId || pageId || "";
    const token = await this.getPageAccessTokenByPageId(resolvedPageId, tokenContext);
    if (!token || signal?.aborted) return;

    const url = `https://graph.facebook.com/v25.0/me/messages?access_token=${token}`;
    const body = {
      recipient: { id: recipientPsid },
      sender_action: action
    };

    try {
      const timeout = AbortSignal.timeout(FACEBOOK_SENDER_ACTION_TIMEOUT_MS);
      const response = await pageRequest(resolvedPageId, token)(url, {
        method: "POST",
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      await response.body?.cancel();
    } catch (error) {
      if (!signal?.aborted) {
        console.warn("[FB Service sendSenderAction] Không gửi được trạng thái", {
          conversationId, action, error: error instanceof Error ? error.name : "UnknownError",
        });
      }
    }
  },

  async getConversations(
    pageId?: string,
    options?: { sync?: boolean; limit?: number; skip?: number; tokenContext?: FacebookTokenContext },
  ) {
    console.log(`[FB Service getConversations] Lọc hội thoại theo Page ID: ${pageId || "Tất cả"}, limit: ${options?.limit || 20}, skip: ${options?.skip || 0}`);
    const filter = pageId ? { pageId, isSimulation: { $ne: true } } : { isSimulation: { $ne: true } };
    const skip = options?.skip || 0;
    const limit = options?.limit || 20;

    return FBConversationModel.find(filter)
      .sort({ lastMessageAt: -1 })
      .skip(skip)
      .limit(limit);
  },

  /**
   * Lấy lịch sử tin nhắn của cuộc hội thoại
   */
  async getMessages(
    pageId: string,
    conversationId: string,
    options?: { limit?: number; before?: string; sync?: boolean; tokenContext?: FacebookTokenContext },
  ) {
    console.log(`[FB Service getMessages] Lấy tin nhắn cho conversation ${conversationId} thuộc Page ID: ${pageId}`);
    const conversation = await FBConversationModel.findOne({ _id: conversationId, pageId });
    if (!conversation) {
      console.warn(`[FB Service getMessages] Không tìm thấy conversation ${conversationId} thuộc Page ID: ${pageId}.`);
      return {
        messages: [],
        pagination: {
          limit: Math.min(Math.max(Number(options?.limit || 20), 1), 100),
          hasMore: false,
          nextBefore: null,
        },
      };
    }

    // Reset số lượng tin nhắn chưa đọc
    if (conversation.unreadCount > 0) {
      conversation.unreadCount = 0;
      await conversation.save();
    }

    const limit = Math.min(Math.max(Number(options?.limit || 20), 1), 100);
    const beforeDate = options?.before ? new Date(options.before) : null;
    const filter: any = { conversationId: conversation._id };
    if (beforeDate && !Number.isNaN(beforeDate.getTime())) {
      filter.timestamp = { $lt: beforeDate };
    }

    const existingMessages = await FBMessageModel.find(filter).sort({ timestamp: -1 }).limit(limit + 1);

    const hasMore = existingMessages.length > limit;
    const trimmedMessages = hasMore ? existingMessages.slice(0, limit) : existingMessages;
    const orderedMessages = [...trimmedMessages].reverse();
    const oldestMessage = orderedMessages[0];
    const latestMessage = orderedMessages[orderedMessages.length - 1];

    return {
      messages: orderedMessages,
      pagination: {
        limit,
        hasMore,
        nextBefore: oldestMessage?.timestamp ? new Date(oldestMessage.timestamp).toISOString() : null,
      },
    };
  },

  async diagnoseConversation(pageId: string, conversationId: string, tokenContext?: FacebookTokenContext) {
    const resolvedPageId = normalizeFacebookId(pageId);
    const conversation = await FBConversationModel.findOne({ _id: conversationId, pageId }).lean();
    const directOwnerCandidates = await UserModel.find({
      "facebookIntegration.isConnected": true,
      "facebookIntegration.pageId": resolvedPageId,
    })
      .select("email companyCode aiAutoReplyConfig.enabled")
      .lean();
    const pageOwner = await UserModel.findOne({
      "facebookIntegration.isConnected": true,
      "facebookIntegration.pageId": resolvedPageId,
    })
      .select("email companyCode aiAutoReplyConfig facebookIntegration.pageId facebookIntegration.pageName facebookIntegration.pageAccessToken")
      .lean();
    const companyIntegrations = await SocialIntegrationModel.find({
      platform: "Facebook",
      username: resolvedPageId,
      isConnected: true
    }).lean();
    let companyIntegration;
    try {
      companyIntegration = selectAutoReplyCompanyIntegration(companyIntegrations);
    } catch (error) {
      if (!(error instanceof AmbiguousAutoReplyOwnerError)) throw error;
      return {
        channel: "facebook", pageId, resolvedPageId,
        conversationFound: !!conversation,
        conversationPageId: conversation?.pageId || null,
        companyCode: null, ownerSource: null, aiEnabled: false,
        companyIntegrationCount: companyIntegrations.length,
        companyIntegrationCompanies: companyIntegrations.map((item) => item.companyCode),
        shouldTriggerAutoReply: false,
        reasons: ["ambiguous_company_page_mapping"],
        message: error.message,
      };
    }
    let companyCode = pageOwner?.companyCode || null;
    let aiEnabled = !!pageOwner?.aiAutoReplyConfig?.enabled;
    let replyDelay = pageOwner?.aiAutoReplyConfig?.replyDelay ?? null;
    const model = AI_REPLY_PRIMARY_MODEL;
    let pageOwnerEmail = pageOwner?.email || null;
    let ownerSource = pageOwner ? "user" : null;

    if (!pageOwner) {
      if (companyIntegration) {
        companyCode = companyIntegration.companyCode;
        const companyUser = await UserModel.findOne({
          companyCode,
          "aiAutoReplyConfig.enabled": true,
        }).select("email aiAutoReplyConfig").lean()
          || await UserModel.findOne({ companyCode }).select("email aiAutoReplyConfig").lean();
        if (companyUser) {
          pageOwnerEmail = companyUser.email;
          aiEnabled = !!companyUser.aiAutoReplyConfig?.enabled;
          replyDelay = companyUser.aiAutoReplyConfig?.replyDelay ?? null;
          ownerSource = "company";
        }
      }
    }

    const latestMessage = conversation
      ? await FBMessageModel.findOne({ conversationId: conversation._id }).sort({ timestamp: -1 }).lean()
      : null;
    const token = await this.getPageAccessTokenByPageId(pageId, tokenContext);
    const reasons: string[] = [];
    if (!conversation) reasons.push("conversation_not_found");
    if (!pageOwner && !companyIntegration) reasons.push("owner_not_found");
    if (directOwnerCandidates.length > 1) reasons.push("multiple_user_page_mappings");
    if (!aiEnabled) reasons.push("ai_disabled");
    if (!token) reasons.push("missing_page_access_token");
    if (conversation && !latestMessage) reasons.push("no_messages");
    if (latestMessage && latestMessage.direction !== "inbound") reasons.push("latest_message_not_inbound");
    if (latestMessage?.direction === "inbound" && !String(latestMessage.text || "").trim()) reasons.push("latest_inbound_message_empty");
    const shouldTriggerAutoReply = reasons.length === 0;

    return {
      channel: "facebook",
      pageId,
      resolvedPageId,
      conversationFound: !!conversation,
      conversationPageId: conversation?.pageId || null,
      recipientId: conversation?.recipientId || null,
      pageOwnerEmail,
      ownerSource,
      companyCode,
      aiEnabled,
      replyDelay,
      model,
      hasPageAccessToken: !!token,
      pageAccessTokenTail: token ? token.slice(-6) : null,
      directOwnerCandidateCount: directOwnerCandidates.length,
      directOwnerCandidates: directOwnerCandidates.map((item: any) => ({
        email: item.email,
        companyCode: item.companyCode || null,
        aiEnabled: !!item.aiAutoReplyConfig?.enabled,
      })),
      companyIntegrationCount: companyIntegrations.length,
      companyIntegrationCompanies: companyIntegrations.map((item: any) => item.companyCode),
      latestMessageDirection: latestMessage?.direction || null,
      latestMessageId: latestMessage?.messageId || null,
      latestMessageText: latestMessage?.text || null,
      latestMessageAt: latestMessage?.timestamp || null,
      shouldTriggerAutoReply,
      reasons,
    };
  },

  async diagnosePageConfig(userId: string, resolvedPageId?: string) {
    const user = await UserModel.findById(userId)
      .select("email companyCode facebookIntegration")
      .lean();
    const normalizedResolvedPageId = normalizeFacebookId(resolvedPageId);

    const companyIntegrations = await SocialIntegrationModel.find({
      companyCode: user?.companyCode,
      platform: "Facebook",
    })
      .select("displayName username isConnected verifyToken accessToken")
      .lean();

    const directOwnerCandidates = normalizedResolvedPageId
      ? await UserModel.find({
          "facebookIntegration.isConnected": true,
          "facebookIntegration.pageId": normalizedResolvedPageId,
        })
          .select("email companyCode aiAutoReplyConfig.enabled")
          .lean()
      : [];

    const crossCompanyIntegrations = normalizedResolvedPageId
      ? await SocialIntegrationModel.find({
          platform: "Facebook",
          username: normalizedResolvedPageId,
          isConnected: true,
        })
          .select("companyCode displayName username createdBy")
          .lean()
      : [];

    const conversationsForResolvedPage = normalizedResolvedPageId
      ? await FBConversationModel.countDocuments({ pageId: normalizedResolvedPageId })
      : 0;

    const recentConversations = await FBConversationModel.find({})
      .sort({ lastMessageAt: -1 })
      .limit(5)
      .select("pageId recipientId senderName lastMessageAt")
      .lean();

    const tokenContext: FacebookTokenContext | undefined = normalizedResolvedPageId
      ? {
          companyCode: user?.companyCode,
          userId,
          source: user?.facebookIntegration?.pageId === normalizedResolvedPageId ? "personal" : "company",
        }
      : undefined;
    const token = normalizedResolvedPageId
      ? await this.getPageAccessTokenByPageId(normalizedResolvedPageId, tokenContext)
      : null;
    let webhookSubscription: any = null;
    if (normalizedResolvedPageId && token) {
      try {
        webhookSubscription = await this.subscribePageWebhooks(normalizedResolvedPageId, token);
      } catch (err: any) {
        webhookSubscription = { error: err.message || err };
      }
    }

    console.log(`[FB Diagnose Page] user=${user?.email}, company=${user?.companyCode}, resolvedPageId=${resolvedPageId || "none"}, personalPageId=${user?.facebookIntegration?.pageId || "none"}, companyPages=${companyIntegrations.map((item: any) => item.username).join(",") || "none"}, token=${token ? `FOUND(...${token.slice(-6)})` : "NOT_FOUND"}, conversationsForResolvedPage=${conversationsForResolvedPage}, webhookSubscription=${JSON.stringify(webhookSubscription)}`);

    return {
      userEmail: user?.email || null,
      companyCode: user?.companyCode || null,
      personalIntegration: user?.facebookIntegration
        ? {
            isConnected: !!user.facebookIntegration.isConnected,
            pageId: user.facebookIntegration.pageId || null,
            pageName: user.facebookIntegration.pageName || null,
            hasToken: !!user.facebookIntegration.pageAccessToken,
            verifyToken: user.facebookIntegration.verifyToken || null,
          }
        : null,
      companyIntegrations: companyIntegrations.map((item: any) => ({
        displayName: item.displayName,
        pageId: item.username || null,
        isConnected: !!item.isConnected,
        hasToken: !!item.accessToken,
        verifyToken: item.verifyToken || null,
      })),
      resolvedPageId: normalizedResolvedPageId || null,
      hasResolvedToken: !!token,
      resolvedTokenTail: token ? token.slice(-6) : null,
      webhookSubscription,
      directOwnerCandidateCount: directOwnerCandidates.length,
      directOwnerCandidates: directOwnerCandidates.map((item: any) => ({
        email: item.email,
        companyCode: item.companyCode || null,
        aiEnabled: !!item.aiAutoReplyConfig?.enabled,
      })),
      crossCompanyIntegrationCount: crossCompanyIntegrations.length,
      crossCompanyIntegrations: crossCompanyIntegrations.map((item: any) => ({
        companyCode: item.companyCode,
        displayName: item.displayName,
        pageId: item.username || null,
        createdBy: item.createdBy || null,
      })),
      conversationsForResolvedPage,
      recentConversationPageIds: recentConversations.map((item: any) => ({
        pageId: item.pageId,
        recipientId: item.recipientId,
        senderName: item.senderName,
        lastMessageAt: item.lastMessageAt,
      })),
    };
  }
};
