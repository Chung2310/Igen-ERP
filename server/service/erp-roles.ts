import mongoose from "mongoose";

export const basicRoles = ["admin", "manager", "user"];
export function effectiveRole(role: string, fixed: boolean) {
  return fixed && role !== "superadmin" && !basicRoles.includes(role) ? "user" : role;
}

export async function hasFixedRoles(companyCode?: string) {
  if (!companyCode || companyCode === "SYSTEM" || !mongoose.connection.db || !mongoose.models.Company) return false;
  const company = await mongoose.model("Company").collection.findOne(
    { code: companyCode.trim().toUpperCase(), "serviceSubscription.contract.pricing.plan": "basic" },
    { projection: { _id: 1 } },
  );
  return Boolean(company);
}

export function rolePlanError() {
  return Object.assign(new Error("Gói Cơ bản chỉ hỗ trợ ba vai trò mặc định. Nâng gói để tùy chỉnh vai trò và quyền."), {
    code: "ERP_ROLE_PLAN", statusCode: 403,
  });
}
