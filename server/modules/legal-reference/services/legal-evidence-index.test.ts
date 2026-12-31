import { expect, it } from "vitest";
import { articleReview, buildRelations, relations } from "./legal-relations";
import { inferDomains, matchesField, searchDomains } from "./legal-domains";
import { fuseHeadings } from "./legal-semantic";
import { headingTarget } from "./legal-research";
import { rankNatural } from "./legal-ranking";

it("keeps ambiguous rentals apart from taxes and preserves official fields",()=>{
  const row={title:"Điều kiện đăng ký thường trú tại chỗ ở thuê",field:"Chưa phân loại"};
  expect(searchDomains(row)).toEqual(["Cư trú"]);
  expect(matchesField(row,"cu tru")).toBe(true);
  expect(matchesField(row,"Thuế")).toBe(false);
  expect(matchesField({title:"",field:"Cho thuê nhà"},"Thuế")).toBe(false);
  expect(matchesField({title:"",field:"Quản lý thuế"},"Thuế")).toBe(true);
  expect(row.field).toBe("Chưa phân loại");
  expect(inferDomains("Quy định về thuế thu nhập và tiền lương")).toEqual(expect.arrayContaining(["Thuế","Lao động"]));
  expect(inferDomains("Xây dựng văn bản quy phạm pháp luật")).not.toContain("Xây dựng");
  expect(inferDomains("Quyết định số 01")).toEqual([]);
});

it("uses subject fit as a tiebreaker across domains",()=>{
  const base={score:1,text:"thủ tục đăng ký",symbol:"A",issuingAuthority:"A"};
  const rows=[{...base,title:"Quản lý ngân sách"},{...base,title:"Luật Cư trú"}];
  expect(rankNatural("đăng ký tạm trú",["dang","ky"],rows,true)[0].title).toBe("Luật Cư trú");
});

it("indexes all partial documents without equating missing links to validity",async()=>{
  const data=await relations();
  expect(Object.keys(data.partial)).toHaveLength(4967);
  expect(Object.values(data.partial).flat()).toHaveLength(70894);
  const [id,flags]=Object.entries(data.flags)[0];
  const flagged=Object.keys(flags)[0];
  const result=await articleReview("partial:"+id,[flagged,flagged,"Điều 999999"],[]);
  expect(result.map(r=>r.state)).toEqual(["check_change","unknown"]);
  expect(result[0].references.length).toBeGreaterThan(0);
  const available=data.partial["139264"];
  expect((await articleReview("partial:139264",available,[])).every(r=>r.state!=="approved")).toBe(true);
  expect((await articleReview("partial:139264",available,["Điều 105"])).filter(r=>r.state==="approved").map(r=>r.article)).toEqual(["Điều 105"]);
});

it("uses the direction of amendments and guidance without treating citations as changes",()=>{
  const graph=buildRelations({links:{a:[["b","Sửa đổi, bổ sung"]],b:[["c","Văn bản HD, QĐ chi tiết"],["d","Căn cứ"]]},partial:{},flags:{}});
  expect([...graph.related.get("b")!]).toEqual([["a","change"],["c","guidance"]]);
  expect(graph.related.has("a")).toBe(false);
});

it("does not resolve close semantic votes across laws without corroboration",()=>{
  const topics:[string,string,string][]=[["a","Điều 1","A"],["b","Điều 2","B"]];
  expect(fuseHeadings(undefined,[["a","Điều 1",0.91],["b","Điều 2",0.92]],topics,true)).toBeUndefined();
  expect(fuseHeadings(undefined,[["a","Điều 1",0.85],["b","Điều 2",0.98]],topics,true)?.ids).toEqual(["b"]);
  expect(fuseHeadings(undefined,[["b","Điều 2",NaN]],topics,true)).toBeUndefined();
});

it("retains the alternative reading of a repeated civil-law heading",async()=>{
  const hit=await headingTarget("Cho mình hỏi về năng lực hành vi dân sự của cá nhân thì xem điều nào?",new Set(["95942"]),undefined,new Map([["95942","Bộ luật Dân sự"]]));
  expect(hit?.articles).toEqual(expect.arrayContaining(["Điều 19","Điều 674"]));
});
