import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { CustomerModel } from "../../customer-management/models/customer.model";
import { CompanyModel } from "../../../model/company.model";
import { MarketingSettingsModel } from "../models/marketing-settings.model";
import { MarketingDeliveryModel } from "../models/marketing-delivery.model";
import { saveMarketingSettings, getMarketingSettings } from "../services/marketing-settings.service";
import { sendThankYouForOrder } from "./thank-you.consumer";
import { publishRetailOrderEvent } from "../../retail/services/retail-order-events";

const mocks = vi.hoisted(() => ({ send: vi.fn(), getSmtp: vi.fn(), attachments: vi.fn() }));
vi.mock("../../../service/company-email.service", () => ({ companyEmailService: mocks }));
vi.mock("../services/marketing-invoice-attachment.service", async original => ({
  ...await original<Record<string, unknown>>(), resolveMarketingAttachments: mocks.attachments,
}));

let db: MongoMemoryServer;
const customerId = new mongoose.Types.ObjectId();
beforeAll(async () => {
  db = await MongoMemoryServer.create(); await mongoose.connect(db.getUri());
  await Promise.all([MarketingSettingsModel.init(), MarketingDeliveryModel.init()]);
}, 30_000);
afterAll(async () => { await mongoose.disconnect(); await db.stop(); });
beforeEach(async () => {
  await Promise.all([CustomerModel.deleteMany({}), CompanyModel.deleteMany({}), MarketingSettingsModel.deleteMany({}), MarketingDeliveryModel.deleteMany({})]);
  mocks.send.mockReset().mockResolvedValue({ messageId: "mail-1" });
  mocks.getSmtp.mockReset().mockResolvedValue({ hasPassword: true });
  mocks.attachments.mockReset().mockResolvedValue([{ filename: "HD-001.pdf", content: Buffer.from("pdf"), contentType: "application/pdf" }]);
  await CustomerModel.collection.insertOne({ _id: customerId, companyCode: "ACME", branchId: "b1", name: "Nguyễn An", email: "an@example.com", customerCode: "KH001", status: "active" });
  await CompanyModel.collection.insertOne({ code: "ACME", name: "Cửa hàng An" });
});
async function orderEvent() {
  let event: any;
  await publishRetailOrderEvent("confirmed", { companyCode: "ACME", branchId: "b1" } as any,
    { _id: new mongoose.Types.ObjectId(), orderCode: "HD-001", customerId, grandTotal: 100000 }, { id: "cashier" },
    { session: {} as any, publish: async input => { event = input; } });
  return event;
}
it("saved invoice automation sends the order email once, attaches PDF, and can be disabled without changing other automations", async () => {
  await saveMarketingSettings("ACME", { sendTime: "17:45", birthday: { enabled: true, channels: ["email"], subject: "Sinh nhật", html: "<p>Chúc mừng</p>" } }, "admin");
  await saveMarketingSettings("ACME", { thank_you: { enabled: true, channels: ["email"], subject: "Cảm ơn {{customerName}}", html: "<p>{{companyName}}: {{orderCode}} — {{orderTotal}}</p>" }, attachInvoicePdf: true }, "admin");
  const event = await orderEvent();
  await Promise.all([sendThankYouForOrder(event), sendThankYouForOrder(event)]);
  expect(mocks.send).toHaveBeenCalledTimes(1);
  expect(mocks.send).toHaveBeenCalledWith("ACME", expect.objectContaining({
    to: "an@example.com", subject: "Cảm ơn Nguyễn An", html: "<p>Cửa hàng An: HD-001 — 100.000 ₫</p>",
    attachments: expect.arrayContaining([expect.objectContaining({ filename: "HD-001.pdf" })]),
  }));
  expect(await MarketingDeliveryModel.countDocuments({ status: "sent" })).toBe(1);
  const saved = await getMarketingSettings("ACME");
  expect(saved.sendTime).toBe("17:45"); expect(saved.birthday.enabled).toBe(true);
  await saveMarketingSettings("ACME", { thank_you: { ...saved.thank_you, enabled: false }, attachInvoicePdf: false }, "admin");
  await sendThankYouForOrder(await orderEvent());
  expect(mocks.send).toHaveBeenCalledTimes(1);
});
it("does not send an automatic invoice email when SMTP is missing or the customer has no email", async () => {
  await saveMarketingSettings("ACME", { thank_you: { enabled: true, channels: ["email"] } }, "admin");
  mocks.getSmtp.mockResolvedValueOnce(null);
  await sendThankYouForOrder(await orderEvent());
  await CustomerModel.collection.updateOne({ _id: customerId }, { $set: { email: "" } });
  await sendThankYouForOrder(await orderEvent());
  expect(mocks.send).not.toHaveBeenCalled();
  expect(await MarketingDeliveryModel.countDocuments({})).toBe(0);
});
