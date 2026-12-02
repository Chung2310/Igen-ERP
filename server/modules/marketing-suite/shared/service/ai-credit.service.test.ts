import { afterEach, beforeEach, expect, test, vi } from "vitest";

const models = vi.hoisted(() => ({
  purchaseFindOne: vi.fn(), purchaseFindOneAndUpdate: vi.fn(), purchaseFindById: vi.fn(), purchaseExists: vi.fn(), purchaseCreate: vi.fn(),
  purchaseUpdateOne: vi.fn(),
  companyFindOne: vi.fn(),
}));

vi.mock("../model/ai-credit.model", () => ({ AiCreditPurchaseModel: {
  findOne: models.purchaseFindOne,
  findOneAndUpdate: models.purchaseFindOneAndUpdate,
  findById: models.purchaseFindById,
  updateOne: models.purchaseUpdateOne,
  exists: models.purchaseExists,
  create: models.purchaseCreate,
} }));
vi.mock("../../../../model/company.model", () => ({ CompanyModel: { findOne: models.companyFindOne } }));

import { AI_CREDIT_PACKAGES, aiCreditService, calculateAiCreditExpiry } from "./ai-credit.service";

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-01-01T00:00:00.000Z"));
  models.purchaseFindOne.mockReset();
  models.purchaseFindOneAndUpdate.mockReset();
  models.purchaseFindById.mockReset();
  models.purchaseExists.mockReset().mockResolvedValue(null);
  models.purchaseCreate.mockReset();
  models.purchaseUpdateOne.mockReset();
  models.companyFindOne.mockReset();
});
afterEach(() => {vi.useRealTimers(); vi.unstubAllEnvs();});

test("uses the 500-Credit package increments shown in the price catalog", () => {
  const packages = aiCreditService.packages();
  expect(AI_CREDIT_PACKAGES).toHaveLength(50);
  expect(packages[0]).toMatchObject({ monthlyCredits: 500, monthPriceVnd: 500_000, yearCredits: 6_000, yearPriceVnd: 6_000_000 });
  expect(packages.at(-1)).toMatchObject({ monthlyCredits: 25_000, monthPriceVnd: 25_000_000, yearCredits: 300_000, yearPriceVnd: 300_000_000 });
});

test("expires monthly and yearly purchases on the matching Vietnam calendar date", () => {
  expect(calculateAiCreditExpiry(new Date("2026-01-31T05:00:00.000Z"), "month").toISOString()).toBe("2026-02-28T05:00:00.000Z");
  expect(calculateAiCreditExpiry(new Date("2024-02-29T03:15:00.000Z"), "year").toISOString()).toBe("2025-02-28T03:15:00.000Z");
});

test("creates a server-priced QR order from the configured SePay company account", async () => {
  vi.stubEnv("AI_CREDIT_SEPAY_API_KEY", "test-secret");
  vi.stubEnv("AI_CREDIT_SEPAY_BANK_ID", "VCB");
  vi.stubEnv("AI_CREDIT_SEPAY_ACCOUNT_NUMBER", "12345678");
  vi.stubEnv("AI_CREDIT_SEPAY_ACCOUNT_NAME", "Igen ERP");
  models.purchaseCreate.mockImplementation(async (document) => ({ _id: "order-id", ...document, createdAt: new Date() }));

  const order = await aiCreditService.createOrder({ companyCode: "igen", userId: "user-1", monthlyCredits: 500, billingPeriod: "year" });

  expect(order).toMatchObject({ credits: 6_000, amountVnd: 6_000_000, status: "pending", accountNumber: "12345678" });
  expect(order.paymentCode).toMatch(/^IGERP[A-F0-9]{12}$/);
  expect(order.paymentCode.length).toBeLessThanOrEqual(30);
  expect(order.qrUrl).toContain("amount=6000000");
  expect(order.qrUrl).toContain(`addInfo=${order.paymentCode}`);
  expect(models.purchaseCreate).toHaveBeenCalledWith(expect.objectContaining({ purchasedCredits: 6_000, amountVnd: 6_000_000, status: "pending" }));
});

test("credits an order only when the SePay transfer matches its exact amount", async () => {
  const pending = { _id: "order-id", status: "pending", amountVnd: 500_000, purchasedCredits: 500, billingPeriod: "month" };
  models.purchaseFindOne.mockResolvedValue(pending);
  models.purchaseFindOneAndUpdate.mockResolvedValue({ _id: "order-id" });

  const mismatch = await aiCreditService.processSePayPayment({ accountNumber: "12345678", paymentCode: "AIABCDEF123456", transactionId: "tx-1", transferAmount: 1_000 });
  expect(mismatch).toMatchObject({ matched: true, status: "amount_mismatch" });
  expect(models.purchaseFindOneAndUpdate).not.toHaveBeenCalled();

  const paid = await aiCreditService.processSePayPayment({ accountNumber: "12345678", paymentCode: "AIABCDEF123456", transactionId: "tx-2", transferAmount: 500_000, transactionDate: "2026-01-31 12:00:00" });
  expect(paid).toMatchObject({ matched: true, status: "paid" });
  expect(models.purchaseFindOneAndUpdate).toHaveBeenCalledWith(
    expect.objectContaining({ status: "pending", amountVnd: 500_000 }),
    { $set: expect.objectContaining({ status: "paid", creditsRemaining: 500, paidAt: new Date("2026-01-31T05:00:00.000Z"), expiresAt: new Date("2026-02-28T05:00:00.000Z"), sepayTransactionId: "tx-2" }) },
    { returnDocument: "after" },
  );
});

test("does not credit the same purchase twice or accept a second transaction for it", async () => {
  models.purchaseFindOne.mockResolvedValue({ _id: "order-id", status: "paid", sepayTransactionId: "tx-1", amountVnd: 500_000 });
  const duplicate = await aiCreditService.processSePayPayment({ accountNumber: "12345678", paymentCode: "AIABCDEF123456", transactionId: "tx-1", transferAmount: 500_000 });
  const second = await aiCreditService.processSePayPayment({ accountNumber: "12345678", paymentCode: "AIABCDEF123456", transactionId: "tx-2", transferAmount: 500_000 });
  expect(duplicate).toMatchObject({ matched: true, status: "paid" });
  expect(second).toMatchObject({ matched: true, status: "already_paid" });
  expect(models.purchaseFindOneAndUpdate).not.toHaveBeenCalled();
});

test("reserves and settles fractional credit prices without converting them to whole calls", async () => {
  models.purchaseFindOneAndUpdate.mockResolvedValue({ _id: "purchase-id" });
  await aiCreditService.reserveCredit("igen", 0.1);
  expect(models.purchaseFindOneAndUpdate).toHaveBeenCalledWith(
    expect.objectContaining({ creditsRemaining: { $gte: expect.any(Number) } }),
    { $inc: { creditsRemaining: -0.1, creditsReserved: 0.1 } },
    expect.objectContaining({ returnDocument: "after" }),
  );

  models.purchaseFindOneAndUpdate.mockClear();
  models.purchaseUpdateOne.mockResolvedValue({ matchedCount: 1 });
  await aiCreditService.settleCredit("purchase-id", "igen", 3.7, false);
  expect(models.purchaseUpdateOne).toHaveBeenCalledWith(
    expect.objectContaining({ creditsReserved: { $gte: expect.any(Number) } }),
    { $inc: { creditsReserved: -3.7, creditsRemaining: 3.7 } },
    {},
  );
});
