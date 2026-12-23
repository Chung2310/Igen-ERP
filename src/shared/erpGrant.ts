import { industryModules, type Seats } from "./erpLimits";
import {
  includedIndustryModules,
  industryModulePrices,
  normalizeIndustryPricingSelection,
  type IndustryPackage,
  type LegacyIndustryPackage,
  type IndustryPricingSelection,
  type Payment,
  type PlanCode,
} from "./erpPricing";

export type StandardGrant = {
  planCode: PlanCode;
  payment: Payment;
  scale: Seats;
  industryPackage: IndustryPackage;
  secondIndustryPackage: IndustryPackage;
  completeIndustryPackage: boolean;
  extraModules: IndustryPricingSelection["extraModules"];
  expectedAmount: number;
};

export function grantModules(plan: PlanCode, input: IndustryPricingSelection | LegacyIndustryPackage, legacyIncluded?: string[]) {
  const modules = new Set<string>(["hr", "customer", "quotation", "finance", "marketing", "chat", "resource"]);
  if (plan !== "basic") ["omni-inbox", "company-knowledge"].forEach(key => modules.add(key));
  if (plan === "complete") modules.add("social-marketing");

  if (typeof input !== "string") {
    const selection = normalizeIndustryPricingSelection(input);
    const included = includedIndustryModules(plan, selection.industryPackage, selection.completeIndustryPackage);
    const second = industryModulePrices.filter(module => module.industry === selection.secondIndustryPackage);
    const extras = selection.extraModules.flatMap(code => {
      const module = industryModulePrices.find(item => item.code === code);
      return module ? [module] : [];
    });
    [...included, ...second, ...extras].forEach(module => modules.add(module.moduleKey));
    return modules;
  }

  const extra = input;
  const paid: readonly string[] = industryModules[extra as keyof typeof industryModules] ?? [];
  if (legacyIncluded) {
    if (plan === "complete") {
      const group = industryModules[legacyIncluded[0] as keyof typeof industryModules];
      if (legacyIncluded.length !== 1 || !Array.isArray(group) || !group.length || legacyIncluded[0] === extra)
        throw new Error("Hãy chọn một ngành đi kèm khác ngành mua thêm.");
      group.forEach(key => modules.add(key));
    } else {
      const available = Object.values(industryModules).flat().filter(key => !paid.includes(key));
      if (legacyIncluded.length !== (plan === "basic" ? 1 : 2) || new Set(legacyIncluded).size !== legacyIncluded.length ||
          legacyIncluded.some(key => !available.some(option => option === key)))
        throw new Error("Module đi kèm không hợp lệ hoặc trùng ngành mua thêm.");
      legacyIncluded.forEach(key => modules.add(key));
    }
  }
  // Preserve historical orders that predate selection of included modules.
  const purchased = !legacyIncluded && plan === "basic" ? paid.slice(0, 1) : paid;
  purchased.forEach(key => modules.add(key));
  return modules;
}
