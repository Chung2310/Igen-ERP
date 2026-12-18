import { beforeEach, describe, expect, it, vi } from "vitest";
import mongoose from "mongoose";

const mocks = vi.hoisted(() => ({
  findOneLead: vi.fn(),
  updateOneLead: vi.fn(),
  findFbMessages: vi.fn(),
  openrouterChat: vi.fn(),
  broadcastEvent: vi.fn(),
}));

vi.mock("../model/crm-ticket.model", () => ({
  CRMTicketModel: {
    findOne: (...args: unknown[]) => ({
      select: () => ({ lean: () => mocks.findOneLead(...args) }),
    }),
    updateOne: (...args: unknown[]) => mocks.updateOneLead(...args),
  },
}));

vi.mock("../model/fb-messenger.model", () => ({
  FBMessageModel: {
    find: (...args: unknown[]) => ({
      select: () => ({
        sort: () => ({ lean: () => mocks.findFbMessages(...args) }),
      }),
    }),
  },
}));

vi.mock("../model/zalo-messenger.model", () => ({
  ZaloMessageModel: { find: vi.fn() },
}));

vi.mock("../model/tiktok-messenger.model", () => ({
  TikTokMessageModel: { find: vi.fn() },
}));

vi.mock("../../shared/service/openrouter.service", () => ({
  hasChatMessageOpenRouterKey: () => true,
  openrouterChat: (...args: unknown[]) => mocks.openrouterChat(...args),
}));

vi.mock("../../shared/socket", () => ({
  broadcastEvent: (...args: unknown[]) => mocks.broadcastEvent(...args),
}));

import { LeadChatSummaryError, summarizeLeadConversation } from "./lead-chat-summary.service";
import { ERP_LLM_MODEL } from "../../../../../shared/llm-model";

describe("lead-chat-summary.service", () => {
  const leadId = new mongoose.Types.ObjectId().toHexString();
  const conversationId = new mongoose.Types.ObjectId().toHexString();

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.updateOneLead.mockResolvedValue({ acknowledged: true });
  });

  it("summarizes conversation with role labels and OCR text using openai/gpt-6-luna", async () => {
    mocks.findOneLead.mockResolvedValue({
      _id: leadId,
      customerName: "Nguyễn Minh Anh",
      sourcePlatform: "facebook",
      sourceAccountId: "page_1",
      sourceConversationId: conversationId,
      answers: { nhu_cau: "Gói chăm sóc da" },
    });
    mocks.findFbMessages.mockResolvedValue([
      {
        messageId: "m1",
        direction: "inbound",
        text: "Cho em hỏi gói chăm sóc da giá sao ạ?",
        ocrText: "Ảnh bảng giá 1.500.000đ",
        timestamp: new Date("2026-12-18T03:00:00Z"),
      },
      {
        messageId: "m2",
        direction: "outbound",
        senderType: "ai",
        text: "Dạ gói cơ bản bên em là 1.500.000đ, anh/chị cho em xin SĐT ạ.",
        timestamp: new Date("2026-12-18T03:01:00Z"),
      },
      {
        messageId: "m3",
        direction: "outbound",
        senderType: "human",
        text: "Em đã giữ lịch 14h chiều nay cho mình nhé.",
        timestamp: new Date("2026-12-18T03:05:00Z"),
      },
    ]);
    mocks.openrouterChat.mockResolvedValue({
      text: JSON.stringify({
        shortSummary: "Khách hỏi gói chăm sóc da 1.500.000đ và đã được nhân viên giữ lịch 14h chiều nay.",
        needs: ["Gói chăm sóc da cơ bản"],
        botAdvised: ["Báo giá gói cơ bản 1.500.000đ và xin SĐT"],
        staffNotes: ["Đã giữ lịch hẹn 14h chiều nay"],
        objections: [],
        nextAction: "Nhắc lịch hẹn 14h và xác nhận SĐT khách hàng.",
      }),
    });

    const result = await summarizeLeadConversation({ companyCode: "SPA01", leadId });

    expect(result.cached).toBe(false);
    expect(result.summary.shortSummary).toContain("1.500.000đ");
    expect(result.summary.lastMessageId).toBe("m3");
    expect(result.summary.messageCount).toBe(3);

    const callArg = mocks.openrouterChat.mock.calls[0][0];
    expect(callArg.model).toBe(ERP_LLM_MODEL);
    const userPrompt = String(callArg.messages[1].content);
    expect(userPrompt).toContain("[Khách hàng]: Cho em hỏi gói chăm sóc da giá sao ạ? [Nội dung ảnh: Ảnh bảng giá 1.500.000đ]");
    expect(userPrompt).toContain("[Bot AI]: Dạ gói cơ bản bên em là 1.500.000đ");
    expect(userPrompt).toContain("[Nhân viên]: Em đã giữ lịch 14h chiều nay");

    expect(mocks.updateOneLead).toHaveBeenCalledWith(
      { _id: leadId, companyCode: "SPA01" },
      { $set: { chatSummary: expect.objectContaining({ lastMessageId: "m3", messageCount: 3 }) } },
    );
    expect(mocks.broadcastEvent).toHaveBeenCalledWith("crm_leads_changed", { companyCode: "SPA01" });
  });

  it("returns cached summary without calling AI when no new messages exist", async () => {
    const cachedSummary = {
      shortSummary: "Khách đã chốt lịch 14h.",
      needs: ["Chăm sóc da"],
      botAdvised: ["Báo giá"],
      staffNotes: [],
      objections: [],
      nextAction: "Gọi xác nhận.",
      lastMessageId: "m2",
      messageCount: 2,
      updatedAt: "2026-12-18T03:02:00.000Z",
    };
    mocks.findOneLead.mockResolvedValue({
      _id: leadId,
      customerName: "Nguyễn Minh Anh",
      sourcePlatform: "facebook",
      sourceConversationId: conversationId,
      chatSummary: cachedSummary,
    });
    mocks.findFbMessages.mockResolvedValue([
      { messageId: "m1", direction: "inbound", text: "Hi", timestamp: new Date("2026-12-18T03:00:00Z") },
      { messageId: "m2", direction: "outbound", senderType: "ai", text: "Chào bạn", timestamp: new Date("2026-12-18T03:01:00Z") },
    ]);

    const result = await summarizeLeadConversation({ companyCode: "SPA01", leadId });

    expect(result.cached).toBe(true);
    expect(result.summary).toEqual(cachedSummary);
    expect(mocks.openrouterChat).not.toHaveBeenCalled();
  });

  it("uses incremental rolling prompt when new messages arrive after lastMessageId", async () => {
    mocks.findOneLead.mockResolvedValue({
      _id: leadId,
      customerName: "Nguyễn Minh Anh",
      sourcePlatform: "facebook",
      sourceConversationId: conversationId,
      chatSummary: {
        shortSummary: "Khách hỏi giá gói da.",
        needs: ["Gói da"],
        botAdvised: ["Báo giá 1.5tr"],
        staffNotes: [],
        objections: [],
        nextAction: "Xin SĐT",
        lastMessageId: "m1",
        messageCount: 1,
        updatedAt: "2026-12-18T03:00:00.000Z",
      },
    });
    mocks.findFbMessages.mockResolvedValue([
      { messageId: "m1", direction: "inbound", text: "Tin cũ không cần gửi lại", timestamp: new Date("2026-12-18T03:00:00Z") },
      { messageId: "m2", direction: "inbound", text: "SĐT của em là 0912345678", timestamp: new Date("2026-12-18T03:05:00Z") },
    ]);
    mocks.openrouterChat.mockResolvedValue({
      text: JSON.stringify({
        shortSummary: "Khách hỏi giá gói da và đã để lại SĐT 0912345678.",
        needs: ["Gói da"],
        botAdvised: ["Báo giá 1.5tr"],
        staffNotes: [],
        objections: [],
        nextAction: "Gọi tư vấn qua 0912345678.",
      }),
    });

    const result = await summarizeLeadConversation({ companyCode: "SPA01", leadId });

    expect(result.cached).toBe(false);
    expect(result.summary.lastMessageId).toBe("m2");
    expect(result.summary.messageCount).toBe(2);
    const userPrompt = String(mocks.openrouterChat.mock.calls[0][0].messages[1].content);
    expect(userPrompt).toContain("Bản tóm tắt trước đó");
    expect(userPrompt).toContain("SĐT của em là 0912345678");
    expect(userPrompt).not.toContain("Tin cũ không cần gửi lại");
  });

  it("throws 400 when lead has no linked conversation", async () => {
    mocks.findOneLead.mockResolvedValue({
      _id: leadId,
      customerName: "Khách Excel",
    });

    await expect(summarizeLeadConversation({ companyCode: "SPA01", leadId }))
      .rejects.toMatchObject({ status: 400 } satisfies Partial<LeadChatSummaryError>);
  });
});
