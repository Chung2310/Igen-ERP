/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-require-imports, @typescript-eslint/no-unused-vars */
import { broadcastEvent } from "../socket";
import { MarketingContentModel } from "../../campaign/model/marketing-content.model.ts";
import { MarketingCampaignSlotModel } from "../../campaign/model/marketing-campaign-slot.model.ts";
import { SocialIntegrationModel } from "../model/social-integration.model.ts";
import { getNewPageAiCareConfig } from "../ai-care-defaults.ts";
import { UserModel } from "../../../../model/user.model.ts";
import { telegramService } from "./telegram.service.ts";
import { cloudinaryService } from "./cloudinary.service.ts";
import jwt from "jsonwebtoken";
import { createHmac, timingSafeEqual } from "crypto";
import { getMarketingOAuthSecret, getMarketingAppUrl } from "../runtime-settings";
import { companyModuleEnabled } from "../access";
import { getEffectivePermissions } from "../../../../middleware/auth";
import { withPersonalSocialQuota, withSocialQuota } from "../social-quota";
import { assertMarketingAccountOwnership } from "../account-ownership";

const TIKTOK_API_BASE = "https://open.tiktokapis.com";
const TIKTOK_OAUTH_AUTHORIZE_URL = "https://www.tiktok.com/v2/auth/authorize/";

function getTikTokRedirectUri() {
  return String(
    process.env.TIKTOK_REDIRECT_URI ||
    `${getMarketingAppUrl()}/api/v1/tiktok/oauth/callback`
  ).trim();
}

function getTikTokClientKey() {
  return String(process.env.TIKTOK_CLIENT_KEY || "").trim();
}

function getTikTokClientSecret() {
  return String(process.env.TIKTOK_CLIENT_SECRET || "").trim();
}

function getOAuthStateSecret() {
  return getMarketingOAuthSecret();
}

function canUseLocalTikTokMock() {
  return process.env.NODE_ENV !== "production" && process.env.DISABLE_LOCAL_MOCKS !== "true";
}

function getLocalMockCreatorInfo(username = "mock_local_tiktok") {
  return {
    status: "success",
    message: "TikTok local mock creator",
    data: {
      creatorAvatarUrl: "",
      creatorNickname: "TikTok local mock",
      creatorUsername: username,
      privacyLevelOptions: [
        "PUBLIC_TO_EVERYONE",
        "MUTUAL_FOLLOW_FRIENDS",
        "FOLLOWER_OF_CREATOR",
        "SELF_ONLY",
      ],
      commentDisabled: false,
      duetDisabled: false,
      stitchDisabled: false,
      maxVideoPostDurationSec: 600,
    },
  };
}

async function findLocalMockTikTokIntegration(integrationId?: string, companyCode?: string) {
  if (!canUseLocalTikTokMock() || !integrationId) return null;

  return SocialIntegrationModel.findOne({
    _id: integrationId,
    ...(companyCode ? { companyCode } : {}),
    platform: "TikTok",
    isConnected: true,
    isMock: true,
  })
    .select("username")
    .lean();
}

function encodeHtml(value: string) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function safeStringEqual(left: string, right: string) {
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);
  return leftBuffer.length === rightBuffer.length && timingSafeEqual(leftBuffer, rightBuffer);
}

function verifyWebhookRequest(input: {
  signature?: string;
  rawBody?: string;
  relayToken?: string;
}) {
  const signature = String(input.signature || "").trim();
  const clientSecrets = [
    String(process.env.TIKTOK_BUSINESS_CLIENT_SECRET || "").trim(),
    String(process.env.TIKTOK_CLIENT_SECRET || "").trim(),
  ].filter((secret, index, all) => Boolean(secret) && all.indexOf(secret) === index);
  if (signature && clientSecrets.length > 0 && input.rawBody) {
    const parts = new Map(
      signature.split(",").map((part) => {
        const separatorIndex = part.indexOf("=");
        return separatorIndex > 0
          ? [part.slice(0, separatorIndex).trim(), part.slice(separatorIndex + 1).trim()]
          : ["", ""];
      })
    );
    const timestamp = parts.get("t") || "";
    const receivedSignature = parts.get("s") || "";
    const timestampSeconds = Number(timestamp);
    if (
      timestamp
      && receivedSignature
      && Number.isFinite(timestampSeconds)
      && Math.abs(Math.floor(Date.now() / 1000) - timestampSeconds) <= 5 * 60
    ) {
      return clientSecrets.some((clientSecret) => {
        const expectedSignature = createHmac("sha256", clientSecret)
          .update(`${timestamp}.${input.rawBody}`)
          .digest("hex");
        return safeStringEqual(receivedSignature, expectedSignature);
      });
    }
    return false;
  }

  const expectedRelayToken = String(process.env.TIKTOK_WEBHOOK_SECRET || "").trim();
  if (expectedRelayToken) {
    return safeStringEqual(String(input.relayToken || "").trim(), expectedRelayToken);
  }
  return false;
}

export function getTikTokSourceVideoUrl(videoUrl: string, appBaseUrl: string) {
  const normalizedAppBaseUrl = String(appBaseUrl || "").replace(/\/$/, "");
  if (!normalizedAppBaseUrl) {
    throw new Error("APP_URL is required for TikTok Direct Post.");
  }

  const appOrigin = new URL(normalizedAppBaseUrl).origin;
  const videoOrigin = new URL(videoUrl).origin;
  return videoOrigin === appOrigin
    ? videoUrl
    : `${normalizedAppBaseUrl}/api/v1/marketing-media/video-proxy?url=${encodeURIComponent(videoUrl)}`;
}

export function extractTikTokWebhookIdentifiers(payload: any) {
  const event = payload?.event || payload?.data?.event || payload?.type || payload?.event_type || "unknown";
  let serializedContent: Record<string, any> = {};
  if (typeof payload?.content === "string" && payload.content.trim()) {
    try {
      const parsedContent = JSON.parse(payload.content);
      if (parsedContent && typeof parsedContent === "object" && !Array.isArray(parsedContent)) {
        serializedContent = parsedContent;
      }
    } catch {
      serializedContent = {};
    }
  } else if (payload?.content && typeof payload.content === "object" && !Array.isArray(payload.content)) {
    serializedContent = payload.content;
  }
  const data = payload?.data
    || (Object.keys(serializedContent).length > 0 ? serializedContent : payload);

  return {
    eventType: String(event || "unknown"),
    cardId: String(data?.cardId || data?.metadata?.cardId || payload?.cardId || "").trim(),
    publishId: String(
      data?.publishId ||
      data?.publish_id ||
      data?.postSubmissionId ||
      data?.post_submission_id ||
      payload?.publishId ||
      payload?.publish_id ||
      payload?.postSubmissionId ||
      payload?.post_submission_id ||
      ""
    ).trim(),
    postId: String(
      data?.postId ||
      data?.post_id ||
      data?.videoId ||
      data?.video_id ||
      data?.publicaly_available_post_id?.[0] ||
      payload?.postId ||
      payload?.post_id ||
      ""
    ).trim(),
    shareUrl: String(data?.shareUrl || data?.share_url || payload?.shareUrl || payload?.share_url || "").trim(),
    status: String(
      data?.status ||
      data?.publishStatus ||
      data?.publish_status ||
      payload?.status ||
      payload?.publishStatus ||
      payload?.publish_status ||
      ""
    ).trim(),
    messageText: String(data?.reason || data?.fail_reason || data?.message?.text || data?.text || payload?.text || "").trim(),
    conversationId: String(data?.conversationId || data?.conversation_id || payload?.conversationId || "").trim(),
    senderId: String(data?.senderId || data?.sender_id || payload?.senderId || "").trim(),
    raw: payload,
  };
}

function mapWebhookStatusToCardStatus(status: string) {
  const normalized = String(status || "").toLowerCase();
  if (!normalized) return null;
  if (normalized === "post.publish.complete" || normalized === "post.publish.publicly_available") {
    return "published";
  }
  if (normalized === "post.publish.failed") {
    return "failed";
  }
  if (["publish_complete", "completed", "success", "published", "posted"].includes(normalized)) {
    return "published";
  }
  if (["failed", "error", "rejected", "canceled", "cancelled"].includes(normalized)) {
    return "failed";
  }
  if (["processing", "pending", "queued", "scheduled", "submitted"].includes(normalized)) {
    return "processing";
  }
  return null;
}

function translateTikTokError(errorMsg: string, errorCode?: string): string {
  const code = String(errorCode || "").trim().toLowerCase();
  const msg = String(errorMsg || "").toLowerCase();

  if (code === "invalid_grant") return "Phiên đăng nhập TikTok không còn hợp lệ. Hãy đăng nhập lại TikTok.";
  if (code === "spam_risk_too_many_posts") return "Tài khoản đã đạt giới hạn đăng bài trong ngày của TikTok. Vui lòng thử lại sau.";
  if (code === "spam_risk_user_banned_from_posting") return "TikTok đang chặn tài khoản này đăng bài. Vui lòng kiểm tra trạng thái tài khoản trên TikTok.";
  if (code === "scope_not_authorized") return "Thiếu quyền đăng video (video.publish). Vào Marketing → Tích hợp Marketing → MXH Doanh nghiệp, kết nối lại TikTok và cấp quyền đăng video.";

  if (code === "unaudited_client_can_only_post_to_private_accounts" || msg.includes("unaudited_client_can_only_post_to_private_accounts") || msg.includes("private accounts")) {
    return "Ứng dụng TikTok chưa được cấp quyền đăng công khai cho tài khoản này. Hãy kiểm tra lại sản phẩm Content Posting API, scope video.publish và trạng thái phê duyệt trên TikTok Developer Console.";
  }

  if (code === "url_ownership_unverified" || msg.includes("url_ownership_unverified") || msg.includes("url ownership")) {
    return "Đường dẫn video chưa được xác minh quyền sở hữu tên miền trên TikTok Developer Portal. Hãy đảm bảo biến môi trường `APP_URL` trong file `.env` đã trỏ chính xác về tên miền ERP của bạn (domain này phải trùng với tên miền của Redirect URI được cấu hình trên ứng dụng TikTok Developer).";
  }

  if (code === "access_token_invalid" || code === "invalid_access_token" || msg.includes("access_token") || msg.includes("token is invalid")) {
    return "Phiên đăng nhập TikTok đã hết hạn hoặc bị thu hồi. Hãy đăng nhập lại TikTok trong Tích hợp Marketing.";
  }

  if (msg.includes("scope_not_authorized") || msg.includes("scope")) {
    return "Tài khoản TikTok của bạn chưa cấp quyền đăng video (thiếu scope video.publish). Vui lòng truy cập Cài đặt -> Liên kết MXH, hủy liên kết cũ và thực hiện liên kết lại tài khoản TikTok, đồng thời tích chọn đầy đủ các quyền yêu cầu trên màn hình ủy quyền của TikTok.";
  }

  if (code === "rate_limit_exceeded" || msg.includes("rate_limit") || msg.includes("too many requests")) {
    return "Tần suất gửi yêu cầu lên TikTok quá nhanh hoặc ứng dụng đã vượt quá giới hạn lượt gọi API trong ngày. Vui lòng đợi ít phút và thử lại sau.";
  }

  if (code === "spam_risk" || msg.includes("spam") || msg.includes("spam_risk")) {
    return "Bài viết bị TikTok đánh giá có nguy cơ spam hoặc tài khoản của bạn đã đạt giới hạn đăng bài trong ngày của TikTok API. Để khắc phục:\n" +
      "1. Đổi lại nội dung tiêu đề/caption của bài viết để tránh trùng lặp.\n" +
      "2. Chỉnh sửa nhẹ video (thêm bộ lọc, thay đổi độ dài) để tránh bị hệ thống quét trùng lặp.\n" +
      "3. Chờ 24 giờ rồi thử đăng lại.";
  }

  if (code === "invalid_params" || msg.includes("invalid_params") || msg.includes("parameter")) {
    return "Tham số gửi lên TikTok không hợp lệ. Vui lòng kiểm tra lại caption (không chứa ký tự lạ bị cấm), cấu hình video hoặc kích thước file gửi đi.";
  }

  if (code === "invalid_file_upload" || msg.includes("file specification") || msg.includes("video format")) {
    return "Tệp video không đáp ứng đúng tiêu chuẩn kỹ thuật yêu cầu của TikTok. Vui lòng đảm bảo:\n" +
      "- Video có thời lượng tối thiểu là 3 giây và tối đa là 10 phút.\n" +
      "- Định dạng video là MP4 hoặc WebM.\n" +
      "- Kích thước tệp không quá lớn (khuyên dùng dưới 50MB).";
  }

  return errorMsg;
}

async function savePublishTracking(
  cardId: string,
  payload: { publishId?: string; provider?: string; status?: string; shareUrl?: string; postId?: string }
) {
  const updateData: Record<string, any> = {
    tiktokWebhookUpdatedAt: new Date(),
  };

  if (payload.publishId) updateData.tiktokPublishId = payload.publishId;
  if (payload.provider) updateData.tiktokProvider = payload.provider;
  if (payload.shareUrl) updateData.tiktokShareUrl = payload.shareUrl;
  if (payload.postId) updateData.tiktokPostId = payload.postId;

  const mappedStatus = mapWebhookStatusToCardStatus(payload.status || "");
  if (mappedStatus) {
    updateData.status = mappedStatus;
    if (mappedStatus === "published") {
      updateData.publishedAt = new Date();
    }
  }

  await MarketingContentModel.findByIdAndUpdate(cardId, { $set: updateData });
}

async function refreshCompanyTikTokToken(integrationId: string, integration: any): Promise<string> {
  const clientKey = integration.verifyToken || getTikTokClientKey() || "";
  const clientSecret = integration.appSecret || getTikTokClientSecret() || "";
  const refreshToken = integration.refreshToken;

  if (!refreshToken) {
    throw new Error("No refresh token found for TikTok integration.");
  }

  console.log(`[TikTok Service] Refreshing company token for integration ID: ${integrationId}`);



  const bodyParams = new URLSearchParams();
  bodyParams.set("client_key", clientKey);
  bodyParams.set("client_secret", clientSecret);
  bodyParams.set("grant_type", "refresh_token");
  bodyParams.set("refresh_token", refreshToken);

  const response = await (globalThis as any).fetch(`${TIKTOK_API_BASE}/v2/oauth/token/`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
    },
    signal: AbortSignal.timeout(15000),
    body: bodyParams.toString(),
  });

  const text = await response.text();
  let data: any = {};
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("TikTok không trả về dữ liệu làm mới phiên đăng nhập hợp lệ.");
  }

  if (!response.ok || (data.error?.code !== "ok" && !data.access_token)) {
    const errCode = data.error?.code || (typeof data.error === "string" ? data.error : response.status);
    if (errCode === "invalid_grant") throw postingError("invalid_grant", "Cần đăng nhập lại TikTok để tiếp tục.");
    const errMsg = data.error?.message || "Unknown TikTok refresh token error";
    throw new Error(`TikTok token refresh failed [${errCode}]: ${errMsg}`);
  }

  const newAccessToken = data.access_token;
  const newRefreshToken = data.refresh_token || refreshToken;
  const expiresIn = data.expires_in || 86400; // in seconds
  const expiresAt = new Date(Date.now() + expiresIn * 1000);

  await SocialIntegrationModel.findByIdAndUpdate(integrationId, {
    $set: {
      accessToken: newAccessToken,
      refreshToken: newRefreshToken,
      tokenExpiredAt: expiresAt,
    }
  });

  return newAccessToken;
}

async function refreshUserTikTokToken(userId: string, integration: any): Promise<string> {
  const clientKey = getTikTokClientKey() || integration.clientKey || integration.verifyToken || "";
  const clientSecret = getTikTokClientSecret() || integration.clientSecret || integration.appSecret || "";
  const refreshToken = integration.refreshToken;

  if (!refreshToken) {
    throw new Error("No refresh token found for user TikTok integration.");
  }

  console.log(`[TikTok Service] Refreshing user token for user ID: ${userId}`);



  const bodyParams = new URLSearchParams();
  bodyParams.set("client_key", clientKey);
  bodyParams.set("client_secret", clientSecret);
  bodyParams.set("grant_type", "refresh_token");
  bodyParams.set("refresh_token", refreshToken);

  const response = await (globalThis as any).fetch(`${TIKTOK_API_BASE}/v2/oauth/token/`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
    },
    signal: AbortSignal.timeout(15000),
    body: bodyParams.toString(),
  });

  const text = await response.text();
  let data: any = {};
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("TikTok không trả về dữ liệu làm mới phiên đăng nhập hợp lệ.");
  }

  if (!response.ok || (data.error?.code !== "ok" && !data.access_token)) {
    const errCode = data.error?.code || (typeof data.error === "string" ? data.error : response.status);
    if (errCode === "invalid_grant") throw postingError("invalid_grant", "Cần đăng nhập lại TikTok để tiếp tục.");
    const errMsg = data.error?.message || "Unknown TikTok refresh token error";
    throw new Error(`TikTok token refresh failed [${errCode}]: ${errMsg}`);
  }

  const newAccessToken = data.access_token;
  const newRefreshToken = data.refresh_token || refreshToken;
  const expiresIn = data.expires_in || 86400; // in seconds
  const expiresAt = new Date(Date.now() + expiresIn * 1000);

  await UserModel.findByIdAndUpdate(userId, {
    $set: {
      "tiktokIntegration.accessToken": newAccessToken,
      "tiktokIntegration.refreshToken": newRefreshToken,
      "tiktokIntegration.tokenExpiredAt": expiresAt,
    }
  });

  return newAccessToken;
}

async function resolveDirectCredentials(
  integrationId?: string,
  companyCode?: string,
  accessToken?: string,
  username?: string,
  userId?: string
) {
  let resolvedAccessToken = accessToken;
  let resolvedUsername = username;

  if (integrationId) {
    console.log(`[TikTok Service] Loading TikTok integration from DB: ${integrationId}`);
    const integration = await SocialIntegrationModel.findById(integrationId);

    if (!integration) {
      throw new Error("Không tìm thấy tài khoản kết nối TikTok trên hệ thống.");
    }
    if (companyCode && integration.companyCode !== companyCode) {
      throw new Error("Tài khoản kết nối không thuộc phạm vi công ty của bạn.");
    }
    if (!integration.isConnected) {
      throw new Error("Tài khoản kết nối TikTok đang bị vô hiệu hóa.");
    }
    if (integration.platform !== "TikTok") {
      throw new Error("Tài khoản kết nối được chọn không phải TikTok.");
    }
    if (!integration.accessToken) {
      throw new Error("Tai khoan TikTok nay chua co access token de dang bai.");
    }

    const expiryTime = integration.tokenExpiredAt ? new Date(integration.tokenExpiredAt).getTime() : 0;
    const now = Date.now();
    if (integration.refreshToken && (expiryTime === 0 || expiryTime <= now || expiryTime - now < 10 * 60 * 1000)) {
      try {
        resolvedAccessToken = await refreshCompanyTikTokToken(integrationId, integration);
      } catch (err: any) {
        if (err.reconnect) throw err;
        if (expiryTime && expiryTime <= now) throw new Error("Chưa thể làm mới phiên TikTok. Vui lòng thử lại sau.");
        resolvedAccessToken = integration.accessToken;
      }
    } else {
      resolvedAccessToken = integration.accessToken;
    }
    resolvedUsername = integration.username || resolvedUsername;
  } else if (userId) {
    const user = await UserModel.findById(userId);
    const integration = user?.tiktokIntegration;
    if (companyCode && user?.companyCode !== companyCode) throw new Error("Tài khoản TikTok không thuộc doanh nghiệp này.");
    if (integration && integration.isConnected) {
      const expiryTime = integration.tokenExpiredAt ? new Date(integration.tokenExpiredAt).getTime() : 0;
      const now = Date.now();
      if (integration.refreshToken && (expiryTime === 0 || expiryTime <= now || expiryTime - now < 10 * 60 * 1000)) {
        try {
          resolvedAccessToken = await refreshUserTikTokToken(userId, integration);
        } catch (err: any) {
          if (err.reconnect) throw err;
          if (expiryTime && expiryTime <= now) throw new Error("Chưa thể làm mới phiên TikTok. Vui lòng thử lại sau.");
          resolvedAccessToken = integration.accessToken || accessToken;
        }
      } else {
        resolvedAccessToken = integration.accessToken || accessToken;
      }
      resolvedUsername = integration.username || username;
    }
  }

  if (!resolvedAccessToken) {
    throw new Error("Thiếu accessToken TikTok. Hãy kết nối tài khoản TikTok hoặc truyền integrationId hợp lệ.");
  }

  return {
    accessToken: resolvedAccessToken,
    username: resolvedUsername || "",
  };
}

async function oldResolveDirectCredentials(integrationId?: any, companyCode?: any, accessToken?: any, username?: any) {





  let resolvedAccessToken = accessToken;
  let resolvedUsername = username;

  if (integrationId) {
    console.log(`[TikTok Service] Loading TikTok integration from DB: ${integrationId}`);
    const integration = await SocialIntegrationModel.findById(integrationId);

    if (!integration) {
      throw new Error("Khong tim thay tai khoan ket noi TikTok tren he thong.");
    }
    if (companyCode && integration.companyCode !== companyCode) {
      throw new Error("Tai khoan ket noi khong thuoc pham vi cong ty cua ban.");
    }
    if (!integration.isConnected) {
      throw new Error("Tai khoan ket noi TikTok dang bi vo hieu hoa.");
    }
    if (integration.platform !== "TikTok") {
      throw new Error("Tai khoan ket noi duoc chon khong phai TikTok.");
    }
    if (!integration.accessToken) {
      throw new Error("Tai khoan TikTok nay chua co access token de dang bai.");
    }

    resolvedAccessToken = integration.accessToken;
    resolvedUsername = integration.username || resolvedUsername;
  }

  if (!resolvedAccessToken) {
    throw new Error("Thieu accessToken TikTok. Hay ket noi tai khoan TikTok hoac truyen integrationId hop le.");
  }

  return {
    accessToken: resolvedAccessToken,
    username: resolvedUsername || "",
  };
}

type TikTokOAuthTarget = "personal" | "company";

type TikTokDirectPostOptions = {
  allowComment?: boolean;
  allowDuet?: boolean;
  allowStitch?: boolean;
  brandContentToggle?: boolean;
  brandContent?: boolean;
  brandOrganic?: boolean;
  isAigc?: boolean;
  videoDurationSeconds?: number;
  consentAccepted?: boolean;
};

function signOAuthState(payload: {
  userId: string;
  companyCode?: string;
  email?: string;
  target: TikTokOAuthTarget;
  integrationId?: string;
}) {
  return jwt.sign(payload, getOAuthStateSecret(), { expiresIn: "10m", audience: "erp-tiktok-oauth", algorithm: "HS256" });
}

function verifyOAuthState(state: string) {
  return jwt.verify(state, getOAuthStateSecret(), { audience: "erp-tiktok-oauth", algorithms: ["HS256"] }) as {
    userId: string;
    companyCode?: string;
    email?: string;
    target: TikTokOAuthTarget;
    integrationId?: string;
  };
}

async function exchangeCodeForOAuthToken(code: string, credentials?: { clientKey: string; clientSecret: string }) {
  const clientKey = String(credentials?.clientKey || getTikTokClientKey()).trim();
  const clientSecret = String(credentials?.clientSecret || getTikTokClientSecret()).trim();
  const redirectUri = getTikTokRedirectUri();

  if (!clientKey || !clientSecret || !redirectUri) {
    throw new Error("TikTok OAuth chua du cau hinh client key, client secret hoac redirect uri.");
  }

  const bodyParams = new URLSearchParams();
  bodyParams.set("client_key", clientKey);
  bodyParams.set("client_secret", clientSecret);
  bodyParams.set("code", code);
  bodyParams.set("grant_type", "authorization_code");
  bodyParams.set("redirect_uri", redirectUri);

  const response = await (globalThis as any).fetch(`${TIKTOK_API_BASE}/v2/oauth/token/`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
    },
    signal: AbortSignal.timeout(15000),
    body: bodyParams.toString(),
  });

  const text = await response.text();
  let data: any = {};
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error(`TikTok OAuth response is not JSON: ${text}`);
  }

  if (!response.ok || (!data.access_token && data.error)) {
    const errCode = data.error?.code || (typeof data.error === "string" ? data.error : response.status);
    const errMsg = data.error?.message || data.description || "Unknown TikTok OAuth error";
    throw new Error(`TikTok OAuth failed [${errCode}]: ${errMsg}`);
  }

  return data;
}

async function resolveOAuthClientCredentials(params: {
  userId: string;
  companyCode?: string;
  target: TikTokOAuthTarget;
  integrationId?: string;
}) {
  if (params.target === "company") {
    let clientKey = "";
    let clientSecret = "";

    if (params.integrationId) {
      const integration = await SocialIntegrationModel.findById(params.integrationId).lean();
      if (integration) {
        if (integration.companyCode !== params.companyCode) {
          throw new Error("Ban khong co quyen ket noi kenh TikTok cua doanh nghiep khac.");
        }
        clientKey = String(integration.verifyToken || "").trim();
        clientSecret = String(integration.appSecret || "").trim();
      }
    }

    if (!clientKey) clientKey = getTikTokClientKey();
    if (!clientSecret) clientSecret = getTikTokClientSecret();

    return { clientKey, clientSecret };
  }

  const user = await UserModel.findById(params.userId).lean();
  const integration = user?.tiktokIntegration;
  const clientKey = String(getTikTokClientKey() || integration?.clientKey || "").trim();
  const clientSecret = String(getTikTokClientSecret() || integration?.clientSecret || "").trim();

  return { clientKey, clientSecret };
}

async function savePersonalTikTokOAuthIntegration(params: {
  userId: string;
  tokenData: any;
  creatorInfo: any;
  clientKey?: string;
}) {
  const expiresAt = params.tokenData.expires_in
    ? new Date(Date.now() + Number(params.tokenData.expires_in) * 1000)
    : undefined;

  const updates = {
    tiktokIntegration: {
      isConnected: true,
      tiktokOpenId: String(params.tokenData.open_id || "").trim(),
      username: params.creatorInfo.data.creatorUsername || "",
      displayName: params.creatorInfo.data.creatorNickname || params.creatorInfo.data.creatorUsername || "TikTok User",
      avatarUrl: params.creatorInfo.data.creatorAvatarUrl || "",
      accessToken: params.tokenData.access_token,
      refreshToken: params.tokenData.refresh_token || "",
      tokenExpiredAt: expiresAt,
      clientKey: params.clientKey || getTikTokClientKey(),
      scopes: String(params.tokenData.scope || "")
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean),
      connectedAt: new Date(),
      privacyLevel:
        params.creatorInfo.data.privacyLevelOptions?.includes("PUBLIC_TO_EVERYONE")
          ? "PUBLIC_TO_EVERYONE"
          : params.creatorInfo.data.privacyLevelOptions?.includes("MUTUAL_FOLLOW_FRIENDS")
            ? "MUTUAL_FOLLOW_FRIENDS"
            : "SELF_ONLY",
      isMock: false,
    },
  };
  await withPersonalSocialQuota(params.userId, updates, async () =>
    UserModel.findByIdAndUpdate(params.userId, { $set: updates }));
}

async function saveCompanyTikTokOAuthIntegration(params: {
  userId: string;
  email?: string;
  companyCode?: string;
  integrationId?: string;
  tokenData: any;
  creatorInfo: any;
  clientKey?: string;
  clientSecret?: string;
}) {
  let resolvedCompanyCode = params.companyCode;
  if (!resolvedCompanyCode) {
    const user = await UserModel.findById(params.userId).lean();
    resolvedCompanyCode = user?.companyCode || "SYSTEM";
  }

  let existingAppSecret = "";
  let existingVerifyToken = "";

  if (params.integrationId) {
    const existing = await SocialIntegrationModel.findById(params.integrationId).lean();
    if (!existing) {
      throw new Error("Khong tim thay kenh TikTok doanh nghiep de cap nhat.");
    }
    if (existing.companyCode !== resolvedCompanyCode) {
      throw new Error("Ban khong co quyen cap nhat kenh TikTok cua doanh nghiep khac.");
    }
    existingAppSecret = String(existing.appSecret || "").trim();
    existingVerifyToken = String(existing.verifyToken || "").trim();
  }

  const expiresAt = params.tokenData.expires_in
    ? new Date(Date.now() + Number(params.tokenData.expires_in) * 1000)
    : undefined;

  const payload = {
    companyCode: resolvedCompanyCode,
    platform: "TikTok" as const,
    displayName: params.creatorInfo.data.creatorNickname || params.creatorInfo.data.creatorUsername || "TikTok Company",
    tiktokOpenId: String(params.tokenData.open_id || "").trim(),
    username: params.creatorInfo.data.creatorUsername || "",
    avatarUrl: params.creatorInfo.data.creatorAvatarUrl || "",
    accessToken: params.tokenData.access_token,
    refreshToken: params.tokenData.refresh_token || "",
    tokenExpiredAt: expiresAt,
    appSecret: params.clientSecret || existingAppSecret || getTikTokClientSecret(),
    verifyToken: params.clientKey || existingVerifyToken || getTikTokClientKey(),
    isConnected: true,
    createdBy: params.email || params.userId,
    connectedAt: new Date(),
    isMock: false,
  };
  await assertMarketingAccountOwnership(resolvedCompanyCode, "TikTok", payload.username);
  await withSocialQuota(resolvedCompanyCode, [{ platform: "TikTok", username: payload.username }], async () => {
    if (params.integrationId) {
      await SocialIntegrationModel.findOneAndUpdate({ _id: params.integrationId, companyCode: resolvedCompanyCode }, {
        $set: payload,
      });
      return;
    }

    await SocialIntegrationModel.findOneAndUpdate(
      {
        companyCode: resolvedCompanyCode,
        platform: "TikTok",
        username: payload.username,
      },
      {
        $set: payload,
        $setOnInsert: { aiAutoReplyConfig: await getNewPageAiCareConfig("TikTok", resolvedCompanyCode) },
      },
      {
        upsert: true,
        new: true,
        setDefaultsOnInsert: true,
      }
    );
  });
}

function postingError(code: string, message: string) {
  const reconnect = ["access_token_invalid", "invalid_access_token", "scope_not_authorized", "invalid_grant"].includes(code);
  return Object.assign(new Error(translateTikTokError(message, code)), { reconnect });
}

async function notifyTikTokReconnect(companyCode: string, integrationId?: string, userId?: string) {
  const account = integrationId ? await SocialIntegrationModel.findOne({
    _id: integrationId, companyCode, platform: "TikTok",
  }).select("createdBy displayName connectedAt").lean() : null;
  const owner = account?.createdBy || userId;
  if (!owner) return;
  const recipient = await UserModel.findOne({
    companyCode, disabledAt: null, ...(/^[a-f0-9]{24}$/i.test(owner) ? { _id: owner } : { email: owner.toLowerCase() }),
  }).select("_id tiktokIntegration.connectedAt").lean();
  if (!recipient) return;
  const { notificationService } = await import("../../../../service/notification.service");
  const connectedAt = account?.connectedAt || recipient.tiktokIntegration?.connectedAt;
  await notificationService.createNotification({
    companyCode, recipientUid: String(recipient._id), type: "he-thong",
    title: "Cần đăng nhập lại TikTok",
    body: "Hãy đăng nhập lại " + (account?.displayName || "tài khoản TikTok") + " và cấp quyền đăng video để tiếp tục.",
    action: { tab: "TÍCH HỢP MARKETING" },
    idempotencyKey: "tiktok-reconnect:" + (integrationId || userId) + ":" + (connectedAt?.getTime() || 0),
  });
}

export const tiktokService = {
  verifyWebhookRequest,

  async createOAuthSession(params: {
    userId: string;
    companyCode?: string;
    email?: string;
    target: string;
    integrationId?: string;
  }) {
    const target = params.target === "company" ? "company" : "personal";
    const credentials = await resolveOAuthClientCredentials({
      userId: params.userId,
      companyCode: params.companyCode,
      target,
      integrationId: params.integrationId || undefined,
    });

    const clientKey = credentials.clientKey;
    const clientSecret = credentials.clientSecret;
    const redirectUri = getTikTokRedirectUri();

    if (!clientKey || !clientSecret || !redirectUri) {
      throw new Error(
        target === "company"
          ? "Kenh TikTok doanh nghiep va he thong deu chua cau hinh Client Key va Client Secret."
          : "Tai khoan TikTok ca nhan va he thong deu chua cau hinh Client Key va Client Secret."
      );
    }

    const state = signOAuthState({
      userId: params.userId,
      companyCode: params.companyCode,
      email: params.email,
      target,
      integrationId: params.integrationId || undefined,
    });

    const query = new URLSearchParams({
      client_key: clientKey,
      response_type: "code",
      scope: "user.info.basic,video.publish",
      redirect_uri: redirectUri,
      state,
    });

    return {
      status: "success",
      data: {
        authUrl: `${TIKTOK_OAUTH_AUTHORIZE_URL}?${query.toString()}`,
        redirectUri,
        target,
      },
    };
  },

  async completeOAuthCallback(params: {
    code: string;
    state: string;
    error?: string;
    errorDescription?: string;
  }) {
    if (params.error) {
      throw new Error(params.errorDescription || params.error || "Nguoi dung da huy ket noi TikTok.");
    }
    if (!params.code || !params.state) {
      throw new Error("Thieu code hoac state khi TikTok callback.");
    }

    const statePayload = verifyOAuthState(params.state);
    const actor = await UserModel.findById(statePayload.userId).lean();
    if (!actor || actor.disabledAt || !actor.companyCode || actor.companyCode !== statePayload.companyCode) throw new Error("OAuth session is no longer authorized.");
    const permissions = await getEffectivePermissions(String(actor._id), actor.role, actor.companyCode);
    if (!permissions.has("*") && !permissions.has("social-integration:manage")) throw new Error("OAuth permission was revoked.");
    if (!await companyModuleEnabled(actor.companyCode, "social-marketing") && !await companyModuleEnabled(actor.companyCode, "omni-inbox")) throw new Error("Marketing modules are disabled.");

    const credentials = await resolveOAuthClientCredentials({
      userId: statePayload.userId,
      companyCode: statePayload.companyCode,
      target: statePayload.target,
      integrationId: statePayload.integrationId,
    });
    const tokenData = await exchangeCodeForOAuthToken(params.code, credentials);
    const creatorInfo = await this.getCreatorInfo(tokenData.access_token);

    if (statePayload.target === "company") {
      await saveCompanyTikTokOAuthIntegration({
        userId: statePayload.userId,
        email: statePayload.email,
        companyCode: statePayload.companyCode,
        integrationId: statePayload.integrationId,
        tokenData,
        creatorInfo,
        clientKey: credentials.clientKey,
        clientSecret: credentials.clientSecret,
      });
    } else {
      await savePersonalTikTokOAuthIntegration({
        userId: statePayload.userId,
        tokenData,
        creatorInfo,
        clientKey: credentials.clientKey,
      });
    }

    return {
      ok: true,
      target: statePayload.target,
      profile: {
        username: creatorInfo.data.creatorUsername || "",
        displayName: creatorInfo.data.creatorNickname || creatorInfo.data.creatorUsername || "TikTok User",
        avatarUrl: creatorInfo.data.creatorAvatarUrl || "",
      },
    };
  },

  renderOAuthPopupPage(payload: { ok: boolean; target?: string; profile?: any; error?: string }) {
    const safeMessage = encodeHtml(
      payload.ok
        ? payload.target === "company"
          ? "Đã kết nối TikTok doanh nghiệp thành công."
          : "Đã kết nối TikTok cá nhân thành công."
        : payload.error || "Kết nối TikTok thất bại."
    );

    return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>TikTok OAuth</title>
    <style>
      body{font-family:Arial,sans-serif;background:#0f172a;color:#e2e8f0;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:24px}
      .card{max-width:420px;width:100%;background:#111827;border:1px solid #334155;border-radius:20px;padding:24px;box-shadow:0 20px 40px rgba(0,0,0,.35)}
      .badge{display:inline-block;padding:6px 10px;border-radius:999px;font-size:12px;font-weight:700;background:${payload.ok ? "#052e16" : "#450a0a"};color:${payload.ok ? "#86efac" : "#fca5a5"}}
      h1{font-size:20px;margin:16px 0 8px;color:#fff}
      p{font-size:14px;line-height:1.6;color:#cbd5e1;margin:0}
    </style>
  </head>
  <body>
    <div class="card">
      <span class="badge">${payload.ok ? "SUCCESS" : "FAILED"}</span>
      <h1>${payload.ok ? "TikTok Đã Kết Nối" : "TikTok Kết Nối Thất Bại"}</h1>
      <p>${safeMessage}</p>
    </div>
    <script>
      (function () {
        var payload = ${JSON.stringify(payload)};
        try {
          localStorage.setItem("tt_oauth_result", JSON.stringify(payload));
        } catch (e) {}
        try {
          if (window.opener && window.location.origin) {
            window.opener.postMessage({ type: "TIKTOK_OAUTH_RESULT", payload: payload }, window.location.origin);
          }
        } catch (e) {}
        setTimeout(function () { window.close(); }, 900);
      })();
    </script>
  </body>
</html>`;
  },

  // The campaign orchestrator holds a slot lock. The content claim also serializes direct requests.
  async submitPost(input: {
    cardId: string; companyCode: string; videoUrl: string; caption: string;
    privacyLevel: string; options: TikTokDirectPostOptions;
    integrationIds: Array<string | undefined>; userId?: string; slotId?: string;
  }) {
    const { cardId, companyCode, videoUrl, userId, slotId } = input;
    if (!companyCode || !videoUrl || (!slotId && !userId)) {
      throw Object.assign(new Error("Thiếu thông tin xác nhận đăng TikTok."), { statusCode: 400 });
    }
    const targets = [...new Set(input.integrationIds)];
    if (!targets.length || (slotId && targets.some(id => !id))) throw new Error("Hãy chọn tài khoản TikTok trước khi đăng.");
    const card = await MarketingContentModel.findOneAndUpdate({
      _id: cardId, companyCode, channel: "TikTok", videoUrl,
      status: { $nin: ["processing", "published"] }, publishedAt: null,
      ...(slotId ? { campaignSlotId: slotId } : { campaignSlotId: null, campaignId: null }),
    }, {
      $set: { status: "processing", tiktokWebhookUpdatedAt: new Date() },
      $unset: { publishError: 1, tiktokPublishId: 1 },
    }, { returnDocument: "after" }).lean();
    if (!card) throw Object.assign(new Error("Bài đã được gửi, video đã thay đổi hoặc cần đăng từ chi tiết chiến dịch."), { statusCode: 409 });

    const previous = card.tiktokDeliveries || [];
    const deliveries = targets.map(id => {
      const integrationId = id || "";
      const done = previous.find(item => item.integrationId === integrationId && item.status === "published");
      return done || { integrationId, userId: integrationId ? undefined : userId, status: "sending" };
    });
    const scope = { _id: cardId, companyCode, status: "processing" } as const;
    await MarketingContentModel.updateOne(scope, { $set: { tiktokDeliveries: deliveries } });
    for (const [index, target] of deliveries.entries()) {
      if (target.status === "published") continue;
      let result;
      try {
        result = await this.publishVideo(cardId, input.caption, videoUrl, input.privacyLevel,
          undefined, undefined, undefined, target.integrationId || undefined, companyCode, input.options, userId);
      } catch (error) {
        if ((error as { reconnect?: boolean })?.reconnect) {
          await notifyTikTokReconnect(companyCode, target.integrationId, userId).catch(error => {
            if (error?.code !== 11000) console.warn("[TikTok] Không thể tạo thông báo kết nối lại.");
          });
        }
        const message = error instanceof Error ? error.message : "Không thể đăng video TikTok.";
        await MarketingContentModel.updateOne(scope, { $set: {
          ["tiktokDeliveries." + index]: { ...target, status: "failed", error: message },
        } });
        continue;
      }
      const { publishId, postId, shareUrl, success } = result.data;
      await MarketingContentModel.updateOne(scope, { $set: {
        ["tiktokDeliveries." + index]: { ...target, status: success ? "published" : "processing", publishId, postId, shareUrl },
        tiktokPublishId: publishId, tiktokProvider: result.provider, tiktokWebhookUpdatedAt: new Date(),
      } });
    }
    const current = await MarketingContentModel.findOne({ _id: cardId, companyCode }).lean();
    if (!current) throw new Error("Không tìm thấy bài đăng TikTok.");
    const items = current.tiktokDeliveries || [];
    const failed = items.find(item => item.status === "failed");
    const waiting = items.some(item => item.status === "processing" || item.status === "sending");
    if (waiting) return { status: "pending", data: { success: false, publishId: current.tiktokPublishId } };
    if (failed) {
      await MarketingContentModel.updateOne(scope, { $set: { status: "failed", publishError: failed.error } });
      throw Object.assign(new Error(failed.error || "Đăng TikTok thất bại."), { statusCode: 422 });
    }
    if (!items.length) throw new Error("Chưa xác nhận được kết quả đăng TikTok.");
    const first = items[0];
    await MarketingContentModel.updateOne(scope, { $set: {
      status: "published", publishedAt: new Date(), tiktokPostId: first?.postId, tiktokShareUrl: first?.shareUrl,
    } });
    return { status: "success", data: { success: true, postId: first?.postId, shareUrl: first?.shareUrl } };
  },

  async publishVideo(
    cardId: string,
    caption: string,
    videoUrl: string,
    privacyLevel: string = "SELF_ONLY",
    accessToken?: string,
    username?: string,
    scheduledTime?: string,
    integrationId?: string,
    companyCode?: string,
    postOptions: TikTokDirectPostOptions = {},
    requestUserId?: string
  ) {
    void scheduledTime;

    const supportedPrivacyLevels = new Set([
      "PUBLIC_TO_EVERYONE",
      "MUTUAL_FOLLOW_FRIENDS",
      "FOLLOWER_OF_CREATOR",
      "SELF_ONLY",
    ]);
    const previewVideoDuration = Number(postOptions.videoDurationSeconds || 0);
    const hasCommercialDisclosure = Boolean(postOptions.brandContentToggle);
    const brandContent = hasCommercialDisclosure && Boolean(postOptions.brandContent);
    const brandOrganic = hasCommercialDisclosure && Boolean(postOptions.brandOrganic);

    if (postOptions.consentAccepted !== true) {
      throw new Error("Bạn phải xác nhận điều khoản TikTok trước khi đăng.");
    }
    if (!supportedPrivacyLevels.has(privacyLevel)) {
      throw new Error("Quyền riêng tư TikTok không hợp lệ.");
    }
    if (!Number.isFinite(previewVideoDuration) || previewVideoDuration <= 0) {
      throw new Error("Không đọc được thời lượng video để kiểm tra giới hạn TikTok.");
    }
    if (hasCommercialDisclosure && !brandContent && !brandOrganic) {
      throw new Error("Vui lòng chọn Your Brand, Branded Content hoặc cả hai trước khi đăng.");
    }
    if (brandContent && privacyLevel === "SELF_ONLY") {
      throw new Error("Branded Content không thể đăng ở chế độ Chỉ mình tôi.");
    }

    let userId: string | undefined = requestUserId;
    const card = cardId ? await MarketingContentModel.findById(cardId) : null;
    if (requestUserId) {
      if (!card) {
        throw new Error("Không tìm thấy nội dung TikTok cần đăng.");
      }
      if (companyCode && card.companyCode !== companyCode) {
        throw new Error("Bạn không có quyền đăng nội dung của doanh nghiệp khác.");
      }
      if (card.channel !== "TikTok") {
        throw new Error("Nội dung được chọn không thuộc kênh TikTok.");
      }
      if (!card.videoUrl || card.videoUrl !== videoUrl) {
        throw new Error("Video đã thay đổi. Vui lòng mở lại màn duyệt TikTok để kiểm tra preview.");
      }
    }
    if (!userId && card?.authorUid) {
      userId = card.authorUid;
    }

    const localMockIntegration = await findLocalMockTikTokIntegration(integrationId, companyCode);
    if (localMockIntegration) {
      const mockId = `local-mock-${Date.now().toString(36)}`;
      console.log(`[TikTok Service] Local mock published card ${cardId}.`);
      return {
        status: "success",
        message: "TikTok local mock published",
        provider: "tiktok_local_mock",
        data: {
          publishId: `local-mock-publish-${mockId}`,
          postId: mockId,
          shareUrl: `http://localhost:3000/mock-tiktok/${mockId}`,
          publishStatus: "PUBLISH_COMPLETE",
          success: true,
        },
      };
    }

    const credentials = await resolveDirectCredentials(integrationId, companyCode, accessToken, username, userId);
    const creatorInfo = await this.getPublishingInfo(credentials.accessToken);
    const availablePrivacy = creatorInfo.data.privacyLevelOptions || [];
    const maxDuration = Number(creatorInfo.data.maxVideoPostDurationSec || 0);

    if (!availablePrivacy.includes(privacyLevel)) {
      throw new Error("Quyền riêng tư đã chọn không còn khả dụng. Vui lòng mở lại màn đăng TikTok và chọn lại.");
    }

    const source = new URL(videoUrl);
    if (source.origin !== "https://res.cloudinary.com" || !/^\/[^/]+\/video\/upload\//.test(source.pathname) || source.username || source.password) {
      throw new Error("Hãy tải video TikTok lên hệ thống để xác minh thời lượng và đường dẫn video.");
    }
    const verifiedVideoDuration = await cloudinaryService.getVideoDurationSeconds(videoUrl);
    if (!Number.isFinite(verifiedVideoDuration) || verifiedVideoDuration <= 0) throw new Error("Không xác minh được thời lượng video TikTok.");
    if (verifiedVideoDuration > maxDuration) {
      throw new Error(`Video dài ${Math.ceil(verifiedVideoDuration)} giây, vượt giới hạn ${maxDuration} giây của tài khoản TikTok này.`);
    }

    const resolveDisableFlag = (allowed: boolean | undefined, disabledByCreator: boolean) =>
      disabledByCreator || (typeof allowed === "boolean" ? !allowed : false);

    console.log(
      `[TikTok Service -> Direct API] Publishing card ${cardId} for ${credentials.username || "unknown"} with privacy ${privacyLevel}`
    );

    const headers: Record<string, string> = {
      "Content-Type": "application/json; charset=UTF-8",
      Authorization: `Bearer ${credentials.accessToken}`,
    };

    const appBaseUrl = String(process.env.APP_URL || "").replace(/\/$/, "");
    if (!appBaseUrl) {
      throw new Error("APP_URL chưa được cấu hình để TikTok tải video từ domain đã xác minh.");
    }
    const sourceVideoUrl = getTikTokSourceVideoUrl(videoUrl, appBaseUrl);
    const parsedSourceUrl = new URL(sourceVideoUrl);
    if (process.env.NODE_ENV === "production" && parsedSourceUrl.protocol !== "https:") {
      throw new Error("TikTok Direct Post yêu cầu URL video HTTPS trên domain đã xác minh.");
    }

    const initPayload = {
      post_info: {
        title: caption || "",
        privacy_level: privacyLevel,
        disable_duet: resolveDisableFlag(postOptions.allowDuet, creatorInfo.data.duetDisabled),
        disable_comment: resolveDisableFlag(postOptions.allowComment, creatorInfo.data.commentDisabled),
        disable_stitch: resolveDisableFlag(postOptions.allowStitch, creatorInfo.data.stitchDisabled),
        video_cover_timestamp_ms: 1000,
        brand_content_toggle: brandContent,
        brand_organic_toggle: brandOrganic,
        is_aigc: Boolean(postOptions.isAigc),
      },
      source_info: {
        source: "PULL_FROM_URL",
        video_url: sourceVideoUrl,
      },
    };

    let publishId = "";

    try {
      const initResponse = await (globalThis as any).fetch(`${TIKTOK_API_BASE}/v2/post/publish/video/init/`, {
        method: "POST",
        headers,
        signal: AbortSignal.timeout(30000),
        body: JSON.stringify(initPayload),
      });

      const initText = await initResponse.text();
      let initData: any = {};
      try {
        initData = JSON.parse(initText);
      } catch {
        throw new Error(`TikTok API response is not JSON: ${initText.slice(0, 200)}`);
      }

      if (!initResponse.ok || initData.error?.code !== "ok") {
        const errCode = initData.error?.code || initResponse.status;
        const errMsg = initData.error?.message || "Unknown TikTok API error";
        throw postingError(String(errCode), errMsg);
      }

      publishId = String(initData.data?.publish_id || "").trim();
      if (!publishId) {
        throw new Error("TikTok API did not return publish_id.");
      }
    } catch (error: any) {
      if (error.reconnect !== undefined) throw error;
      throw new Error("Chưa xác nhận được TikTok đã nhận video. Kiểm tra tài khoản trước khi thử lại để tránh đăng trùng.");
    }

    return {
      status: "pending",
      message: "Video dang duoc TikTok xu ly. Hay doi webhook callback hoac kiem tra lai sau.",
      provider: "tiktok_direct",
      data: {
        publishId,
        shareUrl: "",
        postId: "",
        publishStatus: "PROCESSING",
        success: false,
      },
    };
  },

  async registerPublishTracking(cardId: string, result: any) {
    const provider = String(result?.provider || "").trim();
    const data = result?.data || {};
    const publishId = String(data?.publishId || "").trim();
    const postId = String(data?.postId || "").trim();
    const shareUrl = String(data?.shareUrl || "").trim();
    const publishStatus = String(data?.publishStatus || result?.status || "").trim();

    if (!cardId) return;

    await savePublishTracking(cardId, {
      publishId,
      provider,
      status: publishStatus,
      shareUrl,
      postId,
    });
  },

  /**
   * Reconciles Direct Post requests that are still being processed by TikTok.
   * Webhooks remain the primary source of truth; this is only a bounded
   * fallback for late or missed provider callbacks. Final states deliberately
   * flow through processWebhook so cards, campaign slots and statistics stay
   * in one idempotent state transition path.
   */
  async reconcilePendingPublishes(options?: { limit?: number }) {
    const limit = Math.max(1, Math.min(Number(options?.limit || 10), 25));
    const pendingContents = await MarketingContentModel.find({
      channel: "TikTok",
      status: "processing",
      tiktokPublishId: { $exists: true, $ne: "" },
    })
      .select("_id companyCode authorUid integrationId tiktokPublishId tiktokDeliveries tiktokWebhookUpdatedAt")
      .sort({ tiktokWebhookUpdatedAt: 1, _id: 1 })
      .limit(limit)
      .lean();

    const results: Array<Record<string, unknown>> = [];
    for (const content of pendingContents) {
      const cardId = String(content._id);
      const pending = content.tiktokDeliveries?.length
        ? content.tiktokDeliveries.filter(item => item.status === "processing" && item.publishId)
        : [{ integrationId: String(content.integrationId || ""), userId: content.authorUid, publishId: content.tiktokPublishId }];
      await MarketingContentModel.updateOne({ _id: content._id, status: "processing" }, {
        $set: { tiktokWebhookUpdatedAt: new Date() },
      });
      for (const delivery of pending) {
        const publishId = String(delivery.publishId);
        try {
          const credentials = await resolveDirectCredentials(
            delivery.integrationId || undefined, content.companyCode, undefined, undefined, delivery.userId
          );
          const response = await (globalThis as any).fetch(`${TIKTOK_API_BASE}/v2/post/publish/status/fetch/`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json; charset=UTF-8",
              Authorization: `Bearer ${credentials.accessToken}`,
            },
            signal: AbortSignal.timeout(10000),
            body: JSON.stringify({ publish_id: publishId }),
          });
          const responseText = await response.text();
          let data: any = {};
          try {
            data = JSON.parse(responseText);
          } catch {
            throw new Error("TikTok status response is not JSON.");
          }

          if (!response.ok || data.error?.code !== "ok") {
            const code = String(data.error?.code || response.status);
            const message = String(data.error?.message || "Unknown TikTok API error");
            throw new Error(`TikTok status fetch failed [${code}]: ${translateTikTokError(message, code)}`);
          }

          const providerStatus = String(data.data?.status || "PROCESSING").trim().toUpperCase();
          const postId = String(data.data?.publicaly_available_post_id?.[0] || "").trim();
          const shareUrl = postId && credentials.username
            ? `https://www.tiktok.com/@${credentials.username}/video/${postId}`
            : "";

          if (providerStatus === "PUBLISH_COMPLETE") {
            await this.processWebhook({
              event: "post.publish.complete",
              content: JSON.stringify({
                publish_id: publishId,
                publicaly_available_post_id: postId ? [postId] : [],
                share_url: shareUrl,
                status: providerStatus,
              }),
            });
            results.push({ cardId, publishId, status: "published", providerStatus, postId, shareUrl });
            continue;
          }

          if (providerStatus === "FAILED") {
            const failReason = String(data.data?.fail_reason || "TikTok rejected the video.");
            await this.processWebhook({
              event: "post.publish.failed",
              content: JSON.stringify({
                publish_id: publishId,
                fail_reason: failReason,
                status: providerStatus,
              }),
            });
            results.push({ cardId, publishId, status: "failed", providerStatus, error: failReason });
            continue;
          }

          results.push({ cardId, publishId, status: "processing", providerStatus });
        } catch (error: any) {
          results.push({
            cardId,
            publishId,
            status: "error",
            error: error instanceof Error ? error.message : String(error),
          });
        }
      }
    }

    return {
      checked: pendingContents.length,
      published: results.filter((result) => result.status === "published").length,
      failed: results.filter((result) => result.status === "failed").length,
      processing: results.filter((result) => result.status === "processing").length,
      errors: results.filter((result) => result.status === "error").length,
      results,
    };
  },

  async processWebhook(payload: any) {
    const parsed = extractTikTokWebhookIdentifiers(payload);
    const normalizedEvent = parsed.eventType.toLowerCase();

    if (normalizedEvent === "im_receive_msg" || normalizedEvent === "receive_message" || normalizedEvent === "message") {
      const { tiktokMessengerService } = await import("../../message/service/tiktok-messenger.service");
      await tiktokMessengerService.handleWebhookEvent(payload);
      return { status: "success", type: "message", matchedCardId: null };
    }
    if (!parsed.cardId && !parsed.publishId && !parsed.postId) {
      return { status: "ignored", reason: "missing_publish_identifiers" };
    }

    const matchedCard = await MarketingContentModel.findOne({
      channel: "TikTok",
      ...(parsed.cardId ? { _id: parsed.cardId } : {}),
      ...(parsed.publishId
        ? { $or: [{ tiktokPublishId: parsed.publishId }, { "tiktokDeliveries.publishId": parsed.publishId }] }
        : parsed.postId ? { tiktokPostId: parsed.postId } : {}),
    });

    if (!matchedCard) {
      return {
        status: "ignored",
        type: "publish",
        reason: "card_not_found",
        publishId: parsed.publishId,
        postId: parsed.postId,
      };
    }

    let mappedStatus = mapWebhookStatusToCardStatus(parsed.status || parsed.eventType);
    const tracked = Boolean(matchedCard.tiktokDeliveries?.length);
    if (tracked) {
      if (!parsed.publishId || !matchedCard.tiktokDeliveries?.some(entry => entry.publishId === parsed.publishId)) {
        return { status: "ignored", reason: "stale_publish_id" };
      }
      if (mappedStatus !== "published" && mappedStatus !== "failed") {
        return { status: "ignored", reason: "not_terminal" };
      }
      const changes: Record<string, unknown> = { "tiktokDeliveries.$.status": mappedStatus };
      if (parsed.postId) changes["tiktokDeliveries.$.postId"] = parsed.postId;
      if (parsed.shareUrl) changes["tiktokDeliveries.$.shareUrl"] = parsed.shareUrl;
      if (mappedStatus === "failed") changes["tiktokDeliveries.$.error"] = parsed.messageText || "TikTok đã từ chối video.";
      const updated = await MarketingContentModel.findOneAndUpdate({
        _id: matchedCard._id, companyCode: matchedCard.companyCode,
        tiktokDeliveries: { $elemMatch: { publishId: parsed.publishId,
          status: { $in: mappedStatus === "published" ? ["processing", "published"] : ["processing"] } } },
      }, { $set: changes }, { returnDocument: "after" }).lean();
      const items = updated?.tiktokDeliveries;
      if (!items?.length) return { status: "ignored", reason: "stale_delivery" };
      if (items.some(entry => entry.status === "processing" || entry.status === "sending")) {
        return { status: "processing", type: "publish" };
      }
      const failure = items.find(entry => entry.status === "failed");
      mappedStatus = failure ? "failed" : "published";
      parsed.messageText = failure?.error || parsed.messageText;
      const first = items.find(entry => entry.status === "published");
      parsed.postId = first?.postId || "";
      parsed.shareUrl = first?.shareUrl || "";
    }
    const cardScope = { _id: matchedCard._id, companyCode: matchedCard.companyCode,
      ...(tracked ? { "tiktokDeliveries.publishId": parsed.publishId } : {}) };
    const updateData: Record<string, any> = {
      tiktokLastWebhookEvent: parsed.eventType,
      tiktokWebhookUpdatedAt: new Date(),
    };

    if (mappedStatus === "failed") updateData.publishError = parsed.messageText || "TikTok đã từ chối video.";
    if (parsed.publishId) updateData.tiktokPublishId = parsed.publishId;
    if (parsed.postId) updateData.tiktokPostId = parsed.postId;
    if (parsed.shareUrl) updateData.tiktokShareUrl = parsed.shareUrl;
    if (mappedStatus) updateData.status = mappedStatus;
    let didTransitionCard = false;
    if (mappedStatus === "published") {
      const transitionedCard = await MarketingContentModel.findOneAndUpdate(
        { ...cardScope, status: { $ne: "published" } },
        { $set: { ...updateData, publishedAt: new Date() } },
        { returnDocument: "after" }
      ).lean();
      didTransitionCard = Boolean(transitionedCard);
      if (didTransitionCard) {
        updateData.publishedAt = new Date();
      } else {
        delete updateData.status;
        delete updateData.publishedAt;
      }
    } else if (mappedStatus === "failed") {
      const transitionedCard = await MarketingContentModel.findOneAndUpdate(
        { ...cardScope, status: { $nin: ["published", "failed"] } },
        { $set: updateData },
        { returnDocument: "after" }
      ).lean();
      didTransitionCard = Boolean(transitionedCard);
      if (!didTransitionCard) delete updateData.status;
    } else if (mappedStatus === "processing" && ["published", "failed"].includes(matchedCard.status)) {
      // A delayed non-final provider event must not reopen a terminal card.
      delete updateData.status;
    }

    if (mappedStatus === "published" && didTransitionCard) {
      updateData.publishedAt = new Date();
      // Gửi thông báo tự động tới Telegram với link video TikTok từ webhook callback
      const telegramChatId = process.env.TELEGRAM_CHAT_ID;
      const shareUrl = parsed.shareUrl || matchedCard.tiktokShareUrl;
      if (telegramChatId && shareUrl) {
        const message = [
          "📢 <b>ĐÃ ĐĂNG VIDEO LÊN TIKTOK (WEBHOOK)!</b> 📢",
          "=============================",
          `📝 <b>Tiêu đề:</b> ${matchedCard.title || "Không có tiêu đề"}`,
          `🔗 <b>Đường dẫn video:</b>`,
          `<a href="${shareUrl}">${shareUrl}</a>`,
          "=============================",
        ].join("\n");
        telegramService.sendMessage(telegramChatId, message).catch((err) => {
          console.error("[Telegram Bot] Lỗi gửi thông báo đăng bài TikTok webhook:", err);
        });
      }
    }

    delete updateData.status;
    delete updateData.publishedAt;
    delete updateData.publishError;
    const updatedCard = await MarketingContentModel.findOneAndUpdate(
      cardScope,
      { $set: updateData },
      { returnDocument: "after" }
    ).lean();

    // A provider webhook is the source of truth for an asynchronous Direct
    // Post. Complete the campaign slot as well as the content card so the
    // calendar, campaign stats, and retry state do not remain stuck at
    // `publishing`.
    const campaignSlot = await MarketingCampaignSlotModel.findOne({
      marketingContentId: matchedCard._id,
      companyCode: matchedCard.companyCode,
    });
    const terminalCardStatusMatches =
      (mappedStatus === "published" && updatedCard?.status === "published") ||
      (mappedStatus === "failed" && updatedCard?.status === "failed");
    if (campaignSlot && terminalCardStatusMatches) {
      const previousStatus = campaignSlot.status;
      let transitionedSlot = null;
      if (mappedStatus === "published" && previousStatus !== "published") {
        const publishedPostId = parsed.postId || campaignSlot.publishedPostId || "";
        const publishedUrl = parsed.shareUrl || updatedCard?.tiktokShareUrl || campaignSlot.publishedUrl || "";
        transitionedSlot = await MarketingCampaignSlotModel.findOneAndUpdate(
          { _id: campaignSlot._id, status: previousStatus },
          {
            $set: {
              status: "published",
              publishedPostId,
              publishedUrl,
              lockId: null,
              lockedAt: null,
              lockExpiresAt: null,
              lastError: null,
            },
            $push: {
              transitions: {
                from: previousStatus,
                to: "published",
                reason: "TikTok publish completion webhook",
                at: new Date(),
              },
            },
          },
          { returnDocument: "after" }
        );
      } else if (mappedStatus === "failed" && previousStatus === "publishing") {
        transitionedSlot = await MarketingCampaignSlotModel.findOneAndUpdate(
          { _id: campaignSlot._id, status: previousStatus },
          {
            $set: {
              status: "needs_attention",
              lockId: null,
              lockedAt: null,
              lockExpiresAt: null,
              lastError: {
                type: "provider",
                message: parsed.messageText || "TikTok báo lỗi khi xử lý video.",
                occurredAt: new Date(),
              },
            },
            $push: {
              transitions: {
                from: previousStatus,
                to: "needs_attention",
                reason: "TikTok publish failure webhook",
                at: new Date(),
              },
            },
          },
          { returnDocument: "after" }
        );
      }

      if (transitionedSlot && (mappedStatus === "published" || mappedStatus === "failed")) {
        try {
          const { marketingCampaignService } = await import("../../campaign/service/marketing-campaign.service.ts");
          await marketingCampaignService.syncCampaignStatusAndStats(transitionedSlot.campaignId);
          broadcastEvent("campaign:slot-update", { companyCode: matchedCard.companyCode, campaignId: String(transitionedSlot.campaignId), slotId: String(transitionedSlot._id), status: transitionedSlot.status });
        } catch (error) {
          console.error("[TikTok Webhook] Campaign status sync failed:", error);
        }
      }
    }

    broadcastEvent("tiktok_post_updated", {
      companyCode: matchedCard.companyCode,
      cardId: String(matchedCard._id),
      publishId: parsed.publishId,
      postId: parsed.postId,
      status: mappedStatus || parsed.status || "updated",
      shareUrl: parsed.shareUrl,
      eventType: parsed.eventType,
      card: updatedCard,
    });

    return {
      status: "success",
      type: "publish",
      cardId: String(matchedCard._id),
      eventType: parsed.eventType,
      publishStatus: parsed.status,
    };
  },

  // Login Kit profiles do not include Direct Post permissions.
  async getPublishingInfo(accessToken: string) {
    if (!accessToken) throw new Error("Vui lòng kết nối lại tài khoản TikTok.");
    const response = await fetch(`${TIKTOK_API_BASE}/v2/post/publish/creator_info/query/`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json; charset=UTF-8",
      },
      signal: AbortSignal.timeout(15000),
      body: "{}",
    });
    const result = await response.json().catch(() => null);
    const code = result?.error?.code;
    if (!response.ok || code !== "ok") {
      throw postingError(code, result?.error?.message || "Không thể lấy quyền đăng từ TikTok. Vui lòng thử lại.");
    }
    const info = result.data;
    const duration = Number(info?.max_video_post_duration_sec);
    const options: string[] = Array.isArray(info?.privacy_level_options)
      ? info.privacy_level_options.filter((option: unknown) => typeof option === "string" &&
          ["PUBLIC_TO_EVERYONE", "MUTUAL_FOLLOW_FRIENDS", "FOLLOWER_OF_CREATOR", "SELF_ONLY"].includes(option))
      : [];
    if (!info?.creator_nickname || !Number.isFinite(duration) || duration <= 0 || !options.length) {
      throw new Error("TikTok chưa trả đủ thông tin tài khoản, quyền riêng tư hoặc thời lượng video. Vui lòng thử lại.");
    }
    return {
      status: "success",
      data: {
        creatorNickname: info.creator_nickname,
        creatorUsername: info.creator_username || "",
        creatorAvatarUrl: info.creator_avatar_url || "",
        privacyLevelOptions: options,
        maxVideoPostDurationSec: duration,
        commentDisabled: info.comment_disabled !== false,
        duetDisabled: info.duet_disabled !== false,
        stitchDisabled: info.stitch_disabled !== false,
      },
    };
  },

  async getCreatorInfo(accessToken: string) {
    if (!accessToken) {
      throw new Error("TikTok access token is required.");
    }

    try {
      const fields = new URLSearchParams({ fields: "open_id,display_name,avatar_url" });
      const response = await (globalThis as any).fetch(`${TIKTOK_API_BASE}/v2/user/info/?${fields.toString()}`, {
        method: "GET",
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      const text = await response.text();
      let result: any = {};
      try {
        result = JSON.parse(text);
      } catch {
        throw new Error(`TikTok API response is not JSON: ${text.slice(0, 200)}`);
      }

      const user = result.data?.user;
      if (!response.ok || result.error?.code !== "ok" || !user?.open_id) {
        const errorCode = result.error?.code || response.status;
        const errorMessage = result.error?.message || "Unknown TikTok API error";
        throw new Error(`Could not retrieve TikTok profile [${errorCode}]: ${errorMessage}`);
      }

      return {
        status: "success",
        message: "TikTok profile retrieved successfully",
        data: {
          creatorAvatarUrl: user.avatar_url || "",
          creatorNickname: user.display_name || "",
          creatorUsername: user.open_id,
          privacyLevelOptions: [],
          commentDisabled: false,
          duetDisabled: false,
          stitchDisabled: false,
          maxVideoPostDurationSec: 0,
        },
      };
    } catch (error: any) {
      console.error("[tiktokService.getCreatorInfo] Error:", error);
      throw new Error(`Could not retrieve TikTok profile: ${error.message}`);
    }
  },
  async getCreatorInfoForIntegration(params: {
    integrationId?: string;
    companyCode?: string;
    userId?: string;
  }) {
    const localMockIntegration = await findLocalMockTikTokIntegration(params.integrationId, params.companyCode);
    if (localMockIntegration) {
      return getLocalMockCreatorInfo(localMockIntegration.username || "mock_local_tiktok");
    }

    const credentials = await resolveDirectCredentials(
      params.integrationId,
      params.companyCode,
      undefined,
      undefined,
      params.userId
    );
    return this.getPublishingInfo(credentials.accessToken);
  },

  async validateToken(username: string, accessToken: string) {
    if (!accessToken) {
      throw new Error("Thieu access token TikTok de xac thuc.");
    }

    try {
      console.log(`[TikTok Service] Validating direct TikTok token for "${username || "unknown"}"...`);
      const creatorInfo = await this.getCreatorInfo(accessToken);

      return {
        status: "success",
        message: "Xac thuc Access Token TikTok thanh cong",
        valid: true,
        provider: "tiktok_direct",
        displayName: creatorInfo.data.creatorNickname || creatorInfo.data.creatorUsername || username || "TikTok User",
        avatarUrl: creatorInfo.data.creatorAvatarUrl || "",
        privacyLevelOptions: creatorInfo.data.privacyLevelOptions,
      };
    } catch (error: any) {
      console.error("[tiktokService.validateToken] Error:", error);
      throw new Error(`Xac thuc token TikTok that bai: ${error.message}`);
    }
  },
  refreshCompanyTikTokToken,
  refreshUserTikTokToken,
};
