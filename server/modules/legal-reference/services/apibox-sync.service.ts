import { CompanyModel } from "../../../model/company.model";
import { LegalChunkModel, LegalDocumentModel, LegalSyncStateModel } from "../models/legal-reference.model";
import { createLegalDocument, createLegalRevision, type LegalDocumentInput, type LegalUpload } from "./legal-document.service";
import { MAX_LEGAL_FILE_BYTES } from "./legal-reference.service";

export type ApiBoxSyncStats = {
  pagesScanned: number;
  documentsFound: number;
  documentsAdded: number;
  revisionsAdded: number;
  unchanged: number;
  reviewRequired: number;
  missingOriginal: number;
};

type JsonRecord = Record<string, unknown>;

export const emptyStats = (): ApiBoxSyncStats => ({ pagesScanned: 0, documentsFound: 0, documentsAdded: 0, revisionsAdded: 0, unchanged: 0, reviewRequired: 0, missingOriginal: 0 });
const activeSyncs = new Set<string>();

function boundedInteger(value: string | undefined, fallback: number, min: number, max: number): number {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= min && parsed <= max ? parsed : fallback;
}

export function isApiBoxSyncConfigured(env = process.env) {
  return Boolean(env.APIBOX_API_KEY?.trim());
}

export class ApiBoxHttpError extends Error {
  constructor(public status: number, message: string, public retryAfter?: string | null) {
    super(message);
  }
}

export async function requestApiBox(path: string, apiKey: string, fetchImpl: typeof fetch): Promise<JsonRecord> {
  const response = await fetchImpl("https://apibox.io.vn/v1/vn-law-" + path, {
    headers: { Authorization: "Bearer " + apiKey },
    redirect: "error",
    signal: AbortSignal.timeout(30000),
  });
  if (response.status === 429) throw new ApiBoxHttpError(429, "Đã đạt giới hạn yêu cầu APIBox.", response.headers.get("retry-after"));
  if ([401, 403].includes(response.status)) throw new ApiBoxHttpError(response.status, "Kiểm tra khóa và quyền truy cập APIBox.");
  if (!response.ok) throw new ApiBoxHttpError(response.status, `APIBox trả về lỗi HTTP ${response.status}.`);
  const data = await response.json();
  if (!data || typeof data !== "object" || data.error) throw new Error("Phản hồi APIBox không hợp lệ.");
  return data;
}

function isoDate(value: unknown) {
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(value));
  if (!match) return undefined;
  const date = `${match[3]}-${match[2]}-${match[1]}`;
  return Number.isFinite(Date.parse(date)) && new Date(date).toISOString().startsWith(date) ? date : undefined;
}

const statuses: Record<string, LegalDocumentInput["status"]> = {
  "còn hiệu lực": "effective",
  "hết hiệu lực một phần": "partially_effective",
  "còn hiệu lực một phần": "partially_effective",
  "chưa có hiệu lực": "upcoming",
  "hết hiệu lực": "expired",
  "hết hiệu lực toàn bộ": "expired",
  "bị bãi bỏ": "repealed",
};

export function normalizeApiBoxDocument(detail: JsonRecord): LegalDocumentInput {
  const effectiveDate = isoDate(detail.effectiveDate);
  const expiryDate = isoDate(detail.expiryDate);
  const status = statuses[String(detail.status).trim().toLowerCase()] || "unknown";
  const issuingAuthority = String(detail.agency || "").trim();
  const url = String(detail.url || "");
  return {
    sourceSystem: "apibox",
    sourceDocumentId: String(detail.id),
    symbol: String(detail.number || "").trim(),
    title: String(detail.title || "").trim().slice(0, 500),
    issuingAuthority,
    jurisdiction: /^Bộ\s/i.test(issuingAuthority) ? "ministry" : "central",
    field: String(detail.field || detail.sector || ""),
    issueDate: isoDate(detail.issuedDate),
    effectiveDate,
    expiryDate,
    status: !effectiveDate || (["expired", "repealed"].includes(status) && !expiryDate) ? "unknown" : status,
    sourceUrl: /^https:\/\/(thuvienphapluat\.io\.vn|apibox\.io\.vn)\//i.test(url) ? url : "",
    requiresRelationReview: Array.isArray(detail.relations) && detail.relations.some(group =>
      /sửa đổi|bổ sung|thay thế|bãi bỏ/i.test(group?.label) && group.total > 0),
  };
}

export async function storeDocument(companyCode: string, actorId: string, detail: JsonRecord, stats: ApiBoxSyncStats, scope: "tw" | "dp" = "tw") {
  const source = normalizeApiBoxDocument(detail);
  if (scope === "dp") source.jurisdiction = "local";
  if (detail.hasContent === false || typeof detail.content !== "string" || !detail.content.trim()) {
    stats.missingOriginal++;
    return;
  }
  const file: LegalUpload = {
    buffer: Buffer.from(detail.content, "utf8"),
    originalname: `apibox-${source.sourceDocumentId}.txt`,
    mimetype: "text/plain",
  };
  if (file.buffer.length > MAX_LEGAL_FILE_BYTES) throw new Error("Toàn văn APIBox vượt giới hạn 20 MB.");
  const existing = await LegalDocumentModel.findOne({ companyCode, $or: [
    { sourceSystem: "apibox", sourceDocumentId: source.sourceDocumentId },
    { symbol: source.symbol },
  ] });
  if (!existing) {
    const result = await createLegalDocument(companyCode, actorId, source, file);
    stats.documentsAdded += 1;
    if (result.document.reviewRequired) stats.reviewRequired += 1;
    return;
  }

  if (existing.sourceSystem === "uploaded" || (existing.sourceSystem === "apibox" && existing.sourceDocumentId !== source.sourceDocumentId)) {
    stats.unchanged++;
    return;
  }
  const revision = await createLegalRevision(companyCode, actorId, String(existing._id), file, source.sourceUrl, source.sourceModifiedAt, {
    publicApiBoxId: source.sourceDocumentId,
    status: source.status,
    effectiveDate: source.effectiveDate,
    expiryDate: source.expiryDate,
  });
  if (!revision.duplicate) {
    existing.reviewRequired = true;
    await existing.save();
    stats.revisionsAdded += 1;
    stats.reviewRequired += 1;
    return;
  }
  stats.unchanged += 1;
  if (!revision.current) return;
  existing.sourceDocumentId = source.sourceDocumentId;
  existing.sourceSystem = "apibox";
  existing.symbol = source.symbol;
  existing.title = source.title;
  existing.issuingAuthority = source.issuingAuthority;
  existing.jurisdiction = source.jurisdiction;
  existing.province = source.province;
  existing.field = source.field;
  existing.issueDate = source.issueDate ? new Date(source.issueDate) : undefined;
  existing.effectiveDate = source.effectiveDate ? new Date(source.effectiveDate) : undefined;
  existing.expiryDate = source.expiryDate ? new Date(source.expiryDate) : undefined;
  existing.status = source.status || "unknown";
  existing.sourceUrl = source.sourceUrl || "";
  await existing.save();
  if (existing.currentVersionId) await LegalChunkModel.updateMany({ companyCode, documentId: existing._id, versionId: existing.currentVersionId }, { $set: {
    issuingAuthority: source.issuingAuthority,
    field: source.field || "",
    status: source.status || "unknown",
    effectiveFrom: source.effectiveDate ? new Date(source.effectiveDate) : undefined,
    effectiveTo: source.expiryDate ? new Date(source.expiryDate) : undefined,
    sourceUrl: source.sourceUrl || "",
  } });
}

export async function runApiBoxSync(companyCodeInput: string, actorId = "legal-reference-sync", options: { pageLimit?: number; env?: NodeJS.ProcessEnv; fetchImpl?: typeof fetch } = {}) {
  const env = options.env || process.env;
  const apiKey = env.APIBOX_API_KEY?.trim();
  if (!apiKey) throw new Error("Chưa cấu hình APIBOX_API_KEY.");
  const companyCode = companyCodeInput.trim().toUpperCase();
  if (!companyCode) throw new Error("Thiếu mã doanh nghiệp cho lần đồng bộ.");
  const pageLimit = boundedInteger(options.pageLimit?.toString() ?? env.APIBOX_SYNC_PAGE_LIMIT, 20, 1, 100);
  const detailLimit = boundedInteger(env.APIBOX_SYNC_DETAIL_LIMIT, 5, 1, 5000);
  const request = (path: string) => requestApiBox(path, apiKey, options.fetchImpl || globalThis.fetch);
  const stats = emptyStats();
  const previous = await LegalSyncStateModel.findOne({ companyCode }).select("cursors").lean();
  const currentYear = new Date(Date.now() + 7 * 3600000).getUTCFullYear();
  let year = previous?.cursors?.apiBoxYear || currentYear;
  let page = previous?.cursors?.apiBoxPage || 1;
  let offset = previous?.cursors?.apiBoxOffset || 0;
  let remaining = detailLimit;
  // Check recent arrivals without losing the backfill cursor or exhausting its budget.
  let refresh = (year !== currentYear || page > 1) && pageLimit > 1 && detailLimit > 1;
  while (stats.pagesScanned < pageLimit && remaining > 0) {
    const searchYear = refresh ? currentYear : year;
    const result = await request(`search?scope=tw&sort=newest&year_from=${searchYear}&year_to=${searchYear}&page_size=50&page=${refresh ? 1 : page}`);
    if (!Array.isArray(result.items)) throw new Error("APIBox không trả về danh sách văn bản.");
    stats.pagesScanned++;
    let index = refresh ? 0 : offset;
    while (index < result.items.length && remaining > (refresh ? 1 : 0)) {
      const id = String(result.items[index++]?.id || "");
      if (refresh && (!/^\d+$/.test(id) || await LegalDocumentModel.exists({ companyCode, sourceSystem: "apibox", sourceDocumentId: id }))) continue;
      stats.documentsFound++;
      // Search also returns UUIDs, which the detail API rejects with invalid_id.
      if (!/^\d+$/.test(id)) {
        stats.missingOriginal++;
        continue;
      }
      remaining--;
      const detail = await request("document/" + id + "?content=text");
      if (String(detail.id) !== id) throw new Error("Mã văn bản APIBox không khớp.");
      await storeDocument(companyCode, actorId, detail, stats);
    }
    if (refresh) {
      refresh = false;
      continue;
    }
    offset = index;
    if (offset >= result.items.length) {
      offset = 0;
      if (result.items.length < 50 || page * 50 >= Math.min(10000, Number(result.total) || 10000)) {
        page = 1;
        year--;
      } else page++;
    }
    const finished = year < 1945;
    const cursors = { apiBoxYear: finished ? currentYear : year, apiBoxPage: page, apiBoxOffset: offset };
    await LegalSyncStateModel.updateOne({ companyCode }, { $set: { cursors, ...stats } });
    if (finished) break;
  }
  return stats;
}

async function runAndSave(companyCode: string, actorId: string, pageLimit?: number) {
  const now = new Date();
  await LegalSyncStateModel.findOneAndUpdate({ companyCode }, { $set: { status: "running", configuredScopes: 1, startedAt: now, lastError: "", pagesScanned: 0, documentsFound: 0, documentsAdded: 0, revisionsAdded: 0, unchanged: 0, reviewRequired: 0, missingOriginal: 0 } }, { upsert: true, setDefaultsOnInsert: true });
  try {
    const stats = await runApiBoxSync(companyCode, actorId, { pageLimit });
    await LegalSyncStateModel.updateOne({ companyCode }, { $set: { ...stats, status: "completed", completedAt: new Date(), lastSuccessAt: new Date(), lastError: "" } });
    return stats;
  } catch (error) {
    await LegalSyncStateModel.updateOne({ companyCode }, { $set: { status: "failed", completedAt: new Date(), lastError: (error instanceof Error ? error.message : "Lỗi đồng bộ.").slice(0, 500) } });
    throw error;
  }
}

export function startApiBoxSync(companyCodeInput: string, actorId: string, pageLimit?: number): boolean {
  const companyCode = companyCodeInput.trim().toUpperCase();
  if (!companyCode || activeSyncs.has(companyCode)) return false;
  activeSyncs.add(companyCode);
  void runAndSave(companyCode, actorId, pageLimit).catch((error) => console.error("[LegalReferenceSync]", companyCode, error instanceof Error ? error.message : "Sync failed"))
    .finally(() => activeSyncs.delete(companyCode));
  return true;
}

export async function runScheduledApiBoxSync() {
  if (!isApiBoxSyncConfigured()) return { configured: false, started: 0 };
  const companies = await CompanyModel.find({ lifecycleStatus: "active", enabledModules: "legal-reference" }).select("code").lean();
  let started = 0;
  for (const company of companies) if (startApiBoxSync(String(company.code || ""), "legal-reference-scheduler")) started += 1;
  return { configured: true, started };
}

export function startApiBoxSyncScheduler(intervalMs = boundedInteger(process.env.APIBOX_SYNC_INTERVAL_MS, 24 * 60 * 60 * 1000, 60_000, 7 * 24 * 60 * 60 * 1000)) {
  if (!isApiBoxSyncConfigured()) {
    console.info("[LegalReferenceSync] Scheduler disabled; configure APIBOX_API_KEY to enable source sync.");
    return () => undefined;
  }
  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    try { await runScheduledApiBoxSync(); }
    catch (error) { console.error("[LegalReferenceSyncScheduler]", error instanceof Error ? error.message : "Sync cycle failed"); }
    finally { running = false; }
  };
  void run();
  const timer = setInterval(() => { void run(); }, intervalMs);
  timer.unref?.();
  return () => clearInterval(timer);
}
