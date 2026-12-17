import { createHash } from "node:crypto";
import type { AuthenticatedRequest } from "../middleware/auth";
import type { AssistantChatMessage } from "../../src/shared/assistant-document";
import type { AssistantReply } from "../../src/shared/assistant-workflow";
import { assistantRegenerationIndex, replaceAssistantAnswer } from "../../src/shared/assistant-regeneration";
import { AssistantSessionModel, AssistantTurnModel, ensureAssistantIndexes } from "./models";
import { actorScope } from "./workflows";
import { AssistantError } from "./policy";
import { getSettings } from "./settings";
import { answerAssistantChatTurn, answerAssistantResearchQuestion } from "./general-answer";
import { applyAssistantResponseRules } from "./reply-rules";
import { presentAssistantReply } from "./reply-presentation";
import { projectInstructionsForConversation } from "./projects";
import { readAssistantConversationFile, readAssistantConversationImages } from "./conversation-file";
import type { TurnInput, TurnExecutionControl } from "./service";

/** Regeneration never runs the business dispatcher or changes pending actions. */
export async function regenerateAssistantAnswer(req: AuthenticatedRequest, input: TurnInput, control: TurnExecutionControl): Promise<AssistantReply> {
  await ensureAssistantIndexes();
  const scope = { ...actorScope(req), branchId: req.user?.branchId || "" };
  const turnFilter = { ...scope, requestId: input.requestId };
  const digest = createHash("sha256").update(JSON.stringify({ ...input, conversationUpload: input.conversationUpload && {
    fileName: input.conversationUpload.fileName, digest: createHash("sha256").update(input.conversationUpload.buffer).digest("hex"),
  }, conversationUploads: input.conversationUploads?.map(file => ({ fileName: file.fileName, digest: createHash("sha256").update(file.buffer).digest("hex") })) })).digest("hex");
  let turn;
  try { turn = await AssistantTurnModel.create({ ...turnFilter, conversationId: input.conversationId, digest }); }
  catch (error) {
    if ((error as { code?: number }).code !== 11000) throw error;
    const cached = await AssistantTurnModel.findOne(turnFilter).lean();
    if (!cached || cached.digest !== digest) throw new AssistantError("Mã yêu cầu đã được dùng cho nội dung khác.", 409);
    return cached.result as AssistantReply || { status: "processing", reply: "Đang tạo lại câu trả lời." };
  }
  const sessionFilter = { ...scope, conversationId: input.conversationId };
  const session = await AssistantSessionModel.findOneAndUpdate({ ...sessionFilter, busy: false }, { $set: { busy: true, activeRequestId: input.requestId } }, { returnDocument: "after" });
  try {
    if (!session) throw new AssistantError("Cuộc trò chuyện đang bận hoặc không còn tồn tại. Hãy tải lại rồi thử lại.", 409);
    const messages = session.messages as AssistantChatMessage[];
    const target = input.regenerate!;
    const index = assistantRegenerationIndex(messages, target);
    if (index < 0) throw new AssistantError("Câu trả lời đã thay đổi hoặc không còn trong lịch sử. Hãy tải lại cuộc trò chuyện.", 409);
    let userIndex = index - 1;
    while (userIndex >= 0 && messages[userIndex].role !== "user") userIndex -= 1;
    if (userIndex < 0) throw new AssistantError("Không tìm thấy câu hỏi của câu trả lời này.", 409);
    const settings = await getSettings(req);
    let reply: AssistantReply;
    if (session.mode === "qa") {
      // An uploaded question must retain its original document/image context.
      if (messages[userIndex].attachmentRefs?.length && !input.conversationUpload && !input.conversationUploads?.length && !input.attachment) {
        throw new AssistantError("Không tìm thấy tệp gốc. Hãy đính kèm lại tệp trước khi tạo lại câu trả lời.", 409);
      }
      const fileContext = input.conversationUploads?.length
        ? await readAssistantConversationImages({ files: input.conversationUploads, req })
        : input.conversationUpload ? await readAssistantConversationFile({ ...input.conversationUpload, req }) : undefined;
      const projectInstructions = input.projectId ? await projectInstructionsForConversation(req, input.projectId, input.conversationId, messages[userIndex].content) : "";
      const question = messages[userIndex].content;
      const answerInput = {
        question,
        messages: messages.slice(0, userIndex),
        instructions: [settings.instructions, projectInstructions].filter(Boolean).join("\n"),
        responseRules: settings.responseRules,
        ...(fileContext ? { documentContext: fileContext.documentContext, visualAttachments: fileContext.visualAttachments } : input.attachment ? {
          documentContext: { title: input.attachment.fileName, version: 1, content: input.attachment },
        } : {}),
      };
      const answer = input.deepResearch ? await answerAssistantResearchQuestion(answerInput, "deep") : await answerAssistantChatTurn(answerInput);
      reply = { status: "completed", ...answer };
    } else {
      const original: AssistantReply = index === messages.length - 1 && session.lastReply
        ? session.lastReply as AssistantReply
        : { status: "completed", reply: messages[index].content, files: messages[index].files, sources: messages[index].sources, illustrations: messages[index].illustrations };
      reply = presentAssistantReply(await applyAssistantResponseRules(original, [settings.responseRules, "Diễn đạt lại câu trả lời, giữ nguyên kết quả, dữ liệu, câu hỏi bổ sung và yêu cầu xác nhận."].filter(Boolean).join("\n")));
    }
    control.signal?.throwIfAborted();
    if (await control.cancelled?.()) throw new AssistantError("Đã dừng tạo lại câu trả lời.", 409);
    const next = replaceAssistantAnswer(messages, target, { role: "assistant", content: reply.reply, ...(reply.files?.length ? { files: reply.files } : {}), ...(reply.sources?.length ? { sources: reply.sources } : {}), ...(reply.illustrations?.length ? { illustrations: reply.illustrations } : {}) });
    await AssistantSessionModel.updateOne({ ...sessionFilter, activeRequestId: input.requestId }, { $set: {
      messages: next,
      ...(index === messages.length - 1 ? { lastReply: reply } : {}),
      // Invalidate a summary that may describe the replaced answer.
      sessionMemory: "", sessionMemoryMessageCount: 0,
    }, $inc: { sessionMemoryVersion: 1 } });
    await AssistantTurnModel.updateOne({ _id: turn._id }, { $set: { status: "completed", result: reply } });
    return reply;
  } catch (error) {
    const failure: AssistantReply = { status: "failed", reply: error instanceof AssistantError ? error.message : "Chưa tạo lại được câu trả lời. Câu trả lời cũ vẫn được giữ nguyên, bạn thử lại nhé." };
    await AssistantTurnModel.updateOne({ _id: turn._id }, { $set: { status: "completed", result: failure } });
    throw error;
  } finally {
    if (session) await AssistantSessionModel.updateOne({ ...sessionFilter, activeRequestId: input.requestId }, { $set: { busy: false, activeRequestId: "" } });
  }
}
