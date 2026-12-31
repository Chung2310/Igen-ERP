import { it, expect, beforeAll, afterAll, vi } from "vitest";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { open } from "node:fs/promises";
import { gzipSync } from "node:zlib";
import { createHash } from "node:crypto";
import { ranges } from "./legal-seed-index";
import { uploadPart, seedMatches } from "./legal-seed";
import {
  uploadSupplement,
  queueSupplement,
  runSupplement,
} from "./legal-supplement";
import {
  queueBulk,
  bulkStatus,
  runBulk,
  template,
  storePartial,
} from "./legal-bulk";
import { reviewRecords, approvedParts } from "./legal-approved";
import { reviewDetail, decideReview } from "./legal-review";

vi.mock("../../../service/openrouter.service", () => ({
  openrouterChat: vi.fn(),
}));
let server: MongoMemoryServer;
const meta = {
  symbol: "99981/2020/QH14",
  title: "Luật đối chiếu thử nghiệm",
  issuingAuthority: "Quốc hội",
  issueDate: "2020-01-01",
  field: "Dữ liệu",
  effectiveDate: "2020-02-01",
  expiryDate: null,
  sourceUrl: "https://vbpl.vn/kiem-thu/9981",
  scope: "Trung ương",
};
const chunks = [1, 2].map((i) => ({
  article: "Điều " + i,
  text: "Nội dung kiểm thử số " + i,
  embedding: Array(96).fill(0),
}));
const confirm = { confirmed: true, note: "Kiểm tra dữ liệu thử nghiệm" };
const doc = {
  ...meta,
  id: "legacy:981",
  textHash: "c".repeat(64),
  status: "unknown",
  review: ["legacy_unverified"],
  chunks,
};
beforeAll(async () => {
  server = await MongoMemoryServer.create();
  await mongoose.connect(server.getUri());
  const db = mongoose.connection.db!;
  await db
    .collection<{
      _id: string;
      status: string;
      documents: number;
    }>("legal_seed_jobs")
    .insertOne({ _id: "seed-20260723", status: "completed", documents: 53204 });
  await db
    .collection("legal_seed_20260723")
    .createIndex({ text: "text" }, { default_language: "none" });
  const bytes = gzipSync(JSON.stringify(doc) + "\n");
  const hash = createHash("sha256").update(bytes).digest("hex");
  await uploadSupplement(hash, 0, 1, bytes);
  await queueSupplement([hash]);
  await runSupplement();
}, 90000);
afterAll(async () => {
  await mongoose.disconnect();
  await server?.stop();
});
it("recovers a scan at the legacy cursor, checks evidence, snapshots approvals and withdraws a batch", async () => {
  const jobs = mongoose.connection.db!.collection<{
    _id: string;
    next: number;
    until: Date;
    status: string;
  }>("legal_review_batches");
  const scan = await queueBulk({ mode: "scan" }, "one");
  await expect(queueBulk({ mode: "scan" }, "other")).rejects.toThrow();
  await jobs.updateOne(
    { _id: scan },
    { $set: { next: 171, until: new Date(0) } },
  );
  await runBulk();
  const list = await template();
  expect(list.items[0].id).toBe(doc.id);
  const items = [
    {
      ...list.items[0],
      ...meta,
      jurisdiction: "central",
      fullTextVerified: true,
    },
  ];
  await expect(queueBulk({ mode: "verify", items }, "one")).rejects.toThrow();
  for (const patch of [
    { sourceUrl: "https://vbpl.vn.invalid/doc/1" },
    { textHash: "bad" },
    { revision: 7 },
    { title: "khác" },
  ]) {
    await queueBulk(
      { mode: "verify", items: [{ ...items[0], ...patch }], ...confirm },
      "one",
    );
    await runBulk();
    expect((await bulkStatus()).recent[0].skipped).toBe(1);
    expect((await reviewDetail(doc.id)).revision).toBe(0);
  }
  const verify = await queueBulk({ mode: "verify", items, ...confirm }, "one");
  await runBulk();
  expect((await bulkStatus()).totals.ready).toBe(1);
  expect(await approvedParts(doc.id)).toEqual([]);
  await expect(
    queueBulk({ mode: "publish", parent: verify, count: 2, ...confirm }, "two"),
  ).rejects.toThrow();
  const publish = await queueBulk(
    { mode: "publish", parent: verify, count: 1, ...confirm },
    "two",
  );
  await runBulk();
  expect(await approvedParts(doc.id)).toHaveLength(2);
  await queueBulk(
    { mode: "withdraw", parent: publish, count: 1, ...confirm },
    "two",
  );
  await runBulk();
  expect(await approvedParts(doc.id)).toEqual([]);
  expect((await reviewDetail(doc.id)).status).toBe("withdrawn");
}, 60000);
it("requires explicit article scope and never returns omitted articles", async () => {
  const r = {
    ...meta,
    symbol: "99982/2020/QH14",
    sourceUrl: "https://vbpl.vn/test/9982",
    id: "982",
    chunks,
    status: "partially_effective",
  };
  await storePartial([r]);
  await storePartial([r]);
  const id = "partial:982";
  const decision = {
    ...confirm,
    ...r,
    revision: 0,
    jurisdiction: "central",
    status: "published",
  };
  await expect(decideReview(id, decision, "one")).rejects.toThrow(/Chọn/);
  await expect(
    decideReview(id, { ...decision, articles: ["Điều 9"] }, "one"),
  ).rejects.toThrow();
  await decideReview(id, { ...decision, articles: ["Điều 1"] }, "one");
  expect((await approvedParts(id)).map((r) => r.article)).toEqual(["Điều 1"]);
  for (const n of [1, 2]) {
    const result = await seedMatches(
      "Nội dung kiểm thử",
      new Date("2026-12-30"),
      {},
      { ids: [id], articles: ["Điều " + n], listArticle: true },
    );
    expect(result.length).toBe(n === 1 ? 1 : 0);
  }
}, 60000);
it.runIf(process.env.LEGAL_ORIGINAL_ZIP)(
  "scans all verified seed pages and locates 78/2015/QH13",
  async () => {
    const fd = await open(process.env.LEGAL_ORIGINAL_ZIP!, "r");
    try {
      for (const [i, [, offset, size]] of ranges.entries()) {
        const buffer = Buffer.alloc(size);
        await fd.read(buffer, 0, size, offset);
        expect(await uploadPart(i, buffer)).toBe(true);
      }
    } finally {
      await fd.close();
    }
    const before = await reviewRecords().countDocuments({ partial: true });
    await queueBulk({ mode: "scan" }, "one");
    await runBulk();
    expect((await bulkStatus()).recent[0]).toMatchObject({ status: "done" });
    expect(await reviewRecords().countDocuments({ partial: true })).toBe(
      before + 4967,
    );
    const target = await reviewDetail("partial:70817");
    expect(target.symbol).toBe("78/2015/QH13");
    expect(target.chunks.some((c) => c.article === "Điều 30")).toBe(true);
  },
  600000,
);
const reply = (record: typeof doc, id: string, code: string) =>
  new Response(
    JSON.stringify({
      success: true,
      data: {
        id,
        lang: "vi",
        status: "Publish",
        docNum: record.symbol,
        agencyName: record.issuingAuthority,
        issueDate: record.issueDate,
        effFrom: record.effectiveDate,
        docGroup: "VBQPPL",
        effStatus: {
          name: code === "CHL" ? "Còn hiệu lực" : "Hết hiệu lực toàn bộ",
          code,
        },
        documentIssues: [{ agencyName: record.issuingAuthority }],
        documentMajors: [{ name: record.field }],
        hasContent: true,
        documentContent: {
          id,
          content:
            "<p>Điều 1. Nội dung kiểm thử số 1</p><p>Điều 2. Nội dung kiểm thử số 2</p>",
        },
      },
    }),
  );

it("stops on rate limits, resumes, and checks live effect again before publication", async () => {
  const record = {
    ...doc,
    id: "legacy:983",
    symbol: "99983/2020/QH14",
    textHash: "f".repeat(64),
  };
  const bytes = gzipSync(JSON.stringify(record) + "\n");
  const hash = createHash("sha256").update(bytes).digest("hex");
  await uploadSupplement(hash, 0, 1, bytes);
  await queueSupplement([hash]);
  await runSupplement();
  await reviewRecords().updateOne(
    { _id: record.id },
    { $set: { group: "check" } },
  );
  const input = {
    mode: "official",
    confirmed: true,
    lookup: record.symbol + " | 983",
  };
  await expect(
    queueBulk({ ...input, confirmed: false }, "viewer"),
  ).rejects.toThrow();
  await expect(
    queueBulk(
      { ...input, lookup: record.symbol + " | https://vbpl.vn/983" },
      "viewer",
    ),
  ).rejects.toThrow();
  const read = vi
    .fn()
    .mockResolvedValueOnce(new Response("wait", { status: 429 }));
  read
    .mockResolvedValueOnce(reply(record, "983", "CHL"))
    .mockResolvedValueOnce(reply(record, "983", "HHL"));
  vi.stubGlobal("fetch", read);
  try {
    const batch = await queueBulk(input, "one");
    await runBulk();
    expect((await bulkStatus()).recent[0]).toMatchObject({
      status: "failed",
      next: 0,
    });
    await queueBulk({ mode: "resume", parent: batch }, "one");
    await runBulk();
    expect((await bulkStatus()).recent[0]).toMatchObject({
      status: "done",
      verified: 1,
      matched: 1,
    });
    expect((await reviewDetail(record.id)).group).toBe("ready");
    expect(await approvedParts(record.id)).toEqual([]);
    await queueBulk(
      { mode: "publish", parent: batch, count: 1, ...confirm },
      "two",
    );
    await runBulk();
    expect((await bulkStatus()).recent[0]).toMatchObject({
      skipped: 1,
      status: "done",
    });
    expect((await reviewDetail(record.id)).group).toBe("check");
    expect(await approvedParts(record.id)).toEqual([]);
    expect(read).toHaveBeenCalledTimes(3);
  } finally {
    vi.unstubAllGlobals();
  }
}, 60000);

it("continues past 200, respects rate limits and resumes publication without duplicating decisions", async () => {
  const records = reviewRecords();
  await records.updateMany(
    { status: "review" },
    { $set: { group: "blocked" } },
  );
  const record = {
    ...doc,
    id: "legacy:15749",
    symbol: "99984/2020/QH14",
    textHash: "d".repeat(64),
  };
  const bytes = gzipSync(JSON.stringify(record) + "\n");
  const hash = createHash("sha256").update(bytes).digest("hex");
  await uploadSupplement(hash, 0, 1, bytes);
  await queueSupplement([hash]);
  await runSupplement();
  await records.updateOne({ _id: record.id }, { $set: { group: "check" } });
  const row = (await records.findOne({ _id: record.id }))!;
  await records.insertMany(
    Array.from({ length: 200 }, (_, i) => ({
      ...row,
      _id: "legacy:100000000" + i,
      symbol: "1/TB-VPCP",
      identity: "prior" + i,
      sourceCheck: {
        at: new Date(),
        batch: "prior",
        outcome: "source" as const,
        reason: "prior",
      },
    })),
  );
  const input = { mode: "continuous", confirmed: true, autoPublish: true };
  await expect(
    queueBulk({ ...input, autoPublish: false }, "one"),
  ).rejects.toThrow();
  const parent = await queueBulk(input, "one");
  await queueBulk({ mode: "pause", parent, confirmed: true }, "one");
  expect((await bulkStatus()).recent[0].status).toBe("paused");
  await queueBulk({ mode: "resume", parent }, "one");
  const fetchMock = vi
    .fn()
    .mockResolvedValueOnce(reply(record, "19055", "CHL"))
    .mockResolvedValueOnce(
      new Response("", { status: 429, headers: { "retry-after": "180" } }),
    )
    .mockResolvedValueOnce(reply(record, "19055", "CHL"));
  vi.stubGlobal("fetch", fetchMock);
  try {
    await runBulk();
    const status = (await bulkStatus()).recent[0];
    expect(status).toMatchObject({
      status: "running",
      previous: 200,
      next: 200,
      total: 201,
      retries: 1,
    });
    expect(status.retryAt!.getTime()).toBeGreaterThan(Date.now() + 150000);
    expect((await reviewDetail(record.id)).group).toBe("ready");
    await runBulk();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const jobs = mongoose.connection.db!.collection<{
      _id: string;
      until: Date;
    }>("legal_review_batches");
    await jobs.updateOne({ _id: parent }, { $set: { until: new Date(0) } });
    await Promise.all([runBulk(), runBulk()]);
    const result = await bulkStatus();
    expect(result.recent[0]).toMatchObject({
      status: "done",
      published: 1,
      next: 201,
    });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls[0][0]).toContain("/doc/19055");
    expect(await approvedParts(record.id)).toHaveLength(2);
    const batch = (await records.findOne({ _id: record.id }))!.batch;
    expect(result.available).toContainEqual({
      id: batch,
      mode: "withdraw",
      count: 1,
    });
    await queueBulk(
      { mode: "withdraw", parent: batch, count: 1, ...confirm },
      "one",
    );
    await runBulk();
    expect(await approvedParts(record.id)).toEqual([]);
  } finally {
    vi.unstubAllGlobals();
  }
}, 60000);

it("revisits a prior portal result on explicit resume without resetting the cursor or double counting", async () => {
  const records = reviewRecords();
  await records.updateMany(
    { status: "review" },
    { $set: { group: "blocked" } },
  );
  const rec = {
    ...doc,
    id: "legacy:10807",
    symbol: "357/1999/QĐ-TCBĐ",
    textHash: "a".repeat(64),
  };
  const bytes = gzipSync(JSON.stringify(rec) + "\n");
  const hash = createHash("sha256").update(bytes).digest("hex");
  await uploadSupplement(hash, 0, 1, bytes);
  await queueSupplement([hash]);
  await runSupplement();
  const parent = "old-suspended";
  await records.updateOne(
    { _id: rec.id },
    {
      $set: {
        group: "check",
        revision: 1,
        sourceCheck: {
          at: new Date(),
          batch: parent,
          outcome: "source",
          reason: "portal",
          url: "https://vanban.chinhphu.vn/?pageid=27160&docid=123",
        },
      },
    },
  );
  await mongoose.connection
    .db!.collection<{ _id: string; [key: string]: unknown }>(
      "legal_review_batches",
    )
    .insertOne({
      _id: parent,
      mode: "continuous",
      created: new Date(),
      status: "paused",
      next: 1,
      total: 1,
      offset: 1,
      items: [],
      cursor: rec.id,
      end: rec.id,
      matched: 1,
      skipped: 0,
      actor: "one",
      note: "test",
      failures: [],
    });
  const f = vi.fn().mockResolvedValueOnce(reply(rec, "86894", "HHL"));
  vi.stubGlobal("fetch", f);
  try {
    await queueBulk({ mode: "resume", parent }, "one");
    await runBulk();
    expect((await bulkStatus()).recent[0]).toMatchObject({
      next: 1,
      total: 1,
      status: "done",
      matched: 1,
      published: 0,
    });
    expect(f).toHaveBeenCalledTimes(1);
    expect((await records.findOne({ _id: rec.id }))?.sourceCheck).toMatchObject(
      { officialId: "86894", outcome: "inactive" },
    );
  } finally {
    vi.unstubAllGlobals();
  }
}, 30000);

it("uses only the official portal when a year-qualified symbol has no ZIP mapping", async () => {
  const symbol = "99985/2020/QH14";
  const fetchMock = vi.fn().mockImplementation(async (url: string) => {
    if (url !== "https://vanban.chinhphu.vn/") throw Error("unexpected host");
    return new Response('<input name="example$txtSearchKeyword" />');
  });
  vi.stubGlobal("fetch", fetchMock);
  try {
    const records = reviewRecords();
    await records.updateMany(
      { status: "review" },
      { $set: { group: "blocked" } },
    );
    await records.insertOne({
      _id: "legacy:985",
      symbol,
      group: "check",
      status: "review",
      page: "test",
      line: 1,
      title: doc.title,
      issueDate: doc.issueDate,
      issuingAuthority: doc.issuingAuthority,
      textHash: doc.textHash,
      identity: "no-hint",
    });
    await queueBulk(
      { mode: "continuous", confirmed: true, autoPublish: true },
      "one",
    );
    await runBulk();
    expect(fetchMock.mock.calls.map((c) => c[0])).toEqual([
      "https://vanban.chinhphu.vn/",
      "https://vanban.chinhphu.vn/",
    ]);
    expect(await records.findOne({ symbol })).toMatchObject({
      status: "review",
      sourceCheck: { outcome: "unmatched" },
    });
  } finally {
    vi.unstubAllGlobals();
  }
}, 30000);
