// @vitest-environment node
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import mongoose from "mongoose";
import { quoteTopUp, topUpCatalog, type TopUpKind } from "../../src/shared/erpTopUp";
import { ErpTopUp } from "../model/erp-top-up.model";
import { CompanyModel } from "../model/company.model";
import { ResourceItemModel } from "../model/resource-item.model";
import { AiUsageModel } from "../modules/marketing-suite/shared/model/ai-subscription.model";
import { aiSubscriptionService } from "../modules/marketing-suite/shared/service/ai-subscription.service";
import { executeSubscriptionAction } from "../super-admin/subscription-action";
import { AdminActionModel } from "../model/admin-action.model";
import { grantCompanyCredits, createTopUp, grantVideoActivationGift, recordTopUp, topUpBalance, reserveTopUp } from "./erp-top-up";

let replica: MongoMemoryReplSet;
beforeAll(async () => {
  replica = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(replica.getUri());
  await Promise.all([CompanyModel.init(), ResourceItemModel.init(), ErpTopUp.init(), AiUsageModel.init()]);
  await CompanyModel.create({ code: "EXTRA", name: "ERP", ownerEmail: "extras@example.test",
    serviceSubscription: { planId: new mongoose.Types.ObjectId(), planName: "Test", priceVnd: 100000, status: "active",
      modules: ["resource"], startsAt: new Date(), expiresAt: new Date(Date.now() + 3600000), assignedBy: "admin",
      contract: { revision: "old", monitor: [], limits: { storage: 5e9, chat: 0, creative: 0 } } } });
}, 90000);
afterAll(async () => { await mongoose.disconnect(); await replica?.stop(); }, 30000);
const provider = { paymentRequests: { create: vi.fn(async () => ({ checkoutUrl: "https://example.test/pay", paymentLinkId: "link" })) } };
const make = (kind: TopUpKind, quantity: number, expectedAmount: number, months = 1, requestId = randomUUID()) =>
  createTopUp({ kind, quantity, expectedAmount, months, requestId, actorId: "test", companyCode: "EXTRA" }, "https://example.test", provider);
const payment = (orderCode: number, amount: number) => ({ orderCode, amount, code: "00", paymentLinkId: "link", currency: "VND" });

it("uses V5 tiers for credit and storage", async () => {
  const [monthly, yearly] = topUpCatalog.filter(item => item.kind === "credit");
  expect(quoteTopUp(monthly, 501)).toBeNull();
  expect(quoteTopUp(monthly, 6000)?.amount).toBe(6000000);
  expect(quoteTopUp(monthly, 6500)).toBeNull();
  expect(quoteTopUp(yearly, 72000)?.amount).toBe(72000000);
  expect(quoteTopUp(yearly, 78000)).toBeNull();
  const storage = topUpCatalog.find(o => o.kind === "storage")!;
  expect([1,50,100].map(n => quoteTopUp(storage,n)?.amount)).toEqual([15000,675000,1275000]);
  await expect(make("credit", 500, 1)).rejects.toThrow();
  expect(provider.paymentRequests.create).not.toHaveBeenCalled();
});

it("grants each plan its one-time video gift, expires it after 60 days and reserves it only for video", async () => {
  const startsAt = new Date();
  const basic = await grantVideoActivationGift("GIFT", "basic", "system", "activation-basic", startsAt);
  const advanced = await grantVideoActivationGift("GIFT", "advanced", "system", "activation-advanced", startsAt);
  await grantVideoActivationGift("GIFT", "advanced", "system", "activation-advanced", startsAt);
  const complete = await grantVideoActivationGift("GIFT", "complete", "system", "activation-complete", startsAt);
  expect([basic?.quantity, advanced?.quantity, complete?.quantity]).toEqual([60, 150, 300]);
  expect(+advanced!.expiresAt! - +startsAt).toBe(60 * 86400000);
  expect(await ErpTopUp.countDocuments({ companyCode: "GIFT", kind: "video-gift" })).toBe(3);
  expect(await topUpBalance("GIFT")).toMatchObject({ "video-gift": 510, videoGiftExpiresAt: new Date(+startsAt + 60 * 86400000) });
  await expect(aiSubscriptionService.available("GIFT", 1)).rejects.toThrow("chưa có gói AI");
  await expect(aiSubscriptionService.available("GIFT", 1, undefined, "video")).resolves.toMatchObject({ billingScope: "credit" });
  expect(await mongoose.connection.transaction(session => reserveTopUp("GIFT", false, 1, session, "image"))).toEqual([]);
  const videoDebit = await mongoose.connection.transaction(session => reserveTopUp("GIFT", false, 1.45, session, "video"));
  expect(videoDebit.reduce((sum, debit) => sum + debit.amount, 0)).toBe(1.45);
  expect((await topUpBalance("GIFT"))["video-gift"]).toBe(508.55);
});

it("requires exact amount and link, retries safely, uses multiple purchases and refunds once", async () => {
  const key = randomUUID();
  const first = await make("credit", 500, 500000, 1, key);
  expect(await make("credit", 500, 500000, 1, key)).toEqual(first);
  expect(provider.paymentRequests.create).toHaveBeenCalledTimes(1);
  // Simulate a pending assistant-only order issued before the unified catalog.
  await ErpTopUp.updateOne({ orderCode: first.orderCode }, { $set: { kind: "assistant" } });
  const data = payment(first.orderCode, 500000);
  expect(await recordTopUp({ ...data, paymentLinkId: "wrong" })).toBe(false);
  expect(await recordTopUp({ ...data, amount: 50 })).toBe(false);
  await recordTopUp({ ...data, code: "01" });
  expect((await topUpBalance("EXTRA")).assistant).toBe(0);
  await Promise.all([recordTopUp(data), recordTopUp(data)]);
  const row = await ErpTopUp.findOne({ orderCode: first.orderCode });
  expect(+row!.expiresAt! - +row!.paidAt!).toBe(30 * 86400000);
  expect((await topUpBalance("OTHER")).assistant).toBe(0);
  expect(await mongoose.connection.transaction(s => reserveTopUp("EXTRA", false, 1, s))).toEqual([]);
  const second = await make("credit", 6000, 6000000, 12);
  await recordTopUp(payment(second.orderCode, 6000000));
  const usage = await aiSubscriptionService.reserve({ companyCode: "EXTRA", assistantModel: "test", creditOnly: true }, "chat", "test", { creditCost: 501 });
  expect(await topUpBalance("EXTRA")).toMatchObject({ assistant: 0, credit: 5999 });
  await recordTopUp(data);
  expect((await topUpBalance("EXTRA")).assistant).toEqual(0);
  await aiSubscriptionService.finish(usage._id, false);
  await aiSubscriptionService.finish(usage._id, false);
  expect(await topUpBalance("EXTRA")).toMatchObject({ assistant: 500, credit: 6000 });
  const spent = await aiSubscriptionService.reserve({ companyCode: "EXTRA", creditOnly: true }, "image", "test", { creditCost: 2 });
  await aiSubscriptionService.finish(spent._id, true);
  expect(await topUpBalance("EXTRA")).toMatchObject({ assistant: 500, credit: 5998 });
});

it("combines storage only while valid and leaves the underlying subscription and files intact", async () => {
  const item = { name: "test", companyCode: "EXTRA", section: "local", type: "file", size: 6e9 } as const;
  const order = await make("storage", 1, 15000);
  expect(provider.paymentRequests.create).toHaveBeenLastCalledWith(expect.objectContaining({
    returnUrl: expect.stringContaining("sub=goi-dung-luong"),
    cancelUrl: expect.stringContaining("sub=goi-dung-luong"),
  }));
  await expect(ResourceItemModel.create(item)).rejects.toMatchObject({ code: "ERP_LIMIT" });
  await recordTopUp(payment(order.orderCode, 15000));
  await ResourceItemModel.create(item);
  await ErpTopUp.updateOne({ orderCode: order.orderCode }, { expiresAt: new Date(0) });
  await expect(ResourceItemModel.create({ ...item, size: 1 })).rejects.toMatchObject({ code: "ERP_LIMIT" });
  expect(await ResourceItemModel.countDocuments()).toBe(1);
  expect((await CompanyModel.findOne({ code: "EXTRA" }))?.serviceSubscription?.contract?.limits.storage).toBe(5e9);
});

it("grants spendable company credits once, supports refunds, and preserves ERP terms", async () => {
  await AdminActionModel.init();
  const companyCode = "GRANT";
  await CompanyModel.create({ code: companyCode, name: "Grant", ownerEmail: "grant@example.test" });
  const actorId = String(new mongoose.Types.ObjectId());
  const idempotencyKey = randomUUID();
  const request = {
    input: { companyCode, quantity: 500, months: 1 }, idempotencyKey, reason: "Tặng dùng thử",
    definition: { type: "ai.credit.grant", risk: "sensitive" as const, requiresReason: true, requiresStepUp: false, parse: (v: unknown) => v },
  };
  const grant = () => executeSubscriptionAction({ actorId }, request, (input, session) =>
    grantCompanyCredits({ ...input, actorId, requestId: idempotencyKey }, session));
  const receipt = await grant();
  expect((await grant()).actionId).toBe(receipt.actionId);
  expect(await ErpTopUp.countDocuments({ companyCode })).toBe(1);
  const lot = await ErpTopUp.findOne({ companyCode }).lean();
  expect(lot).toMatchObject({ status: "granted", amount: 0, remaining: 500, kind: "credit" });
  expect(lot!.paymentLinkId).toBeUndefined();
  expect((await topUpBalance(companyCode)).credit).toBe(500);
  const context = { companyCode, assistantModel: "test", creditOnly: true };
  const usage = await aiSubscriptionService.reserve(context, "chat", "test", { creditCost: 4 });
  expect((await topUpBalance(companyCode)).credit).toBe(496);
  await aiSubscriptionService.finish(usage._id, false);
  expect((await topUpBalance(companyCode)).credit).toBe(500);
  const spend = await aiSubscriptionService.reserve(context, "chat", "test", { creditCost: 5 });
  await aiSubscriptionService.finish(spend._id, true);
  expect((await topUpBalance(companyCode)).credit).toBe(495);
  expect((await CompanyModel.findOne({ code: companyCode }))?.serviceSubscription).toBeNull();
  await ErpTopUp.updateOne({ companyCode }, { expiresAt: new Date(0) });
  expect((await topUpBalance(companyCode)).credit).toBe(0);
  await expect(mongoose.connection.transaction(session => grantCompanyCredits({
    ...request.input, actorId, requestId: randomUUID(), quantity: 10001,
  }, session))).rejects.toThrow(/không hợp lệ/);
}, 30000);