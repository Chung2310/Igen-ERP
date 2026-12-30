import {expect,it} from "vitest";
import {activityExceptions,exceptionChecklist,prerequisiteSummary,relatedClauses} from "./legal-related-clauses";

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

it("pairs an obligation with a matching exception only within the same clause and edition",()=>{
  const rule={referenceId:"A",sourceUrl:"https://example.org",symbol:"VB",versionNumber:1,article:"Điều 2",clause:"3",text:"Cơ sở phải đăng ký trừ các trường hợp sau đây:"};
  const point={...rule,point:"b",text:"Cửa hàng nhỏ có diện tích dưới ngưỡng quy định."};
  const pool=[{...point,article:"Điều 5"}, {...point,versionNumber:2}, {...point,clause:"4"}, point,rule];
  expect(activityExceptions(pool,"cua hang nho")).toEqual([{rule,point}]);
  expect(activityExceptions(pool,"cửa hàng lớn")).toEqual([]);
  expect(activityExceptions(pool,"cửa")).toEqual([]);
});

it("renders just a sourced prerequisite and never decides eligibility",()=>{
  const day="2026-01-05";
  const rule={referenceId:"A",sourceUrl:"https://example.org",symbol:"VB",versionNumber:1,article:"Điều 2",clause:"3",citation:"[3]",status:"effective",effectiveDate:"2026-01-01",researchDates:[day],text:"Trước khi mở cửa, chủ cơ sở phải có giấy chứng nhận trừ các trường hợp sau đây:"};
  const point={...rule,point:"b",citation:"[2]",text:"Cửa hàng nhỏ có diện tích dưới ngưỡng quy định."};
  const summary=prerequisiteSummary(rule,point,day,"cua hang nho");
  expect(summary).toContain("chủ cơ sở phải có giấy chứng nhận trước khi mở cửa [3]");
  expect(summary).toContain("chưa đủ để kết luận [2]");
  for(const change of [{status:"partially_effective"},{effectiveDate:"2027-01-01"},{text:rule.text+" Thêm điều kiện."},{clause:"9"}]){
    expect(prerequisiteSummary({...rule,...change},point,day,"cua hang nho")).toBeUndefined();
  }
});

it("preserves all limits and exclusions for a selected exemption, never infers omitted criteria",()=>{
  const day="2026-01-05";
  const rule={referenceId:"A",sourceUrl:"https://example.org",symbol:"VB",versionNumber:1,article:"Điều 2",clause:"3",citation:"[3]",status:"effective",effectiveDate:"2026-01-01",researchDates:[day],text:"Trước khi mở cửa, chủ cơ sở phải có giấy chứng nhận trừ các trường hợp sau đây:"};
  const point={...rule,point:"b",citation:"[2]",text:"Cửa hàng nhỏ có diện tích dưới 100 m 2 có quy mô dưới 10 người và không thuộc một trong các nhóm: bán thực phẩm; kinh doanh hóa chất;"};
  const render=(text:string,choice="trường hợp miễn giấy chứng nhận")=>exceptionChecklist(rule,{...point,text},day,"cua hang nho",choice);
  const result=render(point.text);
  for(const term of ["đồng thời","dưới 100 m²","dưới 10 người","Bán thực phẩm","Kinh doanh hóa chất","[3][2]"]) expect(result).toContain(term);
  expect(render(point.text,"miễn lệ phí")).toBeUndefined();
  expect(render(point.text.slice(0,-1))).toBeUndefined();
  expect(render(point.text.replace("có quy mô","hoặc có quy mô"))).toBeUndefined();
  expect(render(point.text.replace("100","nhiều"))).toBeUndefined();
});
