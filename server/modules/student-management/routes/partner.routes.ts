import { Router, type RequestHandler } from "express";
import { PartnerController } from "../controllers/partner.controller";

import { partnerAuthMiddleware } from "../middlewares/auth.middleware";
import { validate } from "../middlewares/validate.middleware";
import { createPartnerSchema, updatePartnerSchema, createPayoutSchema, createCommissionLevelSchema, payoutReportQuerySchema } from "../validations/partner.validation";
import { idParamSchema } from "../validations/student.validation";
import { requirePermission } from "../../../middleware/auth";

export function createPartnerRouter(PartnerController: typeof import("../controllers/partner.controller").PartnerController, requireManage = requirePermission("relationship:manage") as RequestHandler, directPayout = true) {
  const router = Router();

  router.get("/commission-levels", PartnerController.getCommissionLevels);
  router.post("/commission-levels", requireManage, validate(createCommissionLevelSchema), PartnerController.createCommissionLevel);
  router.patch("/commission-levels/:id", requireManage, validate(idParamSchema, "params"), validate(createCommissionLevelSchema), PartnerController.updateCommissionLevel);
  router.delete("/commission-levels/:id", requireManage, validate(idParamSchema, "params"), PartnerController.deleteCommissionLevel);

  router.post("/bulk", requireManage, PartnerController.bulkCreate);
  router.post("/", requireManage, validate(createPartnerSchema), PartnerController.create);
  router.get("/payout-report", validate(payoutReportQuerySchema, "query"), PartnerController.getPayoutReport);
  router.get("/", PartnerController.getList);
  router.get("/payout-history", PartnerController.getPayoutHistory);
  router.get("/:id", validate(idParamSchema, "params"), PartnerController.getDetail);
  router.patch("/:id", requireManage, validate(idParamSchema, "params"), validate(updatePartnerSchema), PartnerController.update);
  router.delete("/:id", requireManage, validate(idParamSchema, "params"), PartnerController.delete);
  if (directPayout) router.post("/:id/payouts", requireManage, validate(idParamSchema, "params"), validate(createPayoutSchema), PartnerController.addPayout);

  return router;
}
export default Router().use(partnerAuthMiddleware as RequestHandler, createPartnerRouter(PartnerController));
