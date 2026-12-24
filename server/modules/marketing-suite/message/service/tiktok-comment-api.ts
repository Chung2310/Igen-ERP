export type CommentAccount = { companyCode: string; username: string; businessId: string; accessToken: string };

export function commentAccounts(): CommentAccount[] {
  const raw: unknown = JSON.parse(process.env.TIKTOK_COMMENT_ACCOUNTS || "[]");
  if (!Array.isArray(raw) || raw.some(item => !item ||
    [item.companyCode, item.username, item.businessId, item.accessToken].some(v => typeof v !== "string" || !v.trim() || v !== v.trim()))
    || new Set(raw.map(a => a.businessId)).size !== raw.length
    || new Set(raw.map(a => JSON.stringify([a.companyCode, a.username]))).size !== raw.length) {
    throw new Error("Invalid TikTok comment accounts");
  }
  return raw;
}

type Video = {item_id: string; caption?: string};
type Comment = {
  comment_id: string; video_id?: string; create_time: string; text: string; owner: boolean;
  username?: string; display_name?: string; status?: string; parent_comment_id?: string;
  replies?: number; reply_list?: {owner: boolean; text: string}[];
};

export class TikTokRejected extends Error {}

async function request<T>(account: CommentAccount, path: string, fields: Record<string, string>, post = false): Promise<T> {
  const url = new URL("https://business-api.tiktok.com/open_api/v1.3/business/" + path + "/");
  const data = { business_id: account.businessId, ...fields };
  if (!post) url.search = new URLSearchParams(data).toString();
  const response = await fetch(url, {
    method: post ? "POST" : "GET",
    headers: { "Access-Token": account.accessToken, "Content-Type": "application/json" },
    body: post ? JSON.stringify(data) : undefined,
    redirect: "error", signal: AbortSignal.timeout(12000),
  });
  const result = await response.json() as {code?: number; data?: T};
  if (response.status < 500 && typeof result.code === "number" && result.code !== 0) throw new TikTokRejected();
  if (!response.ok || result.code !== 0 || !result.data) throw new Error("TikTok response unavailable");
  return result.data;
}

export async function videoCaption(account: CommentAccount, videoId: string) {
  const result = await request<{videos: Video[]}>(account, "video/list", {
    fields: JSON.stringify(["item_id", "caption"]), filters: JSON.stringify({ video_ids: [videoId] }),
  });
  return result.videos.find(video => video.item_id === videoId)?.caption || "";
}

export async function videoComments(account: CommentAccount, videoId: string, commentId: string) {
  const result = await request<{comments: Comment[]}>(account, "comment/list", {
    video_id: videoId, status: "PUBLIC", include_replies: "true",
    comment_ids: JSON.stringify([commentId]),
  });
  if (!Array.isArray(result.comments)) throw new Error("Invalid comment list");
  return result.comments.filter(c => typeof c.comment_id === "string" && c.comment_id &&
    c.comment_id === commentId && (!c.video_id || c.video_id === videoId) &&
    (!c.parent_comment_id || c.parent_comment_id === "0") && c.owner === false &&
    (!c.status || c.status === "PUBLIC") && typeof c.text === "string" && c.text.trim() &&
    Number(c.create_time) > 0 && Number(c.create_time) <= Date.now() / 1000 + 60);
}

export async function publishComment(account: CommentAccount, videoId: string, commentId: string, text: string) {
  const data = await request<{comment_id?: string}>(account, "comment/reply/create", {
    video_id: videoId, comment_id: commentId, text,
  }, true);
  if (!data.comment_id) throw new Error("Missing TikTok reply ID");
  return data.comment_id;
}
