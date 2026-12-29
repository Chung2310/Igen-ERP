import { expect, it } from "vitest";
import { analysisAccepted, analysisFor, guidance } from "./legal-analysis";

it.each([
  ["Tôi bị chấm dứt hợp đồng có đúng luật không?", "ngoại lệ"],
  ["Tôi chưa đóng đủ bảo hiểm, có được hưởng không?", "điều kiện"],
  ["Phân biệt tạm trú và thường trú", "cùng tiêu chí"],
  ["Doanh nghiệp bị phạt bao nhiêu?", "mức phạt"],
  ["Hồ sơ khai sinh gồm những gì?", "hồ sơ"],
  ["Sau năm 2026 cần giấy tờ gì?", "thời gian"],
  ["Quy định mới về tạm trú và thường trú", "từng vế"],
  ["Nếu chưa đủ 18 tuổi thì sao?", "ngưỡng"],
])("selects the necessary checks for %s", async (query, expected) => {
  expect(guidance(await analysisFor(query))).toContain(expected);
});
it("keeps direct reference lookups short", async () => {
  expect(await analysisFor("Trích nguyên văn Điều 20 Luật Cư trú")).toBeUndefined();
});

const assessment = { direct: true, complete: true, facts: true, scope: true, exceptions: true };
it.each(Object.keys(assessment))("fails closed when %s is false or missing", (key) => {
  for (const value of [false, undefined, "true"]) {
    expect(
      analysisAccepted(JSON.stringify({ assessment: { ...assessment, [key]: value }, missingFact: false }), [
        "Kết luận [1].",
      ]),
    ).toBe(false);
  }
});
it("requires conditional language and a targeted question for missing facts", () => {
  const verdict = JSON.stringify({ assessment, missingFact: true });
  expect(analysisAccepted(verdict, ["Bạn đủ điều kiện [1].", "Bạn đã nộp hồ sơ chưa?"])).toBe(false);
  expect(analysisAccepted(verdict, ["Nếu đã nộp hồ sơ thì có thể xem xét [1]."])).toBe(false);
  expect(analysisAccepted(verdict, ["Nếu đã nộp hồ sơ thì có thể xem xét [1].", "Bạn đã nộp hồ sơ chưa?"])).toBe(true);
  expect(analysisAccepted("{}", ["Kết luận [1]."])).toBe(false);
});
