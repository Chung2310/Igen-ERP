import { snapshotReviews, reviewById, type SnapshotReview } from "./legal-snapshot-reviews";
import { publishedEntries, publishedMatches } from "./legal-approved";
import { matchesField, seedDomains } from "./legal-domains";
import { verifiedAuthority } from "./legal-authority";
import { eligible, naturalRelevance } from "./legal-natural";
import { readFile } from "node:fs/promises";
import { promisify } from "node:util";
import mongoose from "mongoose";
import { createHash, randomUUID } from "node:crypto";
import { ranges } from "./legal-seed-index";
import { gunzip, inflateRawSync, createGunzip } from "node:zlib";
import { setTimeout as delay, setImmediate as yieldTurn } from "node:timers/promises";
import { Readable } from "node:stream";
import { LegalDocumentModel } from "../models/legal-reference.model";
import { embedLegalText, legalEmbeddingSimilarity, scoreLegalMatch } from "./legal-reference.service";

const files = () => mongoose.connection.db!.collection<{ _id: string; bytes: Buffer }>("legal_seed_upload");
export async function uploadPlan() {
  const saved = new Set(await files().distinct("_id"));
  return ranges.flatMap(([, offset, length, key], index) => saved.has(key) ? [] : [{ index, offset, length }]);
}
export async function uploadPart(index: number, bytes: Buffer) {
  const range = ranges[index];
  if (!range || !Buffer.isBuffer(bytes) || bytes.length !== range[2] || hash(bytes) !== range[3]) return false;
  await files().updateOne({ _id: range[3] }, { $set: { bytes } }, { upsert: true });
  return true;
}
async function* slices(name: string) {
  for (const [file, , , key] of ranges) {
    if (file !== name) continue;
    const part = await files().findOne({ _id: key }, { promoteBuffers: true });
    if (!part || hash(part.bytes) !== key) throw Error("Upload");
    yield part.bytes;
  }
}
async function readPart(name: string) {
  const chunks: Buffer[] = [];
  for await (const bytes of slices(name)) chunks.push(bytes);
  const packed = Buffer.concat(chunks);
  return name === "selection.jsonl" ? inflateRawSync(packed, { maxOutputLength: 6000000 }) : packed;
}
const digest = "a0ee93e5b2aacf71a518e8127f503208d21996643a204657a85a89bc72775fbc";
const hash = (data: Buffer) => createHash("sha256").update(data).digest("hex");
const jobId = "seed-20260723";
type Job = { _id: string; page: number; documents: number; chunks: number; status: string; offset?: number; owner?: string; until?: Date };
type Row = {
  id: string; symbol: string; title: string; issuingAuthority: string; field: string; scope: string;
  issueDate?: string; effectiveDate: string; expiryDate: string | null; sourceUrl: string; status: string;
  chunks: { article?: string; clause?: string; chapter?: string; point?: string; text: string; embedding: number[] }[];
};
export type Part = Omit<Row, "chunks" | "scope"> & Omit<Row["chunks"][number], "embedding"> &
  { _id: string; jurisdiction: string; vector: Buffer };
const jobs = () => mongoose.connection.db!.collection<Job>("legal_seed_jobs");
const parts = () => mongoose.connection.db!.collection<Part>("legal_seed_20260723");
const initial = { offset: 0, page: 0, documents: 0, chunks: 0, status: "idle" };
export async function seedStatus() {
  const job = await jobs().findOne({ _id: jobId }) || initial;
  return { available: job.status !== "idle" || !(await uploadPlan()).length, page: job.page, documents: job.documents, chunks: job.chunks + (job.offset || 0), status: job.status };
}

export async function readSelection(read = readPart, bucketName: "current" | "partial" = "current") {
  const raw = await read("manifest.json");
  if (hash(raw) !== digest) throw Error("Manifest");
  const manifest = JSON.parse(raw.toString());
  const selected = await read("selection.jsonl");
  if (hash(selected) !== manifest["selection.jsonl"].sha256) throw Error("Selection");
  const ids = new Map<number, string>();
  let lines = 0;
  for (let start = 0; start < selected.length;) {
    const end = selected.indexOf(10, start);
    const [id, page, index, bucket] = JSON.parse(selected.toString("utf8", start, end < 0 ? selected.length : end));
    if (bucket === bucketName) ids.set(page * 1000 + index, id);
    if (end < 0) break;
    start = end + 1;
    if (++lines % 2000 === 0) await yieldTurn();
  }
  if (ids.size !== (bucketName === "current" ? 53204 : 4967)) throw Error("Count");
  return { ids, manifest };
}

// Pull compressed slices only as the writer consumes rows. Never buffer a full
// decompressed shard or decode the text of excluded documents.
export async function* seedRows(page: number, selection: Awaited<ReturnType<typeof readSelection>>,
  source: (name: string) => AsyncIterable<Buffer> = slices) {
  yield* streamRows(page, selection, source, "effective");
}

// Consumers must not persist any rows until the entire shard checksum has passed.
export async function partialPage(page: number, selection: Awaited<ReturnType<typeof readSelection>>) {
  const verified: Row[] = [];
  for await (const row of streamRows(page, selection, slices, "partially_effective")) verified.push(row);
  return verified;
}

async function* streamRows(page: number, selection: Awaited<ReturnType<typeof readSelection>>,
  source: (name: string) => AsyncIterable<Buffer>, status: "effective" | "partially_effective") {
  const file = "rag/" + String(page).padStart(3, "0") + ".jsonl.gz";
  const digest = createHash("sha256");
  async function* verified() {
    for await (const bytes of source(file)) {
      digest.update(bytes);
      yield bytes;
    }
    if (digest.digest("hex") !== selection.manifest[file].sha256) throw Error("Checksum");
  }
  const compressed = Readable.from(verified(), { highWaterMark: 1 });
  const input = createGunzip();
  compressed.on("error", error => input.destroy(error));
  compressed.pipe(input);
  let line = 1;
  let fragments: Buffer[] = [];
  let length = 0;
  try {
    for await (const bytes of input) {
      let start = 0;
      while (start < bytes.length) {
        const newline = bytes.indexOf(10, start);
        const end = newline < 0 ? bytes.length : newline;
        const id = selection.ids.get(page * 1000 + line);
        if (id) {
          length += end - start;
          if (length > 4 * 1024 * 1024) throw Error("Oversized row");
          fragments.push(bytes.subarray(start, end));
        }
        if (newline < 0) break;
        start = newline + 1;
        line++;
        if (!id) continue;
        const row: Row = JSON.parse(Buffer.concat(fragments, length).toString());
        fragments = [];
        length = 0;
        if (row.id !== id || row.status !== status || !row.effectiveDate) throw Error("Record");
        yield row;
      }
    }
    if (length) throw Error("Incomplete line");
  } finally {
    compressed.destroy();
    input.destroy();
  }
}

export function reviewedArticles(row: Row) {
  const review=reviewById.get(row.id);
  if (!review || row.symbol !== review.symbol || row.status !== "partially_effective"
      || row.effectiveDate !== review.effectiveDate || row.expiryDate || row.issuingAuthority !== review.issuingAuthority) return [];
  const { id, symbol, title, issuingAuthority, field, issueDate, effectiveDate, expiryDate, status, sourceUrl } = row;
  return review.articles.flatMap(article => {
    const chunks = row.chunks.filter(chunk => chunk.article === article);
    if (!chunks.length) return [];
    // Keep the clause introducing a list together with all its lettered points.
    const text = chunks.map(c => (c.point ? c.point + ") " : c.clause ? c.clause + ". " : "") + c.text).join("\n");
    return [{ _id: id + ":" + article, id, symbol, title, issuingAuthority, field, issueDate, effectiveDate, expiryDate,
      status, jurisdiction: review.jurisdiction, sourceUrl, article, chapter: chunks[0].chapter, text,
      vector: Buffer.from(Float32Array.from(embedLegalText(text)).buffer) }];
  });
}

async function readReviewed({page,line,id,sha256}: SnapshotReview) {
  const selection = { ids: new Map([[page * 1000 + line, id]]), manifest: { ["rag/" + String(page).padStart(3,"0") + ".jsonl.gz"]: { sha256 } } };
  let result: Part[] = [];
  // Exhaust the stream before publishing anything so the checksum has passed.
  for await (const row of streamRows(page, selection, slices, "partially_effective")) result = reviewedArticles(row);
  return result;
}

const reviewed=new Map<string,Promise<Part[]>>();
export function loadReviewed(id:string) {
  const review=reviewById.get(id);
  if(!review) return Promise.resolve<Part[]>([]);
  const cached=reviewed.get(id);
  if(cached) return cached;
  const task=readReviewed(review).catch(()=>{
    console.warn("[LegalSeed] Cannot verify reviewed articles from shard",review.page);
    setTimeout(()=>reviewed.delete(id),30000).unref();
    return [];
  });
  reviewed.set(id,task);
  return task;
}

const batchSize = 50;
export async function pauseSeed() {
  await jobs().updateOne({ _id: jobId, status: "running" }, {
    $set: { status: "paused" }, $unset: { owner: "", until: "" },
  });
}

async function loadSeed(job: Job) {
  const lock = { _id: jobId, owner: job.owner };
  const save = async (status = "running") => {
    const result = await jobs().updateOne(lock, { $set: {
      status, page: job.page, offset: job.offset || 0, documents: job.documents, chunks: job.chunks, until: new Date(Date.now() + 180000),
    } });
    if (!result.matchedCount) throw Error("Lease");
  };
  try {
    const selection = await readSelection();
    await parts().createIndex({ text: "text", symbol: "text", title: "text" }, { default_language: "none" });
    for (; job.page < 171;) {
      let batch: Part[] = [];
      let documents = 0, chunks = 0;
      const resumeAt = job.offset || 0;
      const flush = async () => {
        if (!batch.length) return;
        const started = Date.now();
        await parts().bulkWrite(batch.map(part => ({ replaceOne: { filter: { _id: part._id }, replacement: part, upsert: true } })), { ordered: false });
        batch = [];
        job.offset = chunks;
        await save();
        // Leave time for interactive traffic and back off further on slow writes.
        await delay(Math.min(1500, Math.max(150, 2 * (Date.now() - started))));
      };
      for await (const row of seedRows(job.page, selection)) {
        documents++;
        const { id, symbol, title, issuingAuthority, field, effectiveDate, expiryDate, sourceUrl, status } = row;
        const jurisdiction = row.scope === "Địa phương" ? "local" : /^Bộ\s/i.test(issuingAuthority) ? "ministry" : "central";
        for (const [i, { embedding, ...chunk }] of row.chunks.entries()) {
          if (++chunks <= resumeAt) continue;
          if (embedding.length !== 96) throw Error("Vector");
          batch.push({ _id: id + ":" + i, id, symbol, title, issuingAuthority, field, effectiveDate, expiryDate,
            sourceUrl, status, jurisdiction, ...chunk, vector: Buffer.from(Float32Array.from(embedding).buffer) });
          if (batch.length >= batchSize) await flush();
        }
      }
      await flush();
      job.offset = 0;
      job.page++;
      job.documents += documents;
      job.chunks += chunks;
      await save();
    }
    if (job.documents !== 53204 || job.chunks !== 1886096 || await parts().countDocuments({}, { hint: "_id_" }) !== job.chunks) throw Error("Incomplete");
    await save("completed");
    invalidateCatalog();
    void import("./legal-directory").then(m => m.startDirectory(true))
      .catch(() => console.warn("[LegalSeed] Directory startup failed"));
  } catch (error) {
    if (error instanceof Error && error.message === "Lease") return;
    console.error("[LegalSeed]", error instanceof Error ? error.name : "Error", job.page);
    await jobs().updateOne(lock, { $set: { status: "failed" } });
  }
}

export async function startSeed(manual = false) {
  if (manual) await jobs().updateOne({ _id: jobId }, { $setOnInsert: initial }, { upsert: true });
  const job = await jobs().findOneAndUpdate({ _id: jobId, $or: [
    { status: "running", until: { $lt: new Date() } },
    ...(manual ? [{ status: { $in: ["idle", "failed", "paused"] } }] : []),
  ] }, { $set: { owner: randomUUID(), status: "running", until: new Date(Date.now() + 180000) } }, { returnDocument: "after" });
  if (job) void loadSeed(job).catch(() => console.error("[LegalSeed] Cannot save checkpoint"));
}

export type LegalTarget = { reviewedOverview?: boolean; checkSources?: boolean; listArticle?: boolean; ambiguous?: boolean; subjectOverview?: boolean; ids?: string[]; articles?: string[]; terms?: string[]; anchor?: string; phrase?: string };

import { chunkBoosts, vectorBoosts, vectorCandidates } from "./legal-semantic";

export async function blockedSourceIds(ids: string[]) {
  if (!ids.length) return new Set<string>();
  const pending = await mongoose.connection.db!.collection<{ _id: string; pending: boolean; excluded: boolean }>("legal_daily_queue")
    .find({ _id: { $in: ids }, $or: [{ pending: true }, { excluded: true }] }).project({ _id: 1 }).toArray();
  return new Set(pending.map((item) => String(item._id)));
}

export async function seedMatches(query: string, date: Date, filters: { jurisdiction?: string; field?: string; authority?: string }, target: LegalTarget = {}) {
  if (!mongoose.connection.db || !await jobs().findOne({ _id: jobId, status: "completed" })) return [];
  const day = date.toISOString().slice(0, 10);
  const literal = (value: string) => new RegExp(value.slice(0, 100).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
  if (target.ids && !target.ids.length) return [];
  // Resolve inferred labels (including body-only hints) before limiting hits.
  // Never replace the document's original field with a guessed label.
  const fieldIds=filters.field ? await catalogFieldIds(filters.field) : undefined;
  // Keep the bounded query selective while admitting QH candidates with stale metadata.
  // Recheck both filters against corrected metadata before scoring.
  const authority = filters.authority ? literal(filters.authority) : undefined;
  const sourceFilter = {
    ...(filters.jurisdiction && { jurisdiction: filters.jurisdiction }),
    ...(authority && { issuingAuthority: authority }),
  };
  const includeQH = (!filters.jurisdiction || filters.jurisdiction === "central") && (!authority || authority.test("Quốc hội"));
  // Each source owns the contiguous _id range "id:0" ... "id:N".
  const cursor = parts().find({
    status: { $ne: "partially_effective" },
    ...(!target.ids && { $text: { $search: target.anchor ?? query } }),
    $and: [
      ...(target.ids ? [{ $or: target.ids.map(id => ({ _id: { $gte: id + ":", $lt: id + ";" } })) }] : []),
      includeQH && (authority || filters.jurisdiction) ? { $or: [sourceFilter, { symbol: /\/QH\d+$/i }] } : sourceFilter,
    ],
    ...(target.articles && { article: { $in: target.articles } }),
    effectiveDate: { $lte: day }, $or: [{ expiryDate: null }, { expiryDate: { $gte: day } }],
    ...(fieldIds && { id: { $in: [...fieldIds] } }),
  }, { promoteBuffers: true, maxTimeMS: 4000 });
  const lexical = cursor.limit(target.ids && !target.terms ? 3000 : 300).toArray();
  const expand = async () => {
    if (process.env.LEGAL_VECTOR_SEARCH !== "true" || process.env.LEGAL_SEMANTIC_SEARCH !== "true"
      || !target.terms?.length || target.articles || target.phrase || target.checkSources) return [];
    const { rows: catalog } = await sharedCatalog();
    const allowed = new Set(catalog.filter(row => row.status === "effective" && eligible(row, day, filters)
      && (target.ids ? target.ids.includes(row.id) : filters.jurisdiction || row.jurisdiction !== "local"))
      .map(row => row.id));
    return vectorCandidates(query, allowed);
  };
  const [rows, dense] = await Promise.all([lexical, expand().catch(() => [])]);
  const bonuses = vectorBoosts(dense);
  const seen = new Set(rows.map(row => row._id));
  const extra = [...bonuses.keys()].filter(key => !seen.has(key));
  if (extra.length) {
    // The sidecar supplies no evidence. A published MongoDB row must still
    // exist and pass the same effective date, authority and live-source checks.
    const added = await parts().find({
      _id: { $in: extra }, status: "effective", effectiveDate: { $lte: day },
      $or: [{ expiryDate: null }, { expiryDate: { $gte: day } }],
      ...(fieldIds && { id: { $in: [...fieldIds] } }),
    }, { promoteBuffers: true, maxTimeMS: 1500 }).toArray().catch(() => []);
    rows.push(...added.filter(row => row._id.startsWith(row.id + ":")));
  }
  if (target.ids?.some(id=>reviewById.has(id)) && (target.articles?.length || target.reviewedOverview) && day <= new Date().toISOString().slice(0, 10)) {
    const supplement = (await Promise.all(target.ids.filter(id=>reviewById.has(id)).map(loadReviewed))).flat();
    for (const part of supplement) {
      if (part.effectiveDate > day || !part.article || (target.articles && !target.articles.includes(part.article))) continue;
      if (filters.jurisdiction && filters.jurisdiction !== part.jurisdiction) continue;
      if (fieldIds && !fieldIds.has(part.id)) continue;
      if (filters.authority && !literal(filters.authority).test(part.issuingAuthority)) continue;
      rows.push(part);
    }
  }
  if (!target.ids || target.ids.some(id => /^(legacy|partial):/.test(id))) {
    const catalog = await sharedCatalog();
    const allowed = (target.ids ?? [...catalog.approved]).filter(id => catalog.approved.has(id) && (!fieldIds || fieldIds.has(id)));
    rows.push(...await publishedMatches(query,day,filters,target,allowed));
  }
  if (!rows.length) return [];
  const ids = [...new Set(rows.map(r => r.id))];
  const newer = await LegalDocumentModel.find({ companyCode: { $in: ids.map(id => "@APIBOX:" + id) }, sourceSystem: "apibox", sourceDocumentId: { $in: ids } }).select("sourceDocumentId").lean();
  const hidden = await blockedSourceIds(ids);
  for (const row of newer) if (row.sourceDocumentId) hidden.add(row.sourceDocumentId);
  const boosts = dense.length ? bonuses : await chunkBoosts(query, ids.length === 1 && !hidden.has(ids[0]) ? ids[0] : undefined);
  const vector = embedLegalText(query);
  return rows.flatMap(({ id, vector: buffer, _id, effectiveDate, expiryDate, jurisdiction, ...part }) => {
    if (hidden.has(id)) return [];
    const verified = verifiedAuthority(part.symbol, part.title);
    if (verified) part.issuingAuthority = verified.issuingAuthority;
    if (filters.jurisdiction && filters.jurisdiction !== (verified?.jurisdiction ?? jurisdiction)) return [];
    if (authority && !authority.test(part.issuingAuthority)) return [];
    const relevance = naturalRelevance(target, part.text, part.title);
    if (relevance < 0) return [];
    const keywordScore = scoreLegalMatch(query, part.text, part.symbol + " " + part.title + " " + (part.article || ""));
    const embeddingScore = legalEmbeddingSimilarity(vector, Array.from(new Float32Array(Uint8Array.from(buffer).buffer)));
    const score = relevance + keywordScore + Math.max(0, embeddingScore) * 0.25;
    return score > 0 || target.listArticle ? [{ ...part, referenceId: id, effectiveDate, score: score + (boosts.get(_id) ?? 0), keywordScore, embeddingScore, versionNumber: 1, snapshot: true }] : [];
  });
}

type Entry = Pick<Part, "id" | "symbol" | "title" | "issuingAuthority" | "field" | "issueDate" | "effectiveDate" | "sourceUrl" | "status" | "jurisdiction">;

// Derived from the pinned ZIP by tools/build-legal-catalog.mjs. Only read
// after the publication job completes. Text and vectors stay in MongoDB.
async function loadMetadata() {
  const bytes = await readFile("server/assets/legal/catalog-20260723.json.gz");
  const catalog: { digest: string; entries: Entry[] } = JSON.parse((await promisify(gunzip)(bytes)).toString());
  if (catalog.digest !== digest || catalog.entries.length !== 53204) throw Error("Invalid legal catalog");
  const hints = await readFile("server/assets/legal/domains-20260723.json.gz")
    .then(bytes=>promisify(gunzip)(bytes))
    .then(bytes=>{
      const data: { digest:string; hints:Record<string,string[]> }=JSON.parse(bytes.toString());
      if(data.digest!==digest || !data.hints) throw Error("Invalid domain snapshot");
      return data.hints;
    })
    .catch(()=>{console.warn("[Legal] Domain hints unavailable. Using document titles.");return undefined;});
  for (const row of catalog.entries) {
    if(hints) seedDomains(row,hints[row.id] ?? []);
    const verified = verifiedAuthority(row.symbol, row.title);
    if (verified) Object.assign(row, verified);
  }
  return catalog.entries;
}

let metadata: Promise<Entry[]> | undefined;

export function mergeCatalog(seed: Entry[], updates: Entry[], blocked: Set<string>) {
  const entries = new Map(seed.map(row => [row.id, row]));
  for (const row of updates) entries.set(row.id, { ...row, ...verifiedAuthority(row.symbol, row.title) });
  for (const id of blocked) entries.delete(id);
  return Array.from(entries.values()).sort((a, b) => b.effectiveDate.localeCompare(a.effectiveDate) || a.id.localeCompare(b.id));
}

// A public index of identifiers only. No offline body is published by this lookup.
export async function ministryDirectory() {
  return metadata ??= loadMetadata().catch(error=>{metadata=undefined;throw error;});
}
async function buildCatalog() {
  const job = await jobs().findOne({ _id: jobId, status: "completed" });
  const seed = job ? await ministryDirectory() : [];
  const updates = await LegalDocumentModel.find({ companyCode: /^@APIBOX:/, sourceSystem: "apibox" })
    .select("companyCode sourceDocumentId symbol title issuingAuthority field issueDate effectiveDate sourceUrl status jurisdiction currentVersionId").lean();
  const excluded = await mongoose.connection.db!.collection<{ _id: string; pending: boolean; excluded: boolean }>("legal_daily_queue")
    .find({ $or: [{ pending: true }, { excluded: true }] }).project({ _id: 1 }).toArray();
  const blocked = new Set(excluded.map(item => String(item._id)));
  const published: Entry[] = [];
  for (const row of updates) {
    const id = row.sourceDocumentId;
    if (!id || row.companyCode !== "@APIBOX:" + id) continue;
    if (!row.currentVersionId) { blocked.add(id); continue; }
    published.push({ id, symbol: row.symbol, title: row.title, issuingAuthority: row.issuingAuthority,
      issueDate: row.issueDate?.toISOString().slice(0, 10), field: row.field || "", effectiveDate: row.effectiveDate?.toISOString().slice(0, 10) || "",
      sourceUrl: row.sourceUrl || "", status: row.status, jurisdiction: row.jurisdiction });
  }
  const supplement = job ? (await Promise.all(snapshotReviews.filter(r=>!blocked.has(r.id)).map(r=>loadReviewed(r.id)))).flat() : [];
  const unique=new Map(supplement.map(row=>[row.id,row]));
  for(const {id,symbol,title,issuingAuthority,field,issueDate,effectiveDate,sourceUrl,status,jurisdiction} of unique.values()) {
    published.unshift({id,symbol,title,issuingAuthority,field,issueDate,effectiveDate,sourceUrl,status,jurisdiction});
  }
  const reviewed = job ? await publishedEntries() : [];
  const approved = new Set(reviewed.map(row => row.id));
  const rows = mergeCatalog(seed, published.concat(reviewed), blocked);
  const versions = new Map(updates.filter(r => r.sourceDocumentId && r.companyCode === "@APIBOX:" + r.sourceDocumentId && r.currentVersionId)
    .map(r => [r.sourceDocumentId!, String(r.currentVersionId)]));
  // Supplemental texts have no headings in the original index. Cache only
  // search hints; publication and permissions are checked again at retrieval.
  const reviewedHeadings: [string,string,string][] = supplement.flatMap(row=>
    row.article && !versions.has(row.id) ? [[row.id,row.article,row.text.slice(0,160)]] : []);
  return { rows, versions, approved, reviewedHeadings, health: { approvedDocuments: approved.size, documents: rows.length, seedDocuments: job?.documents ?? 0, seedChunks: job?.chunks ?? 0 } };
}

let cache: ReturnType<typeof buildCatalog> | undefined;
const fieldCache=new WeakMap<Entry[],Map<string,Set<string>>>();
export async function catalogFieldIds(field:string) {
  const {rows}=await sharedCatalog();
  const fields=fieldCache.get(rows) ?? new Map<string,Set<string>>();
  const cached=fields.get(field);
  if(cached) return cached;
  const ids=new Set(rows.filter(row=>matchesField(row,field)).map(row=>row.id));
  if(fields.size>=12) fields.clear();
  fields.set(field,ids);
  fieldCache.set(rows,fields);
  return ids;
}
export function invalidateCatalog() { cache = undefined; }
export function sharedCatalog() {
  if (!cache) {
    cache = buildCatalog().then(value => {
      const active = cache;
      setTimeout(() => { if (cache === active) cache = undefined; }, 30000).unref();
      return value;
    }, error => { cache = undefined; throw error; });
  }
  return cache;
}
