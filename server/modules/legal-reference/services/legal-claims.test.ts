import { afterEach, expect, it, vi } from "vitest";
import { scopeExcerpt, checkLegalAnswer, acceptsReview, segmentAnswer } from "./legal-claims";
import { openrouterChat } from "../../../service/openrouter.service";
import { chunkBoosts, semanticHeadings, fuseHeadings } from "./legal-semantic";
vi.mock("../../../service/openrouter.service", () => ({ openrouterChat: vi.fn() }));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});
it("returns only a verbatim scope excerpt from one unambiguous document after a rejected draft", () => {
  const src = {
    citation: "[4]",
    title: "Luật A",
    symbol: "01/2026/QH15",
    article: "Điều 1",
    text: "Phạm vi điều chỉnh Luật này quy định về A.",
    sourceUrl: "https://example.org/A",
  };
  expect(scopeExcerpt("Luật nào quy định A?", [src])?.answer).toContain(src.text);
  expect(scopeExcerpt("Mức phạt?", [src])).toBeUndefined();
  expect(scopeExcerpt("Luật nào?", [src, { ...src, sourceUrl: "https://example.org/B" }])).toBeUndefined();
});

const one = { citation: "[1]", title: "A", symbol: "01/2026/QH15", article: "Điều 1", text: "5.000 đồng" };
const two = { ...one, citation: "[2]", article: "Điều 2", text: "10.000 đồng" };
it("checks numbers against their own citations even when the combined evidence has both numbers", async () => {
  expect(await checkLegalAnswer("5.000 đồng [2]. 10.000 đồng [1].", [one, two])).toEqual([]);
  expect(await checkLegalAnswer("5.000 đồng [1]. 10.000 đồng [2].", [one, two])).toEqual([one, two]);
  expect(segmentAnswer("Một. [1] Hai. [2]")).toHaveLength(2);
  expect(segmentAnswer("1. Một [1].\n2. Hai [2].")).toEqual(["Một [1].", "Hai [2]."]);
  expect(
    acceptsReview(JSON.stringify({ verdicts: [{ id: 1, status: "nonclaim" }] }), ["Cần kiểm tra cập nhật năm 2027."]),
  ).toBe(true);
});
it("requires an ordered verdict for each statement and rejects fabricated verdicts", async () => {
  vi.stubEnv("LEGAL_CLAIM_REVIEW", "true");
  const pass = JSON.stringify({ verdicts: [{ id: 1, status: "supported" }] });
  expect(acceptsReview(pass, ["A [1]", "B [1]"])).toBe(false);
  expect(acceptsReview("{}", ["A [1]"])).toBe(false);
  expect(acceptsReview(pass, ["A"])).toBe(false);
  vi.mocked(openrouterChat)
    .mockResolvedValueOnce({ text: pass })
    .mockResolvedValueOnce({ text: pass.replace("supported", "unsupported") });
  expect(await checkLegalAnswer("Điều 1 [1]", [one])).toEqual([one]);
  expect(openrouterChat).toHaveBeenCalledWith(expect.objectContaining({ maxRetries: 1, allowFallback: false }));
  expect(await checkLegalAnswer("Điều 1 [1]", [one])).toEqual([]);
});
it("bounds chunk boosts to a single document and ignores invalid or unavailable scores", async () => {
  vi.stubEnv("LEGAL_SEMANTIC_SEARCH", "true");
  const request = vi.fn().mockResolvedValueOnce(Response.json([[0, 0.99], [-1, 1], [1, 0.7], ["2", 1], [3, 5]]))
    .mockRejectedValueOnce(Error("down"));
  vi.stubGlobal("fetch", request);
  expect(await chunkBoosts("test")).toEqual(new Map());
  expect(request).not.toHaveBeenCalled();
  expect(await chunkBoosts("test", "15")).toEqual(new Map([["15:0", 0.25]]));
  expect(await chunkBoosts("test", "15")).toEqual(new Map());
});
it("ignores blocked IDs and unexpected model results and fails back to lexical ranking", async () => {
  vi.stubEnv("LEGAL_SEMANTIC_SEARCH", "true");
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValueOnce(
        Response.json([
          ["2", "Điều 2", 0.92],
          ["1", "Điều 1", 0.91],
          ["1", "other", 1],
        ]),
      )
      .mockRejectedValueOnce(Error("down")),
  );
  const rows = await semanticHeadings("test", new Set(["1"]));
  expect(rows).toEqual([["1", "Điều 1", 0.91]]);
  expect(await semanticHeadings("test", new Set(["1"]))).toEqual([]);
  expect(fuseHeadings(undefined, rows, [["1", "Điều 1", "A"]], false)).toBeUndefined();
  expect(fuseHeadings(undefined, rows, [], true)).toBeUndefined();
  expect(fuseHeadings({ ids: ["1"], articles: ["Điều 2"] }, rows, [["1", "Điều 1", "A"]], true)?.articles).toContain(
    "Điều 2",
  );
});
