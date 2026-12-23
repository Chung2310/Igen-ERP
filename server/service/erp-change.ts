import { randomUUID } from "node:crypto";
import { benefits, monthAt, seatKeys, seatQuote, type Contract, type Seats } from "../../src/shared/erpLimits";
import { quoteErpV5, type IndustryPricingSelection, type PlanCode } from "../../src/shared/erpPricing";
import type { ICompany } from "../interface/company.interface";
import { resolvePublicErpPurchaseModules } from "./public-erp-purchase-entitlements";

export type ChangeRequest = { included?: string[]; kind: "renew" | "expand" | "next"; seats: Seats; plan: PlanCode; revision: string };
export function quoteChange(sub: ICompany["serviceSubscription"], request: ChangeRequest, now: Date) {
  const current = sub?.contract;
  const pricing = current?.pricing;
  if (!sub || !current || !pricing || current.revision !== request.revision || sub.status !== "active" || ![5, 11].includes(pricing.version))
    throw new Error("Gói đã thay đổi hoặc chưa có thông tin giá. Vui lòng tải lại.");
  const { seats, plan, kind } = request;
  const renew = kind !== "expand";
  const replace = kind === "next";
  if (sub.next) throw new Error("Đã có gói trả trước cho kỳ tiếp theo.");
  const rank = ["basic", "advanced", "complete"];
  if (kind === "renew" && (plan !== pricing.plan || seatKeys.some(k => seats[k] !== pricing.seats[k])))
    throw new Error("Gia hạn giữ nguyên quy mô và gói hiện tại.");
  if (!renew && (rank.indexOf(plan) < rank.indexOf(pricing.plan) || seatKeys.some(k => seats[k] < pricing.seats[k])))
    throw new Error("Không thể giảm quyền lợi trong kỳ đang dùng.");
  const legacyQuote = (nextPlan: PlanCode, nextSeats: Seats) => {
    const scale = { employees: String(nextSeats.employees), operators: String(nextSeats.operators), sales: String(nextSeats.sales), branches: String(nextSeats.branches) };
    return quoteErpV5(scale, pricing.payment, pricing.industry).quotes.find(item => item.code === nextPlan);
  };
  const selection: IndustryPricingSelection = {
    industryPackage: pricing.industry === "architecture" || pricing.industry === "legal" ? "none" : pricing.industry,
    secondIndustryPackage: pricing.secondIndustry ?? "none",
    completeIndustryPackage: pricing.completeIndustryPackage ?? true,
    extraModules: pricing.extraModules ?? [],
  };
  const quote = pricing.version === 5 ? legacyQuote(plan, seats) : seatQuote(plan, pricing.payment, seats, selection);
  const prior = pricing.version === 5 ? legacyQuote(pricing.plan, pricing.seats) : seatQuote(pricing.plan, pricing.payment, pricing.seats, selection);
  if (!quote || !prior) throw new Error("Không tìm thấy mức giá cho gói đang dùng. Vui lòng tải lại.");
  if (prior.due !== pricing.due) throw new Error("Bảng giá đã thay đổi. Cần đối soát trước khi mua thêm.");
  const anchor = sub.expiresAt > now ? sub.expiresAt : now;
  const expiresAt = renew ? monthAt(anchor, quote.months) : sub.expiresAt;
  const period = +monthAt(sub.startsAt, quote.months) - +sub.startsAt;
  const amount = renew ? quote.due : Math.round((quote.due - pricing.due) * (+sub.expiresAt - +now) / period);
  if (!Number.isSafeInteger(amount) || amount < 2000 || (!renew && sub.expiresAt <= now))
    throw new Error("Hãy chọn mức tăng có giá trị từ 2.000 đ trong thời hạn gói.");
  const before = benefits(pricing.seats, prior);
  const after = benefits(seats, quote);
  const limits = replace ? after : { ...current.limits };
  if (!replace) for (const key of Object.keys(limits) as (keyof typeof limits)[]) limits[key] += after[key] - before[key];
  const upgrade = replace || plan !== pricing.plan;
  const included = pricing.version === 11 ? quote.primaryIncludedModuleCodes : upgrade ? request.included ?? [] : pricing.included;
  const granted = upgrade
    ? resolvePublicErpPurchaseModules(plan, pricing.version === 11 ? selection : pricing.industry, pricing.version === 11 ? undefined : included)
    : [];
  const contract: Contract = { revision: randomUUID(), limits, monitor: replace ? [] : current.monitor,
    pricing: { ...pricing, seats, plan, included, due: quote.due } };
  const modules = replace ? granted : [...new Set([...sub.modules, ...granted])];
  return { amount, expiresAt, contract, modules, quote };
}
