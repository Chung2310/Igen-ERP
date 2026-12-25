import { expect, it } from "vitest";
import { quotePublicErp, initialIndustryPricingSelection, quoteErp, quoteErpV5 } from "./erpPricing";

it.each([
  ["5", "1", "0", "1", [500000, 940000, 1470000]],
  ["10", "3", "1", "1", [750000, 1280000, 1880000]],
  ["30", "8", "3", "2", [1560000, 2430000, 3320000]],
  ["100", "20", "8", "4", [3680000, 5420000, 7060000]],
  ["300", "50", "20", "10", [9340000, 13440000, 17140000]],
  ["300", "100", "30", "10", [13140000, 18540000, 23040000]],
] as const)("giá v11 ở quy mô %s/%s/%s/%s", (employees, operators, sales, branches, expected) => {
  const { quotes } = quoteErp({ employees, operators, sales, branches }, "year");
  expect(quotes.map(plan => plan.monthly)).toEqual(expected);
  expect(quotes.map(plan => plan.due)).toEqual(expected.map(n => n * 12));
});

const scale = { employees: "10", operators: "3", sales: "1", branches: "1" };
it("giữ phụ phí trả tháng cho hợp đồng v5 và tính quota theo quy mô", () => {
  expect(quoteErpV5(scale, "month").quotes[0]).toMatchObject({
    monthly: 900000, due: 900000, chatCredits: 500, creativeCredits: 58,
  });
});

it.each([{ employees: "301" }, { employees: "5.5" }, { operators: "10" },
  { sales: "" }, { branches: "0" }])("ẩn giá cho cấu hình không hợp lệ %o", change => {
  expect(quoteErp({ ...scale, ...change }, "year").quotes).toEqual([]);
});

it("keeps the renewal basis and other public quotes unchanged during the Basic checkout test", () => {
  const original = quoteErp(scale, "year").quotes;
  const test = quotePublicErp(scale, "year", initialIndustryPricingSelection).quotes;
  expect(test[0]).toMatchObject({ code: "basic", due: 10000, contractDue: original[0].due });
  expect(test.slice(1).map(p => p.due)).toEqual(original.slice(1).map(p => p.due));
  expect(quotePublicErp(scale, "two-years", initialIndustryPricingSelection).quotes[0].testPrice).toBe(false);
  expect(quotePublicErp(scale, "year", { ...initialIndustryPricingSelection, industryPackage: "gym" }).quotes[0].testPrice).toBe(false);
});
