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
    .collection<{ _id: string; status: string; documents: number }>(
      "legal_seed_jobs",
    )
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
