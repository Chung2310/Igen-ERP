import {bulkStatus,previewBatch,queueBulk,startBulk,template} from "../modules/legal-reference/services/legal-bulk";
import { decideReview, reviewDetail, reviewList, ReviewError } from "../modules/legal-reference/services/legal-review";
import { getRequestContext } from "../middleware/request-context";
import { researchIndex } from "../modules/legal-reference/services/legal-research";
import { startDirectory, pauseDirectory, directoryStatus } from "../modules/legal-reference/services/legal-directory";
import { legalMetrics } from "../modules/legal-reference/services/legal-metrics";
import { getVectorStatus } from "../modules/legal-reference/services/legal-semantic";
import { InvalidSupplement, queueSupplement, startSupplementWorker, supplementPlan, supplementStatus, uploadSupplement } from "../modules/legal-reference/services/legal-supplement";
import { pauseSeed, seedStatus, startSeed, uploadPart, uploadPlan } from "../modules/legal-reference/services/legal-seed";
import { dailyStatus, toggleDaily, runDaily } from "../modules/legal-reference/services/legal-daily";
import { getBackfillStatus, startBackfill } from "../modules/legal-reference/services/apibox-backfill.service";
import { Router, raw } from "express";
import { getDeploymentEnv } from "../config/env";
import { requireAuth, requirePermission } from "../middleware/auth";
import { requirePrivilegedSession, requireRealSuperAdmin } from "../middleware/super-admin-auth";
import { createSuperAdminIgenCutUpdateRouter } from "./super-admin-igencut.router";
import { superAdminAuthService } from "../service/super-admin-auth.service";
import { createTenantRouter } from "./super-admin-tenant.router";
import { superAdminUserAccessRouter } from "./super-admin-user-access.router";
import { createActivityMonitorRouter } from "./super-admin-activity.router";
import { superAdminAiSubscriptionRouter } from "./super-admin-ai-subscription.router";
import { superAdminServicePlanRouter } from "./super-admin-service-plan.router";
import { createSuperAdminAssistantFeedbackRouter } from "./super-admin-assistant-feedback.router";
import { superAdminController } from "../controller/super-admin.controller";
import { superAdminAccountService } from "../service/super-admin-account.service";
import { validateRequest } from "../middleware/validation";
import { getSuperAdminRequestMetadata } from "../security/super-admin-request-context";
import {
  getAuditEventsSchema,
  getDashboardSummarySchema,
  revokeSessionSchema,
  startEnrollmentSchema,
  confirmEnrollmentSchema,
  verifyTotpSchema,
  verifyRecoverySchema,
  createSuperAdminSchema,
} from "../validation/super-admin.validation";

export const superAdminRouter = Router();
const cookie = { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "strict" as const, maxAge: 8 * 60 * 60_000 };

superAdminRouter.post(
  "/auth/enrollment/start",
  validateRequest(startEnrollmentSchema),
  async (req, res) => {
    try {
      return res.json(await superAdminAuthService.beginEnrollment(req.body.challengeId, getSuperAdminRequestMetadata(req)));
    } catch (e) {
      return res.status(401).json({ status: "error", message: (e as Error).message });
    }
  }
);

superAdminRouter.post(
  "/auth/enrollment/confirm",
  validateRequest(confirmEnrollmentSchema),
  async (req, res) => {
    try {
      const result = await superAdminAuthService.confirmEnrollment(req.body.challengeId, req.body.token, getSuperAdminRequestMetadata(req));
      res.cookie("refreshToken", result.refreshToken, cookie);
      return res.json(result);
    } catch (e) {
      return res.status(401).json({ status: "error", message: (e as Error).message });
    }
  }
);

superAdminRouter.post(
  "/auth/totp/verify",
  validateRequest(verifyTotpSchema),
  async (req, res) => {
    try {
      const result = await superAdminAuthService.completeTotpLogin(req.body.challengeId, req.body.token, getSuperAdminRequestMetadata(req));
      res.cookie("refreshToken", result.refreshToken, cookie);
      return res.json(result);
    } catch (e) {
      return res.status(401).json({ status: "error", message: (e as Error).message });
    }
  }
);

superAdminRouter.post(
  "/auth/recovery/verify",
  validateRequest(verifyRecoverySchema),
  async (req, res) => {
    try {
      const result = await superAdminAuthService.completeRecoveryLogin(req.body.challengeId, req.body.code, getSuperAdminRequestMetadata(req));
      res.cookie("refreshToken", result.refreshToken, cookie);
      return res.json(result);
    } catch (e) {
      return res.status(401).json({ status: "error", message: (e as Error).message });
    }
  }
);

superAdminRouter.use(requireAuth as any, requireRealSuperAdmin as any, requirePrivilegedSession as any, requirePermission("access:manage") as any);
superAdminRouter.use("/igencut-updates", createSuperAdminIgenCutUpdateRouter());
superAdminRouter.get("/environment", (_req, res) => res.json({ environment: getDeploymentEnv() }));
superAdminRouter.get("/admins", async (_req, res) => res.json({ admins: await superAdminAccountService.list() }));
superAdminRouter.post("/admins", validateRequest(createSuperAdminSchema), async (req: any, res) => {
  try {
    return res.status(201).json({ admin: await superAdminAccountService.create(req.body, req.user.id) });
  } catch (error: any) {
    const status = error.statusCode || (error.code === 11000 ? 409 : 500);
    return res.status(status).json({ status: "error", message: status === 409 ? "Email đã được sử dụng." : error.message || "Không thể tạo Super Admin." });
  }
});
superAdminRouter.use(createTenantRouter());
superAdminRouter.use(createActivityMonitorRouter());
superAdminRouter.use(superAdminAiSubscriptionRouter);
superAdminRouter.use(superAdminServicePlanRouter);
superAdminRouter.use("/assistant-feedback", createSuperAdminAssistantFeedbackRouter());
superAdminRouter.use("/", superAdminUserAccessRouter);
superAdminRouter.get("/auth/sessions", async (req: any, res) => res.json({ sessions: await superAdminAuthService.listSessions(req.user.id) }));

superAdminRouter.delete(
  "/auth/sessions/:sessionId",
  validateRequest(revokeSessionSchema),
  async (req, res) => res.json({ revoked: await superAdminAuthService.revokeSession(req.params.sessionId) })
);

superAdminRouter.post("/auth/logout", async (req: any, res) => {
  await superAdminAuthService.revokeSession(req.user.sessionId, "logout");
  res.clearCookie("refreshToken");
  return res.json({ status: "ok" });
});

superAdminRouter.get("/legal-library", async (_req, res) => {
  try {
    res.setHeader("Cache-Control", "no-store");
    const [directory, metrics, vector] = await Promise.all([
      directoryStatus().catch(() => undefined), legalMetrics().catch(() => undefined), getVectorStatus().catch(() => undefined)
    ]);
    res.json({ monitor: { directory, metrics, vector }, seed: await seedStatus(), daily: await dailyStatus(), audit: await researchIndex().then(i => i.report).catch(() => undefined) });
  } catch { return res.status(503).json({ message: "Không thể xử lý kho pháp luật. Vui lòng thử lại." }); }
});
function reviewFailure(res: import("express").Response, error: unknown) {
  if (error instanceof ReviewError) return res.status(400).json({message:error.message});
  if ((error as {code?:number})?.code === 11000)
    return res.status(409).json({message:"Nguồn hoặc văn bản này đã được công bố."});
  console.error("[LegalReview]", error instanceof Error ? error.name : "Error");
  return res.status(503).json({message:"Không thể xử lý yêu cầu rà soát. Hãy tải lại danh sách."});
}
superAdminRouter.get("/legal-library/bulk",async(req,res)=>{
 res.setHeader("Cache-Control","no-store");
 try{return res.json(req.query.batch?await previewBatch(String(req.query.batch)):req.query.template==="1"?await template(String(req.query.after||""),req.query.matched==="1"):await bulkStatus())}
 catch(error){return reviewFailure(res,error)}
});
superAdminRouter.post("/legal-library/bulk",async(req:any,res)=>{
 try{const id=await queueBulk(req.body,req.user.id);startBulk();return res.status(202).json({id})}
 catch(error){return reviewFailure(res,error)}
});
superAdminRouter.get("/legal-library/review", async (req,res)=>{
  res.setHeader("Cache-Control","no-store");
  try {
    return res.json(await reviewList(String(req.query.status || "review"),String(req.query.symbol || ""),String(req.query.after || ""),String(req.query.group || "")));
  } catch(error){ return reviewFailure(res,error); }
});
superAdminRouter.get("/legal-library/review/:id", async (req,res)=>{
  res.setHeader("Cache-Control","no-store");
  try { return res.json(await reviewDetail(String(req.params.id))); }
  catch(error){return reviewFailure(res,error);}
});
superAdminRouter.post("/legal-library/review/:id", async (req:any,res)=>{
  try { return res.json(await decideReview(String(req.params.id),req.body,req.user.id)); }
  catch(error){return reviewFailure(res,error);}
});

function supplementFailure(req: import("express").Request, error: unknown, message: string) {
  const { requestId } = getRequestContext(req);
  const code = (error as {code?: unknown} | null)?.code;
  console.error("[LegalSupplement]", {
    requestId, operation: req.method, error: error instanceof Error ? error.name : "Unknown",
    code: typeof code === "number" || (typeof code === "string" && /^[A-Z_0-9]{1,40}$/.test(code)) ? code : undefined,
  });
  return { message, correlationId: requestId };
}

superAdminRouter.get("/legal-library/supplement", async (req, res) => {
  try {
    res.setHeader("Cache-Control", "no-store");
    return res.json(await supplementPlan());
  } catch (error) { return res.status(503).json(supplementFailure(req, error, "Không đọc được tiến độ nhập bổ sung.")); }
});
superAdminRouter.get("/legal-library/supplement/status", async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  try { return res.json({ job: await supplementStatus() }); }
  catch (error) { return res.status(503).json(supplementFailure(req, error, "Không đọc được tiến độ nhập ngầm.")); }
});
superAdminRouter.post("/legal-library/supplement/import", async (req, res) => {
  try {
    const job = await queueSupplement(req.body?.hashes);
    if (job.status === "running") startSupplementWorker();
    return res.status(202).json({ job });
  } catch (error) {
    if (error instanceof InvalidSupplement) return res.status(400).json({ message: error.message });
    return res.status(503).json(supplementFailure(req, error, "Chưa xác nhận được việc nhập ngầm. Hãy tiếp tục với cùng tệp."));
  }
});
superAdminRouter.put("/legal-library/supplement/:hash/:total/:index", raw({ type: "application/octet-stream", limit: "900kb", inflate: false }), async (req, res) => {
  try {
    const { hash, total, index } = req.params;
    return res.json(await uploadSupplement(String(hash), Number(index), Number(total), req.body));
  } catch (error) {
    if (error instanceof InvalidSupplement) return res.status(400).json({ message: error.message });
    return res.status(503).json(supplementFailure(req, error, "Nhập bổ sung bị gián đoạn. Hãy tiếp tục với cùng tệp ZIP."));
  }
});
superAdminRouter.get("/legal-library/upload", async (_req, res) => {
  try {
    res.setHeader("Cache-Control", "no-store");
    res.json(await uploadPlan());
  } catch { return res.status(503).json({ message: "Không thể xử lý kho pháp luật. Vui lòng thử lại." }); }
});
superAdminRouter.put("/legal-library/upload/:index", raw({ type: "application/octet-stream", limit: "960kb", inflate: false }), async (req, res) => {
  try {
    if (!await uploadPart(Number(req.params.index), req.body)) return res.status(400).json({ message: "Gói dữ liệu không đúng bản 23/07/2026 hoặc đã bị hỏng." });
    return res.json({ ok: true });
  } catch { return res.status(503).json({ message: "Không thể xử lý kho pháp luật. Vui lòng thử lại." }); }
});
superAdminRouter.post("/legal-library/:action", async (req, res) => {
  try {
    switch (req.params.action) {
      case "reindex":
        if (!await startDirectory(true)) return res.status(409).json({ message: "Kho đang lập chỉ mục hoặc chưa có dữ liệu." });
        break;
      case "pause-index": await pauseDirectory(); break;
      case "pause": await pauseSeed(); break;
      case "import":
        if ((await uploadPlan()).length) return res.status(409).json({ message: "Chưa tải đủ dữ liệu." });
        await startSeed(true);
        break;
      case "daily":
        if (!await runDaily(true)) return res.status(409).json({ message: "Đã chạy hôm nay hoặc chưa thể sử dụng APIBox." });
        break;
      case "enable": case "disable": await toggleDaily(req.params.action === "enable"); break;
      default: return res.sendStatus(404);
    }
    return res.status(202).json({ ok: true });
  } catch { return res.status(503).json({ message: "Không thể xử lý kho pháp luật. Vui lòng thử lại." }); }
});

superAdminRouter.get("/legal-backfill", async (_req, res) => {
  try {
    res.setHeader("Cache-Control", "no-store");
    return res.json(await getBackfillStatus());
  } catch { return res.status(503).json({ message: "Không thể đọc tiến độ đồng bộ kho pháp luật." }); }
});
superAdminRouter.post("/legal-backfill", async (_req, res) => {
  try {
    const started = await startBackfill();
    return res.status(started ? 202 : 200).json(started || await getBackfillStatus());
  } catch { return res.status(503).json({ message: "Không thể khởi động đồng bộ kho pháp luật." }); }
});

// Dashboard & Audit endpoints
superAdminRouter.get(
  "/dashboard/summary",
  validateRequest(getDashboardSummarySchema),
  superAdminController.getDashboardSummary as any
);

superAdminRouter.get(
  "/audit/events",
  validateRequest(getAuditEventsSchema),
  superAdminController.getAuditEvents as any
);
