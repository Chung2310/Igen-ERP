import { startBulk } from "./legal-bulk";
import { prepareReview } from "./legal-approved";
import { startSupplementWorker } from "./legal-supplement";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import mongoose from "mongoose";
import { ApiBoxHttpError, emptyStats, isApiBoxSyncConfigured, requestApiBox, storeDocument } from "./apibox-sync.service";
import { startDirectory, updateDailyIndex } from "./legal-directory";
import { invalidateCatalog, startSeed } from "./legal-seed";

type Scope = "tw" | "dp";
type Cursor = { year: number; page: number };
type Run = { day: string; requests: number; error: string; added: number; revisions: number; missing: number; review: number };
type Schedule = {
  _id: string; enabled?: boolean; day?: string; until?: Date; owner?: string; retry?: Date;
  tw?: Cursor; dp?: Cursor; history?: Run[]; running?: boolean; step?: number; requests?: number;
};
type Candidate = { _id: string; scope: Scope; signature: string; pending: boolean; excluded?: boolean; discovered: Date; checked?: Date };
const schedules = () => mongoose.connection.db!.collection<Schedule>("legal_daily");
const queue = () => mongoose.connection.db!.collection<Candidate>("legal_daily_queue");
const key = { _id: "apibox" };
export function scheduledDay(now: Date) {
  const local = new Date(now.getTime() + 7 * 3600000);
  return local.getUTCHours() < 2 ? "" : local.toISOString().slice(0, 10);
}
export async function dailyStatus() {
  const state = await schedules().findOne(key);
  return { configured: isApiBoxSyncConfigured(), enabled: state?.enabled !== false, running: !!state?.running,
    day: state?.day, retry: state?.retry, history: state?.history || [], pending: await queue().countDocuments({ pending: true }) };
}
export async function toggleDaily(enabled: boolean) {
  await schedules().updateOne(key, { $set: { enabled } }, { upsert: true });
}

export async function runDaily(manual = false, now = new Date()) {
  const day = manual ? new Date(now.getTime() + 7 * 3600000).toISOString().slice(0, 10) : scheduledDay(now);
  const apiKey = process.env.APIBOX_API_KEY?.trim();
  if (!day || !apiKey) return false;
  await schedules().updateOne(key, { $setOnInsert: { enabled: true } }, { upsert: true });
  const owner = randomUUID();
  const state = await schedules().findOneAndUpdate({
    ...key, enabled: true, $and: [
      { $or: [{ day: { $ne: day } }, { running: true }] },
      { $or: [{ until: { $exists: false } }, { until: { $lte: now } }] },
      { $or: [{ retry: { $exists: false } }, { retry: { $lte: now } }] },
    ],
  }, { $set: { owner, day, running: true, until: new Date(now.getTime() + 180000) } }, { returnDocument: "before" });
  if (!state) return false;
  void processDaily(state, day, owner, apiKey).catch(() => console.error("[LegalDaily] Checkpoint unavailable"));
  return true;
}

async function processDaily(state: Schedule, day: string, owner: string, apiKey: string) {
  const lock = { ...key, owner };
  const stats = emptyStats();
  const changed: string[] = [];
  const resume = state.day === day;
  let requests = resume ? state.requests || 0 : 0;
  let step = resume ? state.step || 0 : 0;
  let error = "";
  let retry: Date | undefined;
  const checkpoint = async () => {
    const saved = await schedules().updateOne(lock, { $set: { requests, step, until: new Date(Date.now() + 180000) } });
    if (!saved.matchedCount) throw Error("Lease");
  };
  const request = async (path: string) => {
    requests++;
    await checkpoint();
    await delay(2200);
    return requestApiBox(path, apiKey, globalThis.fetch);
  };
  try {
    await queue().createIndex({ pending: 1, discovered: -1 });
    // Revisit both first pages daily, then rotate through older pages back to the snapshot.
    const year = Number(day.slice(0, 4));
    while (step < 4 && requests < 30) {
      const scope = step % 2 ? "dp" : "tw";
      const cursor = step < 2 ? undefined : state[scope] || { year, page: 2 };
      const suffix = cursor ? "&year_from=" + cursor.year + "&year_to=" + cursor.year : "";
      const result = await request("search?scope=" + scope + "&sort=newest&page_size=50&page=" + (cursor?.page || 1) + suffix);
      if (!Array.isArray(result.items)) throw Error("Search");
      for (const item of result.items) {
        const id = String(item?.id || "");
        if (!id || id.length > 100) { stats.missingOriginal++; continue; }
        const supported = /^\d+$/.test(id) && item.hasContent !== false;
        if (!supported) stats.missingOriginal++;
        const excluded = /hết hiệu lực|bãi bỏ|một phần/i.test(String(item.status));
        const signature = JSON.stringify([item.number, item.agency, item.title, item.status, item.effectiveDate, item.expiryDate, item.updatedAt, item.hasContent]);
        const old = await queue().findOne({ _id: id });
        if (old?.signature === signature && (old.pending || !supported || !old.checked || Date.now() - old.checked.getTime() < 30 * 86400000)) continue;
        await queue().updateOne({ _id: id }, { $set: { scope, signature, pending: supported, excluded, discovered: new Date(Date.now() - (cursor ? 86400000 : 0)) } }, { upsert: true });
      }
      if (cursor) {
        const last = result.items.length < 50 || cursor.page >= 200 || cursor.page * 50 >= Number(result.total);
        const next = last ? cursor.year > 2026 ? { year: cursor.year - 1, page: 1 } : { year, page: 2 }
          : { year: cursor.year, page: cursor.page + 1 };
        await schedules().updateOne(lock, { $set: { [scope]: next } });
      }
      step++;
      await checkpoint();
    }
    while (requests < 30) {
      const item = await queue().findOne({ pending: true }, { sort: { discovered: requests % 5 ? -1 : 1 } });
      if (!item) break;
      try {
        const detail = await request("document/" + item._id + "?content=text");
        if (String(detail.id) !== item._id || !detail.number || !detail.title || !detail.agency ||
          String(detail.number).length > 120 || String(detail.agency).length > 250) stats.missingOriginal++;
        else {
          await storeDocument("@APIBOX:" + item._id, "apibox-daily", detail, stats, item.scope);
          changed.push(item._id);
        }
      } catch (e) {
        if (!(e instanceof ApiBoxHttpError && e.status === 404)) throw e;
        stats.missingOriginal++;
      }
      await queue().updateOne({ _id: item._id, signature: item.signature }, { $set: { pending: false, checked: new Date() } });
    }
  } catch (e) {
    error = e instanceof ApiBoxHttpError ? e.message : "Lượt cập nhật bị gián đoạn. Đã lưu hàng đợi cho ngày tiếp theo.";
    if (e instanceof ApiBoxHttpError && e.status === 429 && e.retryAfter) {
      const at = /^\d+$/.test(e.retryAfter) ? Date.now() + Number(e.retryAfter) * 1000 : Date.parse(e.retryAfter);
      if (Number.isFinite(at)) retry = new Date(at);
    }
  }
  invalidateCatalog();
  void updateDailyIndex(changed).catch(() => console.warn("[LegalDaily] Directory refresh failed"));
  const run = { day, requests, error, added: stats.documentsAdded, revisions: stats.revisionsAdded, missing: stats.missingOriginal, review: stats.reviewRequired };
  await schedules().updateOne(lock, {
    $set: { running: false, ...(retry && { retry }) }, $unset: { until: "", owner: "", ...(!retry && { retry: "" }) },
    $push: { history: { $each: [run], $position: 0, $slice: 30 } },
  });
}

export function startApiBoxSyncScheduler() {
  const tick = () => {
    void runDaily().catch(() => console.error("[LegalDaily] Scheduler unavailable"));
    void startDirectory().catch(() => console.warn("[LegalDirectory] Recovery unavailable"));
    void prepareReview().catch(() => console.warn("[LegalReview] Cannot prepare review indexes"));
    startSupplementWorker();
    startBulk();
    void startSeed().catch(() => console.error("[LegalSeed] Recovery unavailable"));
  };
  tick();
  const timer = setInterval(tick, 60000);
  timer.unref();
  return () => clearInterval(timer);
}
