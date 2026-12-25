import { Router } from "express";
import Joi from "joi";
import { validateRequest } from "../middleware/validation";
import { authRateLimiter } from "../middleware/rate-limit";
import { industryModulePrices, industryPackages } from "../../src/shared/erpPricing";
import {
  publicErpPurchaseService,
  serializePublicPurchaseStatus,
  trustedPublicAppOrigin,
  type PublicErpPurchaseInput,
} from "../service/public-erp-purchase.service";

const createSchema = Joi.object({
  planCode: Joi.string().valid("basic", "advanced", "complete").required(),
  payment: Joi.string().valid("year", "two-years", "three-years").required(),
  scale: Joi.object({
    employees: Joi.number().integer().min(5).max(300).required(),
    operators: Joi.number().integer().min(1).max(100).required(),
    sales: Joi.number().integer().min(0).max(30).required(),
    branches: Joi.number().integer().min(1).max(10).required(),
  }).required(),
  industryPackage: Joi.string().valid(...industryPackages.map(pkg => pkg.code)).required(),
  secondIndustryPackage: Joi.string().valid(...industryPackages.map(pkg => pkg.code)).default("none"),
  completeIndustryPackage: Joi.boolean().default(true),
  extraModules: Joi.array().items(Joi.string().valid(...industryModulePrices.map(module => module.code))).unique().max(3).default([]),
  customer: Joi.object({
    companyName: Joi.string().trim().min(2).max(160).required(),
    contactName: Joi.string().trim().min(2).max(120).required(),
    email: Joi.string().trim().email().max(254).required(),
    phone: Joi.string().trim().pattern(/^\+?[0-9\s().-]{8,30}$/).required(),
    taxCode: Joi.string().trim().max(30).allow("").default(""),
  }).required(),
  acceptsNoRefund: Joi.boolean().valid(true).required(),
});
const statusSchema = {
  params: Joi.object({ orderCode: Joi.number().integer().min(10_000_000).max(99_999_999).required() }),
  query: Joi.object({ token: Joi.string().alphanum().min(32).max(64).required() }),
};
const resendAccountSetupSchema = {
  params: statusSchema.params,
  body: Joi.object({ token: Joi.string().hex().length(64).required() }),
};

function fail(res: any, error: unknown) {
  const cause = error as { statusCode?: number; message?: string };
  return res.status(cause.statusCode || 400).json({ message: cause.message || "Không thể xử lý yêu cầu mua gói." });
}

export const publicErpPurchaseRouter = Router();

publicErpPurchaseRouter.post("/", validateRequest({ body: createSchema }), async (req, res) => {
  try {
    const origin = trustedPublicAppOrigin(req.get("origin"));
    res.setHeader("Cache-Control", "no-store");
    const data = await publicErpPurchaseService.create(req.body as PublicErpPurchaseInput, origin);
    return res.status(201).json({ data });
  } catch (error) {
    return fail(res, error);
  }
});

publicErpPurchaseRouter.post("/:orderCode/initial-password", authRateLimiter, validateRequest({
  params: statusSchema.params,
  body: Joi.object({
    setupToken: Joi.string().hex().length(64).required(),
    password: Joi.string().min(8).max(72, "utf8").required(),
  }),
}), async (req, res) => {
  try {
    const data = await publicErpPurchaseService.setRegistrationPassword(Number(req.params.orderCode), req.body.setupToken, req.body.password);
    return res.json({ data });
  } catch (error) { return fail(res, error); }
});

publicErpPurchaseRouter.post("/:orderCode/account-setup-email", authRateLimiter, validateRequest(resendAccountSetupSchema), async (req, res) => {
  try {
    const result = await publicErpPurchaseService.resendAccountSetupEmail(Number(req.params.orderCode), req.body.token);
    return res.json({ data: result });
  } catch (error) {
    return fail(res, error);
  }
});

publicErpPurchaseRouter.get("/:orderCode", validateRequest(statusSchema), async (req, res) => {
  try {
    const order = await publicErpPurchaseService.publicStatus(Number(req.params.orderCode), String(req.query.token));
    return res.json({ data: serializePublicPurchaseStatus(order as any) });
  } catch (error) {
    return fail(res, error);
  }
});
