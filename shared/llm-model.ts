/** One application policy for language/vision-to-text tasks; media generation uses its own models. */
export const ERP_LLM_MODEL = "openai/gpt-6-luna";
/** Initial legal-reference calls only. Regeneration uses the normal ERP policy. */
export const LEGAL_PRIMARY_CHAT = { model: "openai/gpt-6-sol", modelPolicy: "legal-reference" } as const;
export const ERP_LLM_FALLBACK_MODELS = [
  "qwen/qwen3.7-flash",
  "deepseek/deepseek-v4.1-flash-1214",
  "thinkingmachines/inkling-2-mini",
  "mistralai/mistral-5-nano",
  "meta-llama/llama-3.1-8b-instruct",
  "microsoft/phi-4",
] as const;
export const ERP_LLM_FALLBACK_MODEL = ERP_LLM_FALLBACK_MODELS[0];
export const ERP_ASSISTANT_LLM_FALLBACK_MODEL = "openai/gpt-6-sol";

const imageCapableFallbackModels = [
  "qwen/qwen3.7-flash",
  "deepseek/deepseek-v4.1-flash-1214",
  "thinkingmachines/inkling-2-mini",
  "mistralai/mistral-5-nano",
  "rekaai/reka-edge",
  "openrouter/auto",
] as const;
const fileCapableFallbackModels = ["openrouter/auto"] as const;

function inputKinds(body: Record<string, unknown>) {
  const found = { image: false, video: false, file: false };
  const messages = Array.isArray(body.messages) ? body.messages : Array.isArray(body.input) ? body.input : [];
  for (const message of messages) {
    if (!message || typeof message !== "object") continue;
    const content = (message as Record<string, unknown>).content;
    if (!Array.isArray(content)) continue;
    for (const part of content) {
      if (!part || typeof part !== "object") continue;
      const item = part as Record<string, unknown>;
      const type = typeof item.type === "string" ? item.type.toLowerCase() : "";
      if (type.includes("image") || item.image_url) found.image = true;
      if (type.includes("video") || item.video_url) found.video = true;
      if (type.includes("file") || item.file) found.file = true;
    }
  }
  return found;
}

/** Build a provider-diverse OpenRouter model chain that supports this request's input. */
export function openRouterModelChain(primaryModel: string, body: Record<string, unknown>): string[] {
  const outputModalities = Array.isArray(body.modalities) ? body.modalities : [];
  if (outputModalities.includes("image") || /(?:^|\/)[^/]*image[^/]*$/i.test(primaryModel)) return [primaryModel];

  const input = inputKinds(body);
  let fallbackPool: readonly string[];
  if (input.file) fallbackPool = fileCapableFallbackModels;
  else if (input.video) fallbackPool = ["qwen/qwen3.7-flash", "rekaai/reka-edge", "openrouter/auto"];
  else if (input.image) fallbackPool = imageCapableFallbackModels;
  else if (body.tools || body.response_format) fallbackPool = [
    "qwen/qwen3.7-flash",
    "deepseek/deepseek-v4.1-flash-1214",
    "thinkingmachines/inkling-2-mini",
    "mistralai/mistral-5-nano",
    "meta-llama/llama-3.1-8b-instruct",
    "openrouter/auto",
  ];
  else fallbackPool = [...ERP_LLM_FALLBACK_MODELS, "openrouter/auto"];

  return [...new Set([primaryModel, ...fallbackPool])];
}

/** Replace OpenRouter's single model field with its native ordered model-fallback list. */
export function addOpenRouterModelFallbacks(body: Record<string, unknown>): Record<string, unknown> {
  if (Array.isArray(body.models) || typeof body.model !== "string" || !body.model.trim()) return body;
  const models = openRouterModelChain(body.model, body);
  if (models.length <= 1) return body;
  const request = { ...body };
  delete request.model;
  return { ...request, models };
}

/** Fail over for availability failures, never for credentials, billing or bad input. */
export function shouldFallbackLlm(error: unknown): boolean {
  const failure = error as { status?: number; name?: string; message?: string; code?: string; cause?: { code?: string } } | null;
  if (failure?.status) return [404, 408, 429, 500, 502, 503, 504].includes(failure.status);
  return failure?.name === 'TimeoutError' || failure?.name === 'AbortError'
    || ['ECONNRESET', 'ECONNREFUSED', 'ETIMEDOUT', 'EAI_AGAIN', 'ENOTFOUND'].includes(failure?.code || failure?.cause?.code || '')
    || /fetch failed|network error/i.test(failure?.message || '');
}

/** These endpoints do not support temperature; omit caller defaults from the wire. */
export function llmSamplingParameters(model: string, temperature?: number): { temperature?: number } {
  return /^openai\/gpt-6(?:[.-]|$)/.test(model)
    || /^anthropic\/claude-haiku-5\.5(?:$|:)/.test(model)
    || temperature === undefined ? {} : { temperature };
}
