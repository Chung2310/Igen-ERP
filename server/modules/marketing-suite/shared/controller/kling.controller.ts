/* eslint-disable @typescript-eslint/no-explicit-any */
import { Request, Response } from "express";
import { klingService } from "../service/kling.service";
import { AIMediaModel } from "../model/ai-media.model";
import { cloudinaryService } from "../service/cloudinary.service";
import { walletService, API_COSTS } from "../service/wallet.service";
import { billAiCall } from "../service/ai-subscription.service";
import { broadcastEvent } from "../socket";
import { saveUserGeneratedFileUrlToIgenDrive } from "../../../../service/igen-drive-generated.service";

const DEFAULT_DURATION_S = 5;

async function pollKlingMotionBackground(recordId: string, taskId: string, userId: string) {
  console.log(`[Kling BG Poll] Started — record: ${recordId}, taskId: ${taskId}`);

  let attempts = 0;
  const maxAttempts = 72; // 72 * 10s ≈ 12 phút

  const runPoll = async () => {
    try {
      const result = await klingService.getMotionControlTaskStatus(taskId);
      console.log(`[Kling BG Poll] Record ${recordId} status: ${result.status}`);

      if (result.status === "completed" && result.url) {
        console.log("[Kling BG Poll] Hoàn thành — đang lưu lên Cloudinary...");
        const cloudinaryUrl = await cloudinaryService.uploadMedia(result.url, "igen_erp/kling/output");

        await AIMediaModel.findByIdAndUpdate(recordId, {
          url: cloudinaryUrl,
          "metadata.status": "completed",
          "metadata.progress": 100,
        });
        await saveUserGeneratedFileUrlToIgenDrive({
          userId,
          sourceKey: `ai-media:${recordId}`,
          sourceModule: "AI Studio",
          name: `AI-Studio-video-${recordId}.mp4`,
          mimeType: "video/mp4",
          fileUrl: cloudinaryUrl,
        });

        broadcastEvent("kling:motion-control:completed", { recordId, userId, url: cloudinaryUrl });
        console.log(`[Kling BG Poll] Lưu thành công: ${cloudinaryUrl}`);
        return;
      }

      if (result.status === "failed") {
        console.error(`[Kling BG Poll] Failed: ${result.error}`);
        await AIMediaModel.findByIdAndUpdate(recordId, {
          "metadata.status": "failed",
          "metadata.error": result.error || "Tạo video Kling Motion Control thất bại",
          "metadata.progress": 0,
        });
        return;
      }

      const estimatedProgress = Math.min(5 + attempts * 5, 92);
      await AIMediaModel.findByIdAndUpdate(recordId, {
        "metadata.progress": estimatedProgress,
      });

      attempts++;
      if (attempts < maxAttempts) {
        setTimeout(runPoll, 10000);
      } else {
        console.error(`[Kling BG Poll] Timeout — taskId: ${taskId}`);
        await AIMediaModel.findByIdAndUpdate(recordId, {
          "metadata.status": "timeout",
          "metadata.error": "Quá thời gian chờ tạo video Kling (12 phút)",
        });
      }
    } catch (error: any) {
      console.error(`[Kling BG Poll] Lỗi polling task ${taskId}:`, error.message);
      attempts++;
      if (attempts < maxAttempts) {
        setTimeout(runPoll, 10000);
      }
    }
  };

  setTimeout(runPoll, 10000);
}

export const klingController = {
  /**
   * POST /api/v1/kling/motion-control
   */
  async createMotionControl(req: Request, res: Response) {
    try {
      const { imageUrl, videoUrl, modelName, mode, prompt, characterOrientation, keepOriginalSound, videoDuration } = req.body;
      const userId = (req as any).user?.id;

      if (!userId) {
        return res.status(401).json({ status: "error", message: "Yêu cầu đăng nhập" });
      }

      const resolvedModel = modelName || "kling-v2-6";
      const resolvedMode  = mode || "std";
      const resolvedDuration = Number(videoDuration) > 0 ? Number(videoDuration) : DEFAULT_DURATION_S;
      const cost = API_COSTS.KLING_VIDEO;

      console.log(`[KlingController] model=${resolvedModel} mode=${resolvedMode} duration=${resolvedDuration}s`);

      await walletService.checkBalance(userId, cost, "video");

      const { taskId } = await billAiCall("video", `${resolvedModel}:${resolvedMode}`, () =>
        klingService.createMotionControlTask({
          imageUrl,
          videoUrl,
          modelName: resolvedModel,
          mode: resolvedMode,
          prompt,
          characterOrientation,
          keepOriginalSound,
        })
      );

      const pendingUrl = `pending://kling/${taskId}`;
      const record = await AIMediaModel.create({
        userId,
        mediaType: "video",
        url: pendingUrl,
        prompt: prompt || "Kling Motion Control",
        metadata: {
          provider: "kling",
          status: "processing",
          progress: 1,
          piapiTaskId: taskId,
          title: "Motion Control Video",
          description: `Kling motion control — model: ${resolvedModel} mode: ${resolvedMode} ${resolvedDuration}s`,
        },
      });

      pollKlingMotionBackground(record._id.toString(), taskId, userId);

      await walletService.deductBalance(userId, cost, `Chi phí Kling Motion Control (${resolvedModel} ${resolvedMode} ${resolvedDuration}s)`);

      return res.status(200).json({
        status: "success",
        url: pendingUrl,
        taskId,
        record,
      });
    } catch (error: any) {
      console.error("[klingController.createMotionControl] Error:", error.message);
      const statusCode = Number(error?.statusCode || error?.status) || 500;
      return res.status(statusCode).json({
        status: "error",
        message: error.message || "Lỗi tạo Kling Motion Control",
      });
    }
  },
};
