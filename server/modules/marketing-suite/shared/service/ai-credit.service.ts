import { randomBytes } from "node:crypto";
import type { ClientSession } from "mongoose";
import { AiCreditPurchaseModel, type AiCreditBillingPeriod } from "../model/ai-credit.model";
import { normalizeAiCreditAmount } from "./ai-credit-pricing";

export const AI_CREDIT_PRICE_VND = 1_000;
export const AI_CREDIT_PACKAGES = Array.from({ length: 50 }, (_, index) => (index + 1) * 500);
const CREDIT_COMPARE_EPSILON = 1e-8;

function roundCredits(value: number) {
  return Math.round(value * 10) / 10;
}

type CreateOrderInput = {
  companyCode: string;
  userId: string;
  monthlyCredits: number;
  billingPeriod: AiCreditBillingPeriod;
};

function normalizeCompanyCode(value: string) {
  return value.trim().toUpperCase();
}

export function calculateAiCreditExpiry(value: Date, period: AiCreditBillingPeriod) {
  const vietnamOffset = 7 * 60 * 60 * 1_000;
  const local = new Date(value.getTime() + vietnamOffset);
  const day = local.getUTCDate();
  const month = local.getUTCMonth() + (period === "year" ? 12 : 1);
  const target = new Date(Date.UTC(
    local.getUTCFullYear(), month, 1, local.getUTCHours(), local.getUTCMinutes(), local.getUTCSeconds(), local.getUTCMilliseconds(),
  ));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(day, lastDay));
  return new Date(target.getTime() - vietnamOffset);
}

function parseSePayDate(value: unknown, fallback = new Date()) {
  const text = String(value ?? "").trim();
  if (!text) return fallback;
  const hasTimezone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(text);
  const parsed = new Date(hasTimezone ? text.replace(" ", "T") : `${text.replace(" ", "T")}+07:00`);
  return Number.isNaN(parsed.getTime()) ? fallback : parsed;
}

function makeQrUrl(bankId: string, accountNumber: string, accountName: string, amount: number, paymentCode: string) {
  const query = new URLSearchParams({ amount: String(amount), addInfo: paymentCode, accountName });
  return `https://img.vietqr.io/image/${encodeURIComponent(bankId)}-${encodeURIComponent(accountNumber)}-compact2.png?${query.toString()}`;
}

function publicOrder(order: any) {
  return {
    id: String(order._id),
    monthlyCredits: order.monthlyCredits,
    credits: order.purchasedCredits,
    billingPeriod: order.billingPeriod,
    amountVnd: order.amountVnd,
    paymentCode: order.paymentCode,
    status: order.status,
    paidAt: order.paidAt || null,
    expiresAt: order.expiresAt || null,
    createdAt: order.createdAt,
    qrUrl: order.qrUrl || "",
    accountNumber: order.accountNumber || "",
    accountName: order.accountName || "",
    bankId: order.bankId || "",
  };
}

export const aiCreditService = {
  packages() {
    const standard = AI_CREDIT_PACKAGES.map((monthlyCredits) => ({
      monthlyCredits,
      monthCredits: monthlyCredits,
      yearCredits: monthlyCredits * 12,
      monthPriceVnd: monthlyCredits * AI_CREDIT_PRICE_VND,
      yearPriceVnd: monthlyCredits * 12 * AI_CREDIT_PRICE_VND,
    }));
    return [{ monthlyCredits: 10, monthCredits: 10, monthPriceVnd: 10 * AI_CREDIT_PRICE_VND, yearCredits: 0, yearPriceVnd: 0 }, ...standard];
  },

  async balance(companyCodeInput: string) {
    const companyCode = normalizeCompanyCode(companyCodeInput);
    const now = new Date();
    await AiCreditPurchaseModel.updateMany(
      { companyCode, status: "paid", expiresAt: { $lte: now } },
      { $set: { status: "expired", creditsRemaining: 0 } },
    );
    const [summary] = await AiCreditPurchaseModel.aggregate([
      { $match: { companyCode, status: "paid", startsAt: { $lte: now }, expiresAt: { $gt: now }, creditsRemaining: { $gt: 0 } } },
      { $group: { _id: null, credits: { $sum: "$creditsRemaining" }, nextExpiryAt: { $min: "$expiresAt" } } },
    ]);
    return { credits: roundCredits(Number(summary?.credits || 0)), nextExpiryAt: summary?.nextExpiryAt || null };
  },

  async createOrder(input: CreateOrderInput) {
    const companyCode = normalizeCompanyCode(input.companyCode);
    const monthlyCredits = Number(input.monthlyCredits);
    if (!(monthlyCredits === 10 && input.billingPeriod === "month") && !AI_CREDIT_PACKAGES.includes(monthlyCredits)) throw Object.assign(new Error("Gói Credit không hợp lệ."), { statusCode: 400 });
    const billingPeriod = input.billingPeriod;
    if (billingPeriod !== "month" && billingPeriod !== "year") throw Object.assign(new Error("Chu kỳ gói không hợp lệ."), { statusCode: 400 });

    const bankId = process.env.AI_CREDIT_SEPAY_BANK_ID?.trim();
    const accountNumber = process.env.AI_CREDIT_SEPAY_ACCOUNT_NUMBER?.trim();
    const accountName = process.env.AI_CREDIT_SEPAY_ACCOUNT_NAME?.trim();
    if (!bankId || !accountNumber || !accountName || !process.env.AI_CREDIT_SEPAY_API_KEY?.trim()) {
      throw Object.assign(new Error("Hệ thống chưa cấu hình thanh toán Credit AI."), { statusCode: 503 });
    }
    const purchasedCredits = monthlyCredits * (billingPeriod === "year" ? 12 : 1);
    const amountVnd = purchasedCredits * AI_CREDIT_PRICE_VND;
    let paymentCode = "";
    for (let attempt = 0; attempt < 4; attempt += 1) {
      paymentCode = `IGERP${randomBytes(6).toString("hex").toUpperCase()}`;
      if (!await AiCreditPurchaseModel.exists({ paymentCode })) break;
      paymentCode = "";
    }
    if (!paymentCode) throw Object.assign(new Error("Không tạo được mã thanh toán. Vui lòng thử lại."), { statusCode: 503 });

    const order = await AiCreditPurchaseModel.create({
      companyCode,
      createdBy: input.userId,
      monthlyCredits,
      purchasedCredits,
      creditsRemaining: 0,
      creditsReserved: 0,
      billingPeriod,
      amountVnd,
      paymentCode,
      accountNumber, bankId, accountName,
      paymentProvider: "sepay",
      status: "pending",
    });
    const qrUrl = makeQrUrl(bankId, accountNumber, accountName, amountVnd, paymentCode);
    return { ...publicOrder(order), qrUrl, accountNumber, accountName, bankId };
  },

  async getOrder(companyCodeInput: string, userId: string, orderId: string) {
    const order = await AiCreditPurchaseModel.findOne({ _id: orderId, companyCode: normalizeCompanyCode(companyCodeInput), createdBy: userId }).lean();
    if (!order) throw Object.assign(new Error("Không tìm thấy đơn nạp Credit."), { statusCode: 404 });
    return publicOrder(order);
  },

  async processSePayPayment(input: {
    accountNumber: string;
    paymentCode: string;
    transactionId: string;
    referenceCode?: string;
    transferAmount: number;
    transactionDate?: string;
  }) {
    const order = await AiCreditPurchaseModel.findOne({
      accountNumber: input.accountNumber, paymentCode: input.paymentCode.trim().toUpperCase(),
    });
    if (!order) return { matched: false as const };
    if (!Number.isSafeInteger(input.transferAmount) || input.transferAmount !== order.amountVnd) {
      return { matched: true as const, status: "amount_mismatch" as const, orderId: String(order._id), expectedAmount: order.amountVnd };
    }
    if (order.status === "paid" || order.status === "expired") {
      return {
        matched: true as const,
        status: order.sepayTransactionId === input.transactionId ? "paid" as const : "already_paid" as const,
        orderId: String(order._id),
      };
    }
    if (order.status !== "pending") return { matched: true as const, status: "already_paid" as const, orderId: String(order._id) };

    const paidAt = parseSePayDate(input.transactionDate);
    const expiresAt = calculateAiCreditExpiry(paidAt, order.billingPeriod);
    try {
      const paid = await AiCreditPurchaseModel.findOneAndUpdate(
        { _id: order._id, status: "pending", amountVnd: input.transferAmount },
        { $set: {
          status: "paid",
          creditsRemaining: order.purchasedCredits,
          paidAt,
          startsAt: paidAt,
          expiresAt,
          sepayTransactionId: input.transactionId,
          sepayReferenceCode: String(input.referenceCode || "").slice(0, 200),
        } },
        { returnDocument: "after" },
      );
      if (paid) return { matched: true as const, status: "paid" as const, orderId: String(paid._id) };
    } catch (error) {
      if ((error as { code?: number })?.code !== 11000) throw error;
    }
    const recovered = await AiCreditPurchaseModel.findById(order._id).lean();
    if (recovered?.status === "paid" && recovered.sepayTransactionId === input.transactionId) {
      return { matched: true as const, status: "paid" as const, duplicate: true, orderId: String(order._id) };
    }
    return { matched: true as const, status: "already_paid" as const, orderId: String(order._id) };
  },

  async reserveCredit(companyCodeInput: string, amountInput = 1, session?: ClientSession) {
    const now = new Date();
    const amount = normalizeAiCreditAmount(amountInput);
    return AiCreditPurchaseModel.findOneAndUpdate(
      { companyCode: normalizeCompanyCode(companyCodeInput), status: "paid", startsAt: { $lte: now }, expiresAt: { $gt: now }, creditsRemaining: { $gte: Math.max(0, amount - CREDIT_COMPARE_EPSILON) } },
      { $inc: { creditsRemaining: -amount, creditsReserved: amount } },
      { sort: { expiresAt: 1, paidAt: 1, _id: 1 }, returnDocument: "after", ...(session ? { session } : {}) },
    );
  },

  async settleCredit(purchaseId: unknown, companyCodeInput: string, amountInput: number, success: boolean, session?: ClientSession) {
    const now = new Date();
    const amount = normalizeAiCreditAmount(amountInput);
    const inc: Record<string, number> = { creditsReserved: -amount };
    if (!success) inc.creditsRemaining = amount;
    const filter: Record<string, unknown> = { _id: purchaseId, companyCode: normalizeCompanyCode(companyCodeInput), creditsReserved: { $gte: Math.max(0, amount - CREDIT_COMPARE_EPSILON) } };
    if (!success) filter.expiresAt = { $gt: now };
    const result = await AiCreditPurchaseModel.updateOne(filter, { $inc: inc }, session ? { session } : {});
    if (!result.matchedCount) {
      const expired = await AiCreditPurchaseModel.updateOne(
        { _id: purchaseId, companyCode: normalizeCompanyCode(companyCodeInput), creditsReserved: { $gte: Math.max(0, amount - CREDIT_COMPARE_EPSILON) }, expiresAt: { $lte: now } },
        { $inc: { creditsReserved: -amount } },
        session ? { session } : {},
      );
      if (expired.matchedCount) return;
    }
    if (!result.matchedCount) throw new Error("Không thể đối soát Credit AI đã giữ.");
  },
};
