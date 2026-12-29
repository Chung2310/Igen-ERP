import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { legalReferenceRouter } from "../router";
import { openrouterChat } from "../../../service/openrouter.service";
import { pairedEvidence } from "./legal-paired";

const changes = vi.hoisted(() => vi.fn());
vi.mock("./legal-directory", () => ({ directoryChanges: changes }));
const lookup = vi.hoisted(() => vi.fn());
vi.mock("../../../middleware/auth", () => ({ requirePermission: () => () => {} }));
vi.mock("../../../service/openrouter.service", () => ({ openrouterChat: vi.fn() }));
vi.mock("./legal-seed", () => ({ sharedCatalog: async () => ({ rows: [] }), seedMatches: lookup }));
vi.mock("./legal-natural", () => ({ naturalTarget: () => ({ ids: ["sample"] }) }));
vi.mock("../models/legal-reference.model", () => ({
  LegalChunkModel: { find: () => ({ limit: () => ({ maxTimeMS: () => ({ lean: async () => [] }) }) }) },
}));

const temp = {
  title: "Luật Cư trú", symbol: "68/2020/QH14", article: "Điều 27", text: "Đăng ký tạm trú",
  versionNumber: 1, sourceUrl: "https://example.org/law", score: 10,
};
const permanent = { ...temp, article: "Điều 20", text: "Đăng ký thường trú" };
const query = "quy định mới về tạm trú và thường trú";
const filters = { authority: "Quốc hội", field: "Cư trú", jurisdiction: "national" };
const asOf = "2026-12-01";
const model = vi.mocked(openrouterChat);

async function answer(question: string, jurisdiction = filters.jurisdiction) {
  const route = legalReferenceRouter.stack.find(layer => layer.route?.path === "/answer")!.route!;
  const handle = route.stack[route.stack.length - 1].handle;
  const req = { body: { query: question, asOf, ...filters, jurisdiction }, user: { companyCode: "ERP" } };
  const res = { locals: {}, json: vi.fn(), status: vi.fn().mockReturnThis() };
  await handle(req as never, res as never, vi.fn());
  expect(res.status).not.toHaveBeenCalled();
  return res.json.mock.calls[0][0];
}

beforeEach(() => {
  vi.stubEnv("LEGAL_INTENT_PLANNING", "true");
  vi.stubEnv("LEGAL_CLAIM_REVIEW", "false");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});

it("keeps asOf and all filters, adds the missing subject, and rejects unrelated, local and unlinked sources", async () => {
  lookup.mockResolvedValueOnce([temp]).mockResolvedValueOnce([temp]).mockResolvedValueOnce([
    { ...permanent, symbol: "01/2026/NQ-HĐND" },
    { ...permanent, sourceUrl: "" },
    { ...permanent, text: "Thủ tục đăng ký khai sinh" },
    permanent,
  ]);
  model.mockResolvedValueOnce({ text: "Tạm trú [1]. Thường trú [2]." });
  const result = await answer(query);
  expect(result.sources).toEqual([{ ...temp, citation: "[1]" }, { ...permanent, citation: "[2]" }]);
  expect(lookup.mock.calls.map(args => args.slice(0, 3))).toEqual(
    [query, "tạm trú", "thường trú"].map(q => [q, new Date(asOf), filters]),
  );
  expect(model).toHaveBeenCalledOnce();
  const prompt = JSON.stringify(model.mock.calls[0][0].messages);
  expect(prompt).not.toMatch(/NQ-HĐND|khai sinh/);
});

it("fetches only the linked clause available on the requested date with the original filters", async () => {
  const original = { ...temp, referenceId: "100", effectiveDate: "2021-07-01" };
  const edit = { ...temp, referenceId: "200", effectiveDate: "2025-07-01", article: "Điều 3", clause: "2",
    sourceUrl: "https://example.org/change", text: "Sửa đổi quy định về tạm trú" };
  changes.mockResolvedValueOnce([
    { id: "200", article: "Điều 3", clause: "2", effectiveDate: "2025-07-01" },
    { id: "300", article: "Điều 1", effectiveDate: "2027-01-01" },
  ]);
  lookup.mockResolvedValueOnce([original]).mockResolvedValueOnce([edit, { ...edit, clause: "1", text: "Không liên quan" }]);
  model.mockResolvedValueOnce({ text: "Tạm trú [1]. Sửa đổi [2]." });
  const result = await answer("quy định mới về tạm trú");
  expect(result.sources.map((row: typeof temp) => row.text)).toEqual([original.text, edit.text]);
  expect(lookup).toHaveBeenCalledTimes(2);
  expect(lookup.mock.calls[1].slice(1)).toEqual([new Date(asOf), filters, {ids:["200"],articles:["Điều 3"],listArticle:true}]);
  expect(JSON.stringify(model.mock.calls[0][0].messages)).not.toContain("Không liên quan");
});

it("uses the model only to recover a missed topic and respects the original subject scope", async () => {
  lookup.mockResolvedValueOnce([]).mockResolvedValueOnce([
    { ...temp, text: "Quy định ly hôn" },
    { ...temp, title: "Luật Hôn nhân và gia đình", text: "Quy định ly hôn" },
  ]);
  model.mockResolvedValueOnce({ text: JSON.stringify({
    kind: "procedure", topics: ["ly hôn"], queries: ["thủ tục ly hôn"],
  }) }).mockResolvedValueOnce({ text: "Ly hôn [1]." });
  const result = await answer("Cho tôi hỏi về ly hôn");
  expect(lookup.mock.calls[1][0]).toBe("thủ tục ly hôn");
  expect(result.sources[0].title).toBe("Luật Hôn nhân và gia đình");
  expect(model).toHaveBeenCalledTimes(2);
});

it("does not replace paired evidence or run supplementary searches on local filters", async () => {
  lookup.mockResolvedValueOnce([{ ...temp, [pairedEvidence]: true }]).mockResolvedValueOnce([]);
  model.mockResolvedValueOnce({ text: "Tạm trú [1]." });
  expect((await answer(query)).sources).toHaveLength(1);
  expect((await answer(query, "local")).sources).toEqual([]);
  expect(lookup).toHaveBeenCalledTimes(2);
  expect(model).toHaveBeenCalledOnce();
});

it("keeps primary evidence if supplementary lookups fail", async () => {
  lookup.mockResolvedValueOnce([temp]).mockRejectedValue(Error("timeout"));
  model.mockResolvedValueOnce({ text: "Tạm trú [1]." });
  expect((await answer(query)).sources).toEqual([{ ...temp, citation: "[1]" }]);
  expect(model).toHaveBeenCalledOnce();
});
