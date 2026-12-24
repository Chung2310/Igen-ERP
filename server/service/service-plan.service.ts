import { randomUUID } from "node:crypto";
import { Types } from "mongoose";
import { benefits, monthAt, seatQuote, type Contract } from "../../src/shared/erpLimits";
import type { StandardGrant } from "../../src/shared/erpGrant";
import { resolvePublicErpPurchaseModules } from "./public-erp-purchase-entitlements";
import type { ClientSession } from "mongoose";
import { CompanyModel } from "../model/company.model";
import { ServicePlanModel } from "../model/service-plan.model";
import { sanitizeModuleKeys } from "../config/module-keys";
import { normalizeIndustryPricingSelection } from "../../src/shared/erpPricing";
import { grantVideoActivationGift } from "./erp-top-up";

const conflict = (message: string) => Object.assign(new Error(message), { statusCode: 409, code: "SERVICE_PLAN_CONFLICT" });
export const servicePlanService = {
  async current(companyCode: string) {
    const company = await CompanyModel.findOne({ code: companyCode.toUpperCase() }).select("code serviceSubscription").lean();
    if (!company) throw Object.assign(new Error("Không tìm thấy doanh nghiệp."), { statusCode: 404 });
    const value = company.serviceSubscription;
    return value ? { ...value, status: value.status === "active" && value.expiresAt <= new Date() ? "expired" : value.status } : null;
  },
  async assignStandard(companyCode: string, input: StandardGrant, actorId: string, expectedStartsAt: string | null,
    expectedRevision: string | null, session: ClientSession) {
    const company = await CompanyModel.findOne({ code: companyCode.toUpperCase() }).session(session);
    if (!company) throw Object.assign(new Error("Không tìm thấy doanh nghiệp."), { statusCode: 404 });
    const current = company.serviceSubscription;
    if (current?.next) throw conflict("Doanh nghiệp đã trả trước kỳ tiếp theo.");
    if ((current?.startsAt.toISOString() ?? null) !== expectedStartsAt || (current?.contract?.revision ?? null) !== expectedRevision)
      throw conflict("Gói hoặc hạn mức đã thay đổi. Hãy tải lại.");
    const { planCode, payment, scale } = input;
    const selection = normalizeIndustryPricingSelection(input);
    const quote = seatQuote(planCode, payment, scale, selection);
    if (quote.due !== input.expectedAmount) throw conflict("Bảng giá đã thay đổi. Hãy tải lại để xem giá mới.");
    const modules = resolvePublicErpPurchaseModules(planCode, selection);
    const contract: Contract = {
      revision: randomUUID(), limits: benefits(scale, quote), monitor: [],
      pricing: { version: 11, plan: planCode, payment, seats: scale, industry: selection.industryPackage,
        secondIndustry: selection.secondIndustryPackage, completeIndustryPackage: selection.completeIndustryPackage,
        extraModules: selection.extraModules, included: quote.primaryIncludedModuleCodes, due: quote.due },
    };
    const startsAt = new Date();
    const subscription = {
      planId: new Types.ObjectId(), planName: quote.name, priceVnd: quote.due, modules, contract,
      startsAt, expiresAt: monthAt(startsAt, quote.months), status: "active" as const, assignedBy: actorId,
    };
    company.serviceSubscription = subscription;
    company.enabledModules = modules;
    await company.save({ session });
    await grantVideoActivationGift(companyCode, planCode, actorId, contract.revision, startsAt, session);
    return subscription;
  },
  async assign(companyCode: string, planId: string, actorId: string, expectedStartsAt: string | null, planUpdatedAt: string, session: ClientSession) {
    const company = await CompanyModel.findOne({ code: companyCode.toUpperCase() }).session(session);
    if (!company) throw Object.assign(new Error("Không tìm thấy doanh nghiệp."), { statusCode: 404 });
    const existing = company.serviceSubscription;
    if (existing?.next) throw conflict("Doanh nghiệp đã trả trước kỳ tiếp theo.");
    if ((existing?.startsAt?.toISOString() || null) !== expectedStartsAt) throw conflict("Gói doanh nghiệp đã thay đổi. Hãy tải lại.");
    const plan = await ServicePlanModel.findOne({ _id: planId, active: true }).session(session);
    if (!plan || plan.updatedAt.getTime() !== new Date(planUpdatedAt).getTime()) throw conflict("Danh mục gói đã thay đổi. Hãy tải lại.");
    const startsAt = new Date();
    const subscription = { contract: plan.limits ? { revision: randomUUID(), limits: plan.limits, monitor: [] } : undefined, planId: plan._id, planName: plan.name, priceVnd: plan.priceVnd,
      modules: sanitizeModuleKeys(plan.modules), startsAt, expiresAt: new Date(startsAt.getTime() + plan.durationDays * 86_400_000),
      status: "active" as const, assignedBy: actorId };
    company.serviceSubscription = subscription;
    company.enabledModules = sanitizeModuleKeys(plan.modules);
    await company.save({ session });
    return subscription;
  },
  async cancel(companyCode: string, expectedStartsAt: string, session: ClientSession) {
    const company = await CompanyModel.findOne({ code: companyCode.toUpperCase() }).session(session);
    const value = company?.serviceSubscription;
    if (!company || !value || value.status !== "active" || value.startsAt.toISOString() !== expectedStartsAt)
      throw conflict("Gói doanh nghiệp đã thay đổi. Hãy tải lại.");
    if (value.next) throw conflict("Cần đối soát kỳ đã trả trước khi hủy gói.");
    value.status = "cancelled";
    company.markModified("serviceSubscription");
    await company.save({ session });
    return value;
  },
};
