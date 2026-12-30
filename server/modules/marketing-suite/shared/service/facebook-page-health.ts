import { recover } from "./facebook-token";
import { SocialIntegrationModel } from "../model/social-integration.model";
import type { ISocialIntegration } from "../interface/social-integration.interface";

type Page = Pick<ISocialIntegration, "companyCode" | "displayName" | "createdBy" | "username" | "connectedAt" | "accessToken" | "fbAppId" | "appSecret" | "facebookPublishHealth" | "facebookCheckedAt" | "facebookRevision"> & { _id: unknown };
type Health = "valid" | "reconnect" | "unverified";
const graph = "https://graph.facebook.com/v25.0/";
const reconnect = "Cần kết nối lại Facebook";

export function hasFacebookPermissionError(text: string) {
  const plain = text.replaceAll('\\"', '"');
  return /"code"\s*:\s*(190|102|200|10)\b/.test(plain) && /OAuthException|FacebookApiException/.test(plain);
}

export function facebookPermissionError(pageId: string) {
  return Object.assign(new Error(reconnect + (pageId ? " cho Page " + pageId : "") + ". Hãy đăng nhập lại Facebook và cấp quyền đăng bài cho Trang này."), {
    code: "FACEBOOK_RECONNECT", statusCode: 409,
  });
}

function unavailable() {
  return Object.assign(new Error("Chưa xác minh được quyền đăng Facebook. Hãy thử lại sau hoặc kiểm tra cấu hình ứng dụng Facebook."), {
    code: "FACEBOOK_CHECK_UNAVAILABLE", statusCode: 503,
  });
}

async function request(path: string, bearer: string, pageId?: string) {
  const response = await fetch(graph + path, {
    headers: { Authorization: "Bearer " + bearer },
    signal: AbortSignal.timeout(8000),
    redirect: "error",
  });
  const body = await response.json();
  if (!response.ok || body.error) {
    if (pageId && response.status < 500 && response.status !== 429 &&
        !body.error?.is_transient && [10, 102, 190, 200].includes(body.error?.code)) {
      throw facebookPermissionError(pageId);
    }
    throw unavailable();
  }
  return body;
}

export async function verifyPageIdentity(pageId: string, token: string) {
  if (!token || !pageId) throw facebookPermissionError(pageId);
  try {
    const me = await request("me?fields=id,name", token, pageId);
    if (!me.id) throw unavailable();
    if (String(me.id) !== pageId) throw facebookPermissionError(pageId);
    return String(me.name || "Facebook Page");
  } catch (error) {
    if ((error as { code?: string })?.code === "FACEBOOK_RECONNECT") throw error;
    throw unavailable();
  }
}

export async function inspectPage(pageId: string, token: string, page?: Pick<Page, "fbAppId" | "appSecret">): Promise<Health> {
  try {
    await verifyPageIdentity(pageId, token);
    const appId = page?.fbAppId || process.env.FB_APP_ID;
    const secret = page?.appSecret || (appId === process.env.FB_APP_ID && process.env.FB_APP_SECRET);
    if (!appId || !secret) return "unverified";
    // debug_token authenticates the app. An app credential error says nothing about the Page.
    const { data } = await request("debug_token?input_token=" + encodeURIComponent(token), appId + "|" + secret);
    if (data?.is_valid === false) return "reconnect";
    if (!data?.is_valid || !Array.isArray(data.scopes) || String(data.app_id) !== appId) return "unverified";
    if (data.profile_id && String(data.profile_id) !== pageId) return "reconnect";
    if ([data.expires_at, data.data_access_expires_at].some(exp => exp > 0 && exp * 1000 <= Date.now())) return "reconnect";
    for (const scope of ["pages_read_engagement", "pages_manage_posts"]) {
      if (!data.scopes.includes(scope)) return "reconnect";
      const targets = data.granular_scopes?.find((entry: { scope: string }) => entry.scope === scope)?.target_ids;
      if (Array.isArray(targets) && !targets.map(String).includes(pageId)) return "reconnect";
    }
    return "valid";
  } catch (error) {
    return (error as { code?: string })?.code === "FACEBOOK_RECONNECT" ? "reconnect" : "unverified";
  }
}

async function notifyReconnect(page: Page) {
  const { UserModel } = await import("../../../../model/user.model");
  const { notificationService } = await import("../../../../service/notification.service");
  const scope = { companyCode: page.companyCode, disabledAt: null, isActive: { $ne: false } };
  const owner = page.createdBy || "";
  const filter = /^[a-f\d]{24}$/i.test(owner) ? { _id: owner } : { email: owner.toLowerCase() };
  const recipient = (owner && owner !== "system" && await UserModel.findOne({ ...scope, ...filter }).select("_id").lean())
    || await UserModel.findOne({ ...scope, role: { $in: ["admin", "superadmin"] } }).select("_id").lean();
  if (!recipient) return;
  await notificationService.createNotification({
    companyCode: page.companyCode,
    recipientUid: String(recipient._id),
    type: "he-thong",
    title: "Cần đăng nhập lại Facebook",
    body: "Quyền đăng bài trên Fanpage “" + (page.displayName || page.username) + "” đã hết hạn hoặc không còn hợp lệ. Vào Tích hợp Marketing, đăng nhập lại Facebook và cấp quyền cho Trang này.",
    action: { tab: "TÍCH HỢP MARKETING" },
    idempotencyKey: "facebook-reconnect:" + page._id + ":" + (page.connectedAt?.getTime() ?? 0),
  });
}

async function check(page: Page) {
  const pageId = page.username || "";
  let token = page.accessToken || "";
  let health = await inspectPage(pageId, token, page);
  if (health === "reconnect" && page.facebookRevision && pageId && token) {
    const replacement = await recover(pageId, token);
    if (replacement) {
      const current = await SocialIntegrationModel.findOne({
        _id: page._id, companyCode: page.companyCode, platform: "Facebook", username: pageId, isConnected: true,
      }).lean();
      if (!current || current.accessToken !== replacement) throw unavailable();
      page = current;
      token = replacement;
      health = await inspectPage(pageId, token, page);
    }
  }
  return { health: await saveHealth(page, health), token };
}

async function saveHealth(page: Page, health: Health) {
  // Ignore a late result if the Page was reconnected or checked again in the meantime.
  const result = await SocialIntegrationModel.updateOne({
    _id: page._id, companyCode: page.companyCode, platform: "Facebook", isConnected: true,
    username: page.username, connectedAt: page.connectedAt ?? null, facebookCheckedAt: page.facebookCheckedAt ?? null, facebookRevision: page.facebookRevision ?? null,
  }, { $set: {
    facebookCheckedAt: new Date(),
    ...(health === "valid" ? { facebookReconnectRequired: false } : {}),
    facebookPublishHealth: health === "unverified" && page.facebookPublishHealth === "reconnect" ? "reconnect" : health,
  } });
  if (!result.matchedCount) {
    const current = await SocialIntegrationModel.exists({
      _id: page._id, username: page.username, companyCode: page.companyCode, platform: "Facebook",
      isConnected: true, connectedAt: page.connectedAt ?? null, facebookRevision: page.facebookRevision ?? null,
    });
    if (!current) return "unverified";
  } else if (health === "reconnect" && page.facebookPublishHealth !== "reconnect") {
    await notifyReconnect(page).catch(error => {
      if (error?.code !== 11000) console.warn("[Facebook] Không thể tạo thông báo đăng nhập lại.");
    });
  }
  return health;
}

export async function reportFacebookRejection(companyCode: string, pageId: string, token: string) {
  const page = await SocialIntegrationModel.findOne({ companyCode, platform: "Facebook", username: pageId, isConnected: true }).lean();
  if (page && page.accessToken === token) await saveHealth(page, "reconnect");
}

export async function requireFacebookPage(companyCode: string, pageId: string, token: string) {
  if (!pageId || !token) throw facebookPermissionError(pageId);
  const page = await SocialIntegrationModel.findOne({ companyCode, platform: "Facebook", username: pageId }).lean();
  if (page && (!page.isConnected || page.accessToken !== token)) throw unavailable();
  const result = page ? await check(page) : { health: await inspectPage(pageId, token), token };
  const { health } = result;
  if (health === "reconnect") throw facebookPermissionError(pageId);
  if (health !== "valid") throw unavailable();
  return result.token;
}

let checking = false;
export async function checkDueFacebookPages() {
  if (checking) return;
  checking = true;
  try {
    const pages = await SocialIntegrationModel.find({
      platform: "Facebook", isConnected: true, isMock: { $ne: true }, username: { $gt: "" },
      $or: [{ facebookCheckedAt: null }, { facebookCheckedAt: { $lte: new Date(Date.now() - 6 * 3600000) } }],
    }).sort({ facebookCheckedAt: 1 }).limit(10).lean();
    await Promise.all(pages.map(check));
  } finally {
    checking = false;
  }
}
