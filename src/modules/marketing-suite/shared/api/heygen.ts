/* eslint-disable @typescript-eslint/no-explicit-any */
export type HeyGenLibraryItem = {
  id: string;
  name: string;
  previewImage?: string;
  previewAudioUrl?: string;
  gender?: string;
  language?: string;
  accent?: string;
  isDefault?: boolean;
  isCustom?: boolean;
  avatarType?: string;
  groupId?: string;
  requiresConsent?: boolean;
  consentStatus?: string;
  isAiGenerated?: boolean;
};

export type HeyGenAvatarSetupOrder = {
  id: string;
  amountUsd: number;
  exchangeRateVndPerUsd: number;
  amountVnd: number;
  paymentCode: string;
  status: "pending" | "paid" | "cancelled";
  paidAt: string | null;
  createdAt: string;
  qrUrl: string;
  accountNumber: string;
  accountName: string;
  bankId: string;
};

export type HeyGenAvatarGroup = {
  id: string;
  name: string;
  previewImage?: string;
  defaultVoiceId?: string;
  defaultSceneAssetId?: string;
  consentStatus: string;
  status: string;
  hasDigitalTwin?: boolean;
  digitalTwinAvatarIds?: string[];
  errorMessage?: string;
};

export type HeyGenAvatarConsentLink = {
  consentUrl: string;
  expiresAt: string;
};

export type HeyGenAssetKind = "scene" | "avatar_photo" | "avatar_footage" | "consent_video" | "voice_recording";
export type HeyGenCompanyAsset = {
  id: string;
  assetId: string;
  kind: HeyGenAssetKind;
  name: string;
  url: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: string | null;
};
export type HeyGenAvatarCreationInput = {
  type: "photo" | "digital_twin" | "prompt";
  name: string;
  fileAssetId?: string;
  prompt?: string;
  avatarGroupId?: string;
  avatarId?: string;
  referenceImageAssetIds?: string[];
  aspectRatio?: "auto" | "16:9" | "9:16" | "1:1" | "4:5" | "5:4";
  idempotencyKey: string;
};
export type HeyGenVoiceStatus = {
  id: string;
  name: string;
  state: string;
  previewAudioUrl: string;
  language: string;
  errorMessage: string;
};

const HEYGEN_LIBRARY_CACHE_TTL = 2 * 60 * 1000;
let heygenLibraryCache:
  | {
    expiresAt: number;
    data: { status: string; avatars: HeyGenLibraryItem[]; voices: HeyGenLibraryItem[]; personalVoices?: HeyGenLibraryItem[]; warnings?: string[] };
  }
  | null = null;

function getJwtHeaders(withContentType: boolean = true) {
  const headers: Record<string, string> = {};
  if (withContentType) {
    headers["Content-Type"] = "application/json";
  }
  const token = localStorage.getItem("accessToken");
  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }
  return headers;
}

async function parseJsonResponse(response: Response, fallbackMessage: string) {
  const contentType = response.headers.get("content-type") || "";
  const rawText = await response.text();

  if (!response.ok) {
    let parsed: any = null;
    if (contentType.includes("application/json")) {
      try {
        parsed = JSON.parse(rawText);
      } catch {
        parsed = null;
      }
    }
    const primaryMsg = String(parsed?.message || "").trim();
    const detailText = String(parsed?.details || "").trim();
    const combined = `${primaryMsg} ${detailText}`;
    if (
      response.status === 402
      || /insufficient\s+credits?|not\s+enough\s+credits?|out\s+of\s+credits?|requires\s+['"]?api['"]?\s+credits?|credit\s+limit|quota\s+exceeded|payment\s+required/i.test(combined)
    ) {
      throw new Error("Có sự cố không mong muốn từ hệ thống. Vui lòng liên hệ quản trị viên để được hỗ trợ.");
    }
    if (/Chưa cấu hình khóa API HeyGen/i.test(combined)) {
      throw new Error("Liên hệ Quản trị viên để mở khóa tính năng này");
    }
    if (primaryMsg && detailText && primaryMsg !== detailText) {
      throw new Error(`${primaryMsg} (${detailText})`);
    }
    throw new Error(primaryMsg || detailText || fallbackMessage);
  }

  if (!contentType.includes("application/json")) {
    throw new Error(fallbackMessage);
  }

  try {
    const data = JSON.parse(rawText);
    if (
      data
      && typeof data === "object"
      && typeof data.error === "string"
      && /insufficient\s+credits?|not\s+enough\s+credits?|out\s+of\s+credits?|requires\s+['"]?api['"]?\s+credits?|credit\s+limit|quota\s+exceeded|payment\s+required/i.test(data.error)
    ) {
      data.error = "Có sự cố không mong muốn từ hệ thống. Vui lòng liên hệ quản trị viên để được hỗ trợ.";
    }
    return data;
  } catch {
    throw new Error(fallbackMessage);
  }
}

export const heygenApi = {
  async uploadAsset(file: File, kind: HeyGenAssetKind): Promise<HeyGenCompanyAsset> {
    const formData = new FormData();
    formData.append("kind", kind);
    formData.append("file", file);
    const response = await fetch("/api/v1/heygen/assets", {
      method: "POST",
      headers: getJwtHeaders(false),
      body: formData,
    });
    const data = await parseJsonResponse(response, "Không thể tải tệp lên HeyGen.");
    return data.asset as HeyGenCompanyAsset;
  },

  async listAssets(kind?: HeyGenAssetKind): Promise<HeyGenCompanyAsset[]> {
    const query = kind ? `?kind=${encodeURIComponent(kind)}` : "";
    const response = await fetch(`/api/v1/heygen/assets${query}`, { headers: getJwtHeaders(false) });
    const data = await parseJsonResponse(response, "Không thể lấy danh sách tài nguyên HeyGen.");
    return data.assets as HeyGenCompanyAsset[];
  },

  async deleteSceneAsset(assetId: string): Promise<void> {
    const response = await fetch(`/api/v1/heygen/assets/${encodeURIComponent(assetId)}`, {
      method: "DELETE",
      headers: getJwtHeaders(false),
    });
    await parseJsonResponse(response, "Không thể xóa khung cảnh HeyGen.");
  },

  async createAvatar(input: HeyGenAvatarCreationInput): Promise<{ avatar: any; group: any }> {
    const response = await fetch("/api/v1/heygen/avatars", {
      method: "POST",
      headers: getJwtHeaders(true),
      body: JSON.stringify(input),
    });
    const data = await parseJsonResponse(response, "Không thể tạo avatar HeyGen.");
    heygenLibraryCache = null;
    return { avatar: data.avatar, group: data.group };
  },

  async getAvatarLookPrompt(lookId: string): Promise<string> {
    const response = await fetch(`/api/v1/heygen/avatar-looks/${encodeURIComponent(lookId)}/prompt`, {
      headers: getJwtHeaders(false),
    });
    const data = await parseJsonResponse(response, "Không thể lấy lời nhắc hình ảnh.");
    return String(data?.prompt || "");
  },

  async fetchAvatarLookImageBlob(lookId: string, fallbackUrl?: string): Promise<Blob> {
    const query = fallbackUrl ? `?url=${encodeURIComponent(fallbackUrl)}` : "";
    const response = await fetch(`/api/v1/heygen/avatar-looks/${encodeURIComponent(lookId)}/image${query}`, {
      headers: getJwtHeaders(false),
    });
    if (!response.ok) {
      throw new Error("Không thể tải ảnh diện mạo để chỉnh sửa.");
    }
    return response.blob();
  },

  async deleteAvatarLook(lookId: string): Promise<void> {
    const response = await fetch(`/api/v1/heygen/avatar-looks/${encodeURIComponent(lookId)}`, {
      method: "DELETE",
      headers: getJwtHeaders(false),
    });
    await parseJsonResponse(response, "Không thể xóa diện mạo HeyGen.");
    heygenLibraryCache = null;
  },

  async updateAvatarGroup(groupId: string, input: { name?: string }): Promise<{ id: string; name: string }> {
    const response = await fetch(`/api/v1/heygen/avatar-groups/${encodeURIComponent(groupId)}`, {
      method: "PATCH",
      headers: getJwtHeaders(true),
      body: JSON.stringify(input),
    });
    const data = await parseJsonResponse(response, "Không thể cập nhật chi tiết avatar.");
    heygenLibraryCache = null;
    return data.group;
  },

  async deleteAvatarGroup(groupId: string): Promise<void> {
    const response = await fetch(`/api/v1/heygen/avatar-groups/${encodeURIComponent(groupId)}`, {
      method: "DELETE",
      headers: getJwtHeaders(false),
    });
    await parseJsonResponse(response, "Không thể xóa avatar.");
    heygenLibraryCache = null;
  },

  async moveAvatarLook(lookId: string, input: {
    targetGroupId?: string;
    newAvatarName?: string;
    imageUrl?: string;
    lookName?: string;
    idempotencyKey: string;
  }): Promise<{ avatar: any; group: any; deletedSourceLook: boolean }> {
    const response = await fetch(`/api/v1/heygen/avatar-looks/${encodeURIComponent(lookId)}/move`, {
      method: "POST",
      headers: getJwtHeaders(true),
      body: JSON.stringify(input),
    });
    const data = await parseJsonResponse(response, "Không thể chuyển diện mạo sang avatar khác.");
    heygenLibraryCache = null;
    return {
      avatar: data.avatar,
      group: data.group,
      deletedSourceLook: Boolean(data.deletedSourceLook),
    };
  },

  async generateVideoScript(input: {
    topic: string;
    avatarName?: string;
    existingScript?: string;
  }): Promise<{ script: string }> {
    const response = await fetch("/api/v1/heygen/scripts/generate", {
      method: "POST",
      headers: getJwtHeaders(true),
      body: JSON.stringify(input),
    });
    return parseJsonResponse(response, "Không thể tạo kịch bản tự động.");
  },

  async generateLookStudioImage(input: {
    prompt: string;
    referenceImageUrl?: string;
    referenceImageDataUrl?: string;
    outfitImageDataUrl?: string;
    backgroundImageDataUrl?: string;
    aspectRatio?: "16:9" | "9:16";
    avatarName?: string;
  }): Promise<{ imageUrl: string }> {
    const response = await fetch("/api/v1/heygen/look-studio/generate", {
      method: "POST",
      headers: getJwtHeaders(true),
      body: JSON.stringify(input),
    });
    const data = await parseJsonResponse(response, "Không thể tạo ảnh diện mạo mới.");
    return { imageUrl: String(data?.imageUrl || "") };
  },

  async saveErpLook(input: {
    groupId: string;
    name: string;
    imageDataUrl?: string;
    imageUrl?: string;
    prompt?: string;
  }): Promise<HeyGenLibraryItem> {
    const response = await fetch("/api/v1/heygen/erp-looks", {
      method: "POST",
      headers: getJwtHeaders(true),
      body: JSON.stringify(input),
    });
    const data = await parseJsonResponse(response, "Không thể lưu diện mạo mới.");
    heygenLibraryCache = null;
    return data.look as HeyGenLibraryItem;
  },

  async transcribeAudio(file: File): Promise<{ text: string }> {
    const formData = new FormData();
    formData.append("audio", file);
    const response = await fetch("/api/v1/heygen/audio/transcribe", {
      method: "POST",
      headers: getJwtHeaders(false),
      body: formData,
    });
    const data = await parseJsonResponse(response, "Không thể chuyển âm thanh thành văn bản.");
    return { text: String(data?.text || "").trim() };
  },

  async createVoice(input: {
    mode: "instant" | "professional";
    name: string;
    language?: string;
    audioAssetIds: string[];
    idempotencyKey: string;
  }): Promise<{ voiceId: string; jobStatus: string }> {
    const response = await fetch("/api/v1/heygen/voices", {
      method: "POST",
      headers: getJwtHeaders(true),
      body: JSON.stringify(input),
    });
    return parseJsonResponse(response, "Không thể tạo voice HeyGen.");
  },

  async getVoiceStatus(voiceId: string): Promise<HeyGenVoiceStatus> {
    const response = await fetch(`/api/v1/heygen/voices/${encodeURIComponent(voiceId)}/status`, {
      headers: getJwtHeaders(false),
    });
    const data = await parseJsonResponse(response, "Không thể lấy trạng thái voice HeyGen.");
    return data.voice as HeyGenVoiceStatus;
  },

  async getAvatarGroups(): Promise<HeyGenAvatarGroup[]> {
    const response = await fetch("/api/v1/heygen/avatar-groups", {
      headers: getJwtHeaders(false),
    });
    const data = await parseJsonResponse(response, "Lỗi lấy danh sách avatar HeyGen");
    return data.groups as HeyGenAvatarGroup[];
  },

  async setAvatarDefaultVoice(groupId: string, voiceId: string): Promise<void> {
    const response = await fetch(`/api/v1/heygen/avatar-groups/${encodeURIComponent(groupId)}/default-voice`, {
      method: "PATCH",
      headers: getJwtHeaders(true),
      body: JSON.stringify({ voiceId }),
    });
    await parseJsonResponse(response, "Không thể gắn voice vào avatar HeyGen.");
  },

  async setAvatarDefaultScene(groupId: string, sceneAssetId: string): Promise<void> {
    const response = await fetch(`/api/v1/heygen/avatar-groups/${encodeURIComponent(groupId)}/default-scene`, {
      method: "PATCH",
      headers: getJwtHeaders(true),
      body: JSON.stringify({ sceneAssetId }),
    });
    await parseJsonResponse(response, "Không thể lưu khung cảnh mặc định cho avatar.");
  },

  async createAvatarConsent(groupId: string, idempotencyKey: string): Promise<HeyGenAvatarConsentLink> {
    const rerouteUrl = typeof window === "undefined"
      ? undefined
      : new URL(window.location.pathname, window.location.origin).toString();
    const response = await fetch(`/api/v1/heygen/avatar-groups/${encodeURIComponent(groupId)}/consent`, {
      method: "POST",
      headers: getJwtHeaders(true),
      body: JSON.stringify({ idempotencyKey, ...(rerouteUrl ? { rerouteUrl } : {}) }),
    });
    return parseJsonResponse(response, "Không thể tạo link consent avatar");
  },

  async getLibrary(options?: { force?: boolean }): Promise<{ status: string; avatars: HeyGenLibraryItem[]; voices: HeyGenLibraryItem[]; personalVoices?: HeyGenLibraryItem[]; warnings?: string[] }> {
    if (!options?.force && heygenLibraryCache && heygenLibraryCache.expiresAt > Date.now()) {
      return heygenLibraryCache.data;
    }
    const url = options?.force ? "/api/v1/heygen/library?force=true" : "/api/v1/heygen/library";
    const response = await fetch(url, {
      headers: getJwtHeaders(false),
    });
    const data = await parseJsonResponse(response, "Lá»—i láº¥y thÆ° viá»‡n HeyGen");
    heygenLibraryCache = {
      expiresAt: Date.now() + HEYGEN_LIBRARY_CACHE_TTL,
      data,
    };
    return data;
  },

  async createAvatarVideo(input: {
    avatarId: string;
    voiceId?: string;
    audioUrl?: string;
    audioRecordId?: string;
    motionText?: string;
    expressiveMotion?: boolean;
    voiceSettings?: {
      engine?: "heygen" | "elevenlabs";
      model?: string;
      speed?: number;
      volume?: number;
      language?: string;
      accent?: string;
      similarity?: number;
      tone?: string;
      expressiveness?: number;
      pitch?: number;
      intonation?: number;
      stability?: "creative" | "natural" | "robust";
      deliveryMode?: "none" | "enhance" | "direct" | "mirror";
      deliveryPreset?: string;
      deliveryPrompt?: string;
      applyDeliveryToAllScenes?: boolean;
    };
    aspectRatio?: "16:9" | "9:16" | "1:1";
    resolution?: "720p" | "1080p" | "4k";
    engineType?: "heygen-avatar-6" | "heygen-avatar-6-turbo" | "avatar_v" | "avatar_iv" | "avatar_iii";
    title?: string;
    description?: string;
    inputText?: string;
    usePersonalVoice?: boolean;
    avatarBackground?: "customize" | "remove" | "color";
    backgroundColor?: string;
    backgroundAssetId?: string;
    avatarLayout?: "original" | "circle";
    cardId?: string;
  }): Promise<any> {
    const response = await fetch("/api/v1/heygen/videos", {
      method: "POST",
      headers: getJwtHeaders(true),
      body: JSON.stringify(input),
    });
    return parseJsonResponse(response, "Lá»—i táº¡o video avatar HeyGen");
  },

  async getVideoStatus(videoId: string, input: {
    avatarId?: string;
    voiceId?: string;
    audioUrl?: string;
    audioRecordId?: string;
    motionText?: string;
    expressiveMotion?: boolean;
    voiceSettings?: {
      engine?: "heygen" | "elevenlabs";
      model?: string;
      speed?: number;
      volume?: number;
      language?: string;
      accent?: string;
      similarity?: number;
      tone?: string;
      expressiveness?: number;
      pitch?: number;
      intonation?: number;
      stability?: "creative" | "natural" | "robust";
      deliveryMode?: "none" | "enhance" | "direct" | "mirror";
      deliveryPreset?: string;
      deliveryPrompt?: string;
      applyDeliveryToAllScenes?: boolean;
    };
    aspectRatio?: string;
    title?: string;
    description?: string;
  }): Promise<any> {
    const response = await fetch(`/api/v1/heygen/videos/${videoId}/status`, {
      method: "POST",
      headers: getJwtHeaders(true),
      body: JSON.stringify(input),
    });
    return parseJsonResponse(response, "Lá»—i láº¥y tráº¡ng thÃ¡i video ");
  },

  async getVideoHistory(): Promise<{ status: string; history: any[] }> {
    const response = await fetch("/api/v1/heygen/history", {
      headers: getJwtHeaders(false),
    });
    return parseJsonResponse(response, "Lá»—i láº¥y lá»‹ch sá»­ video ");
  },

  async deleteVideoHistory(id: string): Promise<{ status: string }> {
    const response = await fetch(`/api/v1/heygen/history/${id}`, {
      method: "DELETE",
      headers: getJwtHeaders(false),
    });
    return parseJsonResponse(response, "Lá»—i xÃ³a lá»‹ch sá»­ video ");
  },

  async createAvatarSetupOrder(): Promise<HeyGenAvatarSetupOrder> {
    const response = await fetch("/api/v1/heygen/avatar-setup/orders", {
      method: "POST",
      headers: getJwtHeaders(true),
      body: JSON.stringify({}),
    });
    const data = await parseJsonResponse(response, "Không thể tạo đơn setup avatar.");
    return data.order as HeyGenAvatarSetupOrder;
  },

  async getAvatarSetupOrder(orderId: string): Promise<HeyGenAvatarSetupOrder> {
    const response = await fetch(`/api/v1/heygen/avatar-setup/orders/${encodeURIComponent(orderId)}`, {
      headers: getJwtHeaders(false),
    });
    const data = await parseJsonResponse(response, "Không thể lấy trạng thái thanh toán.");
    return data.order as HeyGenAvatarSetupOrder;
  },

  async removeAvatarBackgroundPreview(avatarId: string, imageUrl: string): Promise<{ status: string; imageUrl: string; cached?: boolean }> {
    const response = await fetch("/api/v1/heygen/avatars/remove-background-preview", {
      method: "POST",
      headers: getJwtHeaders(true),
      body: JSON.stringify({ avatarId, imageUrl }),
    });
    return parseJsonResponse(response, "Không thể xóa nền ảnh avatar.");
  },

  async speechToSpeech(
    audioFile: Blob | File,
    voiceId: string,
    options?: { fileName?: string; removeBackgroundNoise?: boolean },
  ): Promise<{ status: string; audioUrl: string; duration?: number }> {
    const formData = new FormData();
    const fileName =
      options?.fileName ||
      (audioFile instanceof File ? audioFile.name : "voice-mirror.webm");
    formData.append("audio", audioFile, fileName);
    formData.append("voiceId", voiceId);
    formData.append("removeBackgroundNoise", String(options?.removeBackgroundNoise ?? true));

    const response = await fetch("/api/v1/heygen/audio/speech-to-speech", {
      method: "POST",
      headers: getJwtHeaders(false),
      body: formData,
    });
    return parseJsonResponse(response, "Không thể xử lý phản chiếu giọng nói.");
  },

  async previewVoiceTts(payload: {
    voiceId: string;
    text: string;
    engine?: "heygen" | "elevenlabs";
    model?: string;
    language?: string;
    speed?: number;
  }): Promise<{ status: string; audioUrl: string; fallbackEngine?: boolean }> {
    const response = await fetch("/api/v1/heygen/audio/tts", {
      method: "POST",
      headers: getJwtHeaders(true),
      body: JSON.stringify(payload),
    });
    return parseJsonResponse(response, "Không thể tạo bản nghe thử giọng nói.");
  },

  async downloadVideoBlob(videoId: string): Promise<Blob> {
    const response = await fetch(`/api/v1/heygen/videos/${encodeURIComponent(videoId)}/download`, {
      method: "GET",
      headers: getJwtHeaders(false),
    });
    if (!response.ok) {
      let message = "Không thể tải xuống video.";
      try {
        const data = await response.json();
        message = data?.details || data?.message || message;
      } catch {
        // ignore non-json error body
      }
      throw new Error(message);
    }
    return response.blob();
  },

  clearLibraryCache() {
    heygenLibraryCache = null;
  },
};
