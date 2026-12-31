import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
const state = vi.hoisted(() => ({ session: null as any, turns: [] as any[], interpret: vi.fn(), documents: vi.fn(), provider: vi.fn() }));
vi.mock("../service/openrouter.service", () => ({ openrouterChat: state.provider }));
vi.mock("./models", () => {
  const apply = (record: any, updates: any) => {
    for (const [key, value] of Object.entries(updates.$set || {})) {
      const path = key.split("."); let target = record;
      for (const part of path.slice(0, -1)) target = target[part] ??= {};
      target[path.at(-1)!] = structuredClone(value);
    }
  };
  const chain = (getter: () => any): any => ({ sort: () => chain(getter), select: () => chain(getter), lean: async () => structuredClone(getter()) });
  return {
    ensureAssistantIndexes: vi.fn(), AssistantDocumentModel: { create: state.documents },
    AssistantSessionModel: {
      updateOne: vi.fn(async (_filter, update) => { state.session ??= { messages: [], pending: null, busy: false, messageCount: 0 }; apply(state.session, update); }),
      findOneAndUpdate: vi.fn(async () => { state.session.busy = true; return structuredClone(state.session); }),
      findOne: vi.fn(() => chain(() => state.session)),
    },
    AssistantTurnModel: {
      create: vi.fn(async input => { const turn = { ...input, _id: String(state.turns.length + 1), createdAt: new Date(), updatedAt: new Date(), status: "processing" }; state.turns.push(turn); return turn; }),
      updateOne: vi.fn(async (filter, update) => { apply(state.turns.find(turn => turn._id === filter._id), update); }),
      findOne: vi.fn(filter => chain(() => [...state.turns].reverse().find(turn => filter.requestId ? turn.requestId === filter.requestId : turn.actionId && turn.result?.status === "completed"))),
    },
  };
});
vi.mock("./workflows", async () => {
  const { ASSISTANT_OPERATIONS, defaultWorkflow, operationById } = await import("./catalog");
  return { actorScope: () => ({ userId: "actor", companyCode: "TEST" }),
    assertOperation: vi.fn(async (_req, id) => operationById(id)),
    currentWorkflow: vi.fn(async (_req, id) => defaultWorkflow(operationById(id)!)),
    listWorkflows: vi.fn(async () => ASSISTANT_OPERATIONS.filter(op => op.module === "legal-reference").map(defaultWorkflow)) };
});
vi.mock("./settings", async () => { const { defaultAssistantSettings } = await import("../../src/shared/assistant-workflow"); return { getSettings: vi.fn(async () => ({ ...defaultAssistantSettings, memoryEnabled: false, autoMemoryEnabled: false, responseRules: "" })) }; });
vi.mock("./interpreter", () => ({ interpretRequest: state.interpret, isEmployeeDetailsIntent: () => false }));
vi.mock("./semantic-interpreter", () => ({ interpretRequest: state.interpret }));
vi.mock("./reply-rules", () => ({ applyAssistantResponseRules: async reply => reply }));
vi.mock("./documents", () => ({ answerAssistantConversation: vi.fn() }));
vi.mock("./session-memory", () => ({ SESSION_MEMORY_LIMIT: 2400, summarizeAssistantSession: async () => null }));
import { processTurn } from "./service";
import { assertOperation } from "./workflows";
import { AssistantError } from "./policy";
import { parseAssistantResultTable } from "../../src/shared/assistant-result-table";
import { legalAnswerReply, legalQuestionValues } from "./legal-reference";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AssistantMessageContent } from "../../src/components/common/AssistantMessageContent";

const req = { user: { id: "actor", companyCode: "TEST", role: "admin" }, headers: { authorization: "Bearer scoped" }, socket: { localPort: 4050, localAddress: "127.0.0.1" } } as any;
const turn = (text: string, mode: "qa" | "work" = "qa") => processTurn(req, { conversationId: "conversation", requestId: randomUUID(), mode, text });
let fetcher: ReturnType<typeof vi.fn>;
beforeEach(() => {
  vi.clearAllMocks();
  state.session = null;
  state.turns = [];
  fetcher = vi.fn(async () => new Response(JSON.stringify({
    customerAnswer: "Bạn có thể kiểm tra hợp đồng [1].", answer: "Nội dung được quy định tại Điều 1 [1].",
    sources: [{ citation: "[1]", symbol: "VB-01", title: "Văn bản kiểm thử", article: "Điều 1", issuingAuthority: "Cơ quan ban hành", sourceUrl: "https://vbpl.vn/document", _id: "secret", versionNumber: 2 }],
  }), { headers: { "Content-Type": "application/json" } }));
  vi.stubGlobal("fetch", fetcher);
});
afterEach(() => vi.unstubAllGlobals());

it.each(["qa", "work"] as const)("answers legal questions through dispatch in %s and keeps a source table", async mode => {
  const reply = await turn("Theo luật lao động, nghỉ phép được quy định thế nào? Kèm trích dẫn", mode);
  expect(reply.status, JSON.stringify(reply)).toBe("completed");
  expect(reply.reply).toContain("Điều 1 [1]");
  expect(reply.reply).not.toContain("secret");
  expect(reply.reply).not.toContain("versionNumber");
  expect(parseAssistantResultTable(reply.reply)?.rows[0].values["Văn bản"]).toContain("VB-01");
  expect(renderToStaticMarkup(createElement(AssistantMessageContent, { content: reply.reply }))).toContain("VB-01");
  expect(reply.reply).not.toMatch(/Bạn có muốn bổ sung(?: [^?\n]+)? không\?/);
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(String(fetcher.mock.calls[0][0])).toContain("/legal-reference/answer");
  expect(new Headers(fetcher.mock.calls[0][1].headers).get("x-legal-request-id")).toBe(state.turns[0].requestId);
  expect(state.turns[0].steps).toEqual([expect.objectContaining({ actionId: "legal.document.answer", status: "completed" })]);
  expect(state.interpret).not.toHaveBeenCalled();
});

it("uses the prior legal topic in a follow-up and sends an explicit date as ISO", async () => {
  await turn("Theo luật lao động, nghỉ phép được quy định thế nào?");
  const reply = await turn("Còn áp dụng tại ngày 01/07/2025 thì sao?");
  expect(reply.status, JSON.stringify(reply)).toBe("completed");
  const payload = JSON.parse(String(fetcher.mock.calls[1][1].body));
  expect(payload.query).toContain("nghỉ phép");
  expect(payload.query).toContain("01/07/2025");
  expect(payload.asOf).toBe("2025-07-01");
});

it("does not call the legal API without permission", async () => {
  vi.mocked(assertOperation).mockRejectedValueOnce(new AssistantError("Bạn không có quyền tra cứu kho pháp luật.", 403));
  const reply = await turn("Tra cứu luật lao động");
  expect(reply.status).not.toBe("completed");
  expect(fetcher).not.toHaveBeenCalled();
});

it("keeps an empty retrieval answer and does not fall back to general AI", async () => {
  fetcher.mockResolvedValueOnce(new Response(JSON.stringify({ answer: "Kho văn bản chưa có đoạn phù hợp.", sources: [] }), { headers: { "Content-Type": "application/json" } }));
  const reply = await turn("Theo pháp luật, quy định này thế nào?");
  expect(reply.reply).toContain("chưa có đoạn phù hợp");
  expect(state.provider).not.toHaveBeenCalled();
});

it("reports API failure without inventing a legal answer", async () => {
  fetcher.mockResolvedValueOnce(new Response(JSON.stringify({ message: "Kho văn bản tạm thời không khả dụng." }), { status: 503, headers: { "Content-Type": "application/json" } }));
  const reply = await turn("Tra cứu luật lao động");
  expect(reply.status).toBe("failed");
  expect(state.provider).not.toHaveBeenCalled();
});

it("leaves document mutations and unrelated questions to their existing paths", () => {
  expect(legalQuestionValues("Đồng bộ kho văn bản pháp luật")).toBeNull();
  expect(legalQuestionValues("Tạo hợp đồng theo luật lao động")).toBeNull();
  expect(legalQuestionValues("Thời tiết hôm nay ra sao?")).toBeNull();
  expect(legalQuestionValues("Người lao động được nghỉ phép bao nhiêu ngày?")?.query).toContain("nghỉ phép");
  expect(legalQuestionValues("Con ap dung tai ngay 31/02/2025 thi sao?", [{ role: "user", content: "Tra cứu luật lao động" }], "/van-ban-phap-luat")?.asOf).toBe("2025-02-31");
});

it("validates calendar dates before calling the API", async () => {
  const reply = await turn("Tra cứu luật lao động tại ngày 31/02/2025");
  expect(reply.status).toBe("collecting");
  expect(fetcher).not.toHaveBeenCalled();
  state.interpret.mockResolvedValueOnce({ actionId: "legal.document.answer", values: { asOf: "2025-02-28" }, intentType: "workflow", newRequest: false });
  const corrected = await turn("Ngày 28/02/2025");
  expect(corrected.status, JSON.stringify(corrected)).toBe("completed");
  expect(JSON.parse(String(fetcher.mock.calls[0][1].body)).asOf).toBe("2025-02-28");
});

it("keeps numbered explanations outside the source table and rejects unsafe links", () => {
  const reply = legalAnswerReply({ answer: "1. Nội dung [1]\n2. Nội dung khác [1]", sources: [{ citation: "[1]", symbol: "VB-01", sourceUrl: "javascript:alert(1)" }] }, "Xem nguồn");
  const table = parseAssistantResultTable(reply.reply);
  expect(table?.rows).toHaveLength(1);
  expect(table?.rows[0].values["Văn bản"]).toBe("VB-01");
  expect(table?.before.join("\n")).toContain("1) Nội dung");
  expect(reply.reply).not.toContain("javascript:");
});

it("retains an explicit application date in the next explanation", () => {
  const values = legalQuestionValues("Giải thích chi tiết hơn", [
    { role: "user", content: "Tra cứu luật lao động tại ngày 01/07/2025" },
    { role: "assistant", content: "Kết quả [1]" },
  ], "/van-ban-phap-luat");
  expect(values?.asOf).toBe("2025-07-01");
});

it.each(["Nghỉ cưới mấy hôm?", "luật lao động mới nhất 2026", "Tổng hợp luật lao động", "So sánh luật lao động 2025 và 2026", "Nghỉ phép được bao nhiêu ngày?"])("routes explicit legal query %s through the legal repository", async text => {
  const reply = await processTurn(req, { conversationId: "conversation", requestId: randomUUID(), mode: "qa", legalMode: true, text });
  expect(reply.status).toBe("completed");
  expect(String(fetcher.mock.calls[0][0])).toContain("/legal-reference/answer");
  expect(JSON.parse(fetcher.mock.calls[0][1].body).query).toBe(text);
  expect(reply.link).toBe("/van-ban-phap-luat");
  expect(reply.reply).toBe("Bạn có thể kiểm tra hợp đồng.");
  expect(parseAssistantResultTable(reply.reply)).toBeFalsy();
  expect(reply.reply).not.toContain("Không có kết quả phù hợp.");
  expect(reply.reply).not.toContain("VB-01");
  expect(state.provider).not.toHaveBeenCalled();
});

it("does not fall back to chat if a company loses legal access", async () => {
  vi.mocked(assertOperation).mockRejectedValueOnce(new AssistantError("Phân hệ chưa được bật.", 403));
  const reply = await processTurn(req, { conversationId: "conversation", requestId: randomUUID(), mode: "qa", legalMode: true, text: "Được nghỉ mấy hôm?" });
  expect(reply.status).toBe("failed");
  expect(fetcher).not.toHaveBeenCalled();
  expect(state.provider).not.toHaveBeenCalled();
});

it("preserves the construction question and short details across legal turns",()=>{
  const messages=["Tôi xây nhà năm 2027 theo luật nào?", "Tôi xây 3 tầng", "Ở Hà Nội"].map(content=>({role:"user",content}));
  const result=legalQuestionValues("Nếu không xin phép thì sao?",messages,"/van-ban-phap-luat",false,true);
  for(const m of messages) expect(result?.query).toContain(m.content);
  expect(legalQuestionValues("Ly hôn cần giấy tờ gì?",messages,"/van-ban-phap-luat",false,true)?.query).not.toContain("xây nhà");
});

it("retains short facts in legal mode across domains and separates a new question",()=>{
  const prior="Tôi có đủ điều kiện hưởng trợ cấp không?";
  const history=[prior,"12 tháng"].map(content=>({role:"user",content}));
  const result=legalQuestionValues("Chưa nộp hồ sơ",history,"/van-ban-phap-luat",false,true);
  expect(result?.query).toContain(prior);
  expect(result?.query).toContain("12 tháng");
  expect(legalQuestionValues("Thủ tục đăng ký kết hôn?",history,"/van-ban-phap-luat",false,true)?.query).not.toContain(prior);
});

it("keeps the prior short legal question when a user specifies a date", () => {
  const values = legalQuestionValues("Còn tại ngày 01/04/2025?", [{ role: "user", content: "Nghỉ cưới mấy hôm?" }], "/van-ban-phap-luat", false, true);
  expect(values?.query).toContain("Nghỉ cưới mấy hôm?");
  expect(values?.asOf).toBe("2025-04-01");
});

it("keeps informal answers to a clarification without carrying them into a new topic", () => {
  const history = ["Em ở trọ xa nhà có phải đăng ký không?", "Em ở được 45 ngày rồi ạ"].map(content=>({role:"user",content}));
  const result = legalQuestionValues("Chưa có ạ",history,"/van-ban-phap-luat",false,true);
  expect(result?.query).toContain(history[0].content);
  expect(result?.query).toContain(history[1].content);
  expect(legalQuestionValues("Em làm 8 tiếng mỗi ngày có đúng luật không?",history,"/van-ban-phap-luat",false,true)?.query).not.toContain("ở trọ");
  expect(legalQuestionValues("Em ở được 45 ngày rồi ạ",history,"/van-ban-phap-luat",false,false)).toBeNull();
});

it("labels the lookup date separately from the effective date in the answer", () => {
  const result = legalAnswerReply({ answer: "Có hiệu lực từ 01/01/2026 [1].", asOf: "2026-12-28T00:00:00.000Z",
    sources: [{ citation: "[1]", symbol: "293/2025/NĐ-CP" }] }, "Xem nguồn");
  expect(result.reply).toContain("01/01/2026 [1]");
  expect(result.reply).toContain("Ngày tra cứu: 07:00, 28/12/2026");
  expect(result.reply).not.toContain("Ngày áp dụng:");
});

it("keeps the original citation when clarifying issue date without setting asOf", () => {
  const history = [{ role: "user", content: "Điều 1 của 4189/QĐ-UBND quy định gì?" }];
  expect(legalQuestionValues("Ngày ban hành 05/09/2009", history, "/van-ban-phap-luat"))
    .toEqual({ query: "Câu hỏi trước: " + history[0].content + "\nCâu hỏi tiếp: Ngày ban hành 05/09/2009" });
});

it("connects a short clarification to an everyday situation", async () => {
  fetcher.mockResolvedValueOnce(new Response(JSON.stringify({
    answer: "Bạn bị cho nghỉ việc, bị yêu cầu rời chỗ ở hay gặp tình huống khác?", sources: [],
  }), { headers: { "Content-Type": "application/json" } }));
  const first = await turn("Tôi bị đuổi");
  expect(first.reply).toContain("chỗ ở");
  await turn("Ở công ty, hôm qua");
  expect(JSON.parse(fetcher.mock.calls[1][1].body).query).toContain("Tôi bị đuổi\n");
  expect(JSON.parse(fetcher.mock.calls[1][1].body).query).toContain("Ở công ty, hôm qua");
});

it("recognizes everyday disputes but leaves ERP commands alone", () => {
  expect(legalQuestionValues("Cong ty no luong toi 2 thang")).toBeTruthy();
  expect(legalQuestionValues("Chủ trọ không trả tiền cọc")).toBeTruthy();
  expect(legalQuestionValues("Tạo báo cáo nợ lương")).toBeNull();
});

it("preserves the legal repository's explanation when no approved sources are available", async () => {
  const answer = "Kho chưa có điều khoản đã được xác nhận cho mốc tra cứu.";
  fetcher.mockResolvedValueOnce(new Response(JSON.stringify({ answer, sources: [] }), {
    headers: { "Content-Type": "application/json" },
  }));
  const reply = await processTurn(req, { conversationId: "conversation", requestId: randomUUID(),
    mode: "qa", legalMode: true, text: "luật lao động mới nhất 2026" });
  expect(reply.reply).toBe(answer);
  expect(state.provider).not.toHaveBeenCalled();
});

it("recovers the topic and original context when customers ask to see supporting sources",()=>{
  const history=[
    {role:"user",content:"Luật lao động mới nhất 2026"},
    {role:"assistant",content:"Bạn muốn tìm hiểu kỹ hơn về hợp đồng hay tiền lương?"},
  ];
  const link="/van-ban-phap-luat";
  const choice=legalQuestionValues("Hợp đồng",history,link,false,true);
  expect(choice?.query).toContain("Luật lao động");
  expect(choice?.query).toContain("Hợp đồng");
  expect(legalQuestionValues("Cho tôi xem nguồn",[...history,{role:"user",content:"Hợp đồng"},{role:"assistant",content:"Trả lời"}],link,false,true)).toEqual(choice);
});

it.each(["hợp đồng lao động","Tôi chọn hợp đồng lao động."])("narrows the previous overview when the user selects %s",selection=>{
  const history=[{role:"user",content:"luật lao động mới nhất 2026"},
    {role:"assistant",content:"Mình chưa xác nhận được những thay đổi mới nhất liên quan đến câu hỏi của bạn.\n\nBạn muốn tìm hiểu kỹ hơn về ký hợp đồng lao động, tính lương làm thêm hay nghỉ việc và trợ cấp?"}];
  expect(legalQuestionValues(selection,history,"/van-ban-phap-luat",false,true)?.query)
    .toBe("Câu hỏi trước: luật lao động mới nhất 2026\nChủ đề đã chọn: hợp đồng lao động");
});

it("keeps the selected subject when a customer provides a long narrative after a clarification",()=>{
  const messages=[{role:"user",content:"giấy phép xây dựng nhà ở"},
    {role:"assistant",content:"Mình chưa đủ căn cứ để trả lời chắc chắn về giấy phép xây dựng nhà ở. Bạn có thể kể ngắn gọn tình huống bạn đang gặp không?"}];
  const facts="tôi chuẩn bị xây lại nhà vào năm tới. nhà tôi ở dùng nông thôn Hà Nội, đất do cha ông để lại diện dích khoảng 100 m2";
  const lookup=(text:string)=>legalQuestionValues(text,messages,"/van-ban-phap-luat",false,true)?.query;
  expect(lookup(facts)).toBe("Câu hỏi trước: giấy phép xây dựng nhà ở\nCâu hỏi tiếp: "+facts);
  expect(lookup("luật lao động mới nhất 2026")).toBe("luật lao động mới nhất 2026");
});

it("retains a topic after a useful first answer without a topic picker",()=>{
  const messages=[{role:"user",content:"luật xây dựng mới nhất 2026"},
    {role:"assistant",content:"Khi xin giấy phép xây dựng, hãy kiểm tra quy hoạch."}];
  const link="/van-ban-phap-luat";
  const topic="giấy phép xây dựng nhà ở";
  expect(legalQuestionValues(topic,messages,link,false,true)?.query).toBe("Câu hỏi trước: luật xây dựng mới nhất 2026\nChủ đề đã chọn: "+topic);
  messages.push({role:"user",content:topic},{role:"assistant",content:"Bạn đang gặp tình huống gì và muốn biết mình có thể làm gì tiếp theo?"});
  expect(legalQuestionValues("tôi chuẩn bị xây lại nhà năm tới",messages,link,false,true)?.query).toContain(topic);
});

it("renders verified provisions next to their points even when the items share one page",()=>{
  const url="https://baochinhphu.vn/vi-du-123.htm";
  const answer="• Ý đầu [1]\n\n• Ý sau [1]\n\nGhi chú riêng.";
  const data={answer,customerAnswer:answer,sources:[{citation:"[1]",sourceUrl:url}],
    pointSources:[{citation:"[1]",label:"khoản 2 Điều 12 · 123/2026/NĐ-CP"},{citation:"[1]",label:"Điều 18 · 123/2026/NĐ-CP"}]};
  const reply=legalAnswerReply(data,"quy định mới nhất");
  expect(reply.reply).toContain("• Ý đầu\nCăn cứ — [khoản 2 Điều 12");
  expect(reply.reply).toContain("• Ý sau\nCăn cứ — [Điều 18");
  expect(reply.reply.endsWith("Ghi chú riêng.")).toBe(true);
  const html=renderToStaticMarkup(createElement(AssistantMessageContent,{content:reply.reply}));
  expect(html).toContain('href="'+url+'"');
  expect(legalAnswerReply(data,"không cần nguồn").reply).not.toContain("Căn cứ");
});

it("does not route ordinary troubleshooting as a legal dispute",()=>{
  expect(legalQuestionValues("Tôi bị lỗi máy in, nên xử lý thế nào?")).toBeNull();
});

const familyCase="Gia đình tôi có giấy tờ đất nhưng lâu năm không sử dụng. Cô tôi tự ý chiếm dụng và xây dựng trên đất. Sau khi cô mất, ông bà tôi chuyển vào ở. Địa chính khuyên đợi ông bà mất rồi khởi kiện, nhưng tôi lo thời gian chiếm dụng quá lâu sẽ ảnh hưởng đến quyền sử dụng đất của gia đình. Một số luật sư cho rằng nếu không đòi lại đất trong thời gian dài thì có thể mất quyền sử dụng đất. Điều này có đúng không? Gia đình tôi có thể đòi lại đất và nên xử lý thế nào?";
const askForPaper="Mình chưa xác minh được đủ căn cứ để kết luận cho trường hợp này. Bạn cho mình biết thêm về loại giấy tờ đất?";
const legalTurn=(text:string)=>processTurn(req,{conversationId:"conversation",requestId:randomUUID(),mode:"qa",legalMode:true,text});

it("dispatches the entire case over 500 characters and applies the corrected spelling to the same case",async()=>{
  fetcher.mockResolvedValueOnce(new Response(JSON.stringify({answer:askForPaper,customerAnswer:askForPaper,sources:[]}),{headers:{"Content-Type":"application/json"}}));
  await legalTurn(familyCase);
  await legalTurn("giấy tờ là sổ đổ");
  await legalTurn("giấy tờ là sổ đỏ");
  expect(fetcher).toHaveBeenCalledTimes(3);
  const queries=fetcher.mock.calls.map(call=>JSON.parse(String(call[1].body)).query);
  expect(queries[1].length).toBeGreaterThan(500);
  expect(queries[1]).toContain(familyCase);
  expect(queries[2]).toContain(familyCase);
  expect(queries[2]).toContain("giấy tờ là sổ đỏ");
  expect(queries[2]).not.toContain("sổ đổ");
});

it("recovers the case after a prior length error without leaking it into a topic change",()=>{
  const messages=[{role:"user",content:familyCase},{role:"assistant",content:askForPaper},
    {role:"user",content:"giấy tờ là sổ đổ"},{role:"assistant",content:"Mình cần bạn kiểm tra lại một chút:\nNội dung cần tra cứu: tối đa 500 ký tự."}];
  const next=(q:string)=>legalQuestionValues(q,messages,undefined,false,true)?.query;
  expect(next("giấy tờ là sổ đỏ")).toBe("Câu hỏi trước: "+familyCase+"\nCâu hỏi tiếp: giấy tờ là sổ đỏ");
  expect(next("luật lao động mới nhất 2026")).toBe("luật lao động mới nhất 2026");
});

it("retains the original case and distinct supplemental facts across several clarifications",()=>{
  const messages=[{role:"user",content:familyCase},{role:"assistant",content:askForPaper},
    {role:"user",content:"giấy chứng nhận"},{role:"assistant",content:"Giấy này được cấp năm nào?"}];
  const result=legalQuestionValues("năm 1998",messages,"/van-ban-phap-luat",false,true);
  expect(result?.query).toBe("Câu hỏi trước: "+familyCase+"\nCâu hỏi tiếp: giấy chứng nhận\nnăm 1998");
});

it("preserves the legal API limit of 3000 characters without silently truncating",async()=>{
  await legalTurn("a".repeat(3000));
  expect(JSON.parse(String(fetcher.mock.calls[0][1].body)).query).toHaveLength(3000);
  const response=await legalTurn("b".repeat(3001));
  expect(response.reply).toContain("3000 ký tự");
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it("uses the specific article title for a link when no legal number is verified",()=>{
  const result=legalAnswerReply({answer:"Một ý đã xác minh [1]",pointSources:[{citation:"[1]"}],
    sources:[{citation:"[1]",title:"Thời hạn cấp giấy phép",sourceUrl:"https://baochinhphu.vn/vi-du-123.htm"}]});
  expect(result.reply).toContain("Nguồn tham khảo — [Thời hạn cấp giấy phép]");
  expect(result.reply).not.toContain("Bài viết trên Cổng Chính phủ");
});

it("keeps the root issue through repeated clarification templates, including an approximate time",async()=>{
  for(const answer of [
    "Mình chưa xác minh được đủ căn cứ để kết luận cho trường hợp này. Bạn có giấy tờ hoặc thông báo nào ghi nhận sự việc và thời điểm xảy ra không?",
    "Mình chưa xác minh được đủ căn cứ để kết luận cho trường hợp này. Bạn cho mình biết thêm về thời điểm bắt đầu chiếm dụng?",
  ]) fetcher.mockResolvedValueOnce(new Response(JSON.stringify({answer,customerAnswer:answer,sources:[]}),{headers:{"Content-Type":"application/json"}}));
  await legalTurn(familyCase);
  await legalTurn("có giấy tờ sổ đỏ");
  await legalTurn("khoảng 20 năm trước");
  expect(fetcher).toHaveBeenCalledTimes(3);
  const final=JSON.parse(String(fetcher.mock.calls[2][1].body));
  expect(final.query).toBe("Câu hỏi trước: "+familyCase+"\nCâu hỏi tiếp: có giấy tờ sổ đỏ\nkhoảng 20 năm trước");
  expect(final.asOf).toBeUndefined();
});

it("keeps short AI-identified incidents and stops at unrelated topics",()=>{
  const history=[
    {role:"user",content:"Bưu kiện vỡ lúc tới nơi. Ai gánh khoản này?"},
    {role:"assistant",content:askForPaper},
    {role:"user",content:"Có phiếu giao hàng"},
    {role:"assistant",content:askForPaper},
  ];
  const next=(text:string)=>legalQuestionValues(text,history,"/van-ban-phap-luat",false,true)?.query;
  expect(next("hôm qua")).toBe("Câu hỏi trước: "+history[0].content+"\nCâu hỏi tiếp: Có phiếu giao hàng\nhôm qua");
  expect(next("Luật xây dựng mới nhất 2026")).toBe("Luật xây dựng mới nhất 2026");
});

it("retains the audience after an overview even without a topic picker",()=>{
  const previous="các quy định về luật giao thông đường bộ cho xe máy";
  const history=[{role:"user",content:previous},{role:"assistant",content:"• Trước khi đi, kiểm tra giấy phép lái xe."}];
  expect(legalQuestionValues("giấy phép lái xe",history,"/van-ban-phap-luat",false,true)?.query)
    .toBe("Câu hỏi trước: "+previous+"\nChủ đề đã chọn: giấy phép lái xe");
});
