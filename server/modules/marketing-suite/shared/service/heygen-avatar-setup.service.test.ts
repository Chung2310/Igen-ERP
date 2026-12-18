import { afterEach, beforeEach, expect, test, vi } from "vitest";

const models = vi.hoisted(() => {
  const query = { sort: vi.fn(), lean: vi.fn() };
  return {
    setupExists: vi.fn(), creditExists: vi.fn(), create: vi.fn(), findOne: vi.fn(), findOneAndUpdate: vi.fn(), findById: vi.fn(), query,
  };
});

vi.mock("../model/heygen-avatar-setup.model", () => ({ HeyGenAvatarSetupOrderModel: {
  exists: models.setupExists,
  create: models.create,
  findOne: models.findOne,
  findOneAndUpdate: models.findOneAndUpdate,
  findById: models.findById,
} }));
vi.mock("../model/ai-credit.model", () => ({ AiCreditPurchaseModel: { exists: models.creditExists } }));

import {
  HEYGEN_AVATAR_SETUP_AMOUNT_VND,
  HEYGEN_AVATAR_SETUP_EXCHANGE_RATE,
  HEYGEN_AVATAR_SETUP_USD,
  heygenAvatarSetupService,
} from "./heygen-avatar-setup.service";

const order = {
  _id: "order-1",
  companyCode: "IGEN",
  createdBy: "user-1",
  amountUsd: 60,
  exchangeRateVndPerUsd: 27_000,
  amountVnd: 1_620_000,
  accountNumber: "12345678",
  accountName: "Igen ERP",
  bankId: "VCB",
  paymentCode: "IGERPABCDEF123456",
  paymentProvider: "sepay",
  status: "pending",
  createdAt: new Date("2026-01-01T00:00:00.000Z"),
};

beforeEach(() => {
  vi.resetAllMocks();
  models.query.sort.mockReturnValue(models.query);
  models.query.lean.mockResolvedValue(null);
  models.findOne.mockReturnValue(models.query);
  models.setupExists.mockResolvedValue(false);
  models.creditExists.mockResolvedValue(false);
  models.create.mockResolvedValue(order);
  models.findOneAndUpdate.mockResolvedValue({ _id: order._id });
});

afterEach(() => vi.unstubAllEnvs());

test("creates the avatar setup QR at the fixed 27,000 VND per USD rate", async () => {
  vi.stubEnv("AI_CREDIT_SEPAY_BANK_ID", "VCB");
  vi.stubEnv("AI_CREDIT_SEPAY_ACCOUNT_NUMBER", "12345678");
  vi.stubEnv("AI_CREDIT_SEPAY_ACCOUNT_NAME", "Igen ERP");
  vi.stubEnv("AI_CREDIT_SEPAY_API_KEY", "sepay-secret");

  const created = await heygenAvatarSetupService.createOrder({ companyCode: "igen", userId: "user-1" });

  expect(HEYGEN_AVATAR_SETUP_USD).toBe(60);
  expect(HEYGEN_AVATAR_SETUP_EXCHANGE_RATE).toBe(27_000);
  expect(HEYGEN_AVATAR_SETUP_AMOUNT_VND).toBe(1_620_000);
  expect(models.create).toHaveBeenCalledWith(expect.objectContaining({
    companyCode: "IGEN", createdBy: "user-1", amountUsd: 60, exchangeRateVndPerUsd: 27_000,
    amountVnd: 1_620_000, paymentCode: expect.stringMatching(/^IGERP[A-F0-9]{12}$/), status: "pending",
  }));
  expect(created).toMatchObject({ amountUsd: 60, exchangeRateVndPerUsd: 27_000, amountVnd: 1_620_000 });
  expect(created.qrUrl).toContain("amount=1620000");
  expect(created.qrUrl).toContain("addInfo=IGERP");
});

test("returns the QR image again while the order is pending", async () => {
  models.query.lean.mockResolvedValue(order);

  const current = await heygenAvatarSetupService.getOrder("igen", "user-1", "order-1");

  expect(models.findOne).toHaveBeenCalledWith({ _id: "order-1", companyCode: "IGEN", createdBy: "user-1" });
  expect(current.qrUrl).toContain("amount=1620000");
  expect(current.qrUrl).toContain("addInfo=IGERPABCDEF123456");
});

test("replaces a pending legacy AVTR code and keeps it usable for an in-flight transfer", async () => {
  const legacyOrder = { ...order, paymentCode: "AVTR02BF887F43F3" };
  let migratedOrder = legacyOrder;
  models.query.lean.mockResolvedValue(legacyOrder);
  models.findOneAndUpdate.mockImplementationOnce(async (_filter, update) => {
    migratedOrder = { ...legacyOrder, ...(update as { $set: Record<string, unknown> }).$set };
    return migratedOrder;
  });

  const current = await heygenAvatarSetupService.getOrder("igen", "user-1", "order-1");

  expect(current.paymentCode).toMatch(/^IGERP[A-F0-9]{12}$/);
  expect(current.qrUrl).toContain(`addInfo=${current.paymentCode}`);
  expect(models.findOneAndUpdate).toHaveBeenCalledWith(
    { _id: legacyOrder._id, status: "pending", paymentCode: legacyOrder.paymentCode },
    { $set: { paymentCode: current.paymentCode, legacyPaymentCode: legacyOrder.paymentCode } },
    { returnDocument: "after" },
  );

  models.query.lean.mockResolvedValue(migratedOrder);
  const paid = await heygenAvatarSetupService.processSePayPayment({
    accountNumber: order.accountNumber,
    paymentCode: legacyOrder.paymentCode,
    transactionId: "tx-legacy-avatar-code",
    transferAmount: 1_620_000,
  });
  expect(paid).toMatchObject({ matched: true, status: "paid", orderId: "order-1" });
});

test("marks an exact SePay transfer paid and rejects an amount mismatch", async () => {
  models.query.lean.mockResolvedValue(order);

  const mismatch = await heygenAvatarSetupService.processSePayPayment({
    accountNumber: order.accountNumber,
    paymentCode: order.paymentCode,
    transactionId: "tx-wrong-amount",
    transferAmount: 1_620_000 - 1,
  });
  expect(mismatch).toMatchObject({ matched: true, status: "amount_mismatch", expectedAmount: 1_620_000 });
  expect(models.findOneAndUpdate).not.toHaveBeenCalled();

  const paid = await heygenAvatarSetupService.processSePayPayment({
    accountNumber: order.accountNumber,
    paymentCode: order.paymentCode,
    transactionId: "tx-avatar-setup",
    referenceCode: "ref-1",
    transferAmount: 1_620_000,
    transactionDate: "2026-01-03 12:00:00",
  });
  expect(paid).toEqual({ matched: true, status: "paid", orderId: "order-1" });
  expect(models.findOneAndUpdate).toHaveBeenCalledWith(
    { _id: "order-1", status: "pending", amountVnd: 1_620_000 },
    { $set: expect.objectContaining({ status: "paid", sepayTransactionId: "tx-avatar-setup", sepayReferenceCode: "ref-1" }) },
    { returnDocument: "after" },
  );
});
