import { articleHistory, savedDocuments, saveDocument, readPublished } from "./legal-reader";
import { parseReference, resolveReference } from "./legal-target";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { MongoMemoryServer } from "mongodb-memory-server";
import mongoose from "mongoose";
import { findLegalMatches, legalAnswerContext, legalAnswerSources, legalSourceContext } from "../router";
import { matchTopicHeadings, topicHints, naturalTarget, naturalRelevance } from "./legal-natural";
import { sharedCatalog } from "./legal-seed";
import { matchesField, inferDomains } from "./legal-domains";

vi.mock("../../../middleware/auth", () => ({ requirePermission: () => () => {} }));
vi.mock("../../../service/openrouter.service", () => ({ openrouterChat: vi.fn() }));

it("never substitutes a same-number resolution for a missing act", () => {
  const row = {id:"a",symbol:"100/2015/QH13",title:"Nghị quyết số 100/2015/QH13",issuingAuthority:"Quốc hội",jurisdiction:"central"};
  for (const query of ["Bộ luật Hình sự số 100/2015/QH13","Luật số 100/2015/QH13"]) {
    expect(resolveReference(parseReference(query), [row], query).ids).toEqual([]);
  }
  const query="Nghị quyết 100/2015/QH13";
  expect(resolveReference(parseReference(query), [row], query).ids).toEqual(["a"]);
});

let mongo: MongoMemoryServer;
const date = new Date("2026-07-23");
beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  const db = mongoose.connection.db!;
  await db.collection<{ _id: string; status: string }>("legal_seed_jobs")
    .insertOne({ _id: "seed-20260723", status: "completed" });
  const sample = { symbol: "91/2015/QH13", title: "Bộ luật Dân sự", id: "95942", effectiveDate: "2017-01-01",
    sourceUrl: "https://example.org/95942", article: "Điều 117", text: "Giao dịch dân sự", vector: Buffer.alloc(384) };
  await db.collection<typeof sample & { _id: string }>("legal_seed_20260723").insertMany([
    { ...sample, _id: "95942:0" },
    { ...sample, _id: "95942:1", article: "Điều 118" },
    { ...sample, _id: "95942:2", article: "Điều 119", text: "Hình thức giao dịch dân sự" },
    { ...sample, _id: "70827:0", id: "70827", article: "Điều 1", sourceUrl: "https://example.org/70827" },
    { ...sample, _id: "95942:3", article: "Điều 1" },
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

it("uses inferred fields for catalog references and live passages without relaxing other filters",async()=>{
  const q="Điều 117 của 91/2015/QH13";
  for(const field of ["Dân sự","dan su"]) {
    expect(await findLegalMatches(q,date,{field})).toMatchObject([{referenceId:"95942",article:"Điều 117"}]);
  }
  expect(await findLegalMatches(q,date,{field:"Cư trú"})).toEqual([]);
  expect(await findLegalMatches(q,date,{field:"Dân sự",jurisdiction:"local"})).toEqual([]);
});
it("can retrieve a document tagged only from its body through the same catalog filter",async()=>{
  const {rows}=await sharedCatalog();
  const row=rows.find(r=>r.id==="132488")!;
  expect(row.field).toBe("Chưa phân loại");
  expect(inferDomains(row.title)).toEqual([]);
  expect(matchesField(row,"Nông nghiệp")).toBe(true);
  const chunks=mongoose.connection.db!.collection<{_id:string;id:string}>("legal_seed_20260723");
  const key=row.id+":0";
  const chunk={...row,_id:key,article:"Điều 1",text:"Nội dung kiểm thử",vector:Buffer.alloc(384)};
  await chunks.insertOne(chunk);
  try {
    const q="Điều 1 của văn bản tại "+row.sourceUrl;
    expect(await findLegalMatches(q,date,{field:"Nông nghiệp"})).toMatchObject([{referenceId:row.id}]);
    expect(await findLegalMatches(q,date,{field:"Bảo hiểm"})).toEqual([]);
  } finally {
    await chunks.deleteOne({_id:key});
  }
});
it("matches an exact source and article without a text index", async () => {
  for (const q of ["Điều 117 Bộ luật Dân sự 2015", "Điều 117 của 91/2015/QH13"]) {
    const results = await findLegalMatches(q, date, {});
    const context = legalSourceContext({ ...results[0], citation: "[1]" });
    expect(context).toContain("Bộ luật Dân sự");
    expect(context).toContain("bản trích ngày 23/07/2026");
    expect(context).toContain("ngày hiệu lực văn bản theo danh mục 01/01/2017");
    expect(legalSourceContext({ ...results[0], citation: "[1]", effectiveDate: undefined })).not.toContain("ngày hiệu lực");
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

it("finds the governing construction law for colloquial questions without falling back to local decisions", async () => {
  const { rows } = await sharedCatalog();
  const q = "bộ luật nào quy định về việc xây nhà sau năm 2026";
  const asOf = new Date("2026-12-29");
  const law = rows.find(r => r.id === "185659")!;
  expect(law).toMatchObject({ symbol: "135/2025/QH15", jurisdiction: "central", issuingAuthority: "Quốc hội" });
  for (const question of [q, "Xay nha nam 2027 theo luat nao?", "Văn bản nào quy định xây dựng nhà ở riêng lẻ?"]) {
    expect(naturalTarget(question, rows, asOf, {}).ids).toEqual([law.id]);
  }
  expect(naturalTarget(q, [], asOf, {}).ids).toEqual([]);
  expect(naturalTarget(q, rows, asOf, { jurisdiction: "local" }).ids).toEqual([]);
  expect(naturalTarget(q, rows, new Date("2025-12-01"), {}).ids).toEqual([]);
  expect(naturalTarget("Luật nào về xây nhà máy?", rows, asOf, {}).subjectOverview).toBeFalsy();
  const db = mongoose.connection.db!;
  const fragments = [["1"], ["48", "3"], ["48", "1", "b"], ["94", "1"], ["94", "2"], ["48", "2", "a"]];
  await db.collection<typeof law & { _id: string; article: string; text: string }>("legal_seed_20260723").insertMany(fragments.map(([article, clause, point], i) => ({
    ...law, _id: law.id + ":" + i, article: "Điều " + article, clause, point,
    issuingAuthority: "Bộ Xây dựng", jurisdiction: "ministry", text: ["Phạm vi điều chỉnh", "Khởi công xây dựng nhà ở riêng lẻ", "Điều kiện xây dựng nhà ở riêng lẻ", "Hiệu lực thi hành", "Hiệu lực thi hành riêng", "Thủ tục dành cho công trình cảng biển"][i], vector: Buffer.alloc(384),
  })));
  const hits = await findLegalMatches(q, asOf, { authority: "Quốc hội", jurisdiction: "central" });
  expect(hits).toHaveLength(5);
  expect(hits.every(m => m.symbol === law.symbol && m.issuingAuthority === "Quốc hội")).toBe(true);
  expect(hits.some(m => m.article === "Điều 48" && m.clause === "3")).toBe(true);
  expect(hits.some(m => m.point === "a")).toBe(false);
});

it("returns ordered public text and isolates personal notes by both company and user",async()=>{
  const read=await readPublished("185659");
  expect(read?.parts.map(p=>p.article)).toEqual(["Điều 1","Điều 48","Điều 48","Điều 94","Điều 94","Điều 48"]);
  expect(read?.parts[0]).not.toHaveProperty("vector");
  expect(await readPublished("private")).toBeUndefined();
  const owner={companyCode:"A",userId:"u"};
  expect(await saveDocument(owner,"185659","riêng",true)).toBe(true);
  expect(await savedDocuments(owner)).toMatchObject([{note:"riêng",following:true,changed:false}]);
  const collection = mongoose.connection.db!.collection("legalreferencedocuments");
  const inserted = await collection.insertOne({companyCode:"@APIBOX:185659",sourceSystem:"apibox",
    sourceDocumentId:"185659",currentVersionId:new mongoose.Types.ObjectId()});
  try {
    expect(await savedDocuments(owner)).toMatchObject([{changed:true}]);
    expect(await saveDocument(owner,"185659","cũ",true,read?.revision)).toBe(false);
    expect(await savedDocuments(owner)).toMatchObject([{changed:true,note:"riêng"}]);
  } finally {
    await collection.deleteOne({_id:inserted.insertedId});
  }
  expect(await savedDocuments({...owner,userId:"v"})).toEqual([]);
  expect(await savedDocuments({...owner,companyCode:"B"})).toEqual([]);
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
    const context = legalSourceContext({ ...hits[0], citation: "[1]" });
    expect(context).toContain("ngày hiệu lực văn bản theo danh mục 01/01/2026");
    expect(context).not.toContain("23/07/2026");
    expect(hits.every(hit => hit.sourceUrl === sourceUrl)).toBe(true);
  }
  expect(await findLegalMatches("Lương tối thiểu vùng I", date, { jurisdiction: "local" })).toEqual([]);

  const accepted = new mongoose.Types.ObjectId();
  const rejected = new mongoose.Types.ObjectId();
  const versions = db.collection("legalreferenceversions");
  await versions.updateOne({ _id: versionId }, { $set: { versionNumber: 3, supersedesVersionId: accepted } });
  const old = { companyCode, documentId, extractionStatus: "indexed", lifecycleStatus: "superseded",
    effectiveFrom: new Date("2025-01-01"), effectiveTo: new Date("2025-12-31T23:59:59.999Z") };
  await versions.insertMany([
    { ...old, _id: accepted, versionNumber: 1 },
    { ...old, _id: rejected, versionNumber: 2 },
  ]);
  const past = { ...base, article: "Điều 3", clause: "1", chunkIndex: 0, effectiveFrom: old.effectiveFrom };
  await db.collection("legalreferencechunks").insertMany([
    { ...past, versionId: accepted, text: "Mức lương tối thiểu vùng I bản trước" },
    { ...past, versionId: rejected, text: "Mức lương tối thiểu vùng I đã từ chối" },
  ]);
  expect((await readPublished("183939"))?.versions.map((v) => v.number)).toEqual([3, 1]);
  expect(await readPublished("183939", 2)).toBeUndefined();
  expect(await articleHistory("183939", "Điều 3")).toMatchObject([
    { number: 1, state: "present" }, { number: 3, state: "changed" },
  ]);
  expect(await articleHistory("183939", "Điều 1")).toMatchObject([
    { number: 1, state: "missing" }, { number: 3, state: "present" },
  ]);
  expect(await articleHistory("183939", "Điều 999")).toBeUndefined();
  const historical = await findLegalMatches("Điều 3 Nghị định 293/2025/NĐ-CP", new Date("2025-12-01"), {});
  expect(historical.map((m) => m.text)).toEqual(["Mức lương tối thiểu vùng I bản trước"]);
  const queue = db.collection<{ _id: string; pending: boolean; excluded?: boolean }>("legal_daily_queue");
  await queue.insertOne({ _id: "183939", pending: true });
  try {
    expect(await articleHistory("183939", "Điều 3")).toBeUndefined();
    expect(await findLegalMatches("Mức lương tối thiểu vùng I", date, {})).toEqual([]);
    await queue.updateOne({ _id: "183939" }, { $set: { pending: false, excluded: true } });
    expect(await readPublished("183939")).toBeUndefined();
    expect(await findLegalMatches("Mức lương tối thiểu vùng I", date, {})).toEqual([]);
  } finally {
    await queue.deleteOne({ _id: "183939" });
  }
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
  ["luật cho người lao động về giờ làm việc", ["Điều 105"]],
  ["Thời giờ làm việc", ["Điều 105"]],
  ["gio lam viec cua nhan vien", ["Điều 105"]],
  ["Thời gian làm việc bình thường tối đa một ngày và một tuần là bao nhiêu?", ["Điều 105"]],
  ["Người lao động kết hôn có được nghỉ hưởng lương không?", ["Điều 115"]],
  ["Làm việc 12 năm thì được bao nhiêu ngày phép năm?", ["Điều 113", "Điều 114"]],
])("only selects the applicable labour code for %s", (q, articles) => {
  const row = { id: "1", title: "Bộ luật Lao động", symbol: "45/2019/QH14", effectiveDate: "2021-01-01",
    status: "effective", field: "", jurisdiction: "central", issuingAuthority: "Quốc hội" };
  const headings:[string,string,string][]=[
    [row.id,"Điều 105","Thời giờ làm việc bình thường"],
    [row.id,"Điều 113","Nghỉ hằng năm"],
    [row.id,"Điều 114","Ngày nghỉ hằng năm tăng thêm theo thâm niên làm việc"],
    [row.id,"Điều 115","Nghỉ việc riêng, nghỉ không hưởng lương"],
  ];
  const hints=topicHints(q)!;
  expect(matchTopicHeadings(hints,headings,new Set([row.id]))).toEqual({ids:[row.id],articles,listArticle:true});
  expect(matchTopicHeadings(hints,headings,new Set(["2"]))).toBeUndefined();
  const newEdition=headings.map(([_,article,label])=>["revision","Mục "+article,label] as const);
  expect(matchTopicHeadings(hints,newEdition,new Set(["revision"]))?.articles).toEqual(articles.map(article=>"Mục "+article));
});

it.each([
  "giờ làm việc trong hầm lò",
  "thời giờ làm việc tối đa của người làm việc thời vụ",
  "giờ làm việc của lái xe mỗi ngày",
  "giờ làm việc của học sinh",
  "quy định về giờ làm thêm ban đêm",
  "người lao động gia công theo đơn đặt hàng làm việc tối đa bao nhiêu giờ",
])("keeps specific contexts out of the ordinary schedule shortcut for %s", query=>{
  expect(topicHints(query)).toBeUndefined();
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
  expect(naturalTarget("tôi được nghỉ thai sản bao nhiêu ngày?", [], date, {}).ids).toEqual([]);
  expect(naturalTarget("tôi được nghỉ bao nhiêu ngày?", [], date, {}).anchor).toBe("nghỉ");
  expect(naturalTarget("tôi được bao nhiêu?", [], date, {}).ids).toEqual([]);
});

// 64 citations sampled from Vietnamese Legal Documents, Thịnh Ngô (CC BY 4.0),
// snapshot 23/07/2026. Include identical local symbols and compound suffixes.
const samples = [
  ["21244","Điều 2","Điều 2 của 95/2003/NĐ-CP quy định gì?"],
  ["20069","Điều 2","Điều 2 của 37/2004/QĐ-TTg quy định gì?"],
  ["22244","Điều 2","Điều 2 của 122/2002/QĐ-TTg quy định gì?"],
  ["9940","Điều 4","Điều 4 của 251/TTg quy định gì?"],
  ["164045","Điều 2","Điều 2 của 91/2023/NĐ-CP quy định gì?"],
  ["16989","Điều 2","Điều 2 của 373/2005/QĐ-CTN quy định gì?"],
  ["123854","Điều 5","Điều 5 của 19/2017/NĐ-CP quy định gì?"],
  ["87852","Điều 2","Điều 2 của 897/QĐ-TTCP quy định gì?"],
  ["131940","Điều 5","Điều 5 của 05/2018/NQ-HĐTP quy định gì?"],
  ["186663","Điều 40","Điều 40 của 113/2025/UBTVQH15 quy định gì?"],
  ["32804","Điều 3","Điều 3 của 64/2013/QH13 quy định gì?"],
  ["87849","Điều 8","Điều 8 của 896/QĐ-TTCP quy định gì?"],
  ["180096","Điều 93b","Điều 93b của 211/2025/NĐ-CP quy định gì?"],
  ["16237","Điều 2","Điều 2 của 349/QĐ-VPCP quy định gì?"],
  ["130207","Điều 2","Điều 2 của 17/2018/NĐ-CP quy định gì?"],
  ["147630","Điều 8","Điều 8 của 01/2021/TT-TTCP quy định gì?"],
  ["119147","Điều 4","Điều 4 của 211/2016/TT-BTC quy định gì?"],
  ["5848","Điều 4","Điều 4 của 72/2000/QĐ-BCN quy định gì?"],
  ["108552","Điều 2","Điều 2 của 109/2008/QĐ-BTC quy định gì?"],
  ["3c5a8af0-8421-11f1-aa9e-0d2a6bb7a056","Điều 9","Điều 9 của 12/2026/TTLT-BCA-BQP-TANDTC-VKSNDTC quy định gì?"],
  ["22117","Điều 2","Điều 2 của 60/2002/QĐ-BKHCNMT quy định gì?"],
  ["19771","Điều 3","Điều 3 của 101/2003/QĐ-BTC quy định gì?"],
  ["107612","Điều 2","Điều 2 của 2581/QĐ-BTC quy định gì?"],
  ["87956","Điều 2","Điều 2 của 1415/QĐ-BKHCN quy định gì?"],
  ["142724","Điều 7","Điều 7 của 30/2020/TT-BTC quy định gì?"],
  ["167495","Điều 9","Điều 9 của 09/2024/TT-BGDĐT quy định gì?"],
  ["159192","Điều 23","Điều 23 của 17/2022/TT-BLĐTBXH quy định gì?"],
  ["178671","Điều 5","Điều 5 của 21/2025/TT-BNNMT quy định gì?"],
  ["107624","Điều 2","Điều 2 của 82/2007/QĐ-BTC quy định gì?"],
  ["17527","Điều 3","Điều 3 của 63/2005/QĐ-BTC quy định gì?"],
  ["109652","Điều 2","Điều 2 của 1463/QĐ-BTC quy định gì?"],
  ["24445","Điều 3","Điều 3 của 09/2008/QĐ-BVHTTDL quy định gì?"],
  ["3633","Điều 6","Điều 6 của 451/NQ-HĐNN7 quy định gì?"],
  ["21098","Điều 5","Điều 5 của 692/2002/QĐ-UB quy định gì?"],
  ["70017","Điều 2","Điều 2 của 32/2003/QĐ-UB quy định gì?"],
  ["105229","Điều 2","Điều 2 của 1677/2006/QĐ-UBND quy định gì?"],
  ["78974","Điều 7","Điều 7 của 788/2012/QĐ-UBND quy định gì?"],
  ["8b959bb0-5f31-11f1-8d8f-e53b49229c76","Điều 5","Điều 5 của 39/2026/QĐ-CTUBND quy định gì?"],
  ["181302","Điều 2","Điều 2 của 244/2003/QĐ-UB quy định gì?"],
  ["180529","Điều 2","Điều 2 của 117/2014/NQ-HĐND17 quy định gì?"],
  ["57289","Điều 3","Điều 3 của 69/1999/QĐ-UB quy định gì?"],
  ["184385","Điều 4","Điều 4 của 295/2025/QĐ-UBND quy định gì?"],
  ["45499","Điều 2","Điều 2 của 1632/QĐ-UBND quy định gì?"],
  ["3525","Điều 2","Điều 2 của 94/HĐBT quy định gì?"],
  ["168977","Điều 4","Điều 4 của 128/2024/NQ-HĐND quy định gì?"],
  ["51710","Điều 2","Điều 2 của 82/QĐ-UBND quy định gì?"],
  ["68591","Điều 2","Điều 2 của 06/2002/QĐ-UB quy định gì?"],
  ["128467","Điều 13","Điều 13 của 16/2017/QD9-UBND quy định gì?"],
  ["186743","Điều 17","Điều 17 của 11/2026/QĐ-UBND do UBND Tỉnh Khánh Hòa ban hành quy định gì?"],
  ["2c182b60-74ff-11f1-8003-73955cda3c72","Điều 4","Điều 4 của 56/2026/QĐ-UBND do UBND Tỉnh Quảng Ninh ban hành quy định gì?"],
  ["6980f290-6c83-11f1-91b2-97b46ad4360e","Điều 4","Điều 4 của 47/2026/QĐ-UBND do UBND Tỉnh An Giang ban hành quy định gì?"],
  ["163642","Điều 8","Điều 8 của 42/2023/QĐ-UBND do UBND Tỉnh Đồng Tháp ban hành quy định gì?"],
  ["125184","Điều 4","Điều 4 của 29/2017/QĐ-UBND do UBND Tỉnh Lào Cai ban hành quy định gì?"],
  ["171351","Điều 3","Điều 3 của 43/2024/QĐ-UBND do UBND Tỉnh Lâm Đồng ban hành quy định gì?"],
  ["8fe8f4e0-6874-11f1-b730-63f49371da8c","Điều 3","Điều 3 của 22/2026/QĐ-UBND do UBND Tỉnh Quảng Ngãi ban hành quy định gì?"],
  ["185726","Điều 3","Điều 3 của 51/2025/QĐ-UBND do UBND Tỉnh Quảng Trị ban hành quy định gì?"],
  ["153097","Điều 4","Điều 4 của 01/2021/TTLT-VKSNDTC-BCA-BQP-BNN&PTNT-BTC quy định gì?"],
  ["23071","Điều 2","Điều 2 của 414/2001/QĐ-UB/NL2 quy định gì?"],
  ["5728","Điều 3","Điều 3 của 145/2000/QĐ-BNN/TCCB quy định gì?"],
  ["11929","Điều 4","Điều 4 của 111/2009/TTLT/BTC-BCT quy định gì?"],
  ["1748","Điều 3","Điều 3 của 324/QĐ-UB/TC quy định gì?"],
  ["66050","Điều 8","Điều 8 của 488/QĐ/UB-TH quy định gì?"],
  ["6793","Điều 2","Điều 2 của 23/1999/QĐ-BNN/KH quy định gì?"],
  ["7447","Điều 6","Điều 6 của 393/1998/QĐ-TCCP/CCVC quy định gì?"],
] as const;

it("resolves the sampled article and issuing document in the full catalog", async () => {
  const { rows } = await sharedCatalog();
  for (const [id, article, question] of samples) {
    expect(resolveReference(parseReference(question), rows, question), question)
      .toEqual({ ids: [id], articles: [article] });
  }
}, 60000);

it("requires clarification for identical symbols and respects authority filters", async () => {
  const { rows } = await sharedCatalog();
  const q = "Điều 1 của 06/2024/QĐ-UBND";
  const ref = parseReference(q);
  expect(resolveReference(ref, rows, q)).toMatchObject({ ambiguous: true, ids: [] });
  expect(resolveReference(ref, rows, q + " của Quận 1").ids).toEqual(["174747"]);
  expect(resolveReference(ref, rows, q + " của Ủy ban nhân dân tỉnh An Giang").ids).toEqual(["169106"]);
  expect(resolveReference(ref, rows, q, { authority: "An Giang" }).ids).toEqual(["169106"]);
  expect(resolveReference(ref, rows, q + " của tỉnh An Giang", { authority: "Vĩnh Phúc" }).ids).toEqual([]);
});

it("does not combine a resolution with a code bearing the same number", async () => {
  expect(await findLegalMatches("Điều 1 của 91/2015/QH13", date, {})).toEqual([]);
  expect(await findLegalMatches("Điều 1 Bộ luật Dân sự 91/2015/QH13", date, {}))
    .toMatchObject([{ sourceUrl: "https://example.org/95942" }]);
});

it.each([
  ["30c/NQ-CP", "30c/NQ-CP"],
  ["168-CP", "168-CP"],
  ["4570/QĐ.UB", "4570/QĐ.UB"],
  ["83/2001/QĐ-BTC", "83/2001/QÐ-BTC"],
  ["211/2013/TT - BTC", "211/2013/TT-BTC"],
  ["24/2025/NQ-HĐND", "Số: 24/2025/NQ-HĐND"],
  ["32/2025/QĐ-UBND", "'32/2025/QĐ-UBND"],
  ["01a/2007/QĐ-UBND", "01a/2007/QĐ-UBND"],
  ["202 TC/QÐ/TCCB", "202 TC/QÐ/TCCB"],
  ["03/2013/QĐ-UBND(9)", "03/2013/QĐ-UBND (9)"],
])("keeps the complete legacy citation %s", (query, symbol) => {
  const row = { id: "1", symbol, issuingAuthority: "Cơ quan", title: "", jurisdiction: "central" };
  const ref = parseReference("Điều 3 của " + query + " quy định gì?");
  expect(resolveReference(ref, [row, { ...row, id: "2", symbol: "03/2013/QĐ-UBND" }]))
    .toEqual({ ids: ["1"], articles: ["Điều 3"] });
});

it("does not turn dates or numeric ranges into legal document symbols", () => {
  expect(parseReference("Từ 01/07/2026, lao động làm 5-6 ngày/tuần?").symbols).toEqual([]);
  expect(parseReference("3019/QĐ-UB quy định phí 30.000đ/xét nghiệm").symbols).toEqual(["3019/qd-ub"]);
  expect(parseReference("91/2015/QH13 - Điều 117").symbols).toEqual(["91/2015/qh13"]);
});

it("prefers the complete issuer to a generic label without choosing between different provinces", () => {
  const base = { id: "1", symbol: "52/2026/QĐ-UBND", issuingAuthority: "UBND tỉnh", title: "", jurisdiction: "local" };
  const rows = [base, { ...base, id: "2", issuingAuthority: "UBND tỉnh Hà Tĩnh" },
    { ...base, id: "3", issuingAuthority: "UBND tỉnh Quảng Trị" }];
  const q = "Điều 1 của 52/2026/QĐ-UBND do UBND tỉnh Hà Tĩnh ban hành";
  expect(resolveReference(parseReference(q), rows, q).ids).toEqual(["2"]);
  expect(resolveReference(parseReference(q), rows, q + " và UBND tỉnh Quảng Trị").ambiguous).toBe(true);
});

it("keeps the entire labelled symbol when a shorter document also exists", () => {
  const q = "Điều 1 của văn bản số 08/2019/QĐ-UBND (lần 2) do UBND tỉnh Khánh Hòa ban hành";
  const row = { id: "first", symbol: "08/2019/QĐ-UBND", issuingAuthority: "UBND tỉnh Khánh Hòa", title: "", jurisdiction: "local" };
  expect(resolveReference(parseReference(q), [row], q).ids).toEqual([]);
  expect(resolveReference(parseReference(q), [row, { ...row, id: "second", symbol: row.symbol + " (lần 2)" }], q).ids).toEqual(["second"]);
  expect(parseReference("Số 168-CP ngày 01/04/1970 do Chính phủ ban hành").symbols).toEqual(["168-cp"]);
});

it("uses the issue date, not the lookup date, for same-number decisions", async () => {
  const { rows } = await sharedCatalog();
  const q = "Điều 1 của 4189/QĐ-UBND do UBND Thành phố Hồ Chí Minh ban hành";
  const lookup = (text: string) => resolveReference(parseReference(text), rows, text);
  expect(lookup(q + " ngày 08/07/2026").ids).toEqual(["c9a11730-7c33-11f1-abcb-a38c36b2fd3d"]);
  expect(lookup(q + " ngày 5/9/2009").ids).toEqual(["90450"]);
  expect(lookup(q + " ngày 31/02/2009").ids).toEqual([]);
  expect(lookup(q + " tại ngày 08/07/2026").checkSources).toBe(true);
  expect(lookup("Câu hỏi trước: " + q + "\nCâu hỏi tiếp: Ngày ban hành 05/09/2009"))
    .toMatchObject({ ids: ["90450"], articles: ["Điều 1"] });
});

it.each(["191-SL", "10-/LĐTBXH/QĐ", "253/2025", "24/2002-QĐUB", "9", "167-BYT-QĐ"])(
  "keeps the complete labelled identifier %s", symbol => {
    const q = "Điều 2 của văn bản số " + symbol + " do Chính phủ ban hành";
    expect(parseReference(q).symbols).toEqual([symbol.toLowerCase().replace(/đ/g, "d")]);
  });

it("disambiguates by title and published URL without treating title text as another citation", () => {
  const first = { id: "1", symbol: "Không số", issuingAuthority: "Chính phủ", jurisdiction: "central",
    title: "Quy định về Điều 4 của 15/2025/NĐ-CP", sourceUrl: "https://example.org/Ab" };
  const rows = [first, { ...first, id: "2", title: "Quy định khác", sourceUrl: "https://example.org/ab" }];
  const lookup = (q: string) => resolveReference(parseReference(q), rows, q);
  expect(lookup("Điều 2 của văn bản không số “" + first.title + "”")).toMatchObject({ ids: ["1"], articles: ["Điều 2"] });
  expect(lookup("Điều 2 của văn bản “Quy định khác”").ids).toEqual(["2"]);
  expect(lookup("Điều 2 tại https://example.org/Ab").ids).toEqual(["1"]);
  expect(lookup("Điều 2 tại https://example.org/unknown").ids).toEqual([]);
  expect(lookup("Điều 2 của 22/QĐ-UB tại https://example.org/Ab").ids).toEqual([]);
  expect(lookup("Điều 2 tại https://example.org/Ab và https://example.org/ab").ids).toEqual([]);
});

it("keeps all 11 short fragments of a targeted article while bounding broad or large answers", async () => {
  const [sample] = await findLegalMatches("Điều 117 của 91/2015/QH13", date, {});
  const query = "Điều 2 của văn bản tại https://example.org/187281 quy định nội dung gì?";
  const matches = ["7", "8", "3", "", "4", "3", "3", "6", "1", "5", "2"].map((clause, index) => ({
    ...sample, clause, point: index === 2 ? "b" : index === 6 ? "a" : "", article: "Điều 2", symbol: "106/2025/TT-BCA", sourceUrl: "https://example.org/187281",
  }));
  const sources = legalAnswerSources(query, matches);
  expect(sources.map(s => s.clause)).toEqual(matches.map(m => m.clause));
  const context = legalAnswerContext(sources);
  expect(context.match(/^\[\d+\]/gm)).toEqual([
    "[4]", "[9]", "[11]", "[6]", "[7]", "[3]", "[5]", "[10]", "[8]", "[1]", "[2]",
  ]);
  expect(sources[0].clause).toBe("7");
  const mixed = [...sources, { ...sample, citation: "[12]" }];
  expect(legalAnswerContext(mixed)).toBe(mixed.map(legalSourceContext).join("\n\n"));
  expect(sources[10].citation).toBe("[11]");
  const related = [...matches, { ...matches[0], article: "Điều 3" }];
  expect(legalAnswerSources("Cần đáp ứng điều kiện gì?", related)).toHaveLength(12);
  expect(legalAnswerSources("Cần đáp ứng điều kiện gì?", [...related, sample])).toHaveLength(8);
  expect(legalAnswerSources("Đối tượng áp dụng?", matches)).toHaveLength(8);
  expect(legalAnswerSources(query, [...matches, sample])).toHaveLength(8);
  expect(legalAnswerSources(query, matches.map(m => ({ ...m, text: "x".repeat(3000) })))).toHaveLength(8);
});
