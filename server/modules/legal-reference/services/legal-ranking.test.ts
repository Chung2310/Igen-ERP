import { expect, it } from "vitest";
import { rankNatural } from "./legal-ranking";
import { fuseHeadings } from "./legal-semantic";

const law = {
  title: "Luật Cư trú", symbol: "1/2020/QH14", issuingAuthority: "Quốc hội",
  text: "Đăng ký tạm trú và thường trú", score: 1,
};
const local = {
  ...law, title: law.text, symbol: "10/2026/NQ-HDND", issuingAuthority: "HDND Tinh X", score: 1.15,
};
const query = "tạm trú và thường trú";
const terms = ["tam", "tru", "thuong"];

it("prefers a relevant national statute even with an unaccented local authority", () => {
  expect(rankNatural(query, terms, [local, law], true)[0]).toBe(law);
  expect(rankNatural(query, terms, [local, law], false)[0]).toBe(local);
  expect(rankNatural(query, terms, [local, { ...law, title: "Luật Đầu tư", text: "Hồ sơ đầu tư" }], true)[0]).toBe(local);
});

it("still considers national scope when all terms are separated by stop words", () => {
  expect(rankNatural("thuế và phí", ["thue", "phi"], [
    { ...local, text: "thuế và phí" }, { ...law, text: "thuế và phí" },
  ], true)[0].symbol).toBe(law.symbol);
});

it("keeps the heading cache isolated by snapshot and by document", () => {
  const topics: [string, string, string][] = [["a", "Điều 1", ""], ["b", "Điều 2", ""]];
  const retrieve = () => fuseHeadings(undefined, [["a", "Điều 2", 0.99], ["b", "Điều 2", 0.9]], topics, true);
  expect(retrieve()?.ids).toEqual(["b"]);
  expect(fuseHeadings(undefined, [["a", "Điều 2", 0.99]], [["a", "Điều 2", ""]], true)?.ids).toEqual(["a"]);
  expect(retrieve()?.ids).toEqual(["b"]);
});
