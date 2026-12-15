import { afterEach, describe, expect, it, vi } from "vitest";
import mongoose from "mongoose";
import { AIMediaModel } from "../model/ai-media.model";
import { UserModel } from "../../../../model/user.model";
import { CompanyModel } from "../../../../model/company.model";
import { CompanyHeyGenAssetModel } from "../model/company-heygen-asset.model";
import { CompanyHeyGenAvatarPreferenceModel } from "../model/company-heygen-avatar-preference.model";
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
    vi.spyOn(CompanyHeyGenAvatarPreferenceModel, "find").mockReturnValue({ lean: async () => [] } as any);
  };

  it("lists private avatar groups across HeyGen pages", async () => {
    mockCompanyCredential();
    vi.spyOn(CompanyHeyGenAvatarPreferenceModel, "find").mockReturnValue({
      lean: async () => [{ avatarGroupId: "ag_1", defaultSceneAssetId: "scene-office" }],
    } as any);
    const fetchSpy = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          data: { items: [{ id: "ag_1", name: "Avatar A", default_voice_id: "voice-existing", consent_status: "pending", status: "completed" }] },
          has_more: true,
          next_token: "cursor-2",
        }),
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          data: [{ id: "ag_2", name: "Avatar B", consent_status: "approved", status: "completed" }],
          has_more: false,
          next_token: null,
        }),
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          data: { items: [{ id: "look_1", group_id: "ag_1", avatar_type: "digital_twin" }] },
          has_more: false,
          next_token: null,
        }),
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ data: { id: "ag_1", default_voice_id: "voice-existing", consent_status: "pending", status: "completed" } }),
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ data: { id: "ag_2", consent_status: "approved", status: "completed" } }),
      } as Response);

    const result = await heygenService.getAvatarGroups("user-consent");

    expect(result.groups).toEqual([
      expect.objectContaining({ id: "ag_1", name: "Avatar A", defaultVoiceId: "voice-existing", defaultSceneAssetId: "scene-office", consentStatus: "pending", status: "completed", hasDigitalTwin: true, digitalTwinAvatarIds: ["look_1"] }),
      expect.objectContaining({ id: "ag_2", name: "Avatar B", consentStatus: "accepted", status: "completed", hasDigitalTwin: false }),
    ]);
    expect(fetchSpy).toHaveBeenCalledTimes(5);
    expect(String(fetchSpy.mock.calls[0][0])).toContain("ownership=private&limit=50");
    expect(String(fetchSpy.mock.calls[1][0])).toContain("token=cursor-2");
    expect(String(fetchSpy.mock.calls[2][0])).toContain("avatar_type=digital_twin");
    expect(String(fetchSpy.mock.calls[3][0])).toContain("/v3/avatars/ag_1");
    expect(fetchSpy.mock.calls[2][1]?.headers).toMatchObject({ "x-api-key": "company-api-key" });
  });

  it("uses current group details when the list contains a stale consent status", async () => {
    mockCompanyCredential();
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          data: { items: [{ id: "ag_accepted", name: "Twin", consent_status: "pending", status: "completed" }] },
          has_more: false,
        }),
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          data: { items: [{ id: "look_accepted", group_id: "ag_accepted", avatar_type: "digital_twin" }] },
          has_more: false,
        }),
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          data: { avatar_group: { id: "ag_accepted", consent_status: "accepted", status: "completed" } },
        }),
      } as Response);

    const result = await heygenService.getAvatarGroups("user-consent");

    expect(result.groups).toEqual([
      expect.objectContaining({ id: "ag_accepted", consentStatus: "accepted", hasDigitalTwin: true }),
    ]);
  });

  it("creates a consent link with a safe ERP return URL and the supplied idempotency key", async () => {
    mockCompanyCredential();
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ data: { url: "https://app.heygen.com/consent/example" } }),
    } as Response);

    const result = await heygenService.createAvatarConsent(
      "user-consent",
      "ag_abc123",
      "request-key-1",
      "https://erp.example.test/marketing?token=private#section",
      "https://erp.example.test",
    );

    expect(result.consentUrl).toBe("https://app.heygen.com/consent/example");
    expect(new Date(result.expiresAt).getTime()).toBeGreaterThan(Date.now());
    expect(String(fetchSpy.mock.calls[0][0])).toBe("https://api.heygen.com/v3/avatars/ag_abc123/consent");
    expect(fetchSpy.mock.calls[0][1]).toMatchObject({
      method: "POST",
      headers: { "x-api-key": "company-api-key", "Idempotency-Key": "request-key-1" },
      body: JSON.stringify({ reroute_url: "https://erp.example.test/marketing" }),
    });
  });

  it("rejects consent return URLs outside the ERP origin", async () => {
    mockCompanyCredential();
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    await expect(heygenService.createAvatarConsent(
      "user-consent",
      "ag_abc123",
      "request-key-2",
      "https://external.example.test/return",
      "https://erp.example.test",
    )).rejects.toMatchObject({ statusCode: 400 });
    expect(fetchSpy).not.toHaveBeenCalled();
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

  it("sets a voice as the default for an avatar group owned by the company HeyGen account", async () => {
    mockCompanyCredential();
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ data: { id: "group-photo", default_voice_id: "voice-new" } }),
    } as Response);

    const result = await heygenService.setAvatarDefaultVoice("user-resources", "group-photo", "voice-new");

    expect(result).toEqual({ status: "success", group: { id: "group-photo", defaultVoiceId: "voice-new" } });
    expect(fetchSpy).toHaveBeenCalledWith("https://api.heygen.com/v3/avatars/group-photo", expect.objectContaining({
      method: "PATCH",
      body: JSON.stringify({ default_voice_id: "voice-new" }),
    }));
  });

  it("stores an avatar's default scene only when the scene belongs to the company", async () => {
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    vi.spyOn(UserModel, "findById").mockReturnValue({
      select: () => ({ lean: async () => ({ _id: "user-resources", role: "admin", companyCode: "ACME", heygenAccess: {} }) }),
    } as any);
    vi.spyOn(CompanyModel, "findOne").mockReturnValue({
      select: async () => ({ heygenConfig: { apiKey: "company-api-key" } }),
    } as any);
    vi.spyOn(CompanyHeyGenAssetModel, "findOne").mockReturnValue({
      lean: async () => ({ companyCode: "ACME", assetId: "scene-office", kind: "scene" }),
    } as any);
    const updateSpy = vi.spyOn(CompanyHeyGenAvatarPreferenceModel, "findOneAndUpdate").mockResolvedValue({} as any);

    const result = await heygenService.setAvatarDefaultScene("user-resources", "group-photo", "scene-office");

    expect(result).toEqual({ status: "success", group: { id: "group-photo", defaultSceneAssetId: "scene-office" } });
    expect(updateSpy).toHaveBeenCalledWith(
      { companyCode: "ACME", avatarGroupId: "group-photo" },
      {
        $set: { defaultSceneAssetId: "scene-office", updatedBy: "user-resources" },
        $setOnInsert: { createdBy: "user-resources" },
      },
      { upsert: true, new: true },
    );
  });
});

describe("HeyGen workflow scenarios", () => {
  const mockCompanyCredential = () => {
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    vi.spyOn(UserModel, "findById").mockReturnValue({
      select: () => ({ lean: async () => ({ _id: "user-workflow", role: "admin", companyCode: "ACME", heygenAccess: {} }) }),
    } as any);
    vi.spyOn(CompanyModel, "findOne").mockReturnValue({
      select: async () => ({ heygenConfig: { apiKey: "company-api-key" } }),
    } as any);
  };

  const jsonResponse = (status: number, body: unknown) => ({
    ok: status >= 200 && status < 300,
    status,
    text: async () => JSON.stringify(body),
  } as Response);

  it("uploads image, video, scene, consent and voice assets to the company library", async () => {
    mockCompanyCredential();
    const createSpy = vi.spyOn(CompanyHeyGenAssetModel, "create").mockImplementation(async (input: any) => ({
      _id: "local-asset",
      ...input,
      createdAt: new Date("2026-12-10T00:00:00.000Z"),
    } as any));
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async () => jsonResponse(200, {
      data: { asset_id: "remote-asset", url: "https://cdn.example.com/asset", mime_type: "application/octet-stream", size_bytes: 4 },
    }));
    const cases = [
      { kind: "avatar_photo", mimetype: "image/jpeg", name: "portrait.jpg" },
      { kind: "avatar_footage", mimetype: "video/mp4", name: "training.mp4" },
      { kind: "scene", mimetype: "image/png", name: "office.png" },
      { kind: "consent_video", mimetype: "video/webm", name: "consent.webm" },
      { kind: "voice_recording", mimetype: "audio/mpeg", name: "voice.mp3" },
    ] as const;

    for (const assetCase of cases) {
      const result = await heygenService.uploadAsset("user-workflow", {
        buffer: Buffer.from("test"), originalname: assetCase.name, mimetype: assetCase.mimetype, size: 4,
      }, assetCase.kind);
      expect(result.asset).toMatchObject({ assetId: "remote-asset", kind: assetCase.kind, name: assetCase.name });
    }

    expect(fetchSpy).toHaveBeenCalledTimes(cases.length);
    for (const [url, init] of fetchSpy.mock.calls) {
      expect(url).toBe("https://api.heygen.com/v3/assets");
      expect(init?.method).toBe("POST");
      expect(init?.body).toBeInstanceOf(FormData);
    }
    expect(createSpy).toHaveBeenCalledTimes(cases.length);
    expect(createSpy).toHaveBeenCalledWith(expect.objectContaining({ companyCode: "ACME", kind: "voice_recording" }));
  });

  it("rejects invalid or oversized uploads before contacting HeyGen", async () => {
    mockCompanyCredential();
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    await expect(heygenService.uploadAsset("user-workflow", {
      buffer: Buffer.from("test"), originalname: "voice.txt", mimetype: "text/plain", size: 4,
    }, "voice_recording")).rejects.toMatchObject({ statusCode: 400 });
    await expect(heygenService.uploadAsset("user-workflow", {
      buffer: Buffer.from("test"), originalname: "too-large.jpg", mimetype: "image/jpeg", size: 32 * 1024 * 1024 + 1,
    }, "avatar_photo")).rejects.toMatchObject({ statusCode: 413 });

    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("creates a customer digital twin from video and requests its consent link", async () => {
    mockCompanyCredential();
    vi.spyOn(CompanyHeyGenAssetModel, "findOne").mockReturnValue({
      lean: async () => ({ companyCode: "ACME", assetId: "footage-1", kind: "avatar_footage" }),
    } as any);
    const fetchSpy = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse(202, {
        data: { avatar_item: { avatar_id: "digital-avatar-1" }, avatar_group: { id: "group-1" } },
      }))
      .mockResolvedValueOnce(jsonResponse(200, { data: { url: "https://app.heygen.com/consent/group-1" } }));

    const created = await heygenService.createAvatar("user-workflow", {
      type: "digital_twin", name: "Twin test", fileAssetId: "footage-1", idempotencyKey: "twin-request-1",
    });
    const consent = await heygenService.createAvatarConsent("user-workflow", "group-1", "consent-request-1");

    expect(created).toMatchObject({ avatar: { avatar_id: "digital-avatar-1" }, group: { id: "group-1" } });
    expect(consent.consentUrl).toBe("https://app.heygen.com/consent/group-1");
    expect(fetchSpy.mock.calls[0][0]).toBe("https://api.heygen.com/v3/avatars");
    expect(JSON.parse(String(fetchSpy.mock.calls[0][1]?.body))).toMatchObject({
      type: "digital_twin", name: "Twin test", file: { type: "asset_id", asset_id: "footage-1" },
    });
    expect(fetchSpy.mock.calls[1][0]).toBe("https://api.heygen.com/v3/avatars/group-1/consent");
  });

  it("creates a video with TTS, a selected scene, voice settings and captions", async () => {
    mockCompanyCredential();
    vi.spyOn(CompanyHeyGenAssetModel, "findOne").mockReturnValue({
      lean: async () => ({ companyCode: "ACME", assetId: "scene-1", kind: "scene" }),
    } as any);
    vi.spyOn(AIMediaModel, "findOne").mockResolvedValue(null as any);
    vi.spyOn(AIMediaModel, "create").mockResolvedValue({
      _id: "video-record-1", toObject: () => ({ _id: "video-record-1", url: "pending://heygen/video-1" }),
    } as any);
    const fetchSpy = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse(200, { data: { id: "avatar-1", name: "Avatar thử nghiệm", avatar_type: "digital_twin", group_id: "group-1" } }))
      .mockResolvedValueOnce(jsonResponse(200, { data: { id: "group-1", consent_status: "accepted" } }))
      .mockResolvedValueOnce(jsonResponse(202, { data: { video_id: "video-1", status: "processing" } }));

    const result = await heygenService.createAvatarVideo("user-workflow", {
      avatarId: "avatar-1",
      voiceId: "voice-1",
      inputText: "Xin chào, đây là video thử nghiệm.",
      engineType: "avatar_v",
      aspectRatio: "9:16",
      backgroundAssetId: "scene-1",
      enableCaption: true,
      voiceSettings: { engine: "heygen", model: "heygen-voice-1-turbo", speed: 1.1, volume: 80, language: "Vietnamese", accent: "original" },
    });

    const requestBody = JSON.parse(String(fetchSpy.mock.calls[2][1]?.body));
    expect(result).toMatchObject({ status: "success", videoId: "video-1", jobStatus: "processing" });
    expect(fetchSpy.mock.calls[2][0]).toBe("https://api.heygen.com/v3/videos");
    expect(requestBody).toMatchObject({
      type: "avatar", avatar_id: "avatar-1", voice_id: "voice-1", script: "Xin chào, đây là video thử nghiệm.",
      aspect_ratio: "9:16", resolution: "720p", engine: { type: "avatar_v" },
      background: { type: "image", asset_id: "scene-1" }, caption: { file_format: "srt", style: "default" },
      voice_settings: { speed: 1.1, volume: 0.8, engine_settings: { engine_type: "heygen_voice", model: "heygen-voice-1-turbo" } },
    });
    expect(requestBody.voice_settings).not.toHaveProperty("locale");
    expect(AIMediaModel.create).toHaveBeenCalledWith(expect.objectContaining({ mediaType: "video", prompt: "Xin chào, đây là video thử nghiệm." }));
  });

  it("does not send a locale for Original Accent with ElevenLabs settings", async () => {
    mockCompanyCredential();
    vi.spyOn(AIMediaModel, "findOne").mockResolvedValue(null as any);
    vi.spyOn(AIMediaModel, "create").mockResolvedValue({
      _id: "video-record-elevenlabs", toObject: () => ({ _id: "video-record-elevenlabs" }),
    } as any);
    const fetchSpy = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse(200, { data: { id: "avatar-1", avatar_type: "photo_avatar" } }))
      .mockResolvedValueOnce(jsonResponse(202, { data: { video_id: "video-elevenlabs", status: "processing" } }));

    await heygenService.createAvatarVideo("user-workflow", {
      avatarId: "avatar-1",
      voiceId: "voice-1",
      inputText: "Xin chao.",
      engineType: "avatar_v",
      voiceSettings: { engine: "elevenlabs", model: "eleven_turbo_v2_5", language: "Vietnamese", accent: "original" },
    });

    const requestBody = JSON.parse(String(fetchSpy.mock.calls[1][1]?.body));
    expect(requestBody.voice_settings.engine_settings.engine_type).toBe("elevenlabs");
    expect(requestBody.voice_settings).not.toHaveProperty("locale");
  });

  it("creates a video from uploaded audio without generating TTS", async () => {
    mockCompanyCredential();
    vi.spyOn(AIMediaModel, "findOne").mockResolvedValue(null as any);
    vi.spyOn(AIMediaModel, "create").mockResolvedValue({
      _id: "video-record-2", toObject: () => ({ _id: "video-record-2" }),
    } as any);
    const fetchSpy = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse(200, { data: { id: "avatar-1", avatar_type: "photo_avatar" } }))
      .mockResolvedValueOnce(jsonResponse(202, { data: { video_id: "video-2", status: "pending" } }));

    await heygenService.createAvatarVideo("user-workflow", {
      avatarId: "avatar-1", audioUrl: "https://cdn.example.com/voice.mp3", engineType: "heygen-avatar-6-turbo",
      aspectRatio: "16:9", avatarBackground: "color", backgroundColor: "#112233",
    });

    const requestBody = JSON.parse(String(fetchSpy.mock.calls[1][1]?.body));
    expect(requestBody).toMatchObject({
      type: "avatar", avatar_id: "avatar-1", audio_url: "https://cdn.example.com/voice.mp3",
      engine: { type: "heygen-avatar-6-turbo", motion_expressiveness: "default" },
      resolution: "1080p", background: { type: "color", value: "#112233" },
    });
    expect(requestBody).not.toHaveProperty("script");
    expect(requestBody).not.toHaveProperty("voice_id");
  });

  it("blocks video creation when a digital twin has not been consent-verified", async () => {
    mockCompanyCredential();
    const createSpy = vi.spyOn(AIMediaModel, "create");
    const fetchSpy = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse(200, { data: { id: "avatar-1", name: "Người dẫn", avatar_type: "digital_twin", group_id: "group-1" } }))
      .mockResolvedValueOnce(jsonResponse(200, { data: { id: "group-1", consent_status: "pending" } }));

    await expect(heygenService.createAvatarVideo("user-workflow", {
      avatarId: "avatar-1", audioUrl: "https://cdn.example.com/voice.mp3",
    })).rejects.toMatchObject({ statusCode: 409, message: expect.stringContaining("chưa xác thực consent") });

    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(String(fetchSpy.mock.calls[0][0])).toContain("/v3/avatars/looks/avatar-1");
    expect(String(fetchSpy.mock.calls[1][0])).toContain("/v3/avatars/group-1");
    expect(fetchSpy.mock.calls.some(([url]) => String(url).endsWith("/v3/videos"))).toBe(false);
    expect(createSpy).not.toHaveBeenCalled();
  });

  it("surfaces insufficient provider credits and does not save a failed video", async () => {
    mockCompanyCredential();
    vi.spyOn(AIMediaModel, "findOne").mockResolvedValue(null as any);
    const createSpy = vi.spyOn(AIMediaModel, "create");
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse(200, { data: { id: "avatar-1", avatar_type: "photo_avatar" } }))
      .mockResolvedValueOnce(jsonResponse(400, { error: { message: "Insufficient credit. This operation requires 'api' credits." } }));

    await expect(heygenService.createAvatarVideo("user-workflow", {
      avatarId: "avatar-1", voiceId: "voice-1", inputText: "A short billing test.",
    })).rejects.toMatchObject({ statusCode: 400, message: expect.stringContaining("Có sự cố không mong muốn từ hệ thống") });
    expect(createSpy).not.toHaveBeenCalled();
  });

  it("surfaces local persistence failure after HeyGen has accepted the video job", async () => {
    mockCompanyCredential();
    vi.spyOn(AIMediaModel, "findOne").mockResolvedValue(null as any);
    vi.spyOn(AIMediaModel, "create").mockRejectedValue(new Error("Mongo write failed"));
    const fetchSpy = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse(200, { data: { id: "avatar-1", avatar_type: "photo_avatar" } }))
      .mockResolvedValueOnce(jsonResponse(202, { data: { video_id: "video-accepted-before-db-error", status: "processing" } }));

    await expect(heygenService.createAvatarVideo("user-workflow", {
      avatarId: "avatar-1", audioUrl: "https://cdn.example.com/voice.mp3",
    })).rejects.toThrow("Mongo write failed");
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(fetchSpy.mock.calls[1][0]).toBe("https://api.heygen.com/v3/videos");
  });
});
