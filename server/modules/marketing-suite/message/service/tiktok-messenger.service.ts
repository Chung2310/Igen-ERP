/* eslint-disable @typescript-eslint/no-explicit-any */
import { randomUUID } from "node:crypto";
import { TikTokConversationModel, TikTokMessageModel } from "../model/tiktok-messenger.model.ts";
import { AIReplyLogModel } from "../model/ai-reply-log.model.ts";
import { UserModel } from "../../../../model/user.model.ts";
import { emitToMessengerAccount } from "../../shared/socket";
import { aiAutoReplyService } from "./ai-auto-reply.service.ts";
import { scheduleHumanAutoResume } from "./human-auto-resume";

import { SocialIntegrationModel } from "../../shared/model/social-integration.model";
import { canProcessMessengerWebhook } from "../webhook-access";

async function resolveInboxAccount(receiver: string, legacyUsername?: string) {
  if (!receiver) return;
  // OAuth returns an open_id, while existing CRM conversations use the username.
  const [company, personal] = await Promise.all([
    SocialIntegrationModel.distinct("username", {
      platform: "TikTok", isConnected: true, $or: [
        { tiktokOpenId: receiver }, { username: receiver },
        // Connections created before open_id was stored can match the signed recipient handle.
        ...(legacyUsername ? [{ username: legacyUsername, tiktokOpenId: { $in: [null, ""] }, isMock: { $ne: true } }] : []),
      ],
    }),
    UserModel.distinct("tiktokIntegration.username", {
      disabledAt: null, "tiktokIntegration.isConnected": true,
      $or: [{ "tiktokIntegration.tiktokOpenId": receiver }, { "tiktokIntegration.username": receiver }],
    }),
  ]);
  const accounts = [...new Set([...company, ...personal].filter(Boolean))];
  if (accounts.length !== 1 || !await canProcessMessengerWebhook("TikTok", accounts[0])) return;
  return accounts[0];
}

export const tiktokMessengerService = {

  /**
   * Xử lý sự kiện Webhook từ TikTok Business Messaging
   * Tham khảo: https://developers.tiktok.com/doc/webhooks-overview
   */
  async handleWebhookEvent(body: any) {
    const eventType = String(body.event || body.data?.event || body.type || body.event_type || "").toLowerCase();
    if (eventType === "im_receive_msg" || eventType === "receive_message" || eventType === "message") {
      await this.processIncomingMessage(body, eventType === "im_receive_msg");
    }
  },

  /**
   * Xử lý tin nhắn đến từ TikTok user
   * Lưu vào DB, emit Socket.IO, trigger AI auto-reply
   */
  async processIncomingMessage(event: any, businessEvent = false) {
    try {
      // Parse payload - TikTok Business Messaging API webhook format
      const raw = event.content || event.data || event;
      const data = typeof raw === "string" ? JSON.parse(raw) : raw;
      const content = typeof data?.message === "object" ? { ...data, ...data.message } : data;
      if (!content || typeof content !== "object") return;
      if (businessEvent && (!content.message_id || !content.conversation_id ||
          (content.to_user?.role && String(content.to_user.role).toLowerCase() !== "business_account") ||
          (event.user_openid && content.to_user?.id && event.user_openid !== content.to_user.id))) return;
      const senderOpenId = content.from_user?.id || content.unique_identifier || content.sender?.open_id ||
        content.open_id || content.from_user_id || content.sender_id || "";
      const messageText = content.text?.body ?? content.text ?? content.message_text ?? content.content?.text ?? "";
      const messageId = String(content.msg_id || content.message_id || content.server_message_id || `tt_in_${randomUUID()}`);
      const sentAt = Number(content.timestamp || content.create_time || event.create_time);
      const timestamp = new Date(sentAt > 0 && sentAt < 1e13 ? sentAt * (sentAt < 1e12 ? 1000 : 1) : Date.now());
      const senderName = content.sender?.display_name || content.sender?.nickname ||
        (typeof content.from === "string" && content.from.trim()) || "Khách hàng TikTok";
      const avatarUrl = content.sender?.avatar_url || content.sender?.avatar || "";
      const conversationId = content.conversation_id || content.conversation_short_id || "";

      // Xác định Business Account ID (receiver)
      const businessAccountId = content.receiver?.open_id || content.to_user_id || content.business_id ||
        event.receiver?.open_id || event.to_user_id || event.business_id || "";

      const receiver = businessEvent ? event.user_openid || content.to_user?.id : businessAccountId || event.user_openid;
      if (typeof senderOpenId !== "string" || !senderOpenId.trim() || typeof messageText !== "string" ||
          typeof receiver !== "string" || receiver === senderOpenId) return;
      const legacyUsername = businessEvent && typeof content.to === "string" ? content.to.trim().replace(/^@/, "") : undefined;
      const resolvedBusinessAccountId = await resolveInboxAccount(receiver.trim(), legacyUsername);
      if (!resolvedBusinessAccountId) {
        console.warn("[TikTok Messenger] No unique authorized inbox for webhook receiver.");
        return;
      }

      // Ignore provider retries before changing unread counts or conversation state.
      const existingMsg = await TikTokMessageModel.findOne({ messageId });
      if (existingMsg) {
        console.log(`[TikTok Messenger] Tin nhắn đã tồn tại (messageId=${messageId}), bỏ qua.`);
        return;
      }

      // Tìm hoặc tạo conversation
      let conversation = await TikTokConversationModel.findOne({
        businessAccountId: resolvedBusinessAccountId,
        openId: senderOpenId
      });

      if (!conversation) {
        console.log(`[TikTok Messenger] Tạo conversation mới cho sender: ${senderOpenId}`);
        conversation = new TikTokConversationModel({
          openId: senderOpenId,
          businessAccountId: resolvedBusinessAccountId,
          senderName,
          avatarUrl,
          tiktokConversationId: conversationId,
          lastMessageText: messageText,
          lastMessageAt: timestamp,
          unreadCount: 1,
          status: "open",
        });
        await conversation.save();
      } else {
        // Cập nhật thông tin conversation
        conversation.lastMessageText = messageText;
        conversation.lastMessageAt = timestamp;
        conversation.unreadCount += 1;
        if (senderName && senderName !== "Khách hàng TikTok") {
          conversation.senderName = senderName;
        }
        if (avatarUrl) {
          conversation.avatarUrl = avatarUrl;
        }
        if (conversationId && !conversation.tiktokConversationId) {
          conversation.tiktokConversationId = conversationId;
        }
        await conversation.save();
      }

      // Lưu tin nhắn vào DB
      const newMessage = new TikTokMessageModel({
        conversationId: conversation._id,
        senderId: senderOpenId,
        recipientId: resolvedBusinessAccountId,
        direction: "inbound",
        text: messageText,
        attachments: [],
        messageId,
        timestamp,
        status: "delivered",
      });
      await newMessage.save();

      console.log(`[TikTok Messenger] Đã lưu tin nhắn inbound: msgId=${messageId}, conversationId=${conversation._id}`);

      // Emit Socket.IO để cập nhật realtime cho Frontend
      emitToMessengerAccount("tiktok", resolvedBusinessAccountId, "new_message", {
        message: newMessage,
        conversation,
      });
      emitToMessengerAccount("tiktok", resolvedBusinessAccountId, "conversation_updated", conversation);

      // Trigger AI Auto-Reply nếu có cấu hình
      if (messageText.trim()) {
          void aiAutoReplyService.triggerAutoReply(
            "tiktok",
            resolvedBusinessAccountId,
            conversation._id.toString(),
            messageText,
            messageId
          ).catch((error) => console.error("[TikTok Messenger] Lỗi khi trigger AI auto-reply:", error));
      }
    } catch (error: any) {
      console.error("[TikTok Messenger] Lỗi xử lý tin nhắn đến:", error);
      throw error;
    }
  },

  /**
   * Lấy Access Token hợp lệ cho TikTok Business Account
   */
  async getAccessTokenByBusinessAccountId(businessAccountId: string): Promise<string | null> {
    const companyIntegration = await SocialIntegrationModel.findOne({
      platform: "TikTok",
      username: businessAccountId,
      isConnected: true
    });

    if (companyIntegration) {
      console.log(`[TikTok Messenger Token] Found company-level integration for businessAccountId=${businessAccountId}`);
      return companyIntegration.accessToken || null;
    }

    // Fallback to user-level integration
    const user = await UserModel.findOne({
      "tiktokIntegration.isConnected": true,
      "tiktokIntegration.username": businessAccountId
    });

    if (user && (user as any).tiktokIntegration) {
      const integration = (user as any).tiktokIntegration;
      return integration.accessToken || null;
    }

    console.warn(`[TikTok Messenger Token] Không tìm thấy token cho businessAccountId=${businessAccountId}`);
    return null;
  },

  /**
   * Lấy danh sách hội thoại TikTok
   */
  async getConversations(businessAccountId: string, options?: { limit?: number; skip?: number }) {
    console.log(`[TikTok Messenger] Lấy danh sách hội thoại cho Business Account: ${businessAccountId}`);
    const limit = options?.limit || 20;
    const skip = options?.skip || 0;
    return TikTokConversationModel.find({ businessAccountId })
      .sort({ lastMessageAt: -1 })
      .skip(skip)
      .limit(limit);
  },

  /**
   * Lấy tin nhắn chi tiết
   */
  async getMessages(businessAccountId: string, conversationId: string, options?: { limit?: number; before?: string; sync?: boolean }) {
    const conversation = await TikTokConversationModel.findOne({ _id: conversationId, businessAccountId });
    if (!conversation) {
      return {
        messages: [],
        pagination: { limit: 20, hasMore: false, nextBefore: null }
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

    const existingMessages = await TikTokMessageModel.find(filter).sort({ timestamp: -1 }).limit(limit + 1);
    const hasMore = existingMessages.length > limit;
    const trimmedMessages = hasMore ? existingMessages.slice(0, limit) : existingMessages;
    const orderedMessages = [...trimmedMessages].reverse();
    const oldestMessage = orderedMessages[0];

    const legacyOutbound = orderedMessages.filter((msg) => msg.direction === "outbound" && !msg.senderType && msg.text?.trim());
    if (legacyOutbound.length > 0) {
      const minTime = Math.min(...legacyOutbound.map((m) => new Date(m.timestamp).getTime())) - 5 * 60_000;
      const maxTime = Math.max(...legacyOutbound.map((m) => new Date(m.timestamp).getTime())) + 5 * 60_000;
      const aiLogs = await AIReplyLogModel.find({
        channel: "tiktok",
        conversationId: String(conversation._id),
        status: "sent",
        createdAt: { $gte: new Date(minTime), $lte: new Date(maxTime) },
      })
        .select("aiResponse createdAt")
        .lean();
      if (aiLogs.length > 0) {
        const normalize = (value: string) => value.replace(/\s+/g, " ").trim();
        for (const msg of legacyOutbound) {
          const msgText = normalize(msg.text || "");
          if (!msgText) continue;
          const msgTime = new Date(msg.timestamp).getTime();
          const matched = aiLogs.some((log) => {
            const logTime = new Date(log.createdAt).getTime();
            if (Math.abs(logTime - msgTime) > 5 * 60_000) return false;
            const responseText = normalize(log.aiResponse || "");
            return responseText === msgText || responseText.includes(msgText);
          });
          if (matched) {
            msg.senderType = "ai";
          }
        }
      }
    }

    return {
      messages: orderedMessages,
      pagination: {
        limit,
        hasMore,
        nextBefore: oldestMessage?.timestamp ? new Date(oldestMessage.timestamp).toISOString() : null,
      }
    };
  },

  /**
   * Đánh dấu đã đọc hội thoại
   */
  async markConversationRead(businessAccountId: string, conversationId: string) {
    const conversation = await TikTokConversationModel.findOne({ _id: conversationId, businessAccountId });
    if (!conversation) {
      throw new Error("Không tìm thấy hội thoại TikTok.");
    }

    if (conversation.unreadCount !== 0) {
      conversation.unreadCount = 0;
      await conversation.save();
      emitToMessengerAccount("tiktok", businessAccountId, "conversation_updated", conversation);
    }

    return { success: true };
  },

  /**
   * Kích hoạt lại AI auto-reply cho hội thoại
   */
  async resumeAIAutoReply(businessAccountId: string, conversationId: string) {
    const conversation = await TikTokConversationModel.findOne({ _id: conversationId, businessAccountId });
    if (!conversation) {
      throw new Error("Không tìm thấy hội thoại TikTok.");
    }
    conversation.aiPausedUntil = undefined;
    await conversation.save();
    emitToMessengerAccount("tiktok", businessAccountId, "conversation_updated", conversation);
    return conversation;
  },

  /**
   * Gửi phản hồi tin nhắn cho khách hàng qua TikTok Business Messaging API
   */
  async sendReply(businessAccountId: string, conversationId: string, text: string, senderType: "human" | "ai" = "human", beforeSend?: () => Promise<void>) {
    const conversation = await TikTokConversationModel.findOne({ _id: conversationId, businessAccountId });
    if (!conversation) {
      throw new Error("Không tìm thấy cuộc hội thoại TikTok để trả lời.");
    }

    // Hủy các phản hồi AI đang lên lịch do nhân viên đã can thiệp
    if (senderType === "human") {
      aiAutoReplyService.cancelPendingReply(conversationId, "human_reply");
    }

    const companyIntegration = await SocialIntegrationModel.findOne({
      platform: "TikTok",
      username: businessAccountId,
      isConnected: true
    }).lean();

    const isMock = companyIntegration ? !!companyIntegration.isMock : false;
    const recipientOpenId = conversation.openId;
    console.log(`[TikTok SendReply] businessAccountId=${businessAccountId}, conversationId=${conversationId}, recipientOpenId=${recipientOpenId}, textLength=${text.length}, isMock=${isMock}`);

    const messageId = `tt_out_${randomUUID()}`;
    const sentAt = new Date();
    const newMsg = new TikTokMessageModel({
      conversationId: conversation._id,
      senderId: businessAccountId,
      recipientId: recipientOpenId,
      direction: "outbound",
      senderType,
      text,
      attachments: [],
      messageId,
      timestamp: sentAt,
      status: "sent",
    });

    const emitRealtimeUpdate = () => {
      emitToMessengerAccount("tiktok", businessAccountId, "new_message", {
        message: newMsg,
        conversation: conversation
      });
      emitToMessengerAccount("tiktok", businessAccountId, "conversation_updated", conversation);
    };

    // Gửi thật qua TikTok Business Messaging API
    const token = await this.getAccessTokenByBusinessAccountId(businessAccountId);
    console.log(`[TikTok SendReply] Resolved token: ${token ? `FOUND(...${token.slice(-8)})` : "NOT_FOUND"}`);
    if (!token) {
      throw new Error("TikTok token không hợp lệ hoặc đã hết hạn. Vui lòng kết nối lại tài khoản TikTok.");
    }

    // TikTok Business Messaging API - Send Message
    // Endpoint: POST https://open.tiktokapis.com/v2/dm/message/send/
    const url = "https://open.tiktokapis.com/v2/dm/message/send/";
    const payload = {
      open_id: recipientOpenId,
      message_type: "text",
      text: {
        text: text
      }
    };

    try {
      await beforeSend?.();
      const response = await (globalThis as any).fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${token}`,
        },
        body: JSON.stringify(payload)
      });

      if (!response.ok) {
        const errText = await response.text();
        console.error(`[TikTok Messenger API] Gửi tin thất bại: ${response.status} - ${errText}`);
        throw new Error(`TikTok API phản hồi lỗi: ${response.status} - ${errText}`);
      }

      const resData = await response.json();
      if (resData.data?.error_code) {
        throw new Error(`TikTok API Error: ${resData.data?.description || resData.data?.error_code}`);
      }

      console.log(`[TikTok Messenger API] Đã gửi tin nhắn thành công:`, resData);
      newMsg.messageId = resData.data?.message_id || messageId;
    } catch (apiErr: any) {
      // Vẫn lưu message vào DB dù API fail để người dùng thấy tin nhắn đã gửi
      console.error(`[TikTok Messenger API] Lỗi gọi TikTok API:`, apiErr.message);
      throw apiErr;
    }

    conversation.lastMessageText = text;
    conversation.lastMessageAt = sentAt;
    conversation.unreadCount = 0;
    if (senderType === "human") {
      const dueAt = await aiAutoReplyService.getHumanReplyPauseUntil?.("tiktok", businessAccountId, sentAt)
        || new Date(sentAt.getTime() + 30 * 60_000);
      const resumeScheduled = await scheduleHumanAutoResume({ channel: "tiktok", platformId: businessAccountId,
        conversationId: String(conversation._id), messageId: newMsg.messageId, messageAt: sentAt, dueAt });
      if (resumeScheduled) {
        conversation.lastHumanReplyAt = sentAt;
        conversation.aiPausedUntil = dueAt;
        conversation.aiResumeStatus = "pending";
        conversation.aiResumeAt = dueAt;
        conversation.aiResumeSourceMessageId = newMsg.messageId;
        conversation.aiResumeAttempts = 0;
      }
    }
    await conversation.save();
    newMsg.status = "delivered";
    await newMsg.save();
    emitRealtimeUpdate();

    return {
      status: "success",
      messageId: newMsg.messageId,
    };
  },
};
