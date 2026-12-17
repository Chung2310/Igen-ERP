import { expect, it } from "vitest";
import { assistantRegenerationTarget, replaceAssistantAnswer } from "./assistant-regeneration";
import type { AssistantChatMessage } from "./assistant-document";

it("distinguishes identical answers and retains other turns and original chronology", () => {
  const messages: AssistantChatMessage[] = [
    { role: "user", content: "Câu hỏi một" },
    { role: "assistant", content: "Giống nhau", createdAt: "2026-01-01", feedback: { rating: 1 } },
    { role: "user", content: "Câu hỏi hai" },
    { role: "assistant", content: "Giống nhau" },
  ];
  const target = assistantRegenerationTarget(messages, messages[1]);
  expect(target.occurrence).toBe(1);
  const result = replaceAssistantAnswer(messages, target, { role: "assistant", content: "Đã tạo lại", createdAt: "2026-12-17" });
  expect(result.map(item => item.content)).toEqual(["Câu hỏi một", "Đã tạo lại", "Câu hỏi hai", "Giống nhau"]);
  expect(result[1].createdAt).toBe("2026-01-01");
  expect(result[1]).not.toHaveProperty("feedback");
  expect(result[3]).toBe(messages[3]);
});

it("does not append an answer when the original target is missing", () => {
  const messages: AssistantChatMessage[] = [{ role: "assistant", content: "Đã đổi" }];
  expect(replaceAssistantAnswer(messages, { answer: "Cũ", occurrence: 0 }, { role: "assistant", content: "Mới" })).toBe(messages);
});
