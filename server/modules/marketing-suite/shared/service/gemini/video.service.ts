/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-require-imports, @typescript-eslint/no-unused-vars */
import { AIMediaModel } from "../../model/ai-media.model.ts";
import { cloudinaryService } from "../cloudinary.service.ts";
import { openrouterVideoService } from "../openrouter-video.service.ts";
import { safeParseJson } from "./core";
import { saveUserGeneratedFileUrlToIgenDrive } from "../../../../../service/igen-drive-generated.service";

export class GeminiVideoService {

  async generateVideo(
    prompt: string,
    durationSeconds: number = 6,
    options?: {
      aspectRatio?: string;
      modelName?: string;
      resolution?: string;
      referenceVideoUri?: string;
      referenceImageUris?: string[];
      frameMode?: "standard" | "first_last";
      generateAudio?: boolean;
    }
  ): Promise<{ url: string; isMock: boolean; jobId: string; modelUsed: string; fallbackModels: string[]; promptUsed: string; referenceImageUris: string[] }> {
    let actualPrompt = prompt;
    try {
      const parsed = safeParseJson(prompt);
      if (parsed.optimized_english_prompt) {
        actualPrompt = parsed.optimized_english_prompt;
        if (parsed.motion_analysis) actualPrompt += `. Motion: ${parsed.motion_analysis}`;
        if (parsed.camera_movement) actualPrompt += `. Camera: ${parsed.camera_movement}`;
      }
    } catch (e) {
      // not JSON, use as is
    }

    const task = await openrouterVideoService.createVideoTask(
      actualPrompt,
      options?.modelName,
      durationSeconds,
      {
        aspectRatio: options?.aspectRatio,
        resolution: options?.resolution,
        referenceImageUris: options?.referenceImageUris,
        frameMode: options?.frameMode,
        generateAudio: options?.generateAudio,
      }
    );
    return { url: `pending://openrouter/${task.jobId}`, isMock: false, jobId: task.jobId, modelUsed: task.modelUsed, fallbackModels: task.fallbackModels, promptUsed: actualPrompt, referenceImageUris: task.referenceImageUris };
  }

  async getOpenRouterVideoTaskStatus(jobId: string) {
    return openrouterVideoService.getTaskStatus(jobId);
  }

  async retryFailedVideoRecord(recordId: string, userId: string, failedJobId: string): Promise<"started" | "claimed" | "exhausted"> {
    const current = await AIMediaModel.findOne({ _id: recordId, userId, "metadata.openrouterVideoJobId": failedJobId }).lean();
    if (!current) return "claimed";
    const fallbackModels = current?.metadata?.openrouterVideoFallbackModels || [];
    if (!fallbackModels.length) return "exhausted";

    const claimed = await AIMediaModel.findOneAndUpdate(
      { _id: recordId, userId, "metadata.openrouterVideoJobId": failedJobId, "metadata.status": "processing" },
      { $set: { "metadata.status": "fallback_starting" } },
      { new: true },
    ).lean();
    if (!claimed) return "claimed";

    try {
      const nextModel = fallbackModels[0];
      const task = await openrouterVideoService.createVideoTask(
        claimed.metadata?.openrouterVideoPrompt || claimed.prompt,
        nextModel,
        Number(claimed.metadata?.duration) || 8,
        {
          aspectRatio: claimed.metadata?.aspectRatio,
          resolution: claimed.metadata?.resolution,
          referenceImageUris: claimed.metadata?.referenceImageUrls,
          frameMode: claimed.metadata?.videoFrameMode,
          generateAudio: claimed.metadata?.generateAudio,
        },
      );
      await AIMediaModel.findByIdAndUpdate(recordId, {
        url: `pending://openrouter/${task.jobId}`,
        "metadata.openrouterVideoJobId": task.jobId,
        "metadata.openrouterVideoFallbackModels": task.fallbackModels,
        "metadata.modelName": task.modelUsed,
        "metadata.status": "processing",
        "metadata.progress": 1,
        "metadata.error": "",
      });
      this.pollOpenRouterVideoStatusBackground(recordId, task.jobId, userId);
      return "started";
    } catch (error) {
      await AIMediaModel.findByIdAndUpdate(recordId, {
        "metadata.status": "failed",
        "metadata.error": error instanceof Error ? error.message.slice(0, 500) : "Video fallback failed.",
        "metadata.openrouterVideoFallbackModels": [],
        "metadata.progress": 0,
      });
      return "exhausted";
    }
  }

  /**
   * Poll trạng thái video OpenRouter và lưu file hoàn chỉnh lên Cloudinary.
   */
  async pollOpenRouterVideoStatusBackground(recordId: string, jobId: string, userId: string) {
    console.log(`[OpenRouter Video Poll] Started for record ${recordId}, job ${jobId}`);

    let attempts = 0;
    let activeJobId = jobId;
    const maxAttempts = 60;

    const runPoll = async () => {
      try {
        const result = await openrouterVideoService.getTaskStatus(activeJobId);
        console.log(`[OpenRouter Video Poll] Record ${recordId} job ${activeJobId} status: ${result.status}`);

        if (result.status === "completed") {
          const videoBuffer = await openrouterVideoService.downloadVideo(activeJobId, result.unsignedUrl);
          const cloudinaryUrl = await cloudinaryService.uploadMediaBuffer(
            videoBuffer,
            "igen_erp/marketing/video",
            `openrouter_${activeJobId}`
          );
          const record = await AIMediaModel.findByIdAndUpdate(
            recordId,
            { url: cloudinaryUrl, "metadata.status": "completed", "metadata.progress": 100 },
            { new: true }
          );
          await saveUserGeneratedFileUrlToIgenDrive({
            userId,
            sourceKey: `ai-media:${recordId}`,
            sourceModule: "AI Studio",
            name: `AI-Studio-video-${recordId}.mp4`,
            mimeType: "video/mp4",
            fileUrl: cloudinaryUrl,
          });

          const activeCardId = record?.metadata?.activeCardId;
          if (activeCardId) {
            const { MarketingContentModel } = require("../../../campaign/model/marketing-content.model.ts");
            await MarketingContentModel.findByIdAndUpdate(activeCardId, { videoUrl: cloudinaryUrl });
          }
          return;
        }

        if (result.status === "failed") {
          const retry = await this.retryFailedVideoRecord(recordId, userId, activeJobId);
          if (retry === "exhausted") {
            await AIMediaModel.findOneAndUpdate(
              { _id: recordId, "metadata.openrouterVideoJobId": activeJobId, "metadata.status": "processing" },
              {
                "metadata.status": "failed",
                "metadata.error": result.error || "OpenRouter video generation failed.",
                "metadata.progress": 0,
              },
            );
          }
          return;
        }
        const currentProgress = typeof result.progress === "number" && result.progress > 0
          ? result.progress
          : Math.min(5 + attempts * 7, 95);
        await AIMediaModel.findByIdAndUpdate(recordId, {
          "metadata.progress": currentProgress,
        });

        attempts++;
        if (attempts < maxAttempts) {
          setTimeout(runPoll, 10000);
        } else {
          await AIMediaModel.findByIdAndUpdate(recordId, {
            "metadata.status": "timeout",
            "metadata.error": "Quá thời gian chờ tạo video từ OpenRouter (10 phút)",
          });
        }
      } catch (error) {
        console.error(`[OpenRouter Video Poll] Error polling job ${activeJobId}:`, error);
        attempts++;
        if (attempts < maxAttempts) {
          setTimeout(runPoll, 10000);
        } else {
          await AIMediaModel.findByIdAndUpdate(recordId, {
            "metadata.status": "timeout",
            "metadata.error": "Không thể nhận kết quả video từ OpenRouter sau nhiều lần thử.",
          });
        }
      }
    };

    setTimeout(runPoll, 10000);
  }
}

export const geminiVideoService = new GeminiVideoService();
