import type { AssistantChatMessage } from "./assistant-document";

// Count equal answers from the end so welcome messages and retained history limits
// do not shift the target. The server always derives the question from its history.
export interface AssistantRegenerationTarget { answer: string; occurrence: number; }

export function assistantRegenerationTarget(messages: AssistantChatMessage[], message: AssistantChatMessage): AssistantRegenerationTarget {
  const index = messages.indexOf(message);
  if (index < 0 || message.role !== "assistant") throw new Error("Không tìm thấy câu trả lời cần tạo lại.");
  return { answer: message.content, occurrence: messages.slice(index + 1).filter(item => item.role === "assistant" && item.content === message.content).length };
}

export function assistantRegenerationIndex(messages: AssistantChatMessage[], target: AssistantRegenerationTarget): number {
  let occurrence = 0;
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    if (messages[index].role === "assistant" && messages[index].content === target.answer) {
      if (occurrence === target.occurrence) return index;
      occurrence += 1;
    }
  }
  return -1;
}

export function replaceAssistantAnswer(messages: AssistantChatMessage[], target: AssistantRegenerationTarget, answer: AssistantChatMessage): AssistantChatMessage[] {
  const index = assistantRegenerationIndex(messages, target);
  if (index < 0) return messages;
  return messages.map((message, at) => at === index ? { ...answer, createdAt: message.createdAt } : message);
}
