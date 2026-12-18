import { randomBytes } from "node:crypto";
import { AiCreditPurchaseModel } from "../model/ai-credit.model";
import { HeyGenAvatarSetupOrderModel } from "../model/heygen-avatar-setup.model";

export const HEYGEN_AVATAR_SETUP_USD = 60;
export const HEYGEN_AVATAR_SETUP_EXCHANGE_RATE = 27_000;
export const HEYGEN_AVATAR_SETUP_AMOUNT_VND = HEYGEN_AVATAR_SETUP_USD * HEYGEN_AVATAR_SETUP_EXCHANGE_RATE;

function normalizeCompanyCode(value: string) {
  return value.trim().toUpperCase();
}

function parseSePayDate(value: unknown, fallback = new Date()) {
  const text = String(value ?? "").trim();
  if (!text) return fallback;
  const hasTimezone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(text);
  const parsed = new Date(hasTimezone ? text.replace(" ", "T") : `${text.replace(" ", "T")}+07:00`);
  return Number.isNaN(parsed.getTime()) ? fallback : parsed;
}

function makeQrUrl(bankId: string, accountNumber: string, accountName: string, amountVnd: number, paymentCode: string) {
  const query = new URLSearchParams({ amount: String(amountVnd), addInfo: paymentCode, accountName });
  return `https://img.vietqr.io/image/${encodeURIComponent(bankId)}-${encodeURIComponent(accountNumber)}-compact2.png?${query.toString()}`;
}

function publicOrder(order: any) {
  return {
    id: String(order._id),
    amountUsd: order.amountUsd,
    exchangeRateVndPerUsd: order.exchangeRateVndPerUsd,
    amountVnd: order.amountVnd,
    paymentCode: order.paymentCode,
    status: order.status,
    paidAt: order.paidAt || null,
    createdAt: order.createdAt,
    qrUrl: order.qrUrl || "",
    accountNumber: order.accountNumber || "",
    accountName: order.accountName || "",
    bankId: order.bankId || "",
  };
}

async function createUniquePaymentCode() {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const paymentCode = `IGERP${randomBytes(6).toString("hex").toUpperCase()}`;
    const [setupCodeExists, creditCodeExists] = await Promise.all([
      HeyGenAvatarSetupOrderModel.exists({ paymentCode }),
      AiCreditPurchaseModel.exists({ paymentCode }),
    ]);
    if (!setupCodeExists && !creditCodeExists) return paymentCode;
  }
  throw Object.assign(new Error("Không tạo được mã thanh toán. Vui lòng thử lại."), { statusCode: 503 });
}

async function ensureCurrentPaymentCode(order: any) {
  const legacyCode = String(order.paymentCode || "").trim().toUpperCase();
  if (order.status !== "pending" || !/^AVTR[A-F0-9]{12}$/.test(legacyCode)) return order;

  const paymentCode = await createUniquePaymentCode();
  const updated = await HeyGenAvatarSetupOrderModel.findOneAndUpdate(
    { _id: order._id, status: "pending", paymentCode: legacyCode },
    { $set: { paymentCode, legacyPaymentCode: legacyCode } },
    { returnDocument: "after" },
  );
  if (updated) return updated;

  const latest = await HeyGenAvatarSetupOrderModel.findById(order._id).lean();
  return latest || order;
}

export const heygenAvatarSetupService = {
  async createOrder(input: { companyCode: string; userId: string }) {
    const companyCode = normalizeCompanyCode(input.companyCode);
    const existing = await HeyGenAvatarSetupOrderModel.findOne({ companyCode, createdBy: input.userId, status: "pending" })
      .sort({ createdAt: -1 }).lean();
    if (existing) {
      const current = await ensureCurrentPaymentCode(existing);
      return { ...publicOrder(current), qrUrl: makeQrUrl(current.bankId, current.accountNumber, current.accountName, current.amountVnd, current.paymentCode) };
    }

    const bankId = process.env.AI_CREDIT_SEPAY_BANK_ID?.trim();
    const accountNumber = process.env.AI_CREDIT_SEPAY_ACCOUNT_NUMBER?.trim();
    const accountName = process.env.AI_CREDIT_SEPAY_ACCOUNT_NAME?.trim();
    if (!bankId || !accountNumber || !accountName || !process.env.AI_CREDIT_SEPAY_API_KEY?.trim()) {
      throw Object.assign(new Error("Hệ thống chưa cấu hình thanh toán setup avatar."), { statusCode: 503 });
    }

    const paymentCode = await createUniquePaymentCode();

    const order = await HeyGenAvatarSetupOrderModel.create({
      companyCode,
      createdBy: input.userId,
      amountUsd: HEYGEN_AVATAR_SETUP_USD,
      exchangeRateVndPerUsd: HEYGEN_AVATAR_SETUP_EXCHANGE_RATE,
      amountVnd: HEYGEN_AVATAR_SETUP_AMOUNT_VND,
      accountNumber,
      bankId,
      accountName,
      paymentCode,
      paymentProvider: "sepay",
      status: "pending",
    });
    return { ...publicOrder(order), qrUrl: makeQrUrl(bankId, accountNumber, accountName, HEYGEN_AVATAR_SETUP_AMOUNT_VND, paymentCode) };
  },

  async getOrder(companyCodeInput: string, userId: string, orderId: string) {
    const order = await HeyGenAvatarSetupOrderModel.findOne({
      _id: orderId,
      companyCode: normalizeCompanyCode(companyCodeInput),
      createdBy: userId,
    }).lean();
    if (!order) throw Object.assign(new Error("Không tìm thấy đơn setup avatar."), { statusCode: 404 });
    const current = await ensureCurrentPaymentCode(order);
    return {
      ...publicOrder(current),
      qrUrl: makeQrUrl(current.bankId, current.accountNumber, current.accountName, current.amountVnd, current.paymentCode),
    };
  },

  async processSePayPayment(input: {
    accountNumber: string;
    paymentCode: string;
    transactionId: string;
    referenceCode?: string;
    transferAmount: number;
    transactionDate?: string;
  }) {
    const order = await HeyGenAvatarSetupOrderModel.findOne({
      accountNumber: input.accountNumber,
      paymentProvider: "sepay",
      $or: [
        { paymentCode: input.paymentCode.trim().toUpperCase() },
        { legacyPaymentCode: input.paymentCode.trim().toUpperCase() },
      ],
    }).lean();
    if (!order) return { matched: false as const };
    if (!Number.isSafeInteger(input.transferAmount) || input.transferAmount !== order.amountVnd) {
      return { matched: true as const, status: "amount_mismatch" as const, orderId: String(order._id), expectedAmount: order.amountVnd };
    }
    if (order.status === "paid") {
      return { matched: true as const, status: order.sepayTransactionId === input.transactionId ? "paid" as const : "already_paid" as const, orderId: String(order._id) };
    }
    if (order.status !== "pending") return { matched: true as const, status: "already_paid" as const, orderId: String(order._id) };

    const paid = await HeyGenAvatarSetupOrderModel.findOneAndUpdate(
      { _id: order._id, status: "pending", amountVnd: input.transferAmount },
      { $set: {
        status: "paid",
        paidAt: parseSePayDate(input.transactionDate),
        sepayTransactionId: input.transactionId,
        sepayReferenceCode: String(input.referenceCode || "").slice(0, 200),
      } },
      { returnDocument: "after" },
    );
    if (paid) return { matched: true as const, status: "paid" as const, orderId: String(paid._id) };

    const recovered = await HeyGenAvatarSetupOrderModel.findById(order._id).lean();
    if (recovered?.status === "paid" && recovered.sepayTransactionId === input.transactionId) {
      return { matched: true as const, status: "paid" as const, duplicate: true, orderId: String(order._id) };
    }
    return { matched: true as const, status: "already_paid" as const, orderId: String(order._id) };
  },
};
