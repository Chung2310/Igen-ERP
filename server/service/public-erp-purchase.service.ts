import { createHash, randomBytes, randomInt } from "node:crypto";
import type { ClientSession } from "mongoose";
import QRCode from "qrcode";
import { quoteErp, type IndustryPackage, type Payment, type PlanCode, type Scale } from "../../src/shared/erpPricing";
import { CompanyModel } from "../model/company.model";
import { UserModel } from "../model/user.model";
import { PublicErpPurchaseOrderModel, type PublicErpPurchaseOrderRecord } from "../model/public-erp-purchase-order.model";
import { TransactionModel } from "../model/transaction.model";

const httpError = (message: string, statusCode = 400) => Object.assign(new Error(message), { statusCode });
const tokenHash = (token: string) => createHash("sha256").update(token).digest("hex");

export type PublicErpPurchaseInput = {
  planCode: PlanCode;
  payment: Payment;
  scale: { employees: number; operators: number; sales: number; branches: number };
  industryPackage: IndustryPackage;
  customer: { companyName: string; contactName: string; email: string; phone: string; taxCode?: string };
};

function serializeQuote(input: PublicErpPurchaseInput) {
  const scale: Scale = {
    employees: String(input.scale.employees), operators: String(input.scale.operators),
    sales: String(input.scale.sales), branches: String(input.scale.branches),
  };
  const { errors, quotes } = quoteErp(scale, input.payment, input.industryPackage);
  if (Object.keys(errors).length) throw httpError("Thông số quy mô không hợp lệ. Vui lòng kiểm tra lại bảng giá.");
  const quote = quotes.find(item => item.code === input.planCode);
  if (!quote || !Number.isSafeInteger(quote.due) || quote.due < 2000) throw httpError("Không thể xác định giá gói đã chọn.");
  return { quote, scale: input.scale };
}

async function nextOrderCode() {
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const orderCode = randomInt(10_000_000, 99_999_999);
    const [purchaseOrder, walletTransaction] = await Promise.all([
      PublicErpPurchaseOrderModel.exists({ orderCode }),
      TransactionModel.exists({ orderCode }),
    ]);
    if (!purchaseOrder && !walletTransaction) return orderCode;
  }
  throw httpError("Không thể tạo mã đơn hàng lúc này. Vui lòng thử lại.", 503);
}

function safeCustomer(input: PublicErpPurchaseInput["customer"]) {
  return {
    companyName: input.companyName.trim().slice(0, 160),
    contactName: input.contactName.trim().slice(0, 120),
    email: input.email.trim().toLowerCase().slice(0, 254),
    phone: input.phone.trim().slice(0, 30),
    taxCode: String(input.taxCode || "").trim().slice(0, 30),
  };
}

function appOrigin(value: string) {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error();
    return url.origin;
  } catch {
    throw httpError("Máy chủ chưa cấu hình địa chỉ website để trả kết quả thanh toán.", 503);
  }
}

export const publicErpPurchaseService = {
  async create(input: PublicErpPurchaseInput, origin: string, payOS: any) {
    const { quote, scale } = serializeQuote(input);
    const orderCode = await nextOrderCode();
    const token = randomBytes(32).toString("hex");
    const order = await PublicErpPurchaseOrderModel.create({
      orderCode,
      planCode: quote.code,
      planName: quote.name,
      payment: input.payment,
      months: quote.months,
      scale,
      industryPackage: {
        code: input.industryPackage,
        name: quote.industryPackageName,
        monthlyPrice: quote.industryPackageMonthly,
        totalPrice: quote.industryPackageDue,
      },
      listMonthlyVnd: quote.listMonthly,
      discountRate: quote.discountRate,
      discountVnd: quote.discountAmount,
      amountVnd: quote.due,
      customer: safeCustomer(input.customer),
      status: "pending_payment",
      publicTokenHash: tokenHash(token),
    });

    const webOrigin = appOrigin(origin);
    const returnUrl = `${webOrigin}/?serviceOrder=${orderCode}&token=${encodeURIComponent(token)}`;
    const cancelUrl = `${webOrigin}/?serviceOrder=${orderCode}&token=${encodeURIComponent(token)}&paymentCancelled=1`;
    try {
      const paymentLink = await payOS.paymentRequests.create({
        orderCode,
        amount: quote.due,
        description: `iGen ${orderCode}`,
        cancelUrl,
        returnUrl,
        buyerName: order.customer.contactName,
        buyerCompanyName: order.customer.companyName,
        buyerTaxCode: order.customer.taxCode || undefined,
        buyerEmail: order.customer.email,
        buyerPhone: order.customer.phone,
      });
      if (!paymentLink.qrCode || !paymentLink.accountNumber || !paymentLink.accountName) {
        throw new Error("PayOS không trả đủ thông tin chuyển khoản.");
      }
      const qrImage = await QRCode.toDataURL(paymentLink.qrCode, { width: 320, margin: 1 });
      order.paymentLinkId = String(paymentLink.paymentLinkId || "");
      order.checkoutUrl = String(paymentLink.checkoutUrl || "");
      await order.save();
      if (!order.checkoutUrl) throw new Error("PayOS không trả liên kết thanh toán.");
      return {
        orderCode,
        token,
        checkoutUrl: order.checkoutUrl,
        amountVnd: quote.due,
        qrImage,
        accountNumber: paymentLink.accountNumber,
        accountName: paymentLink.accountName,
        bankBin: paymentLink.bin,
        transferContent: paymentLink.description,
      };
    } catch (error) {
      order.status = "payment_failed";
      await order.save().catch(() => undefined);
      console.error("[publicErpPurchaseService.create] PayOS checkout failed", { orderCode, error });
      throw httpError("Chưa thể tạo thanh toán PayOS. Vui lòng thử lại hoặc chọn tư vấn.", 502);
    }
  },

  async publicStatus(orderCode: number, token: string) {
    const order = await PublicErpPurchaseOrderModel.findOne({ orderCode, publicTokenHash: tokenHash(token) })
      .select("orderCode planName months amountVnd status paidAt")
      .lean();
    if (!order) throw httpError("Không tìm thấy đơn hàng.", 404);
    return order;
  },

  async recordVerifiedPayment(orderCode: number, amount: number, code: string) {
    const order = await PublicErpPurchaseOrderModel.findOne({ orderCode });
    if (!order) return { matched: false, accepted: true };
    if (code !== "00") {
      if (order.status === "pending_payment") {
        order.status = "payment_failed";
        await order.save();
      }
      return { matched: true, accepted: true };
    }
    if (Number(amount) !== order.amountVnd) {
      console.error("[publicErpPurchaseService.recordVerifiedPayment] PayOS amount mismatch", { orderCode });
      return { matched: true, accepted: false };
    }
    if (order.status === "paid_pending_activation" || order.status === "activated") {
      return { matched: true, accepted: true };
    }
    order.status = "paid_pending_activation";
    order.paidAt = new Date();
    await order.save();
    return { matched: true, accepted: true };
  },

  async listForAdmin(limit = 100) {
    return PublicErpPurchaseOrderModel.find().sort({ createdAt: -1 }).limit(Math.min(Math.max(limit, 1), 200))
      .select("-publicTokenHash -checkoutUrl")
      .lean();
  },

  async markActivated(
    orderCode: number,
    companyCode: string,
    actorId: string,
    reason: string,
    session: ClientSession,
  ) {
    const code = companyCode.trim().toUpperCase();
    const company = await CompanyModel.findOne({ code }).session(session);
    if (!company) throw httpError("Không tìm thấy doanh nghiệp đã tạo.", 404);
    if (company.serviceSubscription?.status !== "active" || company.serviceSubscription.expiresAt <= new Date()) {
      throw httpError("Hãy tạo và kích hoạt gói dịch vụ cho doanh nghiệp trước.", 409);
    }
    const order = await PublicErpPurchaseOrderModel.findOne({ orderCode }).session(session);
    if (!order || order.status !== "paid_pending_activation") throw httpError("Đơn không còn ở trạng thái chờ kích hoạt.", 409);
    const admin = await UserModel.exists({ email: order.customer.email, companyCode: code, role: "admin", disabledAt: null, isActive: true }).session(session);
    if (!admin) throw httpError("Hãy tạo tài khoản admin bằng đúng email người đăng ký trước khi ghi nhận kích hoạt.", 409);
    order.status = "activated";
    order.activatedAt = new Date();
    order.activatedBy = actorId;
    order.activatedCompanyCode = code;
    order.activationReason = reason.trim().slice(0, 500);
    await order.save({ session });
    return order;
  },
};

export function trustedPublicAppOrigin(requestOrigin: string | undefined) {
  const configured = process.env.VITE_APP_URL || process.env.APP_URL;
  if (configured) return appOrigin(configured);
  if (process.env.NODE_ENV !== "production" && requestOrigin && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(requestOrigin)) {
    return requestOrigin;
  }
  throw httpError("Máy chủ chưa cấu hình địa chỉ website để trả kết quả thanh toán.", 503);
}

export function serializePublicPurchaseStatus(order: Pick<PublicErpPurchaseOrderRecord, "orderCode" | "planName" | "months" | "amountVnd" | "status" | "paidAt">) {
  return {
    orderCode: order.orderCode,
    planName: order.planName,
    months: order.months,
    amountVnd: order.amountVnd,
    status: order.status,
    paidAt: order.paidAt,
  };
}
