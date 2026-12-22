import { Router, type RequestHandler } from "express";
import { hasCompleteFeatures } from "../../../service/erp-features";

export const accountBotGuard = Router();

const requireBot: RequestHandler = async (req, res, next) => {
  try {
    if (await hasCompleteFeatures((req as any).user?.companyCode)) return next();
    res.status(403).json({
      status: "error", code: "ERP_ACCOUNT_BOT_UNAVAILABLE",
      message: "Bot trả lời AI theo từng tài khoản cần gói Toàn diện còn hiệu lực.",
    });
  } catch (error) { next(error); }
};

accountBotGuard.use([
  "/marketing-settings/auto-reply",
  "/omni-inbox/accounts/:id/ai-config",
  "/omni-inbox/ai-reply-logs",
  "/omni-inbox/chat-test",
  "/gemini/chat",
  "/gemini/test-reply",
  "/gemini/ai-reply-logs",
  "/gemini/extract-scenario",
  "/facebook/debug-ai-logs",
  "/facebook/messenger/conversations/:id/resume-ai",
  "/zalo/conversations/:id/resume-ai",
  "/tiktok/messenger/conversations/:id/resume-ai",
], requireBot);

accountBotGuard.use(["/social-integrations", "/omni-inbox/accounts"], async (req, res, next) => {
  if (Object.prototype.hasOwnProperty.call(req.body ?? {}, "aiAutoReplyConfig")) {
    return requireBot(req, res, next);
  }
  try {
    res.locals.hideAccountBot = !await hasCompleteFeatures((req as any).user?.companyCode);
    next();
  } catch (error) { next(error); }
});
