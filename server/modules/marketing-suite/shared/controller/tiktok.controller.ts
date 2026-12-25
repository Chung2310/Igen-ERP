/* eslint-disable @typescript-eslint/no-explicit-any */
import { Request, Response } from "express";
import { AuthenticatedRequest } from "../middleware/auth";
import { tiktokService } from "../service/tiktok.service.ts";

export const tiktokController = {
  async startOAuth(req: Request, res: Response) {
    try {
      const authReq = req as AuthenticatedRequest;
      const userId = authReq.user?.id;
      const companyCode = authReq.user?.companyCode;
      const email = authReq.user?.email;
      const target = String(req.query.target || "personal");
      const integrationId = String(req.query.integrationId || "").trim();

      if (!userId) {
        return res.status(401).json({
          status: "error",
          message: "Nguoi dung chua xac thuc.",
        });
      }

      const result = await tiktokService.createOAuthSession({
        userId,
        companyCode,
        email,
        target,
        integrationId,
      });

      return res.status(200).json(result);
    } catch (error: any) {
      console.error("[tiktokController.startOAuth] Error:", error);
      return res.status(400).json({
        status: "error",
        message: error.message || "Không thể khởi tạo kết nối TikTok.",
      });
    }
  },

  async oauthCallback(req: Request, res: Response) {
    try {
      const result = await tiktokService.completeOAuthCallback({
        code: String(req.query.code || "").trim(),
        state: String(req.query.state || "").trim(),
        error: String(req.query.error || "").trim(),
        errorDescription: String(req.query.error_description || "").trim(),
      });

      res.setHeader("Content-Type", "text/html; charset=utf-8");
      return res.status(200).send(tiktokService.renderOAuthPopupPage(result));
    } catch (error: any) {
      console.error("[tiktokController.oauthCallback] Error:", error);
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      return res.status(200).send(
        tiktokService.renderOAuthPopupPage({
          ok: false,
          error: error.message || "Không thể hoàn tất kết nối TikTok.",
        })
      );
    }
  },

  async publish(req: Request, res: Response) {
    try {
      const actor = (req as AuthenticatedRequest).user;
      if (!actor?.id || !actor.companyCode) return res.status(403).json({ status: "error", message: "Không xác định được doanh nghiệp." });
      const { cardId, caption, videoUrl, privacyLevel, integrationId, ...options } = req.body;
      const result = await tiktokService.submitPost({
        cardId, caption, videoUrl, privacyLevel, options, integrationIds: [integrationId],
        companyCode: actor.companyCode, userId: actor.id,
      });
      return res.status(result.status === "pending" ? 202 : 200).json(result);
    } catch (error: any) {
      return res.status(error.statusCode || 500).json({
        status: "error",
        message: error.statusCode ? error.message : "Không thể xác nhận kết quả đăng TikTok. Hãy tải lại bài viết.",
      });
    }
  },

  async validateToken(req: Request, res: Response) {
    try {
      const { username, accessToken } = req.body;
      const result = await tiktokService.validateToken(username, accessToken);
      return res.status(200).json(result);
    } catch (error: any) {
      console.error("[tiktokController.validateToken] Error:", error);
      return res.status(500).json({
        status: "error",
        message: "Loi xac thuc token TikTok",
        details: error.message,
      });
    }
  },

  async getCreatorInfo(req: Request, res: Response) {
    try {
      const authReq = req as AuthenticatedRequest;
      const { integrationId } = req.body;
      const result = await tiktokService.getCreatorInfoForIntegration({
        integrationId: integrationId || undefined,
        companyCode: authReq.user?.companyCode,
        userId: authReq.user?.id,
      });
      return res.status(200).json(result);
    } catch (error: any) {
      console.error("[tiktokController.getCreatorInfo] Error:", error);
      return res.status(500).json({
        status: "error",
        message: "Loi lay thong tin creator TikTok",
        details: error.message,
      });
    }
  },

  async receiveWebhook(req: Request, res: Response) {
    try {
      const challenge = req.query?.challenge || (req.body && req.body.challenge);
      if (challenge) {
        return res.status(200).send(challenge);
      }

      const isTestEvent =
        req.body?.event === "test" ||
        req.body?.event === "ping" ||
        req.body?.event === "echo" ||
        req.body?.test === true;

      if (isTestEvent) {
        return res.status(200).json({
          status: "ok",
          message: "TikTok test event received",
          timestamp: new Date().toISOString(),
        });
      }

      const token = String(
        req.headers["x-tiktok-webhook-secret"] || req.headers["x-webhook-token"] || req.query?.token || ""
      );

      if (!tiktokService.verifyWebhookRequest({
        signature: String(req.headers["tiktok-signature"] || req.headers["x-tiktok-signature"] || ""),
        rawBody: String((req as Request & { rawBody?: string }).rawBody || ""),
        relayToken: token,
      })) {
        return res.status(401).json({
          status: "error",
          message: "Webhook token khong hop le",
        });
      }

      if (req.body?.event === "comment.update") {
        const { acceptCommentWebhook } = await import("../../message/service/tiktok-comment-webhook");
        const queued = await acceptCommentWebhook(req.body, (req as Request & { rawBody?: string }).rawBody);
        return res.status(200).json({ status: queued ? "accepted" : "ignored" });
      }
      const result = await tiktokService.processWebhook(req.body);
      return res.status(200).json(result);
    } catch (error: any) {
      console.error("[tiktokController.receiveWebhook] Error:", error);
      return res.status(500).json({
        status: "error",
        message: "Loi xu ly webhook TikTok",
        details: error.message,
      });
    }
  },
};
