import { AI_REPLY_PRIMARY_MODEL, AI_REPLY_FALLBACK_MODEL } from "../../../../../shared/marketing-suite/ai-reply-models";
import { openrouterChat, type OpenRouterChatParams } from "../../shared/service/openrouter.service.ts";

export function extractJsonPayload(raw: string): string {
  const trimmed = String(raw || "").trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  if (candidate.startsWith("{") || candidate.startsWith("[")) return candidate;
  const firstBrace = candidate.indexOf("{");
  const lastBrace = candidate.lastIndexOf("}");
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    return candidate.slice(firstBrace, lastBrace + 1);
  }
  return candidate;
}

/** Saved account models cannot override the customer-reply model policy. */
export async function generateReplyCompletion(params: Omit<OpenRouterChatParams, "model" | "keyScope">) {
  const generate = async (model: string) => {
    const response = await openrouterChat({ ...params, model, keyScope: "chat-message" });
    if (params.jsonMode || params.responseSchema) {
      const cleaned = extractJsonPayload(response.text);
      JSON.parse(cleaned);
      return { ...response, text: cleaned };
    }
    return response;
  };
  try {
    return await generate(AI_REPLY_PRIMARY_MODEL);
  } catch (error) {
    console.warn(`[AI Reply] ${AI_REPLY_PRIMARY_MODEL} failed; falling back to ${AI_REPLY_FALLBACK_MODEL}:`, error instanceof Error ? error.message : String(error));
    return generate(AI_REPLY_FALLBACK_MODEL);
  }
}
