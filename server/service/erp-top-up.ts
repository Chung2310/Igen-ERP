import { CompanyModel } from "../model/company.model";
import { randomInt } from "node:crypto";
import { type ClientSession, type Types } from "mongoose";
import { monthAt } from "../../src/shared/erpLimits";
import { quoteTopUp, topUpCatalog, type TopUpKind, type TopUpLedgerKind } from "../../src/shared/erpTopUp";
import { ErpTopUp } from "../model/erp-top-up.model";

export const isTopUpCode = (value: number) => Number.isSafeInteger(value) && value >= 100_000_000 && value < 1_000_000_000;

export const topUpOffers = () => topUpCatalog;

export async function grantVideoActivationGift(companyCode: string, plan: "basic" | "advanced" | "complete", actorId: string,
  activationKey: string, startsAt = new Date(), session?: ClientSession) {
  const credits = { basic: 60, advanced: 150, complete: 300 }[plan];
  const key = { companyCode: companyCode.trim().toUpperCase(), actorId, requestId: `video-activation:${activationKey}` };
  const expiresAt = new Date(startsAt.getTime() + 60 * 86_400_000);
  const orderCode = randomInt(100_000_000, 1_000_000_000);
  return ErpTopUp.findOneAndUpdate(key, { $setOnInsert: {
    ...key, orderCode, kind: "video-gift", quantity: credits, unitPrice: 0, amount: 0, months: 1,
    status: "paid", paidAt: startsAt, expiresAt, remaining: credits,
  } }, { upsert: true, returnDocument: "after", ...(session ? { session } : {}) });
}

type OrderInput = {
  companyCode: string; actorId: string; requestId: string; kind: TopUpKind;
  quantity: number; expectedAmount: number; months: number;
};
type PaymentClient = { paymentRequests: { create(input: {
  orderCode: number; amount: number; description: string; returnUrl: string; cancelUrl: string;
}): Promise<{ checkoutUrl: string; paymentLinkId: string }> } };

export async function createTopUp(input: OrderInput, origin: string, provider: PaymentClient) {
  const { companyCode, actorId, requestId, quantity, kind } = input;
  const offer = topUpOffers().find(x => x.kind === kind && x.months === input.months);
  const quote = offer && quoteTopUp(offer, quantity);
  if (!offer || !quote || quote.amount !== input.expectedAmount)
    throw new Error("Số lượng hoặc báo giá đã thay đổi. Hãy tải lại trang.");
  const key = { companyCode, actorId, requestId };
  const { amount, unitPrice } = quote;
  const orderCode = randomInt(100_000_000, 1_000_000_000);
  const order = await ErpTopUp.findOneAndUpdate(key, { $setOnInsert: {
    ...key, orderCode, amount, quantity, kind, unitPrice, months: offer.months,
  } }, { upsert: true, returnDocument: "after" });
  if (!order || order.kind !== kind || order.quantity !== quantity || order.amount !== amount || order.months !== offer.months)
    throw new Error("Mã yêu cầu đã được sử dụng cho một đơn khác.");
  if (order.orderCode !== orderCode) {
    if (order.status !== "pending" || !order.checkoutUrl) throw new Error("Đơn đã được ghi nhận. Hãy kiểm tra lịch sử nạp thêm.");
    return { orderCode: order.orderCode, checkoutUrl: order.checkoutUrl };
  }
  const url = new URL("/goi-ai", origin);
  url.searchParams.set("sub", kind === "storage" ? "goi-dung-luong" : "nap-ngoai-goi");
  url.searchParams.set("topUpOrder", String(orderCode));
  try {
    const link = await provider.paymentRequests.create({
      orderCode, amount, description: "IGEN " + orderCode, returnUrl: url.href, cancelUrl: url.href + "&cancelled=1",
    });
    if (!link.paymentLinkId || new URL(link.checkoutUrl).protocol !== "https:") throw new Error();
    await ErpTopUp.updateOne({ orderCode }, { $set: { checkoutUrl: link.checkoutUrl, paymentLinkId: link.paymentLinkId } });
    return { orderCode, checkoutUrl: link.checkoutUrl };
  } catch {
    await ErpTopUp.updateOne({ orderCode, status: "pending" }, { $set: { status: "failed" } });
    throw new Error("Không tạo được liên kết PayOS. Vui lòng thử lại.");
  }
}

// Called only after the existing PayOS webhook verifier has validated the payload.
export async function recordTopUp(data: { orderCode: number; amount: number; code: string; currency: string; paymentLinkId: string }) {
  const order = await ErpTopUp.findOne({ orderCode: data.orderCode }).lean();
  if (!order || !order.paymentLinkId || order.paymentLinkId !== data.paymentLinkId || data.currency !== "VND" || data.amount !== order.amount)
    return false;
  if (data.code !== "00") return true;
  const paidAt = new Date();
  const expiresAt = order.kind === "storage" ? monthAt(paidAt, 1)
    : order.kind === "video-gift" ? new Date(+paidAt + 60 * 86400000)
    : new Date(+paidAt + (order.months === 12 ? 365 : 30) * 86400000);
  await ErpTopUp.updateOne({ _id: order._id, status: { $ne: "paid" } }, {
    $set: { status: "paid", paidAt, expiresAt, remaining: order.quantity },
  });
  return true;
}

export async function grantCompanyCredits(input: {
  companyCode: string; actorId: string; requestId: string; quantity: number; months: number;
}, session: ClientSession) {
  const companyCode = input.companyCode.trim().toUpperCase();
  const { actorId, requestId, quantity, months } = input;
  if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 10_000 * months || ![1, 12].includes(months)) {
    throw Object.assign(new Error("Số Credit hoặc kỳ hạn không hợp lệ."), { statusCode: 400 });
  }
  if (!await CompanyModel.exists({ code: companyCode }).session(session)) {
    throw Object.assign(new Error("Không tìm thấy doanh nghiệp."), { statusCode: 404 });
  }
  const expiresAt = new Date(Date.now() + (months === 12 ? 365 : 30) * 86400000);
  const [lot] = await ErpTopUp.create([{
    companyCode, actorId, requestId, quantity, months, remaining: quantity, expiresAt,
    kind: "credit", status: "granted", amount: 0, unitPrice: 0,
    orderCode: randomInt(100_000_000, 1_000_000_000),
  }], { session });
  return { companyCode, quantity, expiresAt, orderCode: lot.orderCode };
}

export async function topUpBalance(companyCode: string, session?: ClientSession) {
  const balance: Record<TopUpLedgerKind, number> & { videoGiftExpiresAt: Date | null } = {
    assistant: 0, credit: 0, storage: 0, "video-gift": 0, videoGiftExpiresAt: null,
  };
  if (ErpTopUp.db.readyState !== 1) return balance;
  const rows = await ErpTopUp.aggregate<{ _id: TopUpLedgerKind; total: number; nextExpiryAt?: Date }>([
    { $match: { companyCode, status: { $in: ["paid", "granted"] }, expiresAt: { $gt: new Date() } } },
    { $group: { _id: "$kind", total: { $sum: "$remaining" }, nextExpiryAt: { $min: "$expiresAt" } } },
  ]).session(session ?? null);
  for (const row of rows) {
    balance[row._id] = Math.round((row.total + Number.EPSILON) * 100) / 100;
    if (row._id === "video-gift") balance.videoGiftExpiresAt = row.nextExpiryAt ?? null;
  }
  return balance;
}

export type TopUpDebit = { order: Types.ObjectId; amount: number };
export async function reserveTopUp(companyCode: string, assistant: boolean, cost: number, session?: ClientSession, usageKind = "", videoGiftOnly = false) {
  if (!session || ErpTopUp.db.readyState !== 1) return [];
  const video = usageKind.trim().toLowerCase() === "video";
  const eligibleKinds: TopUpLedgerKind[] = videoGiftOnly ? ["video-gift"] : video ? ["video-gift", "credit"] : assistant ? ["assistant", "credit"] : ["credit"];
  const lots = await ErpTopUp.find({ companyCode, status: { $in: ["paid", "granted"] }, expiresAt: { $gt: new Date() },
    kind: { $in: eligibleKinds }, remaining: { $gt: 0 } })
    .sort({ expiresAt: 1, _id: 1 }).session(session).lean();
  if (assistant) lots.sort((a,b) => Number(a.kind === "credit") - Number(b.kind === "credit"));
  const debits: TopUpDebit[] = [];
  let need = Math.round(cost * 100);
  for (const lot of lots) {
    const take = Math.min(need, Math.round(lot.remaining * 100));
    if (take > 0) debits.push({ order: lot._id, amount: take / 100 });
    need -= take;
    if (!need) break;
  }
  if (need) return [];
  for (const debit of debits) {
    const result = await ErpTopUp.updateOne({ _id: debit.order, companyCode, remaining: { $gte: debit.amount } },
      [{ $set: { remaining: { $round: [{ $subtract: ["$remaining", debit.amount] }, 2] } } }], { session, updatePipeline: true });
    if (!result.matchedCount) throw new Error("Số dư credit đã thay đổi.");
  }
  return debits;
}

export async function refundTopUp(companyCode: string, debits: TopUpDebit[], session?: ClientSession) {
  if (!session) throw new Error("Cần giao dịch để hoàn credit.");
  for (const debit of debits) {
    await ErpTopUp.updateOne({ companyCode, _id: debit.order, status: { $in: ["paid", "granted"] }, expiresAt: { $gt: new Date() } },
      [{ $set: { remaining: { $round: [{ $add: ["$remaining", debit.amount] }, 2] } } }], { session, updatePipeline: true });
  }
}
