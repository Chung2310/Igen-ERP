import { expect, it } from "vitest";
import { spokenTerms, spokenHeading } from "./legal-spoken";
import { topicHints } from "./legal-natural";
import { normalizeLegal } from "./legal-research";
import { guidance } from "./legal-analysis";

it("preserves numbers and negation when translating chat shorthand", () => {
  expect(
    spokenTerms(normalizeLegal("Cty k cho em làm 8 tiếng có dc ko?")),
  ).toBe("cong ty khong cho em lam 8 tieng co duoc khong");
  expect(spokenTerms("diem k khoan 1")).toBe("diem k khoan 1");
  expect(guidance()).toContain("câu đầu");
});

it("uses the action and the requested detail to choose among headings", () => {
  const topics: [string, string, string][] = [
    ["A", "Điều 2", "Thẩm quyền đăng ký kết hôn"],
    ["A", "Điều 3", "Hồ sơ đăng ký kết hôn"],
    ["A", "Điều 4", "Thời hạn đăng ký kết hôn"],
  ];
  const find = (q: string) =>
    spokenHeading(
      normalizeLegal(q),
      topics,
      topics.map((t) => normalizeLegal(t[2])),
      new Set(["A", "B"]),
    );
  expect(find("Bọn mình định đăng ký kết hôn, tới chỗ nào?")?.articles).toEqual(
    ["Điều 2"],
  );
  expect(find("Đăng ký kết hôn em phải mang theo gì?")?.articles).toEqual([
    "Điều 3",
  ]);
  expect(find("Đăng ký kết hôn mất bao lâu?")?.articles).toEqual(["Điều 4"]);
  expect(find("Đăng ký kết hôn với người nước ngoài ở đâu?")).toBeUndefined();
  expect(find("Đăng ký kết hôn ở đâu và mang theo gì?")).toBeUndefined();
  expect(find("Mình tìm quy định về đăng ký kết hôn ở đâu?")).toBeUndefined();
  topics.push(["B", "Điều 8", "Thẩm quyền đăng ký kết hôn"]);
  expect(find("Đăng ký kết hôn ở đâu?")).toBeUndefined();
});

it("distinguishes ordinary working hours from other activities", () => {
  expect(
    topicHints("Công ty bắt em làm 10 tiếng mỗi ngày đúng ko?"),
  ).toContain("thoi gio lam viec binh thuong");
  for (const q of [
    "Em học làm 8 tiếng mỗi ngày",
    "Tôi làm 3 tiếng mỗi ngày để tăng ca",
    "Em làm 8 tiếng mỗi ngày tính lương thế nào?",
  ])
    expect(topicHints(q)).toBeUndefined();
});
