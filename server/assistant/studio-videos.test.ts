import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AI_PROVIDER_TEMPORARY_ERROR } from "../../src/shared/ai-provider-error";
import * as openrouterVideoApi from "../service/openrouter-video-api";
import {
  getStudioVideoJobStatus,
  STUDIO_VIDEO_BUSY_MESSAGE,
  STUDIO_VIDEO_MODEL_ID,
  STUDIO_VIDEO_BACKUP_MODEL_ID,
  submitStudioVideoGeneration,
} from "./studio-videos";

vi.mock("../modules/marketing-suite/shared/service/ai-subscription.service", async importOriginal => {
  const actual = await importOriginal<typeof import("../modules/marketing-suite/shared/service/ai-subscription.service")>();
  return { ...actual, billAiCall: (_kind: string, _model: string, action: () => Promise<unknown>) => action() };
});

describe("studio-videos", () => {
  const originalKey = process.env.OPENROUTER_API_KEY;

  beforeEach(() => {
    process.env.OPENROUTER_API_KEY = "test-openrouter-key";
    vi.restoreAllMocks();
  });

  afterEach(() => {
    if (originalKey === undefined) delete process.env.OPENROUTER_API_KEY;
    else process.env.OPENROUTER_API_KEY = originalKey;
  });

  it("submits video generation to google/gemini-omni-1.2-flash with normalized references", async () => {
    const submitSpy = vi.spyOn(openrouterVideoApi, "openrouterSubmitVideoGeneration").mockResolvedValue({
      id: "vid_001",
      status: "pending",
      pollingUrl: "/api/v1/videos/vid_001",
      modelUsed: STUDIO_VIDEO_MODEL_ID,
      fallbackModels: [],
    });

    const result = await submitStudioVideoGeneration({
      prompt: "Một nhân viên (@Ảnh 1) giới thiệu sản phẩm trong văn phòng.",
      aspectRatio: "16:9",
      resolution: "720p",
      duration: 8,
      referenceImages: ["data:image/png;base64,iVBORw0KGgo="],
    });

    expect(submitSpy).toHaveBeenCalledWith("test-openrouter-key", expect.objectContaining({
      model: STUDIO_VIDEO_MODEL_ID,
      aspectRatio: "16:9",
      resolution: "720p",
      duration: 8,
      generateAudio: true,
      inputReferences: [{ type: "image_url", image_url: { url: "data:image/png;base64,iVBORw0KGgo=" } }],
    }));
    expect(result).toEqual({
      jobId: "vid_001",
      status: "pending",
      model: "iGenAI",
      modelId: "google/gemini-omni-1.2-flash",
      aspectRatio: "16:9",
      resolution: "720p",
      duration: 8,
    });
  });

  it("rejects more than 1 reference video when duration exceeds 10 seconds", async () => {
    await expect(
      submitStudioVideoGeneration({
        prompt: "Video dài 12 giây có 2 video tham chiếu.",
        aspectRatio: "9:16",
        resolution: "1080p",
        duration: 12,
        referenceVideos: [
          "data:video/mp4;base64,AAAA",
          "data:video/mp4;base64,BBBB",
        ],
      }),
    ).rejects.toThrow("Video dài 11–15 giây chỉ hỗ trợ tối đa 1 video tham chiếu.");
  });

  it("submits the previous video's last frame as the first frame of a new job", async () => {
    const submitSpy = vi.spyOn(openrouterVideoApi, "openrouterSubmitVideoGeneration").mockResolvedValue({
      id: "vid_extended", status: "pending", pollingUrl: "/api/v1/videos/vid_extended", modelUsed: STUDIO_VIDEO_MODEL_ID, fallbackModels: [],
    });
    await submitStudioVideoGeneration({
      prompt: "Nhân vật bước tiếp vào căn phòng", aspectRatio: "16:9", resolution: "720p", duration: 8,
      firstFrameImage: "data:image/jpeg;base64,AAAA",
    });
    expect(submitSpy).toHaveBeenCalledWith("test-openrouter-key", expect.objectContaining({
      firstFrameImage: "data:image/jpeg;base64,AAAA",
      inputReferences: undefined,
    }));
  });

  it("submits the requested backup model and reports the model actually used", async () => {
    const submitSpy = vi.spyOn(openrouterVideoApi, "openrouterSubmitVideoGeneration").mockResolvedValue({
      id: "vid_backup", status: "pending", pollingUrl: "/api/v1/videos/vid_backup", modelUsed: STUDIO_VIDEO_BACKUP_MODEL_ID, fallbackModels: [],
    });
    const result = await submitStudioVideoGeneration({
      prompt: "Video giới thiệu sản phẩm", modelId: STUDIO_VIDEO_BACKUP_MODEL_ID,
      aspectRatio: "16:9", resolution: "720p", duration: 8,
    });
    expect(submitSpy).toHaveBeenCalledWith("test-openrouter-key", expect.objectContaining({ model: STUDIO_VIDEO_BACKUP_MODEL_ID }));
    expect(result.modelId).toBe(STUDIO_VIDEO_BACKUP_MODEL_ID);
  });

  it("returns authenticated contentPath once OpenRouter job completes", async () => {
    vi.spyOn(openrouterVideoApi, "openrouterPollVideoJob").mockResolvedValue({
      id: "vid_001",
      status: "completed",
      urls: ["https://openrouter.ai/api/v1/videos/vid_001/content"],
    });

    const status = await getStudioVideoJobStatus("vid_001");
    expect(status).toEqual({
      jobId: "vid_001",
      status: "completed",
      contentPath: "/api/v1/chatbot/assistant/studio/videos/vid_001/content",
      error: undefined,
    });
  });

  it("translates celebrity and violence moderation failures into clear Vietnamese messages", async () => {
    vi.spyOn(openrouterVideoApi, "openrouterSubmitVideoGeneration").mockRejectedValue(
      Object.assign(new Error("OpenRouter Videos API lỗi 400: Blocked due to celebrity likeness policy"), { status: 400 }),
    );
    await expect(
      submitStudioVideoGeneration({
        prompt: "Tạo video nhân vật đang phát biểu trên sân khấu.",
        aspectRatio: "16:9",
        resolution: "720p",
        duration: 5,
      }),
    ).rejects.toThrow("người nổi tiếng");

    vi.spyOn(openrouterVideoApi, "openrouterPollVideoJob").mockResolvedValue({
      id: "vid_002",
      status: "failed",
      urls: [],
      error: "Generation blocked by safety filter: violence detected",
    });
    const polled = await getStudioVideoJobStatus("vid_002");
    expect(polled.status).toBe("failed");
    expect(polled.error).toContain("bạo lực");
  });

  it("hides an unclassified English generation failure", async () => {
    vi.spyOn(openrouterVideoApi, "openrouterPollVideoJob").mockResolvedValue({
      id: "vid_failed", status: "failed", urls: [], error: "Video generation failed",
    });
    const polled = await getStudioVideoJobStatus("vid_failed");
    expect(polled.error).toBe(STUDIO_VIDEO_BUSY_MESSAGE);
  });

  it("explains when the video provider has storage disabled", async () => {
    vi.spyOn(openrouterVideoApi, "openrouterSubmitVideoGeneration").mockRejectedValue(
      Object.assign(new Error("OpenRouter Videos API lỗi 400: Storage is off for this project"), { status: 400 }),
    );
    await expect(
      submitStudioVideoGeneration({
        prompt: "Tạo video giới thiệu sản phẩm trong cửa hàng",
        aspectRatio: "16:9",
        resolution: "720p",
        duration: 5,
      }),
    ).rejects.toThrow("Hãy bật Storage trong Google AI Studio");
  });

  it("reports provider credit exhaustion instead of mapping it to a bad gateway", async () => {
    vi.spyOn(openrouterVideoApi, "openrouterSubmitVideoGeneration").mockRejectedValue(
      Object.assign(new Error(AI_PROVIDER_TEMPORARY_ERROR), { status: 402 }),
    );
    await expect(
      submitStudioVideoGeneration({
        prompt: "Tạo video giới thiệu sản phẩm trong cửa hàng",
        aspectRatio: "16:9",
        resolution: "720p",
        duration: 8,
      }),
    ).rejects.toMatchObject({
      message: AI_PROVIDER_TEMPORARY_ERROR,
      status: 503,
    });
  });
});
