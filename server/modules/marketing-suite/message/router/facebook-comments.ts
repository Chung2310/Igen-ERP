import { commentDateRange } from "./comment-date-range";
import { createHmac } from "node:crypto";
import type { RequestHandler } from "express";
import type { AuthenticatedRequest } from "../../shared/middleware/auth";
import { pageRequest } from "../../shared/service/facebook-token";
import { getFacebookPageConfig } from "../controller/fb-messenger.controller";
import { fbMessengerService } from "../service/fb-messenger.service";

type Item = {
  id: string; message?: string; story?: string; created_time: string;
  full_picture?: string; permalink_url?: string; from?: { name?: string; id?: string };
  comments?: { summary?: { total_count?: number } };
  attachment?: { media?: { image?: { src?: string } }; title?: string };
  comment_count?: number; can_comment?: boolean;
};
const postFields = "id,message,story,created_time,full_picture,permalink_url,comments.limit(0).summary(true)";
const commentFields = "id,message,created_time,from,attachment,comment_count,can_comment";

export const facebookComments: RequestHandler = async (req: AuthenticatedRequest, res) => {
  const { pageId, postId = "", commentId = "", after = "", proof } = req.query;
  const range = commentDateRange(req.query);
  if (!range) {
    res.status(400).json({ message: "Khoảng ngày không hợp lệ." });
    return;
  }
  const writing = req.method === "POST";
  const topLevel = writing && req.path === "/comments";
  const text = typeof req.body?.text === "string" ? req.body.text.trim() : "";
  const userId = req.user?.id;
  if (!userId || typeof pageId !== "string" || !/^\d+$/.test(pageId) ||
      typeof postId !== "string" || (postId && (!/^\d+_\d+$/.test(postId) || !postId.startsWith(pageId + "_"))) ||
      typeof commentId !== "string" || (commentId && (!postId || !/^\d+(_\d+)*$/.test(commentId))) ||
      typeof after !== "string" || after.length > 4096 || (writing && (!postId || (topLevel ? !!commentId : !commentId) || !text || text.length > 8000))) {
    res.status(400).json({ message: "Kiểm tra lại Trang, bài viết và nội dung phản hồi." });
    return;
  }
  res.set("Cache-Control", "private, no-store");
  try {
    const config = await getFacebookPageConfig(userId, pageId);
    const token = config.pageId === pageId && config.isConnected && config.tokenContext
      ? await fbMessengerService.getPageAccessTokenByPageId(pageId, config.tokenContext) : null;
    if (!token) {
      res.status(403).json({ message: "Không truy cập được Trang. Hãy kiểm tra kết nối Facebook." });
      return;
    }
    // Only allow threads returned by this Page's post edge, including opaque comment IDs.
    const sign = (id: string, post = postId) => createHmac("sha256", token).update(JSON.stringify([userId, pageId, post, id])).digest("base64url");
    if (topLevel && proof !== sign("")) {
      res.status(403).json({ message: "Hãy mở lại bài viết từ Trang này." });
      return;
    }
    if (commentId && proof !== sign(commentId)) {
      res.status(403).json({ message: "Hãy mở lại bình luận từ bài viết trên Trang này." });
      return;
    }
    const edge = postId ? (commentId || postId) + "/comments" : pageId + "/posts";
    const query = new URLSearchParams({ access_token: token });
    if (!writing) {
      query.set("fields", postId ? commentFields : postFields);
      query.set("limit", postId ? "20" : "8");
      if (!postId && range.start != null) query.set("since", String(range.start / 1000));
      if (!postId && range.until != null) query.set("until", String(range.until / 1000));
      if (after) query.set("after", after);
      if (postId && !commentId) query.set("filter", "toplevel");
    }
    const response = await pageRequest(pageId, token)("https://graph.facebook.com/v25.0/" + edge + "?" + query, {
      method: req.method, redirect: "error", signal: AbortSignal.timeout(15000),
      body: writing ? new URLSearchParams({ message: text }) : undefined,
    });
    const result = await response.json();
    if (!response.ok || result.error || (writing ? !result.id : !Array.isArray(result.data))) throw new Error();
    if (writing) {
      res.json({ id: result.id, text, own: true, proof: topLevel ? sign(result.id) : undefined, time: new Date().toISOString() });
      return;
    }
    const rows = result.data.map((item: Item) => ({
      id: item.id, time: item.created_time, text: item.message || item.story || item.attachment?.title || "",
      image: item.full_picture || item.attachment?.media?.image?.src,
      ...(postId ? {
        author: item.from?.name, own: item.from?.id === pageId, count: item.comment_count,
        canReply: item.can_comment !== false, proof: !commentId ? sign(item.id) : undefined,
      } : { proof: sign("", item.id), url: item.permalink_url, count: item.comments?.summary?.total_count }),
    }));
    res.json({ rows, next: result.paging?.next ? result.paging.cursors?.after : undefined });
  } catch {
    res.status(502).json({ message: writing
      ? "Chưa xác nhận được phản hồi. Kiểm tra trên Facebook trước khi gửi lại và kiểm tra quyền trả lời của Trang."
      : "Không tải được dữ liệu. Kiểm tra kết nối và quyền đọc của Trang Facebook." });
  }
};
