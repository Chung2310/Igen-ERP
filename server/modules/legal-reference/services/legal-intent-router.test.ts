import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { legalReferenceRouter } from "../router";
import { openrouterChat } from "../../../service/openrouter.service";
import { pairedEvidence } from "./legal-paired";

const web=vi.hoisted(()=>vi.fn());
vi.mock("./legal-public-overview",async original=>({...await original<typeof import("./legal-public-overview")>(),publicLawOverview:web}));
const changes = vi.hoisted(() => vi.fn());
vi.mock("./legal-directory", () => ({ directoryChanges: changes }));
const lookup = vi.hoisted(() => vi.fn());
vi.mock("../../../middleware/auth", () => ({ requirePermission: () => () => {} }));
vi.mock("../../../service/openrouter.service", () => ({ openrouterChat: vi.fn() }));
vi.mock("./legal-seed", () => ({ sharedCatalog: async () => ({ rows: [] }), seedMatches: lookup }));
vi.mock("./legal-natural", async importOriginal => ({ ...await importOriginal<typeof import("./legal-natural")>(), naturalTarget: () => ({ ids: ["sample"] }) }));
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

async function answer(question: string, jurisdiction = filters.jurisdiction, id = "") {
  const route = legalReferenceRouter.stack.find(layer => layer.route?.path === "/answer")!.route!;
  const handle = route.stack[route.stack.length - 1].handle;
  const req = { body: { query: question, asOf, ...(jurisdiction==="unfiltered" ? {} : {...filters, jurisdiction}) }, user: { companyCode: "ERP", id } };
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

it("reuses verified answers only after checking the same user's current evidence", async () => {
  const ask = "Tôi có đủ điều kiện đăng ký tạm trú không?";
  lookup.mockResolvedValue([temp]);
  for (let i = 0; i < 3; i++) {
    model.mockResolvedValueOnce({ text: "Nội dung đăng ký tạm trú [1]." })
      .mockResolvedValueOnce(review(["supported"]));
  }
  const first = await answer(ask, "national", "one");
  expect(first.answer).toContain("Nội dung");
  expect(await answer(ask, "national", "one")).toEqual(first);
  expect(model).toHaveBeenCalledTimes(2);
  await answer(ask, "national", "two");
  expect(model).toHaveBeenCalledTimes(4);
  lookup.mockResolvedValue([{ ...temp, versionNumber: 2 }]);
  await answer(ask, "national", "one");
  expect(model).toHaveBeenCalledTimes(6);
  expect(lookup).toHaveBeenCalledTimes(4);
});

it.each(["Em có được không?", "Nhu vay co bi phat ko?"])("asks for the missing action in %s", async question => {
  expect((await answer(question)).answer).toContain("việc gì");
  expect(lookup).not.toHaveBeenCalled();
  expect(model).not.toHaveBeenCalled();
});

function review(statuses: string[], overrides = {}, missingFact = false) {
  return {text: JSON.stringify({
    quality:{scores:{relevance:90,accuracy:100,coverage:90,clarity:90,usefulness:90},focused:true,plain:true,searches:[]},
    assessment: { direct:true, complete:true, facts:true, scope:true, exceptions:true, ...overrides },
    missingFact, verdicts: statuses.map((status,index)=>({id:index+1,status})),
  })};
}

it("keeps a short conclusion attached to its cited exception and separates personal time from a rule",async()=>{
  lookup.mockResolvedValueOnce([{...temp,text:"Thời gian tối thiểu là 6 tháng, trừ trường hợp bị đình chỉ."}]);
  model.mockResolvedValueOnce({text:JSON.stringify({
    events:["đã tham gia 8 tháng","đang bị đình chỉ"],
    topics:[{label:"Điều kiện nhận phiếu",search:"điều kiện nhận phiếu",alternative:"đình chỉ nhận phiếu"}],
  })})
    .mockResolvedValueOnce({text:'{"keep":[0],"missing":[]}'})
    .mockResolvedValueOnce({text:"Không. Dù đã tham gia 8 tháng, bạn vẫn bị đình chỉ [1]."})
    .mockResolvedValueOnce(review(["supported"]));
  const result=await answer("Tôi đã tham gia 8 tháng nhưng đang bị đình chỉ. Tôi có được nhận phiếu không?");
  expect(result.answer).toContain("Không.");
  expect(model.mock.invocationCallOrder[0]).toBeLessThan(lookup.mock.invocationCallOrder[0]);
  const verified=JSON.parse(String(model.mock.calls.at(-1)![0].messages[1].content));
  expect(verified.checks).toHaveLength(1);
  expect(verified.caseFacts.events).toEqual(["đã tham gia 8 tháng","đang bị đình chỉ"]);
});

it("uses Luna for the initial answer and verification, then the prior policy for regeneration", async () => {
  lookup.mockResolvedValueOnce([temp]);
  model.mockResolvedValueOnce({text:"Nội dung đăng ký tạm trú [1]."})
    .mockResolvedValueOnce(review(["unsupported"]))
    .mockResolvedValueOnce({text:"Nội dung đăng ký tạm trú [1]."})
    .mockResolvedValueOnce(review(["supported"]));
  await answer("Tôi có đủ điều kiện đăng ký tạm trú không?");
  expect(model.mock.calls[2][0].messages[1].content).toContain("banNhapChuaXacMinh");
  expect(model.mock.calls.map(([p]) => [p.model, p.modelPolicy, p.allowFallback])).toEqual([
    ["openai/gpt-6-luna", "legal-reference", undefined],
    ["openai/gpt-6-luna", "legal-reference", false],
    ["openai/gpt-6-luna", undefined, undefined],
    ["openai/gpt-6-luna", undefined, false],
  ]);
});

it("avoids another model round after a slow rejected answer", async () => {
  const now = Date.now();
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    vi.setSystemTime(now);
    lookup.mockResolvedValueOnce([temp]);
    model.mockImplementationOnce(async () => {
      vi.setSystemTime(now + 26000);
      return { text: "Nội dung đăng ký tạm trú [1]." };
    }).mockResolvedValueOnce(review(["unsupported"]));
    const result = await answer("Tôi có đủ điều kiện đăng ký tạm trú không?");
    expect(model).toHaveBeenCalledTimes(2);
    expect(result.answer).not.toContain("Nội dung đăng ký");
    expect(result.sources.length).toBeGreaterThan(0);
  } finally {
    vi.useRealTimers();
  }
});

it("never treats a duration in the question as a legal threshold",async()=>{
  lookup.mockResolvedValueOnce([{...temp,text:"Thời gian tối thiểu là 6 tháng."}]);
  model.mockResolvedValue({text:"Thời gian tối thiểu là 8 tháng [1]."});
  const result=await answer("Tôi đã tham gia 8 tháng. Tôi có được nhận phiếu không?");
  expect(result.answer).toContain("Chưa xác minh");
  expect(result.answer).not.toContain("8 tháng");
});

it("answers an unambiguous law identification directly from the scope without model generation",async()=>{
  lookup.mockResolvedValueOnce([{...temp,article:"Điều 1",effectiveDate:"2021-07-01",text:"Phạm vi điều chỉnh Luật này quy định về nội dung thử nghiệm."}]);
  const result=await answer("Luật nào quy định về cư trú?");
  expect(result.answer).toContain("68/2020/QH14");
  expect(result.answer).toContain("01/07/2021");
  expect(model).not.toHaveBeenCalled();
});

it("rechecks a cited but inapplicable answer against the full evidence and asks for missing facts",async()=>{
  lookup.mockResolvedValueOnce([temp,{...temp,text:"Ngoại lệ trong trường hợp đặc biệt"}]);
  model.mockResolvedValueOnce({text:"Bạn đủ điều kiện [1]."})
    .mockResolvedValueOnce(review(["supported"],{exceptions:false}))
    .mockResolvedValueOnce({text:"Nếu đáp ứng điều kiện thì có thể đăng ký [1].\nBạn đã nộp hồ sơ chưa?"})
    .mockResolvedValueOnce(review(["supported","nonclaim"],{},true));
  const question="Tôi có được đăng ký tạm trú không?";
  const result=await answer(question);
  expect(result.answer).toContain("Bạn đã nộp hồ sơ chưa?");
  expect(result.answer).not.toContain("Bạn đủ điều kiện");
  const request=JSON.parse(String(model.mock.calls[1][0].messages[1].content));
  expect(request.query).toBe(question);
  expect(request.evidence).toHaveLength(2);
  expect(request.checks[0].allowed).toEqual(["[1]"]);
  expect(result.sources).toHaveLength(1);
});
it("returns cited excerpts instead of a rejected draft when regeneration fails", async () => {
  const text = "Đoạn trích thử nghiệm về điều kiện đăng ký đã được công bố.";
  lookup.mockResolvedValueOnce([{...temp,text}]);
  model.mockResolvedValueOnce({text:"Kết luận không có căn cứ."})
    .mockRejectedValueOnce(Object.assign(new Error("empty"),{status:502}));
  const result = await answer("Tôi có đủ điều kiện đăng ký tạm trú không?");
  expect(result.answer).toContain(text);
  expect(result.answer).not.toContain("Kết luận không có căn cứ.");
  expect(result.sources[0].citation).toBe("[1]");
});
it("quotes one directly matching threshold with its exception and asks for missing time without a model", async () => {
  const rule = { ...temp, text: "Người tham gia từ 30 ngày trở lên thì phải thực hiện đăng ký hoạt động." };
  const exception = { ...temp, text: "Không áp dụng cho người đang học tập." };
  lookup.mockResolvedValueOnce([rule, exception]);
  const result = await answer("Em chưa biết sẽ tham gia bao lâu, cần đăng ký hoạt động ngay không?");
  expect(result.answer).toContain("“từ 30 ngày trở lên” [1]");
  expect(result.answer).toContain(exception.text);
  expect(result.answer).toContain("được bao lâu?");
  expect(model).not.toHaveBeenCalled();
});

it("asks for elapsed time and quotes the rule when the planned duration is unknown and review fails", async () => {
  const text = "Người tham gia từ 30 ngày trở lên phải đáp ứng các điều kiện sau đây.";
  lookup.mockResolvedValueOnce([{ ...temp, text }]);
  model.mockResolvedValueOnce({ text: "Bạn phải đăng ký ngay [1]." })
    .mockRejectedValueOnce(Object.assign(Error("unavailable"), { status: 502 }));
  const result = await answer("Em chưa biết mình sẽ tham gia bao lâu, có phải đăng ký ngay không?");
  expect(result.answer).toContain("được bao lâu?");
  expect(result.answer).toContain(text);
  expect(result.answer).not.toContain("Bạn phải đăng ký ngay");
  expect(result.sources).toHaveLength(1);
});

it("does not release an unverified conclusion on reviewer failure",async()=>{
  lookup.mockResolvedValueOnce([temp]);
  model.mockResolvedValueOnce({text:"Bạn đủ điều kiện [1]."}).mockRejectedValueOnce(Error("timeout"));
  const result=await answer("Tôi có đủ điều kiện đăng ký tạm trú không?");
  expect(result.answer).toContain("Chưa xác minh");
  expect(result.answer).not.toContain("Bạn đủ điều kiện");
  expect(result.sources).toHaveLength(1);
});
it("preserves a late correction beyond the first 500 characters",async()=>{
  lookup.mockResolvedValueOnce([temp]);
  model.mockResolvedValueOnce({text:"Trường hợp này cần đối chiếu [1]."}).mockResolvedValueOnce(review(["supported"]));
  const query="Tôi có được đăng ký không? "+"thông tin ".repeat(55)+"Tôi chưa nộp hồ sơ.";
  await answer(query);
  expect(lookup.mock.calls[0][0]).toBe(query);
  expect(JSON.stringify(model.mock.calls[1][0].messages)).toContain("Tôi chưa nộp hồ sơ.");
});

it("keeps asOf and all filters, adds the missing subject, and rejects unrelated, local and unlinked sources", async () => {
  lookup.mockResolvedValueOnce([temp]).mockResolvedValueOnce([temp]).mockResolvedValueOnce([
    { ...permanent, symbol: "01/2026/NQ-HĐND" },
    { ...permanent, sourceUrl: "" },
    { ...permanent, text: "Thủ tục đăng ký khai sinh" },
    permanent,
  ]);
  model.mockResolvedValueOnce({ text: "Tạm trú [1]. Thường trú [2]." }).mockResolvedValueOnce(review(["supported","supported"]));
  const result = await answer(query);
  expect(result.sources).toEqual([{ ...temp, citation: "[1]" }, { ...permanent, citation: "[2]" }]);
  expect(lookup.mock.calls.map(args => args.slice(0, 3))).toEqual(
    [query, "tạm trú", "thường trú"].map(q => [q, new Date(asOf), filters]),
  );
  expect(model).toHaveBeenCalledTimes(2);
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
  model.mockResolvedValueOnce({ text: "Tạm trú [1]. Sửa đổi [2]." }).mockResolvedValueOnce(review(["supported","supported"]));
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
  model.mockResolvedValueOnce({ text: "Tạm trú [1]." }).mockResolvedValueOnce(review(["supported"]));
  expect((await answer(query)).sources).toHaveLength(1);
  expect((await answer(query, "local")).sources).toEqual([]);
  expect(lookup).toHaveBeenCalledTimes(2);
  expect(model).toHaveBeenCalledTimes(2);
});

it("keeps primary evidence if supplementary lookups fail", async () => {
  lookup.mockResolvedValueOnce([temp]).mockRejectedValue(Error("timeout"));
  model.mockResolvedValueOnce({ text: "Tạm trú [1]." }).mockResolvedValueOnce(review(["supported"]));
  expect((await answer(query)).sources).toEqual([{ ...temp, citation: "[1]" }]);
  expect(model).toHaveBeenCalledTimes(2);
});

const overviewPlan = {text:JSON.stringify({topics:[{label:"Cư trú",search:"đăng ký tạm trú",alternative:"nơi ở"}]})};
function qualityReview(plain:boolean,focused:boolean,searches:unknown[]) {
  const raw=JSON.parse(review(["supported"]).text);
  return {text:JSON.stringify({...raw,quality:{...raw.quality,plain,focused,searches}})};
}

it("researches a gap in a cited draft and verifies the rewrite against the new sources",async()=>{
  const extra={...permanent,sourceUrl:"https://example.org/extra"};
  lookup.mockResolvedValueOnce([temp]).mockResolvedValueOnce([temp,extra,{...temp,text:"Tương lai",effectiveDate:"2027-01-01"}]);
  model.mockResolvedValueOnce(overviewPlan)
    .mockResolvedValueOnce({text:'{"keep":[0],"missing":[]}'})
    .mockResolvedValueOnce({text:"Chỉ tạm trú [1]."})
    .mockResolvedValueOnce(qualityReview(true,false,[{topic:0,phrase:"đăng ký thường trú"},{topic:0,phrase:"https://invalid.example"}]))
    .mockResolvedValueOnce({text:'{"keep":[0],"missing":[]}'})
    .mockResolvedValueOnce({text:"Đăng ký tạm trú [1]. Đăng ký thường trú [2]."})
    .mockResolvedValueOnce(review(["supported","supported"]));
  const result=await answer("Tổng hợp luật cư trú năm 2026");
  expect(lookup).toHaveBeenCalledTimes(2);
  expect(lookup.mock.calls[1].slice(0,3)).toEqual(["đăng ký thường trú",new Date(asOf),filters]);
  expect(model.mock.calls[3][0].messages[0].content).toContain("quality");
  expect(model.mock.calls[5][0].messages[1].content).toContain("Đăng ký thường trú");
  expect(model.mock.calls[5][0].messages[1].content).not.toContain("Tương lai");
  expect(result.sources.map((s:{sourceUrl:string})=>s.sourceUrl)).toEqual([temp.sourceUrl,extra.sourceUrl]);
  expect(result.answer).not.toContain("Chỉ tạm trú");
  expect(result.answer).toContain("Đăng ký thường trú [2]");
});

it("rewrites a hard-to-read draft without another search and never releases a second failed draft",async()=>{
  lookup.mockResolvedValue([temp]);
  model.mockResolvedValueOnce(overviewPlan)
    .mockResolvedValueOnce({text:'{"keep":[0],"missing":[]}'})
    .mockResolvedValueOnce({text:"Bản khó hiểu [1]."})
    .mockResolvedValueOnce(qualityReview(false,true,[]))
    .mockResolvedValueOnce({text:"Bản lạc đề [1]."})
    .mockResolvedValueOnce(qualityReview(true,false,[{topic:0,phrase:"đăng ký thường trú"}]));
  const result=await answer("Tổng hợp luật cư trú năm 2026");
  expect(model.mock.calls[4][0].messages[0].content).toContain("Viết lại bằng lời thường");
  expect(lookup).toHaveBeenCalledTimes(2);
  expect(lookup.mock.calls[1][0]).toBe("đăng ký thường trú");
  expect(model).toHaveBeenCalledTimes(6);
  expect(result.answer).not.toMatch(/Bản khó hiểu|Bản lạc đề/);
});

it("uses one new search when the gap is first identified in a rewrite",async()=>{
  lookup.mockResolvedValueOnce([temp]).mockResolvedValueOnce([permanent]);
  const gap=qualityReview(true,false,[{topic:0,phrase:"đăng ký thường trú"}]);
  model.mockResolvedValueOnce(overviewPlan)
    .mockResolvedValueOnce({text:'{"keep":[0],"missing":[]}'})
    .mockResolvedValueOnce({text:"Tạm trú [1]."})
    .mockResolvedValueOnce(qualityReview(false,true,[]))
    .mockResolvedValueOnce({text:"Đăng ký tạm trú [1]."})
    .mockResolvedValueOnce(gap)
    .mockResolvedValueOnce({text:'{"keep":[0],"missing":[]}'})
    .mockResolvedValueOnce({text:"Đăng ký thường trú [2]."})
    .mockResolvedValueOnce(review(["supported"]));
  const result=await answer("Tổng hợp luật cư trú năm 2026");
  expect(result.answer).toContain("Đăng ký thường trú [2]");
  expect(lookup).toHaveBeenCalledTimes(2);
  expect(model).toHaveBeenCalledTimes(9);
});

it("researches a yearly overview with original filters, two dates and reviewed sources",async()=>{
  const phrase="đăng ký tạm trú";
  lookup.mockResolvedValue([temp]);
  model.mockResolvedValueOnce({text:JSON.stringify({topics:[{label:"Tạm trú",search:phrase,alternative:"cư trú"}]})})
    .mockResolvedValueOnce({text:'{"keep":[0,1],"missing":[]}'})
    .mockResolvedValueOnce({text:"Đăng ký tạm trú [1]."})
    .mockResolvedValueOnce(review(["supported"]));
  const result=await answer("Luật cư trú có gì mới 2026");
  expect(lookup.mock.calls.map(args=>args.slice(0,3))).toEqual([asOf,"2025-12-31"].map(day=>[phrase,new Date(day),filters]));
  expect(result.answer).toContain("Đăng ký tạm trú [1]");
  expect(result.answer).toContain("31/12/2025");
  expect(result.sources).toHaveLength(1);
  expect(result.sources[0].researchDates).toEqual([asOf,"2025-12-31"]);
  expect(model).toHaveBeenCalledTimes(4);
});

it("retains candidate documents without an unverified draft if generation times out",async()=>{
  lookup.mockResolvedValue([temp]);
  model.mockResolvedValueOnce({text:'{"topics":[{"label":"Cư trú","search":"đăng ký tạm trú","alternative":"đăng ký cư trú"}]}'})
    .mockResolvedValueOnce({text:'{"keep":[0],"missing":[]}'})
    .mockRejectedValueOnce(new DOMException("time","TimeoutError"));
  const result=await answer("Tổng hợp luật cư trú năm 2026");
  expect(result.answer).toContain("Chưa xác minh");
  expect(result.sources[0].title).toBe("Luật Cư trú");
});

it("offers dated excerpts but not an unverified draft for an overview",async()=>{
  const text = "Nội dung thử nghiệm về việc đăng ký tạm trú trong phạm vi văn bản mẫu.";
  lookup.mockResolvedValue([{...temp,text}]);
  model.mockResolvedValueOnce({text:'{"topics":[{"label":"Cư trú","search":"đăng ký tạm trú","alternative":"đăng ký cư trú"}]}'})
    .mockResolvedValueOnce({text:'{"keep":[0],"missing":[]}'})
    .mockResolvedValue({text:"Nhận định không có căn cứ [99]."});
  const result=await answer("Tổng hợp luật cư trú năm 2026");
  expect(result.answer).toContain(text);
  expect(result.answer).toContain("01/12/2026");
  expect(result.answer).not.toContain("[99]");
  expect(result.sources).toHaveLength(1);
});

it("rechecks a supported but low-scoring overview before displaying it",async()=>{
  const low=JSON.parse(qualityReview(true,true,[]).text);
  low.quality.scores={relevance:100,accuracy:100,coverage:100,clarity:50,usefulness:49};
  lookup.mockResolvedValue([temp]);
  model.mockResolvedValueOnce(overviewPlan)
    .mockResolvedValueOnce({text:'{"keep":[0],"missing":[]}'})
    .mockResolvedValueOnce({text:"Bản thiếu thực tế [1]."})
    .mockResolvedValueOnce({text:JSON.stringify(low)})
    .mockResolvedValueOnce({text:"Đăng ký tạm trú [1]."})
    .mockResolvedValueOnce(qualityReview(true,true,[]));
  const result=await answer("Tổng hợp luật cư trú năm 2026");
  expect(model).toHaveBeenCalledTimes(6);
  expect(result.answer).toContain("Đăng ký tạm trú [1]");
  expect(result.answer).not.toContain("Bản thiếu thực tế");
});

it("searches the chosen topic directly and keeps the original year without another broad plan",async()=>{
  lookup.mockResolvedValue([temp]);
  model.mockResolvedValueOnce({text:"Theo đoạn trích, đăng ký tạm trú [1]."})
    .mockResolvedValueOnce({text:"Đăng ký tạm trú [1]."}).mockResolvedValueOnce(review(["supported"]));
  const data=await answer("Câu hỏi trước: Luật cư trú mới nhất 2025\nChủ đề đã chọn: đăng ký tạm trú");
  expect(lookup.mock.calls[0].slice(0,2)).toEqual(["đăng ký tạm trú",new Date("2025-12-31")]);
  expect(data.customerAnswer).toBe("Đăng ký tạm trú [1].");
  expect(model.mock.calls.at(-1)?.[0]).toMatchObject({maxTokens:2600,lengthRetryMaxTokens:4200});
  expect(model).toHaveBeenCalledTimes(3);
});

it("asks AI for new angles when a direct topic has no local hits and verifies recovered evidence",async()=>{
  const phrase="thời giờ làm việc bình thường";
  lookup.mockImplementation(async (s:string)=>s===phrase ? [{...temp,text:phrase,title:"Bộ luật Lao động",article:"Điều 105"}] : []);
  model.mockResolvedValueOnce({text:JSON.stringify({ideas:[{topic:0,phrase}],answer:"Không được dùng kết luận này"})})
    .mockResolvedValueOnce({text:"Thời giờ làm việc bình thường [1]."})
    .mockResolvedValueOnce(review(["supported"]));
  const result=await answer("luật cho người lao động về giờ làm việc");
  expect(result.customerAnswer).toBe("Thời giờ làm việc bình thường [1].");
  expect(lookup.mock.calls.some(c=>c[0]===phrase)).toBe(true);
  expect(model.mock.calls.at(-1)?.[0].messages[1].content).toContain("checks");
});

it("rechecks a natural question even when it was not a literal choice",async()=>{
  lookup.mockResolvedValue([{...temp,symbol:"45/2019/QH14",article:"Điều 105",title:"Bộ luật Lao động",text:"Thời giờ làm việc bình thường"}]);
  model.mockResolvedValueOnce({text:"Theo các đoạn trích này, quy tắc chung [1]."})
    .mockResolvedValueOnce({text:"Thời giờ làm việc bình thường [1]."})
    .mockResolvedValueOnce(review(["supported"]));
  const data=await answer("luật cho người lao động về giờ làm việc");
  expect(data.customerAnswer).toBe("Thời giờ làm việc bình thường [1].");
  expect(model).toHaveBeenCalledTimes(3);
});

it.each(["draft","review"])("recovers an interrupted direct %s without returning unchecked prose",async step=>{
  lookup.mockResolvedValue([{...temp,symbol:"45/2019/QH14",article:"Điều 105",title:"Bộ luật Lao động",text:"Thời giờ làm việc bình thường"}]);
  const timeout=new DOMException("timeout","TimeoutError");
  const draft={text:"Thời giờ làm việc bình thường [1]."};
  if(step==="draft") model.mockRejectedValueOnce(timeout).mockResolvedValueOnce(draft);
  else model.mockResolvedValueOnce(draft).mockRejectedValueOnce(timeout);
  model.mockResolvedValueOnce(review(["supported"]));
  const data=await answer("luật cho người lao động về giờ làm việc");
  expect(data.customerAnswer).toBe(draft.text);
  expect(model).toHaveBeenCalledTimes(3);
  expect(model.mock.calls.at(-1)?.[0].messages[1].content).toContain("checks");
});

it("rechecks a narrower answer on a supported subject when the overview fails",async()=>{
  lookup.mockResolvedValue([temp]);
  const ok=JSON.parse(qualityReview(true,true,[]).text);
  ok.quality.changeVerified=false;
  model.mockResolvedValueOnce(overviewPlan)
    .mockResolvedValueOnce({text:'{"keep":[0],"missing":[]}'})
    .mockResolvedValueOnce({text:"Bản nháp tổng quan [1]."})
    .mockResolvedValueOnce(qualityReview(false,false,[]))
    .mockResolvedValueOnce({text:"Đăng ký tạm trú [1]."})
    .mockResolvedValueOnce({text:JSON.stringify(ok)});
  const data=await answer("Luật cư trú mới nhất 2026");
  expect(data.customerAnswer).toContain("một phần về cư trú");
  expect(data.customerAnswer).toContain("Đăng ký tạm trú");
  expect(data.customerAnswer).not.toContain("Bản nháp");
  expect(data.customerAnswer).toContain("điểm nào mới trong năm 2026");
  expect(model.mock.calls.at(-1)?.[0].messages[1].content).toContain("Chỉ giải thích một phần");
});

it("does not repeat the topic picker when the selected subject has no evidence",async()=>{
  lookup.mockResolvedValue([]);
  const data=await answer("Câu hỏi trước: luật lao động mới nhất 2026\nChủ đề đã chọn: hợp đồng lao động");
  expect(data.customerAnswer).toContain("hợp đồng lao động");
  expect(data.customerAnswer).not.toMatch(/mới nhất|tìm hiểu kỹ hơn/);
});

it.each(["Chủ đề đã chọn","Câu hỏi tiếp"])("retains the activity when narrowing via %s",async label=>{
  lookup.mockResolvedValue([{...temp,text:"Kiểm tra hồ sơ miễn giấy phép xây nhà"}]);
  model.mockResolvedValueOnce({text:JSON.stringify({topics:[{label:"Miễn giấy phép",search:"miễn giấy phép xây nhà",alternative:"nhà miễn phép"}]})})
    .mockResolvedValueOnce({text:'{"keep":[0],"missing":[]}'})
    .mockResolvedValueOnce({text:"Kiểm tra hồ sơ miễn giấy phép xây nhà [1]."})
    .mockResolvedValueOnce(qualityReview(true,true,[]));
  const data=await answer("Câu hỏi trước: các quy định về việc xây nhà\n"+label+": trường hợp miễn giấy phép");
  const prompt=JSON.parse(String(model.mock.calls[0][0].messages[1].content));
  expect(prompt.query).toMatch(/trường hợp miễn giấy phép khi xây nhà/);
  expect(lookup.mock.calls[0][0]).toBe("miễn giấy phép xây nhà");
  expect(data.customerAnswer).toContain("Kiểm tra hồ sơ");
});

it("regenerates a timed out activity answer and verifies the new text",async()=>{
  lookup.mockResolvedValue([{...temp,text:"Kiểm tra hồ sơ đăng ký"}]);
  model.mockResolvedValueOnce({text:JSON.stringify({topics:[{label:"Đăng ký",search:"đăng ký kinh doanh",alternative:"hồ sơ kinh doanh"}]})})
    .mockResolvedValueOnce({text:'{"keep":[0],"missing":[]}'})
    .mockRejectedValueOnce(new DOMException("timeout","TimeoutError"))
    .mockResolvedValueOnce({text:"Kiểm tra hồ sơ đăng ký [1]."})
    .mockResolvedValueOnce(qualityReview(true,true,[]));
  const result=await answer("các quy định về việc mở quán cà phê");
  expect(result.customerAnswer).toContain("Kiểm tra hồ sơ đăng ký");
  expect(result.customerAnswer).toContain("Việc cần kiểm tra trước tiên");
  expect(JSON.parse(String(model.mock.calls.at(-1)?.[0].messages[1].content)).query).toContain("mở quán cà phê");
  expect(model.mock.calls.at(-1)?.[0].messages[1].content).toContain("checks");
});

it("answers a broad activity without requiring the customer to supply a personal case",async()=>{
  const activity="các quy định về việc xây nhà";
  const house={...temp,title:"Văn bản mẫu",text:"Kiểm tra hồ sơ trước khi xây nhà"};
  lookup.mockResolvedValue([house]);
  model.mockResolvedValueOnce({text:JSON.stringify({topics:[{label:"Hồ sơ",search:"hồ sơ xây nhà",alternative:"xin phép xây dựng"}]})})
    .mockResolvedValueOnce({text:'{"keep":[0],"missing":[]}'})
    .mockResolvedValueOnce({text:"Kiểm tra hồ sơ trước khi xây nhà [1]."})
    .mockResolvedValueOnce(qualityReview(true,true,[]));
  const result=await answer(activity);
  expect(result.customerAnswer).toContain("Kiểm tra hồ sơ");
  expect(result.customerAnswer).not.toContain("Bạn đang gặp tình huống gì");
  expect(JSON.parse(String(model.mock.calls[0][0].messages[1].content)).activity).toBe("xay nha");
  expect(lookup.mock.calls[0][0]).toBe("hồ sơ xây nhà");
});

it("asks only for a missing detail after a narrative rather than asking for the situation again",async()=>{
  lookup.mockResolvedValue([]);
  model.mockResolvedValue({text:JSON.stringify({ideas:[],missingFact:"số tầng dự kiến"})});
  const data=await answer("Câu hỏi trước: giấy phép xây dựng nhà ở\nCâu hỏi tiếp: tôi chuẩn bị xây lại nhà vào năm tới, diện tích 100 m2");
  expect(data.customerAnswer).toContain("2027");
  expect(data.customerAnswer).toContain("số tầng dự kiến");
  expect(lookup.mock.calls.some(([q])=>q==="giấy phép xây dựng nhà ở")).toBe(true);
});

it("researches changes even when the local answer passes review on a narrower topic",async()=>{
  lookup.mockResolvedValue([temp]);
  web.mockResolvedValue({answer:"Điểm mới đã đối chiếu [1]",customerAnswer:"Điểm mới đã đối chiếu",sources:[],changeVerified:true,points:1});
  const ok=JSON.parse(qualityReview(true,true,[]).text);
  ok.quality.changeVerified=false;
  model.mockResolvedValueOnce(overviewPlan)
    .mockResolvedValueOnce({text:'{"keep":[0],"missing":[]}'})
    .mockResolvedValueOnce({text:"Đăng ký tạm trú [1]."})
    .mockResolvedValueOnce({text:JSON.stringify(ok)});
  const data=await answer("Luật cư trú mới nhất 2026","unfiltered");
  expect(web).toHaveBeenCalledExactlyOnceWith("cu tru",asOf,undefined);
  expect(data.customerAnswer).toBe("Điểm mới đã đối chiếu");
});

it.each(["","giấy phép lái xe"])("researches the original audience with selection %s",async choice=>{
  lookup.mockResolvedValue([]);
  web.mockResolvedValue({answer:"Tổng hợp [1]",customerAnswer:"Tổng hợp",sources:[],changeVerified:false,points:2});
  model.mockResolvedValue(overviewPlan);
  const base="các quy định về luật giao thông đường bộ cho xe máy";
  const data=await answer(choice ? "Câu hỏi trước: "+base+"\nChủ đề đã chọn: "+choice : base,"unfiltered");
  expect(web).toHaveBeenCalledExactlyOnceWith("giao thong duong bo",asOf,choice ? "xe may · "+choice : "xe may");
  expect(data.customerAnswer).toBe("Tổng hợp");
});
