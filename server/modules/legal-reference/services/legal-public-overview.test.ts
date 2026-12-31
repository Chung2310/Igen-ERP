import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { publicLawOverview } from "./legal-public-overview";
import { openrouterChat } from "../../../service/openrouter.service";

vi.mock("../../../service/openrouter.service",()=>({openrouterChat:vi.fn()}));
vi.mock("./legal-seed",()=>({ministryDirectory:async()=>[{title:"Luật Cư trú số 68/2020/QH14"}]}));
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
