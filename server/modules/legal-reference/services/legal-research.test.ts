import { expect, it } from "vitest";
import { naturalTarget } from "./legal-natural";
import { isLegalChunkApplicable } from "./legal-reference.service";
import { expandLegal, headingTarget, verifyCitations, researchIndex, subjectScope } from "./legal-research";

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
it("distinguishes the requested action from a background role and related procedures", async () => {
  const allowed = new Set(["146648", "36870", "25699", "170620", "172799"]);
  for (const [question, id, article] of [
    ["Cần đăng ký tạm trú ngay khi rời nơi thường trú không?", "146648", "Điều 27"],
    ["Hồ sơ gia hạn tạm trú cần nộp gì?", "146648", "Điều 28"],
    ["Nhờ văn phòng công chứng giữ hộ di chúc có được không?", "172799", "Điều 61"],
    ["Hôm nay tôi đi làm giấy tờ. Công chứng viên có thể tới tận nơi được không?", "172799", "Điều 46"],
    ["Gplx bị trừ điểm, bao lâu phục hồi điểm?", "170620", "Điều 58"],
    ["Công chứng viên có thể tới tận nơi được không?", "172799", "Điều 46"],
  ]) {
    const result = await headingTarget(question, allowed);
    expect(result?.ids, question).toEqual([id]);
    expect(result?.articles[0], question).toBe(article);
  }
  expect(subjectScope("Vợ chồng muốn nhận con nuôi")?.test("luat nuoi con nuoi")).toBe(true);
  expect(subjectScope("Hồ sơ đăng ký tạm trú cho người nước ngoài")).toBeUndefined();
  expect(await headingTarget("Hồ sơ gia hạn tạm trú", new Set())).toBeUndefined();
});

it("keeps the requested registration separate from an existing registration at another address", async () => {
  const allowed = new Set(["146648"]);
  const q = "Em thuê trọ ngoài xã nơi đăng ký thường trú nhưng chưa biết sẽ ở bao lâu, cần đăng ký tạm trú ngay ko?";
  expect((await headingTarget(q, allowed))?.articles).toEqual(["Điều 27"]);
  const reverse = "Tôi ở ngoài nơi đăng ký tạm trú, muốn đăng ký thường trú thì cần điều kiện gì?";
  expect((await headingTarget(reverse, allowed))?.articles[0]).toBe("Điều 20");
});

it("prefers national titles on ties while preserving explicit local filters", () => {
  const shared = { title: "Luật Giáo dục", status: "effective", field: "", effectiveDate: "2020-01-01", issuingAuthority: "" };
  const local = { ...shared, title: "Kế hoạch giáo dục", jurisdiction: "local", id: "1" };
  const central = { ...shared, jurisdiction: "central", id: "2" };
  const rows = [local, central];
  const date = new Date("2026-07-23");
  expect(naturalTarget("giáo dục", rows, date, {}).ids?.[0]).toBe("2");
  expect(naturalTarget("giáo dục", rows, date, { jurisdiction: "local" }).ids).toEqual(["1"]);
});

it("rejects invented source codes, amount and article numbers and removes unused sources", () => {
  const src = { citation: "[1]", symbol: "01/2026/QH15", text: "5.000 đồng", article: "Điều 1" };
  const sources = [src, { ...src, citation: "[2]" }];
  expect(verifyCitations("Điều 1 quy định 5.000 đồng [1]", sources)).toEqual([src]);
  for (const input of ["Điều 2 [1]", "10.000 đồng [1]", "[9]", "không dẫn nguồn", "02/2026/QH15 [2]"])
    expect(verifyCitations(input, sources)).toEqual([]);
});
