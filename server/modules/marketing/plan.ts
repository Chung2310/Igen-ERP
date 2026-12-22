import { hasAdvancedFeatures } from "../../service/erp-features";

export const marketingPlanMessage = "Chiến dịch, mẫu nội dung, lịch sử gửi và gửi Zalo/SMS cần gói Nâng cao hoặc Toàn diện còn hiệu lực.";

export function requireAdvancedMarketing(allowed: boolean) {
  if (!allowed) throw Object.assign(new Error(marketingPlanMessage), {
    status: 403, statusCode: 403, code: "ERP_MARKETING_UNAVAILABLE",
  });
}

export async function checkMarketingPlan(companyCode: string) {
  requireAdvancedMarketing(await hasAdvancedFeatures(companyCode));
}
