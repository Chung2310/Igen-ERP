import type { RequestHandler } from "express";
import { hasAdvancedFeatures } from "./erp-features";

export const reportsDenied = {
  status: "error", code: "ERP_REPORTS_UNAVAILABLE",
  message: "Công nợ tổng hợp, lãi lỗ và xuất báo cáo cần gói Nâng cao hoặc Toàn diện còn hiệu lực.",
};

export async function assertFinancialReports(companyCode: string) {
  if (!await hasAdvancedFeatures(companyCode)) {
    throw Object.assign(new Error(reportsDenied.message), { code: reportsDenied.code, statusCode: 403, status: 403 });
  }
}

export const requireFinancialReports: RequestHandler = async (req, res, next) => {
  try {
    if (!await hasAdvancedFeatures((req as any).user?.companyCode)) {
      res.status(403).json(reportsDenied);
      return;
    }
    next();
  } catch (error) { next(error); }
};

// Project after cache lookup so a downgrade takes effect even on a cache hit.
export function basicRevenue<T extends { goodsBreakdown: Array<{ grossProfit: number | null }> }>(data: T) {
  return { ...data, goodsGrossProfit: null, excludedCostLines: 0,
    goodsBreakdown: data.goodsBreakdown.map(row => ({ ...row, grossProfit: null })) };
}
