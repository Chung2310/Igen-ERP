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
    const detailMsg = parsed?.details || parsed?.message || fallbackMessage;
    if (/Chưa cấu hình khóa API HeyGen/i.test(`${parsed?.message || ""} ${parsed?.details || ""}`)) {
      throw new Error("Liên hệ Quản trị viên để mở khóa tính năng này");
    }
    throw new Error(parsed?.message && parsed?.details ? `${parsed.message} (${parsed.details})` : detailMsg);
  }

  if (!contentType.includes("application/json")) {
    throw new Error(fallbackMessage);
  }

  try {
    return JSON.parse(rawText);
  } catch {
    throw new Error(fallbackMessage);
  }
}

export const heygenApi = {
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

  clearLibraryCache() {
    heygenLibraryCache = null;
  },
};
