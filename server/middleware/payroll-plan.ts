import type { RequestHandler } from "express";
import { loadPayrollAccess } from "../service/erp-features";

export const resolvePayrollAccess: RequestHandler = async (req, res, next) => {
  try {
    const actor = (req as any).user;
    res.locals.payrollAccess = actor?.role === "superadmin" && actor.companyCode === "SYSTEM"
      ? { canManagePayroll: true, canReconcilePayroll: true }
      : await loadPayrollAccess(actor?.companyCode);
    next();
  } catch (error) { next(error); }
};

export const requirePayrollPlan: RequestHandler = (_req, res, next) => {
  if (res.locals.payrollAccess?.canManagePayroll) return next();
  res.status(403).json({ status: "error", code: "ERP_PAYROLL_UNAVAILABLE", message: "Bảng lương và phiếu lương cần gói Nâng cao hoặc Toàn diện còn hiệu lực." });
};

export const requirePayrollReconciliation: RequestHandler = (_req, res, next) => {
  if (res.locals.payrollAccess?.canReconcilePayroll) return next();
  res.status(403).json({ status: "error", code: "ERP_PAYROLL_RECONCILIATION_UNAVAILABLE", message: "Đối soát và yêu cầu kiểm tra lương cần gói Toàn diện còn hiệu lực." });
};
