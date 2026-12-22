import type { RequestHandler } from "express";
import { hasAdvancedFeatures, hasCompleteFeatures } from "../service/erp-features";

function requirePlan(complete: boolean): RequestHandler {
  return async (req, res, next) => {
    try {
      const code = (req as { user?: { companyCode?: string } }).user?.companyCode;
      const allowed = complete ? hasCompleteFeatures : hasAdvancedFeatures;
      if (code && await allowed(code)) return next();
      res.status(403).json({
        success: false, status: "error",
        code: complete ? "COMPLETE_PLAN_REQUIRED" : "ADVANCED_PLAN_REQUIRED",
        message: complete ? "Tính năng này cần gói Toàn diện." : "Tính năng này cần gói Nâng cao hoặc Toàn diện.",
      });
    } catch (error) { next(error); }
  };
}

export const requireAdvancedPlan = requirePlan(false);
export const requireCompletePlan = requirePlan(true);
