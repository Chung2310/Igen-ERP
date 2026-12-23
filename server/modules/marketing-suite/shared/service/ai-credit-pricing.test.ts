import { describe, expect, test } from "vitest";
import { getAiCreditCost, normalizeAiCreditAmount } from "./ai-credit-pricing";
import { ASSISTANT_CHAT_MODELS, DEFAULT_ASSISTANT_CHAT_MODEL, isAssistantChatModel } from "../../../../../src/shared/assistant-chat-models";

describe("AI credit prices", () => {
  test("charges Assistant business operations at 0.1 Credit each", () => {
    expect(getAiCreditCost("assistant_operation", "hr.employee.create")).toBe(0.1);
  });

  test.each([
    ["openai/gpt-6-sol", 3.7],
    ["openai/gpt-6-luna", 1],
    ["google/gemini-3.8-flash", 1.7],
    ["deepseek/deepseek-v4.1-flash-1017", 0.1],
    ["deepseek/deepseek-v4-pro-0813", 1.1],
  ])("charges %s at %s Credit per chat call", (model, expected) => {
    expect(getAiCreditCost("text", model)).toBe(expected);
  });

  test("offers every priced chat model and uses Luna by default", () => {
    expect(ASSISTANT_CHAT_MODELS.map(model => [model.id, model.creditCost])).toEqual([
      ["openai/gpt-6-sol", 3.7],
      ["openai/gpt-6-luna", 1],
      ["google/gemini-3.8-flash", 1.7],
      ["deepseek/deepseek-v4.1-flash-1017", 0.1],
      ["deepseek/deepseek-v4-pro-0813", 1.1],
    ]);
    expect(DEFAULT_ASSISTANT_CHAT_MODEL).toBe("openai/gpt-6-luna");
    expect(isAssistantChatModel("google/gemini-3.8-flash")).toBe(true);
    expect(isAssistantChatModel("openrouter/free-model")).toBe(false);
  });

  test("prices supported image tiers per generated image and keeps unspecified image work at its existing unit", () => {
    expect(getAiCreditCost("image", "google/gemini-nano-banana-2.1", { resolution: "1K" })).toBe(2);
    expect(getAiCreditCost("image", "google/gemini-nano-banana-2.1", { resolution: "2K" })).toBe(3);
    expect(getAiCreditCost("image", "google/gemini-3-pro-image", { resolution: "2K" })).toBe(5);
    expect(getAiCreditCost("image", "google/gemini-3.1-flash-lite-image", { resolution: "1K" })).toBe(1);
  });

  test("prices videos by requested duration for the named video models", () => {
    expect(getAiCreditCost("video", "google/gemini-omni-1.2-flash", { resolution: "1080p", durationSeconds: 8 })).toBe(24);
    expect(getAiCreditCost("video", "heygen:avatar_iii", { durationSeconds: 10 })).toBeCloseTo(2.9);
    expect(getAiCreditCost("video", "heygen:heygen-avatar-6-turbo", { durationSeconds: 10 })).toBe(14.5);
    expect(getAiCreditCost("video", "heygen:avatar_v", { durationSeconds: 10 })).toBe(10.4);
    expect(getAiCreditCost("video", "heygen:avatar_v")).toBe(1.04);
    expect(getAiCreditCost("video", "google/gemini-omni-1.2-flash", { resolution: "720p", durationSeconds: 8 })).toBe(1);
  });

  test.each([
    ["eleven_v4", 1_000, 3.24],
    ["eleven_v4_turbo", 1_000, 1.62],
    ["eleven_turbo_v2_5", 500, 1],
    ["eleven_v4", 100, 1],
  ])("prices ElevenLabs model %s for %s characters at %s credits", (model, characterCount, expected) => {
    expect(getAiCreditCost("voice", model, { characterCount })).toBe(expected);
  });

  test("keeps model-based credit amounts at hundredths without fractional drift", () => {
    expect(normalizeAiCreditAmount(0.1)).toBe(0.1);
    expect(normalizeAiCreditAmount(3.7)).toBe(3.7);
    expect(normalizeAiCreditAmount(1.01)).toBe(1.01);
    expect(getAiCreditCost("video", "heygen:avatar_iii", { durationSeconds: 1 })).toBe(0.29);
    expect(() => normalizeAiCreditAmount(1.001)).toThrow("bước 0,01");
  });
});
