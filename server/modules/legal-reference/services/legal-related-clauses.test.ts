import {expect,it} from "vitest";
import {relatedClauses} from "./legal-related-clauses";

it("keeps clause introductions and the referenced point only in the same live edition",()=>{
  const root={referenceId:"one",symbol:"A",versionNumber:2,article:"Điều 77",clause:"8",text:"Thực hiện theo điểm đ khoản 6 Điều này.",sourceUrl:"https://example.org"};
  const intro={...root,clause:"6",text:"Các điều kiện"};
  const point={...intro,point:"đ",text:"Điều kiện phù hợp"};
  const other=[{...point,article:"Điều 78"},{...point,referenceId:"other"},{...point,versionNumber:1},{...point,point:"a"}];
  expect(relatedClauses([root],[...other,intro,point])).toEqual([intro,point]);
  expect(relatedClauses([root,intro,point],[...other,intro,point])).toEqual([]);
  expect(relatedClauses([root],other)).toEqual([]);
  expect(relatedClauses([{...root,text:"xem khoản 6 Điều 78"}],[intro,point])).toEqual([]);
});
