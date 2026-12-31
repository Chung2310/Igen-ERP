vi.mock("./legal-official",async original=>({...await original<typeof import("./legal-official")>(),portalReferences:vi.fn(async()=>[])}));
import { beforeAll, afterAll, it, expect, vi } from "vitest";
import { MongoMemoryServer } from "mongodb-memory-server";
import mongoose from "mongoose";
import { findLegalMatches, legalReferenceRouter, namedOverviewFallback } from "../router";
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
    _id:id+":"+position,id,position,article,text:"Thời giờ làm việc bình thường\nĐoạn kiểm thử "+article+" trong văn bản mẫu, không phải nội dung quy định.",
    vector:Buffer.alloc(384),
  })));
  invalidateCatalog();
},90000);
afterAll(async()=>{invalidateCatalog();await mongoose.disconnect();await mongo?.stop();});

async function ask(authority="",assessment='{"missing":[]}'){
  vi.mocked(openrouterChat).mockReset()
    .mockResolvedValueOnce({text:JSON.stringify({topics:[{label:"Chủ đề mẫu",search:"cụm không liên quan",alternative:"cụm khác"}]})})
    .mockResolvedValueOnce({text:assessment})
    .mockResolvedValue({text:"Bản nháp chưa xác minh [99]."});
  const route=legalReferenceRouter.stack.find(l=>l.route?.path==="/answer")!.route!;
  const res={locals:{},json:vi.fn(),status:vi.fn().mockReturnThis()};
  await route.stack.at(-1)!.handle({body:{query,asOf:"2026-12-30",authority},user:{companyCode:"TEST",id:"u"}} as never,res as never,vi.fn());
  expect(res.status,JSON.stringify(res.json.mock.calls[0]?.[0])).not.toHaveBeenCalled();
  return res.json.mock.calls[0][0];
}

it.each(["Bộ Luật lao động","Luật Đất đai"])("does not present arbitrary clauses as updates for %s",title=>{
  const rows=["Nghỉ việc riêng, nghỉ không hưởng lương","Ngày nghỉ hằng năm tăng thêm theo thâm niên làm việc"].map((heading,i)=>({
    title,symbol:"VB-TEST",citation:"["+(i+2)+"]",article:"Điều "+(115-i),text:heading+"\n"+"Nội dung ví dụ ".repeat(48),
    status:"partially_effective",sourceUrl,score:1,keywordScore:1,embeddingScore:0,issuingAuthority:"Mẫu",versionNumber:1,
  }));
  const result=namedOverviewFallback(rows,new Set([sourceUrl]),"2026-12-30")!;
  expect(result.sources.map(row=>row.citation)).toEqual(["[1]"]);
  expect(result.answer).toContain("30/12/2026");
  expect(result.answer).not.toMatch(/Nghỉ việc|thâm niên|Trích đoạn|\[2\]/);
  expect(result.answer).toContain("hết hiệu lực một phần");
});

it("explains the different effective date and the subjects of guidance instead of a list of codes",()=>{
  const law={title:"Luật Xây dựng số 135/2025/QH15",symbol:"135/2025/QH15",sourceUrl,article:"Điều 94",clause:"1",
    text:"Luật này có hiệu lực thi hành từ ngày 01 tháng 7 năm 2026, trừ trường hợp quy định tại khoản 2 Điều này.",
    status:"effective",score:1,keywordScore:1,embeddingScore:0,issuingAuthority:"Mẫu",versionNumber:1,effectiveDate:"2026-07-01",citation:"[1]"};
  const rows=[law,{...law,clause:"2",text:"Khoản 2, khoản 3 Điều 43, Điều 71 và các khoản 3, 4, 5 Điều 95 của Luật này có hiệu lực thi hành từ ngày 01 tháng 01 năm 2026."},
    {...law,title:"Nghị định quy định chi tiết một số điều và biện pháp thi hành Luật Xây dựng về quản lý vật liệu xây dựng",symbol:"209/2026/NĐ-CP",sourceUrl:sourceUrl+"/209"},
    {...law,title:"Nghị định quy định chi tiết và hướng dẫn thi hành một số điều của Luật Xây dựng về hợp đồng xây dựng",symbol:"210/2026/NĐ-CP",sourceUrl:sourceUrl+"/210"}];
  const result=namedOverviewFallback(rows,new Set([sourceUrl]),"2026-12-30")!;
  expect(result.answer).toContain("Điều 95 của Luật này có hiệu lực từ 01/01/2026 [1][2]");
  expect(result.answer).toContain("Về quản lý vật liệu xây dựng, xem 209/2026/NĐ-CP");
  expect(result.answer).toContain("Về hợp đồng xây dựng, xem 210/2026/NĐ-CP");
  expect(result.sources.map(row=>row.citation)).toEqual(["[1]","[2]","[3]","[4]"]);
});

it("looks up changes and guidance independently of AI phrases and preserves valid extracts after a long article",async()=>{
  const doc=(await reviewRecords().findOne({_id:id}))!;
  const titles=["Sửa đổi Bộ luật Lao động","Nghị định hướng dẫn thi hành Bộ luật Lao động về chủ đề mẫu","Hướng dẫn thi hành Bộ luật Lao động"];
  for (const [i,title] of titles.entries()) {
    const key="legacy:test"+i;
    await reviewRecords().insertOne({...doc,_id:key,title,symbol:"TEST"+i,identity:key,partial:false,
      sourceUrl:sourceUrl+"/"+i,effectiveDate:i===2?"2027-01-01":"2025-01-01"});
    await reviewChunks().insertOne({_id:key+":0",id:key,article:"Điều 1",position:0,
      text:"Đoạn kiểm thử văn bản liên quan "+i+" trong bộ dữ liệu mẫu.",vector:Buffer.alloc(384)});
  }
  const chunk=(await reviewChunks().findOne({id,position:0}))!;
  try {
    await reviewChunks().updateOne({_id:chunk._id},{$set:{text:"Nội dung mẫu\n1. "+"đoạn dài ".repeat(150)}});
    invalidateCatalog();
    const data=await ask("",'{"keep":[0,1,2],"missing":[]}');
    expect(data.sources.map((s:{symbol:string})=>s.symbol)).toEqual(["45/2019/QH14","TEST0","TEST1"]);
    expect(data.answer).toContain("Về chủ đề mẫu, xem TEST1 (ngày hiệu lực theo danh mục 01/01/2025) [3]");
    expect(data.answer).not.toContain("chủ đề được hỏi");
    expect(data.answer).not.toContain("[99]");
    const single=await ask("",'{"keep":[0],"missing":[]}');
    expect(single.answer).toContain("Về chủ đề mẫu, xem TEST1");
    expect(single.sources[2].text).toBe("");
    expect(single.sources[2].article).toBeUndefined();
    expect(single.answer).not.toContain("TEST2");
    expect(single.answer).not.toContain("đoạn dài");
  } finally {
    await reviewChunks().updateOne({_id:chunk._id},{$set:{text:chunk.text}});
    await reviewRecords().updateMany({_id:{$in:titles.map((_,i)=>"legacy:test"+i)}},{$set:{status:"withdrawn"}});
    invalidateCatalog();
  }
},60000);

it("keeps a cited exception from the same article in the evidence used for explanation",async()=>{
  const chunk=(await reviewChunks().findOne({id,position:0}))!;
  const second={...chunk,_id:id+":2",position:2,clause:"2",text:"Nội dung ngoại lệ của điều khoản mẫu trong bản kiểm thử."};
  await reviewChunks().insertOne(second);
  try {
    await reviewChunks().updateOne({_id:chunk._id},{$set:{clause:"1",text:"Luật này có hiệu lực thi hành từ ngày ghi trong ví dụ, trừ trường hợp quy định tại khoản 2 Điều này."}});
    const response=await ask("",'{"keep":[0,1],"missing":[]}');
    expect(response.answer).not.toContain(second.text);
    expect(response.answer).toContain("bạn cần xem thêm khoản 2 Điều 105 [1][2]");
    const calls=vi.mocked(openrouterChat).mock.calls;
    const draft=calls.find(([params])=>String(params.messages[1].content).includes("Đoạn nguồn đã lọc"));
    expect(draft?.[0].messages[1].content).toContain(second.text);
    expect(draft?.[0].messages[0].content).toContain("người chưa học luật");
  } finally {
    await reviewChunks().deleteOne({_id:second._id});
    await reviewChunks().updateOne({_id:chunk._id},{$set:{text:chunk.text},$unset:{clause:""}});
  }
},60000);

it("follows active links even when an amending law omits the subject from its title",async()=>{
  const doc=(await reviewRecords().findOne({_id:id}))!;
  const key="legacy:linked";
  await reviewRecords().insertOne({...doc,_id:key,title:"Luật sửa đổi một số luật",symbol:"LINKED",identity:key,
    sourceUrl:sourceUrl+"/linked",partial:false,effectiveDate:"2026-02-01"});
  await reviewChunks().insertOne({_id:key+":0",id:key,article:"Điều 8",position:0,text:"Sửa đổi quy định mẫu trong Bộ luật Lao động.",vector:Buffer.alloc(384)});
  const index=mongoose.connection.db!.collection<{_id:string;version:string;changes:object[]}>("legal_article_directory");
  await index.insertOne({_id:key,version:"seed-20260723",changes:[{targetId:id,targetArticle:"Điều 22",article:"Điều 8",action:"amends"}]});
  invalidateCatalog();
  try {
    const result=await ask("",'{"keep":[0,1],"missing":[]}');
    expect(result.sources.map((row:{symbol:string})=>row.symbol)).toEqual(["45/2019/QH14","LINKED"]);
    expect(result.answer).toContain("Luật sửa đổi một số luật — LINKED (ngày hiệu lực theo danh mục 01/02/2026) [2]");
    await index.updateOne({_id:key},{$set:{version:"stale"}});
    expect((await ask("",'{"keep":[0,1],"missing":[]}')).sources).toHaveLength(1);
  } finally {
    await reviewRecords().updateOne({_id:key},{$set:{status:"withdrawn"}});
    invalidateCatalog();
  }
},60000);

it("retrieves the reviewed general article for a natural follow-up, respecting filters",async()=>{
  for(const query of ["luật cho người lao động về giờ làm việc","thời giờ làm việc"]){
    const date=new Date("2026-12-30");
    const hits=await findLegalMatches(query,date,{});
    expect(hits.map(row=>row.article)).toEqual(["Điều 105"]);
    expect(await findLegalMatches(query,date,{authority:"Khác"})).toEqual([]);
  }
},30000);

it("looks up the named code even when AI phrases miss, with only reviewed articles and live permissions",async()=>{
  const data=await ask();
  expect(data.sources).toMatchObject([{symbol:"45/2019/QH14",sourceUrl,researchDates:["2026-12-30"]}]);
  expect(data.sources[0].article).toBeUndefined();
  expect(data.sources[0].text).toBe("");
  expect(data.answer).toContain("Bộ luật Lao động số 45/2019/QH14, có ngày hiệu lực chung theo danh mục là 01/01/2021 [1]");
  expect(data.answer).not.toContain("Đoạn kiểm thử Điều 105");
  expect(data.answer).not.toContain("2025");
  expect(data.answer).toContain("hết hiệu lực một phần");
  expect(legalAnswerReply(data).reply).not.toContain("45/2019/QH14");
  expect(legalAnswerReply(data,"Cho tôi xem nguồn").reply).toContain("45/2019/QH14");
  expect(data.answer).not.toContain("[99]");
  expect((await ask("Cơ quan khác")).sources).toEqual([]);
  await reviewRecords().updateOne({_id:id},{$set:{status:"withdrawn"}});
  const removed = await ask();
  expect(removed.sources).toEqual([]);
  expect(removed.answer).not.toContain("45/2019/QH14");
},60000);
