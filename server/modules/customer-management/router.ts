import { requireAdvancedPlan } from "../../middleware/feature-plan";
import { Router } from "express";
import { requirePermission } from "../../middleware/auth";
import { requireModule } from "../../middleware/require-module";
import { validateRequest } from "../../middleware/validation";
import { customerController } from "./customer.controller";
import { customerSettingsController } from "./controllers/customer-settings.controller";
import { updateCustomerSettingsSchema } from "./validations/customer-settings.validation";
import { customerRepairsRouter } from "./customer-repairs.router";
import { customerTransactionsRouter } from './customer-transactions.router';

export const customerRouter = Router();
const read = requirePermission("customer:read") as any;
const manage = requirePermission("customer:manage") as any;
const posCustomerSearch = requirePermission(["customer:read", "pos:manage", "repair:manage"]) as any;
const readRetailHistory = requirePermission(["retail:read", "retail:manage"]) as any;
const posCustomerCreate = requirePermission(["customer:manage", "pos:manage"]) as any;

customerRouter.use(["/settings", "/assistant/reports/tier-counts"], requireAdvancedPlan);
customerRouter.get("/settings", read, customerSettingsController.get as any);
customerRouter.patch("/settings", manage, validateRequest(updateCustomerSettingsSchema), customerSettingsController.update as any);

customerRouter.get("/", read, customerController.list as any);
customerRouter.get("/assistant/reports/tier-counts", read, customerController.assistantTierCounts as any);
customerRouter.get("/assistant/reports/upcoming-birthdays", read, customerController.assistantUpcomingBirthdays as any);
customerRouter.get("/search", posCustomerSearch, customerController.search as any);
customerRouter.post("/", posCustomerCreate, customerController.create as any);
customerRouter.post("/quick", manage, customerController.quickCreate as any);
customerRouter.get("/:id/purchase-history", read, requireModule("retail"), readRetailHistory, customerController.purchaseHistory as any);
customerRouter.use(customerRepairsRouter);
customerRouter.use(customerTransactionsRouter);
customerRouter.get("/:id", read, customerController.detail as any);
customerRouter.patch("/:id", manage, customerController.update as any);
customerRouter.post("/:id/activate", manage, customerController.activate as any);
customerRouter.post("/:id/deactivate", manage, customerController.deactivate as any);
customerRouter.get("/:id/billing-profiles", posCustomerSearch, customerController.billingProfiles as any);
customerRouter.post("/:id/billing-profiles", posCustomerCreate, customerController.createBillingProfile as any);
