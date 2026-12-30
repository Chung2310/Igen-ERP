import { createHash, randomUUID } from "node:crypto";
import { gunzip } from "node:zlib";
import { promisify } from "node:util";
import mongoose from "mongoose";
import { sharedCatalog } from "./legal-seed";

const partSize = 900 * 1024;
const sha = (data: Buffer | string) => createHash("sha256").update(data).digest("hex");
const inflate = promisify(gunzip);
const db = () => mongoose.connection.db!;
const pages = () => db().collection<{ _id: string; bytes: Buffer; count: number; added?: number }>("legal_review_pages");
const pending = () => db().collection<{ _id: string; hash: string; index: number; total: number; bytes: Buffer; expires: Date }>("legal_review_uploads");
const records = () => db().collection<{ _id: string; page: string; line: number; symbol: string; title: string;
  issuingAuthority: string; issueDate: string; identity: string; textHash: string; status: "review" }>("legal_review_records");

export class InvalidSupplement extends Error {}
function check(ok: unknown): asserts ok {
  if (!ok) throw new InvalidSupplement("Lô bổ sung không hợp lệ hoặc bị hỏng. Hãy kiểm tra lại tệp ZIP.");
}
const normalize = (text: string) => text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/g,"d").replace(/[^a-z0-9]/g,"");
type Identity = { symbol: string; issueDate?: string | null; issuingAuthority: string };
export function identity(row: Identity) {
  const symbol = normalize(row.symbol).replace(/^0+/, "");
  const authority = normalize(row.issuingAuthority || "").replace(/^(uybannhandan|hoidongnhandan|ubnd|hdnd)/, "").replace(/^(thanhpho|tinh|tp)/, "");
  return symbol && row.issueDate && authority ? sha([symbol,row.issueDate,authority].join("|")) : "";
}

// Keep DDL out of progress reads. Create the TTL index once per database
// before storing any temporary parts, and allow retry after a DB outage.
const uploadIndexes = new WeakMap<ReturnType<typeof db>, Promise<string>>();
function ensureUploadIndex() {
  const database = db();
  const existing = uploadIndexes.get(database);
  if (existing) return existing;
  const ready = pending().createIndex({ expires: 1 }, { expireAfterSeconds: 0 })
    .catch(error => { uploadIndexes.delete(database); throw error; });
  uploadIndexes.set(database, ready);
  return ready;
}

export async function supplementPlan() {
  // Both imported and staged pages are immutable, verified uploads. Read
  // only the built-in _id index, never the multi-MB gzip documents. The job
  // status endpoint provides import counts. Keep complete for older clients.
  const [partial, stored] = await Promise.all([
    pending().find({ expires: { $gt: new Date() } }, {
      projection: { _id: 0, hash: 1, index: 1 }, maxTimeMS: 8000,
    }).toArray(),
    pages().find({}, {
      hint: "_id_", projection: { _id: 1 }, maxTimeMS: 8000, batchSize: 1000,
    }).toArray(),
  ]);
  return { complete: [], partial, staged: stored.map(page => page._id) };
}

let cached: { rows: unknown; keys: Set<string> } | undefined;
async function existingKeys() {
  const { rows, health } = await sharedCatalog();
  if (!health.seedDocuments) throw new InvalidSupplement("Hãy nhập xong kho gốc trước khi bổ sung.");
  if (!cached || rows !== cached.rows) cached = { rows, keys: new Set(rows.map(identity).filter(Boolean)) };
  return cached.keys;
}

async function readRows(bytes: Buffer, page: string, known: Set<string>) {
  const data = await inflate(bytes,{ maxOutputLength: 96 * 1024 * 1024 }).catch(() => null);
  check(data && data[data.length - 1] === 10);
  const rows = [];
  let count = 0;
  for (let start = 0; start < data.length;) {
    const end = data.indexOf(10, start);
    check(end > start && ++count <= 1000);
    let row;
    try { row = JSON.parse(data.toString("utf8",start,end)); } catch { check(false); }
    start = end + 1;
    check(row && typeof row.id === "string" && /^legacy:\d{1,18}$/.test(row.id)
      && row.status === "unknown" && Array.isArray(row.review) && row.review.includes("legacy_unverified")
      && typeof row.textHash === "string" && /^[a-f0-9]{64}$/.test(row.textHash)
      && [row.symbol,row.title,row.issuingAuthority ?? "",row.issueDate].every(v => typeof v === "string" && v.length <= 32000)
      && Array.isArray(row.chunks) && row.chunks.length && row.chunks.every((c: {text: string; embedding: number[]}) =>
        c && typeof c.text === "string" && Array.isArray(c.embedding) && c.embedding.length === 96 && c.embedding.every(Number.isFinite)));
    const key = identity(row);
    if (!known.has(key)) rows.push({ _id: String(row.id), page, line: count, identity: key || row.id,
      title: String(row.title), symbol: String(row.symbol), issuingAuthority: String(row.issuingAuthority ?? ""),
      issueDate: String(row.issueDate), textHash: String(row.textHash), status: "review" as const });
    if (count % 20 === 0) await new Promise(resolve => setImmediate(resolve));
  }
  return { rows, count };
}

// Original gzip pages stay separate from the published corpus. Store line pointers
// so review can recover the text and vectors without millions of chunk writes.
export async function uploadSupplement(hash: string, index: number, total: number, bytes: Buffer) {
  check(/^[a-f0-9]{64}$/.test(hash) && Number.isInteger(total) && total > 0 && total <= 12
    && Number.isInteger(index) && index >= 0 && index < total && Buffer.isBuffer(bytes)
    && bytes.length > 0 && bytes.length <= partSize && (index === total - 1 || bytes.length === partSize));
  const done = await pages().findOne({ _id: hash }, { projection: { _id: 1 } });
  if (done) return { staged: true };
  await ensureUploadIndex();
  await pending().updateOne({ _id: hash + ":" + index }, { $set: {
    hash, index, total, bytes, expires: new Date(Date.now()+7*86400000)
  } }, { upsert: true });
  if (index < total - 1) return { pending: true };
  const parts = await pending().find({ hash, total }, { promoteBuffers: true }).sort({ index: 1 }).toArray();
  check(parts.length === total);
  const packed = Buffer.concat(parts.map(p => p.bytes));
  if (sha(packed) !== hash) {
    await pending().deleteMany({ hash });
    check(false);
  }
  await pages().updateOne({ _id: hash }, { $setOnInsert: { bytes: packed, count: 0 } }, { upsert: true });
  await pending().deleteMany({ hash });
  return { staged: true };
}

async function importPage(hash: string, known: Set<string>) {
  const page = await pages().findOne({ _id: hash }, { promoteBuffers: true });
  check(page);
  if (page.added !== undefined) return { count: page.count, added: page.added };
  const { rows, count } = await readRows(page.bytes, hash, known);
  // Retry partial writes safely, including concurrent uploads of the same page.
  for (let i = 0; i < rows.length; i += 100) {
    const ops = rows.slice(i,i+100).map(row => ({ updateOne: {
      filter: { $or: [{ _id: row._id }, { identity: row.identity, textHash: row.textHash }] },
      update: { $setOnInsert: row }, upsert: true,
    } }));
    await records().bulkWrite(ops, { ordered: true });
  }
  const added = await records().countDocuments({ page: hash });
  await pages().updateOne({ _id: hash }, { $set: { count, added } });
  return { count, added };
}

type Job = {
  _id: string; batch: string; hashes: string[]; status: "running" | "completed" | "failed";
  next: number; added: number; skipped: number; owner?: string; until?: Date;
};
const jobs = () => db().collection<Job>("legal_review_jobs");
const jobId = "supplement";
function progress(job: Job) {
  return { status: job.status, pages: job.next, total: job.hashes.length, added: job.added, skipped: job.skipped };
}
export async function supplementStatus() {
  const job = await jobs().findOne({ _id: jobId });
  return job ? progress(job) : null;
}

// Only a complete, explicitly submitted manifest may start a background job.
// A repeated submission after a lost HTTP response returns the same job.
export async function queueSupplement(hashes: unknown) {
  check(Array.isArray(hashes) && hashes.length > 0 && hashes.length <= 10000 &&
    hashes.every(h => typeof h === "string" && /^[a-f0-9]{64}$/.test(h)) && new Set(hashes).size === hashes.length);
  const batch = sha(hashes.join(","));
  const previous = await jobs().findOne({ _id: jobId });
  if (previous?.batch === batch && previous.status !== "failed") return progress(previous);
  if (previous?.status === "running") throw new InvalidSupplement("Đang nhập một gói khác. Hãy đợi nhập xong.");
  check(await pages().countDocuments({ _id: { $in: hashes } }) === hashes.length);
  await existingKeys();
  const job: Job = { _id: jobId, batch, hashes, next: 0, added: 0, skipped: 0, status: "running" };
  try {
    await jobs().replaceOne({ _id: jobId, status: { $ne: "running" } }, job, { upsert: true });
  } catch (error) {
    if ((error as {code?:number}).code !== 11000) throw error;
    const concurrent = await jobs().findOne({ _id: jobId, batch });
    if (!concurrent) throw new InvalidSupplement("Đang nhập một gói khác. Hãy đợi nhập xong.");
    return progress(concurrent);
  }
  return progress(job);
}

// One worker per deployment. An expired lease is recovered by the scheduler.
// The saved page summary makes replay safe after a crash before checkpointing.
export async function runSupplement() {
  const owner = randomUUID();
  const lease = () => new Date(Date.now() + 180000);
  const lock = { _id: jobId, status: "running" as const, owner };
  const job = await jobs().findOneAndUpdate({
    _id: jobId, status: "running", $or: [{ until: { $exists: false } }, { until: { $lt: new Date() } }],
  }, { $set: { owner, until: lease() } }, { returnDocument: "after" });
  if (!job) return;
  try {
    await records().createIndex({ page: 1 });
    await records().createIndex({ identity: 1, textHash: 1 }, { unique: true });
    const known = await existingKeys();
    for (let i = job.next; i < job.hashes.length; i++) {
      const { count, added } = await importPage(job.hashes[i], known);
      const saved = await jobs().updateOne(lock, {
        $inc: { next: 1, added, skipped: count - added },
        $set: { until: lease() },
      });
      if (!saved.matchedCount) return;
      await new Promise(resolve => setTimeout(resolve, 150));
    }
    await jobs().updateOne(lock, { $set: { status: "completed" }, $unset: { owner: "", until: "" } });
  } catch (error) {
    console.error("[LegalSupplement] Import stopped", error instanceof Error ? error.name : "Error");
    await jobs().updateOne(lock, { $set: { status: "failed" }, $unset: { owner: "", until: "" } });
  }
}
export function startSupplementWorker() {
  void runSupplement().catch(() => console.error("[LegalSupplement] Recovery unavailable"));
}
