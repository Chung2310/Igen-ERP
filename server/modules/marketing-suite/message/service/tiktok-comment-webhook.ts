import { createHash } from "node:crypto";
import { TikTokCommentSync } from "../model/tiktok-comment.model";
import { commentAccounts, type CommentAccount } from "./tiktok-comment-api";
import { enqueueTikTokComment } from "./messenger-background-jobs";

const actions = ["insert", "delete", "set_to_hidden", "set_to_friends_only", "set_to_public"] as const;
export type CommentEvent = {
  account: string; videoId: string; commentId: string; action: typeof actions[number]; timestamp: number;
};

export function accountKey(a: CommentAccount) {
  return createHash("sha256").update(JSON.stringify([a.companyCode, a.username, a.businessId])).digest("hex");
}

// Keep the first deployment boundary across restarts and independent API/worker processes.
const startedAt = new Date(Date.now() - process.uptime() * 1000);
export async function commentStart(account: string) {
  const state = await TikTokCommentSync.findOneAndUpdate({ _id: account },
    [{ $set: { startedAt: { $ifNull: ["$startedAt", startedAt] } } }],
    { upsert: true, updatePipeline: true, returnDocument: "after" }).lean();
  return state!.startedAt!;
}

export async function initializeCommentAccounts() {
  for (const account of commentAccounts()) await commentStart(accountKey(account));
}

// TikTok sometimes serializes 64-bit IDs as JSON numbers inside content.
function parseJson(raw: string) {
  return JSON.parse(raw, (key: string, value: unknown, context?: { source?: string }) => {
    if (typeof value === "number" && ["comment_id", "video_id", "parent_comment_id"].includes(key)) {
      return context?.source || (Number.isSafeInteger(value) ? String(value) : undefined);
    }
    return value;
  });
}

export async function acceptCommentWebhook(body: Record<string, unknown>, rawBody?: string) {
  const account = commentAccounts().find(a => a.businessId === body.user_openid);
  if (!account) return false;
  let content;
  try {
    content = typeof body.content === "string" ? parseJson(body.content) : rawBody ? parseJson(rawBody).content : body.content;
  } catch { return false; }
  if (!content || typeof content !== "object" || !actions.includes(content.comment_action) ||
      (content.comment_type && content.comment_type !== "comment") ||
      (content.parent_comment_id && content.parent_comment_id !== "0")) return false;
  const { comment_id: commentId, video_id: videoId, comment_action: action } = content;
  if (typeof commentId !== "string" || typeof videoId !== "string" ||
      !/^\d{1,30}$/.test(commentId) || !/^\d{1,30}$/.test(videoId)) return false;
  const time = Number(content.timestamp || body.create_time);
  const timestamp = time < 1e12 ? time * 1000 : time;
  if (!Number.isSafeInteger(timestamp) || timestamp <= 0 || timestamp > Date.now() + 300000) return false;
  const key = accountKey(account);
  if (timestamp < (await commentStart(key)).getTime()) return false;
  await enqueueTikTokComment({ account: key, commentId, videoId, action, timestamp });
  return true;
}
