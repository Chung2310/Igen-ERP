import { beforeEach, expect, it, vi } from "vitest";
import { confirmLeadOrder } from "./lead-checkout";
import { messengerOrderService } from "../messenger-order.service";
import { messengerDepositPercent, readMessengerDepositGuidance, summaryHasTotal } from "../chat-deposit-policy";
import { CompanyModel } from "../../../../../model/company.model";

vi.mock("../../../../../model/company.model", () => ({ CompanyModel: { findOne: vi.fn() } }));
vi.mock("../messenger-order.service", () => ({ messengerOrderService: {
  captureConfirmedOrder: vi.fn(), getDepositRequest: vi.fn(), getDepositPaymentQr: vi.fn(),
} }));
const input = { companyCode: "SHOP", platform: "facebook" as const, pageId: "P", conversationId: "C", messageId: "M",
  imageUrls: [], message: "đúng rồi em", history: [{ sender: "model", text: "Tổng tiền 500k, mình xác nhận đơn nhé?" }] };
const lead = { status: "complete" as const, goal: "Đặt hàng", collected: {}, missingRequiredFields: [] };
beforeEach(() => { vi.resetAllMocks(); });

it("never starts checkout for pickup, pending Lead fields, simulation or retry", async () => {
  for (const change of [{ history: [{ sender: "model", text: "Lấy tại tiệm ngày mai 10h nhé ạ" }] },
    { simulationMode: true }, { retryIntake: true }, { message: "chốt nhưng đổi size" }, { platform: "zalo" as const }]) {
    expect(await confirmLeadOrder({ ...input, ...change }, lead)).toBeUndefined();
  }
  await confirmLeadOrder(input, { ...lead, status: "collecting" });
  expect(messengerOrderService.captureConfirmedOrder).not.toHaveBeenCalled();
});

it("uses only the stored order for payment after confirmation", async () => {
  vi.mocked(messengerOrderService.captureConfirmedOrder).mockResolvedValue({ companyCode: "SHOP", orderId: "D", status: "confirmed" } as never);
  vi.mocked(messengerOrderService.getDepositRequest).mockResolvedValue("Cọc 150.000đ");
  vi.mocked(messengerOrderService.getDepositPaymentQr).mockResolvedValue({ imageUrl: "qr" } as never);
  expect(await confirmLeadOrder(input, lead)).toMatchObject({ text: "Cọc 150.000đ", depositOrderId: "D", qrUrl: "qr" });
  expect(messengerOrderService.getDepositRequest).toHaveBeenCalledWith("D");
});

it("only passes the enabled percentage into the public chat context", async () => {
  const settings = { enabled: true, depositEnabled: true, depositPercent: 35, qrAccountNumber: "SECRET" };
  const select = vi.fn(() => ({ lean: async () => ({ sepayConfig: settings }) }));
  vi.mocked(CompanyModel.findOne).mockReturnValue({ select } as never);
  const guidance = await readMessengerDepositGuidance("shop");
  expect(CompanyModel.findOne).toHaveBeenCalledWith({ code: "SHOP" });
  expect(guidance).toContain("35%");
  expect(guidance).not.toContain("SECRET");
  expect(messengerDepositPercent({ ...settings, enabled: false })).toBe(0);
  expect(messengerDepositPercent({ ...settings, depositEnabled: false })).toBe(0);
});

it("requires an unambiguous total, not a date, phone, unit price or deposit", () => {
  expect(summaryHasTotal("Bánh 24cm, tổng tiền 500k. Xác nhận đơn nhé?", 500000)).toBe(true);
  expect(summaryHasTotal("Tổng cộng: 500.000 đ", 500000)).toBe(true);
  expect(summaryHasTotal("Tổng 500k, cọc 150k", 150000)).toBe(false);
  expect(summaryHasTotal("SĐT 0900500000, 10h, 500k/cái", 500000)).toBe(false);
  expect(summaryHasTotal("Tổng 500k hoặc tổng 700k", 500000)).toBe(false);
});
