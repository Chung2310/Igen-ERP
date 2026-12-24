import { AI_PROVIDER_TEMPORARY_ERROR } from "../../src/shared/ai-provider-error";

export const DEFAULT_IMAGE_MODEL = "google/gemini-3.1-flash-lite-image";
export const NANO_BANANA_21_MODEL = "google/gemini-nano-banana-2.1";
export const NANO_BANANA_PRO_MODEL = "google/gemini-3-pro-image";
export const META_MUSE_IMAGE_MODEL = "meta/muse-image";
export const RECRAFT_IMAGE_MODEL = "recraft/recraft-v4.1-flash";
export const IMAGE_EDIT_MODEL = "google/gemini-3.1-flash-image";
export const TRANSPARENT_IMAGE_EDIT_MODEL = "openai/gpt-image-2.6-flare";
export const RECRAFT_ASPECT_RATIOS = new Set(["1:1", "4:3", "3:4", "16:9", "9:16"]);
const IMAGE_FALLBACK_MODELS = [
  IMAGE_EDIT_MODEL,
  "google/gemini-3.1-flash-lite-image",
  "microsoft/mai-image-2.7-flash",
  "openai/gpt-image-2.6-flare",
];
const TRANSPARENT_IMAGE_FALLBACK_MODELS = [
  TRANSPARENT_IMAGE_EDIT_MODEL,
  "microsoft/mai-image-2.7-flash",
];

export function getImageFallbackModels(primaryModel: string, transparent = false): string[] {
  const configuredModels = (process.env.OPENROUTER_FALLBACK_IMAGE_MODELS
    || process.env.OPENROUTER_FALLBACK_IMAGE_MODEL
    || "")
    .split(",")
    .map((model) => model.trim())
    .filter(Boolean)
    .map((model) => model.includes("/") ? model : model.startsWith("gemini-") ? `google/${model}` : model.startsWith("gpt-") ? `openai/${model}` : model);
  const supportedTransparentModels = new Set(TRANSPARENT_IMAGE_FALLBACK_MODELS);
  const candidates = transparent
    ? [...configuredModels.filter((model) => supportedTransparentModels.has(model)), ...TRANSPARENT_IMAGE_FALLBACK_MODELS]
    : [...configuredModels, ...IMAGE_FALLBACK_MODELS];
  return [...new Set(candidates)].filter((model) => model !== primaryModel);
}

export async function withImageModelFallback<T>(
  primaryModel: string,
  attempt: (model: string) => Promise<T>,
  options: { enabled?: boolean; transparent?: boolean } = {},
): Promise<T> {
  const models = options.enabled === false
    ? [primaryModel]
    : [primaryModel, ...getImageFallbackModels(primaryModel, options.transparent)];
  let lastError: unknown;
  for (const [index, model] of models.entries()) {
    try {
      if (index > 0) console.warn(`[OpenRouter Image] Model ${models[index - 1]} unavailable; trying fallback=${model}`);
      return await attempt(model);
    } catch (error) {
      lastError = error;
      const status = (error as { status?: number })?.status;
      const detail = error instanceof Error ? error.message : String(error);
      if (status === 401 || status === 402 || /content.filter|prohibited|safety|moderation|policy/i.test(detail) || index === models.length - 1) throw error;
    }
  }
  throw lastError ?? new Error("Không có model ảnh khả dụng.");
}

export interface OpenRouterImagesApiOptions {
  background?: "auto" | "transparent" | "opaque";
  outputFormat?: "png" | "jpeg" | "webp";
  inputReferences?: string[];
  resolution?: "512" | "1K" | "2K" | "4K";
}

/** Text-only image models use OpenRouter's dedicated Images API. */
export async function generateImageViaImagesApi(
  apiKey: string,
  model: string,
  prompt: string,
  aspectRatio?: string,
  quality?: "low" | "medium" | "high" | "auto",
  options: OpenRouterImagesApiOptions = {},
): Promise<{ url: string }> {
  const response = await fetch("https://openrouter.ai/api/v1/images", {
    method: "POST",
    signal: AbortSignal.timeout(120_000),
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
      "HTTP-Referer": process.env.APP_URL || "https://igen-erp.app",
      "X-Title": "iGen ERP",
    },
    body: JSON.stringify({
      model,
      prompt,
      ...(options.resolution ? { resolution: options.resolution } : {}),
      ...(aspectRatio ? { aspect_ratio: aspectRatio } : {}),
      ...(quality ? { quality } : {}),
      ...(options.background ? { background: options.background } : {}),
      ...(options.outputFormat ? { output_format: options.outputFormat } : {}),
      ...(options.inputReferences?.length ? {
        input_references: options.inputReferences.map(url => ({ type: "image_url", image_url: { url } })),
      } : {}),
    }),
  });
  if (!response.ok) {
    const detail = await response.text();
    const error = new Error(response.status === 402 ? AI_PROVIDER_TEMPORARY_ERROR : `OpenRouter Images API lỗi ${response.status}: ${detail}`) as Error & { status?: number };
    error.status = response.status;
    throw error;
  }
  const result = await response.json() as { data?: Array<{ b64_json?: string; media_type?: string; url?: string }> };
  const image = result.data?.[0];
  if (image?.b64_json) return { url: `data:${image.media_type || "image/png"};base64,${image.b64_json}` };
  if (image?.url && /^https:\/\//.test(image.url)) return { url: image.url };
  throw new Error("OpenRouter Images API không trả về ảnh.");
}

export async function generateRecraftImage(apiKey: string, prompt: string, aspectRatio?: string): Promise<{ url: string }> {
  return generateImageViaImagesApi(apiKey, RECRAFT_IMAGE_MODEL, prompt, aspectRatio);
}
