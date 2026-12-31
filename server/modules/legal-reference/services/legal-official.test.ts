import { it, expect, vi, afterEach } from "vitest";
import { portalReferences, verifySource, SourceUnavailable } from "./legal-official";
import type { ReviewRecord } from "./legal-approved";
const row: ReviewRecord = {
  _id: "legacy:134806",
  title: "Thông báo 26",
  symbol: "26/TB-VPCP",
  issueDate: "2012-01-20",
  issuingAuthority: "Văn phòng Chính phủ",
  status: "review",
  identity: "test",
  textHash: "test",
  line: 1,
  page: "test",
};
const form = '<input name="example$txtSearchKeyword" />';
const hit = (id: string, symbol: string) =>
  "<a href='/?pageid=27160&docid=" +
  id +
  '\'><span class="code">' +
  symbol +
  '</span><span class="issue-v2">20/01/2012</span></a>';
const detail = (agency: string) =>
  [
    ["Số ký hiệu", row.symbol],
    ["Ngày ban hành", "20-01-2012"],
    ["Cơ quan ban hành", agency],
    ["Ngày có hiệu lực", "01-02-2012"],
  ]
    .map(([key, v]) => '<td class="col1">' + key + "</td><td>" + v + "</td>")
    .join("");
afterEach(() => vi.unstubAllGlobals());
it("discards substring hits and never treats the start date as proof of current effect", async () => {
  const read = vi
    .fn()
    .mockResolvedValueOnce(form)
    .mockResolvedValueOnce(
      form + hit("3", "226/TB-VPCP") + hit("154592", row.symbol),
    )
    .mockResolvedValueOnce(detail(row.issuingAuthority));
  const result = await verifySource(row, undefined, read);
  expect(result).toMatchObject({
    outcome: "source",
    sourceUrl: "https://vanban.chinhphu.vn/?pageid=27160&docid=154592",
    effectiveDate: "2012-02-01",
  });
  expect(read.mock.calls[1][1].get("example$drdDocYear")).toBe("2012");
});
it("rejects ambiguous results and different issuers", async () => {
  for (const hits of [
    hit("4", row.symbol) + hit("5", row.symbol),
    hit("4", row.symbol),
  ]) {
    const read = vi
      .fn()
      .mockResolvedValueOnce(form)
      .mockResolvedValueOnce(form + hits)
      .mockResolvedValueOnce(detail("Khác"));
    expect((await verifySource(row, undefined, read)).outcome).toBe(
      "unmatched",
    );
  }
});
it("does not request arbitrary URLs or turn throttling into an unmatched document", async () => {
  const f = vi.fn().mockResolvedValue(new Response("", { status: 429 }));
  vi.stubGlobal("fetch", f);
  expect((await verifySource(row, "https://example.invalid")).outcome).toBe(
    "unmatched",
  );
  expect(f).not.toHaveBeenCalled();
  await expect(verifySource(row)).rejects.toThrow(SourceUnavailable);
  expect(f).toHaveBeenCalledTimes(1);
});
it("rejects partial, expired, amended or different content even with matching metadata", async () => {
  const doc = {
    id: "747",
    lang: "vi",
    status: "Publish",
    docGroup: "VBQPPL",
    docNum: row.symbol,
    issueDate: row.issueDate,
    effFrom: "2012-02-01",
    effStatus: { name: "Còn hiệu lực", code: "CHL" },
    agencyName: row.issuingAuthority,
    documentIssues: [{ agencyName: row.issuingAuthority }],
    documentMajors: [{ name: "Tài chính" }],
    hasContent: true,
    documentContent: { id: "747", content: "<p>Điều 1. Một</p>" },
  };
  for (const [patch, outcome] of [
    [{}, "verified"],
    [
      { effStatus: { name: "Hết hiệu lực một phần", code: "HHL1P" } },
      "partial",
    ],
    [{ effTo: "2013-01-01" }, "inactive"],
    [{ hasClauseRelation: true }, "source"],
    [
      { documentContent: { id: "747", content: "<p>Điều 1. Hai</p>" } },
      "source",
    ],
    [{ agencyName: "Khác" }, "unmatched"],
  ] as const) {
    const read = async () =>
      JSON.stringify({ success: true, data: { ...doc, ...patch } });
    const result = await verifySource(row, "747", read, async () => [
      { article: "Điều 1", text: "Một" },
    ]);
    expect(result.outcome).toBe(outcome);
  }
});
it.runIf(process.env.LEGAL_LIVE_SOURCES)(
  "reads two live public sources without publishing",
  async () => {
    expect(await verifySource(row)).toMatchObject({
      outcome: "source",
      sourceUrl: "https://vanban.chinhphu.vn/?pageid=27160&docid=154592",
    });
    expect(
      await verifySource({
        ...row,
        _id: "partial:70817",
        partial: true,
        symbol: "78/2015/QH13",
        issueDate: "2015-06-19",
        issuingAuthority: "Quốc hội",
      }),
    ).toMatchObject({ outcome: "partial", effectiveDate: "2016-01-01" });
  },
  90000,
);

it("searches with the public title only and bounds portal candidates by date",async()=>{
  const read=vi.fn(async (_url:string,params?:URLSearchParams)=>{
    if(!params) return form;
    expect(params.get("example$txtSearchKeyword")).toBe("Luật Xây dựng");
    return hit("42","A")+hit("43","B").replace("20/01","25/02")+hit("44","C").replace("2012","2011");
  });
  expect(await portalReferences("Luật Xây dựng số 12/2011/QH13","2012-02-20",read)).toEqual([{symbol:"A",issueDate:"2012-01-20"}]);
  expect(await portalReferences("Luật Xây dựng? gọi 12345","2012-02-20",read)).toEqual([]);
  expect(read).toHaveBeenCalledTimes(2);
});
