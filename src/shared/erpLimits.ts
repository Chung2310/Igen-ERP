import { quoteErp, quoteErpV5, type Payment, type PlanCode, type IndustryPricingSelection, type LegacyIndustryPackage } from "./erpPricing";

export const quotaLabels = {
  employees: "Nhân viên", operators: "Vận hành", sales: "Sales/CSKH", branches: "Chi nhánh",
  storage: "Lưu trữ (GB)", chat: "Credit chat", creative: "Credit sáng tạo",
};
export type Metric = keyof typeof quotaLabels;
export const metrics = Object.keys(quotaLabels) as Metric[];
export type Limits = Record<Metric, number>;
export type Seats = Pick<Limits, "employees" | "operators" | "sales" | "branches">;
export const seatKeys = ["employees", "operators", "sales", "branches"] as const;
export type Contract = {
  revision: string; limits: Limits; monitor: Metric[];
  pricing?: {
    version: 5 | 11; plan: PlanCode; payment: Payment; industry: LegacyIndustryPackage; included: string[]; seats: Seats; due: number;
    secondIndustry?: IndustryPricingSelection["secondIndustryPackage"];
    completeIndustryPackage?: boolean;
    extraModules?: IndustryPricingSelection["extraModules"];
  };
};
export const industryModules = {
  retail: ["retail", "retail-partner", "inventory", "repair"], education: ["student", "student-partner"],
  labor: ["worker", "labor-partner"], healthcare: ["healthcare"],
  architecture: ["architect-assistant"], gym: ["gym"], legal: ["legal-reference", "legal-partner"], none: [],
} as const;
export function seatQuote(plan: PlanCode, payment: Payment, seats: Seats, industry: LegacyIndustryPackage | IndustryPricingSelection) {
  const scale = { employees: String(seats.employees), operators: String(seats.operators), sales: String(seats.sales), branches: String(seats.branches) };
  const result = typeof industry === "string" && (industry === "architecture" || industry === "legal")
    ? quoteErpV5(scale, payment, industry)
    : quoteErp(scale, payment, industry as IndustryPricingSelection | Exclude<LegacyIndustryPackage, "architecture" | "legal">);
  const { quotes } = result;
  const quote = quotes.find(q => q.code === plan);
  if (!quote) throw new Error("Quy mô không hợp lệ. Kiểm tra số nhân viên, tài khoản và chi nhánh.");
  return quote;
}
export function benefits(seats: Seats, quote: ReturnType<typeof seatQuote>): Limits {
  return { ...seats, storage: quote.storage * 1e9, chat: quote.chatCredits, creative: quote.creativeCredits };
}

export const capacities = {
  basic: { warehouses: 1, social: 0 },
  advanced: { warehouses: 3, social: 3 },
  complete: { warehouses: Infinity, social: 10 },
} as const;

export type CapacityUsage = { used: Limits; warehouses: number; social: number; extraStorage: number };
export function exceededCapacity(usage: CapacityUsage, limits: Limits, plan?: PlanCode) {
  const result: string[] = [];
  for (const key of [...seatKeys, "storage"] as const) {
    const max = limits[key] + (key === "storage" ? usage.extraStorage : 0);
    const units = key === "storage" ? 1e9 : 1;
    const format = (value: number) => (value / units).toLocaleString("vi-VN", { maximumFractionDigits: 9 });
    if (usage.used[key] > max) result.push(quotaLabels[key] + " " + format(usage.used[key]) + "/" + format(max));
  }
  if (plan) {
    const cap = capacities[plan];
    if (usage.warehouses > cap.warehouses) result.push("Kho " + usage.warehouses + "/" + cap.warehouses);
    if (usage.social > cap.social) result.push("Tài khoản mạng xã hội " + usage.social + "/" + cap.social);
  }
  return result;
}

export function monthAt(start: Date, months: number) {
  const offset = 7 * 3600000;
  const date = new Date(start.getTime() + offset);
  const day = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + months);
  const last = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  date.setUTCDate(Math.min(day, last));
  return new Date(date.getTime() - offset);
}
export function creditPeriod(start: Date, now: Date) {
  let index = Math.max(0, Math.floor((+now - +start) / (31 * 86400000)));
  while (monthAt(start, index + 1) <= now) index++;
  return { start: monthAt(start, index), end: monthAt(start, index + 1) };
}
export function threshold(used: number, limit: number) {
  if (used >= limit) return 100;
  return used >= limit * .9 ? 90 : used >= limit * .8 ? 80 : 0;
}
