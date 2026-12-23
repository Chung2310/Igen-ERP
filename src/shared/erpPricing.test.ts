import { describe, expect, test } from "vitest";
import {
  includedIndustryModules,
  quoteErp,
  quoteErpV5,
  type Scale,
} from "./erpPricing";

const micro: Scale = { employees: "10", operators: "3", sales: "1", branches: "1" };

describe("ERP v11 pricing", () => {
  test("uses the v11 annual monthly rates and uniform multi-year discounts", () => {
    const annual = quoteErp(micro, "year").quotes;
    expect(annual.map(quote => quote.listMonthly)).toEqual([750_000, 1_280_000, 1_880_000]);

    const twoYears = quoteErp(micro, "two-years").quotes;
    expect(twoYears.map(quote => quote.discountRate)).toEqual([0.08, 0.08, 0.08]);
    expect(twoYears[0].due).toBe(16_560_000);
  });

  test("includes the highest priced main industry modules by plan and prices completion separately", () => {
    expect(includedIndustryModules("basic", "retail", false).map(module => module.code)).toEqual(["retail-pos"]);
    expect(includedIndustryModules("advanced", "retail", false).map(module => module.code)).toEqual(["retail-pos", "repair"]);

    const basic = quoteErp(micro, "year", {
      industryPackage: "retail",
      secondIndustryPackage: "none",
      completeIndustryPackage: true,
      extraModules: [],
    }).quotes[0];
    expect(basic.industryPackageMonthly).toBe(720_000);
    expect(basic.primaryIncludedModuleCodes).toEqual(["retail-pos", "repair", "retail-partner", "inventory", "retail-shifts"]);

    const complete = quoteErp(micro, "year", {
      industryPackage: "retail",
      secondIndustryPackage: "none",
      completeIndustryPackage: true,
      extraModules: [],
    }).quotes[2];
    expect(complete.industryPackageMonthly).toBe(0);
    expect(complete.primaryIncludedModuleCodes).toHaveLength(5);
  });

  test("charges the second full package at 20% off and single modules at list price", () => {
    const quote = quoteErp(micro, "year", {
      industryPackage: "retail",
      secondIndustryPackage: "education",
      completeIndustryPackage: false,
      extraModules: ["healthcare-clinic"],
    }).quotes[0];
    expect(quote.industryPackageMonthly).toBe(980_000);
    expect(quote.industryPackageDue).toBe(11_760_000);
  });

  test("rejects duplicate industries and module selections", () => {
    expect(quoteErp(micro, "year", {
      industryPackage: "retail",
      secondIndustryPackage: "retail",
      completeIndustryPackage: false,
      extraModules: [],
    }).errors.secondIndustryPackage).toBeTruthy();
    expect(quoteErp(micro, "year", {
      industryPackage: "retail",
      secondIndustryPackage: "none",
      completeIndustryPackage: false,
      extraModules: ["education-students", "education-students"],
    }).errors.extraModules).toBeTruthy();
  });

  test("keeps historical v5 calculations available for old contracts", () => {
    expect(quoteErpV5(micro, "two-years").quotes[0].due).toBe(17_100_000);
    expect(quoteErp(micro, "two-years").quotes[0].due).toBe(16_560_000);
  });
});
