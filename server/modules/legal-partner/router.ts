import { requireAdvancedPlan } from "../../middleware/feature-plan";
import { createPayoutSchema } from "../student-management/validations/partner.validation";
import { financeTreasuryService } from "../finance/services/finance-treasury.service";
import { FinanceCashAccountModel, FinanceCashVoucherModel } from "../finance/models/finance-treasury.model";
import { FinanceDebtModel } from "../finance/models/financial-reporting.model";
import { changeLegalLevels, ensureLegalDebt, legalScope, recordManualCommission, recordLegalReferral } from "./finance";
import { filterCustomFields } from "../../middleware/custom-field-access";
import { Router, type RequestHandler } from "express";
import Joi from "joi";
import { requirePermission } from "../../middleware/auth";
import { requireModule } from "../../middleware/require-module";
import { NotFoundError } from "../../errors/app-error";
import { partnerAuthMiddleware, type AuthRequest } from "../student-management/middlewares/auth.middleware";
import { validate } from "../student-management/middlewares/validate.middleware";
import { getAllowedOwnerIds } from "../student-management/utils/auth.util";
import { idParamSchema } from "../student-management/validations/student.validation";
import { LegalPartner, LegalCommissionLevel, LegalReferral } from "./model";
import { createPartnerService } from "../student-management/services/partner.service";
import { createPartnerController } from "../student-management/controllers/partner.controller";
import { createPartnerRouter } from "../student-management/routes/partner.routes";

export { LegalPartner, LegalCommissionLevel, LegalReferral };

export const legalPartnerService = createPartnerService(LegalPartner, LegalCommissionLevel, {
  list: async ids => LegalReferral.find({ partnerId: { $in: ids } }).select("partnerId fee registrationDate"),
  detail: async partnerId => LegalReferral.find({ partnerId }).sort({ createdAt: -1 }),
  count: async partnerId => LegalReferral.countDocuments({ partnerId }),
}, true, changeLegalLevels);

export const referralSchema = Joi.object({
  fullName: Joi.string().trim().max(200).required(),
  phone: Joi.string().trim().max(30).allow("").optional(),
  fee: Joi.number().integer().min(0).max(Number.MAX_SAFE_INTEGER).required(),
  registrationDate: Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/).custom((value, helpers) => {
    const date = new Date(value);
    return Number.isFinite(date.getTime()) && date.toISOString().startsWith(value) ? value : helpers.error("date.base");
  }).required(),
});

export const legalPartnerRouter = Router();
const manage = requirePermission("legal-partner:manage") as RequestHandler;
legalPartnerRouter.use(partnerAuthMiddleware as RequestHandler, requireModule("legal-partner") as RequestHandler,
  requirePermission(["legal-partner:read", "legal-partner:manage"]) as RequestHandler);
legalPartnerRouter.post("/:id/referrals", manage, validate(idParamSchema, "params"), validate(referralSchema),
  async (req: AuthRequest, res, next) => {
    try {
      const owners = await getAllowedOwnerIds(req.user!);
      const partner = await legalPartnerService.getPartnerById(owners, req.params.id, req.user!.branchId);
      if (!partner?.isActive) throw new NotFoundError("PARTNER_NOT_FOUND", "Không tìm thấy đối tác đang hoạt động.");
      const scope = await legalScope(req.user!.branchId, req.user!.companyCode);
      await recordLegalReferral(scope, partner._id, req.body);
      res.status(201).json({ success: true });
    } catch (error) {
      next(error);
    }
  });

const payoutGuards = [manage, requireModule("finance") as RequestHandler, requireAdvancedPlan,
  requirePermission("finance-wallet:manage") as RequestHandler, validate(idParamSchema, "params")];
const payoutSchema = createPayoutSchema.keys({
  accountId: Joi.string().hex().length(24).required(),
  key: Joi.string().guid().required(),
  date: Joi.string().pattern(/^\d{2}\/\d{2}\/\d{4}$/).required(),
  method: Joi.forbidden(),
});

async function partnerContext(req: AuthRequest) {
  const scope = await legalScope(req.user!.branchId, req.user!.companyCode);
  const partner = await legalPartnerService.getPartnerById(await getAllowedOwnerIds(req.user!), req.params.id, scope.branchId);
  if (!partner) throw new NotFoundError("PARTNER_NOT_FOUND", "Không tìm thấy đối tác.");
  return { scope, partner };
}

export const manualCommissionSchema = Joi.object({
  key: Joi.string().guid().required(),
  amount: Joi.number().integer().min(1).max(Number.MAX_SAFE_INTEGER).required(),
  date: Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/).required(),
  note: Joi.string().trim().max(500).required(),
});

legalPartnerRouter.post("/:id/commissions", manage, validate(idParamSchema, "params"), validate(manualCommissionSchema),
  async (req: AuthRequest, res, next) => {
    try {
      const { scope, partner } = await partnerContext(req);
      const { key, amount, date, note } = req.body;
      await recordManualCommission(scope, partner._id, { key, amount, date, note, createdBy: req.user!.id });
      res.status(201).json({ success: true });
    } catch (error) { next(error); }
  });

legalPartnerRouter.get("/:id/payout-options", ...payoutGuards, async (req: AuthRequest, res, next) => {
  try {
    const { scope, partner } = await partnerContext(req);
    const accounts = await FinanceCashAccountModel.find(scope).select("name kind balance openingOn").sort({ name: 1 }).lean();
    const debt = await FinanceDebtModel.findOne({ ...scope, legalPartnerId: partner._id }).lean();
    const pending = debt && await FinanceCashVoucherModel.findOne({ ...scope, debtId: String(debt._id), status: "pending" }).select("amount").lean();
    res.json({ success: true, accounts, pendingAmount: pending?.amount || 0 });
  } catch (error) { next(error); }
});

legalPartnerRouter.post("/:id/payouts", ...payoutGuards, validate(payoutSchema), async (req: AuthRequest, res, next) => {
  try {
    const { scope, partner } = await partnerContext(req);
    const debtId = await ensureLegalDebt(scope, partner._id);
    const { accountId, amount, date, key, note } = req.body;
    const voucher = await financeTreasuryService.createVoucher(scope, {
      key, accountId, amount, debtId, kind: "payment", occurredOn: date.split("/").reverse().join("-"),
      description: ("Hoa hồng pháp luật · " + partner.name + (note ? " · " + note : "")).slice(0, 500),
    }, req.user!.id);
    res.json({ success: true, status: voucher.status });
  } catch (error) { next(error); }
});
legalPartnerRouter.use(filterCustomFields, createPartnerRouter(createPartnerController(legalPartnerService, true), manage, false));
