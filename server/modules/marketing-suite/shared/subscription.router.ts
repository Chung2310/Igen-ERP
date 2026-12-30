import { topUpBalance } from "../../../service/erp-top-up";
import { ErpTopUp } from "../../../model/erp-top-up.model";
import { Router } from "express";
import type { AuthenticatedRequest } from "../../../middleware/auth";
import { aiSubscriptionService } from "./service/ai-subscription.service";
import { aiUserSubscriptionService } from "./service/ai-user-subscription.service";
import { AiSubscriptionPlanModel, AiUsageModel } from "./model/ai-subscription.model";
import { getSubscriptionHistory } from './service/ai-subscription-history.service';
import { getAiUsageHistory } from './service/ai-usage-history.service';
import { aiCreditService } from "./service/ai-credit.service";

export const subscriptionRouter = Router();
subscriptionRouter.get("/credits/packages", (_req, res) => {
  return res.json({ status: "success", data: { packages: aiCreditService.packages() } });
});
subscriptionRouter.get("/credits", async (req: AuthenticatedRequest, res, next) => {
  try {
    const companyCode = req.user?.companyCode?.trim().toUpperCase();
    if (!companyCode) return res.status(403).json({ status: "error", message: "Không xác định được doanh nghiệp." });
    const [balance, extra, period] = await Promise.all([
      aiCreditService.balance(companyCode), topUpBalance(companyCode), aiSubscriptionService.summary(companyCode),
    ]);
    // A plan pays by request. Wallet credits have a separate, model-dependent cost.
    const now = new Date();
    const companyPlan = period?.status === "active" && period.startsAt <= now && period.expiresAt > now
      ? { planName: period.planName, remaining: period.remaining, aiLimit: period.aiLimit, expiresAt: period.expiresAt }
      : null;
    if (!extra.assistant && !extra.credit) return res.json({ status: "success", data: { ...balance, companyPlan } });
    const soonest = await ErpTopUp.findOne({ companyCode, kind: { $in: ["assistant", "credit"] },
      status: { $in: ["paid", "granted"] }, remaining: { $gt: 0 }, expiresAt: { $gt: new Date() } }).sort({ expiresAt: 1 }).select("expiresAt").lean();
    const nextExpiryAt = soonest?.expiresAt && (!balance.nextExpiryAt || soonest.expiresAt < balance.nextExpiryAt)
      ? soonest.expiresAt : balance.nextExpiryAt;
    return res.json({ status: "success", data: {
      credits: Math.round((balance.credits + extra.assistant + extra.credit) * 10) / 10, nextExpiryAt, companyPlan,
    } });
  } catch (error) { next(error); }
});
subscriptionRouter.post("/credits/orders", async (req: AuthenticatedRequest, res, next) => {
  try {
    const companyCode = req.user?.companyCode?.trim().toUpperCase();
    const userId = req.user?.id;
    if (!companyCode || !userId) return res.status(403).json({ status: "error", message: "Không xác định được tài khoản doanh nghiệp." });
    const order = await aiCreditService.createOrder({
      companyCode,
      userId,
      monthlyCredits: Number(req.body?.monthlyCredits),
      billingPeriod: req.body?.billingPeriod,
    });
    return res.status(201).json({ status: "success", data: { order } });
  } catch (error) { next(error); }
});
subscriptionRouter.get("/credits/orders/:orderId", async (req: AuthenticatedRequest, res, next) => {
  try {
    const companyCode = req.user?.companyCode?.trim().toUpperCase();
    const userId = req.user?.id;
    if (!companyCode || !userId) return res.status(403).json({ status: "error", message: "Không xác định được tài khoản doanh nghiệp." });
    if (!/^[a-f\d]{24}$/i.test(req.params.orderId)) return res.status(400).json({ status: "error", message: "Mã đơn nạp Credit không hợp lệ." });
    const order = await aiCreditService.getOrder(companyCode, userId, req.params.orderId);
    return res.json({ status: "success", data: { order } });
  } catch (error) { next(error); }
});
subscriptionRouter.get('/history', async (req: AuthenticatedRequest, res, next) => {
  try {
    const companyCode = req.user?.companyCode?.trim().toUpperCase();
    if (!companyCode) return res.status(403).json({ status: 'error', message: 'Không xác định được doanh nghiệp.' });
    const page = req.query.page ?? '1';
    if (typeof page !== 'string' || !/^[1-9]\d{0,5}$/.test(page)) return res.status(400).json({ status: 'error', message: 'Trang lịch sử không hợp lệ.' });
    const history = await getSubscriptionHistory(companyCode, Number(page));
    return res.json({ status: 'success', data: history });
  } catch (error) { next(error); }
});
subscriptionRouter.get('/usage', async (req: AuthenticatedRequest, res, next) => {
  try {
    const companyCode = req.user?.companyCode?.trim().toUpperCase();
    if (!companyCode) return res.status(403).json({ status: 'error', message: 'Không xác định được doanh nghiệp.' });
    const page = req.query.page ?? '1';
    if (typeof page !== 'string' || !/^[1-9]\d{0,5}$/.test(page)) return res.status(400).json({ status: 'error', message: 'Trang lịch sử không hợp lệ.' });
    const history = await getAiUsageHistory(companyCode, req.user?.id, Number(page));
    return res.json({ status: 'success', data: history });
  } catch (error) { next(error); }
});
subscriptionRouter.get("/plans", async (_req, res, next) => {
  try {
    const plans = await AiSubscriptionPlanModel.find({ active: true, priceVnd: { $gte: 0 } })
      .select("code name description durationDays aiLimit priceVnd active updatedAt")
      .sort({ aiLimit: 1, durationDays: 1, code: 1 }).lean();
    res.json({ status: "success", data: { plans } });
  } catch (error) { next(error); }
});
subscriptionRouter.get("/", async (req: AuthenticatedRequest, res, next) => {
  try {
  const companyCode = req.user!.companyCode!.trim().toUpperCase();
  await aiSubscriptionService.recoverExpired(companyCode);
  const personal = req.user?.id ? await aiUserSubscriptionService.summary(req.user.id) : null;
  const personalActive = personal?.status === "active" && personal.companyCode === companyCode;
  const [companySubscription, usage] = await Promise.all([
    aiSubscriptionService.summary(companyCode),
    AiUsageModel.find(personalActive ? { companyCode, userId: req.user!.id, billingScope: "user" } : { companyCode, billingScope: { $ne: "user" } })
      .select("kind model units status createdAt completedAt").sort({ createdAt: -1 }).limit(30).lean(),
  ]);
  const subscription = personalActive ? { ...personal, scope: "user" } : companySubscription ? { ...companySubscription, scope: "company" } : null;
  res.json({ status: "success", data: { subscription, usage } });
  } catch (error) { next(error); }
});
