import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { MongoMemoryServer } from "mongodb-memory-server";
import mongoose from "mongoose";
import { findLegalMatches, legalAnswerSources } from "../router";
import { readPublished } from "./legal-reader";

vi.mock("../../../middleware/auth", () => ({ requirePermission: () => () => {} }));
vi.mock("../../../service/openrouter.service", () => ({ openrouterChat: vi.fn() }));

const source = {
  document: {
    id: "185659", symbol: "135/2025/QH15", title: "Luật Xây dựng số 135/2025/QH15",
    issuingAuthority: "Bộ Xây dựng", jurisdiction: "ministry", status: "effective",
    sourceUrl: "https://thuvienphapluat.io.vn/van-ban/185659/luat-xay-dung-so-135-2025-qh15",
    effectiveDate: "2026-07-01", issueDate: "2025-12-10", field: "",
  },
  parts: [
    { article: "Điều 1", text: "Phạm vi điều chỉnh của Luật Xây dựng" },
    { article: "Điều 48", clause: "3", text: "Khởi công xây dựng công trình nhà ở riêng lẻ" },
    { article: "Điều 94", clause: "1", text: "Hiệu lực thi hành Luật Xây dựng" },
  ],
};

let mongo: MongoMemoryServer;
beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  const db = mongoose.connection.db!;
  const { id, effectiveDate, issueDate, ...metadata } = source.document;
  const companyCode = "@APIBOX:" + id;
  const documentId = new mongoose.Types.ObjectId();
  const versionId = new mongoose.Types.ObjectId();
  const effectiveFrom = new Date(effectiveDate);
  await db.collection("legalreferencedocuments").insertOne({
    ...metadata, companyCode, _id: documentId, sourceSystem: "apibox", sourceDocumentId: id,
    effectiveDate: effectiveFrom, issueDate: new Date(issueDate), currentVersionId: versionId,
  });
  await db.collection("legalreferenceversions").insertOne({
    companyCode, documentId, _id: versionId, lifecycleStatus: "current", extractionStatus: "indexed",
    versionNumber: 1, effectiveFrom,
  });
  await db.collection("legalreferencechunks").insertMany(source.parts.map((part, chunkIndex) => ({
    ...part, companyCode, documentId, versionId, publicApiBoxId: id, chunkIndex, effectiveFrom,
    issuingAuthority: metadata.issuingAuthority, sourceUrl: metadata.sourceUrl, status: metadata.status,
  })));
}, 60000);

afterAll(async () => {
  await mongoose.disconnect();
  await mongo?.stop();
});

const date = new Date("2026-12-29");
const question = "bộ luật nào quy định về việc xây nhà sau năm 2026";
it("uses the published construction law even if APIBox names the ministry", async () => {
  const hits = await findLegalMatches(question, date, {});
  const sources = legalAnswerSources(question, hits);
  expect(sources.length).toBeGreaterThan(0);
  expect(sources.every((s) => s.symbol === "135/2025/QH15" && s.issuingAuthority === "Quốc hội")).toBe(true);
  expect(sources.some((s) => s.article === "Điều 48" && s.clause === "3")).toBe(true);
  expect((await readPublished("185659"))?.document).toMatchObject({ jurisdiction: "central", issuingAuthority: "Quốc hội" });
});
it("uses the same corrected authority for explicit lookups and filters", async () => {
  const query = "Khoản 3 Điều 48 Luật Xây dựng số 135/2025/QH15 quy định gì?";
  const hits = await findLegalMatches(query, date, { jurisdiction: "central", authority: "Quốc hội" });
  expect(hits[0]).toMatchObject({ article: "Điều 48", clause: "3", issuingAuthority: "Quốc hội" });
  for (const filters of [{ jurisdiction: "ministry" }, { jurisdiction: "local" }, { authority: "Bộ Xây dựng" }]) {
    expect(await findLegalMatches(query, date, filters)).toEqual([]);
  }
});
