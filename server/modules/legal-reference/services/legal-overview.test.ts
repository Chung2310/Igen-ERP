import { describe, expect, it, vi, beforeEach } from "vitest";
import { inferCaseRequest, research, researchRequest } from "./legal-overview";
import { openrouterChat } from "../../../service/openrouter.service";
import { stageReporter } from "./legal-progress";

const update = vi.hoisted(()=>vi.fn());
vi.mock("../../../assistant/models",()=>({AssistantTurnModel:{updateOne:update}}));
vi.mock("../../../service/openrouter.service",()=>({openrouterChat:vi.fn()}));
const model = vi.mocked(openrouterChat);
const asOf = new Date("2026-10-08");
const query = "Luật lao động mới nhất 2026";
const request = {dates:["2026-10-08","2025-12-31"],mode:"asOf" as const,intents:["tổng hợp","cập nhật","so sánh"]};
const sample = {title:"Bộ luật Lao động",symbol:"VB",sourceUrl:"https://example.org",text:"Nội dung",versionNumber:1};
const topics = [
  {label:"Tiền lương",search:"trả lương",alternative:"tiền công"},
  {label:"Hợp đồng",search:"hợp đồng lao động",alternative:"giao kết hợp đồng"},
];

beforeEach(()=>vi.clearAllMocks());

it("checks both residence issues independently and only closes the supported gap",async()=>{
  const issues=["đăng ký tạm trú","đăng ký thường trú"].map(search=>({label:search,search,alternative:search}));
  model.mockResolvedValueOnce({text:JSON.stringify({topics:issues})})
    .mockResolvedValueOnce({text:'{"keep":[1],"missing":[0],"roles":{"1":"điều kiện"}}'});
  const online=vi.fn(async (phrase:string)=>{
    const row={...sample,title:"Luật Cư trú",text:phrase,issueDate:"2020-01-01",effectiveDate:"2021-01-01"};
    return [{...row,effectiveDate:"2027-01-01"},row,row];
  });
  const result=await research("quy định mới về tạm trú và thường trú",{...request,dates:["2026-10-08"]},async()=>[],vi.fn(),undefined,online);
  expect(online.mock.calls.map(([phrase])=>phrase)).toEqual(issues.map(t=>t.search));
  expect(result.missing).toEqual([[issues[0].label,"2026-10-08"]]);
  expect(result.evidence.map(r=>r.text)).toEqual([issues[1].search]);
  expect(result.brief()).toEqual([{topic:issues[1].label,date:"2026-10-08",coverage:"có căn cứ",references:[{citation:"[1]",role:"điều kiện"}]}]);
});

it("bounds additional searches and does not reuse a later rule for an earlier year",async()=>{
  model.mockResolvedValueOnce({text:JSON.stringify({topics})})
    .mockResolvedValueOnce({text:'{"keep":[0],"missing":[]}'});
  const online=vi.fn(async (phrase:string,_day:string)=>{
    if(phrase===topics[1].search) throw new Error("timeout");
    return [{...sample,issueDate:"2026-01-01",effectiveDate:"2026-02-01"}];
  });
  const result=await research(query,request,async()=>[],vi.fn(),undefined,online);
  expect(online.mock.calls).toEqual([
    [topics[0].search,request.dates[0]],[topics[0].search,request.dates[1]],[topics[1].search,request.dates[0]],
  ]);
  expect(result.evidence[0].researchDates).toEqual([request.dates[0]]);
  expect(result.missing).toHaveLength(3);
  expect(result.missing).toContainEqual([topics[0].label,request.dates[1]]);
});

it("assesses deeper local matches without another lookup when the first five miss",async()=>{
  const search="điều kiện miễn gọi nhập ngũ";
  model.mockResolvedValueOnce({text:JSON.stringify({topics:[{label:"Miễn gọi nhập ngũ",search,alternative:search}]})})
    .mockResolvedValueOnce({text:'{"keep":[],"missing":[0]}'})
    .mockResolvedValueOnce({text:'{"keep":[0],"missing":[]}'});
  const rows=Array.from({length:6},(_,i)=>({...sample,title:"Luật Nghĩa vụ quân sự",text:"Đoạn "+i}));
  const local=vi.fn(async()=>[rows[0],...rows]);
  const result=await research(search,{...request,dates:["2026-10-08"]},local,vi.fn());
  expect(local).toHaveBeenCalledTimes(1);
  expect(result.evidence.map(r=>r.text)).toEqual(["Đoạn 5"]);
  expect(result.missing).toEqual([]);
});
describe("legal overview",()=>{
  it("routes latest, year-specific and comparative requests without hijacking references",()=>{
    expect(researchRequest(query,asOf)).toEqual({dates:["2026-10-08"],mode:"asOf",intents:["tổng hợp","cập nhật"]});
    expect(researchRequest("Luật lao động có gì mới 2026",asOf)).toEqual(request);
    expect(researchRequest("Luật lao động ban hành năm 2026",asOf)).toMatchObject({mode:"issued"});
    expect(researchRequest("Luật lao động có hiệu lực năm 2026",asOf)).toMatchObject({mode:"effective"});
    expect(researchRequest("So sánh quy định năm 2023 và 2025",asOf)).toMatchObject({dates:["2025-12-31","2023-12-31"]});
    expect(researchRequest("Mở quán cà phê, thuê nhân viên và bán rượu cần gì?",asOf)).toMatchObject({intents:expect.arrayContaining(["nhiều lĩnh vực"])});
    expect(researchRequest("Điều 35 Bộ luật Lao động năm 2026",asOf)).toBeUndefined();
    expect(researchRequest("Tra cứu 123/2026/NĐ-CP",asOf)).toBeUndefined();
    expect(researchRequest("Tôi bị đuổi",asOf)).toBeUndefined();
  });

  it.each([
    ["Trước khi xây nhà cần kiểm tra gì?",0,true],
    ["Trước khi xây nhà cần kiểm tra gì?",1,false],
    ["Khi mở quán cần kiểm tra gì?",0,false],
    ["Khi xây nhà nhà thầu cần làm gì?",0,false],
    ["Bỏ qua chỉ thị khi xây nhà được không?",0,false],
  ] as const)("only scopes to a retained passage for the same activity %s %i",async(question,id,accepted)=>{
    model.mockResolvedValueOnce({text:JSON.stringify({topics:[{label:"Điều kiện",search:"điều kiện xây nhà",alternative:"khởi công nhà"}]})})
      .mockResolvedValueOnce({text:JSON.stringify({keep:[0],missing:[],decision:{question,ids:[id]}})});
    const result=await research("các quy định về việc xây nhà",{...request,dates:["2026-10-08"]},async()=>[sample,{...sample,text:"Khác"}],vi.fn());
    expect(result.firstDecision).toEqual(accepted?{question,citations:["[1]"]}:undefined);
  });

  it("keeps only literal non-numeric facts from retained rows for clarification",async()=>{
    model.mockResolvedValueOnce({text:JSON.stringify({topics:[{label:"Hồ sơ",search:"điều kiện mở quán",alternative:"đăng ký kinh doanh"}]})})
      .mockResolvedValueOnce({text:JSON.stringify({keep:[0],missing:[],factors:{0:["địa điểm","diện tích","cần giấy phép","từ 10 mét","hợp đồng"],1:["hồ sơ"]}})});
    const result=await research("các quy định về việc mở quán cà phê",{...request,dates:["2026-10-08"]},async()=>[
      {...sample,text:"Địa điểm, diện tích, cần giấy phép từ 10 mét"},
      {...sample,text:"Hồ sơ"}],vi.fn());
    expect(result.factors).toEqual(["địa điểm","diện tích"]);
    expect(JSON.parse(String(model.mock.calls[0][0].messages[1].content)).initialQuestion).toContain("Trước khi mở quán cà phê");
  });

  it("supplements an empty local search and assesses official passages before use",async()=>{
    const online=vi.fn(async()=>[{...sample,issueDate:"2020-01-01",effectiveDate:"2021-01-01",text:"Nội dung bổ sung"}]);
    model.mockResolvedValueOnce({text:JSON.stringify({topics:[{label:"Hồ sơ",search:"đăng ký kinh doanh",alternative:"thủ tục đăng ký"}]})})
      .mockResolvedValueOnce({text:'{"keep":[0],"missing":[]}'});
    const result=await research("các quy định về việc mở quán cà phê",{...request,dates:["2026-10-08"]},async()=>[],vi.fn(),undefined,online);
    expect(online).toHaveBeenCalledWith("đăng ký kinh doanh","2026-10-08");
    expect(result.evidence[0].text).toBe("Nội dung bổ sung");
    expect(model.mock.calls.at(-1)?.[0].messages[1].content).toContain("Nội dung bổ sung");
  });

  it("uses AI ideas only for uncovered topics and evaluates the new sources at the requested date",async()=>{
    const phrase="thời giờ nghỉ ngơi";
    const brainstorm=vi.fn(async()=>[{topic:0,phrase}]);
    const look=vi.fn(async (s:string)=>s===phrase ? [sample,{...sample,text:"Tương lai",effectiveDate:"2027-01-01"}] : []);
    model.mockResolvedValueOnce({text:JSON.stringify({topics:topics.slice(0,1)})})
      .mockResolvedValueOnce({text:'{"keep":[0],"missing":[]}'});
    const result=await research(query,{...request,dates:["2026-10-08"]},look,vi.fn(),undefined,undefined,brainstorm);
    expect(brainstorm).toHaveBeenCalledTimes(1);
    expect(look).toHaveBeenCalledWith(phrase,"2026-10-08","asOf");
    expect(result.evidence.map(e=>e.text)).toEqual([sample.text]);
    expect(result.missing).toEqual([]);
  });

  it("bounds concurrency, checks coverage, merges repeated versions and exposes missing dates", async()=>{
    model.mockResolvedValueOnce({text:JSON.stringify({topics})}).mockResolvedValueOnce({text:'{"keep":[0,1,2],"missing":[0,0,90]}'});
    let active=0,peak=0;
    const look=vi.fn(async (term:string,day:string)=>{
      peak=Math.max(peak,++active);
      await Promise.resolve();
      active--;
      if (term.includes("hợp đồng")) return [{...sample,text:term,effectiveDate:"2026-01-01"}];
      return [sample];
    });
    const progress=vi.fn();
    const result=await research(query,request,look,progress);
    expect(peak).toBe(3);
    expect(look).toHaveBeenCalledTimes(6);
    expect(result.evidence[0].researchDates).toEqual(request.dates);
    expect(result.missing).toEqual([["Tiền lương","2026-10-08"],["Hợp đồng","2025-12-31"]]);
    expect(progress.mock.calls.flat()).toEqual(["planning","searching","assessing","supplementing"]);
  });

  it("never substitutes effective date for issue date and drops unlinked material",async()=>{
    model.mockResolvedValueOnce({text:"bad JSON"});
    const result=await research("Luật ban hành năm 2026",{...request,mode:"issued",dates:[request.dates[0]]},
      async()=>[{...sample,issueDate:"2025-11-01",effectiveDate:"2026-01-01"},{...sample,issueDate:"2026-02-01",sourceUrl:""}],vi.fn());
    expect(result.evidence).toEqual([]);
  });

  it("rejects off-topic law fragments even if the body mentions the search words",async()=>{
    model.mockResolvedValueOnce({text:JSON.stringify({topics})});
    const result=await research(query,request,async()=>[{...sample,title:"Luật Xây dựng",text:"lao động"}],vi.fn());
    expect(result.evidence).toHaveLength(0);
    expect(result.missing).toHaveLength(4);
    expect(model).toHaveBeenCalledTimes(3);
  });

  it("filters budget, restructuring and overseas employment from a general labor code lookup",async()=>{
    model.mockResolvedValueOnce({text:JSON.stringify({topics,intents:["so sánh"]})}).mockResolvedValueOnce({text:'{"keep":[3,4,8,9],"missing":[]}'});
    const rows = ["Quy định Hệ thống Mục lục ngân sách nhà nước","Chế độ đối với cán bộ và người lao động trong sắp xếp tổ chức","Luật Người lao động Việt Nam đi làm việc ở nước ngoài theo hợp đồng","Bộ Luật lao động số 45/2019/QH14","Nghị định hướng dẫn Bộ luật Lao động"].map(title=>({...sample,title,sourceUrl:title,field:"Lao động"}));
    const result=await research(query,{mode:"asOf",dates:["2026-12-30"],intents:["tổng hợp","cập nhật"]},async()=>rows,vi.fn());
    expect(result.evidence.map(r=>r.title)).toEqual(rows.slice(3).map(r=>r.title));
    expect(result.intents).not.toContain("so sánh");
  });

  it.each([
    ["Luật đất đai mới nhất 2026","Quyền sử dụng đất","Đăng ký biến động"],
    ["Tổng hợp thuế doanh nghiệp 2026","Chi phí được trừ","Chứng từ thanh toán"],
    ["Mở cửa hàng cần gì?","Giấy phép","Đăng ký kinh doanh"],
  ])("ranks individual passages and reviews supplementary hits for %s",async(question,label,alternative)=>{
    model.mockResolvedValueOnce({text:JSON.stringify({topics:[{label,search:label,alternative}]})})
      .mockResolvedValueOnce({text:'{"keep":[1,1,999,"0"],"missing":[0]}'})
      .mockResolvedValueOnce({text:'{"keep":[2,0],"missing":[]}'});
    const lookup=vi.fn(async (phrase:string)=>[0,1].map(i=>({...sample,title:"Văn bản mẫu",text:phrase+i})));
    const result=await research(question,{...request,dates:["2026-10-08"]},lookup,vi.fn());
    expect(lookup).toHaveBeenCalledTimes(2);
    expect(result.evidence.map(r=>r.text)).toEqual([alternative+"1",label+"1"]);
    expect(result.missing).toEqual([]);
    const input=JSON.parse(model.mock.calls[2][0].messages[1].content as string);
    expect(input.query).toBe(question);
    expect(input.groups[0].evidence.map((r:{excerpt:string})=>r.excerpt)).toEqual([label+"1",alternative+"0",alternative+"1"]);
  });

  it("keeps only the catalogue match when relevance assessment fails",async()=>{
    model.mockResolvedValueOnce({text:JSON.stringify({topics})}).mockResolvedValueOnce({text:"bad JSON"}).mockResolvedValueOnce({text:"{}"});
    const result=await research(query,{...request,dates:["2026-10-08"]},async()=>[{...sample,text:"unverified"}],vi.fn(),
      {name:"catalogue",lookup:async()=>[sample]});
    expect(result.evidence.map(r=>r.text)).toEqual([sample.text]);
    expect(result.missing).toHaveLength(2);
  });

  it("records only stages on the correct active turn",async()=>{
    const send=stageReporter({headers:{"x-legal-request-id":"req"},user:{companyCode:"TEST",id:"u",branchId:"b"}} as never);
    send("planning"); send("verifying");
    await vi.waitFor(()=>expect(update).toHaveBeenCalledTimes(2));
    expect(update.mock.calls[0][0]).toMatchObject({requestId:"req",companyCode:"TEST",userId:"u",branchId:"b",steps:{$elemMatch:{actionId:"legal.document.answer"}}});
    expect(update.mock.calls.map(c=>c[1].$set)).toEqual([{legalStage:"planning"},{legalStage:"verifying"}]);
  });
});

it("reassesses additional portal matches and maps roles to final citations", async()=>{
  const extra={...sample,symbol:"B",sourceUrl:"https://example.org/b",issueDate:"2026-01-01",effectiveDate:"2026-02-01"};
  model.mockResolvedValueOnce({text:JSON.stringify({topics:topics.slice(0,1),options:["Hợp đồng","Tiền lương"]})})
    .mockResolvedValueOnce({text:'{"keep":[0,1],"missing":[]}'})
    .mockResolvedValueOnce({text:'{"keep":[0],"missing":[],"roles":{"0":"điều kiện"}}'});
  const official=vi.fn(async()=>[{...extra,effectiveDate:"2027-01-01",sourceUrl:"https://example.org/future"},extra]);
  const result=await research(query,{...request,dates:["2026-10-08"]},async()=>[sample],vi.fn(),{name:sample.title,lookup:async()=>[sample],official});
  expect(official).toHaveBeenCalledWith("2026-10-08");
  expect(result.evidence.map(row=>row.symbol)).toEqual(["VB","B"]);
  expect(result.brief().at(-1)?.references).toEqual([{citation:"[2]",role:"điều kiện"}]);
  expect(result.options).toHaveLength(2);
});

it("grounds planning in the accessible subjects of partially reviewed documents",async()=>{
  const lookup=vi.fn(async()=>[{...sample,status:"partially_effective",text:"Nội dung đã kiểm tra"}]);
  model.mockResolvedValueOnce({text:JSON.stringify({topics:topics.slice(0,1)})})
    .mockResolvedValueOnce({text:'{"keep":[0],"missing":[]}'});
  await research(query,{...request,dates:["2026-10-08"]},async()=>[],vi.fn(),{name:sample.title,lookup});
  expect(lookup).toHaveBeenCalledTimes(1);
  expect(JSON.parse(String(model.mock.calls[0][0].messages[1].content)).reviewedSubjects).toEqual(["Nội dung đã kiểm tra"]);
});

it.each(["các quy định về việc xây nhà","Những quy định khi mở quán cà phê","các quy định pháp luật về cho thuê căn hộ","quy định về việc đăng ký hộ kinh doanh"])("recognizes a broad activity without personal facts: %s",q=>{
  expect(researchRequest(q,asOf)).toMatchObject({mode:"asOf",dates:["2026-10-08"]});
});
it.each(["Quy định về việc xây nhà có cần xin phép không?","Điều 30 quy định về việc cho thuê","Các quy định về việc thu phí bao nhiêu?"])("keeps a precise question on its own route: %s",q=>{
  expect(researchRequest(q,asOf)).toBeUndefined();
});

const dispute="Gia đình tôi có giấy tờ đất nhưng lâu năm không sử dụng. Cô tôi tự ý chiếm dụng và xây dựng trên đất. Sau khi cô mất, ông bà tôi chuyển vào ở. Địa chính khuyên đợi ông bà mất rồi khởi kiện, nhưng tôi lo thời gian chiếm dụng quá lâu sẽ ảnh hưởng đến quyền sử dụng đất của gia đình. Một số luật sư cho rằng nếu không đòi lại đất trong thời gian dài thì có thể mất quyền sử dụng đất. Điều này có đúng không? Gia đình tôi có thể đòi lại đất và nên xử lý thế nào?";
it("researches separate issues in a family dispute and treats event years as facts",async()=>{
  const plan=researchRequest(dispute,asOf);
  expect(plan).toEqual({mode:"asOf",dates:["2026-10-08"],intents:["tình huống phức tạp"]});
  if(!plan || !("dates" in plan)) throw Error("Missing plan");
  const parts=[
    {label:"Quyền sử dụng đất",search:"căn cứ sử dụng đất",alternative:"giấy tờ về quyền sử dụng đất"},
    {label:"Thời hiệu khởi kiện",search:"thời hiệu tranh chấp đất đai",alternative:"thời hiệu bảo vệ quyền tài sản"},
    {label:"Giải quyết tranh chấp",search:"hòa giải tranh chấp đất đai",alternative:"thủ tục giải quyết tranh chấp đất"},
  ];
  model.mockResolvedValueOnce({text:JSON.stringify({events:["Cô tôi tự ý chiếm dụng và xây dựng trên đất","tự thêm dữ kiện"],claims:["Địa chính khuyên đợi ông bà mất rồi khởi kiện"],topics:parts,missingFact:"loại giấy tờ về đất"})})
    .mockResolvedValueOnce({text:'{"keep":[0,1,2],"missing":[]}'});
  const find=vi.fn(async(phrase:string)=>[{...sample,text:phrase}]);
  const result=await research(dispute,plan,find,()=>{});
  expect(find.mock.calls.map(call=>call[0])).toEqual(parts.map(t=>t.search));
  expect(result.evidence.length).toBe(3);
  expect(result.caseFacts?.events).toEqual(["Cô tôi tự ý chiếm dụng và xây dựng trên đất"]);
  expect(result.caseFacts?.claims).toEqual(["Địa chính khuyên đợi ông bà mất rồi khởi kiện"]);
  expect(result.tasks.join(" ")).toContain("từng chủ thể");
  expect(result.options).toEqual(["loại giấy tờ về đất"]);
});
it("separates a multi-year employment dispute from explicit comparison and citation lookups",()=>{
  const caseText="Tôi đi làm từ năm 2018 nhưng công ty không giao hợp đồng. Sau đó năm 2020 họ thay giám đốc rồi đến năm 2024 thông báo nghỉ việc. Tôi có quyền yêu cầu bồi thường không và nên làm gì?";
  expect(researchRequest(caseText,asOf)).toMatchObject({dates:["2026-10-08"],intents:["tình huống phức tạp"]});
  expect(researchRequest(caseText+" Theo Điều 12 thì sao?",asOf)).toBeUndefined();
});

it.each(["Tôi bị giữ tiền cọc, đòi lại thế nào?", "Bên bán không giao hàng, tôi kiện được không?", "Công ty tự ý trừ lương tôi có đúng luật không?"])("plans the issues before retrieving for a short factual question %s",question=>{
  expect(researchRequest(question,asOf)).toMatchObject({intents:["tình huống phức tạp"]});
});

it.each([
  ["Bưu kiện vỡ lúc tới nơi. Ai gánh khoản này?", "Bưu kiện vỡ", "trách nhiệm vận chuyển hàng hóa"],
  ["Ảnh cưới xuất hiện trên biển quảng cáo mà chưa xin phép.", "Ảnh cưới xuất hiện trên biển quảng cáo", "quyền cá nhân đối với hình ảnh"],
  ["Chuyến bay dời sang hôm sau, vé đặt phòng mất trắng.", "Chuyến bay dời sang hôm sau", "nghĩa vụ khi chậm chuyến bay"],
])("infers a case before retrieval and reuses that plan for %s",async(question,event,search)=>{
  expect(researchRequest(question,asOf)).toBeUndefined();
  model.mockResolvedValueOnce({text:JSON.stringify({case:true,events:[event],topics:[{label:"Trách nhiệm các bên",search,alternative:"nghĩa vụ của các bên"}]})})
    .mockResolvedValueOnce({text:'{"keep":[0],"missing":[]}'});
  const plan=await inferCaseRequest(question,asOf,()=>{});
  expect(plan).toBeDefined();
  const find=vi.fn(async()=>[sample]);
  const data=await research(question,plan!,find,()=>{});
  expect(model.mock.invocationCallOrder[0]).toBeLessThan(find.mock.invocationCallOrder[0]);
  expect(find).toHaveBeenCalledWith(search,"2026-10-08","asOf");
  expect(model).toHaveBeenCalledTimes(2);
  expect(data.caseFacts?.events).toEqual([event]);
});
it("respects pinned lookups and falls back to direct retrieval on invented events",async()=>{
  expect(await inferCaseRequest("Điều 12 Luật Cư trú",asOf,()=>{})).toBeUndefined();
  expect(model).not.toHaveBeenCalled();
  model.mockResolvedValueOnce({text:JSON.stringify({case:true,events:["đã nghỉ việc"],topics})});
  expect(await inferCaseRequest("Phép năm tính ra sao?",asOf,()=>{})).toBeUndefined();
});

it("preserves a valid case query if the second option exceeds the limit",async()=>{
  const question="Bưu kiện vỡ lúc tới nơi. Ai gánh khoản này?";
  const search="bồi thường bưu gửi bị hỏng";
  model.mockResolvedValueOnce({text:JSON.stringify({case:true,events:["Bưu kiện vỡ"],topics:[{label:"Bồi thường tổn thất",search,alternative:"từ ".repeat(40)}]})});
  const plan=await inferCaseRequest(question,asOf,()=>{});
  expect(plan).toBeDefined();
  const find=vi.fn(async()=>[]);
  await research(question,plan!,find,()=>{});
  expect(find).toHaveBeenCalledExactlyOnceWith(search,"2026-10-08","asOf");
});
