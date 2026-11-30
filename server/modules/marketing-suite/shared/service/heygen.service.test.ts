import { afterEach, describe, expect, it, vi } from "vitest";
import mongoose from "mongoose";
import { AIMediaModel } from "../model/ai-media.model";
import { UserModel } from "../../../../model/user.model";
import { heygenService } from "./heygen.service";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("heygenService.getVideoStatus metadata persistence", () => {
  it("validates a fresh HeyGen AIMedia document without editRegion/cropRegion errors", () => {
    const doc = new AIMediaModel({
      userId: new mongoose.Types.ObjectId(),
      mediaType: "video",
      url: "pending://heygen/vid-123",
      prompt: "Xin chào",
      metadata: {
        provider: "heygen",
        heygenVideoId: "vid-123",
        status: "processing",
      },
    });
    expect(doc.validateSync()).toBeUndefined();
  });

  it("updates existing HeyGen records using dot-notation $set without touching editRegion/cropRegion", async () => {
    const userId = new mongoose.Types.ObjectId().toString();
    const recordId = new mongoose.Types.ObjectId();
    const existingDoc = new AIMediaModel({
      _id: recordId,
      userId,
      mediaType: "video",
      url: "pending://heygen/vid-456",
      prompt: "Kịch bản thử nghiệm",
      metadata: {
        provider: "heygen",
        heygenVideoId: "vid-456",
        status: "processing",
      },
    });
    const saveSpy = vi.spyOn(existingDoc, "save");

    vi.spyOn(UserModel, "findById").mockReturnValue({
      select: () => ({
        lean: async () => ({
          _id: userId,
          role: "admin",
          companyCode: "SYSTEM",
          heygenAccess: { apiKey: "test-key" },
        }),
      }),
    } as any);

    vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({
        data: {
          status: "completed",
          video_url: "https://cdn.example.com/final.mp4",
          thumbnail_url: "https://cdn.example.com/thumb.jpg",
        },
      }),
    } as Response);

    vi.spyOn(AIMediaModel, "findOne").mockResolvedValue(existingDoc as any);
    const updateSpy = vi.spyOn(AIMediaModel, "findByIdAndUpdate").mockResolvedValue({
      toObject: () => ({
        _id: recordId,
        url: "https://cdn.example.com/final.mp4",
        metadata: {
          provider: "heygen",
          heygenVideoId: "vid-456",
          status: "completed",
        },
      }),
    } as any);

    const res = await heygenService.getVideoStatus(userId, "vid-456", {
      title: "Video người nói",
      aspectRatio: "16:9",
    });

    expect(res.jobStatus).toBe("completed");
    expect(res.videoUrl).toBe("https://cdn.example.com/final.mp4");
    expect(saveSpy).not.toHaveBeenCalled();
    expect(updateSpy).toHaveBeenCalledTimes(1);

    const [calledId, updatePayload] = updateSpy.mock.calls[0] as [unknown, { $set: Record<string, unknown> }];
    expect(calledId).toEqual(recordId);
    expect(updatePayload.$set).toMatchObject({
      url: "https://cdn.example.com/final.mp4",
      "metadata.provider": "heygen",
      "metadata.heygenVideoId": "vid-456",
      "metadata.status": "completed",
      "metadata.thumbnailUrl": "https://cdn.example.com/thumb.jpg",
      "metadata.aspectRatio": "16:9",
    });
    expect(updatePayload.$set).not.toHaveProperty("metadata");
    expect(updatePayload.$set).not.toHaveProperty("metadata.editRegion");
    expect(updatePayload.$set).not.toHaveProperty("metadata.cropRegion");
  });
});
