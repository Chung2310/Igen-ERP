import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { CRMTicketModel } from "../../../model/crm-ticket.model";
import { generateReplyCompletion } from "../../ai-reply-provider";
import { pageIntakeFlow } from "./page-intake";

vi.mock("../../ai-reply-provider", () => ({ generateReplyCompletion: vi.fn() }));
vi.mock("../../page-customer.service", () => ({ PAGE_CUSTOMER_NOTES_KEY: "__customer_notes", savePageCustomer: vi.fn() }));
vi.mock("../../lead-chat-summary.service", () => ({ scheduleAutoLeadChatSummary: vi.fn() }));
vi.mock("../../../../shared/socket", () => ({ broadcastEvent: vi.fn() }));

let mongo: MongoMemoryServer;
beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await CRMTicketModel.init();
}, 120000);

afterAll(async () => {
  await mongoose.disconnect();
  await mongo?.stop();
});

it("persists a consultation lead before contact details and enriches it once on repeated delivery", async () => {
  const input = {
    companyCode: "SHOP", pageId: "PAGE", conversationId: "CHAT", imageUrls: [],
    intakeProfile: { _id: "P", version: 1, goal: "Tư vấn", completionMessage: "Cảm ơn.", fields: [
      { key: "ho_va_ten", label: "Họ và tên", question: "Cho em xin tên ạ?" },
      { key: "so_dien_thoai", label: "Số điện thoại", question: "Cho em xin số điện thoại ạ?" },
      { key: "nhu_cau", label: "Nhu cầu", question: "Mình cần tư vấn gì ạ?" },
    ] },
  };
  const extraction = vi.mocked(generateReplyCompletion);
  await pageIntakeFlow.process({ ...input, messageId: "1", message: "Xin chào" });
  expect(extraction).not.toHaveBeenCalled();
  expect(await CRMTicketModel.countDocuments({ companyCode: "SHOP" })).toBe(0);

  const need = "Quản lý kho cho 3 cửa hàng vật liệu xây dựng";
  extraction.mockResolvedValueOnce({ text: JSON.stringify({ __lead_intent: true, nhu_cau: need, so_dien_thoai: "0912345678" }) });
  await pageIntakeFlow.process({ ...input, messageId: "2", message: "Tôi cần tư vấn. " + need });
  const first = await CRMTicketModel.findOne({ companyCode: "SHOP" }).lean();
  expect(first).toMatchObject({ companyCode: "SHOP", collectionStatus: "collecting", answers: { nhu_cau: need } });
  expect(first?.phone).toBeFalsy();

  extraction.mockResolvedValueOnce({ text: JSON.stringify({ ho_va_ten: "Nguyễn Văn An", so_dien_thoai: "0901234567" }) });
  const contact = { ...input, messageId: "3", message: "Tôi tên Nguyễn Văn An, số điện thoại 0901234567" };
  await pageIntakeFlow.process(contact);
  await pageIntakeFlow.process(contact);
  expect(extraction).toHaveBeenCalledTimes(2);
  expect(await CRMTicketModel.countDocuments({ companyCode: "SHOP" })).toBe(1);
  expect(await CRMTicketModel.findById(first?._id).lean()).toMatchObject({
    collectionStatus: "complete", customerName: "Nguyễn Văn An", phone: "0901234567",
    answers: { nhu_cau: need, so_dien_thoai: "0901234567" },
  });
});

it("saves a standalone phone without AI even when telecom fields are missing", async () => {
  const extraction = vi.mocked(generateReplyCompletion).mockClear();
  const fields = [
    ["ho_va_ten", "Họ và tên"], ["so_dien_thoai", "Số điện thoại"], ["nhu_cau", "Nhu cầu"],
    ["ma_hop_dong", "Mã hợp đồng"], ["dia_chi", "Địa chỉ"], ["dich_vu", "Dịch vụ"], ["nha_mang", "Nhà mạng"],
  ].map(([key, label]) => ({ key, label, question: label + "?", required: true }));
  await pageIntakeFlow.process({
    companyCode: "TEL", pageId: "PAGE", conversationId: "CHAT", messageId: "1",
    message: "0987654321", imageUrls: [],
    intakeProfile: { _id: "T", version: 1, goal: "Tư vấn", completionMessage: "Cảm ơn.", fields },
  });
  expect(extraction).not.toHaveBeenCalled();
  expect(await CRMTicketModel.findOne({ companyCode: "TEL" }).lean()).toMatchObject({
    phone: "0987654321", collectionStatus: "collecting", answers: { so_dien_thoai: "0987654321" },
  });
});
