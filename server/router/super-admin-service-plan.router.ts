import { randomUUID } from "node:crypto";
import { summary, limitSchema } from "./erp-limits.router";
import { scaleFields, industryPackages, industryModulePrices } from "../../src/shared/erpPricing";
import type { StandardGrant } from "../../src/shared/erpGrant";
import { metrics } from "../../src/shared/erpLimits";
import { CompanyModel } from "../model/company.model";
import { AdminActionModel } from "../model/admin-action.model";
import { Router, type Response } from "express";
import Joi from "joi";
import { requireAuth, requirePermission, type AuthenticatedRequest } from "../middleware/auth";
import { requireRealSuperAdmin, requirePrivilegedSession } from "../middleware/super-admin-auth";
import { validateRequest } from "../middleware/validation";
import { MODULE_KEYS } from "../config/module-keys";
import { ServicePlanModel } from "../model/service-plan.model";
import { servicePlanService } from "../service/service-plan.service";
import { executeSubscriptionAction } from "../super-admin/subscription-action";
import { registerAdminAction } from "../super-admin/action-registry";
import { clearModuleCache } from "../middleware/require-module";
import { syncCompanyPlan } from "../service/erp-plan-sync";
import { notifyCompanyModulesChanged } from "../service/company-module-notify";
import { publicErpPurchaseService } from "../service/public-erp-purchase.service";

const action = (type: string) => registerAdminAction({ type, risk: "sensitive", requiresReason: true, requiresStepUp: false, parse: (input: unknown) => input });
const actions = {
  standard: action("service.plan.assign.standard"),
  limits: action("service.plan.limits"),
  save: action("service.plan.save"), assign: action("service.plan.assign"), cancel: action("service.plan.cancel"),
  activatePurchase: action("service.plan.order.activate"),
};
const objectId = Joi.string().hex().length(24).required();
const reason = Joi.string().trim().min(3).max(500).required();
const plan = Joi.object({
  code: Joi.string().trim().uppercase().pattern(/^[A-Z0-9_-]+$/).max(40).required(),
  name: Joi.string().trim().min(1).max(120).required(),
  description: Joi.string().trim().max(1000).allow("").default(""),
  priceVnd: Joi.number().integer().min(0).max(1_000_000_000).required(),
  limits: limitSchema,
  durationDays: Joi.number().integer().min(1).max(3660).required(),
  modules: Joi.array().items(Joi.string().valid(...MODULE_KEYS)).min(1).unique().required(),
  active: Joi.boolean().required(), updatedAt: Joi.date().iso().optional(), reason,
});
const companyParams = Joi.object({ companyCode: Joi.string().trim().uppercase().max(100).required() });
const key = (req: AuthenticatedRequest) => {
  const value = String(req.headers["idempotency-key"] || "");
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) throw Object.assign(new Error("Thiếu idempotency-key hợp lệ."), { statusCode: 400 });
  return value;
};
function failure(res: Response, error: unknown) {
  const cause = error as { code?: string | number; statusCode?: number; message?: string };
  res.status(cause.code === 11000 ? 409 : cause.statusCode || 400).json({ message: cause.message || "Không thể hoàn tất thao tác.", code: cause.code });
}
async function notify(companyCode: string, modules: string[]) {
  try {
    const socket = await import("../socket");
    await notifyCompanyModulesChanged(companyCode, modules, { clearModuleCache, emitToCompany: socket.emitToCompany }, "service plan");
  } catch { clearModuleCache(companyCode); }
}
export const superAdminServicePlanRouter = Router();
superAdminServicePlanRouter.use(requireAuth, requireRealSuperAdmin, requirePrivilegedSession, requirePermission("access:manage"));
superAdminServicePlanRouter.get("/tenants/:companyCode/limits", validateRequest({ params: companyParams }), async (req, res, next) => {
  try {
    const data = await summary(req.params.companyCode, true);
    const history = await AdminActionModel.find({ "auditEvent.companyCode": req.params.companyCode, actionType: "service.plan.limits", status: "succeeded" })
      .sort({ createdAt: -1 }).limit(10).select("auditEvent.reason actorId createdAt result.before result.after").lean();
    res.json({ ...data, history });
  } catch (error) { next(error); }
});
superAdminServicePlanRouter.put("/tenants/:companyCode/limits", validateRequest({
  params: companyParams, body: Joi.object({ limits: limitSchema.required(), monitor: Joi.array().items(Joi.string().valid(...metrics)).unique().required(),
    revision: Joi.string().guid().allow(null).required(), startsAt: Joi.date().iso().required(), reason }),
}), async (req: AuthenticatedRequest, res) => {
  try {
    const { reason: note, ...values } = req.body;
    const result = await executeSubscriptionAction({ actorId: req.user!.id }, {
      definition: actions.limits, input: { ...values, companyCode: req.params.companyCode }, reason: note, idempotencyKey: key(req),
    }, async (input, session) => {
      const company = await CompanyModel.findOne({ code: input.companyCode }).session(session);
      const sub = company?.serviceSubscription;
      if (!company || !sub || sub.status !== "active" || (sub.contract?.revision ?? null) !== values.revision ||
          +sub.startsAt !== +new Date(values.startsAt)) throw new Error("Gói đã thay đổi. Hãy tải lại.");
      const before = sub.contract ?? null;
      const after = { ...before, revision: randomUUID(), limits: values.limits, monitor: values.monitor };
      sub.contract = after;
      company.markModified("serviceSubscription");
      await company.save({ session });
      return { before, after };
    });
    await syncCompanyPlan(req.params.companyCode);
    res.json(result);
  } catch (error) { failure(res, error); }
});
superAdminServicePlanRouter.get("/service-plans", async (_req, res, next) => {
  try { res.json({ plans: await ServicePlanModel.find().sort({ createdAt: -1 }).lean() }); } catch (error) { next(error); }
});
superAdminServicePlanRouter.get("/purchase-orders", async (_req, res, next) => {
  try { res.json({ orders: await publicErpPurchaseService.listForAdmin() }); } catch (error) { next(error); }
});
superAdminServicePlanRouter.post("/purchase-orders/:orderCode/activation", validateRequest({
  params: Joi.object({ orderCode: Joi.number().integer().min(10_000_000).max(99_999_999).required() }),
  body: Joi.object({ companyCode: Joi.string().trim().uppercase().min(2).max(100).required(), reason }),
}), async (req: AuthenticatedRequest, res) => {
  try {
    const orderCode = Number(req.params.orderCode);
    const result = await executeSubscriptionAction({ actorId: req.user!.id }, {
      definition: actions.activatePurchase,
      input: { orderCode, companyCode: req.body.companyCode },
      reason: req.body.reason,
      idempotencyKey: key(req),
    }, (_input, session) => publicErpPurchaseService.markActivated(
      orderCode, req.body.companyCode, req.user!.id, req.body.reason, session,
    ));
    await notify(req.body.companyCode, result.result.entitledModules);
    res.json(result);
  } catch (error) { failure(res, error); }
});
superAdminServicePlanRouter.get("/tenants/:companyCode/service-plan", validateRequest({ params: companyParams }), async (req, res, next) => {
  try { res.json({ subscription: await servicePlanService.current(req.params.companyCode) }); } catch (error) { next(error); }
});
superAdminServicePlanRouter.post("/service-plans", validateRequest({ body: plan }), async (req: AuthenticatedRequest, res) => {
  try {
    const { reason: note, updatedAt, ...data } = req.body;
    const result = await executeSubscriptionAction({ actorId: req.user!.id }, {
      definition: actions.save, input: data, reason: note, idempotencyKey: key(req),
    }, async (_input, session) => (await ServicePlanModel.create([{ ...data, createdBy: req.user!.id }], { session }))[0]);
    res.status(201).json(result);
  } catch (error) { failure(res, error); }
});
superAdminServicePlanRouter.put("/service-plans/:id", validateRequest({ params: Joi.object({ id: objectId }), body: plan.fork("updatedAt", field => field.required()) }), async (req: AuthenticatedRequest, res) => {
  try {
    const { reason: note, updatedAt, ...data } = req.body;
    const result = await executeSubscriptionAction({ actorId: req.user!.id }, {
      definition: actions.save, input: { id: req.params.id, updatedAt, ...data }, reason: note, idempotencyKey: key(req),
    }, async (_input, session) => {
      const value = await ServicePlanModel.findOneAndUpdate({ _id: req.params.id, updatedAt }, { $set: data }, { returnDocument: "after", runValidators: true, session });
      if (!value) throw Object.assign(new Error("Gói đã thay đổi. Hãy tải lại."), { statusCode: 409 });
      return value;
    });
    res.json(result);
  } catch (error) { failure(res, error); }
});
superAdminServicePlanRouter.post("/tenants/:companyCode/service-plan/standard", validateRequest({
  params: companyParams, body: Joi.object({
    reason, expectedStartsAt: Joi.date().iso().allow(null).required(),
    expectedRevision: Joi.string().guid().allow(null).required(),
    selection: Joi.object({
      planCode: Joi.string().valid("basic", "advanced", "complete").required(),
      payment: Joi.string().valid("year", "two-years", "three-years").required(),
      scale: Joi.object(Object.fromEntries(scaleFields.map(f => [f.key, Joi.number().integer().min(f.min).max(f.max).required()]))).unknown(false).required(),
      industryPackage: Joi.string().valid(...industryPackages.map(p => p.code)).required(),
      secondIndustryPackage: Joi.string().valid(...industryPackages.map(p => p.code)).default("none"),
      completeIndustryPackage: Joi.boolean().default(true),
      extraModules: Joi.array().items(Joi.string().valid(...industryModulePrices.map(module => module.code))).unique().max(3).default([]),
      expectedAmount: Joi.number().integer().positive().required(),
    }).unknown(false).required(),
  }).unknown(false),
}), async (req: AuthenticatedRequest, res) => {
  try {
    const { expectedRevision, selection, expectedStartsAt } = req.body;
    const input = { companyCode: req.params.companyCode, selection: selection as StandardGrant, expectedRevision,
      expectedStartsAt: expectedStartsAt ? new Date(expectedStartsAt).toISOString() : null };
    const result = await executeSubscriptionAction({ actorId: req.user!.id }, {
      definition: actions.standard, input, reason: req.body.reason, idempotencyKey: key(req),
    }, (data, session) => servicePlanService.assignStandard(data.companyCode, data.selection, req.user!.id,
      data.expectedStartsAt, data.expectedRevision, session));
    await notify(input.companyCode, result.result.modules);
    res.json(result);
  } catch (error) { failure(res, error); }
});
superAdminServicePlanRouter.post("/tenants/:companyCode/service-plan", validateRequest({
  params: companyParams, body: Joi.object({ planId: objectId, reason, expectedStartsAt: Joi.date().iso().allow(null).required(), planUpdatedAt: Joi.date().iso().required() }),
}), async (req: AuthenticatedRequest, res) => {
  try {
    const result = await executeSubscriptionAction({ actorId: req.user!.id }, {
      definition: actions.assign, input: { companyCode: req.params.companyCode, planId: req.body.planId, expectedStartsAt: req.body.expectedStartsAt ? new Date(req.body.expectedStartsAt).toISOString() : null, planUpdatedAt: req.body.planUpdatedAt },
      reason: req.body.reason, idempotencyKey: key(req),
    }, (input, session) => servicePlanService.assign(input.companyCode, input.planId, req.user!.id, input.expectedStartsAt, input.planUpdatedAt, session));
    await notify(req.params.companyCode, result.result.modules);
    res.json(result);
  } catch (error) { failure(res, error); }
});
superAdminServicePlanRouter.delete("/tenants/:companyCode/service-plan", validateRequest({
  params: companyParams, body: Joi.object({ reason, expectedStartsAt: Joi.date().iso().required() }),
}), async (req: AuthenticatedRequest, res) => {
  try {
    const result = await executeSubscriptionAction({ actorId: req.user!.id }, {
      definition: actions.cancel, input: { companyCode: req.params.companyCode, expectedStartsAt: new Date(req.body.expectedStartsAt).toISOString() },
      reason: req.body.reason, idempotencyKey: key(req),
    }, (input, session) => servicePlanService.cancel(input.companyCode, input.expectedStartsAt, session));
    await notify(req.params.companyCode, []);
    res.json(result);
  } catch (error) { failure(res, error); }
});
