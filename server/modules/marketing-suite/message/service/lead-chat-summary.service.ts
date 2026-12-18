import mongoose from "mongoose";
import { ERP_LLM_MODEL } from "../../../../../shared/llm-model";
import type { LeadChatSummary } from "../../../../../shared/marketing-suite/lead-chat-summary";
import { CRMTicketModel } from "../model/crm-ticket.model";
import { FBMessageModel } from "../model/fb-messenger.model";
import { ZaloMessageModel } from "../model/zalo-messenger.model";
import { TikTokMessageModel } from "../model/tiktok-messenger.model";
import { hasChatMessageOpenRouterKey, openrouterChat } from "../../shared/service/openrouter.service";
import { safeParseJson } from "../../shared/service/gemini/core";
import { broadcastEvent } from "../../shared/socket";

type ChatPlatform = "facebook" | "zalo" | "tiktok";

interface RawConversationMessage {
  _id?: unknown;
  messageId?: string;
  direction?: "inbound" | "outbound" | string;
  senderType?: "human" | "ai" | string;
  text?: string;
  ocrText?: string;
  isRecalled?: boolean;
  attachments?: Array<{ type?: string; url?: string; name?: string }>;
  timestamp?: Date | string;
}

export class LeadChatSummaryError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

const MAX_MESSAGES_PER_RUN = 80;
const MAX_LINE_CHARS = 500;
const inFlightSummaries = new Map<string, Promise<{ summary: LeadChatSummary; cached: boolean }>>();

function resolveConversationRef(lead: {
  sourcePlatform?: string;
  sourceConversationId?: string;
  telecomPlatform?: string;
  telecomConversationId?: string;
}): { platform: ChatPlatform; conversationId: string } | null {
  if (
    (lead.sourcePlatform === "facebook" || lead.sourcePlatform === "zalo" || lead.sourcePlatform === "tiktok")
    && typeof lead.sourceConversationId === "string"
    && lead.sourceConversationId.trim()
  ) {
    return { platform: lead.sourcePlatform, conversationId: lead.sourceConversationId.trim() };
  }
  if (
    (lead.telecomPlatform === "facebook" || lead.telecomPlatform === "zalo")
    && typeof lead.telecomConversationId === "string"
    && lead.telecomConversationId.trim()
  ) {
    return { platform: lead.telecomPlatform, conversationId: lead.telecomConversationId.trim() };
  }
  return null;
}

async function fetchConversationMessages(platform: ChatPlatform, conversationId: string): Promise<RawConversationMessage[]> {
  if (!mongoose.isValidObjectId(conversationId)) return [];
  const filter = { conversationId, isRecalled: { $ne: true } };
  const projection = "messageId direction senderType text +ocrText attachments timestamp isRecalled";
  if (platform === "facebook") {
    return FBMessageModel.find(filter).select(projection).sort({ timestamp: 1, _id: 1 }).lean() as Promise<RawConversationMessage[]>;
  }
  if (platform === "zalo") {
    return ZaloMessageModel.find(filter).select(projection).sort({ timestamp: 1, _id: 1 }).lean() as Promise<RawConversationMessage[]>;
  }
  return TikTokMessageModel.find(filter).select(projection).sort({ timestamp: 1, _id: 1 }).lean() as Promise<RawConversationMessage[]>;
}

function getMessageIdentifier(msg: RawConversationMessage): string {
  const id = typeof msg.messageId === "string" ? msg.messageId.trim() : "";
  if (id) return id;
  return msg._id ? String(msg._id) : "";
}

function formatTranscriptLine(msg: RawConversationMessage): string | null {
  const role = msg.direction === "inbound"
    ? "Khách hàng"
    : msg.senderType === "ai"
      ? "Bot AI"
      : "Nhân viên";

  const parts: string[] = [];
  const text = typeof msg.text === "string" ? msg.text.trim() : "";
  if (text) parts.push(text);
  const ocr = typeof msg.ocrText === "string" ? msg.ocrText.trim() : "";
  if (ocr) parts.push(`[Nội dung ảnh: ${ocr.slice(0, 220)}]`);
  if (!parts.length && Array.isArray(msg.attachments) && msg.attachments.length > 0) {
    const types = Array.from(new Set(msg.attachments.map((item) => item.type || "tệp")));
    if (types.every((type) => type === "sticker")) return null;
    parts.push(`[Đính kèm: ${types.join(", ")}]`);
  }
  if (!parts.length) return null;

  const content = parts.join(" ").replace(/\s+/g, " ").trim().slice(0, MAX_LINE_CHARS);
  return `[${role}]: ${content}`;
}

function sanitizeStringList(value: unknown, maxItems = 6, maxLen = 240): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of value) {
    if (typeof item !== "string") continue;
    const cleaned = item.replace(/\s+/g, " ").trim().slice(0, maxLen);
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(cleaned);
    if (result.length >= maxItems) break;
  }
  return result;
}

function sanitizeText(value: unknown, maxLen = 500): string {
  if (typeof value !== "string") return "";
  return value.replace(/\s+/g, " ").trim().slice(0, maxLen);
}

const SUMMARY_SYSTEM_PROMPT = [
  "Bạn là trợ lý CRM chuyên tóm tắt hội thoại tư vấn bán hàng bằng tiếng Việt.",
  "Chỉ dựa trên nội dung tin nhắn và bản tóm tắt trước đó (nếu có). Tuyệt đối KHÔNG suy diễn hoặc bịa đặt số tiền, số điện thoại, lịch hẹn hay cam kết không xuất hiện trong hội thoại.",
  "Phân biệt rõ: [Khách hàng] hỏi/yêu cầu gì, [Bot AI] đã tư vấn/thu thập gì, và [Nhân viên] đã trao đổi/chốt gì.",
  "Trả về DUY NHẤT một JSON object hợp lệ theo cấu trúc:",
  "{",
  '  "shortSummary": "1-2 câu ngắn gọn tóm tắt toàn bộ bối cảnh và trạng thái hiện tại của khách hàng",',
  '  "needs": ["nhu cầu / sản phẩm / dịch vụ khách quan tâm"],',
  '  "botAdvised": ["những điểm chính Bot AI đã tư vấn, báo giá hoặc thu thập được"],',
  '  "staffNotes": ["những điểm chính Nhân viên đã trao đổi, xác nhận hoặc hẹn với khách (để [] nếu nhân viên chưa nhắn)"],',
  '  "objections": ["điểm khách còn lăn tăn, hỏi thêm hoặc chưa chốt (để [] nếu không có)"],',
  '  "nextAction": "1 câu gợi ý bước tiếp theo cụ thể cho nhân viên sale"',
  "}",
].join("\n");

async function executeSummarizeLeadConversation(params: {
  companyCode: string;
  leadId: string;
  force?: boolean;
}): Promise<{ summary: LeadChatSummary; cached: boolean }> {
  const { companyCode, leadId, force = false } = params;
  if (!mongoose.isValidObjectId(leadId)) {
    throw new LeadChatSummaryError("ID Lead không hợp lệ.", 400);
  }

  const lead = await CRMTicketModel.findOne({ _id: leadId, companyCode })
    .select("customerName sourcePlatform sourceAccountId sourceConversationId telecomPlatform telecomConversationId answers collectionStatus chatSummary")
    .lean();
  if (!lead) {
    throw new LeadChatSummaryError("Không tìm thấy Lead.", 404);
  }

  const ref = resolveConversationRef(lead);
  if (!ref) {
    throw new LeadChatSummaryError("Lead này chưa liên kết với cuộc hội thoại nào để tóm tắt.", 400);
  }

  const allMessages = await fetchConversationMessages(ref.platform, ref.conversationId);
  const meaningfulMessages = allMessages.filter((msg) => formatTranscriptLine(msg) !== null);
  if (meaningfulMessages.length === 0) {
    throw new LeadChatSummaryError("Cuộc hội thoại chưa có nội dung tin nhắn để tóm tắt.", 400);
  }

  const latestMessage = meaningfulMessages[meaningfulMessages.length - 1];
  const latestMessageId = getMessageIdentifier(latestMessage);
  const latestTimestamp = latestMessage.timestamp ? new Date(latestMessage.timestamp) : new Date();
  const existingSummary = lead.chatSummary as LeadChatSummary | undefined;

  if (
    !force
    && existingSummary?.shortSummary
    && latestMessageId
    && existingSummary.lastMessageId === latestMessageId
  ) {
    return { summary: existingSummary, cached: true };
  }

  // Rolling summary: reuse previous summary + only new messages after lastMessageId
  let incrementalFromPrevious = false;
  let messagesToSummarize = meaningfulMessages;
  if (!force && existingSummary?.shortSummary && existingSummary.lastMessageId) {
    const prevIdx = meaningfulMessages.findIndex((msg) => getMessageIdentifier(msg) === existingSummary.lastMessageId);
    if (prevIdx >= 0 && prevIdx < meaningfulMessages.length - 1) {
      messagesToSummarize = meaningfulMessages.slice(prevIdx + 1);
      incrementalFromPrevious = true;
    }
  }

  if (messagesToSummarize.length > MAX_MESSAGES_PER_RUN) {
    messagesToSummarize = messagesToSummarize.slice(-MAX_MESSAGES_PER_RUN);
  }

  const transcript = messagesToSummarize
    .map((msg) => formatTranscriptLine(msg))
    .filter((line): line is string => Boolean(line))
    .join("\n");

  const collectedEntries = Object.entries((lead.answers || {}) as Record<string, string>)
    .filter(([k, v]) => !k.startsWith("__") && typeof v === "string" && v.trim())
    .slice(0, 20)
    .map(([k, v]) => `- ${k}: ${v.trim().slice(0, 120)}`)
    .join("\n");

  const userPromptParts: string[] = [];
  if (lead.customerName) {
    userPromptParts.push(`Tên khách hàng: ${lead.customerName}`);
  }
  if (collectedEntries) {
    userPromptParts.push(`Thông tin đã ghi nhận trên hồ sơ Lead:\n${collectedEntries}`);
  }
  if (incrementalFromPrevious && existingSummary) {
    userPromptParts.push(
      `Bản tóm tắt trước đó (hãy cập nhật và gộp thêm diễn biến mới, giữ nguyên thông tin còn đúng):\n${JSON.stringify({
        shortSummary: existingSummary.shortSummary,
        needs: existingSummary.needs,
        botAdvised: existingSummary.botAdvised,
        staffNotes: existingSummary.staffNotes,
        objections: existingSummary.objections,
        nextAction: existingSummary.nextAction,
      })}`,
    );
    userPromptParts.push(`Các tin nhắn mới phát sinh:\n${transcript}`);
  } else {
    userPromptParts.push(`Nội dung hội thoại:\n${transcript}`);
  }

  const aiResult = await openrouterChat({
    model: ERP_LLM_MODEL,
    jsonMode: true,
    maxTokens: 900,
    timeoutMs: 35_000,
    operation: "lead_chat_summary",
    messages: [
      { role: "system", content: SUMMARY_SYSTEM_PROMPT },
      { role: "user", content: userPromptParts.join("\n\n") },
    ],
  });

  const parsed = safeParseJson(aiResult.text || "") as Record<string, unknown> | null;
  const shortSummary = sanitizeText(parsed?.shortSummary, 600);
  if (!shortSummary) {
    throw new LeadChatSummaryError("AI chưa tạo được bản tóm tắt hợp lệ. Vui lòng thử lại.", 502);
  }

  const summary: LeadChatSummary = {
    shortSummary,
    needs: sanitizeStringList(parsed?.needs),
    botAdvised: sanitizeStringList(parsed?.botAdvised),
    staffNotes: sanitizeStringList(parsed?.staffNotes),
    objections: sanitizeStringList(parsed?.objections),
    nextAction: sanitizeText(parsed?.nextAction, 300),
    lastMessageId: latestMessageId || undefined,
    lastMessageAt: Number.isNaN(latestTimestamp.getTime()) ? undefined : latestTimestamp.toISOString(),
    messageCount: meaningfulMessages.length,
    updatedAt: new Date().toISOString(),
  };

  await CRMTicketModel.updateOne(
    { _id: leadId, companyCode },
    { $set: { chatSummary: summary } },
  );
  broadcastEvent("crm_leads_changed", { companyCode });

  return { summary, cached: false };
}

export async function summarizeLeadConversation(params: {
  companyCode: string;
  leadId: string;
  force?: boolean;
}): Promise<{ summary: LeadChatSummary; cached: boolean }> {
  const lockKey = `${params.companyCode}:${params.leadId}`;
  const existing = inFlightSummaries.get(lockKey);
  if (existing && !params.force) return existing;

  const task = executeSummarizeLeadConversation(params).finally(() => {
    if (inFlightSummaries.get(lockKey) === task) {
      inFlightSummaries.delete(lockKey);
    }
  });
  inFlightSummaries.set(lockKey, task);
  return task;
}

export function scheduleAutoLeadChatSummary(companyCode: string, leadId: string): void {
  if (!companyCode || !leadId || !hasChatMessageOpenRouterKey()) return;
  void summarizeLeadConversation({ companyCode, leadId, force: false }).catch((error) => {
    console.warn("[LeadChatSummary] Auto summary skipped:", error instanceof Error ? error.message : String(error));
  });
}
