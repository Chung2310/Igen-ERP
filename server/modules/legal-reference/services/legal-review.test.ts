import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { MongoMemoryServer } from "mongodb-memory-server";
import mongoose from "mongoose";
import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import { decideReview, reviewDetail, reviewList } from "./legal-review";
import {
  queueSupplement,
  runSupplement,
  uploadSupplement,
} from "./legal-supplement";
import { findLegalMatches } from "../router";
import { sharedCatalog, seedMatches } from "./legal-seed";
import { directoryTarget } from "./legal-directory";

vi.mock("../../../middleware/auth", () => ({
  requirePermission: () => () => {},
}));
vi.mock("../../../service/openrouter.service", () => ({
  openrouterChat: vi.fn(),
}));
let mongo: MongoMemoryServer;
const row = {
  id: "legacy:901",
  symbol: "99991/2020/QH14",
  issueDate: "2020-01-01",
  title: "Luật thử nghiệm quản lý dữ liệu mẫu",
  issuingAuthority: "Quốc hội",
  textHash: "c".repeat(64),
  status: "unknown",
  review: ["legacy_unverified"],
  chunks: [
    {
      article: "Điều 7",
      clause: "1",
      text: "Điều 7. Điều kiện khai thác dữ liệu mẫu. Nội dung thử nghiệm.",
      embedding: Array(96).fill(0),
    },
  ],
};
const input = {
  revision: 0,
  status: "published",
  confirmed: true,
  note: "Đã kiểm tra nguồn mẫu",
  field: "Thử nghiệm",
  jurisdiction: "central",
  sourceUrl: "https://vanban.chinhphu.vn/?pageid=27160&docid=154592",
  effectiveDate: "2020-02-01",
};
const question = "Điều 7 của 99991/2020/QH14 quy định gì?";
const day = new Date("2026-12-30");
beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  const db = mongoose.connection.db!;
  await db
    .collection<{ _id: string; status: string; documents: number }>(
      "legal_seed_jobs",
    )
    .insertOne({ _id: "seed-20260723", status: "completed", documents: 53204 });
  await db
    .collection("legal_seed_20260723")
    .createIndex({ text: "text" }, { default_language: "none" });
  const bytes = gzipSync(
    [row, { ...row, id: "legacy:902", symbol: "99992/2020/QH14" }]
      .map((v) => JSON.stringify(v) + "\n")
      .join(""),
  );
  const hash = createHash("sha256").update(bytes).digest("hex");
  await uploadSupplement(hash, 0, 1, bytes);
  await queueSupplement([hash]);
  await runSupplement();
}, 90000);
afterAll(async () => {
  await mongoose.disconnect();
  await mongo?.stop();
});
it("keeps raw ZIP data private until a verified decision, retrieves it and honors withdrawal", async () => {
  expect((await reviewList("review", row.symbol, "")).items).toHaveLength(1);
  expect((await reviewDetail(row.id)).chunks[0]).not.toHaveProperty(
    "embedding",
  );
  expect(await findLegalMatches(question, day, {})).toEqual([]);
  for (const patch of [
    { confirmed: false },
    { sourceUrl: "https://vanban.chinhphu.vn/" },
    { sourceUrl: input.sourceUrl.replace("https:", "http:") },
    { sourceUrl: input.sourceUrl.replace(".vn/", ".vn.example.org/") },
    { sourceUrl: input.sourceUrl.replace("154592", "abc") },
    { sourceUrl: input.sourceUrl + "&docid=12" },
    { effectiveDate: "2020-02-31" },
    { sourceUrl: "https://vbpl.vn.example.org/fake" },
    { sourceUrl: "https://vbpl.vn@fake.test/a" },
    { expiryDate: "2021-01-01" },
    { revision: 1 },
  ]) {
    await expect(
      decideReview(row.id, { ...input, ...patch }, "actor"),
    ).rejects.toThrow();
  }
  await decideReview(row.id, input, "actor");
  await expect(
    decideReview(row.id, { ...input, status: "rejected" }, "other"),
  ).rejects.toThrow();
  expect((await sharedCatalog()).health.approvedDocuments).toBe(1);
  const results = await findLegalMatches(question, day, {});
  expect(results[0]).toMatchObject({
    symbol: row.symbol,
    article: "Điều 7",
    clause: "1",
    sourceUrl: input.sourceUrl,
  });
  expect(await findLegalMatches(question, new Date("2020-01-09"), {})).toEqual(
    [],
  );
  expect(
    await findLegalMatches(question, day, { jurisdiction: "local" }),
  ).toEqual([]);
  expect(
    await directoryTarget("điều kiện khai thác dữ liệu mẫu", "2026-12-30", {}),
  ).toMatchObject({ ids: [row.id] });
  expect(
    (await seedMatches("khai thác dữ liệu mẫu", day, {})).some(
      (v) => v.referenceId === row.id,
    ),
  ).toBe(true);
  await expect(decideReview("legacy:902", input, "actor")).rejects.toThrow();
  await decideReview(
    row.id,
    { ...input, status: "withdrawn", revision: 1 },
    "actor",
  );
  expect(await findLegalMatches(question, day, {})).toEqual([]);
  expect((await reviewList("withdrawn", "", "")).items[0].revision).toBe(2);
  expect(
    await directoryTarget("điều kiện khai thác dữ liệu mẫu", "2026-12-30", {}),
  ).toBeUndefined();
}, 60000);
it("persists only one concurrent decision and can return a rejected item to review", async () => {
  const reject = { ...input, status: "rejected" };
  const decisions = await Promise.allSettled(
    ["one", "two"].map((actor) => decideReview("legacy:902", reject, actor)),
  );
  expect(decisions.filter((x) => x.status === "fulfilled")).toHaveLength(1);
  await decideReview(
    "legacy:902",
    { ...input, revision: 1, status: "review" },
    "actor",
  );
  expect((await reviewDetail("legacy:902")).status).toBe("review");
});
