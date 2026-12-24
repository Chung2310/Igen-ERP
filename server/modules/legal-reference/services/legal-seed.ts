import mongoose from "mongoose";
import { createHash, randomUUID } from "node:crypto";
import { ranges } from "./legal-seed-index";
import { inflateRawSync, createGunzip } from "node:zlib";
import { createInterface } from "node:readline";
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
async function readPart(name: string) {
  const chunks: Buffer[] = [];
  for (const [file, , , key] of ranges) {
    if (file !== name) continue;
    const part = await files().findOne({ _id: key }, { promoteBuffers: true });
    if (!part || hash(part.bytes) !== key) throw Error("Upload");
    chunks.push(part.bytes);
  }
  const packed = Buffer.concat(chunks);
  return name === "selection.jsonl" ? inflateRawSync(packed, { maxOutputLength: 6000000 }) : packed;
}
const digest = "a0ee93e5b2aacf71a518e8127f503208d21996643a204657a85a89bc72775fbc";
const hash = (data: Buffer) => createHash("sha256").update(data).digest("hex");
const jobId = "seed-20260723";
type Job = { _id: string; page: number; documents: number; chunks: number; status: string; owner?: string; until?: Date };
type Row = {
  id: string; symbol: string; title: string; issuingAuthority: string; field: string; scope: string;
  effectiveDate: string; expiryDate: string | null; sourceUrl: string; status: string;
  chunks: { article?: string; clause?: string; chapter?: string; point?: string; text: string; embedding: number[] }[];
};
type Part = Omit<Row, "chunks" | "scope"> & Omit<Row["chunks"][number], "embedding"> &
  { _id: string; jurisdiction: string; vector: Buffer };
const jobs = () => mongoose.connection.db!.collection<Job>("legal_seed_jobs");
const parts = () => mongoose.connection.db!.collection<Part>("legal_seed_20260723");
const initial = { page: 0, documents: 0, chunks: 0, status: "idle" };
export async function seedStatus() {
  const job = await jobs().findOne({ _id: jobId }) || initial;
  return { available: (await files().countDocuments()) === new Set(ranges.map(r => r[3])).size, page: job.page, documents: job.documents, chunks: job.chunks, status: job.status };
}

export async function readSelection(read = readPart) {
  const raw = await read("manifest.json");
  if (hash(raw) !== digest) throw Error("Manifest");
  const manifest = JSON.parse(raw.toString());
  const selected = await read("selection.jsonl");
  if (hash(selected) !== manifest["selection.jsonl"].sha256) throw Error("Selection");
  const ids = new Map<string, string>();
  for (const line of selected.toString().trim().split("\n")) {
    const [id, page, index, bucket] = JSON.parse(line);
    if (bucket === "current") ids.set(page + ":" + index, id);
  }
  if (ids.size !== 53204) throw Error("Count");
  return { ids, manifest };
}

export async function* seedRows(page: number, selection: Awaited<ReturnType<typeof readSelection>>, read = readPart) {
  const file = "rag/" + String(page).padStart(3, "0") + ".jsonl.gz";
  const packed = await read(file);
  if (hash(packed) !== selection.manifest[file].sha256) throw Error("Checksum");
  const input = Readable.from([packed]).pipe(createGunzip());
  let line = 0;
  for await (const value of createInterface({ input, crlfDelay: Infinity })) {
    const id = selection.ids.get(page + ":" + ++line);
    if (!id) continue;
    const row: Row = JSON.parse(value);
    if (row.id !== id || row.status !== "effective" || !row.effectiveDate) throw Error("Record");
    yield row;
  }
}

async function loadSeed(job: Job) {
  const lock = { _id: jobId, owner: job.owner };
  const save = async (status = "running") => {
    const result = await jobs().updateOne(lock, { $set: {
      status, page: job.page, documents: job.documents, chunks: job.chunks, until: new Date(Date.now() + 180000),
    } });
    if (!result.matchedCount) throw Error("Lease");
  };
  try {
    const selection = await readSelection();
    await parts().createIndex({ text: "text", symbol: "text", title: "text" }, { default_language: "none" });
    for (; job.page < 171;) {
      let batch: Part[] = [];
      let documents = 0, chunks = 0;
      const flush = async () => {
        if (!batch.length) return;
        await parts().bulkWrite(batch.map(part => ({ replaceOne: { filter: { _id: part._id }, replacement: part, upsert: true } })), { ordered: false });
        batch = [];
        if (!(await jobs().updateOne(lock, { $set: { until: new Date(Date.now() + 180000) } })).matchedCount) throw Error("Lease");
      };
      for await (const row of seedRows(job.page, selection)) {
        documents++;
        const { id, symbol, title, issuingAuthority, field, effectiveDate, expiryDate, sourceUrl, status } = row;
        const jurisdiction = row.scope === "Địa phương" ? "local" : /^Bộ\s/i.test(issuingAuthority) ? "ministry" : "central";
        for (const [i, { embedding, ...chunk }] of row.chunks.entries()) {
          if (embedding.length !== 96) throw Error("Vector");
          batch.push({ _id: id + ":" + i, id, symbol, title, issuingAuthority, field, effectiveDate, expiryDate,
            sourceUrl, status, jurisdiction, ...chunk, vector: Buffer.from(Float32Array.from(embedding).buffer) });
          chunks++;
          if (batch.length >= 300) await flush();
        }
      }
      await flush();
      job.page++;
      job.documents += documents;
      job.chunks += chunks;
      await save();
    }
    if (job.documents !== 53204 || job.chunks !== 1886096 || await parts().countDocuments() !== job.chunks) throw Error("Incomplete");
    await save("completed");
  } catch (error) {
    console.error("[LegalSeed]", error instanceof Error ? error.name : "Error", job.page);
    await jobs().updateOne(lock, { $set: { status: "failed" } });
  }
}

export async function startSeed(manual = false) {
  if (manual) await jobs().updateOne({ _id: jobId }, { $setOnInsert: initial }, { upsert: true });
  const job = await jobs().findOneAndUpdate({ _id: jobId, $or: [
    { status: "running", until: { $lt: new Date() } },
    ...(manual ? [{ status: { $in: ["idle", "failed"] } }] : []),
  ] }, { $set: { owner: randomUUID(), status: "running", until: new Date(Date.now() + 180000) } }, { returnDocument: "after" });
  if (job) void loadSeed(job).catch(() => console.error("[LegalSeed] Cannot save checkpoint"));
}

export async function seedMatches(query: string, date: Date, filters: { jurisdiction?: string; field?: string; authority?: string }) {
  if (!mongoose.connection.db || !await jobs().findOne({ _id: jobId, status: "completed" })) return [];
  const day = date.toISOString().slice(0, 10);
  const literal = (value: string) => new RegExp(value.slice(0, 100).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
  const rows = await parts().find({
    $text: { $search: query }, effectiveDate: { $lte: day }, $or: [{ expiryDate: null }, { expiryDate: { $gte: day } }],
    ...(filters.jurisdiction && { jurisdiction: filters.jurisdiction }),
    ...(filters.field && { field: literal(filters.field) }),
    ...(filters.authority && { issuingAuthority: literal(filters.authority) }),
  }, { promoteBuffers: true, maxTimeMS: 4000 }).sort({ score: { $meta: "textScore" } }).limit(150).toArray();
  if (!rows.length) return [];
  const ids = rows.map(r => r.id);
  const newer = await LegalDocumentModel.find({ sourceSystem: "apibox", sourceDocumentId: { $in: ids } }).select("sourceDocumentId").lean();
  const hidden = new Set(newer.map(r => r.sourceDocumentId));
  const pending = await mongoose.connection.db!.collection<{ _id: string; pending: boolean; excluded: boolean }>("legal_daily_queue")
    .find({ _id: { $in: ids }, $or: [{ pending: true }, { excluded: true }] }).project({ _id: 1 }).toArray();
  for (const item of pending) hidden.add(String(item._id));
  const vector = embedLegalText(query);
  return rows.flatMap(({ id, vector: buffer, _id, effectiveDate, expiryDate, jurisdiction, ...part }) => {
    if (hidden.has(id)) return [];
    const keywordScore = scoreLegalMatch(query, part.text, part.symbol + " " + part.title + " " + (part.article || ""));
    const embeddingScore = legalEmbeddingSimilarity(vector, Array.from(new Float32Array(Uint8Array.from(buffer).buffer)));
    const score = keywordScore + Math.max(0, embeddingScore) * 0.25;
    return score > 0 ? [{ ...part, score, keywordScore, embeddingScore, versionNumber: 1, snapshot: true }] : [];
  });
}
