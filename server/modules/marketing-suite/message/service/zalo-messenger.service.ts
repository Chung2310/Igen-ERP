/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-require-imports, @typescript-eslint/no-unused-vars, prefer-const */
import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import { ZaloConversationModel, ZaloMessageModel } from "../model/zalo-messenger.model.ts";
import { AIReplyLogModel } from "../model/ai-reply-log.model.ts";
import { AI_REPLY_PRIMARY_MODEL } from "../../../../../shared/marketing-suite/ai-reply-models";
import { withPersonalSocialQuota } from "../../shared/social-quota";
import { UserModel } from "../../../../model/user.model.ts";
import { zaloCredentialsForIntegration, zaloConfigError } from "../../shared/zalo-app-config";
import { SocialIntegrationModel } from "../../shared/model/social-integration.model.ts";
import { emitToMessengerAccount } from "../../shared/socket";
import { aiAutoReplyService } from "./ai-auto-reply.service.ts";
import { scheduleHumanAutoResume } from "./human-auto-resume";
import { enqueueLeadContractOcr } from "./messenger-background-jobs";
import { syncZaloNativeHandoff } from "./zalo-native-handoff";
import { ZaloReplyCancelledError } from "./zalo-reply-context";

const syncTimestamps = new Map<string, number>();

export const zaloMessengerService = {
  shouldSync(key: string, ttlMs: number) {
    const now = Date.now();
    const lastRun = syncTimestamps.get(key) || 0;
    if (now - lastRun < ttlMs) {
      return false;
    }
    syncTimestamps.set(key, now);
    return true;
  },

  /**
   * Äá»•i Authorization Code láº¥y Access Token & Refresh Token láº§n Ä‘áº§u
   */
  async exchangeAuthCode(userId: string, oaId: string, oaName: string, appId: string, appSecret: string, authCode: string) {
    console.log(`[Zalo Service OAuth] Äá»•i auth_code cho OA: ${oaName} (${oaId}), App ID: ${appId}`);

    const url = "https://oauth.zaloapp.com/v4/oa/access_token";
    const bodyParams = new URLSearchParams();
    bodyParams.set("code", authCode);
    bodyParams.set("app_id", appId);
    bodyParams.set("grant_type", "authorization_code");

    try {
      const response = await (globalThis as any).fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          "secret_key": appSecret,
        },
        body: bodyParams.toString(),
      });

      if (!response.ok) {
        const errText = await response.text();
        throw new Error(`Zalo OAuth API Error: ${response.status} - ${errText}`);
      }

      const data = await response.json();
      if (data.error) {
        throw new Error(`Zalo OAuth Error: ${data.error_name || data.error} - ${data.error_description}`);
      }

      const accessToken = data.access_token;
      const refreshToken = data.refresh_token;
      const expiresInSeconds = Number(data.expires_in) || 90000; // Máº·c Ä‘á»‹nh 25 giá»
      const tokenExpiredAt = new Date(Date.now() + expiresInSeconds * 1000);

      // Cáº¥u hÃ¬nh lÆ°u trá»¯
      const zaloIntegration = {
        isConnected: true,
        oaId,
        oaName,
        accessToken,
        refreshToken,
        tokenExpiredAt,
        connectedAt: new Date(),
        isMock: false
      };

      await withPersonalSocialQuota(userId, { zaloIntegration }, async () => UserModel.findByIdAndUpdate(userId, { zaloIntegration }));
      return zaloIntegration;
    } catch (error: any) {
      console.error("[Zalo Service OAuth] Lá»—i Ä‘á»•i auth_code:", error);
      throw error;
    }
  },

  /**
   * LÆ°u cáº¥u hÃ¬nh Zalo tá»± cháº¿ (KhÃ´ng qua Popup OAuth phá»©c táº¡p)
   */
  async saveIntegrationManual(userId: string, integrationData: { oaId: string; oaName: string; accessToken: string; refreshToken: string; isMock?: boolean }) {
    const isMock = !!integrationData.isMock;
    const tokenExpiredAt = new Date(Date.now() + 25 * 60 * 60 * 1000); // Máº·c Ä‘á»‹nh háº¿t háº¡n sau 25 giá»

    const zaloIntegration = {
      isConnected: true,
      oaId: integrationData.oaId,
      oaName: integrationData.oaName,
      accessToken: integrationData.accessToken,
      refreshToken: integrationData.refreshToken,
      tokenExpiredAt,
      connectedAt: new Date(),
      isMock
    };

    console.log(`[Zalo SaveIntegrationManual] userId=${userId}, oaId=${integrationData.oaId}, oaName=${integrationData.oaName}, accessTokenTail=${integrationData.accessToken?.slice(-8) || "none"}, hasRefreshToken=${integrationData.refreshToken ? "true" : "false"}`);
    await withPersonalSocialQuota(userId, { zaloIntegration }, async () => UserModel.findByIdAndUpdate(userId, { zaloIntegration }));
    const savedUser = await UserModel.findById(userId).select("email zaloIntegration").lean();
    console.log(`[Zalo SaveIntegrationManual] Saved user integration for ${savedUser?.email || userId}: oaId=${savedUser?.zaloIntegration?.oaId || "none"}, accessTokenTail=${savedUser?.zaloIntegration?.accessToken?.slice(-8) || "none"}, hasRefreshToken=${savedUser?.zaloIntegration?.refreshToken ? "true" : "false"}`);

    if (isMock) {
      await this.seedMockData(integrationData.oaId);
    }

    return zaloIntegration;
  },

  async validateIntegrationToken(integrationData: { oaId: string; oaName?: string; accessToken: string }) {
    const normalizedOaId = String(integrationData.oaId || "").trim();
    const normalizedToken = String(integrationData.accessToken || "").trim();

    if (!normalizedOaId || !normalizedToken) {
      throw new Error("Thieu OA ID hoac Access Token de xac thuc Zalo OA.");
    }

    const candidateUrls = [
      "https://openapi.zalo.me/v2.0/oa/getoa",
      "https://openapi.zalo.me/v3.0/oa/getoa",
    ];

    let lastError = "";

    for (const url of candidateUrls) {
      try {
        const response = await (globalThis as any).fetch(url, {
          method: "GET",
          headers: {
            access_token: normalizedToken,
          },
          signal: AbortSignal.timeout(10_000),
          redirect: "error",
        });

        const rawText = await response.text();
        let data: any = null;
        try {
          data = rawText ? JSON.parse(rawText) : {};
        } catch {
          data = { raw: rawText };
        }

        if (!response.ok || (data?.error != null && Number(data.error) !== 0)) {
          lastError = `${response.status} - ${typeof data === "string" ? data : JSON.stringify(data)}`;
          continue;
        }

        const oaData = data?.data || data;
        const resolvedOaId = String(oaData?.oa_id || oaData?.oaid || oaData?.id || "").trim();
        const resolvedOaName = String(oaData?.name || oaData?.oa_name || integrationData.oaName || "").trim();

        if (!resolvedOaId) {
          lastError = "Zalo khong tra ve OA ID.";
          continue;
        }
        if (resolvedOaId !== normalizedOaId) {
          throw new Error(`Token Zalo hop le nhung dang tro toi OA ID ${resolvedOaId}, khong khop voi OA ID ${normalizedOaId}.`);
        }

        return {
          valid: true,
          oaId: resolvedOaId,
          oaName: resolvedOaName || integrationData.oaName || "Zalo OA",
          source: url,
        };
      } catch (error: any) {
        lastError = error.message || String(error);
      }
    }

    throw new Error(`Khong the xac thuc Zalo OA voi ben thu 3. Chi tiet: ${lastError || "unknown_error"}`);
  },

  /**
   * Há»§y liÃªn káº¿t Zalo OA
   */
  async removeIntegration(userId: string) {
    await UserModel.findByIdAndUpdate(userId, { zaloIntegration: null });
  },

  /**
   * Láº¥y Access Token há»£p lá»‡, tá»± Ä‘á»™ng refresh náº¿u sáº¯p háº¿t háº¡n
   */
  async getAccessTokenByOAId(oaId: string, companyCode?: string): Promise<string | null> {
    const companyIntegration = await SocialIntegrationModel.findOne({
      platform: "Zalo",
      ...(companyCode ? { companyCode } : {}),
      username: oaId, // OA ID is stored in username
      isConnected: true
    });

    // 1. Search in SocialIntegrationModel first (company-level)
    if (companyIntegration) {
      if (companyIntegration.zaloAppMode === "custom" || companyIntegration.zaloTokenAppId) zaloCredentialsForIntegration(companyIntegration);
      if (companyIntegration.isMock) {
        return "mock_zalo_access_token_123456789";
      }

      const now = Date.now();
      const expiryTime = companyIntegration.tokenExpiredAt ? new Date(companyIntegration.tokenExpiredAt).getTime() : 0;

      // Náº¿u token Ä‘Ã£ háº¿t háº¡n hoáº·c cÃ²n Ã­t hÆ¡n 10 phÃºt thÃ¬ tiáº¿n hÃ nh refresh token
      if (companyIntegration.refreshToken && (expiryTime <= now || expiryTime - now < 10 * 60 * 1000)) {
        console.log(`[Zalo Service Token] Company Zalo Token của OA ID ${oaId} sắp hết hạn. Đang tiến hành làm mới tự động...`);
        try {
          const newAccessToken = await this.refreshCompanyZaloToken(companyIntegration._id.toString(), companyIntegration);
          return newAccessToken;
        } catch (err: any) {
          console.error(`[Zalo Service Token] Tự động làm mới Company Zalo token thất bại:`, err);
          const disconnected = await SocialIntegrationModel.updateOne({ _id: companyIntegration._id, companyCode: companyIntegration.companyCode,
            $or: [{ zaloConnectionVersion: companyIntegration.zaloConnectionVersion || 0 }, ...(companyIntegration.zaloConnectionVersion ? [] : [{ zaloConnectionVersion: { $exists: false } }])] }, { $set: {
            isConnected: false,
            accessToken: "",
            refreshToken: "",
            tokenExpiredAt: null,
          }, $inc: { zaloConnectionVersion: 1 } });
          if (!disconnected.modifiedCount) return null;

          // Gá»­i cáº£nh bÃ¡o vá» Telegram
          const { telegramService } = require("../../shared/service/telegram.service.ts");
          await telegramService.sendIntegrationDisconnectAlert(
            "Zalo",
            companyIntegration.displayName || "Zalo OA",
            oaId,
            companyIntegration.companyCode || "SYSTEM",
            `Không thể tự động làm mới Zalo OA Token. Chi tiết: ${err.message || err}`
          ).catch((e: any) => console.error("[Zalo Service] Không thể gửi cảnh báo lỗi Token về Telegram:", e));

          return null;
        }
      }

      return companyIntegration.accessToken || null;
    }

    // Never replace a disconnected custom-App connection with an old personal/default token.
    if (await SocialIntegrationModel.exists({ platform: "Zalo", username: oaId, ...(companyCode ? { companyCode } : {}), zaloAppMode: "custom" })) return null;
    // 2. Fallback to UserModel (user-level)
    const user = await UserModel.findOne({
      ...(companyCode ? { companyCode, disabledAt: null } : {}),
      "zaloIntegration.isConnected": true,
      "zaloIntegration.oaId": oaId
    });

    if (user && user.zaloIntegration) {
      const integration = user.zaloIntegration;

      if (integration.isMock) {
        return "mock_zalo_access_token_123456789";
      }

      const now = Date.now();
      const expiryTime = new Date(integration.tokenExpiredAt).getTime();

      if (expiryTime - now < 10 * 60 * 1000) {
        console.log(`[Zalo Service Token] Token của OA ID ${oaId} sắp hết hạn. Đang tiến hành làm mới tự động...`);
        try {
          const refreshedToken = await this.refreshToken(user._id.toString(), integration);
          return refreshedToken;
        } catch (err: any) {
          console.error(`[Zalo Service Token] Tự động làm mới token thất bại:`, err);
          await UserModel.findByIdAndUpdate(user._id, {
            "zaloIntegration.isConnected": false,
            "zaloIntegration.accessToken": "",
            "zaloIntegration.refreshToken": "",
            "zaloIntegration.tokenExpiredAt": null,
          });

          // Gá»­i cáº£nh bÃ¡o vá» Telegram
          const { telegramService } = require("../../shared/service/telegram.service.ts");
          await telegramService.sendIntegrationDisconnectAlert(
            "Zalo",
            `Zalo OA (User: ${user.email})`,
            oaId,
            user.companyCode || "SYSTEM",
            `Không thể tự động làm mới Zalo OA Token. Chi tiết: ${err.message || err}`
          ).catch((e: any) => console.error("[Zalo Service] Không thể gửi cảnh báo lỗi Token về Telegram:", e));

          return null;
        }
      }

      return integration.accessToken;
    }

    console.warn(`[Zalo Service Token] Khong tim thay token cho oaId=${oaId} o ca company-level lan user-level.`);

    return null;
  },

  async refreshCompanyZaloToken(integrationId: string, integration: any): Promise<string> {
    const url = "https://oauth.zaloapp.com/v4/oa/access_token";
    const bodyParams = new URLSearchParams();
    bodyParams.set("refresh_token", integration.refreshToken);
    bodyParams.set("grant_type", "refresh_token");

    const { appId, appSecret } = zaloCredentialsForIntegration(integration);

    if (!appId || !appSecret) {
      throw new Error("Không thể làm mới token: Thiếu cấu hình ZALO_APP_ID hoặc ZALO_APP_SECRET trong file .env");
    }

    bodyParams.set("app_id", appId);

    const response = await (globalThis as any).fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        "secret_key": appSecret,
      },
      body: bodyParams.toString(),
      signal: AbortSignal.timeout(10_000), redirect: "error",
    });

    if (!response.ok) {
      throw new Error(`Refresh Company Zalo Token thất bại: ${response.status}`);
    }

    const data = await response.json();
    if (data.error) {
      throw new Error(`Refresh Company Zalo Token lỗi: ${data.error_name || data.error}`);
    }

    const newAccessToken = data.access_token;
    const newRefreshToken = data.refresh_token;
    if (typeof newAccessToken !== "string" || !newAccessToken || typeof newRefreshToken !== "string" || !newRefreshToken) throw zaloConfigError("Phản hồi gia hạn token OA không hợp lệ.");
    const expiresInSeconds = Number(data.expires_in) || 90000;
    const tokenExpiredAt = new Date(Date.now() + expiresInSeconds * 1000);
    const saved = await SocialIntegrationModel.findOneAndUpdate({ _id: integrationId, companyCode: integration.companyCode,
      $or: [{ zaloConnectionVersion: integration.zaloConnectionVersion || 0 }, ...(integration.zaloConnectionVersion ? [] : [{ zaloConnectionVersion: { $exists: false } }])] }, {
      $set: { accessToken: newAccessToken, refreshToken: newRefreshToken, tokenExpiredAt, zaloTokenAppId: appId },
      $inc: { zaloConnectionVersion: 1 },
    }, { returnDocument: "after" });
    if (!saved) throw zaloConfigError("Kết nối OA đã thay đổi trong lúc gia hạn. Hãy thử lại.");

    console.log(`[Zalo Service Token] Đã làm mới company-level token thành công cho ID: ${integrationId}`);
    return newAccessToken;
  },

  /**
   * Gá» i API lÃ m má»›i Zalo Access Token tá»« Zalo OAuth
   */
  async refreshToken(userId: string, integration: any): Promise<string> {
    const url = "https://oauth.zaloapp.com/v4/oa/access_token";
    const bodyParams = new URLSearchParams();
    bodyParams.set("refresh_token", integration.refreshToken);
    bodyParams.set("grant_type", "refresh_token");

    // Láº¥y App ID/Secret tá»« cáº¥u hÃ¬nh hoáº·c biáº¿n mÃ´i trÆ°á» ng
    const appId = process.env.ZALO_APP_ID || "";
    const appSecret = process.env.ZALO_APP_SECRET || "";

    if (!appId || !appSecret) {
      throw new Error("Không thể làm mới token: Thiếu cấu hình ZALO_APP_ID hoặc ZALO_APP_SECRET trong file .env");
    }

    bodyParams.set("app_id", appId);

    const response = await (globalThis as any).fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        "secret_key": appSecret,
      },
      body: bodyParams.toString(),
    });

    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`Refresh Zalo Token thất bại: ${response.status} - ${errText}`);
    }

    const data = await response.json();
    if (data.error) {
      throw new Error(`Refresh Zalo Token lỗi: ${data.error_name || data.error}`);
    }

    const newAccessToken = data.access_token;
    const newRefreshToken = data.refresh_token;
    const expiresInSeconds = Number(data.expires_in) || 90000;
    const tokenExpiredAt = new Date(Date.now() + expiresInSeconds * 1000);

    await UserModel.findByIdAndUpdate(userId, {
      "zaloIntegration.accessToken": newAccessToken,
      "zaloIntegration.refreshToken": newRefreshToken,
      "zaloIntegration.tokenExpiredAt": tokenExpiredAt,
    });

    console.log(`[Zalo Service Token] Đã làm mới token thành công cho User ID: ${userId}`);
    return newAccessToken;
  },

  /**
   * Táº¡o dá»¯ liá»‡u giáº£ láº­p cho cháº¿ Ä‘á»™ Demo (Mock Mode)
   */
  async seedMockData(oaId: string) {
    console.log(`[Zalo Service Mock] Tạo dữ liệu giả lập cho OA ID: ${oaId}`);

    // XÃ³a dá»¯ liá»‡u mock cÅ©
    const existingConvs = await ZaloConversationModel.find({ oaId });
    for (const c of existingConvs) {
      await ZaloMessageModel.deleteMany({ conversationId: c._id });
    }
    await ZaloConversationModel.deleteMany({ oaId });

    // Táº¡o khÃ¡ch hÃ ng 1: Nguyễn Hùng
    const conv1 = await ZaloConversationModel.create({
      recipientId: "zalo_user_hung_01",
      senderName: "Nguyễn Hùng",
      avatarUrl: "https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?auto=format&fit=crop&w=150&q=80",
      oaId,
      lastMessageText: "Tư vấn cho tôi dịch vụ bên bạn với",
      lastMessageAt: new Date(Date.now() - 30 * 60 * 1000), // 30 phút trước
      unreadCount: 1,
      status: "open",
      tags: ["Khách Ẩm", "Hỏi Giá"],
      isVip: false,
    });

    await ZaloMessageModel.create({
      conversationId: conv1._id,
      senderId: "zalo_user_hung_01",
      recipientId: oaId,
      direction: "inbound",
      text: "Xin chào iGen Marketing, tôi đang muốn tìm hiểu về phần mềm CRM quản lý khách hàng.",
      messageId: `msg_mock_z1_${Date.now()}`,
      timestamp: new Date(Date.now() - 35 * 60 * 1000),
      status: "read",
    });

    await ZaloMessageModel.create({
      conversationId: conv1._id,
      senderId: oaId,
      recipientId: "zalo_user_hung_01",
      direction: "outbound",
      text: "Dạ em chào anh Hùng ạ. iGen Marketing cung cấp giải pháp CRM tích hợp đa kênh bao gồm Facebook, Zalo OA giúp quản lý tin nhắn tập trung. Anh cần quản lý cho đội ngũ bao nhiêu nhân sự ạ?",
      messageId: `msg_mock_z2_${Date.now()}`,
      timestamp: new Date(Date.now() - 32 * 60 * 1000),
      status: "read",
    });

    await ZaloMessageModel.create({
      conversationId: conv1._id,
      senderId: "zalo_user_hung_01",
      recipientId: oaId,
      direction: "inbound",
      text: "Tư vấn cho tôi dịch vụ bên bạn với. Bên tôi có khoảng 15 nhân viên sales.",
      messageId: `msg_mock_z3_${Date.now()}`,
      timestamp: new Date(Date.now() - 30 * 60 * 1000),
      status: "delivered",
    });

    // Tạo khách hàng 2: Trần Thị Mai (Khách VIP)
    const conv2 = await ZaloConversationModel.create({
      recipientId: "zalo_user_mai_02",
      senderName: "Trần Thị Mai",
      avatarUrl: "https://images.unsplash.com/photo-1494790108377-be9c29b29330?auto=format&fit=crop&w=150&q=80",
      oaId,
      lastMessageText: "Cảm ơn bạn nhiều nhé, hỗ trợ rất nhiệt tình",
      lastMessageAt: new Date(Date.now() - 10 * 60 * 1000), // 10 phút trước
      unreadCount: 0,
      status: "open",
      tags: ["Khách VIP", "Mới tiếp cận"],
      isVip: true,
    });

    await ZaloMessageModel.create({
      conversationId: conv2._id,
      senderId: "zalo_user_mai_02",
      recipientId: oaId,
      direction: "inbound",
      text: "Hợp đồng gói CRM Enterprise 12 tháng bên mình đã chuyển khoản xong rồi nhé.",
      messageId: `msg_mock_z4_${Date.now()}`,
      timestamp: new Date(Date.now() - 15 * 60 * 1000),
      status: "read",
    });

    await ZaloMessageModel.create({
      conversationId: conv2._id,
      senderId: oaId,
      recipientId: "zalo_user_mai_02",
      direction: "outbound",
      text: "Dạ iGen Marketing đã nhận được thông tin chuyển khoản của chị Mai rồi ạ. Hệ thống ERP của bên mình đang được khởi tạo và phân quyền, bạn kỹ thuật viên sẽ liên hệ chị trong 5 phút nữa nhé.",
      messageId: `msg_mock_z5_${Date.now()}`,
      timestamp: new Date(Date.now() - 12 * 60 * 1000),
      status: "read",
    });

    await ZaloMessageModel.create({
      conversationId: conv2._id,
      senderId: "zalo_user_mai_02",
      recipientId: oaId,
      direction: "inbound",
      text: "Cảm ơn bạn nhiều nhé, hỗ trợ rất nhiệt tình",
      messageId: `msg_mock_z6_${Date.now()}`,
      timestamp: new Date(Date.now() - 10 * 60 * 1000),
      status: "read",
    });
  },

  async getConversations(oaId: string, options?: { limit?: number; skip?: number }) {
    console.log(`[Zalo Service] Lấy danh sách hội thoại cho OA ID: ${oaId}, limit: ${options?.limit || 20}, skip: ${options?.skip || 0}`);
    const limit = options?.limit || 20;
    const skip = options?.skip || 0;
    return ZaloConversationModel.find({ oaId })
      .sort({ lastMessageAt: -1 })
      .skip(skip)
      .limit(limit);
  },

  /**
   * Láº¥y tin nháº¯n chi tiáº¿t
   */
  async getMessages(oaId: string, conversationId: string, options?: { limit?: number; before?: string; sync?: boolean }) {
    const conversation = await ZaloConversationModel.findOne({ _id: conversationId, oaId });
    if (!conversation) {
      return {
        messages: [],
        pagination: { limit: 20, hasMore: false, nextBefore: null }
      };
    }

    if (options?.sync && !options.before) {
      const [user, integration] = await Promise.all([
        UserModel.findOne({ "zaloIntegration.isConnected": true, "zaloIntegration.oaId": oaId }),
        SocialIntegrationModel.findOne({ platform: "Zalo", username: oaId, isConnected: true }).lean(),
      ]);
      const isMock = integration ? !!integration.isMock : !!user?.zaloIntegration?.isMock;
      if (!isMock) {
        const token = await this.getAccessTokenByOAId(oaId);
        if (!token) throw new Error("Zalo token đã hết hạn. Vui lòng kết nối lại Zalo OA để đồng bộ tin nhắn.");
        await syncZaloNativeHandoff(oaId, conversationId, token, { forceRead: true });
      }
    }

    // Reset sá»‘ lÆ°á»£ng tin nháº¯n chÆ°a Ä‘á»c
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

    const existingMessages = await ZaloMessageModel.find(filter).sort({ timestamp: -1 }).limit(limit + 1);
    const hasMore = existingMessages.length > limit;
    const trimmedMessages = hasMore ? existingMessages.slice(0, limit) : existingMessages;
    const orderedMessages = [...trimmedMessages].reverse();
    const oldestMessage = orderedMessages[0];

    // Suy luận senderType="ai" cho tin nhắn outbound cũ (chưa lưu senderType) dựa theo AIReplyLogModel
    const legacyOutbound = orderedMessages.filter((msg) => msg.direction === "outbound" && !msg.senderType && msg.text?.trim());
    if (legacyOutbound.length > 0) {
      const minTime = Math.min(...legacyOutbound.map((m) => new Date(m.timestamp).getTime())) - 5 * 60_000;
      const maxTime = Math.max(...legacyOutbound.map((m) => new Date(m.timestamp).getTime())) + 5 * 60_000;
      const aiLogs = await AIReplyLogModel.find({
        channel: "zalo",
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

  async markConversationRead(oaId: string, conversationId: string) {
    const conversation = await ZaloConversationModel.findOne({ _id: conversationId, oaId });
    if (!conversation) {
      throw new Error("Không tìm thấy hội thoại Zalo.");
    }

    if (conversation.unreadCount !== 0) {
      conversation.unreadCount = 0;
      await conversation.save();
      emitToMessengerAccount("zalo", oaId, "conversation_updated", conversation);
    }

    return { success: true };
  },

  async resumeAIAutoReply(oaId: string, conversationId: string) {
    const conversation = await ZaloConversationModel.findOne({ _id: conversationId, oaId });
    if (!conversation) {
      throw new Error("Không tìm thấy hội thoại Zalo.");
    }
    conversation.aiPausedUntil = undefined;
    await conversation.save();
    emitToMessengerAccount("zalo", oaId, "conversation_updated", conversation);
    return conversation;
  },

  /**
   * Gửi phản hồi tin nhắn cho khách hàng qua Zalo OA
   */
  async sendReply(
    oaId: string,
    conversationId: string,
    text: string,
    senderType: "human" | "ai" = "human",
    beforeSend?: () => Promise<void>,
    replyTo?: { messageId?: string; senderLabel?: string; text?: string },
  ) {
    const conversation = await ZaloConversationModel.findOne({ _id: conversationId, oaId });
    if (!conversation) {
      throw new Error("Không tìm thấy cuộc hội thoại Zalo để trả lời.");
    }

    // Hủy các phản hồi AI đang lên lịch do nhân viên đã can thiệp
    if (senderType === "human") {
      aiAutoReplyService.cancelPendingReply(conversationId, "human_reply", "zalo");
    }

    const user = await UserModel.findOne({
      "zaloIntegration.isConnected": true,
      "zaloIntegration.oaId": oaId
    });

    const companyIntegration = await SocialIntegrationModel.findOne({
      platform: "Zalo",
      username: oaId,
      isConnected: true
    }).lean();

    const isMock = companyIntegration
      ? !!companyIntegration.isMock
      : (user?.zaloIntegration?.isMock ?? false);
    const recipientId = conversation.recipientId;
    console.log(`[Zalo SendReply] oaId=${oaId}, conversationId=${conversationId}, recipientId=${recipientId}, textLength=${text.length}, hasUserLevel=${user ? "true" : "false"}, hasCompanyLevel=${companyIntegration ? "true" : "false"}, isMock=${isMock ? "true" : "false"}`);

    const messageId = `zalo_out_${randomUUID()}`;
    const newMsg = new ZaloMessageModel({
      conversationId: conversation._id,
      senderId: oaId,
      recipientId: recipientId,
      direction: "outbound",
      senderType,
      text,
      attachments: [],
      messageId,
      status: "delivered",
      ...(replyTo ? { replyTo } : {}),
    });
    const prepareDelivery = async () => {
      await beforeSend?.();
      newMsg.timestamp = new Date();
    };
    const persistDelivery = async () => {
      await newMsg.save();
      const sentAt = newMsg.timestamp;
      await ZaloConversationModel.updateOne({
        _id: conversation._id, lastMessageAt: { $lte: sentAt },
        "pendingInboundMessageIds.0": { $exists: false },
      }, { $set: { lastMessageText: text, lastMessageAt: sentAt, unreadCount: 0 } });
      if (senderType === "human") {
        const pauseUntil = await aiAutoReplyService.getHumanReplyPauseUntil?.("zalo", oaId, sentAt)
          || new Date(sentAt.getTime() + 30 * 60_000);
        await scheduleHumanAutoResume({ channel: "zalo", platformId: oaId, conversationId: String(conversation._id),
          messageId: newMsg.messageId, messageAt: sentAt, dueAt: pauseUntil });
      }
      const currentConversation = await ZaloConversationModel.findById(conversation._id);
      emitToMessengerAccount("zalo", oaId, "new_message", {
        message: newMsg,
        conversation: currentConversation || conversation,
      });
      if (currentConversation) emitToMessengerAccount("zalo", oaId, "conversation_updated", currentConversation);
    };

    // Xử lý gửi tin thật hoặc giả lập
    if (isMock) {
      await prepareDelivery();
      console.log(`[Zalo Service Mock] Giả lập gửi tin tới Zalo User: ${recipientId}`);
      await persistDelivery();

      // Lên lịch phản hồi tự động từ Bot/Khách hàng giả lập sau 2.5 giây để tăng tính tương tác
      setTimeout(async () => {
        try {
          const autoReplyText = `[Zalo Demo Bot] Cảm ơn bạn đã phản hồi: "${text}". Hệ thống ERP đang thử nghiệm hoạt động tốt!`;
          const botMessageId = `zalo_in_mock_${randomUUID()}`;

          const incomingMsg = new ZaloMessageModel({
            conversationId: conversation._id,
            senderId: recipientId,
            recipientId: oaId,
            direction: "inbound",
            text: autoReplyText,
            attachments: [],
            messageId: botMessageId,
            timestamp: new Date(),
            status: "delivered"
          });
          await incomingMsg.save();

          const updated = await ZaloConversationModel.findByIdAndUpdate(conversation._id, {
            $set: { lastMessageText: autoReplyText, lastMessageAt: incomingMsg.timestamp,
              lastSender: "user", followUpStatus: "responded", followUpCount: 0 },
            $inc: { unreadCount: 1 },
          }, { returnDocument: "after" });

          // PhÃ¡t socket tin nháº¯n Ä‘áº¿n
          emitToMessengerAccount("zalo", oaId, "new_message", {
            message: incomingMsg,
            conversation: updated || conversation,
          });
          if (updated) emitToMessengerAccount("zalo", oaId, "conversation_updated", updated);
        } catch (err) {
          console.error("Lỗi giả lập phản hồi Zalo:", err);
        }
      }, 2500);

    } else {
      // Gửi thật qua Zalo OpenAPI
      const token = await this.getAccessTokenByOAId(oaId);
      console.log(`[Zalo SendReply] Resolved token for oaId=${oaId}: ${token ? `FOUND(...${token.slice(-8)})` : "NOT_FOUND"}`);
      if (!token) {
        throw new Error("Zalo token đã hết hạn hoặc không còn hợp lệ. Vui lòng kết nối lại Zalo OA để gửi tin.");
      }

      const url = "https://openapi.zalo.me/v3.0/oa/message/cs";
      const quoteMessageId = replyTo?.messageId && !replyTo.messageId.startsWith("zalo_out_") && !replyTo.messageId.startsWith("user_")
        ? replyTo.messageId
        : undefined;
      const payload = {
        recipient: {
          user_id: recipientId
        },
        message: {
          text: text,
          ...(quoteMessageId ? { quote_message_id: quoteMessageId } : {}),
        }
      };

      if (senderType === "ai") {
        if (await syncZaloNativeHandoff(oaId, conversationId, token)) throw new ZaloReplyCancelledError();
      }
      // Claim delivery only after the read succeeds; a failed history check is
      // retryable and must not be recorded as an uncertain outgoing send.
      await prepareDelivery();
      const response = await (globalThis as any).fetch(url, {
        method: "POST",
        signal: AbortSignal.timeout(15_000),
        headers: {
          "Content-Type": "application/json",
          "access_token": token
        },
        body: JSON.stringify(payload)
      });

      if (!response.ok) {
        const errText = await response.text();
        console.error(`[Zalo Service OpenAPI] Gửi tin thất bại: ${response.status} - ${errText}`);
        throw new Error(`Zalo API phản hồi lỗi: ${response.status} - ${errText}`);
      }

      const resData = await response.json();
      if (resData.error) {
        throw new Error(`Zalo API Error: ${resData.message} (Code: ${resData.error})`);
      }

      console.log(`[Zalo Service OpenAPI] Đã gửi tin nhắn thật thành công:`, resData);
      newMsg.messageId = resData.data?.message_id || messageId;
      await persistDelivery();
    }

    return {
      status: "success",
      messageId: newMsg.messageId,
      sentAt: newMsg.timestamp,
    };
  },

  async sendAttachment(
    oaId: string,
    conversationId: string,
    attachment: { type: "image" | "video" | "file"; buffer: Buffer; filename: string; mimeType: string; publicUrl?: string },
  ) {
    const conversation = await ZaloConversationModel.findOne({ _id: conversationId, oaId });
    if (!conversation) {
      throw new Error("Không tìm thấy cuộc hội thoại Zalo để gửi tệp đính kèm.");
    }

    aiAutoReplyService.cancelPendingReply(conversationId, "human_reply", "zalo");

    const user = await UserModel.findOne({
      "zaloIntegration.isConnected": true,
      "zaloIntegration.oaId": oaId,
    });
    const companyIntegration = await SocialIntegrationModel.findOne({
      platform: "Zalo",
      username: oaId,
      isConnected: true,
    }).lean();
    const isMock = companyIntegration
      ? !!companyIntegration.isMock
      : (user?.zaloIntegration?.isMock ?? false);
    const recipientId = conversation.recipientId;
    const messageLabel = attachment.type === "image"
      ? "[Hình ảnh]"
      : attachment.type === "video"
        ? "[Video]"
        : attachment.filename ? `[Tệp: ${attachment.filename}]` : "[Tệp đính kèm]";

    const messageId = `zalo_out_${attachment.type}_${randomUUID()}`;
    const newMsg = new ZaloMessageModel({
      conversationId: conversation._id,
      senderId: oaId,
      recipientId,
      direction: "outbound",
      senderType: "human",
      text: "",
      attachments: [{ type: attachment.type, url: attachment.publicUrl || "" }],
      messageId,
      timestamp: new Date(),
      status: "delivered",
    });

    if (!isMock) {
      const token = await this.getAccessTokenByOAId(oaId);
      if (!token) {
        throw new Error("Zalo token đã hết hạn hoặc không còn hợp lệ. Vui lòng kết nối lại Zalo OA để gửi tệp.");
      }

      const uploadUrl = attachment.type === "image"
        ? "https://openapi.zalo.me/v2.0/oa/upload/image"
        : "https://openapi.zalo.me/v2.0/oa/upload/file";
      const formData = new FormData();
      formData.append(
        "file",
        new Blob([new Uint8Array(attachment.buffer)], { type: attachment.mimeType || "application/octet-stream" }),
        attachment.filename || "attachment",
      );

      const uploadRes = await (globalThis as any).fetch(uploadUrl, {
        method: "POST",
        signal: AbortSignal.timeout(30_000),
        headers: { access_token: token },
        body: formData,
      });
      if (!uploadRes.ok) {
        const errText = await uploadRes.text();
        throw new Error(`Tải tệp lên Zalo thất bại: ${uploadRes.status} - ${errText}`);
      }
      const uploadData = await uploadRes.json();
      if (uploadData.error) {
        throw new Error(`Zalo Upload Error: ${uploadData.message} (Code: ${uploadData.error})`);
      }

      const sendPayload = attachment.type === "image"
        ? {
            recipient: { user_id: recipientId },
            message: {
              attachment: {
                type: "template",
                payload: {
                  template_type: "media",
                  elements: [{ media_type: "image", attachment_id: uploadData.data?.attachment_id }],
                },
              },
            },
          }
        : {
            recipient: { user_id: recipientId },
            message: {
              attachment: {
                type: "file",
                payload: { token: uploadData.data?.token },
              },
            },
          };

      const sendRes = await (globalThis as any).fetch("https://openapi.zalo.me/v3.0/oa/message/cs", {
        method: "POST",
        signal: AbortSignal.timeout(15_000),
        headers: {
          "Content-Type": "application/json",
          access_token: token,
        },
        body: JSON.stringify(sendPayload),
      });
      if (!sendRes.ok) {
        const errText = await sendRes.text();
        throw new Error(`Zalo API phản hồi lỗi: ${sendRes.status} - ${errText}`);
      }
      const resData = await sendRes.json();
      if (resData.error) {
        throw new Error(`Zalo API Error: ${resData.message} (Code: ${resData.error})`);
      }
      newMsg.messageId = resData.data?.message_id || messageId;
    }

    newMsg.timestamp = new Date();
    await newMsg.save();
    await ZaloConversationModel.updateOne(
      { _id: conversation._id },
      {
        $set: {
          lastMessageText: messageLabel,
          lastMessageAt: newMsg.timestamp,
          unreadCount: 0,
        },
      },
    );
    const pauseUntil = await aiAutoReplyService.getHumanReplyPauseUntil?.("zalo", oaId, newMsg.timestamp)
      || new Date(newMsg.timestamp.getTime() + 30 * 60_000);
    await scheduleHumanAutoResume({ channel: "zalo", platformId: oaId, conversationId: String(conversation._id),
      messageId: newMsg.messageId, messageAt: newMsg.timestamp, dueAt: pauseUntil });
    const currentConversation = await ZaloConversationModel.findById(conversation._id);
    emitToMessengerAccount("zalo", oaId, "new_message", {
      message: newMsg,
      conversation: currentConversation || conversation,
    });
    if (currentConversation) emitToMessengerAccount("zalo", oaId, "conversation_updated", currentConversation);

    return {
      status: "success",
      messageId: newMsg.messageId,
      sentAt: newMsg.timestamp,
      attachment: { type: attachment.type, url: attachment.publicUrl || "" },
    };
  },

  async recallMessage(oaId: string, conversationId: string, targetMessageId: string) {
    const conversation = await ZaloConversationModel.findOne({ _id: conversationId, oaId });
    if (!conversation) {
      throw new Error("Không tìm thấy cuộc hội thoại Zalo.");
    }
    const query = mongoose.Types.ObjectId.isValid(targetMessageId)
      ? { conversationId: conversation._id, $or: [{ _id: targetMessageId }, { messageId: targetMessageId }] }
      : { conversationId: conversation._id, messageId: targetMessageId };
    const message = await ZaloMessageModel.findOne(query);
    if (!message) {
      throw new Error("Không tìm thấy tin nhắn cần thu hồi.");
    }
    if (message.direction !== "outbound") {
      throw new Error("Chỉ có thể thu hồi tin nhắn do OA gửi đi.");
    }

    message.isRecalled = true;
    message.text = "Tin nhắn đã được thu hồi";
    message.attachments = [];
    await message.save();

    const latest = await ZaloMessageModel.findOne({ conversationId: conversation._id })
      .sort({ timestamp: -1, _id: -1 })
      .select("_id")
      .lean();
    if (latest && String(latest._id) === String(message._id)) {
      await ZaloConversationModel.updateOne(
        { _id: conversation._id },
        { $set: { lastMessageText: "Tin nhắn đã được thu hồi" } },
      );
    }
    const updatedConversation = await ZaloConversationModel.findById(conversation._id);
    if (updatedConversation) {
      emitToMessengerAccount("zalo", oaId, "conversation_updated", updatedConversation);
    }
    return { id: String(message._id), messageId: message.messageId, isRecalled: true, text: message.text };
  },

  async diagnoseConversation(oaId: string, conversationId: string) {
    const conversation = await ZaloConversationModel.findOne({ _id: conversationId, oaId }).lean();
    const userOwner = await UserModel.findOne({
      "zaloIntegration.isConnected": true,
      "zaloIntegration.oaId": oaId
    }).select("email companyCode aiAutoReplyConfig zaloIntegration.oaId zaloIntegration.oaName zaloIntegration.accessToken").lean();
    const companyIntegration = await SocialIntegrationModel.findOne({
      platform: "Zalo",
      username: oaId,
      isConnected: true
    }).lean();

    let companyCode = userOwner?.companyCode || companyIntegration?.companyCode || null;
    let ownerEmail = userOwner?.email || null;
    let ownerSource = userOwner ? "user" : null;
    let aiEnabled = !!userOwner?.aiAutoReplyConfig?.enabled;
    let replyDelay = userOwner?.aiAutoReplyConfig?.replyDelay ?? null;
    const model = AI_REPLY_PRIMARY_MODEL;

    if (!userOwner && companyCode) {
      const companyUser = await UserModel.findOne({
        companyCode,
        "aiAutoReplyConfig.enabled": true,
      }).select("email aiAutoReplyConfig").lean()
        || await UserModel.findOne({ companyCode }).select("email aiAutoReplyConfig").lean();
      if (companyUser) {
        ownerEmail = companyUser.email;
        ownerSource = "company";
        aiEnabled = !!companyUser.aiAutoReplyConfig?.enabled;
        replyDelay = companyUser.aiAutoReplyConfig?.replyDelay ?? null;
      }
    }

    const latestMessage = conversation
      ? await ZaloMessageModel.findOne({ conversationId: conversation._id }).sort({ timestamp: -1 }).lean()
      : null;
    const token = await this.getAccessTokenByOAId(oaId);
    const reasons: string[] = [];
    if (!conversation) reasons.push("conversation_not_found");
    if (!userOwner && !companyIntegration) reasons.push("owner_not_found");
    if (!aiEnabled) reasons.push("ai_disabled");
    if (!token) reasons.push("missing_zalo_access_token");
    if (conversation && !latestMessage) reasons.push("no_messages");
    if (latestMessage && latestMessage.direction !== "inbound") reasons.push("latest_message_not_inbound");
    if (latestMessage?.direction === "inbound" && !String(latestMessage.text || "").trim()) reasons.push("latest_inbound_message_empty");

    return {
      channel: "zalo",
      oaId,
      conversationFound: !!conversation,
      conversationOaId: conversation?.oaId || null,
      recipientId: conversation?.recipientId || null,
      ownerEmail,
      ownerSource,
      companyCode,
      aiEnabled,
      replyDelay,
      model,
      hasAccessToken: !!token,
      accessTokenTail: token ? token.slice(-8) : null,
      latestMessageDirection: latestMessage?.direction || null,
      latestMessageId: latestMessage?.messageId || null,
      latestMessageText: latestMessage?.text || null,
      latestMessageAt: latestMessage?.timestamp || null,
      shouldTriggerAutoReply: reasons.length === 0,
      reasons,
    };
  },

  async diagnoseOaConfig(userId: string, resolvedOaId?: string) {
    const user = await UserModel.findById(userId)
      .select("email companyCode zaloIntegration")
      .lean();
    const companyIntegrations = await SocialIntegrationModel.find({
      companyCode: user?.companyCode,
      platform: "Zalo",
    })
      .select("displayName username isConnected accessToken refreshToken tokenExpiredAt")
      .lean();

    const matchingCompany = resolvedOaId
      ? companyIntegrations.find((item: any) => item.username === resolvedOaId)
      : null;
    const matchingUser = user?.zaloIntegration?.oaId === resolvedOaId ? user.zaloIntegration : null;
    const token = resolvedOaId ? await this.getAccessTokenByOAId(resolvedOaId) : null;

    console.log(`[Zalo Diagnose OA] user=${user?.email}, company=${user?.companyCode}, resolvedOaId=${resolvedOaId || "none"}, userOaId=${user?.zaloIntegration?.oaId || "none"}, companyOaIds=${companyIntegrations.map((item: any) => item.username).join(",") || "none"}, token=${token ? `FOUND(...${token.slice(-8)})` : "NOT_FOUND"}`);

    return {
      userEmail: user?.email || null,
      companyCode: user?.companyCode || null,
      personalIntegration: user?.zaloIntegration
        ? {
          isConnected: !!user.zaloIntegration.isConnected,
          oaId: user.zaloIntegration.oaId || null,
          oaName: user.zaloIntegration.oaName || null,
          hasToken: !!user.zaloIntegration.accessToken,
          accessTokenTail: user.zaloIntegration.accessToken ? user.zaloIntegration.accessToken.slice(-8) : null,
          hasRefreshToken: !!user.zaloIntegration.refreshToken,
          tokenExpiredAt: user.zaloIntegration.tokenExpiredAt || null,
        }
        : null,
      companyIntegrations: companyIntegrations.map((item: any) => ({
        displayName: item.displayName,
        oaId: item.username || null,
        isConnected: !!item.isConnected,
        hasToken: !!item.accessToken,
        accessTokenTail: item.accessToken ? item.accessToken.slice(-8) : null,
        hasRefreshToken: !!item.refreshToken,
        tokenExpiredAt: item.tokenExpiredAt || null,
      })),
      resolvedOaId: resolvedOaId || null,
      resolvedSource: matchingCompany ? "company" : matchingUser ? "user" : null,
      hasResolvedToken: !!token,
      resolvedTokenTail: token ? token.slice(-8) : null,
    };
  },

  /**
   * Xử lý sự kiện Webhook từ Zalo OA gửi sang
   */
  async dispatchInboundMessage(oaId: string, conversationId: string, text: string, messageId: string) {
    const latest = await ZaloMessageModel.findOne({ conversationId }).sort({ timestamp: -1, _id: -1 }).select("messageId").lean();
    if (latest?.messageId === messageId) {
      await aiAutoReplyService.triggerAutoReply("zalo", oaId, conversationId, text, messageId, { propagateError: true });
    }
  },

  async handleWebhookEvent(body: any, { resumeDispatch = false } = {}) {

    const { isZaloHumanReply, handleZaloHumanReply } = await import("./zalo-human-reply");
    if (isZaloHumanReply(body)) {
      const oaId = String(body.sender?.id || "");
      const { canProcessMessengerWebhook } = await import("../webhook-access");
      if (await canProcessMessengerWebhook("Zalo", oaId)) {
        await handleZaloHumanReply(body, oaId);
        console.info("[Zalo Webhook] OA admin reply processed", { oaId, messageId: String(body.message?.msg_id || "") });
      } else {
        console.warn("[Zalo Webhook] OA admin reply skipped by account access", { oaId, messageId: String(body.message?.msg_id || "") });
      }
      return;
    }

    let oaId = body.oa_id || body.recipient?.id;

    // Zalo's official developer console test webhook sends a hardcoded recipient.id of "579745863508352884"
    if (oaId === "579745863508352884") {
      console.log("[Zalo Service Webhook] Phát hiện payload test từ Zalo Webhooks UI. Tự động chuyển đổi sang Zalo OA ID active.");
      const configuredOaId = String(process.env.ZALO_OA_ID || "").trim();
      if (configuredOaId) {
        oaId = configuredOaId;
      } else {
        const [companyOaIds, personalOaIds] = await Promise.all([
          SocialIntegrationModel.distinct("username", {
            platform: "Zalo",
            isConnected: true,
            username: { $nin: [null, ""] },
          }),
          UserModel.distinct("zaloIntegration.oaId", {
            "zaloIntegration.isConnected": true,
            "zaloIntegration.oaId": { $nin: [null, ""] },
          }),
        ]);
        const connectedOaIds = Array.from(new Set(
          [...companyOaIds, ...personalOaIds]
            .map((accountId) => String(accountId || "").trim())
            .filter(Boolean),
        ));
        if (connectedOaIds.length === 1) {
          oaId = connectedOaIds[0];
        } else {
          console.warn("[Zalo Service Webhook] Payload kiểm tra thiếu OA ID và cấu hình không xác định duy nhất. Bỏ qua để tránh gán nhầm hội thoại.");
          return;
        }
      }
    }

    const { canProcessMessengerWebhook } = await import("../webhook-access");
    if (!await canProcessMessengerWebhook("Zalo", String(oaId || ""))) return;
    const eventName = body.event_name;
    if (!oaId || !eventName) {
      console.warn("[Zalo Service Webhook] Thiếu oa_id hoặc event_name. Bỏ qua.");
      return;
    }

    // Các sự kiện tin nhắn từ người dùng
    const messageEvents = ["user_send_text", "user_send_image", "user_send_link", "user_send_sticker"];
    if (!messageEvents.includes(eventName)) {
      console.log(`[Zalo Service Webhook] Sự kiện ${eventName} không nằm trong danh sách xử lý tin nhắn chat. Bỏ qua.`);
      return;
    }

    const senderId = body.sender?.id; // User ID OA-Scoped của khách hàng
    if (!senderId) return;
    const messageId = body.message?.msg_id || `zalo_in_${randomUUID()}`;
    const receivedAt = Number(body.timestamp);
    const eventTime = new Date(receivedAt > 100_000_000_000 ? receivedAt : receivedAt * 1000);
    const timestamp = receivedAt > 0 && !Number.isNaN(eventTime.getTime()) ? eventTime : new Date();
    const duplicateMsg = await ZaloMessageModel.findOne({ messageId });
    if (duplicateMsg) {
      if (resumeDispatch && duplicateMsg.direction === "inbound" && duplicateMsg.recipientId === oaId && duplicateMsg.senderId === senderId) {
        await ZaloConversationModel.updateOne({ _id: duplicateMsg.conversationId, oaId }, { $pull: { pendingInboundMessageIds: messageId } });
        const conversationId = String(duplicateMsg.conversationId);
        await Promise.all([
          this.dispatchInboundMessage(oaId, conversationId, duplicateMsg.text, messageId),
          enqueueLeadContractOcr({ platform: "zalo", pageId: oaId, conversationId, messageId }, duplicateMsg.attachments),
        ]);
      }
      return;
    }

    let text = body.message?.text || "";
    const attachments: any[] = [];

    if (eventName === "user_send_image" && Array.isArray(body.message?.attachments)) {
      body.message.attachments.forEach((att: any) => {
        attachments.push({
          type: "image",
          url: att.payload?.url || "",
        });
      });
      if (!text) text = "[Hình ảnh]";
    } else if (eventName === "user_send_sticker") {
      const sticker = Array.isArray(body.message?.attachments)
        ? body.message.attachments.find((attachment: any) => attachment?.type === "sticker"
          && typeof attachment.payload?.url === "string" && attachment.payload.url.trim())
        : undefined;
      attachments.push({
        type: "sticker",
        url: sticker?.payload.url.trim() || (typeof body.message?.url === "string" ? body.message.url.trim() : ""),
      });
      if (!text) text = "[Sticker]";
    } else if (eventName === "user_send_link") {
      if (!text) text = `[Link] ${body.message?.url || ""}`;
    }

    // Láº¥y thÃ´ng tin káº¿t ná»‘i tá»« User hoáº·c Company Integration
    const user = await UserModel.findOne({
      "zaloIntegration.isConnected": true,
      "zaloIntegration.oaId": oaId
    });

    let isConnected = !!user;
    let isMock = user?.zaloIntegration?.isMock ?? false;

    if (!user) {
      const companyIntegration = await SocialIntegrationModel.findOne({
        platform: "Zalo",
        username: oaId,
        isConnected: true
      });
      if (companyIntegration) {
        isConnected = true;
        isMock = !!companyIntegration.isMock;
      }
    }

    if (!isConnected) {
      console.warn(`[Zalo Service Webhook] Không tìm thấy liên kết Zalo OA hoạt động nào cho OA ID: ${oaId}`);
      return;
    }

    // Tìm hoặc tạo cuộc hội thoại
    let conversation = await ZaloConversationModel.findOne({ recipientId: senderId, oaId });
    let senderName = conversation?.senderName || "Khách hàng Zalo";
    let avatarUrl = conversation?.avatarUrl || "";

    // Thử lấy profile từ Zalo API nếu có Access Token hợp lệ, không phải Mock và thông tin hiện tại đang là mặc định
    if (!isMock && (senderName === "Khách hàng Zalo" || !avatarUrl)) {
      try {
        const token = await this.getAccessTokenByOAId(oaId);
        if (token) {
          const profileUrl = `https://openapi.zalo.me/v3.0/oa/user/detail?data=${encodeURIComponent(JSON.stringify({ user_id: senderId }))}`;
          const profileResponse = await (globalThis as any).fetch(profileUrl, {
            headers: { "access_token": token },
            signal: AbortSignal.timeout(5_000),
          });
          const profileData = await profileResponse.json().catch(() => null);
          if (profileResponse.ok && profileData?.error === 0 && profileData?.data) {
            senderName = profileData.data.display_name || profileData.data.shared_info?.name || senderName;
            avatarUrl = profileData.data.avatar || profileData.data.avatars?.["120"] || avatarUrl;
          } else {
            console.warn(
              `[Zalo Service Webhook] Không lấy được profile cho OA ${oaId}; ` +
              `HTTP ${profileResponse.status}, Zalo error ${profileData?.error ?? "không có"}: ${profileData?.message || "không có chi tiết"}`
            );
          }
        }
      } catch (err) {
        console.error("[Zalo Service Webhook] Không lấy được thông tin profile từ Zalo API:", err);
      }
    }

    if (!conversation) {
      conversation = await ZaloConversationModel.findOneAndUpdate({ recipientId: senderId, oaId }, {
        $setOnInsert: { senderName, avatarUrl, lastMessageText: text, lastMessageAt: timestamp },
      }, { upsert: true, returnDocument: "after" });
    }
    if (!conversation) throw new Error("Could not find or create the Zalo conversation.");

    // Apply the inbox summary once, even if the worker stops before inserting the message.
    const updatedConversation = await ZaloConversationModel.findOneAndUpdate({
      _id: conversation._id, pendingInboundMessageIds: { $ne: messageId },
    }, [{ $set: {
      pendingInboundMessageIds: { $concatArrays: [{ $ifNull: ["$pendingInboundMessageIds", []] }, { $literal: [messageId] }] },
      unreadCount: { $add: [{ $ifNull: ["$unreadCount", 0] }, 1] },
      status: "open",
      senderName: { $literal: senderName },
      avatarUrl: { $literal: avatarUrl },
      lastMessageAt: { $max: ["$lastMessageAt", timestamp] },
      lastMessageText: { $cond: [{ $lte: ["$lastMessageAt", timestamp] }, { $literal: text }, "$lastMessageText"] },
      lastSender: { $cond: [{ $lte: ["$lastMessageAt", timestamp] }, "user", "$lastSender"] },
      followUpStatus: { $cond: [{ $lte: ["$lastMessageAt", timestamp] }, "responded", "$followUpStatus"] },
      followUpCount: { $cond: [{ $lte: ["$lastMessageAt", timestamp] }, 0, "$followUpCount"] },
    } }], { returnDocument: "after", updatePipeline: true });

    const newMsg = await ZaloMessageModel.create({
      conversationId: conversation._id,
      senderId,
      recipientId: oaId,
      direction: "inbound",
      text,
      attachments,
      messageId,
      timestamp,
      status: "delivered",
    });
    await ZaloConversationModel.updateOne({ _id: conversation._id }, { $pull: { pendingInboundMessageIds: messageId } });

    const inboxConversation = updatedConversation || conversation;
    emitToMessengerAccount("zalo", oaId, "new_message", { message: newMsg, conversation: inboxConversation });
    emitToMessengerAccount("zalo", oaId, "conversation_updated", inboxConversation);
    const conversationId = String(conversation._id);
    await Promise.all([
      this.dispatchInboundMessage(oaId, conversationId, text, messageId),
      enqueueLeadContractOcr({ platform: "zalo", pageId: oaId, conversationId, messageId }, attachments),
    ]);
  }
};


