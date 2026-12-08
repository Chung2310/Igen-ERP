import type { IndustryPackage, PlanCode } from "../../src/shared/erpPricing";
import { MODULE_KEYS, type ModuleKey } from "../config/module-keys";

const BASE_MODULES: readonly ModuleKey[] = [
  "hr",
  "customer",
  "quotation",
  "finance",
  "marketing",
  "chat",
  "resource",
];

const ADVANCED_MODULES: readonly ModuleKey[] = [
  "omni-inbox",
  "company-knowledge",
];

const COMPLETE_MODULES: readonly ModuleKey[] = ["social-marketing"];

const INDUSTRY_MODULES: Record<IndustryPackage, readonly ModuleKey[]> = {
  none: [],
  retail: ["retail", "retail-partner"],
  education: ["student", "student-partner"],
  labor: ["worker", "labor-partner"],
  healthcare: ["healthcare"],
  architecture: ["architect-assistant"],
  gym: ["gym"],
  legal: ["legal-reference"],
};

/** Resolve the module level included by a public ERP order at purchase time. */
export function resolvePublicErpPurchaseModules(planCode: PlanCode, industryPackage: IndustryPackage): ModuleKey[] {
  const modules = new Set<ModuleKey>(BASE_MODULES);
  if (planCode !== "basic") ADVANCED_MODULES.forEach((key) => modules.add(key));
  if (planCode === "complete") COMPLETE_MODULES.forEach((key) => modules.add(key));

  const industryModules = INDUSTRY_MODULES[industryPackage];
  const includedIndustryModules = planCode === "basic"
    ? industryModules.slice(0, 1)
    : industryModules;
  includedIndustryModules.forEach((key) => modules.add(key));

  return MODULE_KEYS.filter((key) => modules.has(key));
}
