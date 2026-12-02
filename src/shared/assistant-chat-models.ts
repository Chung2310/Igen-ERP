export const ASSISTANT_CHAT_MODELS = [
  { id: "openai/gpt-6-sol", label: "GPT 6 SOL", creditCost: 3.7 },
  { id: "openai/gpt-6-luna", label: "GPT 6 Luna", creditCost: 1 },
  { id: "google/gemini-3.8-flash", label: "Gemini 3.8 Flash", creditCost: 1.7 },
  { id: "deepseek/deepseek-v4.1-flash-1017", label: "DeepSeek V4 Flash", creditCost: 0.1 },
  { id: "deepseek/deepseek-v4-pro-0813", label: "DeepSeek V4 Pro", creditCost: 1.1 },
] as const;

export type AssistantChatModelId = typeof ASSISTANT_CHAT_MODELS[number]["id"];
export const DEFAULT_ASSISTANT_CHAT_MODEL: AssistantChatModelId = "openai/gpt-6-luna";

export function isAssistantChatModel(value: unknown): value is AssistantChatModelId {
  return typeof value === "string" && ASSISTANT_CHAT_MODELS.some(model => model.id === value);
}
