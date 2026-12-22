import type { RequestHandler } from "express";
import { hasAdvancedFeatures } from "../service/erp-features";
import { customFieldPlanError, hasFieldData } from "../service/erp-custom-fields";

// Shape the serialized response only. Do not unset values on stored documents.
export const filterCustomFields: RequestHandler = async (req, res, next) => {
  const actor = (req as any).user;
  try {
    if (actor?.role === "superadmin" || await hasAdvancedFeatures(actor?.companyCode || actor?.centerId)) return next();
    const rows = Array.isArray(req.body) ? req.body : Array.isArray(req.body?.rows) ? req.body.rows : [req.body];
    if (rows.some((row: any) => hasFieldData(row?.customFields))) {
      const error = customFieldPlanError();
      return res.status(403).json({ success: false, code: error.code, message: error.message, error: error.message });
    }
    const json = res.json.bind(res);
    res.json = body => json(body == null ? body : JSON.parse(JSON.stringify(body, (key, value) =>
      key === "customFields" || key === "assetOrderCustomFields" || key === "customFieldColumns" ? undefined : value)));
    next();
  } catch (error) { next(error); }
};
