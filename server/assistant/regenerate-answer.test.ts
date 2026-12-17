import { beforeEach, expect, it, vi } from "vitest";
import { regenerateAssistantAnswer } from "./regenerate-answer";
import type { TurnInput } from "./service";
import type { AssistantChatMessage } from "../../src/shared/assistant-document";

const mocks = vi.hoisted(() => ({
  session: vi.fn(), update: vi.fn(), create: vi.fn(), turn: vi.fn(), turnUpdate: vi.fn(),
  answer: vi.fn(), rewrite: vi.fn(), file: vi.fn(), settings: vi.fn(),
}));
vi.mock("./models", () => ({
  ensureAssistantIndexes: vi.fn(),
  AssistantSessionModel: { findOneAndUpdate: mocks.session, updateOne: mocks.update },
  AssistantTurnModel: { create: mocks.create, findOne: mocks.turn, updateOne: mocks.turnUpdate },
}));
vi.mock("./workflows", () => ({ actorScope: () => ({ userId: "user", companyCode: "COMPANY" }) }));
vi.mock("./settings", () => ({ getSettings: mocks.settings }));
vi.mock("./general-answer", () => ({ answerAssistantChatTurn: mocks.answer, answerAssistantResearchQuestion: mocks.answer }));
vi.mock("./reply-rules", () => ({ applyAssistantResponseRules: mocks.rewrite }));
vi.mock("./projects", () => ({ projectInstructionsForConversation: async () => "" }));
vi.mock("./conversation-file", () => ({ readAssistantConversationFile: mocks.file, readAssistantConversationImages: mocks.file }));

const req = { user: { id: "user", companyCode: "COMPANY", branchId: "branch" }, headers: {} } as never;
const originalMessages: AssistantChatMessage[] = [
  { role: "user", content: "Viết lời chào", createdAt: "2026-01-01T00:00:00Z" },
  { role: "assistant", content: "Lời chào cũ", createdAt: "2026-01-01T00:00:01Z", feedback: { rating: 1 } },
  { role: "user", content: "Câu hỏi phía sau" },
  { role: "assistant", content: "Trả lời phía sau" },
];
const input: TurnInput = { conversationId: "conversation", requestId: "regeneration", mode: "qa", text: "Viết lời chào", regenerate: { answer: "Lời chào cũ", occurrence: 0 } };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.create.mockReset().mockResolvedValue({ _id: "turn" });
  mocks.session.mockResolvedValue({ messages: structuredClone(originalMessages), mode: "qa", messageCount: 4, lastReply: { status: "completed", reply: "Trả lời phía sau" } });
  mocks.update.mockResolvedValue({ matchedCount: 1 });
  mocks.answer.mockReset().mockResolvedValue({ reply: "Lời chào mới" });
  mocks.rewrite.mockImplementation(async reply => reply);
  mocks.settings.mockResolvedValue({ instructions: "", responseRules: "" });
  mocks.file.mockResolvedValue({ documentContext: { title: "file.pdf", version: 1, content: "Nội dung tệp" } });
});

it("replaces an older answer in persisted history using only context preceding its question", async () => {
  await expect(regenerateAssistantAnswer(req, input, {})).resolves.toMatchObject({ reply: "Lời chào mới" });
  expect(mocks.answer).toHaveBeenCalledWith(expect.objectContaining({ question: "Viết lời chào", messages: [] }));
  const update = mocks.update.mock.calls.find(([, update]) => update.$set.messages)?.[1].$set;
  expect(update.messages.map((message: AssistantChatMessage) => message.content)).toEqual(["Viết lời chào", "Lời chào mới", "Câu hỏi phía sau", "Trả lời phía sau"]);
  expect(update.messages[1].createdAt).toBe(originalMessages[1].createdAt);
  expect(update.messages[1]).not.toHaveProperty("feedback");
  expect(update).not.toHaveProperty("lastReply");
  expect(update).not.toHaveProperty("messageCount");
  expect(update).not.toHaveProperty("pending");
  expect(mocks.session.mock.calls[0][0]).toMatchObject({ userId: "user", companyCode: "COMPANY", branchId: "branch", conversationId: "conversation", busy: false });
});

it("updates the latest reply without adding a second question or answer", async () => {
  mocks.session.mockResolvedValue({ mode: "qa", messages: originalMessages.slice(0, 2) });
  await regenerateAssistantAnswer(req, input, {});
  const update = mocks.update.mock.calls.find(([, update]) => update.$set.messages)?.[1].$set;
  expect(update.messages).toHaveLength(2);
  expect(update.lastReply).toMatchObject({ reply: "Lời chào mới" });
});

it("returns a cached regeneration on a repeated request without invoking AI again", async () => {
  await regenerateAssistantAnswer(req, input, {});
  const digest = mocks.create.mock.calls[0][0].digest;
  mocks.create.mockRejectedValueOnce({ code: 11000 });
  mocks.turn.mockReturnValue({ lean: async () => ({ digest, result: { status: "completed", reply: "Lời chào mới" } }) });
  await expect(regenerateAssistantAnswer(req, input, {})).resolves.toMatchObject({ reply: "Lời chào mới" });
  expect(mocks.answer).toHaveBeenCalledTimes(1);
  expect(mocks.session).toHaveBeenCalledTimes(1);
});

it.each(["stale", "provider", "aborted"])("preserves original history and releases the session on %s failure", async kind => {
  if (kind === "provider") mocks.answer.mockRejectedValueOnce(new Error("Provider unavailable"));
  const controller = new AbortController();
  if (kind === "aborted") controller.abort();
  await expect(regenerateAssistantAnswer(req, kind === "stale" ? { ...input, regenerate: { answer: "Không tồn tại", occurrence: 0 } } : input, { signal: controller.signal })).rejects.toThrow();
  expect(mocks.update.mock.calls.some(([, update]) => update.$set.messages)).toBe(false);
  expect(mocks.update).toHaveBeenLastCalledWith(expect.objectContaining({ activeRequestId: input.requestId }), { $set: { busy: false, activeRequestId: "" } });
});

it("reuses the uploaded document when regenerating an attached question", async () => {
  mocks.session.mockResolvedValue({ mode: "qa", messages: [{ ...originalMessages[0], attachmentRefs: [{ id: "file", fileName: "file.pdf" }] }, originalMessages[1]] });
  await regenerateAssistantAnswer(req, { ...input, conversationUpload: { buffer: Buffer.from("document"), fileName: "file.pdf" } }, {});
  expect(mocks.answer).toHaveBeenCalledWith(expect.objectContaining({ documentContext: { title: "file.pdf", version: 1, content: "Nội dung tệp" } }));
});

it("keeps business confirmation controls and only rewrites the existing reply", async () => {
  const lastReply = { status: "confirmation", reply: "Bạn xác nhận nhé.", action: { id: "preview", title: "Tạo nhân sự", values: [] } };
  mocks.session.mockResolvedValue({ mode: "work", messages: [originalMessages[0], { role: "assistant", content: lastReply.reply }], lastReply });
  await regenerateAssistantAnswer(req, { ...input, mode: "work", regenerate: { answer: lastReply.reply, occurrence: 0 } }, {});
  expect(mocks.answer).not.toHaveBeenCalled();
  expect(mocks.rewrite).toHaveBeenCalledWith(lastReply, expect.any(String));
  const update = mocks.update.mock.calls.find(([, update]) => update.$set.messages)?.[1].$set;
  expect(update.lastReply.status).toBe("confirmation");
  expect(update.lastReply.action).toEqual(lastReply.action);
  expect(update).not.toHaveProperty("pending");
});
