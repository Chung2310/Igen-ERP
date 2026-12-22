import type { Response, NextFunction } from "express";
import type { AuthenticatedRequest } from "./auth";
import { hasAdvancedFeatures } from "../service/erp-features";

export async function requireCompanyCommunications(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  try {
    if (!await hasAdvancedFeatures(req.user?.companyCode)) {
      return res.status(403).json({ status: "error", code: "ERP_COMMUNICATIONS_UNAVAILABLE",
        message: "Email doanh nghiệp và liên kết Telegram cần gói Nâng cao hoặc Toàn diện còn hiệu lực." });
    }
    next();
  } catch (error) {
    next(error);
  }
}
