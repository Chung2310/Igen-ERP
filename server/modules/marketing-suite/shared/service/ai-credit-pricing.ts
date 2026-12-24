export type AiCreditPricingOptions = {
  resolution?: string;
  durationSeconds?: number;
  characterCount?: number;
  creditCost?: number;
};

export const AI_CREDIT_PRICES = {
  assistantOperation: 0.1,
  chat: {
    "openai/gpt-6-sol": 3.7,
    "openai/gpt-6-luna": 1,
    "google/gemini-3.8-flash": 1.7,
    "deepseek/deepseek-v4-flash": 0.1,
    "deepseek/deepseek-v4-pro": 1.1,
  },
  image: {
    nanoBanana21_1k: 2,
    nanoBanana21_2k: 3,
    nanoBananaPro_2k: 5,
  },
  video: {
    geminiOmni1080pPerSecond: 3,
    heygenAvatar6TurboPerSecond: 1.45,
    heygenAvatarIIIperSecond: 0.29,
    heygenAveragePerSecond: 1.04,
  },
  voice: {
    elevenLabsV4PerThousandCharacters: 3.24,
    elevenLabsTurboPerThousandCharacters: 1.62,
  },
} as const;

function roundCredit(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function normalizedModel(model: string): string {
  return model.trim().toLowerCase().replace(/:[^/]+$/, "");
}

function resolutionOf(value?: string): string {
  const resolution = String(value || "1K").trim().toLowerCase();
  return resolution === "4k" ? "4K" : resolution === "2k" ? "2K" : resolution === "1080p" ? "1080p" : "1K";
}

function chatModelPrice(model: string): number | undefined {
  const id = normalizedModel(model);
  if (/^openai\/gpt-6(?:\.\d+)?-sol(?:$|-)/.test(id)) return AI_CREDIT_PRICES.chat["openai/gpt-6-sol"];
  if (/^openai\/gpt-6(?:\.\d+)?-luna(?:$|-)/.test(id)) return AI_CREDIT_PRICES.chat["openai/gpt-6-luna"];
  if (/^google\/gemini-3\.8-flash(?:$|-)/.test(id)) return AI_CREDIT_PRICES.chat["google/gemini-3.8-flash"];
  if (/^deepseek\/deepseek-v4(?:\.\d+)?-flash(?:$|-)/.test(id)) return AI_CREDIT_PRICES.chat["deepseek/deepseek-v4-flash"];
  if (/^deepseek\/deepseek-v4(?:\.\d+)?-pro(?:$|-)/.test(id)) return AI_CREDIT_PRICES.chat["deepseek/deepseek-v4-pro"];
  return undefined;
}

/** Prices one AI call or executed Assistant operation. Unlisted call types retain their 1-credit price. */
export function getAiCreditCost(kind: string, model: string, options: AiCreditPricingOptions = {}): number {
  if (options.creditCost !== undefined) return normalizeAiCreditAmount(options.creditCost);
  const id = normalizedModel(model);
  if (kind === "assistant_operation") return AI_CREDIT_PRICES.assistantOperation;
  if (kind === "text") return chatModelPrice(id) ?? 1;

  if (["voice", "voice_preview", "audio"].includes(kind) && /eleven/.test(id)) {
    const modelPrice = /turbo|flash/.test(id)
      ? AI_CREDIT_PRICES.voice.elevenLabsTurboPerThousandCharacters
      : AI_CREDIT_PRICES.voice.elevenLabsV4PerThousandCharacters;
    const characters = Number.isFinite(options.characterCount) ? Math.max(0, Math.floor(Number(options.characterCount))) : 0;
    return Math.max(1, roundCredit(modelPrice * characters / 1_000));
  }

  if (kind === "image") {
    const resolution = resolutionOf(options.resolution);
    if (/gemini-(?:3-pro-image|nano-banana-pro)|banana-pro/.test(id)) {
      return resolution === "2K" ? AI_CREDIT_PRICES.image.nanoBananaPro_2k : 1;
    }
    if (/gemini-nano-banana-2\.1|gemini-banana-flash|banana-2\.1/.test(id)) {
      return resolution === "2K" ? AI_CREDIT_PRICES.image.nanoBanana21_2k : AI_CREDIT_PRICES.image.nanoBanana21_1k;
    }
    return 1;
  }

  if (kind === "video") {
    const duration = Number.isFinite(options.durationSeconds) ? Math.max(0, Number(options.durationSeconds)) : 0;
    if (/heygen/.test(id)) {
      const heygenModel = model.trim().toLowerCase();
      const perSecond = /avatar-6-turbo/.test(heygenModel)
        ? AI_CREDIT_PRICES.video.heygenAvatar6TurboPerSecond
        : /avatar_iii/.test(heygenModel)
          ? AI_CREDIT_PRICES.video.heygenAvatarIIIperSecond
          : AI_CREDIT_PRICES.video.heygenAveragePerSecond;
      const amount = duration > 0 ? perSecond * duration : perSecond;
      return roundCredit(amount);
    }
    if (/google\/gemini-omni-1\.2-flash/.test(id) && resolutionOf(options.resolution) === "1080p") {
      return duration > 0 ? AI_CREDIT_PRICES.video.geminiOmni1080pPerSecond * duration : AI_CREDIT_PRICES.video.geminiOmni1080pPerSecond;
    }
  }

  return 1;
}

export function normalizeAiCreditAmount(value: number): number {
  if (!Number.isFinite(value) || value <= 0) throw new Error("Chi phí Credit AI phải lớn hơn 0.");
  const rounded = roundCredit(value);
  if (Math.abs(value - rounded) > 1e-8) throw new Error("Chi phí Credit AI chỉ hỗ trợ bước 0,01.");
  return rounded;
}
