/* eslint-disable @typescript-eslint/no-explicit-any */
import { Request, Response } from "express";
import { HeyGenApiError, heygenService } from "../service/heygen.service";
import { billAiCall } from "../service/ai-subscription.service";
import { heygenAvatarSetupService } from "../service/heygen-avatar-setup.service";

function getErrorStatus(error: any) {
  // A rejected provider credential must not be interpreted as an expired ERP session.
  if (error instanceof HeyGenApiError && error.statusCode === 401) return 502;
  const statusCode = Number(error?.statusCode ?? error?.status);
  if (statusCode >= 400 && statusCode < 500) {
    return statusCode;
  }
  return 500;
}

function getLibraryErrorMessage(error: any) {
  if (error instanceof HeyGenApiError && error.statusCode === 401) {
    return "HeyGen từ chối API Key. Vui lòng kiểm tra hoặc cập nhật key trong Cấu hình tích hợp.";
  }
  return error.message;
}

export const heygenController = {
  async getLibrary(req: Request, res: Response) {
    try {
      const userId = (req as any).user?.id;
      if (!userId) {
        return res.status(401).json({ status: "error", message: "Yêu cầu đăng nhập" });
      }
      const force = req.query.force === "true";
      return res.status(200).json(await heygenService.getLibrary(userId, force));
    } catch (error: any) {
      console.error("[heygenController.getLibrary] Error:", error);
      return res.status(getErrorStatus(error)).json({ status: "error", message: getLibraryErrorMessage(error), details: error.message });
    }
  },

  async removeAvatarBackgroundPreview(req: Request, res: Response) {
    try {
      const userId = (req as any).user?.id;
      if (!userId) {
        return res.status(401).json({ status: "error", message: "Yêu cầu đăng nhập" });
      }
      const { avatarId, imageUrl } = req.body as { avatarId: string; imageUrl: string };
      const result = await heygenService.removeAvatarBackgroundPreview(avatarId, imageUrl);
      return res.status(200).json({ status: "success", ...result });
    } catch (error: any) {
      console.error("[heygenController.removeAvatarBackgroundPreview] Error:", error);
      return res.status(getErrorStatus(error)).json({
        status: "error",
        message: error.message || "Không thể xóa nền ảnh xem trước avatar.",
      });
    }
  },

  async speechToSpeech(req: Request, res: Response) {
    try {
      const userId = (req as any).user?.id;
      if (!userId) {
        return res.status(401).json({ status: "error", message: "Yêu cầu đăng nhập" });
      }
      const file = (req as any).file as { buffer: Buffer; mimetype: string; originalname: string } | undefined;
      const voiceId = String(req.body?.voiceId || "").trim();
      if (!file?.buffer?.length) {
        return res.status(400).json({ status: "error", message: "Vui lòng ghi âm hoặc tải lên tệp âm thanh." });
      }
      if (!voiceId) {
        return res.status(400).json({ status: "error", message: "Vui lòng chọn giọng đọc trước khi phản chiếu giọng nói." });
      }
      const result = await heygenService.speechToSpeech(userId, {
        voiceId,
        fileBuffer: file.buffer,
        mimeType: file.mimetype || "audio/mpeg",
        originalName: file.originalname || "voice-mirror.mp3",
        removeBackgroundNoise: req.body?.removeBackgroundNoise !== "false",
      });
      return res.status(200).json({ status: "success", ...result });
    } catch (error: any) {
      console.error("[heygenController.speechToSpeech] Error:", error);
      return res.status(getErrorStatus(error)).json({
        status: "error",
        message: error.message || "Không thể chuyển đổi phản chiếu giọng nói.",
      });
    }
  },

  async previewVoiceTts(req: Request, res: Response) {
    try {
      const userId = (req as any).user?.id;
      if (!userId) {
        return res.status(401).json({ status: "error", message: "Yêu cầu đăng nhập" });
      }
      const { voiceId, text, engine, model, language, speed } = req.body as {
        voiceId: string;
        text?: string;
        engine?: "heygen" | "elevenlabs";
        model?: string;
        language?: string;
        speed?: number;
      };
      const result = await heygenService.generateVoiceTtsPreview(userId, {
        voiceId,
        text: text || "",
        engine,
        model,
        language,
        speed,
      });
      return res.status(200).json({ status: "success", ...result });
    } catch (error: any) {
      console.error("[heygenController.previewVoiceTts] Error:", error);
      return res.status(getErrorStatus(error)).json({
        status: "error",
        message: error.message || "Không thể tạo âm thanh nghe thử giọng nói.",
      });
    }
  },

  async createAvatarVideo(req: Request, res: Response) {
    try {
      const userId = (req as any).user?.id;
      if (!userId) {
        return res.status(401).json({ status: "error", message: "Yêu cầu đăng nhập" });
      }

      const durationSeconds = await heygenService.estimateVideoDurationSeconds(userId, req.body);
      const result = await billAiCall("video", `heygen:${req.body.engineType || "avatar"}`, () =>
        heygenService.createAvatarVideo(userId, req.body),
        { durationSeconds },
      );

      return res.status(200).json(result);
    } catch (error: any) {
      console.error("[heygenController.createAvatarVideo] Error:", error);
      const statusCode = getErrorStatus(error);
      return res.status(statusCode).json({ status: "error", message: error.message || "Lỗi tạo video avatar HeyGen", details: error.message });
    }
  },

  async getVideoStatus(req: Request, res: Response) {
    try {
      const userId = (req as any).user?.id;
      if (!userId) {
        return res.status(401).json({ status: "error", message: "Yêu cầu đăng nhập" });
      }
      return res.status(200).json(await heygenService.getVideoStatus(userId, req.params.videoId, req.body));
    } catch (error: any) {
      console.error("[heygenController.getVideoStatus] Error:", error);
      return res.status(getErrorStatus(error)).json({ status: "error", message: "Lỗi lấy trạng thái video", details: error.message });
    }
  },

  async getVideoHistory(req: Request, res: Response) {
    try {
      const userId = (req as any).user?.id;
      if (!userId) {
        return res.status(401).json({ status: "error", message: "Yêu cầu đăng nhập" });
      }
      return res.status(200).json({ status: "success", history: await heygenService.getVideoHistory(userId) });
    } catch (error: any) {
      console.error("[heygenController.getVideoHistory] Error:", error);
      return res.status(getErrorStatus(error)).json({ status: "error", message: "Lỗi lấy lịch sử video", details: error.message });
    }
  },

  async deleteVideoHistory(req: Request, res: Response) {
    try {
      const userId = (req as any).user?.id;
      if (!userId) {
        return res.status(401).json({ status: "error", message: "Yêu cầu đăng nhập" });
      }
      return res.status(200).json(await heygenService.deleteVideoHistory(userId, req.params.id));
    } catch (error: any) {
      console.error("[heygenController.deleteVideoHistory] Error:", error);
      return res.status(getErrorStatus(error)).json({ status: "error", message: "Lỗi xóa lịch sử video", details: error.message });
    }
  },

  async createAvatarSetupOrder(req: Request, res: Response) {
    try {
      const user = (req as any).user;
      if (!user?.id || !user?.companyCode) return res.status(403).json({ status: "error", message: "Không xác định được tài khoản doanh nghiệp." });
      const order = await heygenAvatarSetupService.createOrder({ companyCode: user.companyCode, userId: user.id });
      return res.status(201).json({ status: "success", order });
    } catch (error: any) {
      console.error("[heygenController.createAvatarSetupOrder] Error:", error);
      return res.status(getErrorStatus(error)).json({ status: "error", message: error.message || "Không thể tạo đơn setup avatar." });
    }
  },

  async getAvatarSetupOrder(req: Request, res: Response) {
    try {
      const user = (req as any).user;
      if (!user?.id || !user?.companyCode) return res.status(403).json({ status: "error", message: "Không xác định được tài khoản doanh nghiệp." });
      const order = await heygenAvatarSetupService.getOrder(user.companyCode, user.id, req.params.orderId);
      return res.status(200).json({ status: "success", order });
    } catch (error: any) {
      console.error("[heygenController.getAvatarSetupOrder] Error:", error);
      return res.status(getErrorStatus(error)).json({ status: "error", message: error.message || "Không thể lấy trạng thái đơn setup avatar." });
    }
  },

  async receiveWebhook(req: Request, res: Response) {
    try {
      const token = String(
        req.headers["x-heygen-webhook-secret"] ||
          req.headers["x-webhook-token"] ||
          req.query.token ||
          ""
      );

      console.log("[heygenController.receiveWebhook] Incoming webhook:", {
        query: req.query,
        hasToken: Boolean(token),
        bodyKeys: Object.keys(req.body || {}),
        videoId:
          req.body?.data?.video_id ||
          req.body?.data?.id ||
          req.body?.video_id ||
          req.body?.videoId ||
          req.body?.id ||
          "",
        eventType: req.body?.event_type || req.body?.event || req.body?.type || "",
        status:
          req.body?.data?.status ||
          req.body?.data?.video_status ||
          req.body?.status ||
          req.body?.video_status ||
          "",
      });

      if (!heygenService.verifyWebhookToken(token)) {
        console.warn("[heygenController.receiveWebhook] Webhook token rejected");
        return res.status(401).json({ status: "error", message: "Webhook token không hợp lệ" });
      }

      const result = await heygenService.processWebhook(req.body);
      console.log("[heygenController.receiveWebhook] Webhook processed:", result);
      return res.status(200).json(result);
    } catch (error: any) {
      console.error("[heygenController.receiveWebhook] Error:", error);
      return res.status(getErrorStatus(error)).json({ status: "error", message: "Loi xu ly webhook HeyGen", details: error.message });
    }
  },
};
