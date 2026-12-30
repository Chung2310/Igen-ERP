import { describe, it, expect, vi } from "vitest";
import { discoverOfficialIds, readOfficialPassages, publicCandidates } from "./legal-online";
import { ministry } from "./legal-official";

const day="2026-12-31";
const row={id:"12345",sourceUrl:ministry+"12345",symbol:"99/2026/NĐ-CP",title:"Nghị định về hợp đồng dịch vụ",
  issuingAuthority:"Chính phủ",jurisdiction:"central",status:"effective",issueDate:"2026-01-02",effectiveDate:"2026-03-01",field:"Dịch vụ"};
const doc={id:row.id,docNum:row.symbol,agencyName:row.issuingAuthority,documentIssues:[{agencyName:row.issuingAuthority}],
  status:"Publish",lang:"vi",docGroup:"VBQPPL",issueDate:row.issueDate,effFrom:row.effectiveDate,
  effStatus:{code:"CHL",name:"Còn hiệu lực"},hasContent:true,
  documentContent:{id:row.id,content:"<p>Điều 1. Phạm vi</p><p>Điều 2. Hợp đồng dịch vụ</p><p>1. Nội dung hợp đồng dịch vụ.</p>"}};
const query="Điều 2 Nghị định 99/2026/NĐ-CP";
const read=(patch={})=>vi.fn(async(_url:string)=>JSON.stringify({success:true,data:{...doc,...patch}}));
describe("official gap lookup",()=>{
  it("retrieves public text for the exact instrument, without sending a personal question",async()=>{
    const request=read();
    const rows=await readOfficialPassages(row,day,query+" cho tôi, email test@example.com",request);
    expect(request.mock.calls).toEqual([[row.sourceUrl]]);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every(s=>s.article==="Điều 2" && s.online && s.sourceUrl===row.sourceUrl)).toBe(true);
  });
  it.each([{id:"67"},{status:"Draft"},{agencyName:"Khác"},{effStatus:{code:"HHL1P",name:"Hết hiệu lực một phần"}},
    {docNum:"01/2025/QH15"},{effFrom:"2027-01-01"},{effTo:day},{hasClauseRelation:true},{isConsolidatedDocument:true},
    {hasContent:false},{documentContent:{id:"2",content:"Điều 2. Không phù hợp"}}])("rejects unverifiable metadata %o",async change=>{
    expect(await readOfficialPassages(row,day,query,read(change))).toEqual([]);
  });
  it("never follows arbitrary links or broadens pinned lookups",async()=>{
    const request=read();
    expect(await readOfficialPassages({...row,sourceUrl:"https://other.invalid"},day,query,request)).toEqual([]);
    expect(request).not.toHaveBeenCalled();
    expect(publicCandidates([row],query,day,{})).toEqual([row]);
    expect(publicCandidates([row],query,day,{authority:"Bộ Tài chính"})).toEqual([]);
    expect(publicCandidates([row],query,"2025-12-31",{})).toEqual([]);
    expect(publicCandidates([row],query.replace("99/","88/"),day,{})).toEqual([]);
    expect(publicCandidates([row],"quy định về hợp đồng dịch vụ",day,{})).toEqual([row]);
  });
});

it("discovers new IDs with public terms only and honors provider throttling",async()=>{
  vi.stubEnv("APIBOX_API_KEY","test-only");
  const send=vi.fn(async (url: string | URL | Request)=>{
    if(send.mock.calls.length===2) return new Response(null,{status:429,headers:{"Retry-After":"60"}});
    return Response.json({items:[{id:"9876",title:"Nghị định về hợp đồng dịch vụ",number:"08/2026/NĐ-CP",issuedDate:"03/01/2026",
      status:"Còn hiệu lực",agency:"Chính phủ",effectiveDate:"12/02/2026"}]});
  });
  vi.stubGlobal("fetch",send);
  try {
    const list=await discoverOfficialIds("hợp đồng dịch vụ",[row],[row],day,{});
    expect(list[0]?.sourceUrl).toBe(ministry+"9876");
    const url=new URL(String(send.mock.calls[0][0]));
    expect(url.hostname).toBe("apibox.io.vn");
    expect(url.searchParams.get("q")).toBe("hop dong dich vu");
    await discoverOfficialIds("hợp đồng dịch vụ test@example.com",[row],[row],day,{});
    expect(String(send.mock.calls[1][0])).not.toContain("example");
    expect(await discoverOfficialIds("hợp đồng dịch vụ",[row],[row],day,{})).toEqual([]);
    expect(send).toHaveBeenCalledTimes(2);
  } finally {vi.unstubAllGlobals();vi.unstubAllEnvs();}
});
