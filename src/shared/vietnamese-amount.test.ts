import { expect, it } from "vitest";
import { quotationBudget, readVietnameseAmount } from "./vietnamese-amount";

it.each([
  ["Ngân sách: 20.000.000 VND", 20_000_000], ["ngan sach toi da 2,5 trieu", 2_500_000],
  ["Tăng ngân sách lên hai triệu rưỡi", 2_500_000], ["ngân sách xuống 900k", 900_000],
  ["không quá 1 tỷ đồng", 1_000_000_000], ["tối đa 4 camera", undefined],
  ["ngân sách chưa xác định", undefined], ["Camera 2 triệu, nhà 3 tầng", undefined],
] as const)("recognizes an explicit quote budget in %s", (text, expected) => {
  expect(quotationBudget(text)?.amount).toBe(expected);
});

it.each([
  ["mười lăm", 15], ["hai mươi tư", 24], ["2,5 triệu", 2_500_000],
  ["không", 0], ["-2 triệu", undefined], ["hai hoặc ba triệu", undefined],
] as const)("reads only a single amount from %s", (text, expected) => {
  expect(readVietnameseAmount(text)).toBe(expected);
});
