import { afterEach, describe, expect, it, vi } from "vitest";
import mongoose from "mongoose";
import { AIMediaModel } from "../model/ai-media.model";
import { UserModel } from "../../../../model/user.model";
import { CompanyModel } from "../../../../model/company.model";
import { CompanyHeyGenAssetModel } from "../model/company-heygen-asset.model";
import { heygenService } from "./heygen.service";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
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
          companyCode: "ACME",
          heygenAccess: {},
        }),
      }),
    } as any);

    vi.spyOn(CompanyModel, "findOne").mockReturnValue({
      select: async () => ({ heygenConfig: { apiKey: "test-key" } }),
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

describe("HeyGen credential scope", () => {
  it("does not use legacy user or environment keys when a company has no key", async () => {
    vi.stubEnv("HEYGEN_API_KEY", "shared-account-key");
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    vi.spyOn(UserModel, "findById").mockReturnValue({
      select: () => ({
        lean: async () => ({
          _id: "user-1",
          role: "admin",
          companyCode: "ACME",
          heygenAccess: { apiKey: "legacy-user-key" },
        }),
      }),
    } as any);
    vi.spyOn(CompanyModel, "findOne").mockReturnValue({
      select: async () => ({ heygenConfig: { apiKey: "" } }),
    } as any);

    const { getHeyGenAccessContext } = await import("./heygen.service");
    const context = await getHeyGenAccessContext("user-1");

    expect(context.apiKey).toBe("");
    expect(context.apiKeySource).toBe("missing");
  });
});

describe("HeyGen avatar consent", () => {
  const mockCompanyCredential = () => {
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    vi.spyOn(UserModel, "findById").mockReturnValue({
      select: () => ({
        lean: async () => ({
          _id: "user-consent",
          role: "admin",
          companyCode: "ACME",
          heygenAccess: {},
        }),
      }),
    } as any);
    vi.spyOn(CompanyModel, "findOne").mockReturnValue({
      select: async () => ({ heygenConfig: { apiKey: "company-api-key" } }),
    } as any);
  };

  it("lists private avatar groups across HeyGen pages", async () => {
    mockCompanyCredential();
    const fetchSpy = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          data: [{ id: "ag_1", name: "Avatar A", consent_status: "pending", status: "completed" }],
          has_more: true,
          next_token: "cursor-2",
        }),
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          data: [{ id: "ag_2", name: "Avatar B", consent_status: "accepted", status: "completed" }],
          has_more: false,
          next_token: null,
        }),
      } as Response);

    const result = await heygenService.getAvatarGroups("user-consent");

    expect(result.groups).toEqual([
      expect.objectContaining({ id: "ag_1", name: "Avatar A", consentStatus: "pending", status: "completed" }),
      expect.objectContaining({ id: "ag_2", name: "Avatar B", consentStatus: "accepted", status: "completed" }),
    ]);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(String(fetchSpy.mock.calls[0][0])).toContain("ownership=private&limit=50");
    expect(String(fetchSpy.mock.calls[1][0])).toContain("token=cursor-2");
    expect(fetchSpy.mock.calls[0][1]?.headers).toMatchObject({ "x-api-key": "company-api-key" });
  });

  it("creates a consent link with the supplied idempotency key", async () => {
    mockCompanyCredential();
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ data: { url: "https://app.heygen.com/consent/example" } }),
    } as Response);

    const result = await heygenService.createAvatarConsent("user-consent", "ag_abc123", "request-key-1");

    expect(result.consentUrl).toBe("https://app.heygen.com/consent/example");
    expect(new Date(result.expiresAt).getTime()).toBeGreaterThan(Date.now());
    expect(String(fetchSpy.mock.calls[0][0])).toBe("https://api.heygen.com/v3/avatars/ag_abc123/consent");
    expect(fetchSpy.mock.calls[0][1]).toMatchObject({
      method: "POST",
      headers: { "x-api-key": "company-api-key", "Idempotency-Key": "request-key-1" },
      body: "{}",
    });
  });
});

describe("HeyGen ERP resource management", () => {
  const mockCompanyCredential = () => {
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    vi.spyOn(UserModel, "findById").mockReturnValue({
      select: () => ({ lean: async () => ({ _id: "user-resources", role: "admin", companyCode: "ACME", heygenAccess: {} }) }),
    } as any);
    vi.spyOn(CompanyModel, "findOne").mockReturnValue({
      select: async () => ({ heygenConfig: { apiKey: "company-api-key" } }),
    } as any);
  };

  it("creates an avatar with a company-owned photo asset", async () => {
    mockCompanyCredential();
    vi.spyOn(CompanyHeyGenAssetModel, "findOne").mockReturnValue({
      lean: async () => ({ companyCode: "ACME", assetId: "asset-photo-1", kind: "avatar_photo" }),
    } as any);
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      status: 202,
      text: async () => JSON.stringify({ data: { avatar_item: { avatar_id: "av_1" }, avatar_group: { id: "ag_1" } } }),
    } as Response);

    const result = await heygenService.createAvatar("user-resources", {
      type: "photo", name: "Avatar thử", fileAssetId: "asset-photo-1", idempotencyKey: "avatar-req-1",
    });

    expect(result.avatar).toMatchObject({ avatar_id: "av_1" });
    expect(result.group).toMatchObject({ id: "ag_1" });
    expect(fetchSpy).toHaveBeenCalledWith("https://api.heygen.com/v3/avatars", expect.objectContaining({
      method: "POST",
      headers: expect.objectContaining({ "x-api-key": "company-api-key", "Idempotency-Key": "avatar-req-1" }),
      body: JSON.stringify({ type: "photo", name: "Avatar thử", file: { type: "asset_id", asset_id: "asset-photo-1" } }),
    }));
  });

  it("rejects an avatar asset that is not owned by the current company", async () => {
    mockCompanyCredential();
    vi.spyOn(CompanyHeyGenAssetModel, "findOne").mockReturnValue({ lean: async () => null } as any);
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    await expect(heygenService.createAvatar("user-resources", {
      type: "digital_twin", name: "Avatar khác", fileAssetId: "asset-from-another-company", idempotencyKey: "avatar-req-2",
    })).rejects.toMatchObject({ statusCode: 403 });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("creates a voice from company-owned recordings and invalidates the library cache", async () => {
    mockCompanyCredential();
    vi.spyOn(CompanyHeyGenAssetModel, "find").mockReturnValue({
      lean: async () => [{ companyCode: "ACME", assetId: "audio-1", kind: "voice_recording" }],
    } as any);
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      status: 202,
      text: async () => JSON.stringify({ data: { voice_id: "voice-new", status: "pending" } }),
    } as Response);

    const result = await heygenService.createVoice("user-resources", {
      mode: "instant", name: "Voice mới", language: "vi-VN", audioAssetIds: ["audio-1"], idempotencyKey: "voice-req-1",
    });

    expect(result).toMatchObject({ voiceId: "voice-new", jobStatus: "pending" });
    expect(fetchSpy).toHaveBeenCalledWith("https://api.heygen.com/v3/models/audio/voices", expect.objectContaining({
      method: "POST",
      body: JSON.stringify({ mode: "instant", name: "Voice mới", audio: [{ type: "asset_id", asset_id: "audio-1" }], language: "vi-VN" }),
    }));
  });
});
