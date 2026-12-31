import { afterEach, expect, it, vi } from "vitest";
import { openrouterChat } from "../../../service/openrouter.service";
import { legalAnswerReply, legalQuestionValues } from "../../../assistant/legal-reference";
import { answerCompound, compoundRequest } from "./legal-compound";
import { factQuestion } from "./legal-compound-context";
import cases from "../../../../tools/legal-compound-cases.mjs";
vi.mock("../../../service/openrouter.service",()=>({openrouterChat:vi.fn()}));
const model=vi.mocked(openrouterChat);
const today=new Date("2026-12-31");
const query="Tôi thuê nhà khác xã nơi thường trú để đi làm 6 tháng. Tôi có phải đăng ký tạm trú không, cần chuẩn bị giấy tờ gì và có phải xóa thường trú ở quê không?";
const topics=[
 {focus:"đăng ký tạm trú",search:"điều kiện đăng ký tạm trú",alternative:"đăng ký tạm trú"},
 {focus:"chuẩn bị giấy tờ gì",search:"hồ sơ đăng ký tạm trú"},
 {focus:"xóa thường trú",search:"xóa đăng ký thường trú",fact:"place"}
];
const source={title:"Luật mẫu",symbol:"VB",status:"effective",effectiveDate:"2020-01-01",sourceUrl:"https://example.org/vb",versionNumber:1,text:"Nội dung kiểm thử",article:"Điều 1"};
const approved={verdicts:[{id:1,status:"supported"}],assessment:{exceptions:true,facts:true,scope:true,complete:true,direct:true},missingFact:false};
const reply=(data:unknown)=>({text:JSON.stringify(data)});
const lookup=async(s:string)=>s===topics[0].search?[source]:[];
afterEach(()=>{model.mockReset();vi.useRealTimers()});

it("keeps the supported issue across the 1,000 two-issue fixtures with simulated transport",async()=>{
  expect(cases).toHaveLength(1000);
  for(const [index,item] of cases.entries()) {
    const route=compoundRequest(item.query,today);
    expect(route,item.query).toBeDefined();
    const issues=item.issues.map(focus=>({focus,search:focus}));
    const second=index%2===1;
    const keep=Number(second);
    model.mockResolvedValueOnce(reply({issues}))
      .mockResolvedValueOnce(reply({answers:[{id:keep,text:"Nội dung kiểm thử [1]."},{id:1-keep,text:"Trích dẫn chéo [1]."}]}))
      .mockResolvedValueOnce(reply(approved));
    const result=await answerCompound(item.query,route!,async s=>s===item.issues[keep]?[source]:[],vi.fn());
    expect(result.sources,item.query).toHaveLength(1);
    expect(result.customerAnswer).toContain(item.issues[1-keep]);
    expect(result.customerAnswer).not.toContain("Trích dẫn chéo");
    model.mockReset();
  }
},30000);

it("routes the reported compound cases, preserving both exact calendar dates",()=>{
 for(const q of [query,"Tôi làm ở công ty được 3 năm, mỗi ngày làm 9 tiếng, tuần 6 ngày. Tháng tới tôi kết hôn. Lịch làm này có phù hợp không và khi cưới tôi được nghỉ mấy ngày, có bị trừ phép năm không?",
 "Tôi muốn xây nhà trên đất gia đình ở quê năm 2027, có cần xin phép và chuyển mục đích sử dụng đất không? Nếu thiếu dữ kiện thì hỏi tôi trước."])
   expect(compoundRequest(q,today)?.dates).toEqual(["2026-12-31"]);
 expect(compoundRequest("So sánh điều kiện ngày 1/7/2026 và 31/12/2025",today)?.dates).toEqual(["2025-12-31","2026-07-01"]);
 expect(compoundRequest("So sánh ngày 31/02/2025 và 31/12/2025",today)?.question).toBeTruthy();
 expect(compoundRequest("Điều 20 của Luật Cư trú",today)).toBeUndefined();
 expect(compoundRequest("Khi kết hôn tôi được nghỉ mấy ngày?",today)).toBeUndefined();
});

it("keeps only verified claims, not a borrowed citation, and carries facts into the next turn",async()=>{
 model.mockResolvedValueOnce(reply({issues:topics})).mockResolvedValueOnce(reply({answers:[
   {id:0,text:"Nội dung kiểm thử [1]."},{id:1,text:"Nhận định sai nguồn [1]."}
 ]})).mockResolvedValueOnce(reply(approved));
 const result=await answerCompound(query,compoundRequest(query,today)!,lookup,vi.fn());
 expect(result.sources).toHaveLength(1);
 expect(result.customerAnswer).not.toContain("sai nguồn");
 const chat=legalAnswerReply(result,query).reply;
 expect(chat).toContain("Nội dung kiểm thử");
 expect(chat).toContain("chuẩn bị giấy tờ gì");
 expect(chat).toContain("xóa thường trú");
 expect(chat).toContain("tỉnh hoặc thành phố nào?");
 const history=[{role:"user",content:query},{role:"assistant",content:chat}];
 const next=legalQuestionValues("Hải Dương",history,"/van-ban-phap-luat",false,true);
 expect(next?.query).toContain(query);
 expect(next?.query).toContain("Hải Dương");
 expect(legalQuestionValues("Câu hỏi khác về thuế?",history,"/van-ban-phap-luat",false,true)?.query).not.toContain(query);
 expect(factQuestion("duration",query)).toBeUndefined();
});

it("does not assume a later rule applies on both dates",async()=>{
 const q="So sánh đăng ký tạm trú ngày 01/07/2026 và 31/12/2025";
 model.mockResolvedValueOnce(reply({issues:topics.slice(0,1)})).mockResolvedValueOnce(reply({answers:[{id:0,text:"Như nhau [1]."}]}));
 const r=await answerCompound(q,compoundRequest(q,today)!,async()=>[{...source,effectiveDate:"2026-01-01"}],vi.fn());
 expect(r.sources).toHaveLength(0);
 expect(r.answer).not.toContain("Như nhau");
});

it("checks one date in isolation and renumbers only its verified evidence",async()=>{
 const q="So sánh đăng ký tạm trú ngày 01/07/2026 và 31/12/2025";
 model.mockResolvedValueOnce(reply({issues:[{...topics[0],focus:q}]}))
   .mockResolvedValueOnce(reply({answers:[{id:1,text:"Nội dung kiểm thử [2]."}]}))
   .mockResolvedValueOnce(reply(approved));
 const r=await answerCompound(q,compoundRequest(q,today)!,lookup,vi.fn());
 expect(r.answer).toContain("01/07/2026 · Nội dung kiểm thử [1].");
 expect(r.answer).toContain("31/12/2025 · “");
 expect(r.sources).toMatchObject([{citation:"[1]",day:"2026-07-01"}]);
 expect(r.partial).toBe(true);
});

it("retains the original facts when a focus joins nonadjacent fragments",async()=>{
 model.mockResolvedValueOnce(reply({issues:[{...topics[0],focus:"Tôi thuê nhà. Tôi có phải đăng ký tạm trú không"}]}))
   .mockResolvedValueOnce(reply({answers:[{id:0,text:"Nội dung kiểm thử [1]."}]}))
   .mockResolvedValueOnce(reply(approved));
 const r=await answerCompound(query,compoundRequest(query,today)!,lookup,vi.fn());
 expect(r.sources).toHaveLength(1);
 expect(JSON.parse(model.mock.calls[2][0].messages[1].content as string)).toMatchObject({
   query,issueFocus:"Tôi có phải đăng ký tạm trú không"
 });
});

it("recovers verbatim questions if planning fails",async()=>{
 model.mockRejectedValueOnce(new Error("timeout"));
 const r=await answerCompound(query,compoundRequest(query,today)!,async()=>[],vi.fn());
 expect(r.answer).toContain("cần chuẩn bị giấy tờ gì");
 expect(r.answer).toContain("xóa thường trú");
 expect(r.sources).toHaveLength(0);
});

it("recovers an omitted question, retries only the missing answer and verifies it independently",async()=>{
 const recovered="cần chuẩn bị giấy tờ gì";
 model.mockResolvedValueOnce(reply({issues:[topics[2],topics[0]]}))
   .mockResolvedValueOnce(reply({answers:[{id:0,text:"Nội dung kiểm thử [1]."}]}))
   .mockResolvedValueOnce(reply(approved))
   .mockResolvedValueOnce(reply({answers:[{id:0,text:"Ghi đè [1]."},{id:1,text:"Nội dung kiểm thử [2]."}]}))
   .mockResolvedValueOnce(reply(approved));
 const r=await answerCompound(query,compoundRequest(query,today)!,async s=>s===recovered?[{...source,article:"Điều 2"}]:lookup(s),vi.fn());
 const retry=JSON.parse(model.mock.calls[3][0].messages[1].content as string);
 expect(retry.evidence.map((e:{focus:string})=>e.focus)).toEqual([recovered]);
 expect(r.sources.map(row=>row.article)).toEqual(["Điều 1","Điều 2"]);
 expect(r.answer).not.toContain("Ghi đè");
 expect(r.answer).toContain("xóa thường trú");
});

it("retains alternative matches despite many primary results and rejects unverified retries",async()=>{
 const primary=Array.from({length:15},(_,i)=>({...source,text:"Đoạn "+i}));
 model.mockResolvedValueOnce(reply({issues:topics}))
   .mockResolvedValueOnce(reply({answers:[]}))
   .mockResolvedValueOnce(reply({answers:[{id:0,text:"Bản sửa [2]."}]}))
   .mockResolvedValueOnce(reply({...approved,verdicts:[{id:1,status:"unsupported"}]}));
 const r=await answerCompound(query,compoundRequest(query,today)!,async s=>s===topics[0].search?primary:s===topics[0].alternative?[source]:[],vi.fn());
 const draft=JSON.parse(model.mock.calls[1][0].messages[1].content as string);
 expect(draft.evidence[0].sources).toHaveLength(12);
 expect(draft.evidence[0].sources[1].text).toBe(source.text);
 expect(model).toHaveBeenCalledTimes(4);
 expect(r.answer).not.toContain("Bản sửa");
 expect(r.sources).toEqual([]);
});

it("reviews the same clarification that accompanies a conditional claim",async()=>{
 const q="Công ty tôi tổ chức làm việc nhiều ca. Lịch này có phù hợp không và có cần báo trước không?";
 const issues=[{...topics[0],focus:"Lịch này có phù hợp không",fact:"schedule"},
   {focus:"có cần báo trước không",search:"thời hạn báo trước"}];
 model.mockResolvedValueOnce(reply({issues}))
   .mockResolvedValueOnce(reply({answers:[{id:0,text:"Nếu áp dụng lịch này thì cần đối chiếu quy định [1]."}]}))
   .mockResolvedValueOnce(reply({...approved,missingFact:true,verdicts:[...approved.verdicts,{id:2,status:"nonclaim"}]}));
 const r=await answerCompound(q,compoundRequest(q,today)!,lookup,vi.fn());
 expect(r.sources).toHaveLength(1);
 expect(r.partial).toBe(true);
 expect(r.customerAnswer.endsWith(factQuestion("schedule",q)!)).toBe(true);
});

it("reuses verified parts only for identical authorized evidence, and always looks up again",async()=>{
 const context={scope:{companyCode:"company",userId:"alice"},filters:{}};
 const run=(search:typeof lookup,ctx=context)=>answerCompound(query,compoundRequest(query,today)!,search,vi.fn(),ctx);
 model.mockResolvedValueOnce(reply({issues:topics}))
   .mockResolvedValueOnce(reply({answers:[{id:0,text:"Nội dung kiểm thử [1]."}]}))
   .mockResolvedValueOnce(reply(approved));
 const first=await run(lookup);
 const again=vi.fn(lookup);
 expect(await run(again)).toEqual(first);
 expect(again).toHaveBeenCalled();
 expect(model).toHaveBeenCalledTimes(3);
 const changed=await run(async s=>(await lookup(s)).map(row=>({...row,versionNumber:2})));
 expect(changed.sources).toEqual([]);
 expect((await run(async()=>[])).sources).toEqual([]);
 expect((await run(lookup,{...context,scope:{...context.scope,userId:"bob"}})).sources).toEqual([]);
 expect((await run(lookup,{...context,filters:{field:"different"}})).sources).toEqual([]);
});

it("bounds hanging lookups and reviewer time and never leaks a timed out draft",async()=>{
 vi.useFakeTimers();
 model.mockResolvedValueOnce(reply({issues:topics})).mockResolvedValueOnce(reply({answers:[{id:0,text:"Bản nháp [1]."}]}))
   .mockImplementation(()=>new Promise(()=>{}));
 const pending=answerCompound(query,compoundRequest(query,today)!,async(s)=>s===topics[0].search?[source]:new Promise<never>(()=>{}),vi.fn());
 await vi.advanceTimersByTimeAsync(45000);
 expect((await pending).customerAnswer).not.toContain("Bản nháp");
});
