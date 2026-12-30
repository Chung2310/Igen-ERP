import { legalPartnerRouter } from "../modules/legal-partner/router";
import { erpLimitsRouter } from "./erp-limits.router";
import quotationRouter from "../modules/quotation/router";
import { healthcareRouter } from "../modules/healthcare/router";
import { architectAssistantRouter } from "../modules/architect-assistant/router";
import { legalReferenceRouter } from "../modules/legal-reference/router";
import { Router } from "express";
import { gymRouter } from "../modules/gym/router";
import { renderWorker } from "../modules/marketing-suite/campaign/router/igencut-render.router";
import { createIgenCutUpdateRouter } from "./igencut-updates.router";
import { marketingSuiteRouter } from "../modules/marketing-suite/router";
import mongoose from "mongoose";
import { authRouter } from "./auth.router";
import { permissionRouter } from "./permission.router";
import { rolePermissionRouter } from "./role-permission.router";
import { crudRouter } from "./crud.router";
import { googleDriveRouter } from "./google-drive.router";
import { chatRouter } from "./chat.router";
import { chatbotRouter } from "./chatbot.router";
import { resourceRouter } from "./resource.router";
import { studentManagementRouter } from "../modules/student-management/router";
import { workerManagementRouter } from "../modules/worker-management/router";
import { laborPartnerRoutes } from "../modules/worker-management/labor-partners/routes/labor-partner.routes";
import { workerQrAttendancePublicRoutes } from "../modules/worker-management/routes/worker-qr-attendance.routes";
import { timekeepingRouter } from "./timekeeping.router";
import { dashboardRouter } from "./dashboard.router";
import { analyticsRouter } from "./analytics.router";
import { pushRouter } from "./push.router";
import { mediaRouter } from "./media.router";
import { notificationRouter } from "./notification.router";
import { kanbanRouter } from "./kanban.router";
import { requireAuth } from "../middleware/auth";
import { requireModule } from "../middleware/require-module";
import { assistantProgressRateLimiter, assistantSessionRateLimiter, legalQuestionRateLimiter, expensiveApiRateLimiter, meetingSyncRateLimiter, publicApiRateLimiter } from "../middleware/rate-limit";
import { chatbotRateClass } from "../middleware/rate-limit-assistant";
import { superAdminRouter } from "./super-admin.router";
import { faceManagementRouter } from "./face-management.router";
import { payrollRouter } from "./payroll.router";
import { leaveRouter } from "./leave.router";
import { hrContractRouter } from "./hr-contract.router";
import { hrDepartmentRouter } from "./hr-department.router";
import { companyEmailRouter } from "./company-email.router";
import { companyPaymentRouter } from "./company-payment.router";
import { publicErpPurchaseRouter } from "./public-erp-purchase.router";
import { walletRouter } from "./wallet.router";
import { recruitmentRouter } from "./recruitment.router";
import { webhookRouter } from "./webhook.router";
import { resourceImportRouter } from "./resource-import.router";
import { retailRouter } from "../modules/retail/router";
import { productCatalogRouter } from "../modules/inventory/product-catalog/router";
import { receivingRouter } from "../modules/inventory/receiving/router";
import { warehouseRouter } from "../modules/inventory/warehouse/router";
import { inventoryCountRouter } from "../modules/inventory/counting/router";
import { serialUnitRouter } from "../modules/inventory/serials/router";
import { inventoryTransferRouter } from "../modules/inventory/transfers/router";
import { tikTokShopInventoryRouter } from "../integrations/tiktok-shop/router";
import { inventoryReconciliationRouter } from "../modules/inventory/reconciliation/router";
import { stockLogReversalRouter } from "../modules/inventory/stock-log-reversal.router";
import { repairRouter } from "../modules/repair/router";
import { repairFeedbackRoutes } from "../modules/repair/repair-feedback.routes";
import { financeRouter } from "../modules/finance/router";
import { customerRouter } from "../modules/customer-management/router";
import { marketingRouter } from "../modules/marketing/router";
import { broadcastRouter } from "../modules/marketing/broadcast.router";
import { heygenController } from "../modules/marketing-suite/shared/controller/heygen.controller";
import { opusclipController } from "../modules/marketing-suite/shared/controller/opusclip.controller";
export const apiRouter = Router();
apiRouter.post("/heygen/webhook", heygenController.receiveWebhook as any);
apiRouter.post("/opusclip/webhook", opusclipController.handleWebhook as any);
apiRouter.use("/igencut-worker", renderWorker);
apiRouter.use("/igencut-updates", createIgenCutUpdateRouter());
apiRouter.use(marketingSuiteRouter);
apiRouter.use("/quotation", requireAuth as any, requireModule("quotation"), quotationRouter);
apiRouter.use("/gym", requireAuth as any, requireModule("gym"), gymRouter);
apiRouter.use("/healthcare", requireAuth as any, requireModule("healthcare"), healthcareRouter);
apiRouter.use("/architect-assistant", requireAuth as any, requireModule("architect-assistant"), architectAssistantRouter);
apiRouter.use("/legal-partners", legalPartnerRouter);
apiRouter.use("/legal-reference", requireAuth as any, requireModule("legal-reference"), legalReferenceRouter);

// Webhooks
apiRouter.use("/webhook", webhookRouter);
/**
 * GET /api/v1/health
 * Health Check API để giám sát trạng thái của hệ thống
 */
apiRouter.get("/health", (req, res) => {
  const isDbConnected = mongoose.connection.readyState === 1;
  res.status(200).json({
    status: "ok",
    timestamp: new Date().toISOString(),
    services: {
      server: "up",
      database: isDbConnected ? "online (connected via MongoDB)" : "offline",
    },
  });
});

// Gắn kết router phụ của Google Drive Tích hợp cá nhân
apiRouter.use("/integrations/google-drive", googleDriveRouter);

// Quản lý tài nguyên — file explorer nội bộ + tài liệu Google Drive
apiRouter.use("/resources", requireAuth as any, requireModule("resource"), resourceRouter);
apiRouter.use("/resource-imports", requireAuth as any, requireModule("inventory"), resourceImportRouter);

// Gắn kết router phụ của Xác thực JWT
apiRouter.use("/auth", authRouter);
apiRouter.use("/erp-limits", erpLimitsRouter);
apiRouter.use("/super-admin", superAdminRouter);
apiRouter.use("/wallet", walletRouter);
apiRouter.use("/public/erp-purchase", publicApiRateLimiter);
apiRouter.use("/public/erp-purchase", publicErpPurchaseRouter);

// Gắn kết router phụ của Quản lý mã quyền hệ thống
apiRouter.use("/permissions", permissionRouter);

// Gắn kết router phụ của Cấu hình gán quyền cho Role theo doanh nghiệp
apiRouter.use("/role-permissions", rolePermissionRouter);
apiRouter.use("/face-management", faceManagementRouter);


// Gắn kết router CRUD đa năng (MongoDB)
apiRouter.use("/crud", crudRouter);

// Gắn kết router chấm công (GPS Timekeeping)
apiRouter.use("/timekeeping", requireAuth as any, requireModule("hr"), timekeepingRouter);
apiRouter.use("/payroll", payrollRouter);
apiRouter.use("/leave", leaveRouter);
apiRouter.use("/hr-contracts", hrContractRouter);
apiRouter.use("/hr/departments", hrDepartmentRouter);
apiRouter.use("/company-email", companyEmailRouter);
apiRouter.use("/company-payment", companyPaymentRouter);
apiRouter.use("/recruitment", recruitmentRouter);

// Gắn kết router tổng hợp số liệu trang tổng quan
apiRouter.use("/dashboard", dashboardRouter);

// Phân tích & báo cáo doanh thu — chỉ admin/superadmin (gate nằm trong analyticsRouter)
apiRouter.use("/analytics", analyticsRouter);

// Upload/download file qua Cloudinary — dùng chung cho chat, tài nguyên, kho, avatar
apiRouter.use("/media", expensiveApiRateLimiter, mediaRouter);

// Gắn kết router Web Push (thông báo đẩy khi người dùng không mở web)
apiRouter.use("/push", pushRouter);

// Gắn kết router thông báo web
apiRouter.use("/notifications", notificationRouter);

// API chuyên biệt cho giao việc, dự án và audit Kanban
apiRouter.use("/kanban", requireAuth as any, requireModule("hr"), kanbanRouter);

// Gắn kết router chat nội bộ
apiRouter.use("/chat", requireAuth as any, requireModule("chat"), chatRouter);

// Trợ lý ảo AI — chatbot ngữ cảnh dữ liệu doanh nghiệp
const chatbotLimiters = { legal: legalQuestionRateLimiter, session: assistantSessionRateLimiter, progress: assistantProgressRateLimiter, meeting: meetingSyncRateLimiter, expensive: expensiveApiRateLimiter };
apiRouter.use("/chatbot", (req, res, next) => {
  const limiter = chatbotLimiters[chatbotRateClass(req)];
  return limiter(req, res, next);
}, requireAuth as any, requireModule("chat"), chatbotRouter);

// Module Quản lý Học viên
apiRouter.use("/", studentManagementRouter);

// Module Bán lẻ & POS
apiRouter.use("/inventory/catalog", requireAuth as any, requireModule("inventory"), productCatalogRouter);
apiRouter.use("/inventory/receiving", requireAuth as any, requireModule("inventory"), receivingRouter);
apiRouter.use("/inventory/warehouses", requireAuth as any, requireModule("inventory"), warehouseRouter);
apiRouter.use("/inventory/counts", requireAuth as any, requireModule("inventory"), inventoryCountRouter);
apiRouter.use("/inventory/serials", requireAuth as any, requireModule("inventory"), serialUnitRouter);
apiRouter.use("/inventory/transfers", requireAuth as any, requireModule("inventory"), inventoryTransferRouter);
apiRouter.use("/integrations/tiktok-shop", tikTokShopInventoryRouter);
apiRouter.use("/inventory/reconciliation", requireAuth as any, requireModule("inventory"), expensiveApiRateLimiter, inventoryReconciliationRouter);
apiRouter.use("/inventory/stock-logs", requireAuth as any, requireModule("inventory"), stockLogReversalRouter);
apiRouter.use("/repair/feedback", publicApiRateLimiter, repairFeedbackRoutes);
apiRouter.use("/repair", requireAuth as any, requireModule("repair"), repairRouter);
apiRouter.use("/customers", requireAuth as any, requireModule("customer"), customerRouter);
// Guard gắn theo tiền tố thật của router: nếu đặt guard ngay tại mount "/" thì mọi
// request chưa khớp route phía trên đều bị guard này chặn (403) và không bao giờ rơi
// xuống các router bên dưới — ví dụ /worker-management/* của doanh nghiệp lao động.
apiRouter.use("/retail", requireAuth as any, requireModule("retail"));
apiRouter.use("/", retailRouter);
apiRouter.use("/finance", requireAuth as any, requireModule("finance"), financeRouter);
apiRouter.use("/marketing/notifications", requireAuth as any, broadcastRouter);
apiRouter.use("/marketing", requireAuth as any, requireModule("marketing"), marketingRouter);


// Public QR attendance routes cho lao động (không yêu cầu đăng nhập)
// Lao động quét mã QR từ điện thoại cá nhân — không có session đăng nhập.
apiRouter.use("/worker-management/qr-attendance", workerQrAttendancePublicRoutes);

apiRouter.use("/worker-management/partners", requireAuth as any, requireModule("labor-partner"), laborPartnerRoutes);
apiRouter.use("/worker-management", requireAuth as any, requireModule("worker"));
apiRouter.use("/", workerManagementRouter);
