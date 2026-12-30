import { expect, it } from "vitest";
import { consultationScore, customerText, focusQuestion, wantsReferences } from "./legal-consultation";

it("requires all five scores and uses the weighted threshold without rounding",()=>{
  const scores={relevance:100,accuracy:100,coverage:100,clarity:50,usefulness:50};
  expect(consultationScore(scores)).toBe(85);
  expect(consultationScore({...scores,relevance:99})).toBe(84.75);
  for(const relevance of [NaN,undefined,"100",101,-1])
    expect(consultationScore({...scores,relevance})).toBe(0);
});

it("keeps practical dates but removes private citation markers and lookup details",()=>{
  expect(customerText("Kiểm tra ngày 01/03/2026 [1][2].\n\nNgày tra cứu: 15:00")).toBe("Kiểm tra ngày 01/03/2026.");
  expect(wantsReferences("Cho mình dẫn nguồn giúp nhé")).toBe(true);
  expect(wantsReferences("Thủ tục khai thác nguồn nước")).toBe(false);
  expect(wantsReferences("Không cần trích dẫn")).toBe(false);
  expect(focusQuestion(["Hợp đồng","tiền lương","nguồn văn bản"])).toBe("Bạn muốn tìm hiểu kỹ hơn về hợp đồng hay tiền lương?");
});
