import { hasAdvancedFeatures } from "./erp-features";

export function customFieldPlanError() {
  return Object.assign(new Error("Trường tùy chỉnh cần gói Nâng cao hoặc Toàn diện còn hiệu lực."), {
    status: 403, statusCode: 403, code: "ERP_CUSTOM_FIELDS_UNAVAILABLE",
  });
}

export async function requireCustomFields(companyCode: string) {
  if (!await hasAdvancedFeatures(companyCode)) throw customFieldPlanError();
}

export function hasFieldData(value: unknown): boolean {
  return value != null && (typeof value !== "object" || Object.keys(value).length > 0);
}
