import { grantModules } from "../../src/shared/erpGrant";
import type { IndustryPackage, PlanCode } from "../../src/shared/erpPricing";
import { MODULE_KEYS, type ModuleKey } from "../config/module-keys";

export function resolvePublicErpPurchaseModules(planCode: PlanCode, industryPackage: IndustryPackage, included?: string[]): ModuleKey[] {
  const modules = grantModules(planCode, industryPackage, included);
  return MODULE_KEYS.filter(key => modules.has(key));
}
