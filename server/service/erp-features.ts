import { capacities } from "../../src/shared/erpLimits";
import { includesAllPlanModules } from "../../src/config/modules";
import { CompanyModel } from "../model/company.model";

type Subscription = {
  modules?: readonly string[];
  status?: string;
  startsAt?: Date;
  expiresAt?: Date;
  contract?: { pricing?: { plan?: string } };
};

export function includesAdvancedFeatures(subscription?: Subscription | null, now = new Date()) {
  // Preserve existing access for tenants not yet assigned a subscription.
  if (!subscription) return true;
  const plan = subscription.contract?.pricing?.plan;
  return subscription.status === "active" && !!subscription.expiresAt && subscription.expiresAt > now
    && (!subscription.startsAt || subscription.startsAt <= now)
    && (plan == null || plan === "advanced" || plan === "complete");
}


export function includesCompleteFeatures(subscription?: Subscription | null, now = new Date()) {
  if (!subscription || !includesAdvancedFeatures(subscription, now)) return false;
  // Custom grants store the assigned modules independently of standard pricing.
  const pricing = subscription.contract?.pricing;
  return pricing == null ? includesAllPlanModules(subscription.modules) : pricing.plan === "complete";
}

export function warehouseLimit(subscription?: Subscription | null, now = new Date()) {
  if (!subscription?.contract?.pricing?.plan || includesCompleteFeatures(subscription, now)) return Infinity;
  return includesAdvancedFeatures(subscription, now) ? capacities.advanced.warehouses : capacities.basic.warehouses;
}

export const includesAdvancedErpConfig = includesCompleteFeatures;
export const hasAdvancedErpConfig = hasCompleteFeatures;

export async function hasCompleteFeatures(companyCode?: string) {
  if (!companyCode?.trim()) return false;
  companyCode = companyCode.trim().toUpperCase();
  const company = await CompanyModel.findOne({ code: companyCode }).select("serviceSubscription").lean();
  return includesCompleteFeatures(company?.serviceSubscription);
}

export async function hasAdvancedFeatures(companyCode?: string) {
  const code = companyCode?.trim().toUpperCase();
  if (!code || code === "SYSTEM") return false;
  const company = await CompanyModel.findOne({ code }).select("serviceSubscription").lean();
  return !!company && includesAdvancedFeatures(company.serviceSubscription);
}

export function payrollAccess(company?: { serviceSubscription?: Subscription | null } | null) {
  const subscription = company?.serviceSubscription;
  const canManagePayroll = !!company && includesAdvancedFeatures(subscription);
  const plan = subscription?.contract?.pricing?.plan;
  return { canManagePayroll, canReconcilePayroll: canManagePayroll && (plan == null || plan === "complete") };
}

export async function loadPayrollAccess(companyCode?: string) {
  const code = companyCode?.trim().toUpperCase();
  return payrollAccess(code && code !== "SYSTEM"
    ? await CompanyModel.findOne({ code }).select("serviceSubscription").lean()
    : null);
}

export function assertAdvancedFeatures(subscription?: Subscription | null) {
  if (!includesAdvancedFeatures(subscription)) {
    throw Object.assign(new Error("Tính năng này cần gói Nâng cao hoặc Toàn diện còn hiệu lực."), { statusCode: 403 });
  }
}
