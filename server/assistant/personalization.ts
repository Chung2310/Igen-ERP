import { Router, type RequestHandler } from "express";
import type { AuthenticatedRequest } from "../middleware/auth";
import { CompanyModel } from "../model/company.model";
import { includesAdvancedFeatures, includesCompleteFeatures } from "../service/erp-features";

export const personalizationMessage = "Dự án AI, bộ nhớ cá nhân, quy trình cá nhân và mẫu câu lệnh cần gói Nâng cao hoặc Toàn diện còn hiệu lực.";

export function includesAssistantPersonalization(subscription: Parameters<typeof includesAdvancedFeatures>[0]) {
  const plan = subscription?.contract?.pricing?.plan;
  return plan === "advanced" ? includesAdvancedFeatures(subscription) : includesCompleteFeatures(subscription);
}

// One lookup per authenticated request, including turns that consult several workflows.
const access = new WeakMap<AuthenticatedRequest, Promise<boolean>>();
export function canPersonalizeAssistant(req: AuthenticatedRequest): Promise<boolean> {
  const code = req.user?.companyCode?.trim().toUpperCase();
  if (!code || code === "SYSTEM") return Promise.resolve(false);
  const existing = access.get(req);
  if (existing) return existing;
  const pending = (async () => {
    const company = await CompanyModel.findOne({ code }).select("serviceSubscription").lean();
    return includesAssistantPersonalization(company?.serviceSubscription);
  })();
  access.set(req, pending);
  return pending;
}

const requireAssistantPersonalization: RequestHandler = async (request, res, next) => {
  try {
    if (await canPersonalizeAssistant(request as AuthenticatedRequest)) return next();
    res.status(403).json({ success: false, code: "ERP_ASSISTANT_PERSONALIZATION_UNAVAILABLE", message: personalizationMessage });
  } catch (error) { next(error); }
};

export const personalizationGuard = Router();
personalizationGuard.use(["/projects", "/memory", "/workflows", "/prompt-templates", "/conversations/:conversationId/memory"], requireAssistantPersonalization);
