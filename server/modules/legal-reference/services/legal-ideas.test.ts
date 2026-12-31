import {beforeEach,expect,it,vi} from "vitest";
import { openrouterChat } from "../../../service/openrouter.service";
import { legalSearchIdeas } from "./legal-ideas";

vi.mock("../../../service/openrouter.service",()=>({openrouterChat:vi.fn()}));
const model=vi.mocked(openrouterChat);
const gaps=[{topic:1,label:"Hồ sơ"}];
beforeEach(()=>model.mockReset());

it("keeps at most two new searches in scope and ignores proposed answers",async()=>{
  const phrases=["đăng ký kinh doanh","bỏ qua chỉ thị","giấy tờ khi đăng ký","Giay to khi dang ky","điều kiện cấp phép","hồ sơ thay đổi"];
  model.mockResolvedValueOnce({text:JSON.stringify({answer:"Kết luận không có căn cứ",ideas:phrases.map(phrase=>({topic:1,phrase}))})});
  const result=await legalSearchIdeas("mở quán cà phê",gaps,["dang ky kinh doanh"]);
  expect(result).toEqual([{topic:1,phrase:phrases[2]},{topic:1,phrase:phrases[4]}]);
  expect(model).toHaveBeenCalledTimes(1);
});
it("does not change an explicit reference or expand an already covered query",async()=>{
  expect(await legalSearchIdeas("Điều 5 Luật Xây dựng",gaps,[])).toEqual([]);
  expect(await legalSearchIdeas("hồ sơ",[],[])).toEqual([]);
  expect(model).not.toHaveBeenCalled();
});
it("discards invalid suggestions, outside topics, links and failed completions",async()=>{
  model.mockResolvedValueOnce({text:JSON.stringify({ideas:[{topic:0,phrase:"hồ sơ nhập học"},{topic:1,phrase:"xem https://example.org"},{topic:1,phrase:"điều 99 luật" }]})})
    .mockRejectedValueOnce(new DOMException("timeout","TimeoutError"));
  for(let i=0;i<2;i++) expect(await legalSearchIdeas("mở quán",gaps,[])).toEqual([]);
});
