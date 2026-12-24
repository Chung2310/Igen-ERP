const VIDEO_API = "https://openrouter.ai/api/v1/videos";
const FALLBACK_VIDEO_MODELS = [
  "bytedance/seedance-2.6-flash",
  "bytedance/seedance-2.0",
  "google/veo-3.1-fast",
  "google/gemini-omni-1.2-flash",
];

function apiKey() {
  const value = process.env.OPENROUTER_API_KEY?.trim();
  if (!value) throw new Error("OPENROUTER_API_KEY chưa được cấu hình trên máy chủ.");
  return value;
}

function headers() {
  return {
    Authorization: `Bearer ${apiKey()}`,
    "Content-Type": "application/json",
    "HTTP-Referer": process.env.APP_URL || "https://igen-erp.app",
    "X-Title": "Igen ERP - Trợ lý kiến trúc",
  };
}

async function providerJson(response: Response) {
  const value = await response.json().catch(() => ({})) as Record<string, unknown>;
  if (!response.ok) {
    const rawError = value.error;
    const detail = typeof rawError === "string"
      ? rawError
      : rawError && typeof rawError === "object" && "message" in rawError && typeof rawError.message === "string"
        ? rawError.message
        : typeof value.message === "string" ? value.message : `OpenRouter returned HTTP ${response.status}.`;
    throw Object.assign(new Error(detail.slice(0, 500)), { status: response.status });
  }
  return value;
}

export interface StartArchitectureVideoInput {
  model: string;
  prompt: string;
  aspectRatio: string;
  duration: number;
  resolution: string;
  generateAudio: boolean;
  referenceImage?: string;
}

export async function startArchitectureVideo(input: StartArchitectureVideoInput, allowFallback = true) {
  const models = allowFallback ? [...new Set([input.model, ...FALLBACK_VIDEO_MODELS])] : [input.model];
  let lastError: unknown;
  for (const [index, model] of models.entries()) {
    const body = {
      model,
      prompt: input.prompt,
      duration: input.duration,
      resolution: input.resolution,
      aspect_ratio: input.aspectRatio,
      generate_audio: input.generateAudio,
      ...(input.referenceImage ? { frame_images: [{ type: "image_url", image_url: { url: input.referenceImage }, frame_type: "first_frame" }] } : {}),
    };
    try {
      const response = await fetch(VIDEO_API, {
        method: "POST",
        headers: headers(),
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(120_000),
      });
      const result = await providerJson(response);
      if (typeof result.id !== "string" || !result.id) throw new Error("OpenRouter returned no video job id.");
      return {
        id: result.id,
        status: typeof result.status === "string" ? result.status : "pending",
        modelUsed: model,
        fallbackModels: models.slice(index + 1),
      };
    } catch (error) {
      lastError = error;
      const status = (error as { status?: number })?.status;
      const detail = error instanceof Error ? error.message : String(error);
      if (status === 401 || status === 402 || /safety|moderation|prohibited|celebrity|copyright|policy|blocked/i.test(detail)) throw error;
      if (index === models.length - 1) throw error;
      console.warn(`[Architecture Video] Model ${model} failed; trying ${models[index + 1]}.`);
    }
  }
  throw lastError ?? new Error("No architecture video model is available.");
}
export async function getArchitectureVideoStatus(id: string) {
  const response = await fetch(`${VIDEO_API}/${encodeURIComponent(id)}`, {
    headers: { Authorization: `Bearer ${apiKey()}` },
    signal: AbortSignal.timeout(30_000),
  });
  const result = await providerJson(response);
  const status = typeof result.status === "string" ? result.status : "pending";
  const urls = Array.isArray(result.unsigned_urls) ? result.unsigned_urls : [];
  const contentUrl = typeof urls[0] === "string" ? urls[0] : "";
  const rawError = result.error;
  const error = typeof rawError === "string" ? rawError : rawError && typeof rawError === "object" && "message" in rawError && typeof rawError.message === "string" ? rawError.message : undefined;
  return { status, contentUrl, error };
}

export async function downloadArchitectureVideo(contentUrl: string) {
  const parsed = new URL(contentUrl);
  if (parsed.protocol !== "https:" || parsed.hostname !== "openrouter.ai" || !parsed.pathname.startsWith("/api/v1/videos/")) {
    throw new Error("OpenRouter trả về đường dẫn video không hợp lệ.");
  }
  const response = await fetch(parsed, {
    headers: { Authorization: `Bearer ${apiKey()}` },
    signal: AbortSignal.timeout(120_000),
  });
  if (!response.ok) throw new Error(`Không tải được video từ OpenRouter (HTTP ${response.status}).`);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (!bytes.length || bytes.length > 120 * 1024 * 1024) throw new Error("Video rỗng hoặc vượt quá 120 MB.");
  return bytes;
}
