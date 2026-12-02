import { getAccessToken } from "../../services/authService";

export const studioVideoModelId = "google/gemini-omni-1.2-flash" as const;
export const studioVideoBackupModelId = "google/gemini-omni-1.1-flash" as const;
export const studioVideoModelLabel = "iGenAI" as const;
export const studioVideoAspectRatios = ["16:9", "9:16"] as const;
export const studioVideoResolutions = ["360p", "720p", "1080p", "4K"] as const;
export const studioVideoMinDuration = 3;
export const studioVideoMaxDuration = 15;
export const studioVideoMaxPromptLength = 10_000;
export const studioVideoMaxReferenceImages = 6;
export const studioVideoMaxReferenceVideos = 3;
export const studioVideoBusyMessage = "Hệ thống đang bận, vui lòng thử lại sau.";

export type StudioVideoAspectRatio = (typeof studioVideoAspectRatios)[number];
export type StudioVideoResolution = (typeof studioVideoResolutions)[number];

export type StudioVideoRequest = {
  prompt: string;
  modelId?: typeof studioVideoModelId | typeof studioVideoBackupModelId;
  aspectRatio: StudioVideoAspectRatio;
  resolution: StudioVideoResolution;
  duration: number;
  referenceImages?: string[];
  referenceVideos?: string[];
  firstFrameImage?: string;
};

export type StudioVideoSubmitResponse = {
  jobId: string;
  status: StudioVideoJobStatus;
  model: string;
  modelId: string;
  aspectRatio: StudioVideoAspectRatio;
  resolution: StudioVideoResolution;
  duration: number;
};

export type StudioVideoPollResponse = {
  jobId: string;
  status: StudioVideoJobStatus;
  contentPath?: string;
  error?: string;
};

export type StudioVideoJobStatus = "pending" | "processing" | "completed" | "failed" | "cancelled" | "expired";

export type StudioVideoHistoryPayload = {
  jobId: string;
  fallbackOfJobId?: string;
  model: string;
  modelId: string;
  status?: StudioVideoJobStatus;
  error?: string;
  aspectRatio: StudioVideoAspectRatio;
  resolution: StudioVideoResolution;
  duration: number;
  prompt: string;
  sourceJobId?: string;
  sourceJobIds?: string[];
  totalDuration?: number;
};

function authHeaders(includeJson = true): Record<string, string> {
  return {
    ...(includeJson ? { "Content-Type": "application/json" } : {}),
    Authorization: `Bearer ${getAccessToken() || ""}`,
  };
}

export async function optimizeStudioVideoPrompt(prompt: string): Promise<string> {
  const response = await fetch("/api/v1/chatbot/assistant/studio/videos/optimize-prompt", {
    method: "POST",
    headers: authHeaders(true),
    body: JSON.stringify({ prompt }),
  });
  const payload = await response.json().catch(() => null) as { success?: boolean; data?: { prompt?: string }; message?: string } | null;
  if (!response.ok || !payload?.success || !payload.data?.prompt) {
    throw new Error(payload?.message || "Không thể tối ưu mô tả lúc này. Vui lòng thử lại.");
  }
  return payload.data.prompt;
}

export async function submitStudioVideo(input: StudioVideoRequest): Promise<StudioVideoSubmitResponse> {
  const response = await fetch("/api/v1/chatbot/assistant/studio/videos", {
    method: "POST",
    headers: authHeaders(true),
    body: JSON.stringify(input),
  });
  const payload = await response.json().catch(() => null) as { success?: boolean; data?: StudioVideoSubmitResponse; message?: string } | null;
  if (!response.ok || !payload?.success || !payload.data?.jobId) {
    throw new Error(response.status === 429 ? studioVideoBusyMessage : payload?.message || studioVideoBusyMessage);
  }
  return payload.data;
}

export async function pollStudioVideoStatus(jobId: string, signal?: AbortSignal): Promise<StudioVideoPollResponse> {
  const response = await fetch(`/api/v1/chatbot/assistant/studio/videos/${encodeURIComponent(jobId)}`, {
    method: "GET",
    headers: authHeaders(false),
    signal,
  });
  const payload = await response.json().catch(() => null) as { success?: boolean; data?: StudioVideoPollResponse; message?: string } | null;
  if (!response.ok || !payload?.success || !payload.data) {
    throw new Error(response.status === 429 ? studioVideoBusyMessage : payload?.message || studioVideoBusyMessage);
  }
  return payload.data;
}

export async function fetchStudioVideoBlobUrl(jobId: string, signal?: AbortSignal): Promise<string> {
  const response = await fetch(`/api/v1/chatbot/assistant/studio/videos/${encodeURIComponent(jobId)}/content`, {
    method: "GET",
    headers: authHeaders(false),
    signal,
  });
  if (!response.ok) {
    const payload = await response.json().catch(() => null) as { message?: string } | null;
    throw new Error(response.status === 429 ? studioVideoBusyMessage : payload?.message || studioVideoBusyMessage);
  }
  const blob = await response.blob();
  return URL.createObjectURL(blob);
}

export async function fetchMergedStudioVideoBlobUrl(
  jobIds: string[], resolution: StudioVideoResolution, aspectRatio: StudioVideoAspectRatio, signal?: AbortSignal,
): Promise<string> {
  const response = await fetch("/api/v1/chatbot/assistant/studio/videos/merge", {
    method: "POST",
    headers: authHeaders(true),
    body: JSON.stringify({ jobIds, resolution, aspectRatio }),
    signal,
  });
  if (!response.ok) {
    const payload = await response.json().catch(() => null) as { message?: string } | null;
    throw new Error(payload?.message || "Không thể ghép video lúc này.");
  }
  return URL.createObjectURL(await response.blob());
}
