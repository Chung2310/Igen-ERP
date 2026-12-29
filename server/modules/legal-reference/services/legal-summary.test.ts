import { it, expect, vi } from "vitest";
import { pairedEvidence } from "./legal-paired";
import { sourceSummary } from "./legal-summary";
vi.mock("../../../service/openrouter.service", () => ({ openrouterChat: vi.fn() }));

const law = {
  referenceId: "146648",
  symbol: "68/2020/QH14",
  title: "Luật Cư trú",
  sourceUrl: "https://example.org/base",
  effectiveDate: "2021-07-01",
  snapshot: true,
  clause: "1",
  article: "Điều 27",
  citation: "[1]",
  text: "Trích đoạn thử nghiệm thứ nhất.",
};
const parent = {
  ...law,
  referenceId: "185923",
  symbol: "118/2025/QH15",
  sourceUrl: "https://example.org/update",
  title: "Văn bản sửa đổi",
  effectiveDate: "2026-07-01",
  citation: "[3]",
  article: "Điều 4",
  clause: "4",
  text: "Sửa đổi, bổ sung một số khoản của Điều 20 như sau:",
};
const rows = [
  law,
  { ...law, article: "Điều 20", citation: "[2]", text: "Trích đoạn thử nghiệm thứ hai." },
  parent,
  {
    ...parent,
    point: "a",
    citation: "[4]",
    text: "Sửa đổi, bổ sung khoản 2 như sau: “2. Nội dung thứ nhất. Các trường hợp sau đây:",
  },
  {
    ...parent,
    point: "b",
    citation: "[5]",
    text: "Sửa đổi, bổ sung khoản 8 như sau: “8. Nội dung thứ hai, trừ trường hợp ngoại lệ.”.",
  },
  { ...law, citation: "[6]", clause: "3", text: "Công dân không được thực hiện hành vi thử nghiệm." },
].map((row) => ({ ...row, [pairedEvidence]: true }));
const overview = "Quy định mới về tạm trú và thường trú";
it("extracts both subjects, the linked provisions and their exceptions with original citation numbers", async () => {
  const result = await sourceSummary(overview, rows);
  expect(result?.sources).toEqual(rows);
  expect(result?.answer).toContain("01/07/2026");
  expect(result?.answer).toContain("Khoản 2 (trích một phần)");
  expect(result?.answer).toContain("Nội dung thứ hai, trừ trường hợp ngoại lệ.");
  expect(result?.answer).toContain(rows[5].text);
  expect(result?.answer).not.toContain("Các trường hợp sau đây:");
  expect(result?.answer).toContain("CC BY 4.0");
});
it.each(["khác chủ đề", "thiếu liên kết", "khác khoản", "sai nhãn", "thiếu URL", "thiếu điều"])(
  "declines unsafe summaries for %s",
  async (reason) => {
    const copy = rows.map((r) => ({ ...r }));
    if (reason === "thiếu liên kết")
      for (const r of copy) {
        if (r.referenceId === parent.referenceId) r.referenceId = "unknown";
      }
    if (reason === "khác khoản") copy[3].clause = "7";
    if (reason === "sai nhãn") copy[3].text = copy[3].text.replace("2.", "9.");
    if (reason === "thiếu URL") copy[0].sourceUrl = "";
    if (reason === "thiếu điều") copy[1].article = "Điều 27";
    expect(
      await sourceSummary(reason === "khác chủ đề" ? "Quy định mới về khai sinh và khai tử" : overview, copy),
    ).toBeUndefined();
  },
);
const scope = { ...law, article: "Điều 1", text: "Phạm vi điều chỉnh Luật này quy định về nội dung thử nghiệm." };
it("distinguishes general commencement from separate dates and excludes unrelated clauses", async () => {
  const start = {
    ...law,
    article: "Điều 10",
    citation: "[3]",
    text: "Luật này có hiệu lực thi hành từ ngày 01 tháng 7 năm 2021, trừ trường hợp quy định tại khoản 2.",
  };
  const exception = {
    ...start,
    clause: "2",
    citation: "[5]",
    text: "Điều 8 có hiệu lực thi hành từ ngày 01 tháng 01 năm 2021.",
  };
  const other = { ...law, citation: "[2]" };
  const result = await sourceSummary("Bộ luật nào quy định về thử nghiệm sau năm 2026?", [
    scope,
    other,
    start,
    exception,
  ]);
  expect(result?.sources).toEqual([scope, start, exception]);
  expect(result?.answer).toContain(exception.text);
  expect(result?.answer).not.toContain("áp dụng từ năm 2027");
});
it("does not replace analysis for personal or compound questions or mixed laws", async () => {
  expect(await sourceSummary("Luật nào quy định tôi có cần giấy phép không?", [scope])).toBeUndefined();
  expect(await sourceSummary("Luật nào quy định về việc này và xử phạt ra sao?", [scope])).toBeUndefined();
  expect(await sourceSummary("Luật nào quy định về việc này?", [scope, parent])).toBeUndefined();
});
