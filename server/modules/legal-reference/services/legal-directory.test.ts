import { afterAll, beforeAll, expect, it } from "vitest";
import { MongoMemoryServer } from "mongodb-memory-server";
import mongoose from "mongoose";
import {
  changeCandidates,
  directoryTarget,
  directoryPacing,
  directoryChanges,
  directoryStatus,
  startDirectory,
  pauseDirectory,
} from "./legal-directory";
import { invalidateCatalog } from "./legal-seed";
import { legalMetrics, recordLegalMetric } from "./legal-metrics";
import { rankNatural } from "./legal-ranking";
import { modelUsage, observeModelUsage } from "../../../service/model-usage";

const targetId = "00000000-0000-4000-8000-000000000001";
let mongo: MongoMemoryServer;
beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  const db = mongoose.connection.db!;
  for (const id of [targetId, "200", "300"]) {
    const companyCode = id === "300" ? "PRIVATE" : "@APIBOX:" + id;
    const documentId = new mongoose.Types.ObjectId();
    const versionId = new mongoose.Types.ObjectId();
    const base = { companyCode, documentId, versionId };
    const effectiveDate = new Date("2024-01-01");
    await db.collection("legalreferencedocuments").insertOne({
      companyCode,
      _id: documentId,
      currentVersionId: versionId,
      sourceDocumentId: id,
      symbol: (id === targetId ? "100" : id) + "/2023/QH15",
      title: id === targetId ? "Luật Thử nghiệm" : "Luật sửa đổi " + id,
      issuingAuthority: "Quốc hội",
      sourceSystem: "apibox",
      jurisdiction: "central",
      status: "effective",
      sourceUrl: "https://vbpl-bientap-gateway.moj.gov.vn/api/qtdc/public/doc/" + id,
      effectiveDate,
    });
    await db.collection("legalreferenceversions").insertOne({
      ...base,
      _id: versionId,
      lifecycleStatus: "current",
      extractionStatus: "indexed",
      versionNumber: 1,
      effectiveFrom: effectiveDate,
    });
    await db.collection("legalreferencechunks").insertOne({
      ...base,
      publicApiBoxId: id,
      chunkIndex: 0,
      article: "Điều 1",
      status: "effective",
      text: id === "200" ? "Sửa đổi khoản 2 Điều 1 của Luật số 100/2023/QH15" : "Điều 1. Quản lý chất lượng nguồn nước",
    });
  }
  invalidateCatalog();
}, 60000);
afterAll(async () => {
  await mongoose.disconnect();
  await mongo?.stop();
});

it("indexes published shared versions, follows changes and respects pending status", async () => {
  expect(await startDirectory(true)).toBe(true);
  expect(await startDirectory()).toBe(false);
  await expect
    .poll(directoryStatus, { timeout: 10000 })
    .toMatchObject({ status: "completed", processed: 2, indexed: 2, passed: 2, links: 1 });
  const q = "quản lý chất lượng nguồn nước";
  expect(await directoryTarget(q, "2026-12-29", {})).toMatchObject({ ids: [targetId], articles: ["Điều 1"] });
  expect(await directoryTarget(q, "2022-12-29", {})).toBeUndefined();
  expect(await directoryTarget(q, "2026-12-29", { jurisdiction: "local" })).toBeUndefined();
  expect(await directoryChanges(targetId)).toMatchObject([{id:"200",action:"amends"}]);
  expect(await directoryChanges(targetId,"")).toEqual([]);
  expect(await directoryChanges(targetId, "Điều 1")).toMatchObject([{ id: "200", action: "amends", targetClause: "2" }]);
  // A directory built before canonicalization may still use a partial key.
  const directory=mongoose.connection.db!.collection<{_id:string;changes:{targetId:string}[]}>("legal_article_directory");
  await directory.updateOne({_id:"200"},{$set:{"changes.0.targetId":"partial:"+targetId}});
  expect(await directoryChanges(targetId, "Điều 1")).toMatchObject([{id:"200",action:"amends"}]);
  expect(await directoryChanges("partial:"+targetId, "Điều 1")).toEqual([]);
  await mongoose.connection
    .db!.collection<{ _id: string; pending: boolean }>("legal_daily_queue")
    .insertOne({ _id: "200", pending: true });
  expect(await directoryChanges(targetId, "Điều 1")).toEqual([]);
  expect(await directoryChanges(targetId)).toEqual([]);
  await pauseDirectory();
  expect((await directoryStatus())?.status).toBe("completed");
});
it("treats reviewed scopes of one law as aliases without merging different laws",()=>{
  const law={id:"139264",symbol:"45/2019/QH14",title:"Bộ luật Lao động"};
  const alias={...law,id:"partial:139264",title:"Bộ luật Lao động số 45/2019/QH14"};
  const parts=[{article:"Điều 3",text:"Sửa đổi khoản 2 Điều 10 của Bộ luật Lao động"}];
  for(const records of [[law,alias],[alias,law],[alias]]) {
    expect(changeCandidates(parts,records)).toMatchObject([{targetId:"139264",targetArticle:"Điều 10"}]);
  }
  expect(changeCandidates(parts,[law,alias,{...law,id:"999",symbol:"999/2012/QH13"}])).toEqual([]);
});
it("preserves Vietnamese point labels and stops inheriting unknown subjects", () => {
  const doc = { id: "100", title: "Luật Thử nghiệm", symbol: "100/2023/QH15" };
  expect(
    changeCandidates(
      [
        { article: "Điều 2", text: "Sửa đổi một số điều của Luật Thử nghiệm" },
        { article: "Điều 2", clause: "1", text: "Bãi bỏ điểm đ khoản 2a Điều 20" },
        { article: "Điều 2", clause: "2", text: "Thay thế khoản 3 Điều 4 của Luật khác" },
      ],
      [doc],
    ),
  ).toMatchObject([{ targetArticle: "Điều 20", targetClause: "2a", targetPoint: "đ", action: "repeals" }]);
});
it("ignores references inside the replacement text when locating an amendment", () => {
  const doc = { id: "100", title: "Luật Thử nghiệm", symbol: "100/2023/QH15" };
  const links = changeCandidates(
    [
      { article: "Điều 4", text: "Sửa đổi, bổ sung một số điều của Luật Thử nghiệm" },
      { article: "Điều 4", clause: "4", text: "Sửa đổi, bổ sung một số khoản của Điều 20 như sau:" },
      {
        article: "Điều 4",
        clause: "4",
        point: "b",
        text: "Sửa đổi, bổ sung khoản 8 như sau: “8. Xem Điều 23 của Luật khác.”",
      },
    ],
    [doc],
  );
  expect(links[1]).toMatchObject({ targetArticle: "Điều 20", targetClause: "8", point: "b" });
});
it("does not infer repeal from a cross reference", () => {
  const doc = { id: "100", title: "Luật Thử nghiệm", symbol: "100/2023/QH15" };
  expect(changeCandidates([{ article: "Điều 2", text: "Căn cứ Điều 1 của Luật Thử nghiệm" }], [doc])).toEqual([]);
});
it("isolates model usage, excludes other days and reports a bounded p95", async () => {
  const usage = { calls: 0, priced: 0, cost: 0 };
  modelUsage.run(usage, () => {
    observeModelUsage(0.05);
    observeModelUsage(undefined);
  });
  observeModelUsage(0.07);
  const now = new Date("2026-12-28T17:01:00Z");
  await recordLegalMetric("answer", "unverified", 501, usage, now);
  await recordLegalMetric("answer", "empty", 65000, usage, new Date(+now - 120000));
  const stats = await legalMetrics(now);
  expect(stats).toMatchObject({
    day: "2026-12-29",
    answer: { requests: 1, unverified: 1, p95: 750, priced: 1, cost: 0.05, calls: 2 },
    month: { requests: 2, p95: -1, empty: 1 },
    search: { requests: 0, p95: null },
  });
});
it("prefers a directly relevant national source for an unscoped question", () => {
  const row = {
    score: 1,
    title: "Đăng ký khai sinh",
    text: "Đăng ký khai sinh",
    symbol: "1/2025/QH15",
    issuingAuthority: "Quốc hội",
  };
  const local = { ...row, score: 1.2, symbol: "01/2026/QĐ-UBND" };
  expect(rankNatural("đăng ký khai sinh", ["dang", "ky", "khai", "sinh"], [local, row], true)[0]).toBe(row);
  expect(rankNatural("đăng ký khai sinh", ["dang", "ky", "khai", "sinh"], [local, row], false)[0]).toBe(local);
});

it("reduces directory reads during import and lets interactive requests run after a slow batch", () => {
  expect(directoryPacing(false, 1)).toEqual({parallel: 2, waitMs: 100});
  expect(directoryPacing(true, 1)).toEqual({parallel: 1, waitMs: 500});
  expect(directoryPacing(true, 800).waitMs).toBe(800);
  expect(directoryPacing(false, 5000).waitMs).toBe(2000);
});
