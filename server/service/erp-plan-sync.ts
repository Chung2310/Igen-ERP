import { clearModuleCache } from "../middleware/require-module";
import { notifyCompanyModulesChanged } from "./company-module-notify";
import { CompanyModel } from "../model/company.model";

// Run only after the subscription transaction commits.
export async function syncCompanyPlan(companyCode: string) {
  clearModuleCache(companyCode);
  try {
    const company = await CompanyModel.findOne({ code: companyCode }).select("enabledModules serviceSubscription").lean();
    if (!company) return;
    const sub = company.serviceSubscription;
    const blocked = sub && (sub.status !== "active" || sub.expiresAt <= new Date());
    const { emitToCompany } = await import("../socket");
    await notifyCompanyModulesChanged(companyCode, blocked ? [] : company.enabledModules ?? [],
      { clearModuleCache, emitToCompany }, "ERP");
  } catch (error) {
    console.error("[ERP] Không thể đồng bộ quyền sau khi đổi gói", companyCode, error);
  }
}
