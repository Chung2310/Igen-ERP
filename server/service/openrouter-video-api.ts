import { AI_PROVIDER_TEMPORARY_ERROR } from "../../src/shared/ai-provider-error";

export const GEMINI_OMNI_VIDEO_MODEL = "google/gemini-omni-1.2-flash";
export const VIDEO_FALLBACK_MODELS = [
  "bytedance/seedance-2.6-flash",
  "bytedance/seedance-2.0",
] as const;

export type OpenRouterVideoReference =
  | { type: "image_url"; image_url: { url: string } }
  | { type: "video_url"; video_url: { url: string } };

export interface OpenRouterVideoSubmitOptions {
  model?: string;
  prompt: string;
  aspectRatio: "16:9" | "9:16";
  resolution: "360p" | "720p" | "1080p" | "4K";
  duration: number;
  generateAudio?: boolean;
  inputReferences?: OpenRouterVideoReference[];
  firstFrameImage?: string;
  allowFallback?: boolean;
}

export interface OpenRouterVideoSubmitResult {
  id: string;
  status: string;
  pollingUrl: string;
  modelUsed: string;
  fallbackModels: string[];
  resolutionUsed?: OpenRouterVideoSubmitOptions["resolution"];
  durationUsed?: number;
}

const VIDEO_MODEL_LIMITS: Record<string, {
  resolutions: readonly OpenRouterVideoSubmitOptions["resolution"][];
  minDuration: number;
  maxDuration: number;
}> = {
  "bytedance/seedance-2.6-flash": {
    resolutions: ["720p", "1080p"],
    minDuration: 4,
    maxDuration: 30,
  },
  "bytedance/seedance-2.0": {
    resolutions: ["720p", "1080p", "4K"],
    minDuration: 4,
    maxDuration: 15,
  },
};

const VIDEO_RESOLUTION_RANK: Record<OpenRouterVideoSubmitOptions["resolution"], number> = {
  "360p": 360,
  "720p": 720,
  "1080p": 1080,
  "4K": 4000,
};

function optionsForVideoModel(model: string, options: OpenRouterVideoSubmitOptions) {
  const limits = VIDEO_MODEL_LIMITS[model];
  if (!limits) return { resolution: options.resolution, duration: options.duration };

  const requestedRank = VIDEO_RESOLUTION_RANK[options.resolution];
  const supportedResolutions = [...limits.resolutions].sort(
    (left, right) => VIDEO_RESOLUTION_RANK[left] - VIDEO_RESOLUTION_RANK[right],
  );
  const resolution = supportedResolutions.find((item) => VIDEO_RESOLUTION_RANK[item] >= requestedRank)
    ?? supportedResolutions[supportedResolutions.length - 1];

  return {
    resolution,
    duration: Math.max(limits.minDuration, Math.min(limits.maxDuration, options.duration)),
  };
}

export interface OpenRouterVideoPollResult {
  id: string;
  status: "pending" | "processing" | "completed" | "failed" | "cancelled" | "expired";
  urls: string[];
  error?: string;
}

function openrouterHeaders(apiKey: string, includeContentType = true): Record<string, string> {
  return {
    ...(includeContentType ? { "Content-Type": "application/json" } : {}),
    Authorization: `Bearer ${apiKey}`,
    "HTTP-Referer": process.env.APP_URL || "https://igen-erp.app",
    "X-Title": "iGen ERP",
  };
}

function createOpenRouterHttpError(status: number, detail: string): Error & { status?: number } {
  const message = status === 402
    ? AI_PROVIDER_TEMPORARY_ERROR
    : `OpenRouter Videos API lỗi ${status}: ${detail}`;
  const error = new Error(message) as Error & { status?: number };
  error.status = status;
  return error;
}

function normalizeVideoStatus(rawStatus: unknown): OpenRouterVideoPollResult["status"] {
  const value = typeof rawStatus === "string" ? rawStatus.trim().toLowerCase() : "";
  if (value === "completed" || value === "succeeded" || value === "done") return "completed";
  if (value === "failed" || value === "error") return "failed";
  if (value === "cancelled" || value === "canceled") return "cancelled";
  if (value === "expired") return "expired";
  if (value === "processing" || value === "in_progress" || value === "running") return "processing";
  return "pending";
}

function extractVideoUrls(payload: Record<string, unknown>): string[] {
  const candidates = [
    payload.unsigned_urls,
    payload.urls,
    (payload.output as Record<string, unknown> | undefined)?.unsigned_urls,
    (payload.output as Record<string, unknown> | undefined)?.urls,
  ];
  for (const candidate of candidates) {
    if (Array.isArray(candidate)) {
      const urls = candidate.filter((item): item is string => typeof item === "string" && item.trim().length > 0);
      if (urls.length > 0) return urls;
    }
  }
  if (typeof payload.url === "string" && payload.url.trim()) return [payload.url.trim()];
  return [];
}

function extractVideoError(payload: Record<string, unknown>): string | undefined {
  if (typeof payload.error === "string" && payload.error.trim()) return payload.error.trim();
  if (payload.error && typeof payload.error === "object") {
    const message = (payload.error as { message?: unknown }).message;
    if (typeof message === "string" && message.trim()) return message.trim();
  }
  if (typeof payload.message === "string" && payload.message.trim()) return payload.message.trim();
  return undefined;
}

export async function openrouterSubmitVideoGeneration(
  apiKey: string,
  options: OpenRouterVideoSubmitOptions,
): Promise<OpenRouterVideoSubmitResult> {
  const primaryModel = options.model || GEMINI_OMNI_VIDEO_MODEL;
  const models = options.allowFallback === false
    ? [primaryModel]
    : [...new Set([primaryModel, ...VIDEO_FALLBACK_MODELS])];
  let lastError: (Error & { status?: number }) | undefined;

  for (const [index, model] of models.entries()) {
    const modelOptions = optionsForVideoModel(model, options);
    let response: Response;
    try {
      response = await fetch("https://openrouter.ai/api/v1/videos", {
        method: "POST",
        signal: AbortSignal.timeout(120_000),
        headers: openrouterHeaders(apiKey, true),
        body: JSON.stringify({
          model,
          prompt: options.prompt,
          aspect_ratio: options.aspectRatio,
          resolution: modelOptions.resolution,
          duration: modelOptions.duration,
          generate_audio: options.generateAudio ?? true,
          ...(options.inputReferences?.length ? { input_references: options.inputReferences } : {}),
          ...(options.firstFrameImage ? { frame_images: [{ type: "image_url", image_url: { url: options.firstFrameImage }, frame_type: "first_frame" }] } : {}),
        }),
      });
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error));
      if (index < models.length - 1) {
        console.warn(`[OpenRouter Video] Model ${model} request failed; trying ${models[index + 1]}.`);
        continue;
      }
      throw lastError;
    }
    if (!response.ok) {
      const detail = await response.text();
      lastError = createOpenRouterHttpError(response.status, detail) as Error & { status?: number };
      if (response.status === 401 || response.status === 402 || /safety|moderation|prohibited|celebrity|copyright/i.test(detail)) throw lastError;
      if (index < models.length - 1) {
        console.warn(`[OpenRouter Video] Model ${model} unavailable (HTTP ${response.status}); trying ${models[index + 1]}.`);
        continue;
      }
      throw lastError;
    }
    const payload = await response.json() as Record<string, unknown>;
    const id = typeof payload.id === "string" ? payload.id.trim() : "";
    if (!id) {
      lastError = new Error("OpenRouter Videos API không trả về mã tác vụ.");
      if (index < models.length - 1) continue;
      throw lastError;
    }
    const pollingUrl = typeof payload.polling_url === "string" && payload.polling_url.trim()
      ? payload.polling_url.trim()
      : `/api/v1/videos/${encodeURIComponent(id)}`;
    return {
      id,
      status: normalizeVideoStatus(payload.status),
      pollingUrl,
      modelUsed: model,
      fallbackModels: models.slice(index + 1),
      resolutionUsed: modelOptions.resolution,
      durationUsed: modelOptions.duration,
    };
  }
  throw lastError ?? new Error("Không có model video khả dụng.");
}

export async function openrouterPollVideoJob(
  apiKey: string,
  jobId: string,
): Promise<OpenRouterVideoPollResult> {
  const response = await fetch(`https://openrouter.ai/api/v1/videos/${encodeURIComponent(jobId)}`, {
    method: "GET",
    signal: AbortSignal.timeout(30_000),
    headers: openrouterHeaders(apiKey, false),
  });
  if (!response.ok) {
    const detail = await response.text();
    throw createOpenRouterHttpError(response.status, detail);
  }
  const payload = await response.json() as Record<string, unknown>;
  const status = normalizeVideoStatus(payload.status);
  return {
    id: typeof payload.id === "string" && payload.id.trim() ? payload.id.trim() : jobId,
    status,
    urls: extractVideoUrls(payload),
    error: status === "failed" || status === "cancelled" || status === "expired"
      ? extractVideoError(payload)
      : undefined,
  };
}

export async function openrouterFetchVideoContent(
  apiKey: string,
  jobId: string,
  index = 0,
): Promise<{ buffer: Buffer; contentType: string }> {
  const response = await fetch(
    `https://openrouter.ai/api/v1/videos/${encodeURIComponent(jobId)}/content?index=${Math.max(0, Math.floor(index))}`,
    {
      method: "GET",
      signal: AbortSignal.timeout(120_000),
      headers: openrouterHeaders(apiKey, false),
    },
  );
  if (!response.ok) {
    const detail = await response.text();
    throw createOpenRouterHttpError(response.status, detail);
  }
  const contentType = response.headers.get("content-type") || "video/mp4";
  const arrayBuffer = await response.arrayBuffer();
  return { buffer: Buffer.from(arrayBuffer), contentType };
}
