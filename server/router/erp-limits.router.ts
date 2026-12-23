import { planHistory } from "../service/erp-plan-history";
import { warehouseLimit } from "../service/erp-features";
import { WarehouseModel } from "../model/warehouse.model";
import { socialQuota } from "../modules/marketing-suite/shared/social-quota";
import { topUpKinds } from "../../src/shared/erpTopUp";
import { createTopUp, topUpBalance, topUpOffers } from "../service/erp-top-up";
import { ErpTopUp } from "../model/erp-top-up.model";
import { Router } from "express";
import Joi from "joi";
import { CompanyModel } from "../model/company.model";
import "../model/user.model";
import "../model/branch.model";
import "../model/resource-item.model";
import "../modules/marketing-suite/shared/model/ai-subscription.model";
import { payOS, isPayOSConfigured } from "../config/payos";
import { requirePermission, requireAuth, type AuthenticatedRequest } from "../middleware/auth";
import { validateRequest } from "../middleware/validation";
import { aiUsage, sourceUsage } from "../service/erp-usage";
import { publicErpPurchaseService, trustedPublicAppOrigin } from "../service/public-erp-purchase.service";
import { quoteChange } from "../service/erp-change";
import { metrics, type Limits } from "../../src/shared/erpLimits";
import { scaleFields } from "../../src/shared/erpPricing";

export const limitSchema = Joi.object(Object.fromEntries(metrics.map(key =>
  [key, Joi.number().integer().min(["employees", "operators", "branches"].includes(key) ? 1 : 0).max(Number.MAX_SAFE_INTEGER).required()]
))).custom((value: Limits, helpers) => value.sales + value.operators > value.employees ? helpers.error("any.invalid") : value)
  .messages({ "any.invalid": "Tổng suất vận hành và Sales không được vượt số nhân viên." });

export async function summary(code: string, includeAdminUsage = false) {
  const company = await CompanyModel.findOne({ code }).select("serviceSubscription").lean();
  if (!company) throw Object.assign(new Error("Không tìm thấy doanh nghiệp."), { statusCode: 404 });
  const sub = company.serviceSubscription;
  const [people, branches, storage, ai, extra, warehouses, social, history] = await Promise.all([
    sourceUsage("User", code), sourceUsage("Branch", code), sourceUsage("ResourceItem", code),
    sub ? aiUsage(code, sub.startsAt, new Date()) : null, topUpBalance(code),
    WarehouseModel.countDocuments({ companyCode: code, isActive: true, kind: { $ne: "transit" } }),
    socialQuota(code),
    planHistory(code, includeAdminUsage),
  ]);
  const limit = warehouseLimit(sub);
  return {
    planHistory: history,
    counts: { warehouses, social: social.used },
    adminUsage: includeAdminUsage ? {
      warehouses: { used: warehouses, limit: Number.isFinite(limit) ? limit : null }, social,
      assistant: extra.assistant, credit: extra.credit,
    } : undefined,
    next: sub?.next && { plan: sub.next.planName, startsAt: sub.next.startsAt, expiresAt: sub.next.expiresAt },
    plan: sub?.planName, startsAt: sub?.startsAt, expiresAt: sub?.expiresAt, status: sub?.status,
    extraStorage: extra.storage * 1e9, contract: sub?.contract, used: { ...people, ...branches, ...storage, chat: 0, creative: 0, ...ai?.used },
    videoCredit: sub?.contract?.limits?.creative === undefined ? undefined : {
      used: ai?.video.used ?? 0, limit: sub.contract.limits.creative * 0.2, reserved: ai?.video.reserved ?? 0,
    },
    reserved: ai?.reserved, resetsAt: ai && sub && ai.resetsAt < sub.expiresAt ? ai.resetsAt : undefined,
  };
}

export const erpLimitsRouter = Router();
erpLimitsRouter.use(requireAuth, (req: AuthenticatedRequest, res, next) => {
  if (req.user?.role !== "admin" || !req.user.companyCode) return res.status(403).json({ message: "Chỉ quản trị viên doanh nghiệp được quản lý gói." });
  next();
});
erpLimitsRouter.get("/", async (req: AuthenticatedRequest, res, next) => {
  try { res.json(await summary(req.user!.companyCode!)); } catch (error) { next(error); }
});

async function storageEligible(code: string) {
  return Boolean(await CompanyModel.exists({ code, "serviceSubscription.status": "active",
    "serviceSubscription.expiresAt": { $gt: new Date() }, "serviceSubscription.contract.limits.storage": { $exists: true } }));
}

erpLimitsRouter.get("/top-ups", async (req: AuthenticatedRequest, res, next) => {
  try {
    const companyCode = req.user!.companyCode!;
    const [balance, orders, storage] = await Promise.all([
      topUpBalance(companyCode),
      ErpTopUp.find({ companyCode }).sort({ createdAt: -1 }).limit(30)
        .select("-_id orderCode kind quantity amount remaining status createdAt expiresAt checkoutUrl").lean(),
      storageEligible(companyCode),
    ]);
    const { videoGiftExpiresAt, ...balances } = balance;
    res.json({ offers: topUpOffers().filter(item => item.kind !== "storage" || storage),
      ready: Boolean(payOS && isPayOSConfigured), balance: balances, videoGiftExpiresAt,
      orders: orders.filter(o => o.kind !== "video-gift").map(o => ({ ...o, checkoutUrl: o.status === "pending" ? o.checkoutUrl : undefined })),
    });
  } catch (error) { next(error); }
});
erpLimitsRouter.post("/top-ups", requirePermission("settings:manage"), validateRequest({ body: Joi.object({
  requestId: Joi.string().guid().required(), kind: Joi.string().valid(...topUpKinds).required(),
  quantity: Joi.number().integer().positive().required(), expectedAmount: Joi.number().integer().positive().required(),
  months: Joi.number().integer().positive().required(),
}).unknown(false) }), async (req: AuthenticatedRequest, res) => {
  const companyCode = req.user!.companyCode!;
  if (!isPayOSConfigured || !payOS) return res.status(503).json({ message: "PayOS chưa sẵn sàng." });
  try {
    if (req.body.kind === "storage" && !await storageEligible(companyCode))
      return res.status(409).json({ message: "Cần gói ERP có hạn mức lưu trữ còn hiệu lực." });
    const result = await createTopUp({ ...req.body, companyCode, actorId: req.user!.id }, trustedPublicAppOrigin(req.get("origin")), payOS);
    res.status(201).json(result);
  } catch (error) {
    const message = error instanceof Error && error.name === "Error" ? error.message : "Không tạo được đơn nạp thêm.";
    res.status(400).json({ message });
  }
});

const changeSchema = Joi.object({
  kind: Joi.string().valid("renew", "expand", "next").required(),
  revision: Joi.string().guid().required(),
  included: Joi.array().items(Joi.string().max(50)).unique().max(2),
  plan: Joi.string().valid("basic", "advanced", "complete").required(),
  seats: Joi.object(Object.fromEntries(scaleFields.map(f => [f.key, Joi.number().integer().min(f.min).max(f.max).required()]))).required(),
  phone: Joi.string().trim().pattern(/^\+?[0-9\s().-]{8,30}$/),
  confirmedAmount: Joi.number().integer().min(2000),
  quotedAt: Joi.number().integer().min(0),
}).and("confirmedAmount", "quotedAt", "phone");

erpLimitsRouter.post("/change", requirePermission("settings:manage"), validateRequest({ body: changeSchema }), async (req: AuthenticatedRequest, res) => {
  try {
    const companyCode = req.user!.companyCode!;
    const company = await CompanyModel.findOne({ code: companyCode }).select("name ownerEmail serviceSubscription").lean();
    const now = Date.now();
    const quotedAt = req.body.quotedAt ?? now;
    if (quotedAt > now || now - quotedAt > 600000) throw new Error("Báo giá hết hiệu lực. Hãy tính lại.");
    const result = quoteChange(company?.serviceSubscription, req.body, new Date(quotedAt));
    const { amount, expiresAt, contract, modules, quote } = result;
    if (!req.body.confirmedAmount) return res.json({ amount, expiresAt, limits: contract.limits, quotedAt });
    if (req.body.confirmedAmount !== amount || !company || expiresAt.getTime() <= now) throw new Error("Báo giá đã thay đổi.");
    if (!payOS || !isPayOSConfigured) return res.status(503).json({ message: "PayOS chưa sẵn sàng." });
    const pricing = contract.pricing!;
    const payment = await publicErpPurchaseService.create({
      planCode: quote.code, payment: pricing.payment, scale: pricing.seats,
      industryPackage: pricing.industry === "architecture" || pricing.industry === "legal" ? "none" : pricing.industry,
      secondIndustryPackage: pricing.secondIndustry ?? "none",
      completeIndustryPackage: pricing.completeIndustryPackage ?? true,
      extraModules: pricing.extraModules ?? [],
      customer: { companyName: company.name, contactName: req.user!.displayName || company.name,
        email: company.ownerEmail, phone: req.body.phone },
    }, trustedPublicAppOrigin(req.get("origin")), payOS, {
      contract, amount, modules, change: { requestedBy: req.user!.id, companyCode, kind: req.body.kind, revision: req.body.revision, expiresAt },
    });
    res.json({ checkoutUrl: payment.checkoutUrl, orderCode: payment.orderCode });
  } catch (error) {
    res.status(400).json({ message: error instanceof Error ? error.message : "Không thể thay đổi gói." });
  }
});
