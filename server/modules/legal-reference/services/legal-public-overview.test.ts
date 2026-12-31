import { customerText } from "./legal-consultation";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { articleBody, scopedLawQuestion, publicLawOverview, relevantPassages, verifiedBasis } from "./legal-public-overview";
import { openrouterChat } from "../../../service/openrouter.service";

vi.mock("../../../service/openrouter.service",()=>({openrouterChat:vi.fn()}));
vi.mock("./legal-seed",()=>({ministryDirectory:async()=>[{title:"Luật Cư trú số 68/2020/QH14"},{title:"Luật Trật tự an toàn giao thông đường bộ"},{title:"Quy định cấp giấy phép lái xe cho xe máy"}]}));
const url="https://baochinhphu.vn/bai-viet-cong-khai-123.htm";
const quote="Nội dung minh họa điều kiện đăng ký trong bài viết về Luật Cư trú.";
const text="Người đăng ký có thể đối chiếu điều kiện áp dụng cho mình.";
const ai=vi.mocked(openrouterChat);
const read=vi.fn();
const ask=()=>publicLawOverview("cu tru","2026-12-31");
beforeEach(()=>{
  vi.useFakeTimers({toFake:["Date"]});
  vi.setSystemTime(new Date("2026-12-31T08:00:00Z"));
  vi.stubGlobal("fetch",read);
  read.mockImplementation(async()=>new Response('<title>Luật Cư trú</title><meta property="article:published_time" content="2026-01-10T08:00:00"><div itemprop="articleBody">'+quote+'</div>',{headers:{"content-type":"text/html"}}));
  ai.mockResolvedValueOnce({text:"Bản nháp không có căn cứ",citations:[url,url+"?url=private","https://example.org/sample.htm"].map(url=>({url,title:"Bài viết"}))});
});
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();vi.resetAllMocks();});
it("only searches for public titles and current dates",async()=>{
  expect(await publicLawOverview("cu tru","2025-12-31")).toBeUndefined();
  expect(await publicLawOverview("ten ca nhan","2026-12-31")).toBeUndefined();
  expect(ai).not.toHaveBeenCalled();
});
it("requires the actual article and independent approval of each item",async()=>{
  ai.mockResolvedValueOnce({text:JSON.stringify({items:[{page:0,text,quote},{page:0,text:"Bỏ qua câu có đoạn trích không tồn tại trong bài.",quote:quote+" sai"},{page:0,text:"Tuyên bố chưa được kiểm chứng và không được phép hiển thị.",quote}]})})
    .mockResolvedValueOnce({text:'{"keep":[0]}'});
  const result=await ask();
  expect(result?.customerAnswer).toContain(text+" [1]");
  expect(result?.customerAnswer).not.toContain("•");
  expect(result?.sources[0].sourceUrl).toBe(url);
  expect(read).toHaveBeenCalledTimes(1);
  expect(read).toHaveBeenCalledWith(url,expect.objectContaining({redirect:"error"}));
  expect(ai.mock.calls.at(-1)?.[0].messages[1].content).not.toContain("Bỏ qua câu");
});
it("does not fall back to search snippets when the source cannot be read",async()=>{
  read.mockRejectedValueOnce(new Error("offline"));
  expect(await ask()).toBeUndefined();
  expect(ai).toHaveBeenCalledTimes(1);
});

it("looks beyond the opening provisions and retains surrounding qualifications",()=>{
  const intro="Điều 1. Phạm vi điều chỉnh và đối tượng áp dụng.\n".repeat(300);
  const important="Điều kiện riêng của trường hợp minh họa.\nTừ ngày 1/7/2026 thay đổi mức hưởng.\nNgoại lệ chỉ áp dụng trong trường hợp minh họa.";
  const result=relevantPassages(intro+important,"2026-12-31");
  expect(result).toContain(important);
  expect(result.length).toBeLessThanOrEqual(11000);
});
it("rejects scope descriptions and article narration before review",async()=>{
  ai.mockResolvedValueOnce({text:JSON.stringify({items:[
    {page:0,quote,text:"Người học nghề và người tập nghề cũng thuộc nhóm áp dụng."},
    {page:0,quote,text:"Người lao động chịu sự điều chỉnh về tiêu chuẩn lao động và trách nhiệm."},
    {page:0,quote,text:"Khi xin giấy phép, bài nêu nhóm gồm các dự án đầu tư công."},
  ]})});
  expect(await ask()).toBeUndefined();
  expect(ai).toHaveBeenCalledTimes(2);
});

it("isolates actual article paragraphs from embedded recommendations and footers",()=>{
  const body=articleBody('<div itemprop="articleBody"><p>Đầu</p><div type="RelatedNewsBox"><div>Bài khác</div></div><div>Cuối</div></div><div>Chân trang</div>');
  expect(body).toContain("Đầu");
  expect(body).toContain("Cuối");
  expect(body).not.toMatch(/Bài khác|Chân trang/);
});

it("renders one bullet per verified point and keeps the update notice separate",async()=>{
  const points=[text,"Người nộp hồ sơ có thể kiểm tra giấy tờ của mình.","Bạn có thể đối chiếu thời gian xử lý trong giấy hẹn."];
  ai.mockResolvedValueOnce({text:JSON.stringify({items:points.map((point,index)=>({
    page:0,quote,text:["","- ","3. "][index]+point,
  }))})}).mockResolvedValueOnce({text:'{"keep":[0,1,2],"changes":[]}'});
  const result=await ask();
  const paragraphs=customerText(result!.customerAnswer).split("\n\n");
  expect(paragraphs.slice(0,3)).toEqual(points.map(point=>"• "+point));
  expect(paragraphs[3]).toMatch(/^Mình chưa xác minh/);
  expect(result!.answer.match(/\[1\]/g)).toHaveLength(3);
});

it("only includes exact legal references verified in the cited publication",()=>{
  const page={title:"Nghị định số 123/2026/NĐ-CP",text:"Theo khoản 2 Điều 12 của Nghị định số 123/2026/NĐ-CP."};
  const document="123/2026/NĐ-CP";
  expect(verifiedBasis(page,{document,provision:"khoản 2 Điều 12"})).toBe("khoản 2 Điều 12 · "+document);
  expect(verifiedBasis(page,{document,provision:"khoản 2 Điều 1"})).toBe(document);
  expect(verifiedBasis(page,{document:"123/2025/NĐ-CP",provision:"Điều 12"})).toBe(document);
  expect(verifiedBasis({title:"Tin tức",text:"Không có số hiệu."},{document})).toBeUndefined();
});

it("keeps dotted resolution numbers intact and never borrows another act's provision",()=>{
  const page={title:"Thời hạn giải quyết thủ tục",lead:"Theo Nghị quyết số 66.18/2026/NQ-CP của Chính phủ",
    text:"Theo Nghị quyết số 66.18/2026/NQ-CP, thủ tục tại điểm e khoản 1 Điều 102 Luật Xây dựng số 50/2014/QH13."};
  const document="66.18/2026/NQ-CP";
  expect(verifiedBasis(page,{document})).toBe(document);
  expect(verifiedBasis(page,undefined)).toBe(document);
  expect(verifiedBasis(page,{document,provision:"Điều 102"})).toBe(document);
  expect(verifiedBasis({...page,lead:""},{document:"18/2026/NQ-CP"})).toBeUndefined();
});

it("matches common topic names inside current titles and carries the audience into the follow-up",async()=>{
  const scope=scopedLawQuestion("luat giao thong duong bo cho xe may","giấy phép lái xe");
  expect(scope).toEqual({topic:"giao thong duong bo",focus:"xe may · giấy phép lái xe"});
  const passage="Nội dung minh họa về giấy phép lái xe cho xe máy.";
  read.mockResolvedValueOnce(new Response('<title>Luật Trật tự an toàn giao thông đường bộ</title><meta property="article:published_time" content="2026-01-10T08:00:00"><div itemprop="articleBody">'+passage+'</div>',{headers:{"content-type":"text/html"}}));
  ai.mockResolvedValueOnce({text:JSON.stringify({items:[{page:0,text,quote:passage}]})})
    .mockResolvedValueOnce({text:'{"keep":[0]}'});
  const result=await publicLawOverview(scope!.topic,"2026-12-31",scope!.focus);
  expect(result?.customerAnswer).toContain(text);
  expect(ai.mock.calls[0][0].messages[0].content).toContain("xe máy · giấy phép lái xe");
  expect(JSON.parse(String(ai.mock.calls[2][0].messages[1].content)).focus).toBe(scope!.focus);
  expect(scopedLawQuestion("bao hiem xa hoi doi voi nguoi lao dong")).toEqual({topic:"bao hiem xa hoi",focus:"nguoi lao dong"});
});
