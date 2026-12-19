import { prepareClone } from "../modules/quotation/clone";
import type { Quote } from "../modules/quotation/types";
import { config as quotationConfig } from "../modules/quotation/config";
import { acceptanceWithInfo, documentPatch, quotePatch } from "./quotation-edits";
import { createHash, randomUUID } from "node:crypto";
import type { AuthenticatedRequest } from "../middleware/auth";
import type { AssistantField, AssistantValue } from "../../src/shared/assistant-workflow";
import type { AssistantOperation } from "./catalog";
import type { AssistantRecord } from "./executor";
import { QUOTATION_OPERATIONS } from "./quotation-catalog";
import { AssistantError } from "./policy";
import { AssistantApiRejection } from "./api-rejection";
import { redactAssistantResult, validateStructuredField } from "./structured-data";

type Values = Record<string, AssistantValue>;
type Row = Record<string, any>;
type Lookup = (req: AuthenticatedRequest, id: string, search?: string, extra?: Values) => Promise<AssistantRecord[]>;
type Matches = (row: AssistantRecord, search: string) => boolean;
const idPattern = /^[a-f\d]{24}$/i;
// Give five-minute exports extra time for the final status poll and file download.
const QUOTATION_EXPORT_WAIT_MS = 5 * 60_000 + 30_000;
const normalize = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[đĐ]/g, "d").toLowerCase().replace(/\s+/g, " ").trim();
const operation = (id: string) => QUOTATION_OPERATIONS.find(op => op.id === `quotation.${id}`)!;
const version = (row: Row) => row.updatedAt || row.createdAt;
const snapshot = (row: Row) => createHash("sha256").update(JSON.stringify(row)).digest("hex");
export class QuotationUncertainExecutionError extends Error {}

function quotationApiPort(req: AuthenticatedRequest) {
  const socketPort = Number(req.socket?.localPort);
  if (Number.isInteger(socketPort) && socketPort > 0 && socketPort <= 65_535) return socketPort;
  // The assistant can be reached through a proxy or an adapter that omits
  // the Node socket's localPort. Match the port used by server.ts in that case.
  const configuredPort = process.env.PORT?.trim() ? Number(process.env.PORT) : 3000;
  if (Number.isInteger(configuredPort) && configuredPort > 0 && configuredPort <= 65_535) return configuredPort;
  throw new AssistantError("Không xác định được máy chủ nghiệp vụ.", 503);
}

function branch(req: AuthenticatedRequest, values: Values) {
  if (!req.user?.id || !req.user.companyCode || req.user.companyCode === "SYSTEM") throw new AssistantError("Cần tài khoản doanh nghiệp để sử dụng Báo giá.", 403);
  const selected = String(values.targetBranch || req.user.branchId || "");
  if (!idPattern.test(selected)) throw new AssistantError("Chọn chi nhánh Báo giá theo tên trước khi tiếp tục.");
  if (!["admin", "superadmin"].includes(req.user.role) && selected !== req.user.branchId) throw new AssistantError("Bạn chỉ được thao tác tại chi nhánh đã được gán.", 403);
  return selected;
}

async function refreshQuotationAccessToken(req: AuthenticatedRequest, url: URL) {
  const cookie = req.headers.cookie;
  if (!cookie) return false;
  try {
    const response = await fetch(new URL("/api/v1/auth/refresh-token", url.origin), {
      method: "POST",
      headers: { Cookie: cookie },
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) return false;
    const payload = await response.json() as { accessToken?: unknown; data?: { accessToken?: unknown } };
    const accessToken = payload.accessToken ?? payload.data?.accessToken;
    if (typeof accessToken !== "string" || !accessToken) return false;
    req.headers.authorization = `Bearer ${accessToken}`;
    return true;
  } catch {
    return false;
  }
}

async function request(req: AuthenticatedRequest, values: Values, path: string, method = "GET", body?: Row, extraHeaders: Record<string, string> = {}, mutating = method !== "GET", redirects = 0, authRetried = false): Promise<any> {
  const selected = branch(req, values);
  const port = quotationApiPort(req);
  const host = req.socket.localAddress === "::1" ? "[::1]" : "127.0.0.1";
  const url = new URL(`/api/v1/quotation${path}`, `http://${host}:${port}`);
  let response: Response;
  try {
    response = await fetch(url, { method, headers: { Authorization: req.headers.authorization || "", "Content-Type": "application/json", "x-branch-id": selected, ...extraHeaders },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(90_000), redirect: "manual" });
  } catch {
    if (mutating) throw new QuotationUncertainExecutionError("Chưa xác định được kết quả thao tác Báo giá. Kiểm tra hồ sơ hoặc tiến độ xuất file trước khi thử lại.");
    throw new AssistantError("Không kết nối được dữ liệu Báo giá. Vui lòng thử lại.", 503);
  }
  if ([301, 302, 303, 307, 308].includes(response.status) && method === "GET") {
    const next = new URL(response.headers.get("location") || "", url);
    const nextPath = next.pathname.replace(/^\/api\/v1\/quotation(?=\/)/, "");
    if (redirects >= 2 || next.origin !== url.origin || !/^\/(?:files\/[a-f\d]{24}\/download|quotes\/[a-f\d]{24}\/export)$/i.test(nextPath)) throw new AssistantError("Đường dẫn tải tài liệu Báo giá không hợp lệ.", 502);
    if (nextPath.endsWith("/export")) next.searchParams.set("background", "1");
    return request(req, values, nextPath + next.search, "GET", undefined, extraHeaders, mutating, redirects + 1, authRetried);
  }
  if (!response.ok) {
    let failure: unknown = { message: "Không thực hiện được thao tác Báo giá." };
    try { failure = await response.json(); } catch { /* Use a public fallback. */ }
    if (response.status === 401 && !authRetried && await refreshQuotationAccessToken(req, url)) {
      return request(req, values, path, method, body, extraHeaders, mutating, redirects, true);
    }
    if (mutating && response.status >= 500) throw new QuotationUncertainExecutionError("Máy chủ chưa xác nhận kết quả Báo giá. Kiểm tra hồ sơ trước khi thử lại.");
    throw new AssistantApiRejection(failure, response.status);
  }
  const contentType = response.headers.get("content-type") || "";
  if (!contentType.includes("json")) {
    const formats: Record<string, "xlsx" | "docx" | "pdf"> = { "application/pdf": "pdf", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx" };
    const format = formats[contentType.split(";")[0]];
    if (!format) throw new AssistantError("File này cần được mở tại màn hình Báo giá.", 422);
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.length > 20 * 1024 * 1024) throw new AssistantError("File lớn hơn 20 MB. Hãy tải từ màn hình Báo giá.", 422);
    const header = response.headers.get("content-disposition") || "";
    const matched = header.match(/filename\*=UTF-8''([^;]+)|filename="?([^";]+)"?/i);
    let filename = matched?.[1] || matched?.[2] || `tai-lieu.${format}`;
    try { filename = decodeURIComponent(filename); } catch { /* Plain filename. */ }
    filename = filename.replace(/[\\/\r\n]/g, "_").replace(/[a-f\d]{24}/gi, "tai-lieu").slice(0, 200);
    return { filename, status: "completed", __assistantQuotationFile: { bytes, format, fileName: filename, mimeType: contentType.split(";")[0] } };
  }
  try { return await response.json(); }
  catch {
    if (mutating) throw new QuotationUncertainExecutionError("Máy chủ đã nhận thao tác Báo giá nhưng chưa đọc được kết quả. Kiểm tra hồ sơ trước khi thử lại.");
    throw new AssistantError("Không đọc được phản hồi Báo giá.", 502);
  }
}

export async function readPendingQuotationFile(req: AuthenticatedRequest, targetBranch: string, jobId: string) {
  if (!idPattern.test(jobId)) return { status: "failed" as const };
  const values = { targetBranch };
  const response = await request(req, values, `/export-jobs/${jobId}?current=1`).catch(error => {
    if (error instanceof AssistantApiRejection && [403, 404, 410].includes(error.status)) return { status: "failed" };
    throw error;
  });
  const job = quotationRecord(response);
  if (job.status === "queued" || job.status === "running") return { status: "running" as const };
  if (job.status !== "completed" || !idPattern.test(String(job.fileId))) return { status: "failed" as const };
  const file = await request(req, values, `/files/${job.fileId}/download?current=1`).catch(error => {
    if (error instanceof AssistantApiRejection && [403, 404, 409, 410].includes(error.status)) return {};
    throw error;
  });
  return file.__assistantQuotationFile ? { status: "completed" as const, attachment: file.__assistantQuotationFile } : { status: "failed" as const };
}

async function createAssistantQuotationFile(req: AuthenticatedRequest, input: Values, operationId: string, record: Row, initialJob?: Row) {
  const sourceId = String(record?._id || record?.id || "");
  if (!idPattern.test(sourceId)) return { __assistantExportStatus: "failed", __assistantExportError: "Không xác định được hồ sơ vừa tạo để xuất file." };
  try {
    const customerQuote = operationId === "quotation.customer-quote.create" || operationId === "quotation.customer-quote.clone";
    const exportPath = ({
      "quotation.estimate.clone": `/quotes/${sourceId}/export?draft=1&background=1`,
      "quotation.estimate.direct": `/quotes/${sourceId}/export?draft=1&background=1`,
      "quotation.estimate.create": `/quotes/${sourceId}/export?draft=1&background=1`,
      "quotation.estimate.from-customer": `/quotes/${sourceId}/export?draft=1&background=1`,
      "quotation.budget.create": `/budget-plans/${sourceId}/export?background=1`,
      "quotation.contract.create": `/contracts/${sourceId}/file?background=1`,
      "quotation.contract.export": `/contracts/${sourceId}/file?background=1${input.templateId ? `&templateId=${encodeURIComponent(String(input.templateId))}` : ""}`,
      "quotation.acceptance.create": `/acceptance-records/${sourceId}/file?background=1`,
    } as Record<string, string>)[operationId];
    if (!customerQuote && !exportPath) return {};

    const requestJob = async (isRetry: boolean) => {
      if (customerQuote) {
        if (isRetry) return request(req, input, `/quotes/${sourceId}/export/retry`, "POST", {}, {}, false);
        const latest = await request(req, input, `/generated-export-files/latest?kind=customer_quote&sourceId=${sourceId}`);
        if (latest.file?.id && latest.job?.status === "completed") {
          const downloaded = await request(req, input, `/files/${latest.file.id}/download?current=1`);
          if (downloaded.__assistantQuotationFile) return { ...latest.job, fileId: latest.file.id, __assistantCachedFile: downloaded.__assistantQuotationFile };
        }
        if (!latest.job || latest.job.status === "failed") return request(req, input, `/quotes/${sourceId}/export/retry`, "POST", {}, {}, false);
        return latest.job;
      }
      return request(req, input, exportPath!, "GET", undefined, {}, false);
    };

    // A failed background export is safe to retry: it requeues the same document
    // job and never repeats the business record creation.
    for (let attempt = 0; attempt < 2; attempt++) {
      const job = !attempt && initialJob ? initialJob : await requestJob(attempt > 0);
      if (job.__assistantCachedFile) return { __assistantExportStatus: "completed", __assistantQuotationFile: job.__assistantCachedFile };
      const jobId = String(job?.jobId || job?.id || "");
      if (!idPattern.test(jobId)) return { __assistantExportStatus: "failed", __assistantExportError: "Chưa nhận được tác vụ tạo file hợp lệ." };
      let current = job;
      const deadline = Date.now() + (operationId.endsWith(".clone") ? 15_000 : QUOTATION_EXPORT_WAIT_MS);
      while (["queued", "running"].includes(String(current.status)) && Date.now() < deadline) {
        await new Promise(resolve => setTimeout(resolve, 1200));
        current = quotationRecord(await request(req, input, `/export-jobs/${jobId}?current=1`));
      }
      if (current.status === "completed" && idPattern.test(String(current.fileId || ""))) {
        const downloaded = await request(req, input, `/files/${current.fileId}/download?current=1`);
        if (downloaded.__assistantQuotationFile) return { __assistantExportStatus: "completed", __assistantQuotationFile: downloaded.__assistantQuotationFile };
        return { __assistantExportStatus: "failed", __assistantExportError: "File đã tạo nhưng không thể tải vào cuộc trò chuyện." };
      }
      if (current.stale) return { __assistantExportStatus: "failed", __assistantExportError: "Chứng từ đã thay đổi trong lúc tạo file. Hãy tải phiên bản mới nhất." };
      if (current.status === "failed" && attempt === 0) {
        await new Promise(resolve => setTimeout(resolve, 500));
        continue;
      }
      if (current.status === "failed") return { __assistantExportStatus: "failed", __assistantExportError: String(current.error || "Không tạo được file theo mẫu sau hai lần thử.").slice(0, 500) };
      return { __assistantExportStatus: "running", __assistantExportJobId: jobId };
    }
    return { __assistantExportStatus: "failed", __assistantExportError: "Không tạo được file theo mẫu sau hai lần thử." };
  } catch (error) {
    const needsLogin = error instanceof AssistantApiRejection && error.status === 401;
    return {
      __assistantExportStatus: "failed",
      ...(needsLogin ? { __assistantExportNeedsLogin: true } : {}),
      __assistantExportError: needsLogin
        ? "Phiên đăng nhập đã hết hạn. Đăng nhập lại rồi yêu cầu thử tạo lại file báo giá đã lưu."
        : error instanceof Error ? error.message : "Không tạo được file theo mẫu.",
    };
  }
}

export function quotationRecord(response: any): Row {
  if (response?.record) return acceptanceWithInfo(response.record, response.contract);
  return response?.item ?? response?.quote ?? response?.contract ?? response?.request ?? response?.settings ?? response?.job ?? response?.analysis ?? response;
}
function rowsOf(response: any): Row[] {
  if (Array.isArray(response)) return response;
  if (response && typeof response === "object" && (response._id || response.id || response.quoteNumber || response.contractNumber || response.acceptanceNumber
    || "validCount" in response || "missingProducts" in response || "missingFields" in response)) return [response];
  for (const key of ["items", "quotes", "contracts", "records", "requests", "plans", "templates", "files", "priceLists", "rows"]) if (Array.isArray(response?.[key])) return response[key];
  const row = quotationRecord(response);
  return row && typeof row === "object" && !Array.isArray(row) ? [row] : [];
}
export function projectQuotationRecords(op: AssistantOperation, response: any): AssistantRecord[] {
  return rowsOf(response).map(source => {
    const raw = source.acceptanceNumber ? acceptanceWithInfo(source)
      : response?.cloneReview ? { ...source, cloneReview: response.cloneReview } : source;
    const row = raw.input && raw.result ? { ...raw.input, ...raw.result, ...raw, total: raw.result.estimatedTotal ?? raw.result.total } : raw;
    const safe: AssistantRecord = {};
    for (const key of op.resultFields) if (row[key] !== undefined) safe[key] = redactAssistantResult(row[key]) as AssistantValue;
    const id = String(raw._id || raw.id || "");
    if (idPattern.test(id)) Object.defineProperty(safe, "id", { value: id, enumerable: false });
    const documentNumber = op.id.startsWith("quotation.contract.") ? raw.contractNumber
      : op.id.startsWith("quotation.acceptance.") ? raw.acceptanceNumber
      : raw.quoteNumber || raw.contractNumber || raw.acceptanceNumber;
    const label = documentNumber || raw.sku || raw.originalFilename || raw.name || raw.customerName || raw.input?.description || raw.requestText || raw.filename || "Chứng từ";
    const secondary = op.id === "quotation.template.list" && raw.name && raw.name !== label ? raw.name
      : raw.sku && raw.name && label === raw.sku
      ? raw.name
      : raw.customerName && raw.customerName !== label
        ? raw.customerName
        : "";
    Object.defineProperty(safe, "displayName", { value: [label, secondary].filter(Boolean).join(" · "), enumerable: false });
    Object.defineProperty(safe, "__assistantQuotationRecord", { value: raw, enumerable: false });
    return safe;
  });
}

function isCatalogItemCurrent(raw: Row | undefined) {
  if (!raw || raw.deletedAt || raw.active === false) return false;
  const today = new Date().toISOString().slice(0, 10);
  if (typeof raw.effectiveFrom === "string" && raw.effectiveFrom.trim() && raw.effectiveFrom > today) return false;
  if (typeof raw.effectiveTo === "string" && raw.effectiveTo.trim() && raw.effectiveTo < today) return false;
  return true;
}

export async function lookupQuotationRecords(req: AuthenticatedRequest, op: AssistantOperation, search: string, extra: Values = {}): Promise<AssistantRecord[]> {
  const values: Values = { ...extra, targetBranch: extra.targetBranch || req.user?.branchId || "" };
  let response: any;
  const entity = op.id.split(".")[1];
  const reviewQuery = entity === "quote" && values.clonePreview ? "?clonePreview=1" : "";
  const detailPath = ({ quote: "quotes", contract: "contracts", acceptance: "acceptance-records" } as Record<string, string>)[entity];
  if (idPattern.test(search) && detailPath) {
    try { response = await request(req, values, `/${detailPath}/${search}${reviewQuery}`); }
    catch (error) { if (error instanceof AssistantError && [403, 404].includes(error.status)) return []; throw error; }
  } else if (entity === "template") {
    const templates: Row[] = [];
    for (const category of values.category ? [String(values.category)] : ["quote", "estimate", "contract", "acceptance", "settlement"]) {
      let cursor = "";
      for (let page = 0; page < 30; page++) {
        const result = await request(req, values, `/quote-templates?category=${category}${cursor ? `&cursor=${cursor}` : ""}`);
        templates.push(...result.templates); if (!result.nextCursor) break; cursor = result.nextCursor;
      }
    }
    response = { templates: templates.filter((row, index, all) => all.findIndex(other => String(other._id || other.id) === String(row._id || row.id)) === index) };
  } else if (entity === "quote" && !values.kind) {
    const responses = await Promise.all([request(req, values, "/quotes?kind=customer"), request(req, values, "/quotes?kind=estimate")]);
    response = { quotes: responses.flatMap(result => result.quotes) };
  } else {
    const listValues: Values = { ...values };
    if (reviewQuery && search) listValues.search = search.split(" · ")[0];
    if (entity === "catalog") { listValues.includeDeleted = "all"; if (!idPattern.test(search)) listValues.q = search.split(" · ")[0]; }
    response = await callQuotationOperation(req, op, listValues);
  }
  const selected = projectQuotationRecords(op, response).filter(row => {
    const raw = row.__assistantQuotationRecord as unknown as Row;
    if (values.kind && (values.kind === "estimate" ? raw.kind === "customer" : raw.kind !== values.kind)) return false;
    if (values.status && raw.status !== values.status) return false;
    if (values.category && !(raw.category === values.category || (!raw.category && values.category === "quote") || (values.category === "acceptance" && raw.category === "settlement"))) return false;
    return !search || row.id === search || normalize(String(row.displayName)).includes(normalize(search)) || op.resultFields.some(k => typeof row[k] === "string" && normalize(String(row[k])).includes(normalize(search)));
  });
  // Confirmation must compare the same detail representation before and after selection by name.
  if (search && detailPath && !idPattern.test(search)) return (await Promise.all(selected.slice(0, 20).map(async row =>
    projectQuotationRecords(op, await request(req, values, `/${detailPath}/${row.id}${reviewQuery}`))))).flat();
  return selected;
}

function pathFor(op: AssistantOperation, values: Values) {
  return op.path.slice("/quotation".length).replace(/:id\b/g, () => {
    if (!idPattern.test(String(values.path_id || ""))) throw new AssistantError("Chọn đúng một hồ sơ Báo giá theo tên hoặc mã hiển thị.");
    return encodeURIComponent(String(values.path_id));
  });
}
function privateRecord(values: Values): Row | undefined {
  try { return JSON.parse(String(values.__assistantQuotationRecord || "")); } catch { return undefined; }
}
function patchBody(op: AssistantOperation, existing: Row, changes: Row, values: Values) {
  if (op.id === "quotation.quote.update") return quotePatch(existing, changes, JSON.parse(String(values.__assistantQuotationCatalogVersions || "{}")));
  return documentPatch(existing, changes, op.fields.filter(field => field.source === "body").map(field => field.apiKey || field.key));
}

const editableDocuments = new Set(["quotation.quote.update", "quotation.contract.update", "quotation.acceptance.update"]);

export async function callQuotationOperation(req: AuthenticatedRequest, op: AssistantOperation, input: Values, requestId?: string): Promise<any> {
  branch(req, input);
  if (op.id === "quotation.quote.list" && !input.kind) {
    const results = await Promise.all(["customer", "estimate"].map(kind => callQuotationOperation(req, op, { ...input, kind })));
    return { quotes: results.flatMap(result => result.quotes) };
  }
  if (op.id === "quotation.template.list" && !input.category) {
    const results = await Promise.all(["quote", "estimate", "contract", "acceptance", "settlement"].map(category => callQuotationOperation(req, op, { ...input, category })));
    const templates = results.flatMap(result => result.templates);
    return { templates: templates.filter((row: Row, index: number) => templates.findIndex((other: Row) => String(other._id || other.id) === String(row._id || row.id)) === index) };
  }
  let path = pathFor(op, input);
  const query = new URLSearchParams();
  for (const field of op.fields.filter(f => f.source === "query" && f.key !== "targetBranch")) if (input[field.key] !== undefined && String(input[field.key]).trim()) query.set(field.apiKey || field.key, field.type === "boolean" ? input[field.key] ? "1" : "0" : String(input[field.key]));
  if (op.id === "quotation.quote.export" && input.excel === true && !input.templateId) query.set("templateId", "none");
  if (op.id === "quotation.catalog.list" && input.includeDeleted === "all") query.set("includeDeleted", "all");
  if (/^quotation\.(?:quote\.export|budget\.export|contract\.export|acceptance\.(?:export|settlement))$/.test(op.id)) query.set("background", "1");
  if (op.id === "quotation.quote.list" && input.search) query.set("page", String(input.page || 1));
  if (query.size) path += `?${query}`;
  let body: Row = {};
  for (const field of op.fields.filter(f => f.source === "body")) if (input[field.key] !== undefined) body[field.apiKey || field.key] = field.type === "json" ? JSON.parse(validateStructuredField(field, input[field.key])) : input[field.key];
  Object.assign(body, op.fixedBodyValues || {});
  const existing = privateRecord(input);
  if (existing && editableDocuments.has(op.id)) body = patchBody(op, existing, body, input);
  if (op.id === "quotation.quote.export" && existing?.kind === "customer") {
    if (input.templateId && input.templateId !== existing.template?.id) throw new AssistantError("Báo giá khách dùng mẫu đã chọn lúc tạo. Hãy tải file đã lưu hoặc chỉnh mẫu tại màn hình Báo giá.");
    const exportResult = await createAssistantQuotationFile(req, input, "quotation.customer-quote.create", existing);
    if (exportResult.__assistantQuotationFile) {
      if (input.excel === true && exportResult.__assistantQuotationFile.format !== "xlsx") throw new AssistantError("File báo giá khách đang dùng mẫu Word/PDF. Hãy chọn mẫu Excel tại màn hình Báo giá để tạo đúng định dạng.");
      return exportResult;
    }
    if (exportResult.__assistantExportStatus === "running") return exportResult;
    const exportError = "__assistantExportError" in exportResult ? exportResult.__assistantExportError : undefined;
    throw new AssistantError(String(exportError || "Chưa tạo được file báo giá khách."));
  }
  if (op.id === "quotation.quote.pdf" && existing?.kind !== "customer" && !String(existing?.template?.originalFilename || "").toLowerCase().endsWith(".pdf")) throw new AssistantError("Dự toán cần dùng mẫu PDF để xuất PDF. Hãy chọn mẫu PDF tại màn hình Báo giá, hoặc xuất file theo mẫu hiện tại.");
  const headers: Record<string, string> = {};
  if (!op.readOnly) {
    const seed = requestId || randomUUID();
    const key = createHash("sha256").update(`${req.user!.companyCode}|${branch(req, input)}|${req.user!.id}|${op.id}|${seed}`).digest("hex");
    headers["Idempotency-Key"] = key;
    body.idempotencyKey = key;
    if (op.fields.some(f => f.source === "path")) {
      if (!existing || !input.__assistantQuotationSnapshot) throw new AssistantError("Cần tra cứu hồ sơ và xác nhận thông tin hiện tại trước khi thực hiện.", 409);
      if (version(existing)) headers["If-Unmodified-Since"] = new Date(version(existing)).toISOString();
    }
  }
  if (op.id === "quotation.catalog.import") {
    const preview = await request(req, input, "/catalog/import/preview", "POST", { rows: body.rows }, {}, false);
    if (preview.invalidCount || preview.errors?.length) throw new AssistantError(`Bảng giá còn lỗi: ${(preview.errors || []).join(" ")}`);
    body.rows = preview.rows; body.confirmed = true;
  }
  if (op.id === "quotation.catalog.bulk") {
    const preview = JSON.parse(String(input.__assistantQuotationBulk || "null"));
    if (!preview?.previewHash || !Array.isArray(preview.selection)) throw new AssistantError("Cần xem trước từng sản phẩm và xác nhận trước khi cập nhật hàng loạt.", 409);
    body.selection = preview.selection; body.previewHash = preview.previewHash;
  }
  if (["quotation.customer-quote.create", "quotation.estimate.direct"].includes(op.id) && !body.items) {
    const suggested = JSON.parse(String(input.__assistantQuotationSuggested || "null"));
    if (!suggested || (!Array.isArray(suggested.items) && !Array.isArray(suggested.missingProducts))) throw new AssistantError("Cần chọn sản phẩm hoặc xem trước gợi ý AI trước khi lập báo giá.", 409);
    body.items = suggested.items || [];
    if (suggested.missingProducts?.length) body.missingProducts = suggested.missingProducts;
  }
  if (["quotation.customer-quote.create", "quotation.estimate.direct", "quotation.estimate.create"].includes(op.id) && Array.isArray(body.items)) {
    if (op.id === "quotation.customer-quote.create" && body.items.some((item: Row) => item.externalName)) {
      body.missingProducts = body.items.filter((item: Row) => item.externalName).map((item: Row) => item.externalName);
      body.items = body.items.filter((item: Row) => !item.externalName);
    }
    const catalogVersions = JSON.parse(String(input.__assistantQuotationCatalogVersions || "{}"));
    body.items = body.items.map((item: Row) => ({ ...item, ...(item.catalogUpdatedAt ? {} : catalogVersions[item.catalogItemId] ? { catalogUpdatedAt: catalogVersions[item.catalogItemId] } : {}) }));
  }
  if (["quotation.catalog.update", "quotation.catalog.duplicate"].includes(op.id)) {
    const changes = { ...body }; for (const f of operation("catalog.create").fields.filter(f => f.source === "body")) if (existing?.[f.key] !== undefined) body[f.key] = existing[f.key];
    Object.assign(body, changes);
    if (op.id.endsWith("duplicate")) { body.active = input.active === undefined ? false : input.active; body.sourceUpdatedAt = new Date(version(existing!)).toISOString(); }
  }
  if (["quotation.contract.create", "quotation.acceptance.create"].includes(op.id)) {
    for (const field of op.fields.filter(f => f.source === "body" && !f.required && !f.reference && f.type !== "json")) if (body[field.key] === undefined) body[field.key] = field.type === "number" ? null : "";
  }
  if (op.id === "quotation.settings.update") for (const field of op.fields.filter(f => f.source === "body")) if (body[field.key] === undefined && existing?.[field.key] !== undefined) body[field.key] = existing[field.key];
  if (op.id === "quotation.contract.export" && existing) {
    return createAssistantQuotationFile(req, input, op.id, existing);
  }
  if (op.id.endsWith(".clone") || (op.id === "quotation.quote.update" && existing?.clonedFromId)) {
    // The assistant starts the export separately so it can deliver the result to this conversation.
    body.deferExport = true;
    if (op.id.endsWith(".clone")) {
      delete body.latestForCustomer;
      body.priceVersion = existing?.cloneReview?.version;
    }
  }
  if (op.id === "quotation.quote.export-retry" && existing?.kind !== "customer" && existing) {
    const exported = await createAssistantQuotationFile(req, input, "quotation.estimate.clone", existing);
    return { status: exported.__assistantExportStatus, ...exported };
  }
  if (input.__assistantDeferExport === true && op.id === "quotation.customer-quote.create") body.deferExport = true;
  const response = await request(req, input, path, op.method, op.method === "GET" || op.method === "DELETE" ? undefined : body, headers, !op.readOnly);
  if (op.id === "quotation.quote.pdf" && response.__assistantQuotationFile && response.__assistantQuotationFile.format !== "pdf") throw new AssistantError("File đã lưu đang dùng mẫu Word/Excel. Hãy chọn mẫu PDF tại màn hình Báo giá để tải đúng định dạng.");
  // Expose created identity to the shared completion hook; public rendering uses approved fields only.
  const result = quotationRecord(response);
  if (input.__assistantDeferExport === true) return result;
  if (op.id === "quotation.quote.export-retry" && existing) {
    const exported = await createAssistantQuotationFile(req, input, "quotation.customer-quote.clone", existing, result);
    return { ...result, status: exported.__assistantExportStatus || result.status, ...exported };
  }
  if (op.id === "quotation.quote.update" && result.clonedFromId) {
    const action = result.kind === "customer" ? "quotation.customer-quote.clone" : "quotation.estimate.clone";
    return { ...result, ...await createAssistantQuotationFile(req, input, action, result) };
  }
  if (["quotation.customer-quote.create", "quotation.customer-quote.clone", "quotation.estimate.clone", "quotation.estimate.direct", "quotation.estimate.create", "quotation.estimate.from-customer", "quotation.budget.create", "quotation.contract.create", "quotation.acceptance.create"].includes(op.id)) {
    return { ...result, ...await createAssistantQuotationFile(req, input, op.id, result) };
  }
  return result;
}

export async function resolveQuotationReferences(req: AuthenticatedRequest, op: AssistantOperation, input: Values, lookup: Lookup, matches: Matches) {
  const values = { ...input };
  const estimateLines: import("../../src/shared/assistant-workflow").EstimatePreviewLine[] = [];
  const direct = op.id === "quotation.estimate.direct";
  const previewProducts = direct || op.id === "quotation.customer-quote.create";
  const labels: Record<string, string> = {};
  const errors: string[] = [];
  const unresolvedReferenceErrors: Record<string, string> = {};
  const confirmationDetails: Record<string, Array<{ label: string; value: string }>> = {};
  const fail = (key: string, message: string) => { errors.push(message); unresolvedReferenceErrors[key] = message; };
  const pin = (key: string, raw: Row) => {
    const snapshots = JSON.parse(String(values.__assistantQuotationReferences || "{}"));
    const current = snapshot(raw);
    if (snapshots[key] && snapshots[key] !== current) throw new AssistantError("Hồ sơ Báo giá đã thay đổi sau bản xem trước. Gửi lại yêu cầu để kiểm tra và xác nhận lại.", 409);
    snapshots[key] = current; values.__assistantQuotationReferences = JSON.stringify(snapshots);
  };
  if (req.user?.branchId && (!values.targetBranch || values.targetBranch === req.user.branchId)) { values.targetBranch = req.user.branchId; labels.targetBranch = "Chi nhánh của bạn"; }
  else if (values.targetBranch) {
    const selected = (await lookup(req, "branch.list", String(values.targetBranch))).filter(row => row.id === values.targetBranch || matches(row, String(values.targetBranch)));
    if (selected.length === 1) { values.targetBranch = String(selected[0].id); labels.targetBranch = String(selected[0].name); }
    else fail("targetBranch", "Chọn đúng một chi nhánh Báo giá theo tên.");
  }
  const candidates = async (field: AssistantField, search: string) => lookup(req, field.reference!, search, { targetBranch: values.targetBranch, ...field.referenceContext,
    ...(op.id === "quotation.quote.export" && field.key === "templateId" && privateRecord(values)?.kind === "customer" ? { category: "quote" } : {}) });
  const resolve = async (field: AssistantField, key: string, search: string) => {
    let selected = (await candidates(field, search)).filter(row => row.id === search || normalize(String(row.displayName)) === normalize(search) || matches(row, search));
    if (selected.length > 1 && key === "path_id" && op.id.endsWith(".clone") && values.latestForCustomer === true) {
      const records = selected.map(row => ({ row, data: row.__assistantQuotationRecord as unknown as Row }));
      const exact = records.filter(({ data }) => normalize(String(data.customerName)) === normalize(search));
      const candidates = exact.length ? exact : records;
      const newest = Math.max(...candidates.map(({ data }) => Date.parse(data.createdAt)));
      if (Number.isFinite(newest) && new Set(candidates.map(({ data }) => normalize(String(data.customerName)))).size === 1) {
        selected = candidates.filter(({ data }) => Date.parse(data.createdAt) === newest).map(({ row }) => row);
      }
    }
    if (selected.length > 1 && field.reference === "quotation.catalog.list" && op.id !== "quotation.catalog.restore") {
      const currentOnly = selected.filter(row => isCatalogItemCurrent(row.__assistantQuotationRecord as unknown as Row));
      if (currentOnly.length === 1) selected = currentOnly;
    }
    if (selected.length !== 1) { fail(key, `${field.label}: ${selected.length ? "có nhiều kết quả trùng khớp, hãy chọn đúng hồ sơ" : "không tìm thấy trong chi nhánh được chọn"}.`); return; }
    const row = selected[0], raw = row.__assistantQuotationRecord as unknown as Row;
    if (!op.readOnly && raw) pin(key, raw);
    return { row, raw };
  };
  if (values.targetBranch && !unresolvedReferenceErrors.targetBranch) {
    branch(req, values);
    for (const field of op.fields.filter(f => f.reference && f.key !== "targetBranch")) {
      if (!values[field.key]) continue;
      const found = await resolve(field, field.key, String(values[field.key]));
      if (!found) continue;
      if (op.id === "quotation.estimate.create" && field.key === "requestId" && !found.raw.analyzedAt) {
        fail(field.key, "Yêu cầu này chưa được phân tích bằng AI. Hãy phân tích yêu cầu trước khi lập dự toán.");
        continue;
      }
      values[field.key] = String(found.row.id); labels[field.key] = String(found.row.displayName);
      if (op.id === "quotation.contract.sign" && field.key === "path_id" && !values.signedDate && typeof found.raw.signedDate === "string") {
        values.signedDate = found.raw.signedDate;
      }
      if (op.id === "quotation.contract.create" && field.key === "quoteId") {
        const details = Object.entries(found.raw.additionalInformation || {});
        for (const contact of op.fields.filter(candidate => candidate.key.startsWith("customer"))) {
          if (values[contact.key] !== undefined) continue;
          const matching = details.filter(([label]) => normalize(label) === normalize(contact.label));
          const inherited = found.raw[contact.key] || (matching.length === 1 ? matching[0][1] : undefined);
          if (typeof inherited === "string" && inherited.trim()) values[contact.key] = inherited.trim();
        }
      }
      if (field.source === "path" && op.id.endsWith(".clone")) {
        const review = found.raw.cloneReview;
        const source = found.raw as Quote;
        const customer = op.id === "quotation.customer-quote.clone";
        let planned: ReturnType<typeof prepareClone>;
        let editKey = "productEdits";
        try {
          const options: Parameters<typeof prepareClone>[1] = {};
          for (const key of ["keepProducts", "removeProducts", "productEdits"] as const) {
            if (values[key] === undefined) continue;
            editKey = key;
            options[key] = JSON.parse(validateStructuredField(op.fields.find(item => item.key === key)!, values[key]!));
          }
          planned = prepareClone(source, {
            ...options,
            useCurrentPrices: values.useCurrentPrices === true, copyNotes: values.copyNotes === true,
            quantityMultiplier: values.quantityMultiplier as number | undefined, discountPercent: values.discountPercent as number | undefined,
            shippingFee: values.shippingFee as number | undefined, keepShippingFee: values.keepShippingFee === true,
          }, review?.changes || []);
        } catch (error) {
          fail(editKey, error instanceof Error ? error.message : "Hãy kiểm tra lại sản phẩm cần nhân bản.");
          continue;
        }
        const productNames = planned.lines.map(line => {
          const quantity = customer ? "" : ` × ${line.quantity} ${line.unit}`;
          const price = line.priceUnavailable ? "thiếu giá" : `${line.unitPrice.toLocaleString("vi-VN")} ${line.currency || source.currency || ""}`;
          const note = line.attributes?.["Ghi chú"];
          return `${line.name}${quantity} · ${price}${note ? " · " + note : ""}`;
        });
        const details = [{ label: "Sản phẩm nhân bản", value: [...productNames, ...planned.missingProducts].join("; ") }];
        if (planned.removedPrivateText) details.push({ label: "Thông tin riêng", value: "Đã loại nội dung sản phẩm có thông tin liên hệ của khách gốc." });
        if (review?.canReadPrices === false) {
          if (values.useCurrentPrices) throw new AssistantError("Bạn chưa có quyền xem bảng giá để cập nhật đơn giá.");
          details.push({ label: "Bảng giá", value: "Bạn chưa có quyền đối chiếu đơn giá hiện hành." });
        }
        if (!customer && (source.shippingFee ?? 0) > 0 && values.shippingFee === undefined && !values.keepShippingFee)
          fail("shippingFee", `Phí vận chuyển cũ là ${source.shippingFee!.toLocaleString("vi-VN")} ${source.currency}. Hãy nhập phí mới, nhập 0 để miễn phí hoặc nói giữ phí cũ.`);
        if (review?.canReadPrices !== false && review?.changes?.length) details.push({ label: "Đối chiếu bảng giá", value: review.changes.map((item: Row) =>
          `${item.name} — ${item.oldPrice.toLocaleString("vi-VN")} → ${item.price == null ? "không có giá phù hợp, giữ giá cũ" : item.price.toLocaleString("vi-VN") + " " + item.currency}`).join("; ") });
        if (source.lines.some(line => line.attributes?.["Ghi chú"])) details.push({ label: "Ghi chú sản phẩm",
          value: values.copyNotes ? "Ghi chú có thể chứa thông tin khách cũ. Hãy kiểm tra trước khi xác nhận." : "Chỉ sao chép khi bạn yêu cầu giữ ghi chú." });
        if (review?.templateMissing && found.raw.kind === "customer" && !values.templateId) fail("templateId", "Mẫu báo giá gốc không khả dụng. Hãy chọn mẫu thay thế.");
        if (review?.templateMissing && !values.templateId) details.push({ label: "Mẫu gốc không khả dụng", value: found.raw.kind === "customer"
          ? "Chưa thể tạo file báo giá với mẫu này." : "File dự toán sẽ dùng mẫu Excel mặc định." });
        confirmationDetails[field.key] = details;
      }
      if (field.source === "path") { values.__assistantQuotationRecord = JSON.stringify(found.raw); values.__assistantQuotationSnapshot = snapshot(found.raw); }
      if (op.id === "quotation.acceptance.create" && field.key === "contractId") {
        values.__assistantQuotationAcceptanceContract = JSON.stringify(found.raw);
      }
    }
    const catalogVersions: Record<string, string> = JSON.parse(String(values.__assistantQuotationCatalogVersions || "{}"));
    for (const field of op.fields.filter(f => f.type === "json" && f.structure?.type === "array" && f.structure.items?.keys?.catalogItemId?.reference)) {
      if (typeof values[field.key] !== "string") continue;
      let items: Row[]; try { items = JSON.parse(String(values[field.key])); } catch { continue; }
      if (!Array.isArray(items)) continue;
      const itemLabels: string[] = [];
      const deduplicatedItems: Row[] = [];
      const seenCatalogIds = new Set<string>();
      const currencies = new Set<string>();
      for (const [index, item] of items.entries()) {
        if (!direct && previewProducts && item?.externalName) {
          if (item.catalogItemId || item.unitPrice !== undefined || !item.externalName.trim()) {
            fail(field.key, "Sản phẩm chưa có trong bảng giá chỉ cần tên."); continue;
          }
          estimateLines.push({ external: true, name: item.externalName, unit: "", quantity: 1 });
          itemLabels.push(item.externalName);
          deduplicatedItems.push(item);
          continue;
        }
        if (direct && item?.externalName) {
          if (item.catalogItemId || !item.unit?.trim()) {
            fail(field.key, "Hàng ngoài bảng giá cần tên và đơn vị tính riêng."); continue;
          }
          if (estimateLines.some(line => line.external && normalize(line.name) === normalize(item.externalName))) {
            fail(field.key, "Hàng ngoài bảng giá bị trùng. Hãy gộp số lượng."); continue;
          }
          item.quantity ??= 1;
          estimateLines.push({ external: true, name: item.externalName, unit: item.unit, quantity: item.quantity, unitPrice: item.unitPrice, note: item.note });
          itemLabels.push(item.externalName + " × " + item.quantity + " " + item.unit);
          deduplicatedItems.push(item);
          continue;
        }
        if (!item || typeof item.catalogItemId !== "string" || !item.catalogItemId.trim()) {
          if (previewProducts) fail(field.key, "Hãy nêu tên sản phẩm hoặc mã hàng cho từng dòng.");
          continue;
        }
        const reference: AssistantField = { key: field.key, label: `Sản phẩm dòng ${index + 1}`, type: "reference", reference: "quotation.catalog.list" };
        const found = await resolve(reference, `${field.key}.${index}`, item.catalogItemId);
        if (!found) {
          unresolvedReferenceErrors[field.key] = unresolvedReferenceErrors[`${field.key}.${index}`];
          continue;
        }
        if (!isCatalogItemCurrent(found.raw)) { fail(field.key, `Sản phẩm ${found.raw.sku} không còn áp dụng.`); continue; }
        const resolvedId = String(found.row.id);
        if (seenCatalogIds.has(resolvedId)) {
          if (op.id === "quotation.estimate.direct") fail(field.key, "Sản phẩm trùng trong dự toán. Hãy gộp số lượng thành một dòng cho mỗi sản phẩm.");
          continue;
        }
        if (field.key === "additions" && privateRecord(values)?.currency && found.raw.currency !== privateRecord(values)?.currency) {
          fail(field.key, "Sản phẩm cần cùng tiền tệ với chứng từ."); continue;
        }
        if (op.id === "quotation.estimate.direct" && item.unit && normalize(item.unit) !== normalize(found.raw.unit)) { fail(field.key, `Đơn vị của ${found.raw.sku} phải là ${found.raw.unit}.`); continue; }
        seenCatalogIds.add(resolvedId);
        if (found.raw.currency) currencies.add(String(found.raw.currency));
        const amount = item.quantity == null || op.id === "quotation.customer-quote.create" || (field.key === "additions" && privateRecord(values)?.kind === "customer") ? "" : ` × ${item.quantity} ${found.raw.unit}`;
        item.catalogItemId = resolvedId; item.unit = found.raw.unit; item.quantity ??= 1;
        if (version(found.raw)) catalogVersions[item.catalogItemId] = new Date(version(found.raw)).toISOString();
        if (previewProducts) estimateLines.push({ sku: found.raw.sku, name: found.raw.name, unit: found.raw.unit, quantity: item.quantity,
          unitPrice: item.unitPrice ?? found.raw.price, currency: found.raw.currency, note: item.note });
        deduplicatedItems.push(item);
        itemLabels.push(`${found.raw.sku} — ${found.raw.name}${amount}${item.note ? ` (Ghi chú: ${item.note})` : ""}`);
      }
      if (currencies.size > 1 && ["quotation.customer-quote.create", "quotation.estimate.direct", "quotation.estimate.create"].includes(op.id)) {
        fail(field.key, "Các sản phẩm trong một báo giá phải cùng tiền tệ.");
      }
      values[field.key] = JSON.stringify(deduplicatedItems); labels[field.key] = itemLabels.join("; ");
    }
    if (["quotation.customer-quote.create", "quotation.estimate.direct"].includes(op.id) && !values.items && typeof values.sourceRequirements === "string" && values.sourceRequirements.trim()) {
      const prompt = values.sourceRequirements.trim();
      if (prompt.length > 3000) fail("sourceRequirements", "Yêu cầu khách hàng để AI gợi ý sản phẩm tối đa 3.000 ký tự.");
      else {
        let suggested = values.__assistantQuotationSuggested ? JSON.parse(String(values.__assistantQuotationSuggested)) : null;
        if (!suggested || suggested.prompt !== prompt) {
          const res = await request(req, values, "/customer-quotes/suggest", "POST", { prompt }, {}, false);
          const missingProducts = Array.isArray(res?.missingProducts)
            ? [...new Set(res.missingProducts.map((p: unknown) => String(p || "").trim().slice(0, 120)).filter(Boolean))].slice(0, 30)
            : [];
          suggested = { prompt, items: Array.isArray(res?.items) ? res.items : [], missingProducts, notes: res?.notes };
        }
        const resolvedItems: Row[] = [], itemLabels: string[] = [];
        const seenCatalogIds = new Set<string>();
        let primaryCurrency = "";
        for (const [index, item] of (suggested.items as Row[]).entries()) {
          if (!item || typeof item.catalogItemId !== "string") continue;
          const found = await resolve({ key: "sourceRequirements", label: `Sản phẩm gợi ý ${index + 1}`, type: "reference", reference: "quotation.catalog.list" }, `sourceRequirements.${index}`, item.catalogItemId);
          if (!found) continue;
          if (!isCatalogItemCurrent(found.raw)) continue;
          const resolvedId = String(found.row.id);
          if (seenCatalogIds.has(resolvedId)) continue;
          const itemCurrency = String(found.raw.currency || "");
          if (primaryCurrency && itemCurrency && itemCurrency !== primaryCurrency) continue;
          if (!primaryCurrency && itemCurrency) primaryCurrency = itemCurrency;
          seenCatalogIds.add(resolvedId);
          const catalogUpdatedAt = version(found.raw) ? new Date(version(found.raw)).toISOString() : undefined;
          if (catalogUpdatedAt) catalogVersions[resolvedId] = catalogUpdatedAt;
          const quantity = op.id === "quotation.estimate.direct" ? item.quantity ?? 1 : 1;
          if (previewProducts) estimateLines.push({ sku: found.raw.sku, name: found.raw.name, unit: found.raw.unit, quantity, unitPrice: found.raw.price, currency: found.raw.currency });
          resolvedItems.push({ catalogItemId: resolvedId, unit: found.raw.unit, quantity, ...(catalogUpdatedAt ? { catalogUpdatedAt } : {}) });
          itemLabels.push(`${found.raw.sku} — ${found.raw.name}${op.id === "quotation.estimate.direct" ? ` × ${quantity} ${found.raw.unit}` : ""}`);
        }
        if (!unresolvedReferenceErrors.sourceRequirements && !resolvedItems.length && !suggested.missingProducts.length) {
          fail("sourceRequirements", "AI chưa tìm thấy sản phẩm phù hợp trong bảng giá từ yêu cầu này. Hãy mô tả cụ thể hơn hoặc chọn trực tiếp sản phẩm từ bảng giá.");
        } else if (!unresolvedReferenceErrors.sourceRequirements) {
          if (previewProducts) for (const name of suggested.missingProducts) estimateLines.push({ external: true, name, unit: direct ? "cái" : "", quantity: 1 });
          values.__assistantQuotationSuggested = JSON.stringify({ prompt, items: resolvedItems, missingProducts: suggested.missingProducts, notes: suggested.notes });
          confirmationDetails.sourceRequirements = [
            ...(Array.isArray(suggested.notes) ? suggested.notes.filter((note: unknown) => typeof note === "string").map((value: string) => ({ label: "Lưu ý", value })) : []),
            ...(itemLabels.length ? [{ label: "Sản phẩm AI gợi ý", value: itemLabels.join("; ") }] : []),
            ...(suggested.missingProducts.length ? [{ label: "Chưa có trong bảng giá", value: suggested.missingProducts.join("; ") }] : []),
          ];
        }
      }
    }
    if (previewProducts && estimateLines.length) {
      if (direct && (estimateLines.length > 100 || estimateLines.filter(line => line.external).length > 30)) {
        fail("items", "Dự toán hỗ trợ tối đa 100 sản phẩm, trong đó có tối đa 30 sản phẩm ngoài bảng giá.");
      }
      const currency = estimateLines.find(line => line.currency)?.currency || quotationConfig.currency;
      values.__assistantEstimateLines = JSON.stringify(estimateLines.map(line => ({ ...line, currency })));
    }
    if (Object.keys(catalogVersions).length) values.__assistantQuotationCatalogVersions = JSON.stringify(catalogVersions);
    const existing = privateRecord(values);
    if (existing && editableDocuments.has(op.id) && !errors.length) {
      const changes: Row = {};
      for (const field of op.fields.filter(field => field.source === "body")) {
        const value = values[field.key];
        if (value === undefined) continue;
        try {
          changes[field.apiKey || field.key] = field.type === "json" ? JSON.parse(validateStructuredField(field, value)) : value;
        } catch (error) {
          fail(field.key, error instanceof Error ? error.message : "Hãy kiểm tra lại thông tin cần sửa.");
        }
      }
      if (!errors.length && Object.keys(changes).length) patchBody(op, existing, changes, values);
    }
    if (op.id === "quotation.catalog.bulk" && typeof values.selection === "string") {
      const names = JSON.parse(values.selection);
      if (!Array.isArray(names) || names.length < 1 || names.length > 100) throw new AssistantError("Chọn rõ từ 1 đến 100 sản phẩm để cập nhật hàng loạt.");
      const selection: Array<{ id: string; updatedAt: string }> = [];
      for (const [index, name] of names.entries()) {
        const found = await resolve({ key: "selection", label: `Sản phẩm ${index + 1}`, type: "reference", reference: "quotation.catalog.list" }, `selection.${index}`, String(name));
        if (found) selection.push({ id: String(found.row.id), updatedAt: new Date(version(found.raw)).toISOString() });
      }
      if (!errors.length && selection.length === names.length) {
        if (new Set(selection.map(item => item.id)).size !== selection.length) throw new AssistantError("Danh sách sản phẩm bị lặp. Hãy chọn mỗi sản phẩm một lần.");
        const preview = await request(req, values, "/catalog/bulk/preview", "POST", { action: values.action, selection, ...(values.adjustment ? { adjustment: JSON.parse(String(values.adjustment)) } : {}) }, {}, false);
        const old = values.__assistantQuotationBulk ? JSON.parse(String(values.__assistantQuotationBulk)) : null;
        if (old && old.previewHash !== preview.previewHash) throw new AssistantError("Nội dung cập nhật hàng loạt đã thay đổi. Hãy xem lại rồi xác nhận.", 409);
        values.__assistantQuotationBulk = JSON.stringify({ selection, previewHash: preview.previewHash });
        values.selection = JSON.stringify(selection.map(item => item.id));
        labels.selection = preview.rows.map((row: Row) => `${row.sku} — ${row.name}`).join("; ");
        const actionLabels: Record<string, string> = { activate: "Áp dụng", deactivate: "Ngừng áp dụng", delete: "Xóa", restore: "Khôi phục" };
        confirmationDetails.selection = preview.rows.map((row: Row) => ({ label: `${row.sku} — ${row.name}`, value: values.action === "price" ? `${Number(row.before.price).toLocaleString("vi-VN")} → ${Number(row.after.price).toLocaleString("vi-VN")} ${row.currency}` : actionLabels[String(values.action)] || String(values.action) }));
      }
    }
    if (op.id === "quotation.export.latest" && values.sourceId && values.kind) {
      const entity = values.kind === "contract" ? "contract" : ["acceptance", "settlement"].includes(String(values.kind)) ? "acceptance" : values.kind === "budget" ? "budget" : "quote";
      const found = await resolve({ key: "sourceId", label: "Chứng từ nguồn", type: "reference", reference: `quotation.${entity}.list` }, "sourceId", String(values.sourceId));
      if (found) { values.sourceId = String(found.row.id); labels.sourceId = String(found.row.displayName); }
    }
    if (op.id === "quotation.settings.update") {
      const existing = quotationRecord(await request(req, values, "/settings")); pin("settings", existing);
      values.__assistantQuotationRecord = JSON.stringify(existing);
    }
    if (op.id === "quotation.catalog.import" && typeof values.rows === "string") {
      const preview = await request(req, values, "/catalog/import/preview", "POST", { rows: JSON.parse(values.rows) }, {}, false);
      if (preview.invalidCount || preview.errors?.length) fail("rows", `Bảng giá còn lỗi: ${(preview.errors || []).join(" ")}`);
      else {
        values.rows = JSON.stringify(preview.rows); labels.rows = `${preview.validCount} dòng hợp lệ`;
        confirmationDetails.rows = preview.rows.map((row: Row) => ({ label: `${row.sku} — ${row.name}`, value: `${Number(row.price).toLocaleString("vi-VN")} ${row.currency}/${row.unit}` }));
      }
    }
  }
  return { values, labels, errors, confirmationDetails, unresolvedReferenceKeys: Object.keys(unresolvedReferenceErrors), unresolvedReferenceErrors };
}

export async function suggestQuotationReferences(req: AuthenticatedRequest, op: AssistantOperation, field: AssistantField, values: Values, lookup: Lookup) {
  if (field.key === "targetBranch") return (await lookup(req, "branch.list")).map(row => String(row.name || row.code)).slice(0, 8);
  if (!values.targetBranch && !req.user?.branchId) return [];
  const search = op.id.endsWith(".clone") && field.key === "path_id" ? String(values.__assistantReferenceSearch_path_id || "") : "";
  const rows = await lookup(req, field.reference!, search, { targetBranch: values.targetBranch || req.user!.branchId || "", ...field.referenceContext });
  const source = field.key === "additions" ? privateRecord(values) : undefined;
  const filtered = rows.filter(row => {
    const raw = (row as any).__assistantQuotationRecord as Row | undefined;
    if (field.reference === "quotation.catalog.list") {
      if (source && (source.lines?.some((line: Row) => line.catalogItemId === row.id) || (source.currency && source.currency !== raw?.currency))) return false;
      if (op.id === "quotation.catalog.restore") return Boolean(raw?.deletedAt);
      if (op.id === "quotation.catalog.update" || op.id === "quotation.catalog.duplicate" || op.id === "quotation.catalog.delete" || op.id === "quotation.catalog.bulk") return !raw?.deletedAt;
      return isCatalogItemCurrent(raw);
    }
    if (op.id === "quotation.estimate.create" && field.key === "requestId") return Boolean(raw?.analyzedAt);
    return true;
  });
  const limit = field.key === "items" || field.key === "additions" || field.key === "selection" ? 20 : 8;
  return filtered.slice(0, limit).map(row => String(row.displayName));
}
