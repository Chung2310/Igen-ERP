import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { MongoMemoryServer } from "mongodb-memory-server";
import mongoose from "mongoose";
import { findLegalMatches } from "../router";
import { sharedCatalog } from "./legal-seed";

vi.mock("../../../middleware/auth", () => ({ requirePermission: () => () => {} }));
vi.mock("../../../service/openrouter.service", () => ({ openrouterChat: vi.fn() }));

let mongo: MongoMemoryServer;
const date = new Date("2026-07-23");
beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  const db = mongoose.connection.db!;
  await db.collection<{ _id: string; status: string }>("legal_seed_jobs")
    .insertOne({ _id: "seed-20260723", status: "completed" });
  const sample = { symbol: "91/2015/QH13", title: "Bộ luật Dân sự", id: "95942", effectiveDate: "2017-01-01",
    article: "Điều 117", text: "Giao dịch dân sự", vector: Buffer.alloc(384) };
  await db.collection<typeof sample & { _id: string }>("legal_seed_20260723").insertMany([
    { ...sample, _id: "95942:0" },
    { ...sample, _id: "95942:1", article: "Điều 118" },
    { ...sample, _id: "959420:0", id: "959420", symbol: "Khác" },
  ]);
}, 60000);
afterAll(async () => {
  await mongoose.disconnect();
  await mongo?.stop();
});

it("uses the published catalog without scanning the chunk collection", async () => {
  const { rows } = await sharedCatalog();
  expect(rows).toHaveLength(53204);
  expect(rows.find(row => row.symbol === "293/2025/NĐ-CP")?.id).toBe("183939");
  expect(rows.some(row => row.symbol === "45/2019/QH14")).toBe(false);
});

it("matches an exact source and article without a text index", async () => {
  for (const q of ["Điều 117 Bộ luật Dân sự 2015", "Điều 117 của 91/2015/QH13"]) {
    const results = await findLegalMatches(q, date, {});
    expect(results).toMatchObject([{ article: "Điều 117", symbol: "91/2015/QH13", snapshot: true }]);
  }
});

it("does not cite another source when the requested law, date or article is unavailable", async () => {
  for (const q of ["Điều 105 Bộ luật Lao động 2019", "Điều 9999 của 91/2015/QH13", "45/2019/QH14"]) {
    expect(await findLegalMatches(q, date, {})).toEqual([]);
  }
  expect(await findLegalMatches("91/2015/QH13", new Date("2015-01-01"), {})).toEqual([]);
});

it("keeps the source but switches article in a follow-up", async () => {
  const hits = await findLegalMatches("Câu hỏi trước: Điều 117 của 91/2015/QH13\nCâu hỏi tiếp: Còn Điều 118?", date, {});
  expect(hits).toMatchObject([{ article: "Điều 118", symbol: "91/2015/QH13" }]);
});
