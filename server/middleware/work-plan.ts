import type { RequestHandler } from "express";
import { hasAdvancedFeatures } from "../service/erp-features";

export const requireWorkPlan: RequestHandler = async (req, res, next) => {
  try {
    const actor = (req as any).user;
    if (actor?.role === "superadmin" && actor.companyCode === "SYSTEM") return next();
    if (!await hasAdvancedFeatures(actor?.companyCode)) {
      res.status(403).json({
        status: "error", code: "ERP_WORK_UNAVAILABLE",
        message: "Dự án, giao việc, tiến độ và KPI công việc cần gói Nâng cao hoặc Toàn diện còn hiệu lực.",
      });
      return;
    }
    next();
  } catch (error) { next(error); }
};
