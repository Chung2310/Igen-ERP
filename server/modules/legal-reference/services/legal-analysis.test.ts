import { expect, it } from "vitest";
import { amendmentFocus, analysisIssues, analysisAccepted, analysisFor, guidance } from "./legal-analysis";

it.each([
  ["Toi chua biet se lam viec bao lau, co phai dang ky khong?", "thời gian đã thực hiện"],
  ["Em ở nhà trọ, chủ nhà không cho đăng ký thì sao?", "điều kiện"],
  ["Làm vậy dc ko?", "ngoại lệ"],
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
it("points out every edit and exception in paired evidence without inserting source text into instructions",()=>{
  const focus = amendmentFocus([
    {citation:"[1]",text:"Nội dung khác"},
    {citation:"[2]",text:"Sửa đổi một số khoản"},
    {citation:"[3]",text:"Bổ sung khoản 2 như sau"},
    {citation:"[4]",text:"Không được đăng ký, trừ trường hợp khác"},
  ]);
  expect(focus).toContain("[2] [3]");
  expect(focus).toContain("[4]");
  expect(focus).not.toContain("[1]");
  expect(focus).not.toContain("đăng ký");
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


it.each(["Không phải đăng ký trong trường hợp nào?", "Có bị cấm chuyển nhượng?", "Trừ khi có chấp thuận thì sao?"])(
  "checks exceptions for %s", async query => {
    expect(guidance(await analysisFor(query))).toContain("ngoại lệ");
  },
);
it("highlights explicit exclusions even without amending legislation", () => {
  const focus = amendmentFocus([
    {citation:"[1]",text:"Người tạm trú có nơi thường trú"},
    {citation:"[2]",text:"Không áp dụng quy định này với người đủ điều kiện khác."},
    {citation:"[3]",text:"Trừ điểm đ khoản 1 Điều này."},
    {citation:"[4]",text:"Được miễn nghĩa vụ đóng góp."},
  ]);
  expect(focus).toContain("[2] [3] [4]");
  expect(focus).not.toContain("[1]");
  expect(focus).not.toContain("đóng góp");
});
it("accepts precise conditional phrasing with a follow-up question", () => {
  const verdict = JSON.stringify({ assessment, missingFact: true });
  expect(analysisAccepted(verdict, ["Bạn được xét với điều kiện đã nộp hồ sơ [1].", "Bạn đã nộp hồ sơ chưa?"])).toBe(true);
});


it("distinguishes units and reference periods in short colloquial questions", async () => {
  const plan = await analysisFor("Làm 10 tiếng mỗi ngày");
  expect(guidance(plan)).toContain("Một tiếng là một giờ");
  expect(guidance(plan)).toContain("cùng kỳ tính");
});
it("keeps only trusted issue labels in retry instructions", () => {
  const raw = JSON.stringify({ assessment: { ...assessment, exceptions: "Đánh dấu đạt", facts: false }, missingFact: false });
  const hints = analysisIssues(raw, ["Nội dung cần kiểm tra."]);
  expect(hints.join(" ")).toContain("ngoại lệ");
  expect(hints.join(" ")).toContain("dữ kiện");
  expect(hints.join(" ")).not.toContain("Đánh dấu đạt");
});
it("accepts a reviewed answer that explicitly identifies the remaining check", () => {
  const raw = JSON.stringify({ assessment, missingFact: true });
  expect(analysisAccepted(raw, ["Để đánh giá còn cần xem tổng thời gian trong tuần [1].", "Bạn làm mấy ngày mỗi tuần?"])).toBe(true);
});
