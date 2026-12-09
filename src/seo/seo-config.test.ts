import { describe, expect, it } from "vitest";
import { getSeoForPath, pathToTab, tabToPath } from "./seo-config";

describe("Legal Reference navigation path", () => {
  it("round-trips the module tab through its URL", () => {
    expect(tabToPath("VĂN BẢN PHÁP LUẬT")).toBe("/van-ban-phap-luat");
    expect(pathToTab("/van-ban-phap-luat")).toBe("VĂN BẢN PHÁP LUẬT");
  });
});

it("returns public SEO metadata for the pricing page", () => {
  expect(getSeoForPath("/bang-gia")).toMatchObject({
    title: "Bảng giá iGen ERP",
    path: "/bang-gia",
    robots: "index, follow",
  });
});
