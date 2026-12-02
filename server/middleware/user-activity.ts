import { randomUUID } from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import { UserActivityEventModel, type IUserActivityEvent, type UserActivityCategory } from "../model/user-activity-event.model";

const bounded = (value: unknown, max: number) => typeof value === "string" && value.trim() ? value.trim().slice(0, max) : undefined;
const NOISY = [/\/health(?:\/|$)/, /\/users\/:(?:userId|id)\/activity$/, /\/super-admin\/activity(?:\/|$)/, /\/telegram-link/, /\/socket/, /\/heartbeat/];
const SENSITIVE_ACTIVITY_KEY = /(password|passcode|pin|secret|token|authorization|cookie|credential|api.?key|otp|recovery.?code|private.?key|signature|base64|face.?descriptor|embedding|ciphertext|salt|hash|bank|account.?number|card.?number|cvv|ssn|national.?id|passport|email|e.?mail|phone|mobile|address|birth|date.?of.?birth|\bdob\b|salary|wage|payroll|tax.?id|insurance|medical|diagnos)/i;

type ActivitySummaryBudget = { nodes: number; characters: number; seen: Set<object> };

function safeActivityString(value: string, budget: ActivitySummaryBudget) {
  const safe = value
    .replace(/\bBearer\s+\S+/gi, "Bearer [REDACTED]")
    .replace(/\b(?:sk-[A-Za-z0-9_-]{12,}|gh[pousr]_[A-Za-z0-9_]{20,})\b/g, "[REDACTED]")
    .replace(/([?&](?:access[_-]?token|refresh[_-]?token|token|secret|signature|api[_-]?key|password|code)=)[^&#\s]+/gi, "$1[REDACTED]")
    .replace(/(["']?(?:password|passcode|token|secret|api[_ -]?key|authorization|cookie|otp)["']?\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\s,;}\]]+)/gi, "$1[REDACTED]");
  const max = Math.min(400, budget.characters);
  const clipped = safe.slice(0, Math.max(0, max));
  budget.characters -= clipped.length;
  return clipped.length < safe.length ? `${clipped}…[rút gọn]` : clipped;
}

function summarizeActivityPayload(value: unknown, budget: ActivitySummaryBudget = { nodes: 120, characters: 12_000, seen: new Set() }, depth = 0, key = ""): unknown {
  if (SENSITIVE_ACTIVITY_KEY.test(key)) return "[REDACTED]";
  if (value === undefined) return undefined;
  if (budget.nodes <= 0 || budget.characters <= 0 || depth > 5) return "[rút gọn]";
  budget.nodes -= 1;
  if (value === null || typeof value === "boolean" || typeof value === "number") return value;
  if (typeof value === "string") return safeActivityString(value, budget);
  if (typeof value === "bigint") return String(value);
  if (typeof value !== "object") return String(value);
  if (value instanceof Date) return value.toISOString();
  if (Buffer.isBuffer(value)) return "[dữ liệu nhị phân đã ẩn]";
  if (value instanceof Error) return { name: value.name, message: safeActivityString(value.message, budget) };
  if (typeof (value as { toHexString?: unknown }).toHexString === "function") return String((value as { toHexString: () => string }).toHexString());
  if (typeof (value as { toJSON?: unknown }).toJSON === "function") {
    const serialized = (value as { toJSON: () => unknown }).toJSON();
    if (serialized !== value) return summarizeActivityPayload(serialized, budget, depth + 1, key);
  }
  if (budget.seen.has(value)) return "[tham chiếu vòng đã ẩn]";
  budget.seen.add(value);
  if (Array.isArray(value)) {
    const result = value.slice(0, 20).map((item) => summarizeActivityPayload(item, budget, depth + 1));
    if (value.length > 20) result.push(`[đã lược bỏ ${value.length - 20} mục]`);
    budget.seen.delete(value);
    return result;
  }
  const result: Record<string, unknown> = {};
  const keys = Object.keys(value as Record<string, unknown>);
  for (const childKey of keys.slice(0, 30)) {
    if (["__proto__", "prototype", "constructor"].includes(childKey)) continue;
    const childValue = (value as Record<string, unknown>)[childKey];
    const child = summarizeActivityPayload(childValue, budget, depth + 1, childKey);
    if (child !== undefined) result[childKey] = child;
    if (budget.nodes <= 0 || budget.characters <= 0) break;
  }
  if (keys.length > 30 || Object.keys(result).length < keys.length) result._truncated = true;
  budget.seen.delete(value);
  return result;
}

function safeActivitySummary(value: unknown) {
  try { return summarizeActivityPayload(value); }
  catch { return "[không thể tóm tắt dữ liệu]"; }
}

function requestInput(req: Request) {
  const body = req.body;
  const hasBody = body != null && (typeof body !== "object" || Buffer.isBuffer(body) || Object.keys(body).length > 0);
  const queryFields = Object.keys(req.query || {}).filter((field) => !SENSITIVE_ACTIVITY_KEY.test(field)).slice(0, 30);
  const input = {
    ...(hasBody ? { body } : {}),
    ...(queryFields.length ? { queryFields } : {}),
  };
  return Object.keys(input).length ? safeActivitySummary(input) : undefined;
}

const moduleName = (route: string) => {
  const entries: Array<[RegExp, string, string]> = [
    [/student|course|batch|exam|assignment/, "học viên", "student"], [/worker/, "lao động", "worker"],
    [/order/, "đơn hàng", "order"], [/product|inventory|warehouse|stock/, "kho và sản phẩm", "inventory"],
    [/payroll/, "tiền lương", "payroll"], [/timekeeping|attendance|shift/, "chấm công", "timekeeping"],
    [/user|role|permission/, "người dùng", "user"], [/chat|message/, "trò chuyện", "chat"],
    [/resource|file|drive/, "tài nguyên", "resource"], [/retail/, "bán lẻ", "retail"],
    [/finance|wallet|receivable/, "tài chính", "finance"], [/setting|config/, "cấu hình", "settings"],
    [/recruitment|candidate|job-posting/, "tuyển dụng", "recruitment"], [/project|kanban|task/, "dự án", "project"],
    [/leave|absence|day-off/, "nghỉ phép", "leave"], [/company|branch/, "doanh nghiệp và chi nhánh", "company"],
  ];
  return entries.find(([pattern]) => pattern.test(route.toLowerCase()))?.slice(1) as [string, string] | undefined || ["dữ liệu", "data"];
};

function deviceSummary(userAgent?: string) {
  if (!userAgent) return undefined;
  const browser = /Edg\//.test(userAgent) ? "Edge" : /Chrome\//.test(userAgent) ? "Chrome" : /Firefox\//.test(userAgent) ? "Firefox" : /Safari\//.test(userAgent) ? "Safari" : "Trình duyệt khác";
  const os = /Windows/.test(userAgent) ? "Windows" : /Android/.test(userAgent) ? "Android" : /iPhone|iPad/.test(userAgent) ? "iOS" : /Mac OS/.test(userAgent) ? "macOS" : "Thiết bị khác";
  return `${browser} trên ${os}`;
}

type RequestActivityEvent = Omit<IUserActivityEvent, "eventId" | "expiresAt" | "occurredAt" | "userId" | "branchId"> & { userId: string; branchId?: string };

export function buildUserActivityFromRequest(req: Request & { user?: any }, statusCode: number, durationMs?: number, responseBody?: unknown): RequestActivityEvent | null {
  const method = String(req.method || "").toUpperCase();
  const userId = req.user?.id || req.user?._id || req.user?.uid;
  if (!userId) return null;
  const routePath = typeof req.route?.path === "string" ? req.route.path : String(req.path || "");
  const route = `${req.baseUrl || ""}${routePath}`;
  if (!route || NOISY.some((pattern) => pattern.test(route))) return null;
  const input = requestInput(req);
  const payload = {
    ...(input !== undefined ? { input } : {}),
    ...(responseBody !== undefined ? { output: safeActivitySummary(responseBody) } : {}),
  };
  const authAction = /\/auth\/(login|logout)/i.exec(route)?.[1]?.toLowerCase();
  if (authAction) {
    const sourceIp = bounded(req.ip?.replace(/^::ffff:/, ""), 64);
    const userAgent = bounded(req.get?.("user-agent"), 512);
    return {
      userId: String(userId), companyCode: String(req.user?.companyCode || "SYSTEM"),
      actionType: `auth.${authAction}`, category: "authentication" as const,
      result: statusCode >= 400 ? "failure" as const : "success" as const, method, route,
      description: authAction === "logout" ? "Đăng xuất khỏi hệ thống" : statusCode >= 400 ? "Đăng nhập thất bại" : "Đăng nhập vào hệ thống",
      ...payload,
      statusCode,
      ...(sourceIp ? { sourceIp } : {}), ...(userAgent ? { userAgent, deviceSummary: deviceSummary(userAgent) } : {}),
      ...(durationMs != null ? { durationMs } : {}),
    };
  }
  const modelName = typeof req.params?.modelName === "string" && /^[a-z][a-z\d-]{0,79}$/i.test(req.params.modelName) ? req.params.modelName : "";
  const [label, moduleKey] = moduleName(modelName ? `${route}/${modelName}` : route);
  const isSearch = method === "GET" && Boolean(req.query && Object.keys(req.query).some((key) => /q|query|search|keyword/i.test(key)));
  const isExport = /export|download/i.test(route);
  const action = isSearch ? "search" : isExport ? "export" : method === "GET" ? "view" : method === "POST" ? "create" : method === "DELETE" ? "delete" : "update";
  const verbs: Record<string, string> = { search: "Tìm kiếm", export: "Tải xuống/Xuất", view: route.includes(":") ? "Xem chi tiết" : "Xem danh sách", create: "Tạo", update: "Cập nhật", delete: "Xóa" };
  const category: UserActivityCategory = isSearch ? "search" : method === "GET" ? "view" : /security|session|permission|role|2fa/i.test(route) ? "security" : /chat|message|notification/i.test(route) ? "communication" : /setting|config/i.test(route) ? "configuration" : "data";
  const sourceIp = bounded(req.ip?.replace(/^::ffff:/, ""), 64);
  const userAgent = bounded(req.get?.("user-agent"), 512);
  const correlationId = bounded(req.get?.("x-correlation-id"), 128);
  // Keep only known database IDs from path params; query values are omitted from the summary.
  const entityId = Object.entries(req.params || {}).find(([key, value]) => /^(id|userId|orderId|branchId|studentId|taskId|productId)$/.test(key) && /^[a-f\d]{24}$/i.test(String(value)))?.[1];
  return {
    userId: String(userId), companyCode: String(req.user?.companyCode || "SYSTEM"),
    ...(req.user?.branchId ? { branchId: String(req.user.branchId) } : {}),
    actionType: `${moduleKey}.${action}`, category, result: statusCode >= 400 ? "failure" as const : "success" as const,
    method, route, description: `${verbs[action]} ${label}${statusCode >= 400 ? " không thành công" : ""}`,
    ...payload,
    ...(sourceIp ? { sourceIp } : {}), ...(userAgent ? { userAgent, deviceSummary: deviceSummary(userAgent) } : {}),
    ...(correlationId ? { correlationId } : {}), ...(durationMs != null ? { durationMs } : {}),
    statusCode, ...(entityId ? { entityId: String(entityId) } : {}),
  };
}

export async function recordUserActivity(event: any) {
  try { await UserActivityEventModel.create({ ...event, occurredAt: event.occurredAt || new Date() } as any); }
  catch (error) { console.error("[user activity] Failed to record event:", error); }
}

type BatchWriter = ((event: any) => Promise<void>) & { flush: () => Promise<void> };
export function createActivityBatchWriter(
  insert: (events: any[]) => Promise<unknown>,
  options: { maxBatchSize?: number; flushIntervalMs?: number } = {},
): BatchWriter {
  const maxBatchSize = options.maxBatchSize || 100;
  const flushIntervalMs = options.flushIntervalMs || 500;
  let queue: any[] = [];
  let flushing: Promise<void> | null = null;
  const flush = async () => {
    if (flushing) return flushing;
    if (!queue.length) return;
    const batch = queue.splice(0, maxBatchSize);
    flushing = Promise.resolve(insert(batch)).then(() => undefined).catch((error) => {
      console.error("[user activity] Batch write failed:", error);
    }).finally(() => { flushing = null; });
    await flushing;
    if (queue.length >= maxBatchSize) await flush();
  };
  const timer = setInterval(() => { void flush(); }, flushIntervalMs);
  timer.unref?.();
  const writer = (async (event: any) => { queue.push(event); if (queue.length >= maxBatchSize) await flush(); }) as BatchWriter;
  writer.flush = flush;
  return writer;
}

const routineActivityWriter = createActivityBatchWriter((events) => UserActivityEventModel.insertMany(events));

export function flushUserActivityQueue() {
  return routineActivityWriter.flush();
}

export function userActivityMiddleware(writer: (event: any) => Promise<unknown> = routineActivityWriter) {
  return (req: Request & { user?: any }, res: Response, next: NextFunction) => {
    const startedAt = Date.now();
    let responseBody: unknown;
    let hasResponseBody = false;
    const originalJson = res.json.bind(res);
    const originalSend = res.send.bind(res);
    res.json = ((body: unknown) => {
      responseBody = body;
      hasResponseBody = true;
      return originalJson(body);
    }) as Response["json"];
    res.send = ((body: unknown) => {
      if (!hasResponseBody && body !== undefined && !Buffer.isBuffer(body)) {
        if (typeof body === "object") {
          responseBody = body;
          hasResponseBody = true;
        } else if (typeof body === "string" && String(res.getHeader("content-type") || "").includes("application/json")) {
          try { responseBody = JSON.parse(body); hasResponseBody = true; } catch { /* Keep non-JSON output out of activity logs. */ }
        }
      }
      return originalSend(body);
    }) as Response["send"];
    if (!req.headers["x-correlation-id"]) req.headers["x-correlation-id"] = randomUUID();
    res.on("finish", () => {
      const event = buildUserActivityFromRequest(req, res.statusCode, Date.now() - startedAt, hasResponseBody ? responseBody : undefined);
      if (event) {
        const selectedWriter = event.category === "authentication" || event.category === "security" ? recordUserActivity : writer;
        void selectedWriter(event).catch((error) => console.error("[user activity] Writer failed:", error));
      }
    });
    next();
  };
}
