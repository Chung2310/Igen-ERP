import { expect, it } from "vitest";
import { naturalTarget } from "./legal-natural";
import { isLegalChunkApplicable } from "./legal-reference.service";
import { expandLegal, headingTarget, verifyCitations, researchIndex } from "./legal-research";

it("translates everyday actions without losing the subject", () => {
  expect(expandLegal("tôi muốn làm tạm trú")).toContain("dang ky tam tru");
  expect(expandLegal("giữ hộ di chúc")).toContain("luu giu di chuc");
  expect(expandLegal("nhập khẩu hàng hóa")).not.toContain("thuong tru");
  expect(expandLegal("làm giấy khai sinh")).toContain("dang ky khai sinh");
});

it("keeps scope restrictions when matching concepts against article headings", async () => {
  expect(expandLegal("Tôi bị đuổi việc")).toContain("sa thai");
  expect(expandLegal("sang tên sổ đỏ")).toContain("chuyen nhuong");
  expect((await headingTarget("Bên vay bùng nợ", new Set(["95942"])))?.articles).toContain("Điều 466");
  expect((await headingTarget("Chia tài sản của vợ chồng khi ly dị", new Set(["36870"])))?.articles).toContain(
    "Điều 59",
  );
  expect(await headingTarget("Bên vay bùng nợ", new Set())).toBeUndefined();
  expect((await researchIndex()).report.questions).toBe(53204);
});
it("rejects unrelated local and sector-specific laws and incomplete dates", () => {
  const date = new Date("2026-12-29");
  const other = {
    id: "x",
    title: "Chế độ thai sản với viên chức",
    status: "effective",
    jurisdiction: "central",
    field: "",
    effectiveDate: "2021-01-01",
    issuingAuthority: "",
  };
  expect(naturalTarget("nghỉ đẻ được bao lâu", [other], date, {}).ids).toEqual([]);
  expect(isLegalChunkApplicable({ status: "repealed" }, date)).toBe(false);
  expect(isLegalChunkApplicable({ status: "upcoming" }, date)).toBe(false);
});
it("rejects invented source codes, amount and article numbers and removes unused sources", () => {
  const src = { citation: "[1]", symbol: "01/2026/QH15", text: "5.000 đồng", article: "Điều 1" };
  const sources = [src, { ...src, citation: "[2]" }];
  expect(verifyCitations("Điều 1 quy định 5.000 đồng [1]", sources)).toEqual([src]);
  for (const input of ["Điều 2 [1]", "10.000 đồng [1]", "[9]", "không dẫn nguồn", "02/2026/QH15 [2]"])
    expect(verifyCitations(input, sources)).toEqual([]);
});
