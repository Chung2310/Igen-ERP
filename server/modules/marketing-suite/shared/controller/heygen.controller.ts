/* eslint-disable @typescript-eslint/no-explicit-any */
import { Request, Response } from "express";
import { HeyGenApiError, heygenService } from "../service/heygen.service";
import { billAiCall } from "../service/ai-subscription.service";
import { heygenAvatarSetupService } from "../service/heygen-avatar-setup.service";
import { transcribeAudioToText } from "../../../../assistant/studio-transcription";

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
  async uploadAsset(req: Request, res: Response) {
    try {
      const userId = (req as any).user?.id;
      if (!userId) return res.status(401).json({ status: "error", message: "Yêu cầu đăng nhập" });
      if (!req.file) return res.status(400).json({ status: "error", message: "Hãy chọn tệp cần tải lên." });
      const result = await heygenService.uploadAsset(userId, req.file, req.body.kind);
      return res.status(201).json(result);
    } catch (error: any) {
      console.error("[heygenController.uploadAsset] Error:", error);
      return res.status(getErrorStatus(error)).json({ status: "error", message: error.message || "Không thể tải tài nguyên lên HeyGen." });
    }
  },

  async listAssets(req: Request, res: Response) {
    try {
      const userId = (req as any).user?.id;
      if (!userId) return res.status(401).json({ status: "error", message: "Yêu cầu đăng nhập" });
      return res.status(200).json(await heygenService.listAssets(userId, req.query.kind as any));
    } catch (error: any) {
      console.error("[heygenController.listAssets] Error:", error);
      return res.status(getErrorStatus(error)).json({ status: "error", message: error.message || "Không thể lấy tài nguyên HeyGen." });
    }
  },

  async deleteSceneAsset(req: Request, res: Response) {
    try {
      const userId = (req as any).user?.id;
      if (!userId) return res.status(401).json({ status: "error", message: "Yêu cầu đăng nhập" });
      return res.status(200).json(await heygenService.deleteSceneAsset(userId, req.params.assetId));
    } catch (error: any) {
      console.error("[heygenController.deleteSceneAsset] Error:", error);
      return res.status(getErrorStatus(error)).json({ status: "error", message: error.message || "Không thể xóa khung cảnh HeyGen." });
    }
  },

  async createAvatar(req: Request, res: Response) {
    try {
      const userId = (req as any).user?.id;
      if (!userId) return res.status(401).json({ status: "error", message: "Yêu cầu đăng nhập" });
      return res.status(202).json(await heygenService.createAvatar(userId, req.body));
    } catch (error: any) {
      console.error("[heygenController.createAvatar] Error:", error);
      return res.status(getErrorStatus(error)).json({ status: "error", message: error.message || "Không thể tạo avatar HeyGen.", details: error.message });
    }
  },

  async getAvatarLookPrompt(req: Request, res: Response) {
    try {
      const userId = (req as any).user?.id;
      if (!userId) return res.status(401).json({ status: "error", message: "Yêu cầu đăng nhập" });
      return res.status(200).json(await heygenService.getAvatarLookPrompt(userId, req.params.lookId));
    } catch (error: any) {
      console.error("[heygenController.getAvatarLookPrompt] Error:", error);
      return res.status(getErrorStatus(error)).json({ status: "error", message: error.message || "Không thể lấy lời nhắc hình ảnh." });
    }
  },

  async getAvatarLookImage(req: Request, res: Response) {
    try {
      const userId = (req as any).user?.id;
      if (!userId) return res.status(401).json({ status: "error", message: "Yêu cầu đăng nhập" });
      const fallbackUrl = typeof req.query.url === "string" ? req.query.url : undefined;
      const { buffer, contentType } = await heygenService.getAvatarLookImage(userId, req.params.lookId, fallbackUrl);
      res.setHeader("Content-Type", contentType);
      res.setHeader("Cache-Control", "private, max-age=300");
      return res.status(200).send(buffer);
    } catch (error: any) {
      console.error("[heygenController.getAvatarLookImage] Error:", error);
      return res.status(getErrorStatus(error)).json({ status: "error", message: error.message || "Không thể tải ảnh diện mạo." });
    }
  },

  async deleteAvatarLook(req: Request, res: Response) {
    try {
      const userId = (req as any).user?.id;
      if (!userId) return res.status(401).json({ status: "error", message: "Yêu cầu đăng nhập" });
      return res.status(200).json(await heygenService.deleteAvatarLook(userId, req.params.lookId));
    } catch (error: any) {
      console.error("[heygenController.deleteAvatarLook] Error:", error);
      return res.status(getErrorStatus(error)).json({ status: "error", message: error.message || "Không thể xóa diện mạo HeyGen." });
    }
  },

  async moveAvatarLook(req: Request, res: Response) {
    try {
      const userId = (req as any).user?.id;
      if (!userId) return res.status(401).json({ status: "error", message: "Yêu cầu đăng nhập" });
      return res.status(200).json(await heygenService.moveAvatarLook(userId, req.params.lookId, req.body));
    } catch (error: any) {
      console.error("[heygenController.moveAvatarLook] Error:", error);
      return res.status(getErrorStatus(error)).json({ status: "error", message: error.message || "Không thể chuyển diện mạo sang avatar khác." });
    }
  },

  async generateVideoScript(req: Request, res: Response) {
    try {
      const userId = (req as any).user?.id;
      if (!userId) {
        return res.status(401).json({ status: "error", message: "Yêu cầu đăng nhập" });
      }
      return res.status(200).json(await heygenService.generateVideoScript(userId, req.body));
    } catch (error: any) {
      console.error("[heygenController.generateVideoScript] Error:", error);
      return res.status(getErrorStatus(error)).json({ status: "error", message: error.message || "Không thể tạo kịch bản tự động." });
    }
  },

  async generateLookStudioImage(req: Request, res: Response) {
    try {
      const userId = (req as any).user?.id;
      if (!userId) return res.status(401).json({ status: "error", message: "Yêu cầu đăng nhập" });
      const result = await heygenService.generateLookStudioImage(userId, req.body);
      return res.status(200).json({ status: "success", imageUrl: result.imageUrl });
    } catch (error: any) {
      console.error("[heygenController.generateLookStudioImage] Error:", error);
      return res.status(getErrorStatus(error)).json({ status: "error", message: error.message || "Không thể tạo ảnh diện mạo mới." });
    }
  },

  async saveErpLook(req: Request, res: Response) {
    try {
      const userId = (req as any).user?.id;
      if (!userId) return res.status(401).json({ status: "error", message: "Yêu cầu đăng nhập" });
      return res.status(201).json(await heygenService.saveErpLook(userId, req.body));
    } catch (error: any) {
      console.error("[heygenController.saveErpLook] Error:", error);
      return res.status(getErrorStatus(error)).json({ status: "error", message: error.message || "Không thể lưu diện mạo mới." });
    }
  },

  async createVoice(req: Request, res: Response) {
    try {
      const userId = (req as any).user?.id;
      if (!userId) return res.status(401).json({ status: "error", message: "Yêu cầu đăng nhập" });
      return res.status(202).json(await heygenService.createVoice(userId, req.body));
    } catch (error: any) {
      console.error("[heygenController.createVoice] Error:", error);
      return res.status(getErrorStatus(error)).json({ status: "error", message: error.message || "Không thể tạo voice HeyGen.", details: error.message });
    }
  },

  async getVoiceStatus(req: Request, res: Response) {
    try {
      const userId = (req as any).user?.id;
      if (!userId) return res.status(401).json({ status: "error", message: "Yêu cầu đăng nhập" });
      return res.status(200).json(await heygenService.getVoiceStatus(userId, req.params.voiceId));
    } catch (error: any) {
      console.error("[heygenController.getVoiceStatus] Error:", error);
      return res.status(getErrorStatus(error)).json({ status: "error", message: error.message || "Không thể lấy trạng thái voice HeyGen.", details: error.message });
    }
  },

  async getAvatarGroups(req: Request, res: Response) {
    try {
      const userId = (req as any).user?.id;
      if (!userId) {
        return res.status(401).json({ status: "error", message: "Yêu cầu đăng nhập" });
      }
      return res.status(200).json(await heygenService.getAvatarGroups(userId));
    } catch (error: any) {
      console.error("[heygenController.getAvatarGroups] Error:", error);
      return res.status(getErrorStatus(error)).json({ status: "error", message: error.message || "Lỗi lấy danh sách avatar HeyGen" });
    }
  },

  async setAvatarDefaultVoice(req: Request, res: Response) {
    try {
      const userId = (req as any).user?.id;
      if (!userId) return res.status(401).json({ status: "error", message: "Yêu cầu đăng nhập" });
      return res.status(200).json(await heygenService.setAvatarDefaultVoice(userId, req.params.groupId, req.body.voiceId));
    } catch (error: any) {
      console.error("[heygenController.setAvatarDefaultVoice] Error:", error);
      return res.status(getErrorStatus(error)).json({ status: "error", message: error.message || "Không thể gắn voice vào avatar HeyGen.", details: error.message });
    }
  },

  async setAvatarDefaultScene(req: Request, res: Response) {
    try {
      const userId = (req as any).user?.id;
      if (!userId) return res.status(401).json({ status: "error", message: "Yêu cầu đăng nhập" });
      return res.status(200).json(await heygenService.setAvatarDefaultScene(userId, req.params.groupId, req.body.sceneAssetId));
    } catch (error: any) {
      console.error("[heygenController.setAvatarDefaultScene] Error:", error);
      return res.status(getErrorStatus(error)).json({ status: "error", message: error.message || "Không thể lưu khung cảnh mặc định cho avatar.", details: error.message });
    }
  },

  async createAvatarConsent(req: Request, res: Response) {
    try {
      const userId = (req as any).user?.id;
      if (!userId) {
        return res.status(401).json({ status: "error", message: "Yêu cầu đăng nhập" });
      }
      const result = await heygenService.createAvatarConsent(
        userId,
        req.params.groupId,
        req.body.idempotencyKey,
        req.body.rerouteUrl,
        req.get("origin") || undefined,
      );
      return res.status(200).json(result);
    } catch (error: any) {
      console.error("[heygenController.createAvatarConsent] Error:", error);
      return res.status(getErrorStatus(error)).json({ status: "error", message: error.message || "Không thể tạo link consent avatar" });
    }
  },

  async updateAvatarGroup(req: Request, res: Response) {
    try {
      const userId = (req as any).user?.id;
      if (!userId) {
        return res.status(401).json({ status: "error", message: "Yêu cầu đăng nhập" });
      }
      return res.status(200).json(await heygenService.updateAvatarGroup(userId, req.params.groupId, req.body));
    } catch (error: any) {
      console.error("[heygenController.updateAvatarGroup] Error:", error);
      return res.status(getErrorStatus(error)).json({ status: "error", message: error.message || "Không thể cập nhật chi tiết avatar" });
    }
  },

  async deleteAvatarGroup(req: Request, res: Response) {
    try {
      const userId = (req as any).user?.id;
      if (!userId) {
        return res.status(401).json({ status: "error", message: "Yêu cầu đăng nhập" });
      }
      return res.status(200).json(await heygenService.deleteAvatarGroup(userId, req.params.groupId));
    } catch (error: any) {
      console.error("[heygenController.deleteAvatarGroup] Error:", error);
      return res.status(getErrorStatus(error)).json({ status: "error", message: error.message || "Không thể xóa avatar" });
    }
  },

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

  async transcribeAudio(req: Request, res: Response) {
    try {
      const userId = String((req as any).user?.id || "");
      const companyCode = String((req as any).user?.companyCode || "DEFAULT");
      if (!userId) {
        return res.status(401).json({ status: "error", message: "Yêu cầu đăng nhập" });
      }
      const file = (req as any).file as { buffer?: Buffer; originalname?: string } | undefined;
      if (!file?.buffer || file.buffer.length === 0) {
        return res.status(400).json({ status: "error", message: "Vui lòng gửi tệp âm thanh." });
      }
      const text = await transcribeAudioToText({
        buffer: file.buffer,
        fileName: file.originalname || "recording.wav",
        companyCode,
        userId,
      });
      return res.status(200).json({ status: "success", text });
    } catch (error: any) {
      console.error("[heygenController.transcribeAudio] Error:", error);
      return res.status(getErrorStatus(error)).json({
        status: "error",
        message: error?.message || "Không thể chuyển âm thanh thành văn bản.",
      });
    }
  },

  async downloadVideo(req: Request, res: Response) {
    try {
      const userId = (req as any).user?.id;
      if (!userId) {
        return res.status(401).json({ status: "error", message: "Yêu cầu đăng nhập" });
      }
      const { url, fileName } = await heygenService.getDownloadableVideoUrl(userId, req.params.videoId);
      const upstream = await fetch(url);
      if (!upstream.ok) {
        throw new Error(`Không thể tải video từ máy chủ (${upstream.status}).`);
      }
      const buffer = Buffer.from(await upstream.arrayBuffer());
      const contentType = upstream.headers.get("content-type") || "video/mp4";
      const safeAsciiName = fileName.replace(/[^a-zA-Z0-9._-]/g, "_") || "heygen-video.mp4";
      res.setHeader("Content-Type", contentType);
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="${safeAsciiName}"; filename*=UTF-8''${encodeURIComponent(fileName)}`
      );
      res.setHeader("Content-Length", String(buffer.length));
      return res.status(200).send(buffer);
    } catch (error: any) {
      console.error("[heygenController.downloadVideo] Error:", error);
      return res.status(getErrorStatus(error)).json({ status: "error", message: "Không thể tải xuống video", details: error.message });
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
