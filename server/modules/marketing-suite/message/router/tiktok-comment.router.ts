import { commentDateRange } from "./comment-date-range";
import { Router } from "express";
import { requireAuth, requirePermission, type AuthenticatedRequest } from "../../shared/middleware/auth";
import { TikTokComment, TikTokCommentSync } from "../model/tiktok-comment.model";
import { commentAccounts } from "../service/tiktok-comment-api";
import { CommentError, connectedAccount, replyToComment } from "../service/tiktok-comment.service";
import { accountKey, commentStart } from "../service/tiktok-comment-webhook";

export const tiktokCommentRouter = Router();
tiktokCommentRouter.use(requireAuth);
const read = requirePermission(["omni-inbox:read", "omni-inbox:manage"]);
const manage = requirePermission("omni-inbox:manage");

function handle(action: "list" | "settings" | "reply"): import("express").RequestHandler {
  return async (req: AuthenticatedRequest, res) => {
    try {
      const range = commentDateRange(req.query);
      if (!range) {
        res.status(400).json({ message: "Khoảng ngày không hợp lệ." });
        return;
      }
      const account = commentAccounts().find(a => a.companyCode === req.user?.companyCode && a.username === req.query.accountId);
      if (!account || !await connectedAccount(account)) {
        res.status(403).json({ message: "Cần kết nối TikTok doanh nghiệp và cấu hình quyền đọc, trả lời bình luận trong TikTok API for Business." });
        return;
      }
      const key = accountKey(account);
      const startedAt = await commentStart(key);
      if (action === "settings") {
        if (typeof req.body?.enabled !== "boolean") throw new CommentError("Cài đặt AI không hợp lệ.");
        await TikTokCommentSync.updateOne({ _id: key }, {
          $set: { enabledAt: req.body.enabled ? new Date() : null },
        }, { upsert: true });
      } else if (action === "reply") {
        if (typeof req.body?.id !== "string" || typeof req.body?.text !== "string") throw new CommentError("Thiếu bình luận hoặc nội dung.");
        await replyToComment(account, req.body.id, req.body.text.trim());
      }
      const page = Math.max(0, Math.min(10000, Math.floor(Number(req.query.page) || 0)));
      const postedAt = {
        $gte: range.start != null && range.start > startedAt.getTime() ? new Date(range.start) : startedAt,
        ...(range.until != null && { $lt: new Date(range.until) }),
      };
      const [state, rows] = await Promise.all([
        TikTokCommentSync.findById(key).lean(),
        TikTokComment.find({ account: key, hidden: { $ne: true }, postedAt }).sort({ postedAt: -1, _id: -1 }).skip(page * 25).limit(26)
          .select("author text caption videoId postedAt status reply source aiFailed").lean(),
      ]);
      res.json({ enabled: Boolean(state?.enabledAt), startedAt, rows: rows.slice(0, 25), hasMore: rows.length > 25 });
    } catch (error) {
      res.status(error instanceof CommentError ? 409 : 502).json({
        message: error instanceof CommentError ? error.message : "Không thể xử lý bình luận. Kiểm tra kết nối và quyền TikTok Business.",
      });
    }
  };
}

tiktokCommentRouter.get("/", read, handle("list"));
tiktokCommentRouter.post("/settings", manage, handle("settings"));
tiktokCommentRouter.post("/reply", manage, handle("reply"));
