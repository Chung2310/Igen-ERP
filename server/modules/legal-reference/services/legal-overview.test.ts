import { describe, expect, it, vi, beforeEach } from "vitest";
import { research, researchRequest } from "./legal-overview";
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

  it("bounds concurrency, checks coverage, merges repeated versions and exposes missing dates", async()=>{
    model.mockResolvedValueOnce({text:JSON.stringify({topics})}).mockResolvedValueOnce({text:'{"missing":[0,0,90]}'});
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
    expect(result.missing).toEqual([["Hợp đồng","2025-12-31"]]);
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
    expect(model).toHaveBeenCalledTimes(1);
  });

  it("filters budget, restructuring and overseas employment from a general labor code lookup",async()=>{
    model.mockResolvedValueOnce({text:JSON.stringify({topics,intents:["so sánh"]})}).mockResolvedValueOnce({text:'{"missing":[]}'});
    const rows = ["Quy định Hệ thống Mục lục ngân sách nhà nước","Chế độ đối với cán bộ và người lao động trong sắp xếp tổ chức","Luật Người lao động Việt Nam đi làm việc ở nước ngoài theo hợp đồng","Bộ Luật lao động số 45/2019/QH14","Nghị định hướng dẫn Bộ luật Lao động"].map(title=>({...sample,title,sourceUrl:title,field:"Lao động"}));
    const result=await research(query,{mode:"asOf",dates:["2026-12-30"],intents:["tổng hợp","cập nhật"]},async()=>rows,vi.fn());
    expect(result.evidence.map(r=>r.title)).toEqual(rows.slice(3).map(r=>r.title));
    expect(result.intents).not.toContain("so sánh");
  });

  it("records only stages on the correct active turn",async()=>{
    const send=stageReporter({headers:{"x-legal-request-id":"req"},user:{companyCode:"TEST",id:"u",branchId:"b"}} as never);
    send("planning"); send("verifying");
    await vi.waitFor(()=>expect(update).toHaveBeenCalledTimes(2));
    expect(update.mock.calls[0][0]).toMatchObject({requestId:"req",companyCode:"TEST",userId:"u",branchId:"b",steps:{$elemMatch:{actionId:"legal.document.answer"}}});
    expect(update.mock.calls.map(c=>c[1].$set)).toEqual([{legalStage:"planning"},{legalStage:"verifying"}]);
  });
});
