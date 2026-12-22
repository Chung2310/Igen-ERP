import { requireAdvancedPlan, requireCompletePlan } from "../../middleware/feature-plan";
import { Router } from "express";
import { financeManagementRoutes } from "./routes/management.routes";
import { financialReportingRoutes } from "./routes/financial-reporting.routes";
import { registerFinanceConsumers } from "./consumers";
import { financeAssetInventoryRoutes } from "./routes/asset-inventory.routes";
import { financeAssetRoutes } from "./routes/asset.routes";
import { financeReceivableRoutes } from "./routes/receivable.routes";
import { financeReminderRoutes } from "./routes/reminder.routes";
import { ensureOverdueScanScheduler } from "./jobs/overdue-scan.job";
import { runOverdueScansForAllScopes } from "./services/overdue-reminder.service";
import { runTradeDebtAlerts } from "./services/trade-debt-alerts.service";
registerFinanceConsumers();
ensureOverdueScanScheduler(async now => { await Promise.all([runOverdueScansForAllScopes(now), runTradeDebtAlerts(now)]); });
export const financeRouter = Router();
financeRouter.use([
  "/management/tax", "/reporting/vat", "/reporting/profit", "/reporting/treasury/vouchers",
], requireAdvancedPlan);
financeRouter.use([
  "/receivables/aging", "/assets", "/asset-inventories", "/reminders", "/management/followups",
  "/management/settings", "/reporting/breakeven", "/reporting/plan", "/reporting/treasury/reconciliations", "/reporting/treasury/bank-lines",
], requireCompletePlan);
financeRouter.get("/receivables", (req, res, next) =>
  req.query.agingBucket ? requireCompletePlan(req, res, next) : next());
financeRouter.use("/management", financeManagementRoutes);
financeRouter.use("/reporting", financialReportingRoutes);
financeRouter.use("/assets", financeAssetRoutes);
financeRouter.use("/asset-inventories", financeAssetInventoryRoutes);
financeRouter.use("/receivables", financeReceivableRoutes);
financeRouter.use("/reminders", financeReminderRoutes);
