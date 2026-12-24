import { randomUUID } from "node:crypto";
import mongoose, { Schema, type Model } from "mongoose";
import { setTimeout as delay } from "node:timers/promises";
import { ApiBoxHttpError, emptyStats, isApiBoxSyncConfigured, requestApiBox, storeDocument, type ApiBoxSyncStats } from "./apibox-sync.service";

const jobId = "apibox-public";
const leaseMs = 120_000;
type Progress = ApiBoxSyncStats & {
  scope: "tw" | "dp";
  year: number;
  page: number;
  ids: string[];
  offset: number;
  lastPage: boolean;
  outsideWindow: number;
  finished: boolean;
};

type Backfill = {
  _id: string;
  status: "idle" | "running" | "waiting" | "failed" | "completed";
  progress: Progress;
  owner?: string;
  leaseUntil?: Date;
  retryAt?: Date;
  lastError?: string;
};

const schema = new Schema<Backfill>({
  _id: String,
  status: { type: String, required: true },
  progress: { type: Schema.Types.Mixed, required: true },
  owner: String, leaseUntil: Date, retryAt: Date, lastError: String,
}, { timestamps: true });
const Jobs = (mongoose.models.LegalApiBoxBackfill as Model<Backfill>) || mongoose.model<Backfill>("LegalApiBoxBackfill", schema);

const currentYear = () => new Date(Date.now() + 7 * 3600000).getUTCFullYear();
export const initialProgress = (): Progress => ({
  ...emptyStats(), scope: "tw", year: currentYear(), page: 1, ids: [], offset: 0,
  lastPage: false, outsideWindow: 0, finished: false,
});

function advancePage(p: Progress) {
  p.ids = [];
  p.offset = 0;
  if (!p.lastPage) { p.page++; return; }
  p.page = 1;
  if (p.year > 1945) { p.year--; return; }
  if (p.scope === "dp") p.finished = true;
  else { p.scope = "dp"; p.year = currentYear(); }
}

// One successful step commits either a stable page of IDs or exactly one document.
// Never mutate the last persisted cursor while fetching or indexing a document.
export async function nextBackfillStep(previous: Progress, apiKey: string, fetchImpl = globalThis.fetch): Promise<Progress> {
  const p = { ...previous };
  if (p.finished) return p;
  if (!p.ids.length) {
    const result = await requestApiBox(`search?scope=${p.scope}&sort=newest&year_from=${p.year}&year_to=${p.year}&page_size=50&page=${p.page}`, apiKey, fetchImpl);
    if (!Array.isArray(result.items)) throw new Error("Invalid APIBox search response");
    p.ids = result.items.map(item => String(item?.id ?? ""));
    p.pagesScanned++;
    const total = Number(result.total);
    if (p.page === 1 && total > 10000) p.outsideWindow += total - 10000;
    p.lastPage = p.ids.length < 50 || p.page >= 200 || p.page * 50 >= total;
    if (!p.ids.length) advancePage(p);
    return p;
  }

  const id = p.ids[p.offset];
  if (/^\d+$/.test(id)) {
    let detail;
    try {
      detail = await requestApiBox("document/" + id + "?content=text", apiKey, fetchImpl);
    } catch (error) {
      if (!(error instanceof ApiBoxHttpError && error.status === 404)) throw error;
    }
    if (detail && String(detail.id) !== id) throw new Error("APIBox document mismatch");
    if (!detail || !detail.number || !detail.title || !detail.agency
      || String(detail.number).trim().length > 120 || String(detail.agency).trim().length > 250) p.missingOriginal++;
    else {
      // Local authorities can issue identical symbols. Keep one system record per provider ID.
      await storeDocument("@APIBOX:" + id, "apibox-backfill", detail, p, p.scope);
    }
  } else p.missingOriginal++;
  p.documentsFound++;
  p.offset++;
  if (p.offset === p.ids.length) advancePage(p);
  return p;
}

export function backfillFailure(error: unknown, now = Date.now()) {
  const http = error instanceof ApiBoxHttpError ? error : null;
  if (http?.status === 429 || (http && http.status >= 500) || error instanceof TypeError ||
    (error instanceof Error && error.name === "TimeoutError")) {
    const retry = http?.retryAfter?.trim();
    const reset = retry && (/^\d+$/.test(retry) ? now + Number(retry) * 1000 : Date.parse(retry));
    const retryAt = new Date(reset && Number.isFinite(reset) && reset > now ? reset : now + (http?.status === 429 ? 3600000 : 60000));
    return { status: "waiting" as const, retryAt, lastError: http?.message || "Kết nối APIBox bị gián đoạn." };
  }
  return { status: "failed" as const, lastError: http?.message || "Không thể xử lý văn bản. Tiến độ đã được lưu." };
}

function present(job: Backfill | null) {
  const p = job?.progress ?? initialProgress();
  const { ids, ...progress } = p;
  return {
    ...progress, pageSize: ids.length, configured: isApiBoxSyncConfigured(),
    status: job?.status ?? "idle", retryAt: job?.retryAt, lastError: job?.lastError,
  };
}

async function seedStarted() {
  return !!await mongoose.connection.db?.collection<{ _id: string }>("legal_seed_jobs").findOne({ _id: "seed-20260723" });
}

export async function getBackfillStatus() {
  const info = present(await Jobs.findById(jobId).lean());
  return await seedStarted() ? { ...info, configured: false, replaced: true } : info;
}

async function processBackfill(owner: string, progress: Progress) {
  const filter = { _id: jobId, owner, status: "running" } as const;
  try {
    while (!progress.finished) {
      if (await seedStarted()) {
        await Jobs.updateOne(filter, { $set: { status: "failed", lastError: "Đã chuyển sang kho dữ liệu ban đầu." }, $unset: { owner: 1, leaseUntil: 1 } });
        return;
      }
      const key = process.env.APIBOX_API_KEY?.trim();
      if (!key) throw new Error("Missing APIBox key");
      const next = await nextBackfillStep(progress, key);
      const result = await Jobs.updateOne(filter, next.finished
        ? { $set: { progress: next, status: "completed" }, $unset: { owner: 1, leaseUntil: 1 } }
        : { $set: { progress: next, leaseUntil: new Date(Date.now() + leaseMs) } });
      if (!result.matchedCount) return;
      const usedApi = !progress.ids.length || /^\d+$/.test(progress.ids[progress.offset]);
      progress = next;
      if (usedApi && !progress.finished) await delay(400);
    }
  } catch (error) {
    await Jobs.updateOne(filter, { $set: backfillFailure(error), $unset: { owner: 1, leaseUntil: 1 } });
  }
}

// A single atomic lease across web processes. Only a Superadmin may create the job.
export async function startBackfill(manual = true) {
  if (!isApiBoxSyncConfigured() || await seedStarted()) return null;
  if (manual) {
    await Jobs.updateOne({ _id: jobId }, { $setOnInsert: { status: "idle", progress: initialProgress() } }, { upsert: true });
  }
  const owner = randomUUID();
  const now = new Date();
  const job = await Jobs.findOneAndUpdate({ _id: jobId, $or: [
    { status: "running", leaseUntil: { $lte: now } },
    { status: "waiting", retryAt: { $lte: now } },
    ...(manual ? [{ status: { $in: ["idle" as const, "failed" as const] } }] : []),
  ] }, {
    $set: { status: "running", owner, leaseUntil: new Date(now.getTime() + leaseMs), lastError: "" },
    $unset: { retryAt: 1 },
  }, { new: true }).lean();
  if (!job) return null;
  void processBackfill(owner, job.progress).catch(() => console.error("[APIBox] Could not save backfill state. Recovery will retry."));
  return present(job);
}

export function watchBackfill() {
  const recover = () => void startBackfill(false).catch(() => console.error("[APIBox] Backfill recovery unavailable."));
  recover();
  const timer = setInterval(recover, 30000);
  timer.unref?.();
  return () => clearInterval(timer);
}
