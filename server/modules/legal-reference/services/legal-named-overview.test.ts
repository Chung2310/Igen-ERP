import { beforeAll, afterAll, it, expect, vi } from "vitest";
import { MongoMemoryServer } from "mongodb-memory-server";
import mongoose from "mongoose";
import { legalReferenceRouter } from "../router";
import { prepareReview, reviewChunks, reviewRecords } from "./legal-approved";
import { invalidateCatalog } from "./legal-seed";
import { openrouterChat } from "../../../service/openrouter.service";
import { legalAnswerReply } from "../../../assistant/legal-reference";

vi.mock("../../../middleware/auth",()=>({requirePermission:()=>()=>{}}));
vi.mock("../../../service/openrouter.service",()=>({openrouterChat:vi.fn()}));

let mongo: MongoMemoryServer;
const query = "luật lao động mới nhất 2026";
const id = "partial:139264";
const sourceUrl = "https://vbpl.vn/test/139264";
beforeAll(async()=>{
  mongo=await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await prepareReview();
  await reviewChunks().createIndex({text:"text"},{default_language:"none"});
  const db=mongoose.connection.db!;
  await db.collection<{_id:string;status:string;documents:number}>("legal_seed_jobs")
    .insertOne({_id:"seed-20260723",status:"completed",documents:53204});
  await db.collection("legal_seed_20260723").createIndex({text:"text"},{default_language:"none"});
  await reviewRecords().insertOne({
    _id:id, page:"sample", line:0, symbol:"45/2019/QH14", title:"Bộ luật Lao động số 45/2019/QH14",
    issuingAuthority:"Quốc hội",issueDate:"2019-11-20",identity:"sample",textHash:"a".repeat(64),
    status:"published",effectiveDate:"2021-01-01",field:"Lao động",jurisdiction:"central",
    sourceUrl,partial:true,articles:["Điều 105"],
  });
  await reviewChunks().insertMany(["Điều 105","Điều 106"].map((article,position)=>({
    _id:id+":"+position,id,position,article,text:"Đoạn kiểm thử "+article+" trong văn bản mẫu, không phải nội dung quy định.",
    vector:Buffer.alloc(384),
  })));
  invalidateCatalog();
},90000);
afterAll(async()=>{invalidateCatalog();await mongoose.disconnect();await mongo?.stop();});

async function ask(authority=""){
  vi.mocked(openrouterChat).mockReset()
    .mockResolvedValueOnce({text:JSON.stringify({topics:[{label:"Chủ đề mẫu",search:"cụm không liên quan",alternative:"cụm khác"}]})})
    .mockResolvedValueOnce({text:'{"missing":[]}'})
    .mockResolvedValue({text:"Bản nháp chưa xác minh [99]."});
  const route=legalReferenceRouter.stack.find(l=>l.route?.path==="/answer")!.route!;
  const res={locals:{},json:vi.fn(),status:vi.fn().mockReturnThis()};
  await route.stack.at(-1)!.handle({body:{query,asOf:"2026-12-30",authority},user:{companyCode:"TEST",id:"u"}} as never,res as never,vi.fn());
  expect(res.status,JSON.stringify(res.json.mock.calls[0]?.[0])).not.toHaveBeenCalled();
  return res.json.mock.calls[0][0];
}

it("looks up the named code even when AI phrases miss, with only reviewed articles and live permissions",async()=>{
  const data=await ask();
  expect(data.sources).toMatchObject([{symbol:"45/2019/QH14",article:"Điều 105",sourceUrl,researchDates:["2026-12-30"]}]);
  expect(data.answer).toContain("Bộ luật Lao động số 45/2019/QH14 [1]");
  expect(data.answer).toContain("Đoạn kiểm thử Điều 105");
  expect(data.answer).not.toContain("2025");
  expect(data.answer).toContain("hết hiệu lực một phần");
  expect(legalAnswerReply(data).reply).toContain("45/2019/QH14");
  expect(data.answer).not.toContain("[99]");
  expect((await ask("Cơ quan khác")).sources).toEqual([]);
  await reviewRecords().updateOne({_id:id},{$set:{status:"withdrawn"}});
  const removed = await ask();
  expect(removed.sources).toEqual([]);
  expect(removed.answer).not.toContain("45/2019/QH14");
},60000);
