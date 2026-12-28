import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { MongoMemoryServer } from "mongodb-memory-server";
import mongoose from "mongoose";
import { findLegalMatches } from "../router";
import { naturalTarget, naturalRelevance } from "./legal-natural";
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
    { ...sample, _id: "95942:2", article: "Điều 119", text: "Hình thức giao dịch dân sự" },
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

it("ranks the regional wage table from the central APIBox update and ignores the replaced ZIP copy", async () => {
  const db = mongoose.connection.db!;
  const companyCode = "@APIBOX:183939";
  const documentId = new mongoose.Types.ObjectId();
  const versionId = new mongoose.Types.ObjectId();
  const effectiveFrom = new Date("2026-01-01");
  const sourceUrl = "https://example.org/183939";
  await db.collection("legalreferencedocuments").insertOne({
    _id: documentId, companyCode, sourceSystem: "apibox", sourceDocumentId: "183939",
    symbol: "293/2025/NĐ-CP", title: "Nghị định số 293/2025/NĐ-CP Quy định mức lương tối thiểu",
    jurisdiction: "central", status: "effective", issuingAuthority: "Chính phủ", currentVersionId: versionId, effectiveDate: effectiveFrom,
  });
  await db.collection("legalreferenceversions").insertOne({
    _id: versionId, companyCode, documentId, versionNumber: 1, extractionStatus: "indexed", lifecycleStatus: "current", effectiveFrom,
  });
  const base = { companyCode, documentId, versionId, publicApiBoxId: "183939", status: "effective", effectiveFrom, sourceUrl };
  await db.collection("legalreferencechunks").insertMany([
    { ...base, chunkIndex: 0, article: "Điều 1", text: "Phạm vi điều chỉnh mức lương tối thiểu vùng I năm 2026" },
    { ...base, chunkIndex: 1, article: "Điều 3", clause: "1", text: "Mức lương tối thiểu tháng và giờ. Vùng I 5.310.000 25.500" },
  ]);
  await db.collection<{ _id: string; id: string; effectiveDate: string; text: string }>("legal_seed_20260723")
    .insertOne({ _id: "183939:0", id: "183939", effectiveDate: "2026-01-01", text: "Lương tối thiểu từ ZIP" });
  for (const question of ["Mức lương tối thiểu vùng I năm 2026 là bao nhiêu?", "luong toi thieu vung 1"]) {
    const hits = await findLegalMatches(question, date, {});
    expect(hits[0]).toMatchObject({ symbol: "293/2025/NĐ-CP", article: "Điều 3", clause: "1", sourceUrl });
    expect(hits.every(hit => hit.sourceUrl === sourceUrl)).toBe(true);
  }
  expect(await findLegalMatches("Lương tối thiểu vùng I", date, { jurisdiction: "local" })).toEqual([]);
});

it("keeps general civil questions on the relevant article and respects explicit references", async () => {
  const question = "Một giao dịch dân sự có hiệu lực khi đáp ứng những điều kiện gì?";
  for (const [q, article] of [[question, "Điều 117"], ["giao dich dan su bang loi noi co hop le khong", "Điều 119"],
    ["Điều 118 " + question, "Điều 118"]]) {
    expect(await findLegalMatches(q, date, {})).toMatchObject([{ article, symbol: "91/2015/QH13" }]);
  }
  expect(await findLegalMatches(question, date, { jurisdiction: "local" })).toEqual([]);
});

it.each([
  ["Thời gian làm việc bình thường tối đa một ngày và một tuần là bao nhiêu?", ["Điều 105"]],
  ["Người lao động kết hôn có được nghỉ hưởng lương không?", ["Điều 115"]],
  ["Làm việc 12 năm thì được bao nhiêu ngày phép năm?", ["Điều 113", "Điều 114"]],
])("only selects the applicable labour code for %s", (q, articles) => {
  const row = { id: "1", title: "Bộ luật Lao động", symbol: "45/2019/QH14", effectiveDate: "2021-01-01",
    status: "effective", field: "", jurisdiction: "central", issuingAuthority: "Quốc hội" };
  const other = { ...row, id: "2", symbol: "10/2012/QH13" };
  expect(naturalTarget(q, [other, row], date, {})).toEqual({ ids: ["1"], articles });
  expect(naturalTarget(q, [other], date, {}).ids).toEqual([]);
  expect(naturalTarget(q, [row], new Date("2020-01-01"), {}).ids).toEqual([]);
});

it("does not substitute sector allowances for general annual leave when the code is absent", async () => {
  expect(await findLegalMatches("Nhân viên văn phòng làm đủ 12 tháng được nghỉ phép năm bao nhiêu ngày?", date, {})).toEqual([]);
});

it("narrows other topics by title, effective date and agency, without relying on document numbers", () => {
  const row = { id: "1", title: "Bảo hiểm xã hội", effectiveDate: "2024-01-01",
    status: "effective", field: "", jurisdiction: "central", issuingAuthority: "Quốc hội" };
  const rows = [{ ...row, id: "2", effectiveDate: "2027-01-01" }, { ...row, id: "3", issuingAuthority: "Khác" }, row];
  const target = naturalTarget("Cho tôi hỏi về bảo hiểm xã hội", rows, date, { authority: "Quốc hội" });
  expect(target.ids).toEqual(["1"]);
  expect(naturalRelevance(target, "Thời gian đóng bảo hiểm xã hội", row.title)).toBeGreaterThan(0);
  expect(naturalRelevance(target, "Nội dung khác", row.title)).toBeLessThan(0);
});

it("bounds body-only search and handles a missing topic without querying every word", () => {
  expect(naturalTarget("tôi được nghỉ thai sản bao nhiêu ngày?", [], date, {}).anchor).toBe("nghỉ");
  expect(naturalTarget("tôi được bao nhiêu?", [], date, {}).ids).toEqual([]);
});
