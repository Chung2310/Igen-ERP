import { Router } from "express";
import { AuditEventModel } from "../model/audit-event.model";
import { TenantManagementService } from "../super-admin/tenant-management.service";
import { executeAdminAction } from "../super-admin/action-runtime";
import { tenantActions } from "../super-admin/action-registry";
import { clearModuleCache } from "../middleware/require-module";
import { notifyCompanyModulesChanged } from "../service/company-module-notify";
import { requireAuth } from "../middleware/auth";
import { requirePrivilegedSession, requireRealSuperAdmin } from "../middleware/super-admin-auth";
import { requirePermission } from "../middleware/auth";
import { readLeadDestinationSettings, saveLeadDestination } from "../modules/marketing-suite/message/service/lead-module-destination.service";
import { companySepayService } from "../modules/marketing-suite/message/service/company-sepay.service.ts";
import { companyTelegramOrderService } from "../modules/marketing-suite/message/service/company-telegram-order.service.ts";
import { companyHeyGenService } from "../modules/marketing-suite/shared/service/company-heygen.service.ts";
import { simulatePageChat } from "../modules/marketing-suite/knowledge/service/page-chat-simulator";
import { runPersistentPageChatTurn } from "../modules/marketing-suite/knowledge/service/page-chat-persistent-simulator";
import { withAiUsage } from "../modules/marketing-suite/shared/service/ai-subscription.service";

type TenantIntegrationServices = {
  getSettings: (companyCode: string, baseUrl: string) => Promise<any>;
  saveLeadDestination: (companyCode: string, input: any) => Promise<any>;
  updateHeygen: (companyCode: string, apiKey: string) => Promise<any>;
  clearHeygen: (companyCode: string) => Promise<any>;
  updateTelegram: (companyCode: string, input: any) => Promise<any>;
  testTelegram: (companyCode: string, input: any) => Promise<any>;
  updateSepay: (companyCode: string, input: any, baseUrl: string) => Promise<any>;
  simulatePageChat: (companyCode: string, userId: string, input: any) => Promise<any>;
  simulatePageChatReal: (companyCode: string, userId: string, input: any) => Promise<any>;
};
type Dependencies = { service?: TenantManagementService; execute?: typeof executeAdminAction; integrations?: Partial<TenantIntegrationServices>; clearModuleCache?: (companyCode?: string) => void; emitToCompany?: (companyCode: string, eventName: string, data: any) => void | Promise<void>; };
const required = (value: unknown, label: string) => { if (typeof value !== "string" || !value.trim()) throw new Error(`${label} is required`); return value.trim(); };
const actionRequest = (req: any, definition: any, input: unknown) => ({ definition, input, idempotencyKey: required(req.header("idempotency-key"), "idempotency-key"), reason: req.body?.reason, password: req.body?.password, token: req.body?.token, step: req.body?.step });

export function createTenantRouter(deps: Dependencies = {}) {
  const router = Router(); const service = deps.service ?? new TenantManagementService(); const execute = deps.execute ?? executeAdminAction;
  const integrationServices: TenantIntegrationServices = {
    getSettings: async (companyCode, baseUrl) => {
      const [leadDestinations, heygen, telegram, sepay] = await Promise.all([
        readLeadDestinationSettings(companyCode),
        companyHeyGenService.getConfig(companyCode),
        companyTelegramOrderService.getConfig(companyCode),
        companySepayService.getConfig(companyCode, baseUrl),
      ]);
      return { leadDestinations, heygen, telegram, sepay };
    },
    saveLeadDestination,
    updateHeygen: (companyCode, apiKey) => companyHeyGenService.updateConfig(companyCode, apiKey),
    clearHeygen: (companyCode) => companyHeyGenService.clearConfig(companyCode),
    updateTelegram: (companyCode, input) => companyTelegramOrderService.updateConfig(companyCode, input),
    testTelegram: (companyCode, input) => companyTelegramOrderService.testConfig(companyCode, input),
    updateSepay: (companyCode, input, baseUrl) => companySepayService.updateConfig(companyCode, input, baseUrl),
    simulatePageChat: (companyCode, userId, input) => withAiUsage({ companyCode, userId }, () => simulatePageChat({ ...input, companyCode })),
    simulatePageChatReal: (companyCode, userId, input) => withAiUsage({ companyCode, userId }, () => runPersistentPageChatTurn({ ...input, companyCode })),
    ...deps.integrations,
  };
  // Keep this router safe when mounted independently as well as through the
  // super-admin router (defence in depth for tenant control-plane mutations).
  router.use(requireAuth as any, requireRealSuperAdmin as any, requirePrivilegedSession as any, requirePermission("access:manage") as any);
  const clearCache = deps.clearModuleCache ?? clearModuleCache; const emitCompany = deps.emitToCompany ?? (async (companyCode: string, eventName: string, data: any) => {
    const socket = await import("../socket");
    socket.emitToCompany(companyCode, eventName, data);
  });
  const mutation = (definition: any, handler: (input: any) => Promise<any>) => async (req: any, res: any) => { try { const response = await execute({ actorId: req.user.id, sessionId: req.user.sessionId }, actionRequest(req, definition, { ...req.body, companyCode: req.params.companyCode }), handler); return res.json(response); } catch (error) { return res.status(400).json({ message: (error as Error).message, correlationId: req.id }); } };
  const integrationMutation = (definition: any, handler: (companyCode: string, input: any, req: any) => Promise<any>) => async (req: any, res: any) => {
    try {
      const response = await execute(
        { actorId: req.user.id, sessionId: req.user.sessionId },
        actionRequest(req, definition, { ...req.body, companyCode: req.params.companyCode }),
        (input: any) => handler(input.companyCode, input, req),
      );
      return res.json(response);
    } catch (error) {
      return res.status(400).json({ message: (error as Error).message, correlationId: req.id });
    }
  };
  router.get("/tenants", async (_req, res) => res.json({ tenants: await service.list() }));
  router.post("/tenants", mutation(tenantActions.create, async (input) => service.create(input)));
  router.get("/tenants/:companyCode", async (req, res) => { try { const result = await service.get(req.params.companyCode); const [summary, audit] = await Promise.all([service.getSummary(req.params.companyCode), AuditEventModel.find({ companyCode: result.code }, undefined, { sort: { occurredAt: -1 }, limit: 20 })]); return res.json({ tenant: result, summary, audit }); } catch (error) { return res.status(404).json({ message: (error as Error).message, correlationId: (req as any).id }); } });
  router.get("/tenants/:companyCode/users", async (req, res) => { try { return res.json({ users: await service.listUsers(req.params.companyCode) }); } catch (error) { return res.status(404).json({ message: (error as Error).message, correlationId: (req as any).id }); } });
  router.get("/tenants/:companyCode/integrations", async (req, res) => {
    try {
      const companyCode = req.params.companyCode;
      await service.get(companyCode);
      const baseUrl = `${req.protocol}://${req.get("host")}`;
      return res.json(await integrationServices.getSettings(companyCode, baseUrl));
    } catch (error) {
      return res.status(404).json({ message: (error as Error).message, correlationId: (req as any).id });
    }
  });
  router.put("/tenants/:companyCode/integrations/lead-destinations", integrationMutation(tenantActions.updateIntegrationConfig, async (companyCode, input) =>
    integrationServices.saveLeadDestination(companyCode, { platform: input.platform, accountId: input.accountId, targetModule: input.targetModule })
  ));
  router.put("/tenants/:companyCode/integrations/heygen", integrationMutation(tenantActions.updateIntegrationConfig, async (companyCode, input) =>
    integrationServices.updateHeygen(companyCode, input.apiKey)
  ));
  router.delete("/tenants/:companyCode/integrations/heygen", integrationMutation(tenantActions.updateIntegrationConfig, async (companyCode) =>
    integrationServices.clearHeygen(companyCode)
  ));
  router.put("/tenants/:companyCode/integrations/telegram", integrationMutation(tenantActions.updateIntegrationConfig, async (companyCode, input) =>
    integrationServices.updateTelegram(companyCode, input)
  ));
  router.post("/tenants/:companyCode/integrations/telegram/test", integrationMutation(tenantActions.testIntegration, async (companyCode, input) =>
    integrationServices.testTelegram(companyCode, input)
  ));
  router.put("/tenants/:companyCode/integrations/sepay", integrationMutation(tenantActions.updateIntegrationConfig, async (companyCode, input, req) =>
    integrationServices.updateSepay(companyCode, input, `${req.protocol}://${req.get("host")}`)
  ));
  router.post("/tenants/:companyCode/integrations/page-chat/simulate", async (req, res) => {
    const { message, history, documentText, rule, pageId } = req.body || {};
    if (typeof message !== "string" || !message.trim() || message.length > 3000
      || !Array.isArray(history) || history.length > 40
      || history.some((turn: any) => !turn || !["customer", "bot"].includes(turn.role) || typeof turn.text !== "string" || turn.text.length > 3000)
      || (documentText !== undefined && (typeof documentText !== "string" || documentText.length > 30000))
      || (rule !== undefined && (typeof rule !== "string" || rule.length > 5000))
      || (pageId !== undefined && (typeof pageId !== "string" || pageId.length > 100))) {
      return res.status(400).json({ status: "error", message: "Dữ liệu hội thoại mô phỏng không hợp lệ." });
    }
    try {
      const companyCode = req.params.companyCode;
      await service.get(companyCode);
      const data = await integrationServices.simulatePageChat(companyCode, (req as any).user.id, { message: message.trim(), history, documentText, rule, pageId });
      return res.json({ status: "success", data });
    } catch (error) {
      const problem = error as Error & { statusCode?: number };
      const status = problem.statusCode && problem.statusCode >= 400 && problem.statusCode < 500 ? problem.statusCode : 502;
      return res.status(status).json({ status: "error", message: status === 502 ? "Không thể tạo phản hồi mô phỏng lúc này." : problem.message });
    }
  });
  router.post("/tenants/:companyCode/integrations/page-chat/simulate-real", integrationMutation(tenantActions.simulatePageChatTurn, async (companyCode, input, req) => {
    if (typeof input.message !== "string" || !input.message.trim() || input.message.length > 3000
      || typeof input.pageId !== "string" || !input.pageId.trim() || input.pageId.length > 100
      || typeof input.conversationKey !== "string" || !input.conversationKey.trim() || input.conversationKey.length > 100
      || typeof input.turnId !== "string" || !input.turnId.trim() || input.turnId.length > 100) {
      throw Object.assign(new Error("Dữ liệu lượt chat lưu thật không hợp lệ."), { statusCode: 400 });
    }
    return integrationServices.simulatePageChatReal(companyCode, req.user.id, {
      message: input.message, pageId: input.pageId, conversationKey: input.conversationKey, turnId: input.turnId,
    });
  }));
  router.patch("/tenants/:companyCode", mutation(tenantActions.update, async (input) => service.update(input.companyCode, input)));
  router.patch("/tenants/:companyCode/modules", mutation(tenantActions.updateModules, async (input) => {
    const tenant = await service.updateModules(input.companyCode, { enabledModules: input.enabledModules, businessType: input.businessType });
    await notifyCompanyModulesChanged(tenant.code, tenant.enabledModules || [], { clearModuleCache: clearCache, emitToCompany: emitCompany }, "tenant modules");
    return tenant;
  }));
  router.post("/tenants/:companyCode/lifecycle", mutation(tenantActions.lifecycle, async (input) => {
    const tenant = await service.transitionLifecycle(input.companyCode, input.lifecycleStatus);
    try {
      await emitCompany(tenant.code, "company_status_updated", { companyCode: tenant.code, lifecycleStatus: tenant.lifecycleStatus });
    } catch (error) {
      console.error(`[tenant lifecycle] Realtime delivery failed for ${tenant.code}:`, error);
    }
    return tenant;
  }));
  router.post("/tenants/:companyCode/deletion", mutation(tenantActions.scheduleDeletion, async (input) => service.scheduleDeletion(input.companyCode, input.reason)));
  router.delete("/tenants/:companyCode/deletion", mutation(tenantActions.cancelDeletion, async (input) => service.cancelDeletion(input.companyCode)));
  return router;
}
