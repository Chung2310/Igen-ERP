import type { Response, NextFunction } from "express";
import type { AuthenticatedRequest } from "./auth";
import { hasAdvancedFeatures, includesAdvancedFeatures as includesActivityHistory } from "../service/erp-features";
export { includesActivityHistory };

export async function requireCompanyActivity(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const code = req.user?.companyCode?.trim().toUpperCase();
  try {
    if (req.user?.role !== "admin" || !await hasAdvancedFeatures(code)) {
      return res.status(403).json({
        code: "ERP_ACTIVITY_UNAVAILABLE",
        message: "Lịch sử hoạt động cần gói Nâng cao hoặc Toàn diện còn hiệu lực.",
      });
    }
    next();
  } catch (error) {
    next(error);
  }
}
