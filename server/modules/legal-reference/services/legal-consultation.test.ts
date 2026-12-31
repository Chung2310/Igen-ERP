import { expect, it } from "vitest";
import { coveredSubject, consultationScore, updateNotice, customerText, focusQuestion, wantsReferences } from "./legal-consultation";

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

it("distinguishes practical guidance from a verified change for the requested year",()=>{
  const ordinary=updateNotice("Khi thay đổi thiết kế, bạn cần kiểm tra loại công trình [1].\nBạn định xây ở đâu?","2026-12-30",false);
  expect(ordinary).toContain("chưa xác định được điểm nào mới trong năm 2026");
  expect(ordinary.endsWith("Bạn định xây ở đâu?")).toBe(true);
  expect(updateNotice("Điểm mới là quy trình đã thay đổi [1].","2026-12-30",true)).not.toContain("chưa xác định được điểm nào mới");
});

it("prefers a supported topic with concrete conditions over generic or incomplete groups",()=>{
  const ref={role:"điều kiện",citation:"[1]"};
  const group={topic:"Hồ sơ",coverage:"có căn cứ",references:[ref]};
  const groups=[{...group,topic:"Đối tượng",references:[{...ref,role:"đối tượng"}]},
    {...group,topic:"Thẩm quyền",coverage:"thiếu",references:[ref,ref,ref]},group];
  expect(coveredSubject(groups,groups.map(g=>g.topic))).toEqual(group);
  expect(coveredSubject(groups,["Thẩm quyền"])).toBeUndefined();
});
