import { industryModules, type Seats } from "./erpLimits";
import type { IndustryPackage, Payment, PlanCode } from "./erpPricing";

export type StandardGrant = {
  planCode: PlanCode;
  payment: Payment;
  scale: Seats;
  industryPackage: IndustryPackage;
  included: string[];
  expectedAmount: number;
};

export function grantModules(plan: PlanCode, extra: IndustryPackage, included?: string[]) {
  const modules = new Set<string>(["hr", "customer", "quotation", "finance", "marketing", "chat", "resource"]);
  if (plan !== "basic") ["omni-inbox", "company-knowledge"].forEach(key => modules.add(key));
  if (plan === "complete") modules.add("social-marketing");
  const paid: readonly string[] = industryModules[extra];
  if (included) {
    if (plan === "complete") {
      const group = industryModules[included[0] as IndustryPackage];
      if (included.length !== 1 || !Array.isArray(group) || !group.length || included[0] === extra)
        throw new Error("Hãy chọn một ngành đi kèm khác ngành mua thêm.");
      group.forEach(key => modules.add(key));
    } else {
      const available = Object.values(industryModules).flat().filter(key => !paid.includes(key));
      if (included.length !== (plan === "basic" ? 1 : 2) || new Set(included).size !== included.length ||
          included.some(key => !available.some(option => option === key)))
        throw new Error("Module đi kèm không hợp lệ hoặc trùng ngành mua thêm.");
      included.forEach(key => modules.add(key));
    }
  }
  // Preserve historical orders that predate selection of included modules.
  const purchased = !included && plan === "basic" ? paid.slice(0, 1) : paid;
  purchased.forEach(key => modules.add(key));
  return modules;
}
