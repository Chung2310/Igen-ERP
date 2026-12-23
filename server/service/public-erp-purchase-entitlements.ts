import { grantModules } from "../../src/shared/erpGrant";
import type { IndustryPricingSelection, LegacyIndustryPackage, PlanCode } from "../../src/shared/erpPricing";
import { MODULE_KEYS, type ModuleKey } from "../config/module-keys";

export function resolvePublicErpPurchaseModules(
  planCode: PlanCode,
  selection: IndustryPricingSelection | LegacyIndustryPackage,
  included?: string[],
): ModuleKey[] {
  const modules = grantModules(planCode, selection, included);
  return MODULE_KEYS.filter(key => modules.has(key));
}
