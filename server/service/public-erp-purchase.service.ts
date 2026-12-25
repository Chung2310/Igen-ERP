import bcrypt from "bcryptjs";
import { buildVietQrImageUrl } from "../modules/marketing-suite/message/service/company-sepay.service";
import { AiCreditPurchaseModel } from "../modules/marketing-suite/shared/model/ai-credit.model";
import { HeyGenAvatarSetupOrderModel } from "../modules/marketing-suite/shared/model/heygen-avatar-setup.model";
import { benefits, monthAt, type Contract } from "../../src/shared/erpLimits";
import { randomUUID, createHash, randomBytes, randomInt } from "node:crypto";
import type { ClientSession } from "mongoose";
import { Types } from "mongoose";
import QRCode from "qrcode";
import { normalizeIndustryPricingSelection, quotePublicErp, type IndustryPricingSelection, type IndustryPackage, type Payment, type PlanCode, type Scale } from "../../src/shared/erpPricing";
import { CompanyModel } from "../model/company.model";
import { UserModel } from "../model/user.model";
import { PublicErpPurchaseOrderModel, type PublicErpPurchaseOrderRecord } from "../model/public-erp-purchase-order.model";
import { TransactionModel } from "../model/transaction.model";
import { sanitizeModuleKeys } from "../config/module-keys";
import { syncCompanyPlan } from "./erp-plan-sync";
import { clearModuleCache } from "../middleware/require-module";
import { ensureDefaultPayrollPolicy } from "./payroll-policy-operations.service";
import { createCompanyAdminUser } from "../utils/company-admin-user";
import { createAccountSetupCredential, sendAccountSetupEmail } from "./account-setup.service";
import { resolvePublicErpPurchaseModules } from "./public-erp-purchase-entitlements";
import { grantVideoActivationGift } from "./erp-top-up";

const httpError = (message: string, statusCode = 400) => Object.assign(new Error(message), { statusCode });
const tokenHash = (token: string) => createHash("sha256").update(token).digest("hex");

export type PublicErpPurchaseInput = {
  planCode: PlanCode;
  payment: Payment;
  scale: { employees: number; operators: number; sales: number; branches: number };
  industryPackage: IndustryPackage;
  secondIndustryPackage?: IndustryPackage;
  completeIndustryPackage?: boolean;
  extraModules?: IndustryPricingSelection["extraModules"];
  customer: { companyName: string; contactName: string; email: string; phone: string; taxCode?: string };
};

type VerifiedPaymentOutcome = {
  matched: boolean;
  accepted: boolean;
  changedCompany?: string;
  setupEmail?: { token: string; email: string; displayName: string; companyName: string; companyCode: string; appOrigin: string };
  createdCompanyCode?: string;
  payrollSeededAt?: Date;
};

function serializeQuote(input: PublicErpPurchaseInput) {
  const scale: Scale = {
    employees: String(input.scale.employees), operators: String(input.scale.operators),
    sales: String(input.scale.sales), branches: String(input.scale.branches),
  };
  const selection = normalizeIndustryPricingSelection(input);
  const { errors, quotes } = quotePublicErp(scale, input.payment, selection);
  if (Object.keys(errors).length) throw httpError("Thông số quy mô không hợp lệ. Vui lòng kiểm tra lại bảng giá.");
  const quote = quotes.find(item => item.code === input.planCode);
  if (!quote || !Number.isSafeInteger(quote.due) || quote.due < 2000) throw httpError("Không thể xác định giá gói đã chọn.");
  return { quote, scale: input.scale, selection };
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

async function nextCompanyCode(orderCode: number, session: ClientSession) {
  const base = `IGEN${orderCode}`;
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const candidate = attempt === 0 ? base : `${base}-${attempt}`;
    if (!await CompanyModel.exists({ code: candidate }).session(session)) return candidate;
  }
  throw httpError("Không thể tạo mã doanh nghiệp tự động. Vui lòng liên hệ hỗ trợ.", 503);
}

function orderModules(order: PublicErpPurchaseOrderRecord) {
  return order.entitledModules?.length
    ? sanitizeModuleKeys(order.entitledModules)
    : resolvePublicErpPurchaseModules(order.planCode, order.industrySelection ?? order.industryPackage.code);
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

async function registrationTransfer() {
  const bankId = process.env.AI_CREDIT_SEPAY_BANK_ID?.trim();
  const accountNumber = process.env.AI_CREDIT_SEPAY_ACCOUNT_NUMBER?.trim();
  const accountName = process.env.AI_CREDIT_SEPAY_ACCOUNT_NAME?.trim();
  if (!bankId || !accountNumber || !accountName || !process.env.AI_CREDIT_SEPAY_API_KEY?.trim()) {
    throw httpError("Chưa cấu hình thanh toán SePay cho đăng ký tài khoản.", 503);
  }
  for (let attempt = 0; attempt < 4; attempt++) {
    const paymentCode = "IGERP" + randomBytes(6).toString("hex").toUpperCase();
    const collisions = await Promise.all([
      AiCreditPurchaseModel.exists({ paymentCode }), HeyGenAvatarSetupOrderModel.exists({ paymentCode }),
      PublicErpPurchaseOrderModel.exists({ paymentCode }),
    ]);
    if (!collisions.some(Boolean)) return { bankId, accountNumber, accountName, paymentCode };
  }
  throw httpError("Không tạo được mã chuyển khoản. Vui lòng thử lại.", 503);
}

type SePayReceipt = { paymentCode: string; accountNumber: string; transactionId: string };

export const publicErpPurchaseService = {
  async create(input: PublicErpPurchaseInput, origin: string, payOS?: any, amendment?: {
    change: NonNullable<PublicErpPurchaseOrderRecord["change"]>; contract: Contract; amount: number; modules: string[];
  }) {
    const { quote, scale, selection } = serializeQuote(input);
    const amount = amendment?.amount ?? quote.due;
    const contract: Contract = amendment?.contract ?? {
      revision: randomUUID(), limits: benefits(scale, quote), monitor: [],
      pricing: { version: 11, plan: quote.code, industry: selection.industryPackage, included: quote.primaryIncludedModuleCodes,
        secondIndustry: selection.secondIndustryPackage, completeIndustryPackage: selection.completeIndustryPackage,
        extraModules: selection.extraModules, seats: scale, payment: input.payment, due: quote.contractDue },
    };
    const transfer = !amendment && !payOS ? await registrationTransfer() : null;
    const webOrigin = appOrigin(origin);
    const orderCode = await nextOrderCode();
    const token = randomBytes(32).toString("hex");
    // Never reuse the status token, which travels in polling URLs, to set credentials.
    const setupToken = transfer ? randomBytes(32).toString("hex") : undefined;
    const order = await PublicErpPurchaseOrderModel.create({
      orderCode,
      planCode: quote.code,
      planName: quote.name,
      payment: input.payment,
      months: quote.months,
      scale,
      industryPackage: {
        code: selection.industryPackage,
        name: quote.industryPackageName,
        monthlyPrice: quote.industryPackageMonthly,
        totalPrice: quote.industryPackageDue,
      },
      industrySelection: selection,
      contract, change: amendment?.change,
      entitledModules: amendment ? sanitizeModuleKeys(amendment.modules) : resolvePublicErpPurchaseModules(quote.code, selection),
      ...(transfer && { paymentCode: transfer.paymentCode, sepayAccountNumber: transfer.accountNumber }),
      publicAppOrigin: webOrigin,
      listMonthlyVnd: quote.listMonthly,
      discountRate: quote.discountRate,
      discountVnd: quote.discountAmount,
      amountVnd: amount,
      customer: safeCustomer(input.customer),
      status: "pending_payment",
      publicTokenHash: tokenHash(token),
      checkoutSetupHash: setupToken && tokenHash(setupToken),
    });

    if (transfer) {
      const { bankId, accountNumber, accountName, paymentCode } = transfer;
      return {
        orderCode, token, setupToken, checkoutUrl: "", amountVnd: amount, accountNumber, accountName,
        bankBin: bankId, transferContent: paymentCode, customer: order.customer,
        qrImage: buildVietQrImageUrl(bankId, accountNumber, accountName, amount, paymentCode),
      };
    }
    const returnUrl = `${webOrigin}/?serviceOrder=${orderCode}&token=${encodeURIComponent(token)}`;
    const cancelUrl = `${webOrigin}/?serviceOrder=${orderCode}&token=${encodeURIComponent(token)}&paymentCancelled=1`;
    try {
      const paymentLink = await payOS.paymentRequests.create({
        orderCode,
        amount,
        description: `iGen ${orderCode}`,
        cancelUrl: amendment ? webOrigin : cancelUrl,
        returnUrl: amendment ? webOrigin : returnUrl,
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
        amountVnd: amount,
        qrImage,
        accountNumber: paymentLink.accountNumber,
        accountName: paymentLink.accountName,
        bankBin: paymentLink.bin,
        transferContent: paymentLink.description,
        customer: order.customer,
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
      .select("orderCode planName months amountVnd status paidAt activatedCompanyCode accountSetupEmailStatus accountSetupEmailAttemptedAt provisioningIssue customer.email")
      .lean();
    if (!order) throw httpError("Không tìm thấy đơn hàng.", 404);
    const admin = order.activatedCompanyCode
      ? await UserModel.findOne({ email: order.customer.email, companyCode: order.activatedCompanyCode, role: "admin" }).select("password").lean()
      : null;
    const { customer: _customer, ...publicOrder } = order;
    return { ...publicOrder, accountPasswordSet: Boolean(admin?.password) };
  },

  async processSePayPayment(receipt: SePayReceipt, amount: number) {
    const order = await PublicErpPurchaseOrderModel.findOne({ paymentCode: receipt.paymentCode }).select("orderCode").lean();
    if (!order) return { matched: false, accepted: false };
    return publicErpPurchaseService.recordVerifiedPayment(order.orderCode, amount, "00", receipt);
  },

  async recordVerifiedPayment(orderCode: number, amount: number, code: string, receipt?: SePayReceipt) {
    const actor = receipt ? "system:sepay" : "system:payos";
    const outcome: VerifiedPaymentOutcome = await PublicErpPurchaseOrderModel.db.transaction(async (session): Promise<VerifiedPaymentOutcome> => {
      const order = await PublicErpPurchaseOrderModel.findOne({ orderCode }).session(session);
      if (!order) return { matched: false, accepted: true };
      if (receipt) {
        if (order.paymentCode !== receipt.paymentCode || order.sepayAccountNumber !== receipt.accountNumber ||
            (order.sepayTransactionId && order.sepayTransactionId !== receipt.transactionId)) {
          return { matched: true, accepted: false };
        }
        order.sepayTransactionId = receipt.transactionId;
      } else if (order.paymentCode) {
        return { matched: true, accepted: false };
      }
      if (code !== "00") {
        if (order.status === "pending_payment") {
          order.status = "payment_failed";
          await order.save({ session });
        }
        return { matched: true, accepted: true };
      }
      if (Number(amount) !== order.amountVnd) {
        console.error("[publicErpPurchaseService.recordVerifiedPayment] Payment amount mismatch", { orderCode });
        return { matched: true, accepted: false };
      }
      if (order.status === "activated") return { matched: true, accepted: true };

      const now = new Date();
      order.status = "paid_pending_activation";
      order.paidAt ||= now;
      const startsAt = order.paidAt || now;
      if (order.change) {
        const { companyCode, revision, kind, expiresAt } = order.change;
        const company = await CompanyModel.findOne({ code: companyCode }).session(session);
        const sub = company?.serviceSubscription;
        if (!company || !sub || sub.next || sub.status !== "active" || sub.contract?.revision !== revision || !order.contract ||
          (kind === "expand" && sub.expiresAt <= now) || expiresAt <= now) {
          order.provisioningIssue = "Gói đã thay đổi hoặc hết hạn khi thanh toán. Cần đối soát giao dịch.";
          await order.save({ session });
          return { matched: true, accepted: true };
        }
        const next = {
          planId: new Types.ObjectId(), contract: order.contract, planName: order.planName,
          priceVnd: order.contract.pricing!.due, modules: orderModules(order), status: "active" as const,
          startsAt: sub.expiresAt > now ? sub.expiresAt : now, expiresAt, assignedBy: actor,
        };
        if (kind === "next" && sub.expiresAt > now) {
          sub.next = next;
        } else {
          if (sub.expiresAt > now) next.startsAt = sub.startsAt;
          company.serviceSubscription = next;
          company.enabledModules = orderModules(order);
        }
        company.markModified("serviceSubscription");
        await company.save({ session });
        order.status = "activated";
        order.activatedAt = now;
        order.activatedBy = actor;
        order.activatedCompanyCode = companyCode;
        order.provisioningIssue = "";
        await order.save({ session });
        return { matched: true, accepted: true, changedCompany: companyCode };
      }
      const existingUser = await UserModel.findOne({ email: order.customer.email }).session(session);
      if (existingUser) {
        order.provisioningIssue = "Email đã được sử dụng cho một tài khoản khác. Cần quản trị viên hỗ trợ ghép đơn với doanh nghiệp phù hợp.";
        await order.save({ session });
        return { matched: true, accepted: true };
      }

      const companyCode = await nextCompanyCode(order.orderCode, session);
      const setupCredential = createAccountSetupCredential(now);
      const modules = orderModules(order);
      const company = new CompanyModel({
        code: companyCode,
        name: order.customer.companyName,
        ownerEmail: order.customer.email,
        businessType: order.industryPackage.code === "education" ? "education" : order.industryPackage.code === "labor" ? "labor" : "general",
        enabledModules: modules,
        lifecycleStatus: "active",
        createdAt: now,
        serviceSubscription: {
          contract: order.contract,
          planId: new Types.ObjectId(),
          planName: order.planName,
          priceVnd: order.amountVnd,
          modules,
          startsAt,
          expiresAt: monthAt(startsAt, order.months),
          status: "active",
          assignedBy: actor,
        },
      });
      await company.save({ session });
      await grantVideoActivationGift(companyCode, order.planCode, actor, String(order.orderCode), startsAt, session);
      const createdAdmin = await createCompanyAdminUser({
        companyCode,
        companyName: order.customer.companyName,
        ownerName: order.customer.contactName,
        ownerEmail: order.customer.email,
        phone: order.customer.phone,
        accountSetupTokenHash: setupCredential.tokenHash,
        accountSetupTokenExpiresAt: setupCredential.expiresAt,
      }, session);

      order.status = "activated";
      order.activatedAt = now;
      order.activatedBy = actor;
      order.activatedCompanyCode = companyCode;
      order.activatedAdminId = String(createdAdmin._id);
      order.activationReason = "Tự động tạo doanh nghiệp, admin và cấp gói sau khi xác nhận thanh toán.";
      order.accountSetupEmailStatus = "pending";
      order.accountSetupEmailAttemptedAt = now;
      order.provisioningIssue = "";
      await order.save({ session });
      return {
        matched: true,
        accepted: true,
        setupEmail: {
          token: setupCredential.token,
          email: order.customer.email,
          displayName: order.customer.contactName,
          companyName: order.customer.companyName,
          companyCode,
          appOrigin: order.publicAppOrigin || process.env.VITE_APP_URL || process.env.APP_URL || "",
        },
        createdCompanyCode: companyCode,
        payrollSeededAt: startsAt,
      };
    });

    if (outcome.changedCompany) await syncCompanyPlan(outcome.changedCompany);
    if (outcome.setupEmail) {
      let emailSent = false;
      try {
        await sendAccountSetupEmail(outcome.setupEmail);
        emailSent = true;
      } catch (error) {
        console.error("[publicErpPurchaseService] Account setup email failed", { orderCode, error });
      }
      await PublicErpPurchaseOrderModel.updateOne({ orderCode, status: "activated" }, {
        $set: { accountSetupEmailStatus: emailSent ? "sent" : "failed" },
      });
      clearModuleCache(outcome.createdCompanyCode!);
      await ensureDefaultPayrollPolicy(outcome.createdCompanyCode!, "system", outcome.payrollSeededAt!)
        .catch((error) => console.error("[publicErpPurchaseService] Default payroll policy seed failed", { orderCode, error }));
    }
    return { matched: outcome.matched, accepted: outcome.accepted };
  },

  async setRegistrationPassword(orderCode: number, setupToken: string, password: string) {
    const expired = () => httpError("Phiên đặt mật khẩu không còn hiệu lực. Nếu đã đặt mật khẩu, hãy đăng nhập. Nếu chưa, hãy kiểm tra email hoặc liên hệ hỗ trợ.", 409);
    const order = await PublicErpPurchaseOrderModel.findOne({
      orderCode, status: "activated", checkoutSetupHash: tokenHash(setupToken),
      activatedAt: { $gt: new Date(Date.now() - 30 * 60_000) },
      change: { $exists: false },
    }).select("+activatedAdminId activatedCompanyCode customer.email").lean();
    if (!order?.activatedAdminId || !order.activatedCompanyCode) throw expired();
    const passwordHash = await bcrypt.hash(password, 10);
    // The email link and checkout compete for the same one-time passwordless state.
    const result = await UserModel.updateOne({
      _id: order.activatedAdminId, companyCode: order.activatedCompanyCode,
      role: "admin", email: order.customer.email, password: null,
      accountSetupTokenExpiresAt: { $gt: new Date() },
    }, {
      $set: { password: passwordHash },
      $unset: { accountSetupTokenHash: 1, accountSetupTokenExpiresAt: 1 },
    });
    if (!result.modifiedCount) throw expired();
    return { accountPasswordSet: true };
  },

  async resendAccountSetupEmail(orderCode: number, token: string) {
    const stalePendingBefore = new Date(Date.now() - 2 * 60 * 1000);
    const order = await PublicErpPurchaseOrderModel.findOneAndUpdate({
      orderCode,
      publicTokenHash: tokenHash(token),
      status: "activated",
      $or: [
        { accountSetupEmailStatus: { $ne: "pending" } },
        { accountSetupEmailStatus: "pending", accountSetupEmailAttemptedAt: { $lt: stalePendingBefore } },
        { accountSetupEmailStatus: "pending", accountSetupEmailAttemptedAt: null },
      ],
    }, { $set: { accountSetupEmailStatus: "pending", accountSetupEmailAttemptedAt: new Date() } }, { returnDocument: "after" });
    if (!order) throw httpError("Đơn chưa sẵn sàng gửi liên kết hoặc yêu cầu đang được xử lý.", 409);
    const admin = await UserModel.findOne({ email: order.customer.email, companyCode: order.activatedCompanyCode, role: "admin" });
    if (!admin) {
      order.accountSetupEmailStatus = "failed";
      await order.save();
      throw httpError("Không tìm thấy tài khoản admin của đơn hàng.", 404);
    }
    if (admin.password) {
      order.accountSetupEmailStatus = "not_required";
      await order.save();
      return { sent: false, accountPasswordSet: true };
    }

    const setupCredential = createAccountSetupCredential();
    admin.accountSetupTokenHash = setupCredential.tokenHash;
    admin.accountSetupTokenExpiresAt = setupCredential.expiresAt;
    await admin.save();
    try {
      await sendAccountSetupEmail({
        token: setupCredential.token,
        email: order.customer.email,
        displayName: order.customer.contactName,
        companyName: order.customer.companyName,
        companyCode: order.activatedCompanyCode,
        appOrigin: order.publicAppOrigin || process.env.VITE_APP_URL || process.env.APP_URL || "",
      });
      order.accountSetupEmailStatus = "sent";
      await order.save();
      return { sent: true, accountPasswordSet: false };
    } catch (error) {
      order.accountSetupEmailStatus = "failed";
      await order.save();
      console.error("[publicErpPurchaseService] Account setup email retry failed", { orderCode, error });
      throw httpError("Chưa gửi được email đặt mật khẩu. Vui lòng thử lại sau.", 502);
    }
  },

  async listForAdmin(limit = 100) {
    return PublicErpPurchaseOrderModel.find().sort({ createdAt: -1 }).limit(Math.min(Math.max(limit, 1), 200))
      .select("-publicTokenHash -checkoutUrl -publicAppOrigin")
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
    const order = await PublicErpPurchaseOrderModel.findOne({ orderCode }).session(session);
    if (!order || order.status !== "paid_pending_activation") throw httpError("Đơn không còn ở trạng thái chờ kích hoạt.", 409);
    if (order.change) throw httpError("Đơn thay đổi gói cần đối soát, không thể kích hoạt như đơn mới.", 409);
    const admin = await UserModel.exists({ email: order.customer.email, companyCode: code, role: "admin", disabledAt: null, isActive: true }).session(session);
    if (!admin) throw httpError("Hãy tạo tài khoản admin bằng đúng email người đăng ký trước khi ghi nhận kích hoạt.", 409);

    const modules = orderModules(order);
    const startsAt = new Date();
    if (company.serviceSubscription?.next) throw httpError("Doanh nghiệp đã trả trước kỳ tiếp theo.", 409);
    company.enabledModules = modules;
    company.serviceSubscription = {
      contract: order.contract,
      planId: new Types.ObjectId(),
      planName: order.planName,
      priceVnd: order.amountVnd,
      modules,
      startsAt,
      expiresAt: monthAt(startsAt, order.months),
      status: "active",
      assignedBy: actorId,
    };
    await company.save({ session });

    order.status = "activated";
    order.activatedAt = new Date();
    order.activatedBy = actorId;
    order.activatedCompanyCode = code;
    order.activationReason = reason.trim().slice(0, 500);
    order.accountSetupEmailStatus = "not_required";
    order.provisioningIssue = "";
    await order.save({ session });
    clearModuleCache(code);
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

export function serializePublicPurchaseStatus(order: {
  orderCode: number;
  planName: string;
  months: number;
  amountVnd: number;
  status: PublicErpPurchaseOrderRecord["status"];
  paidAt: Date | null;
  activatedCompanyCode?: string;
  accountSetupEmailStatus?: PublicErpPurchaseOrderRecord["accountSetupEmailStatus"];
  accountSetupEmailAttemptedAt?: Date | null;
  provisioningIssue?: string;
  accountPasswordSet?: boolean;
}) {
  return {
    orderCode: order.orderCode,
    planName: order.planName,
    months: order.months,
    amountVnd: order.amountVnd,
    status: order.status,
    paidAt: order.paidAt,
    activatedCompanyCode: order.activatedCompanyCode || "",
    accountSetupEmailStatus: order.accountSetupEmailStatus || "not_required",
    accountSetupEmailAttemptedAt: order.accountSetupEmailAttemptedAt || null,
    provisioningIssue: order.provisioningIssue || "",
    accountPasswordSet: Boolean(order.accountPasswordSet),
  };
}
