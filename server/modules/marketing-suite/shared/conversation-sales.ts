import { Router, type RequestHandler } from "express";
import { hasAdvancedFeatures } from "../../../service/erp-features";

const conversationSalesPaths = [
  "/omni-inbox/leads", "/omni-inbox/lead-imports", "/omni-inbox/lead-contracts",
  "/omni-inbox/chat-test", "/order-sheets", "/social-integrations/lead-destinations",
  "/marketing-settings/lead-intake-profiles", "/marketing-settings/chat-flows",
  "/marketing-settings/telecom-invoices",
];

const requireConversationSales: RequestHandler = async (req, res, next) => {
  try {
    if (await hasAdvancedFeatures((req as any).user?.companyCode)) return next();
    res.status(403).json({
      status: "error", code: "ERP_CONVERSATION_SALES_UNAVAILABLE",
      message: "Quản lý Lead và đơn hàng từ hội thoại cần gói Nâng cao hoặc Toàn diện còn hiệu lực.",
    });
  } catch (error) { next(error); }
};

export const conversationSalesGuard = Router();
conversationSalesGuard.use(conversationSalesPaths, requireConversationSales);

export const sheetConfigKeys = ["leadSheetConfig", "crmLeadSheetConfig", "orderSheetConfig"];
conversationSalesGuard.use("/social-integrations", async (req, res, next) => {
  if (["POST", "PATCH"].includes(req.method) && sheetConfigKeys.some(key => Object.prototype.hasOwnProperty.call(req.body ?? {}, key))) {
    return requireConversationSales(req, res, next);
  }
  try {
    res.locals.hideConversationSheets = !await hasAdvancedFeatures((req as any).user?.companyCode);
    next();
  } catch (error) { next(error); }
});
