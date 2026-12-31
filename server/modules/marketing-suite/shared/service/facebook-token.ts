import { randomUUID, createHash } from "node:crypto";
import { SocialIntegrationModel } from "../model/social-integration.model";

const graph = "https://graph.facebook.com/v25.0/";
const active = { platform: "Facebook" as const, isConnected: true, isMock: { $ne: true } };
const pending = new Map<string, Promise<string | null>>();

async function rejectedToken(response: Response) {
  if (![400, 401, 403].includes(response.status)) return false;
  const data = await response.clone().json().catch(() => null);
  return [190, 102].includes(Number(data?.error?.code)) && !data?.error?.is_transient;
}

function readGraph(path: string, token: string) {
  return fetch(graph + path, {
    headers: { Authorization: "Bearer " + token }, redirect: "error", signal: AbortSignal.timeout(8000),
  });
}

async function replaceRejectedToken(pageId: string, rejected: string) {
  // Only the exact active connection that sent this token may use the grant.
  const account = await SocialIntegrationModel.findOne({ ...active, username: pageId })
    .select("+facebookUserToken").lean();
  if (!account || account.accessToken !== rejected) return null;
  const filter = {
    ...active, _id: account._id, companyCode: account.companyCode, username: pageId,
    facebookRevision: account.facebookRevision ?? null,
  };
  async function reconnect() {
    await SocialIntegrationModel.updateOne(filter, { $set: { facebookReconnectRequired: true } });
    return null;
  }
  if (!account.facebookUserToken || !account.facebookUserId ||
      (account.facebookUserExpiresAt && account.facebookUserExpiresAt.getTime() <= Date.now())) return reconnect();

  const response = await readGraph(encodeURIComponent(pageId) + "?fields=id,access_token", account.facebookUserToken);
  const result = await response.json().catch(() => null);
  if (!response.ok) {
    if (response.status < 500 && response.status !== 429 && !result?.error?.is_transient &&
        [10, 100, 102, 190, 200].includes(Number(result?.error?.code))) return reconnect();
    return null;
  }
  const token = result?.access_token;
  if (String(result?.id) !== pageId || typeof token !== "string" || !token || token === rejected) return reconnect();
  const check = await readGraph("me?fields=id", token);
  if (await rejectedToken(check)) return reconnect();
  if (!check.ok || String((await check.json())?.id) !== pageId) return null;
  const saved = await SocialIntegrationModel.updateOne(filter, { $set: {
    accessToken: token, facebookRevision: randomUUID(), facebookCheckedAt: null, facebookReconnectRequired: false,
  } });
  return saved.modifiedCount === 1 ? token : null;
}

export function recover(pageId: string, rejected: string) {
  const key = pageId + ":" + createHash("sha256").update(rejected).digest("hex");
  const existing = pending.get(key);
  if (existing) return existing;
  const work = replaceRejectedToken(pageId, rejected).catch(() => {
    console.warn("[Facebook] Không thể kiểm tra lại kết nối Fanpage", pageId);
    return null;
  }).finally(() => pending.delete(key));
  pending.set(key, work);
  return work;
}

// Retry only explicit Graph authentication rejections. A timeout may mean delivery succeeded.
export function pageRequest(pageId: string, token: string, send: (url: string, init: RequestInit) => Promise<Response> = fetch,
  beforeRetry?: () => Promise<unknown>) {
  let current = token;
  return async (url: string, init: RequestInit = {}) => {
    if (current !== token) {
      const next = new URL(url);
      if (next.origin === "https://graph.facebook.com" && next.searchParams.get("access_token") === token) {
        next.searchParams.set("access_token", current);
        url = next.href;
      }
    }
    const response = await send(url, init);
    if (!pageId || !token || init.signal?.aborted || !await rejectedToken(response)) return response;
    const target = new URL(url);
    if (target.origin !== "https://graph.facebook.com" || target.searchParams.get("access_token") !== current) return response;
    const replacement = await recover(pageId, current);
    if (!replacement || init.signal?.aborted) return response;
    current = replacement;
    target.searchParams.set("access_token", replacement);
    await beforeRetry?.();
    return send(target.href, init);
  };
}
