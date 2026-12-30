import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { MongoMemoryServer } from "mongodb-memory-server";
import mongoose from "mongoose";
import { LegalDocumentModel } from "../models/legal-reference.model";
import { runDaily, scheduledDay, dailyStatus, toggleDaily } from "./legal-daily";
import { reviewedArticles, seedRows, pauseSeed, startSeed, seedStatus, uploadPlan, uploadPart, seedMatches, mergeCatalog } from "./legal-seed";

let mongo: MongoMemoryServer;
beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
}, 60000);
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  await mongoose.disconnect();
  await mongo?.stop();
});

it("limits the partially effective snapshot to reviewed articles and preserves point labels", () => {
  const row = { id: "139264", symbol: "45/2019/QH14", title: "Bộ luật Lao động", issuingAuthority: "Quốc hội",
    field: "", scope: "", status: "partially_effective", effectiveDate: "2021-01-01", expiryDate: null, sourceUrl: "test",
    chunks: [
      { article: "Điều 115", clause: "1", text: "Mở đầu", embedding: [] },
      { article: "Điều 115", clause: "1", point: "a", text: "Nội dung", embedding: [] },
      { article: "Điều 116", text: "Chưa rà soát", embedding: [] },
    ] };
  expect(reviewedArticles(row)).toMatchObject([{ article: "Điều 115", text: "1. Mở đầu\na) Nội dung",
    status: "partially_effective", symbol: row.symbol }]);
  for (const change of [{ id: "other" }, { symbol: "other" }, { status: "expired" }, { expiryDate: "2025-01-01" }]) {
    expect(reviewedArticles({ ...row, ...change })).toEqual([]);
  }
});

it("gates the new day at 02:00 in Vietnam", () => {
  expect(scheduledDay(new Date("2026-12-24T18:59:59Z"))).toBe("");
  expect(scheduledDay(new Date("2026-12-24T19:00:00Z"))).toBe("2026-12-25");
});

it("rejects corrupt slices and skips previously saved parts", async () => {
  const plan = await uploadPlan();
  expect(await uploadPart(0, Buffer.alloc(plan[0].length))).toBe(false);
  expect(await uploadPart(-1, Buffer.alloc(0))).toBe(false);
  const { ranges } = await import("./legal-seed-index");
  await mongoose.connection.db!.collection<{ _id: string }>("legal_seed_upload").insertOne({ _id: ranges[0][3] });
  expect(await uploadPlan()).toEqual(plan.slice(1));
});

it("streams split UTF-8 records, ignores excluded lines and verifies the compressed shard", async () => {
  const row = { id: "42", title: "Nghị định", status: "effective", effectiveDate: "2026-01-02" };
  const packed = gzipSync("excluded\n" + JSON.stringify(row) + "\n");
  const manifest = { "rag/001.jsonl.gz": { sha256: createHash("sha256").update(packed).digest("hex") } };
  async function* source() {
    for (let i = 0; i < packed.length; i += 5) yield packed.subarray(i, i + 5);
  }
  async function collect() {
    const results = [];
    for await (const value of seedRows(1, { ids: new Map([[1002, "42"]]), manifest }, source)) results.push(value);
    return results;
  }
  expect(await collect()).toEqual([row]);
  manifest["rag/001.jsonl.gz"].sha256 = "invalid";
  await expect(collect()).rejects.toThrow("Checksum");
});

it("revokes the worker lease on pause and retains its batch across scheduler ticks", async () => {
  const db = mongoose.connection.db!;
  const jobs = db.collection<{ _id: string; status: string; owner: string; page: number; chunks: number; offset: number; until: Date }>("legal_seed_jobs");
  await jobs.insertOne({ _id: "seed-20260723", owner: "old", status: "running", page: 2, chunks: 5000, offset: 50, until: new Date(0) });
  await pauseSeed();
  await startSeed(false);
  expect(await seedStatus()).toMatchObject({ status: "paused", page: 2, chunks: 5050 });
  expect(await jobs.findOne({ owner: "old" })).toBeNull();
  await jobs.deleteOne({ _id: "seed-20260723" });
});

it("keeps the snapshot private until published and filters the effective date", async () => {
  const db = mongoose.connection.db!;
  const parts = db.collection("legal_seed_20260723");
  await parts.createIndex({ text: "text" }, { default_language: "none" });
  await parts.insertOne({ id: "1", text: "nghỉ phép", symbol: "A", title: "B", effectiveDate: "2026-01-01", vector: Buffer.alloc(384) });
  expect(await seedMatches("phép", new Date("2026-01-02"), {})).toEqual([]);
  await db.collection<{ _id: string; status: string }>("legal_seed_jobs").insertOne({ _id: "seed-20260723", status: "completed" });
  expect(await seedMatches("phép", new Date("2025-01-02"), {})).toEqual([]);
  // A company copy cannot hide or replace the shared record.
  await LegalDocumentModel.collection.insertOne({ companyCode: "A", sourceSystem: "apibox", sourceDocumentId: "1", symbol: "A" });
  expect(await seedMatches("phép", new Date("2026-01-02"), {})).toMatchObject([{ symbol: "A", snapshot: true }]);
});

it("scans both scopes and only requests supported detail IDs", async () => {
  vi.stubEnv("APIBOX_API_KEY", "test-only");
  const fetchMock = vi.fn(async (url: string) => {
    if (url.includes("document/")) return Response.json({ id: 8, hasContent: false });
    return Response.json({ items: [{ id: 8 }, { id: "uuid" }, { id: 9, hasContent: false }] });
  });
  vi.stubGlobal("fetch", fetchMock);
  expect(await runDaily(true, new Date(Date.now() - 86400000))).toBe(true);
  await vi.waitFor(async () => expect((await dailyStatus()).running).toBe(false), { timeout: 25000 });
  expect(fetchMock).toHaveBeenCalledTimes(5);
  expect(fetchMock.mock.calls[0][0]).toContain("scope=tw");
  expect(fetchMock.mock.calls[1][0]).toContain("scope=dp");
  expect(fetchMock.mock.calls[4][0]).toContain("document/8");
  expect((await dailyStatus()).pending).toBe(0);
}, 30000);

it("runs once across concurrent workers and honors APIBox backoff", async () => {
  vi.stubEnv("APIBOX_API_KEY", "test-only");
  const fetchMock = vi.fn(async () => new Response("", { status: 429, headers: { "retry-after": "604800" } }));
  vi.stubGlobal("fetch", fetchMock);
  await toggleDaily(false);
  expect(await runDaily(true)).toBe(false);
  await toggleDaily(true);
  const started = await Promise.all([runDaily(true), runDaily(true)]);
  expect(started.sort()).toEqual([false, true]);
  await vi.waitFor(async () => expect((await dailyStatus()).history[0]?.requests).toBe(1), { timeout: 6000 });
  expect(await runDaily(true)).toBe(false);
  expect(await runDaily(true, new Date(Date.now() + 86400000))).toBe(false);
  expect(fetchMock).toHaveBeenCalledOnce();
}, 9000);

it("replaces seed entries with central updates and hides excluded or pending documents", () => {
  const row = { id: "1", symbol: "A", title: "Initial", issuingAuthority: "", field: "", effectiveDate: "2026-01-01",
    sourceUrl: "", status: "effective", jurisdiction: "central" };
  const update = { ...row, title: "Updated" };
  expect(mergeCatalog([row, { ...row, id: "2" }], [update], new Set(["2"]))).toEqual([update]);
});
