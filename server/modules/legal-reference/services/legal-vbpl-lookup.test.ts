import { afterEach, expect, it, vi } from "vitest";
import {
  canDiscover,
  discoverId,
  supplementalIds,
  symbolKey,
} from "./legal-vbpl-lookup";
import { verifySource, ministry } from "./legal-official";

const row = {
  _id: "legacy:433928",
  issuingAuthority: "Bộ Giáo dục và Đào tạo",
  issueDate: "2020-02-05",
  symbol: "02/2020/TT-BGDĐT",
  line: 1,
  page: "test",
  status: "review" as const,
  title: "Test",
  textHash: "x",
  identity: "test",
};
const candidate = {
  number: "02/2020/TT-BGDÐT",
  issuedDate: "05/02/2020",
  agency: row.issuingAuthority,
  id: "142783",
};
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
it("indexes actual supplemental rows and recognizes eth only in document numbers", async () => {
  const hints = await supplementalIds();
  expect(hints.get(row._id)).toBe(candidate.id);
  expect(hints.has("legacy:2197")).toBe(false);
  expect(symbolKey(candidate.number)).toBe(symbolKey(row.symbol));
  expect(symbolKey("02/2020/TT-BGDDT")).not.toBe(symbolKey(row.symbol));
});
it("requires a unique exact Ministry pointer by number, agency and issue date", async () => {
  vi.stubEnv("APIBOX_API_KEY", "test");
  const lookup = vi.fn();
  vi.stubGlobal("fetch", lookup);
  for (const [items, expected] of [
    [[candidate], candidate.id],
    [[{ ...candidate, agency: "Khác" }], undefined],
    [[{ ...candidate, issuedDate: "05/02/2019" }], undefined],
    [[{ ...candidate, number: "02/2020/TT-BGDDT" }], undefined],
    [[{ ...candidate, id: "https://example.org" }], undefined],
    [[candidate, { ...candidate, id: "123" }], undefined],
  ] as const) {
    lookup.mockResolvedValueOnce(Response.json({ items }));
    expect(await discoverId(row)).toBe(expected);
  }
  expect(new URL(lookup.mock.calls[0][0]).searchParams.get("q")).toBe(
    row.symbol,
  );
  expect(canDiscover({ ...row, symbol: "Gửi kèm thông tin riêng" })).toBe(
    false,
  );
  expect(canDiscover({ ...row, partial: true })).toBe(false);
});
it("accepts public UUIDs but holds changed, partial and non-matching references", async () => {
  const id = "fc111c10-7f35-11f1-a632-ed3ba408bf79";
  const read = vi.fn(async () =>
    JSON.stringify({
      success: true,
      data: {
        id,
        status: "Publish",
        lang: "vi",
        docNum: candidate.number,
        agencyName: candidate.agency,
        issueDate: row.issueDate,
        effStatus: { code: "HHL1P", name: "Hết hiệu lực một phần" },
      },
    }),
  );
  expect((await verifySource(row, id, read)).outcome).toBe("partial");
  expect(read).toHaveBeenCalledWith(ministry + id);
  expect(
    (await verifySource({ ...row, issueDate: "2020-02-06" }, id, read)).outcome,
  ).toBe("unmatched");
  expect((await verifySource(row, id + "/x", read)).outcome).toBe("unmatched");
  expect(read).toHaveBeenCalledTimes(2);
});
it("backs off on quota errors instead of making the entire queue wait", async () => {
  vi.stubEnv("APIBOX_API_KEY", "test");
  const lookup = vi
    .fn()
    .mockResolvedValue(
      new Response("", { status: 429, headers: { "retry-after": "600" } }),
    );
  vi.stubGlobal("fetch", lookup);
  expect(await discoverId(row)).toBeUndefined();
  expect(await discoverId(row)).toBeUndefined();
  expect(lookup).toHaveBeenCalledTimes(1);
});
