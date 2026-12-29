import { expect, it, vi } from "vitest";
import { legalReferenceRouter } from "../router";
import { openrouterChat } from "../../../service/openrouter.service";
import { lawPointers, verifiedHeading } from "./legal-law-title";

const change = vi.hoisted(() => ({
  id: "179255",
  referenceId: "179255",
  article: "Điều 4",
  symbol: "98/2025/QH15",
  title: "Sửa đổi, bổ sung một số điều của 11 Luật về quân sự, quốc phòng",
  issuingAuthority: "Quốc hội",
  jurisdiction: "central",
  status: "effective",
  field: "",
  effectiveDate: "2025-07-01",
  sourceUrl: "https://example.org/179255",
  text: "Sửa đổi, bổ sung một số điều của Luật Nghĩa vụ quân sự",
  score: 1,
  versionNumber: 1,
}));
vi.mock("../../../middleware/auth", () => ({
  requirePermission: () => () => {},
}));
vi.mock("../../../service/openrouter.service", () => ({
  openrouterChat: vi.fn(),
}));
vi.mock("./legal-seed", () => ({
  sharedCatalog: async () => ({ rows: [change] }),
  seedMatches: async (
    _q: string,
    _d: Date,
    _f: unknown,
    t: { ids: string[]; articles: string[] },
  ) =>
    t.ids?.includes(change.id) && t.articles?.includes(change.article)
      ? [change]
      : [],
}));
vi.mock("../models/legal-reference.model", () => ({
  LegalChunkModel: {
    find: () => ({
      limit: () => ({ maxTimeMS: () => ({ lean: async () => [] }) }),
    }),
  },
}));

it.each([
  "luật về nghĩ vụ quân sự mới nhất",
  "Cho mình hỏi luật nghĩa vụ quân sự",
  "tra cứu luat nghia vu quan su",
  "luật nghĩa vụ quâ sự hiện nay",
  "Luật Nghĩa vụ quân sự mới nhất",
  "luat ve nghia vu quan su hien hanh",
])("answers %s from a published heading without model calls", async (query) => {
  const route = legalReferenceRouter.stack.find(
    (layer) => layer.route?.path === "/answer",
  )!.route!;
  const response = {
    locals: {},
    json: vi.fn(),
    status: vi.fn().mockReturnThis(),
  };
  await route.stack.at(-1)!.handle(
    {
      body: { query, asOf: "2026-12-29" },
      user: { companyCode: "ERP" },
    } as never,
    response as never,
    vi.fn(),
  );
  const result = response.json.mock.calls[0][0];
  expect(result.answer).toContain("98/2025/QH15");
  expect(result.answer).toContain("chưa tìm thấy luật gốc");
  expect(result.answer).toContain("01/07/2025 [1]");
  expect(result.sources).toHaveLength(1);
  expect(openrouterChat).not.toHaveBeenCalled();
});

it("matches full law names and abbreviations without guessing ambiguous titles", async () => {
  const names = new Map([
    ["1", "Luật Bảo hiểm xã hội"],
    ["2", "Luật Giao dịch điện tử"],
  ]);
  expect(await lawPointers("Luật BHXH", names)).toMatchObject([{ id: "1" }]);
  expect(
    await lawPointers("Tôi muốn tìm luật giao dịc điện tử", names),
  ).toMatchObject([{ id: "2", approximate: true }]);
  expect(
    await lawPointers("Luật BHXH có cho rút một lần không", names),
  ).toEqual([]);
  expect(await lawPointers("Luật Giao dịch điện tử 2020", names)).toEqual([]);
  names.set("3", "Luật Giao dịch điện tử");
  expect(await lawPointers("Luật Giao dịch điện tử", names)).toEqual([]);
  expect(await lawPointers("Luật giao dịc điện tử", names)).toEqual([]);
});

it("does not authorize a title when published chunks are missing", async () => {
  const titles = new Map([["doc", "Bộ luật Dân sự số 91/2015/QH13"]]);
  const [target] = await lawPointers("Bộ luật Dân sự", titles);
  expect(target.id).toBe("doc");
  expect(verifiedHeading(target, [])).toBeUndefined();
  expect(verifiedHeading(target, [change])).toBeUndefined();
});

it("requires eligible IDs, current text and a title-only question", async () => {
  const titles = new Map([
    [change.id, change.title],
    ["other", "Luật Cư trú số 68/2020/QH14"],
  ]);
  const q = "Luật nghĩa vụ quân sự mới nhất";
  expect(await lawPointers(q, new Map())).toEqual([]);
  expect(await lawPointers(q + " quy định miễn thế nào", titles)).toEqual([]);
  expect(await lawPointers("Luật Cư trú hiện hành", titles)).toMatchObject([
    { id: "other", change: false },
  ]);
  const [p] = await lawPointers(q, titles);
  expect(
    verifiedHeading(p, [{ ...change, text: "Nội dung khác" }]),
  ).toBeUndefined();
  expect(verifiedHeading(p, [{ ...change, sourceUrl: "" }])).toBeUndefined();
});
