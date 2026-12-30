import { createHash, randomBytes } from "node:crypto";
import { gzipSync } from "node:zlib";
import { open } from "node:fs/promises";
import { MongoMemoryServer } from "mongodb-memory-server";
import mongoose from "mongoose";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { supplementPlan, uploadSupplement, queueSupplement, runSupplement, supplementStatus } from "./legal-supplement";

const original = { symbol: "01/QĐ-UBND", issuingAuthority: "UBND tỉnh Bình Định", issueDate: "2025-01-01" };
vi.mock("./legal-seed", () => ({ sharedCatalog: async () => ({ rows: [original], health: { seedDocuments: 53204 } }) }));
let mongo: MongoMemoryServer;
beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
},60000);
afterAll(async () => { await mongoose.disconnect(); await mongo?.stop(); });
const hash = (b: Buffer) => createHash("sha256").update(b).digest("hex");
const row = { ...original, id:"legacy:1", title:"Kiểm tra", status:"unknown", review:["legacy_unverified"],
  textHash:"a".repeat(64), chunks:[{text:"Nội dung", embedding:Array(96).fill(0)}] };
const pack = (...rows: typeof row[]) => gzipSync(rows.map(v=>JSON.stringify(v)+"\n").join(""));

it("reads progress without creating collections or examining compressed page documents", async () => {
  const db = mongoose.connection.db!;
  expect(await supplementPlan()).toEqual({complete:[],partial:[],staged:[]});
  expect(await db.listCollections({name:/^legal_review_/}).toArray()).toHaveLength(0);
  const pages = db.collection<{_id:string;count:number;added?:number;bytes:Buffer}>("legal_review_pages");
  const a = hash(Buffer.from("imported")), b = hash(Buffer.from("staged"));
  await pages.insertMany([
    {_id:a, count:10, added:7, bytes:Buffer.alloc(1024*1024)},
    {_id:b, count:0, bytes:Buffer.alloc(1024*1024)},
  ]);
  try {
    await db.command({profile:2});
    const plan = await supplementPlan();
    expect(plan.staged.sort()).toEqual([a,b].sort());
    expect(plan.partial).toEqual([]);
    const reads = await db.collection("system.profile").find({
      ns:db.databaseName+".legal_review_pages",op:"query",
    }).toArray();
    expect(reads).toHaveLength(1);
    expect(reads[0]).toMatchObject({docsExamined:0,keysExamined:2,nreturned:2});
  } finally {
    await db.command({profile:0});
    await pages.deleteMany({_id:{$in:[a,b]}});
  }
});

it("resumes, filters published and repeated records, preserves local identities and never overwrites", async () => {
  const old = mongoose.connection.db!.collection("legal_seed_20260723");
  await old.insertOne(original);
  const fresh = {...row,id:"legacy:2", issuingAuthority:"Tỉnh Bình Dương"};
  const bytes = pack({...row,issuingAuthority:"Tỉnh Bình Định"},fresh,{...fresh,id:"legacy:3"},
    {...fresh,id:"legacy:4",symbol:"02/QĐ",chunks:[{text:randomBytes(1100000).toString("base64"),embedding:Array(96).fill(0)}]});
  const key = hash(bytes);
  await supplementPlan();
  const size = 900*1024;
  await uploadSupplement(key,0,2,bytes.subarray(0,size));
  expect((await supplementPlan()).partial).toMatchObject([{hash:key,index:0}]);
  expect(await uploadSupplement(key,1,2,bytes.subarray(size))).toEqual({staged:true});
  expect((await supplementPlan()).staged).toContain(key);
  expect(await mongoose.connection.db!.collection("legal_review_records").countDocuments()).toBe(0);
  await expect(queueSupplement([key,"f".repeat(64)])).rejects.toThrow(/không hợp lệ/);
  await expect(queueSupplement([key,key])).rejects.toThrow(/không hợp lệ/);
  expect(await supplementStatus()).toBeNull();
  expect(await queueSupplement([key])).toMatchObject({status:"running",pages:0});
  expect(await queueSupplement([key])).toMatchObject({status:"running",pages:0});
  await Promise.all([runSupplement(),runSupplement()]);
  expect(await queueSupplement([key])).toMatchObject({status:"completed",pages:1,added:2,skipped:2});
  expect(await uploadSupplement(key,1,2,bytes.subarray(size))).toMatchObject({staged:true});
  const again = pack({...fresh,title:"Không ghi đè"});
  await uploadSupplement(hash(again),0,1,again);
  await queueSupplement([key,hash(again)]);
  await expect(queueSupplement([key])).rejects.toThrow(/gói khác/);
  const jobs = mongoose.connection.db!.collection("legal_review_jobs");
  await jobs.updateOne({},{$set:{owner:"stopped",until:new Date(0),next:1,added:2,skipped:2}});
  await runSupplement();
  expect(await supplementStatus()).toMatchObject({status:"completed",pages:2,added:2,skipped:3});
  const saved = mongoose.connection.db!.collection("legal_review_records");
  expect(await saved.countDocuments()).toBe(2);
  expect(await saved.findOne({symbol:fresh.symbol})).toMatchObject({status:"review",title:row.title});
  expect(await old.find().toArray()).toEqual([original]);
  expect((await supplementPlan()).partial).toEqual([]);
},30000);

it.runIf(process.env.LEGAL_SUPPLEMENT_ZIP)("checks the real ZIP64 package and imports its first and last supplemental pages", async () => {
  const { supplementaryPages } = await import("../../../../src/components/super-admin/legalSupplement");
  // Node's openAsBlob truncates the file size above 4 GiB on Windows.
  const fd = await open(process.env.LEGAL_SUPPLEMENT_ZIP!, "r");
  const file = {
    size: (await fd.stat()).size,
    slice(start: number, end: number) {
      async function arrayBuffer() {
        const buf = new ArrayBuffer(end-start);
        await fd.read(new Uint8Array(buf),0,end-start,start);
        return buf;
      }
      return { size:end-start, arrayBuffer, text:async () => new TextDecoder().decode(await arrayBuffer()) };
    }
  } as Blob;
  try {
  const pages = await supplementaryPages(file, new AbortController().signal);
  expect(pages.length).toBeGreaterThan(1);
  await supplementPlan();
  for (const { hash, data } of [pages[0], pages[pages.length-1]]) {
    const bytes = Buffer.from(await data.arrayBuffer());
    const size = 900*1024;
    const total = Math.ceil(bytes.length/size);
    for (let i=0;i<total;i++) {
      const result = await uploadSupplement(hash,i,total,bytes.subarray(i*size,(i+1)*size));
      if (i===total-1) expect(result.staged).toBe(true);
    }
  }
  await queueSupplement([pages[0].hash,pages[pages.length-1].hash]);
  await runSupplement();
  const job = await supplementStatus();
  expect(job).toMatchObject({status:"completed",pages:2});
  expect(job!.added).toBeGreaterThan(0);
  } finally { await fd.close(); }
},120000);

it("rejects corrupt pages, non-legacy IDs and attempts to publish", async () => {
  const bad = pack({...row,status:"effective"});
  for (const data of [bad,pack({...row,id:"1"}),Buffer.from("broken")])
  {
    await uploadSupplement(hash(data),0,1,data);
    await queueSupplement([hash(data)]);
    await runSupplement();
    expect(await supplementStatus()).toMatchObject({status:"failed",pages:0,added:0});
  }
  await expect(uploadSupplement("b".repeat(64),0,1,bad)).rejects.toThrow(/không hợp lệ/);
});
