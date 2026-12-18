import { randomUUID } from "node:crypto";
import { conversationAudit } from "./testing/conversation-audit";
import { semanticProviderFixture } from './testing/semantic-provider-fixture';
import { quoteCreatedRange } from "../modules/quotation/created-range";
import { appendFileSync } from "node:fs";
import { AssistantInterpretationError } from "./interpretation-error";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import sharp from "sharp";
import * as XLSX from "xlsx";
const state = vi.hoisted(() => ({ session: null as any, turns: [] as any[], interpret: vi.fn(), documents: vi.fn(), provider: vi.fn() }));
vi.mock("../service/openrouter.service", () => ({ openrouterChat: async (...args: any[]) => {
  const response = await state.provider(...args);
  if (typeof response?.text !== "string") return response;
  try { const parsed = JSON.parse(response.text); if (typeof parsed.actionId === "string" && parsed.intentType === undefined) parsed.intentType = "workflow"; if (typeof parsed.actionId === "string" && parsed.requestCoverage === undefined) { let requestText = args[0]?.messages?.at(-1)?.content; try { requestText = JSON.parse(requestText).text ?? requestText; } catch { /* current user message */ } if (typeof requestText === "string") parsed.requestCoverage = [{ evidence: requestText, requirement: "Yêu cầu thao tác", mappedTo: ["action"] }]; } return { ...response, text: JSON.stringify(parsed) }; }
  catch { return response; }
} }));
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
    ensureAssistantIndexes: vi.fn(), AssistantDocumentModel: { create: state.documents, findOneAndUpdate: vi.fn((_filter, update) => {
      state.documents(update.$setOnInsert);
      return chain(() => update.$setOnInsert);
    }) },
    AssistantSessionModel: {
      updateOne: vi.fn(async (_filter, update) => { state.session ??= { messages: [], pending: null, busy: false, messageCount: 0 }; apply(state.session, update); return { matchedCount: 1 }; }),
      findOneAndUpdate: vi.fn(async () => { state.session.busy = true; return structuredClone(state.session); }),
      findOne: vi.fn(() => chain(() => state.session)),
    },
    AssistantTurnModel: {
      create: vi.fn(async input => { const turn = { ...input, _id: String(state.turns.length + 1), createdAt: new Date(), updatedAt: new Date(), status: "processing" }; state.turns.push(turn); return turn; }),
      updateOne: vi.fn(async (filter, update) => { apply(state.turns.find(turn => turn._id === filter._id), update); }),
      findOne: vi.fn(filter => chain(() => [...state.turns].reverse().find(turn => filter.requestId ? turn.requestId === filter.requestId
        : turn.actionId && (typeof filter.actionId !== "string" || turn.actionId === filter.actionId) && turn.result?.status === "completed"))),
    },
  };
});
vi.mock("./workflows", async () => {
  const { ASSISTANT_OPERATIONS, defaultWorkflow, operationById } = await import("./catalog");
  return { actorScope: () => ({ userId: "actor", companyCode: "TEST" }),
    assertOperation: vi.fn(async (_req, id) => operationById(id)),
    currentWorkflow: vi.fn(async (_req, id) => defaultWorkflow(operationById(id)!)),
    listWorkflows: vi.fn(async () => ASSISTANT_OPERATIONS.filter(op => op.module === "quotation").map(defaultWorkflow)) };
});
vi.mock("./settings", async () => { const { defaultAssistantSettings } = await import("../../src/shared/assistant-workflow"); return { getSettings: vi.fn(async () => ({ ...defaultAssistantSettings, memoryEnabled: false, autoMemoryEnabled: false, responseRules: "" })) }; });
vi.mock("./interpreter", () => ({ interpretRequest: state.interpret, isEmployeeDetailsIntent: () => false, directStudentRecordActionId: () => null, directWorkerRecordActionId: () => null }));
vi.mock("./semantic-interpreter", () => ({ interpretRequest: state.interpret }));
vi.mock("./reply-rules", () => ({ applyAssistantResponseRules: async reply => reply }));
vi.mock("./documents", () => ({ answerAssistantConversation: vi.fn() }));
vi.mock("./session-memory", () => ({ SESSION_MEMORY_LIMIT: 2400, summarizeAssistantSession: async () => null }));
import { conversationState, inferCustomerQuoteMode, processTurn, resolvePendingReferenceSelectionAnswer } from "./service";
import { operationById } from "./catalog";
import { outsideQuotationModule } from "./module-scope";
import type { AssistantReferenceSelection } from "../../src/shared/assistant-workflow";
import { parseAssistantResultTable } from "../../src/shared/assistant-result-table";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AssistantActionProductTable, AssistantMessageContent } from "../../src/components/common/AssistantMessageContent";
import { AssistantQuotationAcceptanceForm } from "../../src/components/common/AssistantQuotationAcceptanceForm";
import { formatActionPreviewValues } from "../../src/components/common/assistant-message-format";
const branchId = "507f1f77bcf86cd799439012", productId = "507f1f77bcf86cd799439021", secondProductId = "507f1f77bcf86cd799439026", templateId = "507f1f77bcf86cd799439022", quoteId = "507f1f77bcf86cd799439023", contractId = "507f1f77bcf86cd799439024", acceptanceId = "507f1f77bcf86cd799439025";
const req = { user: { id: "actor", companyCode: "TEST", branchId, role: "admin" }, headers: { authorization: "Bearer scoped" }, socket: { localPort: 4050, localAddress: "127.0.0.1" } } as any;
const json = (data: unknown) => new Response(JSON.stringify(data), { headers: { "Content-Type": "application/json" } });
let products: any[], quotes: any[], contracts: any[], acceptances: any[];
let fetcher: ReturnType<typeof vi.fn>;
let auditTurns: Array<{ input: unknown; reply: unknown }> = [];
const audit = conversationAudit("quotation");
const turn = async (input: any) => {
  const reply = await audit.turn(input, () => processTurn(req, { conversationId: "conversation", requestId: randomUUID(), ...input }));
  auditTurns.push({ input: structuredClone(input), reply: structuredClone(reply) });
  return reply;
};
const interpreted = (action: string, values: Record<string, unknown>) => state.interpret.mockResolvedValueOnce({ actionId: `quotation.${action}`, values, intentType: "workflow", newRequest: false });
const confirm = (reply: any) => turn({ decision: { id: reply.action.id, confirmed: true } });
it.each([
  "Cho mình hỏi bảng lương tháng này thế nào?",
  "lap bao gia cho An roi kiem tra ton kho camera",
  "Xóa phiếu chi hôm qua",
  "Phân hệ quản lý học viên dùng thế nào?",
  "“Xóa phiếu chi hôm qua”",
  "Tạo hợp đồng cho An và duyệt đơn nghỉ phép",
  "Gia hạn hợp đồng thử việc cho An",
  "tai mau hop dong lao dong",
  "Cập nhật bảng giá trên POS",
  "Xuất báo giá cho phiếu sửa chữa SC-01",
  "Xem ngân sách chiến dịch quảng cáo",
  "Xóa sản phẩm trong kho",
  "Đúng rồi, ký hợp đồng lao động",
  "Cập nhật hồ sơ khách hàng trong CRM",
  "Kiểm tra dự toán và nhập bảng giá vào kho",
])("declines an outside quotation request without calling a business API: %s", async (text) => {
  const result = await turn({ assistantScope: "quotation", text });
  expect(result.reply).toBe("Mình chỉ hỗ trợ các nghiệp vụ trong phân hệ Báo giá.");
  expect(result.status).toBe("unsupported");
  expect(fetcher).not.toHaveBeenCalled();
});

it.each(["Báo giá máy chấm công cho phòng nhân sự", "Lập dự toán phần mềm quản lý tồn kho", "Báo giá phần mềm tính lương và chấm công",
  "Tạo báo giá máy POS cho cửa hàng", "Lập báo giá dịch vụ sửa chữa camera cho khách An",
  "Sửa số lượng sản phẩm trên báo giá", "Tải mẫu hợp đồng thi công", "Giảm ngân sách của báo giá còn 15 triệu",
])("keeps quotation descriptions in scope: %s", text => {
  expect(outsideQuotationModule(text)).toBeUndefined();
});
it("defaults a repair-service quote to the quotation export and asks only for the source document", async () => {
  const ask = (text: string) => turn({ assistantScope: "quotation", text });
  interpreted("quote.export", {});
  const exporting = await ask("Xuất báo giá sửa chữa");
  expect(exporting.status).toBe("collecting");
  expect(exporting.reply).not.toContain("phiếu sửa chữa");
  expect(state.session.pending.actionId).toBe("quotation.quote.export");
  expect(state.interpret.mock.calls[0][7]).toEqual(["quotation"]);
  expect(state.interpret.mock.calls[0][10]).toBe("quotation");
  fetcher.mockClear();
  const clarified = await ask("Trên phiếu sửa chữa SC-01");
  expect(clarified.reply).toBe("Mình chỉ hỗ trợ các nghiệp vụ trong phân hệ Báo giá.");
  expect(fetcher).not.toHaveBeenCalled();
  expect(state.session.pending.actionId).toBe("quotation.quote.export");
});
it.each([
  { intentType: "workflow", actionId: "employee.list" },
  { intentType: "workflow", actionId: "quotation.customer-quote.create", remainingRequests: ["Xem bảng lương tháng này"] },
  { queryPlan: [{ actionId: "quotation.customer-quote.list" }, { actionId: "employee.list" }] },
  { intentType: "ambiguous", suggestedActionIds: ["employee.list"] },
  { intentType: "ambiguous", businessDiscovery: { actionIds: ["employee.list"] } },
  { intentType: "ambiguous", clarificationModules: ["hr"] },
])("rejects an outside part of an interpreted plan before any lookup, preview or write: %j", async plan => {
  state.interpret.mockResolvedValueOnce({ actionId: null, values: {}, ...plan });
  const result = await turn({ assistantScope: "quotation", text: "Giúp mình xử lý yêu cầu này" });
  expect(result.reply).toBe("Mình chỉ hỗ trợ các nghiệp vụ trong phân hệ Báo giá.");
  expect(result.status).toBe("unsupported");
  expect(result.action).toBeUndefined();
  expect(state.session.pending).toBeFalsy();
  expect(state.session.remainingRequests || []).toEqual([]);
  expect(fetcher).not.toHaveBeenCalled();
});
it.each(["ai", "manual"])("keeps the scope and replaces the previous budget in %s mode", mode => {
  const previous = { sourceRequirements: "Camera và Wi-Fi cho nhà 3 tầng, ngân sách 20 triệu", __assistantQuotationMode: mode };
  const op = operationById("quotation.customer-quote.create")!;
  const edit = inferCustomerQuoteMode(op, { ...previous, ...(mode === "manual" ? { items: '[{"catalogItemId":"CAM01"}]' } : {}) },
    "đổi ngân sách lên 25 triệu nhé", mode, previous);
  expect(edit.__assistantQuotationMode).toBe(mode);
  expect(edit.sourceRequirements).toBe("Camera và Wi-Fi cho nhà 3 tầng, ngân sách lên 25 triệu");
});
it("keeps the quotation preview through a contextual question and edit, then confirms the revised draft", async () => {
  products.push({ _id: productId, sku: "ML01", name: "Máy lọc", unit: "cái", price: 250000, currency: "VND", active: true, updatedAt: "2026-11-11T01:00:00.000Z" });
  interpreted("customer-quote.create", { customerName: "An", templateId: "Mẫu chuẩn", items: JSON.stringify([{ catalogItemId: "ML01", quantity: 1 }]) });
  const preview = await turn({ text: "Lập báo giá khách hàng An, máy lọc ML01, mẫu Mẫu chuẩn, ngân sách 2 triệu, chưa xuất file" });
  expect(preview.status).toBe("confirmation");
  const redirected = await turn({ assistantScope: "quotation", previewId: preview.action!.id, text: "Đúng rồi, duyệt đơn nghỉ phép cho An" });
  expect(redirected.reply).toBe("Mình chỉ hỗ trợ các nghiệp vụ trong phân hệ Báo giá.");
  expect(redirected.status).toBe("confirmation");
  expect(redirected.action).toEqual(preview.action);
  state.provider.mockResolvedValueOnce({ text: JSON.stringify({ intent: "outside_quotation", answer: "Hướng dẫn ngoài phạm vi" }) });
  const unrelated = await turn({ assistantScope: "quotation", previewId: preview.action!.id, text: "Những ai đã quẹt thẻ sáng nay?" });
  expect(unrelated.reply).toBe("Mình chỉ hỗ trợ các nghiệp vụ trong phân hệ Báo giá.");
  expect(unrelated.action).toEqual(preview.action);
  expect(quotes).toHaveLength(0);
  state.provider.mockResolvedValueOnce({ text: JSON.stringify({ intent: "question", answer: "Báo giá đang đứng tên An." }) });
  const answer = await turn({ previewId: preview.action!.id, text: "Đang để tên ai vậy?" });
  expect(answer.action?.id).toBe(preview.action!.id);
  expect(answer.reply).toContain("An");
  const renamed = await turn({ previewId: preview.action!.id, text: "doi ten khach sang Binh" });
  expect(renamed.status, renamed.reply).toBe("confirmation");
  expect(renamed.action?.values.some(row => row.value === "Binh")).toBe(true);
  state.provider.mockResolvedValueOnce({ text: JSON.stringify({ intent: "edit", answer: "" }) });
  state.interpret.mockResolvedValueOnce({ actionId: "quotation.customer-quote.create", values: { customerName: "Minh" },
    clarification: "Bạn muốn dùng tên Minh hay tên Bình?", intentType: "workflow", newRequest: false });
  const clarification = await turn({ previewId: renamed.action!.id, text: "Minh hay Bình ấy nhỉ" });
  expect(clarification.reply).toBe("Bạn muốn dùng tên Minh hay tên Bình?");
  expect(clarification.action).toEqual(renamed.action);
  state.provider.mockResolvedValueOnce({ text: JSON.stringify({ intent: "edit", answer: "" }) });
  interpreted("customer-quote.create", { customerName: "Minh" });
  const revised = await turn({ previewId: renamed.action!.id, text: "Ổn cả, có điều đổi khách sang Minh trước đã" });
  expect(revised.status).toBe("confirmation");
  expect(revised.action?.id).not.toBe(preview.action!.id);
  expect(revised.action?.values.some(row => row.value === "Minh")).toBe(true);
  expect(quotes).toHaveLength(0);
  state.provider.mockResolvedValueOnce({ text: JSON.stringify({ intent: "confirm", answer: "" }) });
  const result = await turn({ previewId: revised.action!.id, text: "Cứ theo phương án đang hiện mà triển khai cho anh" });
  expect(result.status).toBe("completed");
  expect(quotes).toHaveLength(1);
  expect(quotes[0]).toMatchObject({ deferExport: true, sourceRequirements: expect.stringContaining("ngân sách 2 triệu") });
  expect(fetcher.mock.calls.some(([url]) => String(url).includes("/generated-export-files/latest"))).toBe(false);
});
const optionGroup = (key: string, label: string, options: AssistantReferenceSelection["options"], multiple = false, required = true): AssistantReferenceSelection => ({ key, label, required, multiple, options });
const quoteModeOptions = [
  { value: "manual", label: "Tự chọn sản phẩm từ bảng giá", aliases: ["tự chọn", "tự chọn sản phẩm", "chọn sản phẩm từ bảng giá", "sản phẩm từ bảng giá"] },
  { value: "ai", label: "Để AI gợi ý sản phẩm theo yêu cầu", aliases: ["AI gợi ý", "AI gợi ý sản phẩm", "để AI gợi ý", "gợi ý sản phẩm theo yêu cầu"] },
];

it.each(["chọn file Công trình A và B, v2.1.xlsx", "Công trình A và B, v2.1.xlsx", "chọn mẫu Điện dân dụng"])(
  "selects the same quotation template by original filename or display name: %s", async text => {
    const original = fetcher.getMockImplementation() as (url: URL, init?: RequestInit) => Promise<Response>;
    fetcher.mockImplementation(async (url: URL, init?: RequestInit) => new URL(String(url)).pathname.endsWith("/quote-templates")
      ? json({ templates: [
        { id: secondProductId, name: "Điện công nghiệp", originalFilename: "Công trình A và B, v2.2.xlsx", category: "quote" },
        { id: templateId, name: "Điện dân dụng", originalFilename: "Công trình A và B, v2.1.xlsx", category: "quote" },
      ] })
      : original(url, init));
    interpreted("customer-quote.create", { customerName: "Bình" });
    const start = await turn({ assistantScope: "quotation", text: "Lập báo giá cho Bình" });
    expect(start.referenceSelections?.some(group => group.key === "templateId")).toBe(true);
    await turn({ assistantScope: "quotation", text });
    expect(state.session.pending.provided.templateId).toContain("Công trình A và B, v2.1.xlsx");
    expect(state.interpret).toHaveBeenCalledTimes(1);
  },
);

it.each([
  ["chọn mẫu bất kì đi", "first"], ["mẫu nào cũng được", "first"], ["cái nào cũng được", "first"], ["chọn mẫu BG-2026", "second"],
  ["chon mau du toan BG-2026 nhe", "second"], ["chọn mẫu BG-2025", undefined], ["chọn mẫu BG", undefined],
])("resolves the current estimate template for %s", (text, expected) => {
  const group = optionGroup("templateId", "Mẫu dự toán", [
    { value: "first", label: "Dự toán BG-2024.xlsx" },
    { value: "second", label: "Dự toán công trình BG-2026.xlsx" },
  ]);
  const result = resolvePendingReferenceSelectionAnswer(text!, [group]);
  expect(result?.selections.templateId).toEqual(expected ? [expected] : undefined);
  if (!expected) expect(result?.ambiguousKeys).toContain("templateId");
});

it.each([
  ["exact option label", "Tự chọn sản phẩm từ bảng giá", "manual"],
  ["natural alternative", "để tôi tự chọn sản phẩm", "manual"],
  ["natural alternative with repeated framing", "Mình muốn để tôi tự chọn sản phẩm", "manual"],
  ["unaccented phrase", "de toi tu chon san pham", "manual"],
  ["polite request", "Tôi muốn chọn sản phẩm từ bảng giá", "manual"],
  ["AI suggestion", "Để AI gợi ý sản phẩm theo yêu cầu", "ai"],
  ["AI suggestion with extra context", "Mình muốn AI gợi ý sản phẩm giúp mình nhé", "ai"],
  ["short option value", "ai", "ai"],
  ["proposal phrasing", "Tôi chọn phương án AI gợi ý", "ai"],
])("resolves %s against the pending quotation mode options", (_caseName, text, value) => {
  const result = resolvePendingReferenceSelectionAnswer(String(text), [optionGroup("customerQuoteMode", "Cách chọn sản phẩm báo giá", quoteModeOptions)]);
  expect(result?.selections).toEqual({ customerQuoteMode: [value] });
  expect(result?.choiceOnly).toBe(true);
});

it.each([
  "sản phẩm thì tôi sẽ tự chọn",
  "tên khách là a Mai, sản phẩm thì tôi sẽ tự chọn",
])("recognizes manual product selection in a mixed customer reply: %s", text => {
  const result = resolvePendingReferenceSelectionAnswer(text, [optionGroup("customerQuoteMode", "Cách chọn sản phẩm báo giá", quoteModeOptions)]);
  expect(result?.selections).toEqual({ customerQuoteMode: ["manual"] });
  expect(result?.choiceOnly).toBe(text === "sản phẩm thì tôi sẽ tự chọn");
});

it.each([["2", "ai"], ["phuong an 1", "manual"], ["so 2", "ai"], ["thu hai", "ai"]])("resolves numbered option reply %s", (text, value) => {
  const result = resolvePendingReferenceSelectionAnswer(text, [optionGroup("customerQuoteMode", "Cach chon san pham", quoteModeOptions)]);
  expect(result?.selections).toEqual({ customerQuoteMode: [value] });
  expect(result?.choiceOnly).toBe(true);
});

it.each([
  ["em muốn chọn phương án số 2", "ai"],
  ["mình chọn phương án thứ hai", "ai"],
  ["chọn phương án số hai", "ai"],
  ["mình muốn chọn phương án thứ nhất", "manual"],
])("resolves a numbered choice inside natural wording: %s", (text, value) => {
  const result = resolvePendingReferenceSelectionAnswer(text, [optionGroup("customerQuoteMode", "Cách chọn sản phẩm", quoteModeOptions)]);
  expect(result?.selections).toEqual({ customerQuoteMode: [value] });
  expect(result?.choiceOnly).toBe(true);
});

it.each([
  ["cái thứ 2", "ai"],
  ["mình chọn cái thứ hai", "ai"],
  ["lựa chọn cuối", "ai"],
  ["phương án đầu tiên", "manual"],
  ["the last option", "ai"],
])("resolves common ordinal wrappers and first/last wording: %s", (text, value) => {
  const result = resolvePendingReferenceSelectionAnswer(text, [optionGroup("customerQuoteMode", "Cách chọn sản phẩm", quoteModeOptions)]);
  expect(result?.selections).toEqual({ customerQuoteMode: [value] });
  expect(result?.choiceOnly).toBe(true);
});

it("resolves a natural action synonym when an option provides aliases", () => {
  const actions = optionGroup("action", "Thao tac", [
    { value: "employee.detail", label: "Xem ho so nhan vien", aliases: ["xem ho so", "tra cuu ho so"] },
    { value: "employee.update", label: "Cap nhat thong tin nhan vien", aliases: ["sua ho so", "chinh sua ho so"] },
  ]);
  expect(resolvePendingReferenceSelectionAnswer("Minh muon sua ho so", [actions])?.selections).toEqual({ action: ["employee.update"] });
});

it("does not guess when an ordinal could apply to multiple pending groups", () => {
  const branch = optionGroup("branchId", "Chi nhanh", [{ value: "branch-1", label: "Ha Noi" }, { value: "branch-2", label: "Da Nang" }]);
  const warehouse = optionGroup("warehouseId", "Kho", [{ value: "warehouse-1", label: "Kho A" }, { value: "warehouse-2", label: "Kho B" }]);
  const result = resolvePendingReferenceSelectionAnswer("2", [branch, warehouse]);
  expect(result?.selections).toEqual({});
  expect(result?.ambiguousKeys).toEqual(["branchId", "warehouseId"]);
});

it("asks again when the same natural action alias matches multiple choices", () => {
  const actions = optionGroup("action", "Thao tac", [
    { value: "employee.update", label: "Cap nhat nhan vien", aliases: ["sua ho so"] },
    { value: "project.update", label: "Cap nhat du an", aliases: ["sua ho so"] },
  ]);
  const result = resolvePendingReferenceSelectionAnswer("sua ho so", [actions]);
  expect(result?.selections).toEqual({});
  expect(result?.ambiguousKeys).toEqual(["action"]);
});

it("resolves dynamic names and static enum labels to their canonical values", () => {
  const customers = optionGroup("customerId", "Khách hàng", [
    { value: "customer-1", label: "KH-001 · Nguyễn Văn An" },
    { value: "customer-2", label: "KH-002 · Nguyễn Văn Bình" },
  ]);
  const status = optionGroup("status", "Trạng thái", [
    { value: "active", label: "Đang hoạt động" },
    { value: "inactive", label: "Ngừng hoạt động" },
  ]);

  expect(resolvePendingReferenceSelectionAnswer("Nguyễn Văn An", [customers])?.selections).toEqual({ customerId: ["customer-1"] });
  expect(resolvePendingReferenceSelectionAnswer("KH-002", [customers])?.selections).toEqual({ customerId: ["customer-2"] });
  expect(resolvePendingReferenceSelectionAnswer("dang hoat dong", [status])?.selections).toEqual({ status: ["active"] });
  expect(resolvePendingReferenceSelectionAnswer("hoat dong", [status])?.ambiguousKeys).toContain("status");
});

it.each(["Camera DAHUA, Router WiFi", "Camera DAHUA và Router WiFi", "Camera DAHUA and Router WiFi"])("resolves multiple choices in %s", text => {
  const productsGroup = optionGroup("items", "Sản phẩm", [
    { value: "camera-1", label: "Camera DAHUA" },
    { value: "router-1", label: "Router WiFi" },
  ], true);
  expect(resolvePendingReferenceSelectionAnswer(text, [productsGroup])?.selections).toEqual({ items: ["camera-1", "router-1"] });
});

it("uses the named group to resolve duplicate option labels and keeps unnamed duplicates ambiguous", () => {
  const branch = optionGroup("branchId", "Chi nhánh", [{ value: "branch-hn", label: "Hà Nội" }]);
  const warehouse = optionGroup("warehouseId", "Kho", [{ value: "warehouse-hn", label: "Hà Nội" }]);

  const named = resolvePendingReferenceSelectionAnswer("Chi nhánh: Hà Nội", [branch, warehouse]);
  expect(named?.selections).toEqual({ branchId: ["branch-hn"] });
  expect(named?.ambiguousKeys).toContain("warehouseId");

  const unnamed = resolvePendingReferenceSelectionAnswer("Hà Nội", [branch, warehouse]);
  expect(unnamed?.selections).toEqual({});
  expect(unnamed?.ambiguousKeys).toEqual(["branchId", "warehouseId"]);
});

it("does not mistake a field name inside another option label for an explicit field choice", () => {
  const patientLabel = "QA · QA · 0900000000 · Dịch vụ · 01/11/2026 · Chưa thực hiện";
  const patient = optionGroup("patientId", "Bệnh nhân (tên hoặc mã)", [{ value: patientLabel, label: patientLabel }]);
  const service = optionGroup("serviceId", "Dịch vụ", [{ value: patientLabel, label: patientLabel }]);

  const result = resolvePendingReferenceSelectionAnswer(`Mình chọn ${patient.label}: ${patientLabel}.`, [patient, service]);

  expect(result?.selections).toEqual({ patientId: [patientLabel] });
  expect(result?.ambiguousKeys).toContain("serviceId");
});

it("accepts a natural selection when the displayed label contains nested field names and punctuation", () => {
  const group = optionGroup("input.customerId", "Thông tin và sản phẩm trong đơn · Tên hoặc số điện thoại khách hàng", [{ value: "QA", label: "QA" }], false, false);
  const result = resolvePendingReferenceSelectionAnswer(`Mình chọn ${group.label}: QA.`, [group]);

  expect(result?.selections).toEqual({ "input.customerId": ["QA"] });
});

it("treats a labeled nested choice containing ‘và’ as a complete natural answer", () => {
  const group = optionGroup("items[1].productId", "Danh sách sản phẩm và SKU · Mục 1 · Tên hoặc mã sản phẩm", [{ value: "QA", label: "QA" }]);
  const result = resolvePendingReferenceSelectionAnswer(`Mình chọn ${group.label}: QA.`, [group]);

  expect(result?.selections).toEqual({ "items[1].productId": ["QA"] });
  expect(result?.choiceOnly).toBe(true);
});

it("skips optional groups only and never treats a question as a selection", () => {
  const required = optionGroup("customerQuoteMode", "Cách chọn sản phẩm báo giá", quoteModeOptions);
  const optional = optionGroup("warehouseId", "Kho", [{ value: "warehouse-1", label: "Kho Hà Nội" }], false, false);

  expect(resolvePendingReferenceSelectionAnswer("bỏ qua kho", [optional])?.skipKeys).toEqual(["warehouseId"]);
  expect(resolvePendingReferenceSelectionAnswer("bỏ qua", [required, optional])?.skipKeys).toEqual(["warehouseId"]);
  expect(resolvePendingReferenceSelectionAnswer("bỏ qua cách chọn sản phẩm", [required])?.ambiguousKeys).toContain("customerQuoteMode");
  expect(resolvePendingReferenceSelectionAnswer("Có thể tự chọn sản phẩm không?", [required])).toBeNull();
  expect(resolvePendingReferenceSelectionAnswer("Tự chọn sản phẩm nghĩa là sao", [required])).toBeNull();
  expect(resolvePendingReferenceSelectionAnswer("Cho mình hỏi AI gợi ý hoạt động thế nào", [required])).toBeNull();
});

it("returns a clarification instead of guessing when an answer matches multiple options", () => {
  const result = resolvePendingReferenceSelectionAnswer("chọn sản phẩm", [optionGroup("customerQuoteMode", "Cách chọn sản phẩm báo giá", quoteModeOptions)]);
  expect(result?.selections).toEqual({});
  expect(result?.ambiguousKeys).toEqual(["customerQuoteMode"]);
});

it.each([["customer", "BG-01"], ["estimate", "DT-01"]])("returns an approved %s to draft only after confirmation", async (kind, quoteNumber) => {
  const updatedAt = "2026-11-11T01:00:00.000Z";
  quotes.push({ _id: quoteId, quoteNumber, kind, status: "approved", customerName: "An", updatedAt, lines: [] });
  const original = fetcher.getMockImplementation()! as (url: URL, init?: RequestInit) => Promise<Response>;
  const writes: RequestInit[] = [];
  fetcher.mockImplementation(async (url, init) => {
    if (!new URL(String(url)).pathname.endsWith(`/quotes/${quoteId}/return-to-draft`)) return original(url, init);
    writes.push(init);
    return json({ quote: { ...quotes[0], status: "draft" } });
  });
  interpreted("quote.return-to-draft", { path_id: quoteNumber });
  const preview = await turn({ assistantScope: "quotation", text: `Chuyển ${quoteNumber} về nháp` });
  expect(preview.status, preview.reply).toBe("confirmation");
  expect(writes).toHaveLength(0);
  const reply = await turn({ assistantScope: "quotation", decision: { id: preview.action!.id, confirmed: true } });
  expect(reply.status, reply.reply).toBe("completed");
  expect(writes).toHaveLength(1);
  expect(writes[0].method).toBe("POST");
  expect(new Headers(writes[0].headers).get("If-Unmodified-Since")).toBe(updatedAt);
  expect(parseAssistantResultTable(reply.reply)?.rows[0].values["Trạng thái"]).toMatch(/nháp/i);
  expect(reply.reply).not.toContain(quoteId);
});

it.each(["Cho xem dự toán đã duyệt của An", "Tìm các dự toán khách An đã được duyệt"])("simulated AI quotation report: %s", async text => {
  const { interpretRequest } = await vi.importActual<typeof import("./semantic-interpreter")>("./semantic-interpreter");
  state.interpret.mockImplementation(interpretRequest);
  state.provider.mockImplementation(semanticProviderFixture({ intentType: 'workflow', actionId: "quotation.quote.list", values: { kind: "estimate", status: "approved", search: "An", page: 2 } }));
  quotes = [{ _id: quoteId, quoteNumber: "DT-2026-0001", kind: "estimate", status: "approved", customerName: "An", total: 1500000, currency: "VND" }];
  const reply = await turn({ text: text + ", trang 2" });
  expect(reply.status, JSON.stringify(reply)).toBe("completed");
  expect(reply.reply).toContain("DT-2026-0001");
  const call = fetcher.mock.calls.find(([url]) => new URL(String(url)).pathname.endsWith("/quotes"));
  const query = Object.fromEntries(new URL(String(call![0])).searchParams);
  expect(query).toMatchObject({ kind: "estimate", status: "approved", search: "An", page: "2" });
  expect(fetcher.mock.calls.every(([, init]) => !init?.method || init.method === "GET")).toBe(true);
});

it("filters quotation creation dates to the requested month with Vietnamese day boundaries", async () => {
  const { interpretRequest } = await vi.importActual<typeof import("./semantic-interpreter")>("./semantic-interpreter");
  state.interpret.mockImplementation(interpretRequest);
  state.provider.mockImplementation(semanticProviderFixture({ intentType: 'workflow', actionId: "quotation.quote.list", values: { from: "2026-11-01", to: "2026-11-30" } }));
  quotes = [
    { _id: quoteId, quoteNumber: "DT-NOV", kind: "estimate", customerName: "An", createdAt: "2026-10-31T17:00:00.000Z" },
    { _id: productId, quoteNumber: "DT-OCT", kind: "estimate", customerName: "An", createdAt: "2026-10-31T16:59:59.999Z" },
    { _id: templateId, quoteNumber: "DT-DEC", kind: "estimate", customerName: "An", createdAt: "2026-11-30T17:00:00.000Z" },
  ];
  const reply = await turn({ text: "Danh sách dự toán lập trong tháng 11/2026" });
  expect(reply.status, JSON.stringify(reply)).toBe("completed");
  expect(reply.reply).toContain("DT-NOV");
  expect(reply.reply).not.toContain("DT-OCT");
  expect(reply.reply).not.toContain("DT-DEC");
  const calls = fetcher.mock.calls.filter(([url]) => new URL(String(url)).pathname.endsWith("/quotes"));
  expect(calls.length).toBeGreaterThan(0);
  for (const [url] of calls) expect(Object.fromEntries(new URL(String(url)).searchParams)).toMatchObject({ from: "2026-11-01", to: "2026-11-30" });
});

it("must not report an unfiltered quotation list when simulated AI omits the requested month", async () => {
  const { interpretRequest } = await vi.importActual<typeof import("./semantic-interpreter")>("./semantic-interpreter");
  state.interpret.mockImplementation(interpretRequest);
  state.provider.mockResolvedValue({ text: JSON.stringify({ actionId: "quotation.quote.list", values: { kind: "estimate" } }) });
  quotes = [{ _id: quoteId, quoteNumber: "DT-2026-0001", kind: "estimate", status: "approved", customerName: "An", total: 1500000, createdAt: "2026-10-01T00:00:00.000Z" }];
  const reply = await turn({ text: "Danh sách dự toán lập trong tháng 11/2026" });
  expect(reply.status, JSON.stringify(reply)).not.toBe("completed");
});

it.each(["khách là c Huo, tôi sẽ tự chọn sản phẩm", "khach la c Huo toi se tu chon sp"])("keeps the customer and selected rows while waiting for a template: %s", async answer => {
  products.push({ _id: productId, sku: "ML01", name: "Máy lọc", unit: "cái", price: 250000, currency: "VND", active: true, updatedAt: "2026-11-11T01:00:00.000Z" });
  let available = false;
  const original = fetcher.getMockImplementation() as (url: URL, init?: RequestInit) => Promise<Response>;
  fetcher.mockImplementation(async (url, init) => new URL(String(url)).pathname.endsWith("/quote-templates")
    ? json({ templates: available ? [{ id: templateId, name: "Dự toán chuẩn", category: "estimate" }] : [] }) : original(url, init));
  const say = (text: string) => turn({ assistantScope: "quotation", text });
  interpreted("estimate.direct", { items: "[]" });
  const start = await say("tạo dự toán mới");
  expect(start.reply).toContain("tải lại mẫu");
  expect(start.referenceSelections?.some(group => group.key === "customerQuoteMode"), start.reply).toBe(true);
  const selection = await say(answer);
  expect(selection.reply).not.toMatch(/ít nhất 1 mục|Chưa có lựa chọn khả dụng|Tên khách hàng/);
  expect(state.session.pending.provided).toMatchObject({ customerName: "c Huo", __assistantQuotationMode: "manual" });
  const items = selection.referenceSelections?.find(group => group.key === "items");
  expect(items?.quotationProducts, selection.reply).toBe(true);
  const value = items!.options[0].value;
  const waiting = await turn({ assistantScope: "quotation", referenceSelections: { items: [value] },
    quotationProducts: [{ value, quantity: 3, note: "Tầng 1" }] });
  expect(waiting.status, waiting.reply).toBe("collecting");
  expect(waiting.reply).toContain("tải lại mẫu");
  available = true;
  const retry = await say("tải lại mẫu");
  expect(retry.referenceSelections?.map(group => group.key), retry.reply).toEqual(["templateId"]);
  const preview = await turn({ assistantScope: "quotation", referenceSelections: { templateId: [retry.referenceSelections![0].options[0].value] } });
  expect(preview.status, preview.reply).toBe("confirmation");
  expect(preview.action.estimateLines).toMatchObject([{ name: "Máy lọc", quantity: 3, note: "Tầng 1" }]);
  expect(state.session.pending.provided.customerName).toBe("c Huo");
  expect(quotes).toHaveLength(0);
});

it("recovers a pending empty product list and refreshes the price book without losing the customer", async () => {
  const say = (text: string) => turn({ assistantScope: "quotation", text });
  interpreted("estimate.direct", { customerName: "c Huo" });
  await say("Tạo dự toán mới cho c Huo");
  state.session.pending.provided.items = "[]";
  const empty = await say("tôi sẽ tự chọn sản phẩm");
  expect(empty.reply).toContain("tải lại sản phẩm");
  expect(empty.reply).not.toMatch(/ít nhất 1 mục|tích chọn sản phẩm bên dưới/);
  products.push({ _id: productId, sku: "ML01", name: "Máy lọc", unit: "cái", price: 250000, currency: "VND", active: true });
  const refreshed = await say("tải lại sản phẩm");
  expect(refreshed.referenceSelections?.find(group => group.key === "items")?.options).toHaveLength(1);
  expect(state.session.pending.provided.customerName).toBe("c Huo");
  expect(quotes).toHaveLength(0);
});

it("accepts random choice from available templates and keeps submitted products in the preview", async () => {
  const group = optionGroup("templateId", "Mẫu dự toán", [{ value: "T1", label: "Mẫu 1" }, { value: "T2", label: "Mẫu 2" }]);
  expect(["T1", "T2"]).toContain(resolvePendingReferenceSelectionAnswer("mẫu thì chọn ngẫu nhiên đi", [group])?.selections.templateId?.[0]);
  products.push({ _id: productId, sku: "ML01", name: "Máy lọc", unit: "cái", price: 250000, currency: "VND", active: true });
  const original = fetcher.getMockImplementation() as (url: URL, init?: RequestInit) => Promise<Response>;
  fetcher.mockImplementation(async (url, init) => new URL(String(url)).pathname.endsWith("/quote-templates")
    ? json({ templates: [{ id: templateId, name: "BG-2026-00002-nhap (2).xlsx", category: "estimate" }] }) : original(url, init));
  interpreted("estimate.direct", { customerName: "chi HƯơn" });
  await turn({ assistantScope: "quotation", text: "tạo dự toán mới cho chi HƯơn" });
  const form = await turn({ assistantScope: "quotation", text: "tôi sẽ tự chọn sản phẩm" });
  const selected = Object.fromEntries(form.referenceSelections!.map(group => [group.key, [group.options[0].value]]));
  const preview = await turn({ assistantScope: "quotation", referenceSelections: selected,
    quotationProducts: [{ value: selected.items[0], quantity: 3, note: "Tầng 2" }] });
  expect(preview.status, preview.reply).toBe("confirmation");
  expect(preview.action.estimateLines).toMatchObject([{ name: "Máy lọc", quantity: 3, note: "Tầng 2" }]);
  expect(state.session.pending.provided.customerName).toBe("chi HƯơn");
  expect(quotes).toHaveLength(0);
});

it("extracts products and quantities from an initial estimate attachment before asking for a template", async () => {
  products.push({ _id: productId, sku: "ML01", name: "Máy lọc", unit: "cái", price: 250000, currency: "VND", active: true, updatedAt: "2026-11-11T01:00:00.000Z" });
  state.provider.mockResolvedValueOnce({ text: JSON.stringify({ fields: {
    items: { value: [{ catalogItemId: "ML01", quantity: 4 }], confidence: "high", evidence: "ML01 4" },
  } }) });
  const reply = await turn({ assistantScope: "quotation", text: "Tạo dự toán theo tệp đính kèm",
    conversationUpload: { buffer: Buffer.from("ML01 4"), fileName: "hang.txt" } });
  expect(reply.status, reply.reply).toBe("collecting");
  expect(state.session.pending.actionId).toBe("quotation.estimate.direct");
  expect(JSON.parse(state.session.pending.provided.items)[0].quantity).toBe(4);
  expect(quotes).toHaveLength(0);
});

it.each(["manual", "ai", "file", "manual-edit", "ai-edit", "file-edit", "file-invalid", "file-mixed"])("creates one standalone estimate via %s and supplements the same record", async scenario => {
  const mode = scenario.split("-")[0];
  products.push({ _id: productId, sku: "ML01", name: "Máy lọc", unit: "cái", price: 250000, currency: "VND", active: true, updatedAt: "2026-11-11T01:00:00.000Z" });
  const original = fetcher.getMockImplementation() as (url: URL, init?: RequestInit) => Promise<Response>;
  fetcher.mockImplementation(async (url, init) => {
    const path = new URL(String(url)).pathname;
    if (path.endsWith("/quote-templates")) return json({ templates: [{ id: templateId, name: "Mẫu dự toán", category: "estimate" }] });
    if (path.endsWith("/quotes/direct")) {
      const body = JSON.parse(init.body);
      quotes.push({ ...body, _id: quoteId, kind: "estimate", quoteNumber: "DT-07", status: "draft", lines: [], updatedAt: "2026-11-11T01:00:00.000Z" });
      return json({ quote: quotes[0] });
    }
    return original(url, init);
  });
  interpreted("estimate.direct", { customerName: "An", templateId });
  const start = await turn({ assistantScope: "quotation", text: "Tạo dự toán độc lập cho An, chưa xuất file" });
  expect(start.referenceSelections?.find(group => group.key === "customerQuoteMode")?.options.map(o => o.value), start.reply).toEqual(["manual", "ai", "file"]);
  const step = await turn({ referenceSelections: { customerQuoteMode: [mode] } });
  let preview;
  if (mode === "manual") {
    const item = step.referenceSelections?.find(group => group.key === "items")?.options[0];
    expect(item, step.reply).toBeDefined();
    expect(step.referenceSelections?.find(group => group.key === "items")?.quotationProducts).toBe(true);
    preview = await turn({ referenceSelections: { items: [item!.value] }, quotationProducts: [{ value: item!.value, quantity: 2.5, note: "Giao sáng" }] });
  } else if (mode === "ai") {
    interpreted("estimate.direct", { sourceRequirements: "Máy lọc nước cho gia đình" });
    preview = await turn({ text: "Máy lọc nước cho gia đình" });
  } else {
    const workbook = XLSX.utils.book_new();
    const sheet = scenario === "file-invalid" || scenario === "file-mixed"
      ? [["SKU", "Tên sản phẩm", "Đơn vị tính", "SL", "Đơn giá", "Ghi chú", "Nguồn"],
        ["ML01", "Máy lọc", "cái", 3, 215000, "Giao sáng", "Bảng giá"],
        ["", "Công lắp", "giờ", scenario === "file-invalid" ? 0 : 1.5, "80.000", "Bếp", "Ngoài bảng giá"]]
      : [["SKU", "Số lượng"], ["ML01", 3]];
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(sheet), "Hàng");
    state.provider.mockResolvedValueOnce({ text: JSON.stringify({ fields: {} }) });
    preview = await turn({ text: "Đính kèm hang.xlsx", conversationUpload: { buffer: XLSX.write(workbook, { type: "buffer", bookType: "xlsx" }), fileName: "hang.xlsx" } });
  }
  if (scenario === "file-invalid") {
    expect(preview.reply).toContain("Sản phẩm thứ 2");
    expect(preview.status).not.toBe("confirmation");
    expect(quotes).toHaveLength(0);
    return;
  }
  expect(preview.status, preview.reply).toBe("confirmation");
  expect(quotes).toHaveLength(0);
  if (scenario === "file-mixed") {
    expect(preview.action?.estimateLines).toMatchObject([
      { name: "Máy lọc", unitPrice: 215000, note: "Giao sáng" },
      { name: "Công lắp", external: true, quantity: 1.5, unit: "giờ", unitPrice: 80000, note: "Bếp" },
    ]);
    expect((await confirm(preview)).status).toBe("completed");
    expect(quotes[0].items).toHaveLength(2);
    return;
  }
  expect(preview.action?.estimateLines?.[0]).toMatchObject({ name: "Máy lọc", unitPrice: 250000, currency: "VND" });
  if (scenario.endsWith("-edit")) {
    const changed = await turn({ assistantScope: "quotation", estimateRevision: { previewId: preview.action!.id, rows: [
      { position: 0, quantity: 4, unitPrice: 215000, note: "Tầng 2" },
      { externalName: "Công lắp", unit: "giờ", quantity: 2, unitPrice: 100000 },
    ] } });
    expect(changed.status, changed.reply).toBe("confirmation");
    expect(changed.action?.id).not.toBe(preview.action!.id);
    expect(changed.action?.estimateLines).toMatchObject([{ unitPrice: 215000, quantity: 4, note: "Tầng 2" }, { name: "Công lắp", external: true }]);
    expect(JSON.stringify(changed.action)).not.toContain(productId);
    expect(quotes).toHaveLength(0);
    const saved = await confirm(changed);
    expect(saved.status, saved.reply).toBe("completed");
    expect(quotes).toHaveLength(1);
    expect(quotes[0].items).toMatchObject([{ catalogItemId: productId, quantity: 4, unitPrice: 215000 }, { externalName: "Công lắp", quantity: 2, unitPrice: 100000 }]);
    return;
  }
  const saved = await confirm(preview);
  expect(saved.status, saved.reply).toBe("completed");
  expect(parseAssistantResultTable(saved.reply)?.rows[0].values["Số báo giá"]).toBe("DT-07");
  expect(quotes[0].items[0]).toMatchObject({ catalogItemId: productId, quantity: mode === "file" ? 3 : mode === "manual" ? 2.5 : 1, ...(mode === "manual" ? { note: "Giao sáng" } : {}) });
  expect(fetcher.mock.calls.some(([url]) => /\/(customer-quotes|quote-requests)$/.test(new URL(String(url)).pathname))).toBe(false);
  expect(renderToStaticMarkup(createElement(AssistantMessageContent, { content: saved.reply }))).toContain("<table");
  expect((await turn({ text: "Có" })).status).toBe("collecting");
  interpreted("quote.update", { customerEmail: "an@example.com" });
  const update = await turn({ text: "Bổ sung email dự toán an@example.com" });
  expect(update.status, update.reply).toBe("confirmation");
  expect((await confirm(update)).status).toBe("completed");
  expect(quotes).toHaveLength(1);
  expect(quotes[0].customerEmail).toBe("an@example.com");
});

it("creates an estimate request after correcting the model's budget choice", async () => {
  const { interpretRequest } = await vi.importActual<typeof import("./semantic-interpreter")>("./semantic-interpreter");
  state.interpret.mockImplementation(interpretRequest);
  const text = "Tạo yêu cầu lập dự toán cho An theo mẫu dự toán, ngân sách 100 triệu";
  state.provider.mockImplementation(semanticProviderFixture({ intentType: 'workflow', actionId: "quotation.budget.create", values: { templateId, customerName: "An" },
    requestCoverage: [{ evidence: text, requirement: 'Lưu nguyên yêu cầu dự toán, gồm tên khách và ngân sách', mappedTo: ['action', 'values.requestText'] }],
  }, ['quotation.budget.create', 'quotation.request.create']));
  const saved: any[] = [];
  const original = fetcher.getMockImplementation()! as (url: URL, init?: RequestInit) => Promise<Response>;
  fetcher.mockImplementation(async (url, init) => {
    const path = new URL(String(url)).pathname;
    if (path.endsWith("/quote-templates")) return json({ templates: [{ id: templateId, name: "Mẫu dự toán", category: "estimate" }] });
    if (path.endsWith("/price-lists")) return json({ priceLists: [] });
    if (path.endsWith("/quote-requests") && init?.method === "POST") {
      const request = { _id: quoteId, ...JSON.parse(String(init.body)), status: "draft" };
      saved.push(request);
      return json({ request });
    }
    return original(url, init);
  });
  let preview = await turn({ text });
  if (preview.status !== "confirmation") preview = await turn({ skipReferenceKeys: ["priceListId"] });
  expect(preview.status, JSON.stringify(preview)).toBe("confirmation");
  expect(state.session.pending.actionId).toBe("quotation.request.create");
  const result = await confirm(preview);
  expect(result.status, JSON.stringify(result)).toBe("completed");
  expect(saved).toHaveLength(1);
  expect(saved[0].requestText).toBe(text);
  expect(fetcher.mock.calls.some(([url]) => String(url).includes("/budget"))).toBe(false);
});

it("keeps a multiline estimate brief and contact fields from the first message", async () => {
  interpreted("request.create", {});
  await turn({ assistantScope: "quotation", text: "Lập dự toán; email: hiep@example.vn; tên khách hàng: Anh Hiệp và SĐT: 0912345678; nhu cầu: camera, wifi cho 3 tầng, không khoan tường" });
  expect(state.session.pending.provided).toMatchObject({ customerEmail: "hiep@example.vn", customerName: "Anh Hiệp",
    customerPhone: "0912345678", requestText: expect.stringContaining("camera, wifi cho 3 tầng, không khoan tường") });
});

it("uses the selected approved estimate's customer in a contract and asks only for missing details", async () => {
  quotes.push({ _id: quoteId, quoteNumber: "DT-014", kind: "estimate", status: "approved",
    customerName: "Anh Toàn", customerPhone: "0901234567", customerEmail: "toan@example.com",
    additionalInformation: { "Địa chỉ khách hàng": "Hà Nội", "Địa chỉ công trình": "Huế" }, lines: [] });
  interpreted("contract.create", {});
  const start = await turn({ assistantScope: "quotation", text: "Tạo hợp đồng từ dự toán; cọc hai triệu rưỡi và điều khoản thanh toán: chuyển khoản, chia làm hai đợt; địa điểm ký Hà Nội, địa điểm ký Bắc Ninh mới đúng" });
  expect(state.session.pending.provided).toMatchObject({ depositAmount: 2500000, paymentTerms: "chuyển khoản, chia làm hai đợt", signingPlace: "Bắc Ninh" });
  const option = start.referenceSelections?.find(group => group.key === "quoteId")?.options[0];
  expect(option).toBeDefined();
  const result = await turn({ assistantScope: "quotation", referenceSelections: { quoteId: [option!.value] } });
  expect(result.status).toBe("collecting");
  expect(result.reply).not.toMatch(/tên khách hàng|địa chỉ khách hàng/i);
  expect(result.reply).toMatch(/đại diện khách hàng/i);
  expect(result.action?.values.map(row => row.value)).toEqual(expect.arrayContaining(["Anh Toàn", "0901234567", "toan@example.com", "Hà Nội"]));
  expect(state.session.pending.provided.customerName).toBeUndefined();
});

it.each(["Mẫu chọn tùy ý", "Mẫu chọn HD-khác"])("retains all contract details alongside %s", async templateAnswer => {
  const original = fetcher.getMockImplementation() as (url: URL, init?: RequestInit) => Promise<Response>;
  fetcher.mockImplementation(async (url, init) => new URL(String(url)).pathname.endsWith("/quote-templates")
    ? json({ templates: [{ id: templateId, originalFilename: "HD-A0FD34F2.docx", name: "HD A0FD34F2", category: "contract" }] })
    : original(url, init));
  quotes.push({ _id: quoteId, quoteNumber: "DT-014", kind: "estimate", status: "approved", customerName: "Anh Hiệp", lines: [] });
  interpreted("contract.create", { quoteId: "DT-014" });
  const start = await turn({ assistantScope: "quotation", text: "Tạo hợp đồng từ dự toán DT-014" });
  expect(start.referenceSelections?.some(group => group.key === "templateId")).toBe(true);
  let reply = await turn({ assistantScope: "quotation", text: `địa chỉ khách hàng ở Hà nội, đại diện là a Mu, phạm vi công việc k có, tên con trình nhà a Hiệp, địa chỉ công trình Bắc Ninh, Hồ sơ bàn giao k có, điều khoản thanh toán k có, tiến độ bàn giao k có , địa điểm ký Bắc Ninh, ngày ký hôm nay. ${templateAnswer}` });
  if (templateAnswer.includes("khác")) {
    expect(reply.status).toBe("collecting");
    reply = await turn({ assistantScope: "quotation", text: "chọn mẫu HD-A0FD34F2" });
  }
  expect(reply.status, reply.reply).toBe("confirmation");
  expect(state.session.pending.resolved).toMatchObject({
    customerName: "Anh Hiệp", customerAddress: "Hà nội", customerRepresentative: "a Mu", scope: "k có",
    projectName: "nhà a Hiệp", projectAddress: "Bắc Ninh", deliverables: "k có", paymentTerms: "k có",
    deliveryTerms: "k có", signingPlace: "Bắc Ninh", signedDate: new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh" }).format(new Date()), templateId,
  });
  expect(contracts).toHaveLength(0);
});

it("keeps a multi-field contract answer in the pending contract workflow", async () => {
  const original = fetcher.getMockImplementation()! as (url: URL, init?: RequestInit) => Promise<Response>;
  fetcher.mockImplementation(async (url, init) => new URL(String(url)).pathname.endsWith("/quote-templates")
    ? json({ templates: [{ id: templateId, name: "Mẫu hợp đồng", category: "contract" }] })
    : original(url, init));
  quotes.push({ _id: quoteId, quoteNumber: "BG-2026-00014", kind: "estimate", status: "approved", customerName: "Anh Toàn", total: 1500000, currency: "VND", lines: [] });
  state.session = {
    messages: [
      { role: "user", content: "Tạo hợp đồng từ dự toán BG-2026-00014" },
      { role: "assistant", content: "Bạn bổ sung giúp mình tên khách hàng, phạm vi công việc, tên công trình và ngày ký nhé." },
    ],
    pending: {
      id: "pending-contract", actionId: "quotation.contract.create",
      provided: { quoteId, templateId }, intent: "Tạo hợp đồng từ dự toán BG-2026-00014",
      explicitReferenceKeys: ["quoteId"], workflowVersion: 1, preview: { id: "pending-contract", title: "Tạo hợp đồng từ dự toán", values: [] }, confirmationDetails: {},
      awaitingReferenceKeys: [], awaitingReferenceLabels: [], awaitingPathReferenceKeys: [],
      skippedReferenceKeys: [], referenceSelections: [], defaultedKeys: [],
    },
    lastReply: { status: "collecting", reply: "Bạn bổ sung giúp mình các thông tin hợp đồng nhé." },
    busy: false, messageCount: 2, mode: "work", remainingRequests: [],
  };
  const reply = await turn({ text: "tên khách a Toàn, đại chỉ Hà Nội, đại diện anh Toàn, phạm vi công việc: lắp đặt camera và wifi, tên công trình: nhà a Toàn, địa chỉ công trình: Hà Nội, hồ sơ bàn giao: k có, điều khoản thanh toán: k có, tiền độ bàn giao: k có, địa điểm ký: Hà Nội, ngày ký: 7/12/2026" });

  expect(reply.status, JSON.stringify(reply)).toBe("confirmation");
  expect(reply.action?.title).toContain("hợp đồng");
  expect(state.session.pending.actionId).toBe("quotation.contract.create");
  expect(state.session.pending.provided).toMatchObject({
    customerName: "a Toàn", customerAddress: "Hà Nội", customerRepresentative: "anh Toàn",
    scope: "lắp đặt camera và wifi", projectName: "nhà a Toàn", projectAddress: "Hà Nội",
    deliverables: "k có", paymentTerms: "k có", deliveryTerms: "k có",
    signingPlace: "Hà Nội", signedDate: "2026-12-07", templateId,
  });
  expect(state.interpret).not.toHaveBeenCalled();
  expect(fetcher.mock.calls.some(([url]) => String(url).includes("/customer-quotes/suggest"))).toBe(false);
});

it("keeps the quotation export job flow when the user explicitly requests Excel", async () => {
  quotes.push({ _id: quoteId, quoteNumber: "BG-2026-00001", kind: "estimate", status: "approved", customerName: "An", updatedAt: "2026-11-11T01:00:00.000Z", lines: [] });
  const original = fetcher.getMockImplementation()! as (url: URL, init?: RequestInit) => Promise<Response>;
  fetcher.mockImplementation(async (url, init) => new URL(String(url)).pathname.endsWith(`/quotes/${quoteId}/export`)
    ? json({ status: "queued" }) : original(url, init));
  interpreted("quote.export", { path_id: quoteId, draft: true, excel: true });
  const preview = await turn({ text: "Xuất Excel bản nháp dự toán BG-2026-00001" });
  expect(preview.status, JSON.stringify(preview)).toBe("confirmation");
  const reply = await confirm(preview);
  expect(reply.status).toBe("completed");
  expect(reply.reply).toContain("Đang chờ xử lý");
  expect(reply.reply).toContain("File đang được xử lý");
  expect(reply.files).toBeUndefined();
  expect(reply.reply).not.toContain("Không có dữ liệu");
  expect(state.documents).not.toHaveBeenCalled();
});
it("exports a quotation list as Excel without confusing it with a document export", async () => {
  quotes.push({ _id: quoteId, quoteNumber: "BG-2026-00001", kind: "estimate", status: "draft", customerName: "An", total: 250000, currency: "VND", updatedAt: "2026-11-11T01:00:00.000Z" });
  const original = fetcher.getMockImplementation()! as (url: URL, init?: RequestInit) => Promise<Response>;
  fetcher.mockImplementation(async (url, init) => new URL(String(url)).pathname.endsWith("/quotes")
    ? json({ quotes: quotes.filter(quote => !new URL(String(url)).searchParams.get("kind") || quote.kind === new URL(String(url)).searchParams.get("kind")) }) : original(url, init));
  interpreted("quote.list", {});
  const reply = await turn({ text: "Xuất danh sách báo giá ra Excel" });
  expect(reply.status).toBe("completed");
  expect(reply.files).toHaveLength(1);
  expect(reply.files?.[0].format).toBe("xlsx");
  const content = JSON.stringify(state.documents.mock.calls[0][0].content);
  expect(content, content).toContain("BG-2026-00001");
  expect(content).not.toContain(quoteId);
  expect(state.documents.mock.calls[0][0].content.sheets[0].rows).toHaveLength(1);
  expect(state.session.messages.at(-1).files).toEqual(reply.files);
});

it("shows the actual business rejection after confirmation without claiming creation", async () => {
  const original = fetcher.getMockImplementation()! as (url: URL, init?: RequestInit) => Promise<Response>;
  fetcher.mockImplementation(async (url, init) => new URL(String(url)).pathname.endsWith("/catalog") && init?.method === "POST"
    ? new Response(JSON.stringify({ error: "Mã hàng ML01 đã tồn tại." }), { status: 409, headers: { "Content-Type": "application/json" } }) : original(url, init));
  interpreted("catalog.create", { sku: "ML01", name: "Máy lọc", unit: "cái", price: 250000 });
  const preview = await turn({ text: "Thêm Máy lọc mã ML01, đơn vị cái, giá 250000 vào bảng giá" });
  expect(preview.status).toBe("confirmation");
  const reply = await confirm(preview);
  expect(reply.status).toBe("failed");
  expect(reply.reply).toContain("Mã hàng ML01 đã tồn tại");
  expect(products).toHaveLength(0);
  expect(fetcher.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(1);
});

it("cancels a catalog creation without sending a write", async () => {
  interpreted("catalog.create", { sku: "ML01", name: "Máy lọc", unit: "cái", price: 250000 });
  const preview = await turn({ text: "Thêm sản phẩm Máy lọc vào bảng giá" });
  expect(preview.status).toBe("confirmation");
  const reply = await turn({ decision: { id: preview.action!.id, confirmed: false } });
  expect(reply.status).toBe("cancelled");
  expect(products).toHaveLength(0);
  expect(fetcher.mock.calls.some(([, init]) => init?.method === "POST")).toBe(false);
});
beforeEach(() => {
  // The developer's local .env may select the real Codex CLI. This suite uses
  // a deterministic OpenRouter fixture and must not launch external CLI calls.
  vi.stubEnv("ASSISTANT_PLANNER_PROVIDER", "openrouter");
  audit.reset();
  state.provider.mockReset();
  auditTurns = [];
  state.session = null; state.turns = []; state.interpret.mockReset(); state.documents.mockReset(); products = []; quotes = []; contracts = []; acceptances = [];
  fetcher = vi.fn(async (url: URL, init?: RequestInit) => {
    const path = new URL(String(url)).pathname, body = init?.body ? JSON.parse(String(init.body)) : {};
    if (path.endsWith("/quote-templates")) return json({ templates: [{ id: templateId, name: "Mẫu chuẩn", category: "quote", createdAt: "2026-11-01T00:00:00.000Z" }] });
    if (path.endsWith(`/contracts/${contractId}`) && init?.method === "PATCH") {
      Object.assign(contracts[0], body.documentInfo ?? body);
      return json({ contract: contracts[0] });
    }
    if (path.endsWith(`/contracts/${contractId}`)) return json({ contract: contracts[0] });
    if (path.endsWith("/contracts")) return json({ contracts });
    if (path.endsWith("/acceptance-records") && init?.method !== "POST") return json({ records: acceptances });
    if (path.endsWith(`/acceptance-records/${acceptanceId}`)) {
      if (init?.method === "PATCH") {
        Object.assign(acceptances[0], body);
        return json({ record: acceptances[0] });
      }
      return json({ record: acceptances[0], contract: contracts[0] });
    }
    if (path.endsWith("/acceptance-records") && init?.method === "POST") {
      const contract = contracts[0];
      const record = { _id: acceptanceId, ...body, acceptanceNumber: "NT-2026-00001", contractNumber: contract.contractNumber, status: "draft", settlementAmount: contract.total, amountPaid: contract.depositAmount };
      acceptances.push(record);
      return json({ record });
    }
    if (path.endsWith("/catalog") && init?.method === "POST") {
      const item = { _id: productId, ...body, description: body.description || "", attributes: body.attributes || {}, active: true, updatedAt: "2026-11-11T01:00:00.000Z" }; products.push(item); return json({ item });
    }
    if (path.endsWith(`/catalog/${productId}`) && init?.method === "PATCH") { Object.assign(products[0], body, { updatedAt: "2026-11-11T02:00:00.000Z" }); return json({ item: products[0] }); }
    if (path.endsWith("/catalog")) return json({ items: products });
    if (path.endsWith("/customer-quotes/suggest") && init?.method === "POST") {
      return json({ items: products.map(p => ({ catalogItemId: p._id, quantity: 1, unit: p.unit })), missingProducts: ["Vòi inox phụ"] });
    }
    if (path.endsWith("/customer-quotes") && init?.method === "POST") {
      if ((body.items || []).some((item: any) => typeof item.catalogUpdatedAt !== "string")) {
        return new Response(JSON.stringify({ error: "Thiếu phiên bản bảng giá. Hãy tải lại sản phẩm trước khi tạo báo giá." }), { status: 428, headers: { "Content-Type": "application/json" } });
      }
      const quote = { _id: quoteId, quoteNumber: "BG-2026-00001", kind: "customer", ...body, customerEmail: body.customerEmail || "", customerPhone: body.customerPhone || "", status: "draft", lines: [{ catalogItemId: productId, quantity: 1, unit: "cái", source: "catalog", name: "Máy lọc" }], updatedAt: "2026-11-11T01:00:00.000Z" }; quotes.push(quote); return json({ quote });
    }
    if (path.endsWith(`/quotes/${quoteId}`) && init?.method === "DELETE") { quotes = quotes.filter(quote => quote._id !== quoteId); return json({ deleted: true }); }
    if (path.endsWith(`/quotes/${quoteId}`) && init?.method === "PATCH") { Object.assign(quotes[0], body.customerInfo ?? body, { updatedAt: "2026-11-11T02:00:00.000Z" }); return json({ quote: quotes[0] }); }
    if (path.endsWith(`/quotes/${quoteId}`)) return json({ quote: { ...quotes[0], requestText: "" } });
    if (path.endsWith("/quotes")) {
      const query = new URL(String(url)).searchParams;
      const range = quoteCreatedRange(query.get("from") ?? undefined, query.get("to") ?? undefined);
      return json({ quotes: quotes.filter(quote => (!query.get("kind") || quote.kind === query.get("kind")) && (!range || new Date(quote.createdAt) >= range.$gte && new Date(quote.createdAt) < range.$lt)) });
    }
    throw new Error(`Unexpected API: ${init?.method} ${path}`);
  });
  vi.stubGlobal("fetch", fetcher);
});
afterEach(() => vi.unstubAllGlobals());
afterEach(() => vi.unstubAllEnvs());
afterEach(context => audit.write(context, state, { products, quotes, contracts, acceptances, pending: state.session?.pending }));
afterEach(context => {
  if (!process.env.ASSISTANT_AUDIT_OUTPUT) return;
  appendFileSync(process.env.ASSISTANT_AUDIT_OUTPUT, JSON.stringify({
    name: context.task.name, turns: auditTurns, records: { products, quotes, contracts, acceptances },
    apiCalls: fetcher.mock.calls.map(([url, init]) => ({ path: new URL(String(url)).pathname, query: new URL(String(url)).search, method: init?.method || "GET", ...(init?.body ? { body: JSON.parse(String(init.body)) } : {}) })),
    storedFiles: state.documents.mock.calls.map(([document]) => ({ title: document.title, content: document.content, files: document.files?.map(({ bytes: _bytes, ...file }: any) => file) })),
  }) + "\n", "utf8");
});

it.each([0, 500000, undefined])("updates only requested contract fields and preserves deposit when omitted: %s", async depositAmount => {
  contracts.push({ _id: contractId, contractNumber: "HD-2026-0001", status: "draft", total: 1500000, depositAmount: 300000,
    scope: "Lắp đặt", projectName: "Công trình A", projectAddress: "Hà Nội", deliverables: "Hồ sơ bàn giao", paymentTerms: "Hai đợt",
    deliveryTerms: "30 ngày", signingPlace: "Hà Nội", signedDate: "2026-11-01", bankDetails: "", otherTerms: "", updatedAt: "2026-11-01T00:00:00.000Z" });
  interpreted("contract.update", { path_id: contractId, ...(depositAmount === undefined ? { projectName: "Công trình B" } : { depositAmount }) });
  const preview = await turn({ text: depositAmount === undefined ? "Đổi tên công trình thành Công trình B" : `Sửa tiền đặt cọc hợp đồng HD-2026-0001 thành ${depositAmount} đồng` });
  expect(preview.status, JSON.stringify(preview)).toBe("confirmation");
  const reply = await confirm(preview);
  expect(reply.status, JSON.stringify(reply)).toBe("completed");
  expect(contracts).toHaveLength(1);
  expect(contracts[0]).toMatchObject({ depositAmount: depositAmount ?? 300000, paymentTerms: "Hai đợt", deliveryTerms: "30 ngày", projectName: depositAmount === undefined ? "Công trình B" : "Công trình A" });
  expect(fetcher.mock.calls.filter(([url, init]) => String(url).includes(`/contracts/${contractId}`) && init?.method === "PATCH")).toHaveLength(1);
});

it.each([true, false])("uses contract numbers for acceptance with a preceding signed contract: %s", async hasContext => {
  const contract = { _id: contractId, contractNumber: "HD-08AD2490", quoteNumber: "BG-2026-00003",
    customerName: "Hiệp", status: "signed", total: 100000, currency: "VND", lines: [{ name: "Camera", unit: "cái", quantity: 2 }] };
  contracts.push(contract, { ...contract, _id: secondProductId, contractNumber: "HD-0002" });
  if (hasContext) state.turns.push({ actionId: "quotation.contract.sign", payload: { path_id: contractId, targetBranch: branchId }, result: { status: "completed" } });
  const step = await turn({ assistantScope: "quotation", text: "tạo nghiệm thu từ hợp đồng trên" });
  const picker = step.referenceSelections?.find(group => group.key === "contractId");
  if (hasContext) {
    expect(picker).toBeUndefined();
    expect(step.quotationAcceptanceForm?.contractNumber).toBe("HD-08AD2490");
    expect(step.action?.values.find(field => field.label === "Hợp đồng đã ký")?.value).toContain("HD-08AD2490");
  } else {
    expect(picker?.options.map(option => option.label)).toEqual(["HD-08AD2490 · Hiệp", "HD-0002 · Hiệp"]);
  }
  expect(acceptances).toHaveLength(0);
});

it("captures a mixed Vietnamese acceptance reply and retains it when quantities arrive", async () => {
  const original = fetcher.getMockImplementation() as (url: URL, init?: RequestInit) => Promise<Response>;
  fetcher.mockImplementation(async (url, init) => new URL(String(url)).pathname.endsWith("/quote-templates")
    ? json({ templates: [{ id: templateId, name: "Mẫu nghiệm thu", category: "acceptance" }] }) : original(url, init));
  contracts.push({ _id: contractId, contractNumber: "HD-01", status: "signed", signedDate: "2026-12-11",
    total: 100000, currency: "VND", lines: [{ name: "Camera A", unit: "cái", quantity: 5 }, { name: "Camera B", unit: "cái", quantity: 3 }] });
  interpreted("acceptance.create", { contractId: "HD-01" });
  const partial = await turn({ assistantScope: "quotation", text: "Lập nghiệm thu hợp đồng HD-01; hạn thanh toán: mười lăm ngày và ghi chú nghiệm thu: kiểm tra camera, wifi; Camera A nhận 4 cái, Camera B chỉ nhận 7" });
  expect(partial.status).toBe("collecting");
  expect(partial.reply).toContain("Camera B");
  expect(partial.quotationAcceptanceForm?.lines[0].acceptedQuantity).toBe(4);
  const quantities = [{ lineIndex: 0, acceptedQuantity: 4 }, { lineIndex: 1, acceptedQuantity: 2 }];
  expect(state.session.pending.provided).toMatchObject({ paymentDueDays: 15, notes: "kiểm tra camera, wifi" });
  const result = await turn({ assistantScope: "quotation", text: "ngày nghiệm thu là ngày 25/12/2026. địa điểm là Hà nội, kết quả hoạt đồng tốt và đầy đủ , giờ nghiệm thu từ 6h sáng đến 7h tối, Hồ sơ bàn giao k có, đánh giá chất lượng tốt; Camera B chỉ nhận 2" });
  expect(result.status).toBe("collecting");
  expect(result.reply).not.toMatch(/YYYY-MM-DD|Địa điểm nghiệm thu|Kết quả nghiệm thu/i);
  expect(JSON.parse(state.session.pending.provided.lines)).toMatchObject(quantities);
  const details = { acceptedDate: "2026-12-25", location: "Hà nội", result: "hoạt đồng tốt và đầy đủ",
    startTime: "06:00", endTime: "19:00", handoverDetails: "Không có", qualityAssessment: "tốt" };
  expect(state.session.pending.provided).toMatchObject(details);
  expect(result.referenceSelections?.find(group => group.key === "templateId")?.required).toBe(false);
  const preview = await turn({ skipReferenceKeys: ["templateId"] });
  expect(preview.status, preview.reply).toBe("confirmation");
  expect(state.session.pending.resolved).toMatchObject(details);
});

it("shows signed-contract products and amounts in acceptance chat, then creates one record with the submitted line quantities", async () => {
  contracts.push({
    _id: contractId,
    contractNumber: "HD-2026-0001",
    status: "signed",
    signedDate: "2026-10-01",
    total: 1500000,
    depositAmount: 300000,
    currency: "VND",
    lines: [
      { name: "Máy lọc nước", sku: "ML01", description: "Máy lọc gia đình", unit: "cái", quantity: 2 },
      { name: "Vòi inox", sku: "VI02", unit: "cái", quantity: 5 },
    ],
  });
  interpreted("acceptance.create", {
    contractId: "HD-2026-0001",
    acceptedDate: "2026-11-13",
    location: "Hà Nội",
    result: "Đạt",
    notes: "Không có ghi chú thêm",
    startTime: "08:00",
    endTime: "10:00",
    handoverDetails: "Không có hồ sơ bàn giao thêm",
    qualityAssessment: "Đạt yêu cầu",
    paymentDueDays: 30,
  });

  const formStep = await turn({ text: "Tạo biên bản nghiệm thu hợp đồng HD-2026-0001" });
  expect(formStep.status, formStep.reply).toBe("collecting");
  expect(formStep.reply).toContain("khối lượng nghiệm thu cho từng sản phẩm");
  expect(formStep.quotationAcceptanceForm).toMatchObject({
    contractNumber: "HD-2026-0001",
    lines: [
      { lineIndex: 0, name: "Máy lọc nước", sku: "ML01", contractQuantity: 2, unit: "cái" },
      { lineIndex: 1, name: "Vòi inox", sku: "VI02", contractQuantity: 5, unit: "cái" },
    ],
  });
  expect(formStep.action.values).toContainEqual({ label: "Giá trị quyết toán theo hợp đồng", value: "1.500.000 VND", defaulted: false });
  expect(formStep.action.values).toContainEqual({ label: "Số tiền đã thanh toán theo hợp đồng", value: "300.000 VND", defaulted: false });
  expect(JSON.stringify(formStep)).not.toContain(contractId);

  const preview = await turn({ acceptanceLines: { lines: [
    { lineIndex: 0, acceptedQuantity: 1.5, acceptedDetails: "Đã kiểm tra hoạt động" },
    { lineIndex: 1, acceptedQuantity: 2, acceptedDetails: "Đủ số lượng" },
  ] } });
  expect(preview.status, preview.reply).toBe("confirmation");
  expect(preview.action.values).toContainEqual({ label: "Giá trị quyết toán theo hợp đồng", value: "1.500.000 VND", defaulted: false });
  expect(preview.action.values.map(value => value.label)).not.toContain("Khối lượng nghiệm thu theo thứ tự dòng hợp đồng (từ 0)");
  expect(preview.quotationAcceptanceForm).toMatchObject({
    lines: [
      { lineIndex: 0, name: "Máy lọc nước", contractQuantity: 2, acceptedQuantity: 1.5, acceptedDetails: "Đã kiểm tra hoạt động" },
      { lineIndex: 1, name: "Vòi inox", contractQuantity: 5, acceptedQuantity: 2, acceptedDetails: "Đủ số lượng" },
    ],
  });
  const acceptanceSummary = renderToStaticMarkup(createElement(AssistantQuotationAcceptanceForm, {
    value: preview.quotationAcceptanceForm!, readOnly: true, submitting: false, canSubmit: false, onSubmit: vi.fn(),
  }));
  expect(acceptanceSummary).toContain("Máy lọc nước");
  expect(acceptanceSummary).toContain("1.5 cái");
  expect(acceptanceSummary).toContain("Đã kiểm tra hoạt động");
  expect(acceptanceSummary).not.toMatch(/lineIndex|acceptedQuantity|<input|<button/);

  const adjusted = await turn({ quotationRevision: { previewId: preview.action.id, lines: [
    { lineIndex: 0, acceptedQuantity: 1.5, acceptedDetails: "Đã kiểm tra hoạt động" },
    { lineIndex: 1, acceptedQuantity: 3, acceptedDetails: "Đủ số lượng" },
  ] } });
  expect(adjusted.status, adjusted.reply).toBe("confirmation");
  expect(adjusted.quotationAcceptanceForm.lines[1].acceptedQuantity).toBe(3);
  const over = await turn({ text: "sửa số lượng sản phẩm VI02 thành 6", previewId: adjusted.action.id });
  expect(over.status).toBe("confirmation");
  expect(over.reply).toContain("từ 0 đến 5");
  expect(over.quotationAcceptanceForm).toEqual(adjusted.quotationAcceptanceForm);
  const changed = await turn({ text: "sửa số lượng sản phẩm Vòi inox thành 4", previewId: adjusted.action.id });
  expect(changed.status, changed.reply).toBe("confirmation");
  expect(changed.action.id).not.toBe(preview.action.id);
  expect(changed.quotationAcceptanceForm.lines[0]).toEqual(preview.quotationAcceptanceForm.lines[0]);
  expect(changed.quotationAcceptanceForm.lines[1]).toEqual({ ...preview.quotationAcceptanceForm.lines[1], acceptedQuantity: 4 });
  expect(acceptances).toHaveLength(0);
  const amended = await turn({ previewId: changed.action.id, text: "Đổi ngày nghiệm thu sang 25/12/2026, địa điểm thành Bắc Ninh và kết quả thành Đạt, ghi chú sản phẩm VI02 thành Đã kiểm tra, giờ kết thúc thành 7h tối, hạn thanh toán thành 15 ngày" });
  expect(amended.status, amended.reply).toBe("confirmation");
  expect(amended.quotationAcceptanceForm.lines[0]).toEqual(changed.quotationAcceptanceForm.lines[0]);
  expect(acceptances).toHaveLength(0);
  const created = await confirm(amended);
  expect(created.status).toBe("completed");
  expect(acceptances).toHaveLength(1);
  expect(acceptances[0]).toMatchObject({
    contractId,
    lines: [
      { lineIndex: 0, acceptedQuantity: 1.5, acceptedDetails: "Đã kiểm tra hoạt động" },
      { lineIndex: 1, acceptedQuantity: 4, acceptedDetails: "Đã kiểm tra" },
    ],
    settlementAmount: 1500000,
    amountPaid: 300000,
    acceptedDate: "2026-12-25", location: "Bắc Ninh", result: "Đạt", endTime: "19:00", paymentDueDays: 15,
  });
  const submittedBody = JSON.parse(String(fetcher.mock.calls.find(([url, init]) => String(url).endsWith("/acceptance-records") && init?.method === "POST")?.[1]?.body));
  expect(submittedBody).not.toHaveProperty("settlementAmount");
  expect(submittedBody).not.toHaveProperty("amountPaid");
  expect(parseAssistantResultTable(created.reply)?.rows[0].values).toMatchObject({
    "Giá trị quyết toán": "1.500.000",
    "Đã thanh toán": "300.000",
  });
  expect(created.reply).not.toMatch(/507f|__assistant|workflow/);
});

it("creates a price-book item, asks about missing optional data, agrees and updates that same item after confirmation", async () => {
  interpreted("catalog.create", { sku: "ML01", name: "Máy lọc", unit: "cái", price: 250000 });
  const preview = await turn({ text: "Thêm sản phẩm ML01 Máy lọc vào bảng giá, đơn vị cái, giá 250000" });
  expect(preview.status).toBe("confirmation"); expect(products).toHaveLength(0);
  const created = await confirm(preview);
  expect(created.status).toBe("completed"); expect(created.reply).toMatch(/Bạn có muốn bổ sung(?: [^?\n]+)? không\?/);
  expect(parseAssistantResultTable(created.reply)?.rows[0].values).toMatchObject({ "Mã hàng": "ML01", "Tên": "Máy lọc" });
  expect(created.reply).not.toContain("Tiền tệ: VND");
  const agreed = await turn({ text: "Có" }); expect(agreed.status).toBe("collecting");
  interpreted("catalog.update", { description: "Lõi lọc cao cấp" });
  const update = await turn({ text: "Bổ sung mô tả: Lõi lọc cao cấp" }); expect(update.status).toBe("confirmation");
  const saved = await confirm(update);
  expect(saved.status).toBe("completed"); expect(products).toHaveLength(1); expect(products[0]).toMatchObject({ sku: "ML01", description: "Lõi lọc cao cấp", price: 250000 });
  expect(fetcher.mock.calls.filter(([url, init]) => String(url).endsWith("/catalog") && init?.method === "POST")).toHaveLength(1);
  expect(saved.reply).not.toMatch(/507f|__assistant|workflow/);
});

it("lets the user skip optional data without another API write", async () => {
  interpreted("catalog.create", { sku: "ML01", name: "Máy lọc", unit: "cái", price: 250000 });
  const created = await confirm(await turn({ text: "Thêm sản phẩm vào bảng giá" })); expect(created.reply).toMatch(/Bạn có muốn bổ sung(?: [^?\n]+)? không\?/);
  const before = fetcher.mock.calls.length;
  const skipped = await turn({ text: "Bỏ qua" }); expect(skipped.status).toBe("completed");
  expect(fetcher).toHaveBeenCalledTimes(before); expect(products).toHaveLength(1);
});

it("asks for a row number before cloning an ambiguous product and makes no writes", async () => {
  quotes.push({ _id: quoteId, kind: "customer", quoteNumber: "BG-01", customerName: "Anh A",
    status: "approved", updatedAt: "2026-02-01", currency: "VND",
    lines: [100000, 200000].map(unitPrice => ({ name: "Camera", unitPrice, quantity: 1 })) });
  interpreted("customer-quote.clone", { path_id: "BG-01", customerName: "Chị B", keepProducts: '[{"product":"Camera"}]' });
  const reply = await turn({ assistantScope: "quotation", text: "Clone báo giá BG-01 cho chị B, chỉ lấy Camera" });
  expect(reply.status, reply.reply).toBe("collecting");
  expect(reply.reply).toContain("1 hoặc 2");
  expect(fetcher.mock.calls.some(([url]) => String(url).includes("/clone"))).toBe(false);
  expect(quotes).toHaveLength(1);
});

it("keeps the subset and other line edits when correcting a clone before confirmation", async () => {
  quotes.push({ _id: quoteId, kind: "estimate", quoteNumber: "DT-01", customerName: "Anh A",
    status: "approved", updatedAt: "2026-02-01", shippingFee: 0, currency: "VND",
    lines: ["Camera", "Dây điện", "Cáp"].map(name => ({ name, quantity: 2, unit: "bộ", unitPrice: 100000, lineTotal: 200000 })) });
  interpreted("estimate.clone", { path_id: "DT-01", customerName: "Chị B", discountPercent: 10 });
  const preview = await turn({ assistantScope: "quotation", text: "Clone dự toán DT-01 cho chị B, chỉ giữ dòng 1 và 3, dòng 1 tăng thêm 2, dòng 3 giảm 10%" });
  expect(preview.status, preview.reply).toBe("confirmation");
  expect(JSON.stringify(preview.action)).toContain("Camera × 4 bộ · 100.000");
  expect(JSON.stringify(preview.action)).toContain("Cáp × 2 bộ · 90.000");
  expect(JSON.stringify(preview.action)).not.toContain("Dây điện");
  state.provider.mockResolvedValueOnce({ text: JSON.stringify({ intent: "edit", answer: "" }) });
  interpreted("estimate.clone", { productEdits: '[{"product":"dòng 1","quantity":7}]' });
  const corrected = await turn({ previewId: preview.action!.id, assistantScope: "quotation", text: "Sửa dòng 1 số lượng 7" });
  expect(corrected.status, corrected.reply).toBe("confirmation");
  expect(JSON.stringify(corrected.action)).toContain("Camera × 7 bộ · 100.000");
  expect(JSON.stringify(corrected.action)).toContain("Cáp × 2 bộ · 90.000");
  expect(JSON.stringify(corrected.action)).not.toContain("Dây điện");
  const restored = await turn({ previewId: corrected.action!.id, assistantScope: "quotation",
    text: "Them lai dong 2, khoi phuc so luong dong 1 va bo giam gia dong 3" });
  expect(restored.status, restored.reply).toBe("confirmation");
  const content = JSON.stringify(restored.action);
  expect(content).toContain("Dây điện × 2 bộ");
  expect(content).toContain("Camera × 2 bộ");
  expect(content).toContain("Cáp × 2 bộ · 100.000");
  const reduced = await turn({ previewId: restored.action!.id, assistantScope: "quotation", text: "Bỏ dòng 1 và bỏ thêm dòng 2" });
  expect(reduced.status, reduced.reply).toBe("confirmation");
  expect(JSON.stringify(reduced.action)).not.toContain("Camera");
  expect(JSON.stringify(reduced.action)).not.toContain("Dây điện");
  const empty = await turn({ previewId: reduced.action!.id, assistantScope: "quotation", text: "Xóa dòng cuối" });
  expect(empty.reply).toContain("ít nhất một sản phẩm");
  expect(empty.action?.id).toBe(reduced.action!.id);
  expect(quotes).toHaveLength(1);
});

it("previews the newest matching estimate with exclusions, multiplied quantities and discount applied together", async () => {
  for (const [id, date] of [[quoteId, "2026-01-01"], [secondProductId, "2026-02-01"]]) {
    quotes.push({ _id: id, kind: "estimate", quoteNumber: id === quoteId ? "DT-OLD" : "DT-NEW", customerName: "Anh A",
      status: "approved", createdAt: date, updatedAt: date, shippingFee: 0, currency: "VND",
      lines: ["Camera", "Dây điện", "Cáp"].map(name => ({ name, quantity: 2, unit: "bộ", unitPrice: 100000, lineTotal: 200000 })) });
  }
  const original = fetcher.getMockImplementation() as (url: URL, init?: RequestInit) => Promise<Response>;
  fetcher.mockImplementation(async (url, init) => {
    const row = quotes.find(q => new URL(String(url)).pathname.endsWith("/quotes/" + q._id));
    return row ? json({ quote: row }) : original(url, init);
  });
  interpreted("estimate.clone", { path_id: "Anh A", customerName: "Chị B" });
  const preview = await turn({ assistantScope: "quotation", text: "Clone dự toán gần nhất của Anh A cho Chị B, nhân số lượng gấp đôi, giảm giá 5%, bỏ sản phẩm thứ 3" });
  expect(preview.status, preview.reply).toBe("confirmation");
  const content = JSON.stringify(preview.action);
  expect(content).toContain("DT-NEW");
  expect(content).toContain("Camera × 4 bộ");
  expect(content).toContain("95.000");
  expect(content).not.toContain("Cáp");
  expect(quotes).toHaveLength(2);
});

it("splits copies for distinct customers into separately confirmed requests", async () => {
  quotes.push({ _id: quoteId, kind: "customer", quoteNumber: "BG-01", customerName: "Anh A", status: "approved",
    updatedAt: "2026-01-01", lines: [{ name: "Camera", unitPrice: 100000, quantity: 1 }] });
  interpreted("customer-quote.clone", { path_id: "Anh A", customerName: "Anh C" });
  const preview = await turn({ assistantScope: "quotation", text: "Tạo cho anh C và chị D mỗi người một báo giá giống anh A" });
  expect(preview.status, preview.reply).toBe("confirmation");
  expect(JSON.stringify(preview.action)).toContain("Anh C");
  expect(state.session.remainingRequests).toEqual(["Tạo cho chị D báo giá giống anh A"]);
  expect(quotes).toHaveLength(1);
});

it("asks which source to copy when the same customer has two estimates", async () => {
  for (const [id, name, code] of [[quoteId, "Anh A", "DT-1"], [secondProductId, "Anh A", "DT-2"], [productId, "Anh B", "DT-3"]]) {
    quotes.push({ _id: id, kind: "estimate", customerName: name, quoteNumber: code, status: "approved", lines: [] });
  }
  const original = fetcher.getMockImplementation() as (url: URL, init?: RequestInit) => Promise<Response>;
  fetcher.mockImplementation(async (url, init) => {
    const row = quotes.find(q => new URL(String(url)).pathname.endsWith("/quotes/" + q._id));
    return row ? json({ quote: row }) : original(url, init);
  });
  interpreted("estimate.clone", { path_id: "Anh A", customerName: "Anh C" });
  const preview = await turn({ assistantScope: "quotation", text: "Nhân bản dự toán của Anh A cho Anh C" });
  expect(preview.status, preview.reply).toBe("collecting");
  const choices = JSON.stringify(preview.referenceSelections);
  expect(choices).toContain("DT-1");
  expect(choices).toContain("DT-2");
  expect(choices).not.toContain("DT-3");
  expect(quotes).toHaveLength(3);
});

it("delivers a delayed export to the original chat message once even after another turn", async () => {
  const requestId = randomUUID();
  const waiting = "Hồ sơ đã lưu. File đang được tạo và sẽ xuất hiện tại đây khi hoàn tất.";
  state.session = { conversationId: "conversation", branchId, busy: false, messages: [
    { role: "assistant", content: waiting, filePending: true, pendingFileRequest: requestId },
    { role: "assistant", content: "Tin nhắn sau" },
  ], lastReply: { status: "completed", reply: "Tin nhắn sau" } };
  state.turns.push({ _id: "1", actionId: "quotation.estimate.clone", status: "completed", requestId,
    payload: { pendingExport: { targetBranch: branchId, jobId: templateId } }, result: { status: "completed", reply: waiting, filePending: true } });
  fetcher.mockResolvedValueOnce(json({ job: { status: "running" } }))
    .mockResolvedValueOnce(json({ job: { status: "completed", fileId: acceptanceId } }))
    .mockResolvedValueOnce(new Response(new Uint8Array([1, 2]), { headers: {
      "Content-Type": "application/pdf", "Content-Disposition": "attachment; filename=copy.pdf",
    } }));
  const waitingState = await conversationState(req, "conversation");
  expect(waitingState.messages[0]).not.toHaveProperty("pendingFileRequest");
  expect(waitingState.messages[0].filePending).toBe(true);
  const ready = await conversationState(req, "conversation");
  expect(ready.messages[0].files).toMatchObject([{ fileName: "copy.pdf" }]);
  expect(ready.messages[0].content).not.toContain("đang được tạo");
  expect(ready.lastReply?.reply).toBe("Tin nhắn sau");
  await conversationState(req, "conversation");
  expect(state.documents).toHaveBeenCalledOnce();
});

it.each(["customer", "estimate"])("clones a %s by customer name, then supplements the new document only", async kind => {
  const customer = kind === "customer", label = customer ? "báo giá" : "dự toán";
  const source = { _id: quoteId, quoteNumber: "BG-ORIGINAL", kind, status: "approved", customerName: "Anh A",
    customerEmail: "old@example.com", updatedAt: "2026-11-11T01:00:00.000Z",
    lines: [{ catalogItemId: productId, name: "Máy lọc", quantity: 3, unit: "bộ", unitPrice: 250000 }] };
  quotes.push(source);
  const original = fetcher.getMockImplementation() as (url: URL, init?: RequestInit) => Promise<Response>;
  fetcher.mockImplementation(async (url, init) => {
    const path = new URL(String(url)).pathname;
    if (path.endsWith("/quotes/" + quoteId) && new URL(String(url)).searchParams.get("clonePreview") === "1") {
      return json({ quote: source, cloneReview: { version: "price-v1", changes: [
        { name: "Máy lọc", oldPrice: 250000, price: 270000, currency: "VND" },
      ] } });
    }
    if (path.endsWith("/" + (customer ? "customer-quotes" : "quotes") + "/" + quoteId + "/clone")) {
      const body = JSON.parse(String(init?.body));
      expect(body.customerEmail).toBeUndefined();
      expect(body.deferExport).toBe(true);
      if (!customer) expect(body.priceVersion).toBe("price-v1");
      const quote = { ...source, _id: secondProductId, quoteNumber: "BG-COPY", clonedFromId: quoteId, status: "draft", customerEmail: "", customerName: body.customerName };
      quotes.push(quote);
      return json({ quote });
    }
    const params = new URL(String(url)).searchParams;
    if (customer && path.endsWith("/generated-export-files/latest") && params.get("sourceId") === secondProductId
      && params.get("kind") === "customer_quote") return json({ file: null, job: null });
    if (customer && path.endsWith(`/quotes/${secondProductId}/export/retry`) && init?.method === "POST"
      || !customer && path.endsWith(`/quotes/${secondProductId}/export`) && params.get("draft") === "1" && params.get("background") === "1") {
      return json({ jobId: templateId, status: "queued" });
    }
    if (path.endsWith(`/export-jobs/${templateId}`)) return json({ job: { status: "completed", fileId: acceptanceId } });
    if (path.endsWith(`/files/${acceptanceId}/download`)) {
      return new Response(new Uint8Array([1, 2, 3]), { headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": 'attachment; filename="BG-COPY.xlsx"',
      } });
    }
    if (path.endsWith("/quotes/" + secondProductId)) {
      if (init?.method === "PATCH") {
        const body = JSON.parse(String(init.body));
        Object.assign(quotes[1], body.customerInfo ?? body);
      }
      return json({ quote: quotes[1] });
    }
    return original(url, init);
  });
  interpreted(customer ? "customer-quote.clone" : "estimate.clone", { path_id: "Anh A", customerName: "Anh C", ...(!customer && { useCurrentPrices: true }) });
  const preview = await turn({ assistantScope: "quotation", text: "Nhân bản " + label + " của Anh A cho Anh C" + (customer ? "" : ", dùng đơn giá hiện hành") });
  expect(preview.status, preview.reply).toBe("confirmation");
  expect(JSON.stringify(preview.action)).toContain("Máy lọc");
  expect(JSON.stringify(preview.action)).toContain("270.000");
  expect(JSON.stringify(preview.action)).not.toMatch(/old@example|507f|price-v1/);
  expect(quotes).toHaveLength(1);
  const saved = await confirm(preview);
  expect(saved.status, saved.reply).toBe("completed");
  expect(saved.link).toContain(secondProductId);
  expect(saved.files).toMatchObject([{ fileName: "BG-COPY.xlsx", format: "xlsx", conversationId: "conversation" }]);
  expect(state.session.messages.at(-1).files).toEqual(saved.files);
  expect(state.documents).toHaveBeenCalledTimes(1);
  expect(saved.reply).toContain("File đã được tạo theo mẫu và đính kèm bên dưới.");
  expect(parseAssistantResultTable(saved.reply)?.rows[0].values["Khách hàng"]).toBe("Anh C");
  expect(saved.reply).toContain("Bạn có muốn bổ sung");
  interpreted("quote.update", { customerEmail: "new@example.com" });
  const next = await turn({ text: "Bổ sung email new@example.com" });
  expect(next.status, next.reply).toBe("confirmation");
  const updated = await confirm(next);
  expect(updated.files).toMatchObject([{ fileName: "BG-COPY.xlsx" }]);
  expect(quotes).toHaveLength(2);
  expect(quotes[0].customerEmail).toBe("old@example.com");
  expect(quotes[1].customerEmail).toBe("new@example.com");
});

it("revises customer details and line prices before creating exactly one quote", async () => {
  products.push({ _id: productId, sku: "ML01", name: "Máy lọc", unit: "cái", price: 250000, currency: "VND", active: true, updatedAt: "2026-11-11T01:00:00.000Z" });
  interpreted("customer-quote.create", { customerName: "An", templateId: "Mẫu chuẩn", items: JSON.stringify([{ catalogItemId: "ML01" }]) });
  const preview = await turn({ text: "Lập báo giá khách hàng An, máy lọc ML01, mẫu Mẫu chuẩn" });
  expect(preview.action).toMatchObject({ customerQuote: true, estimateLines: [{ name: "Máy lọc", unitPrice: 250000 }] });
  expect(preview.action.quotationFields.map(f => f.key)).toEqual(["customerName", "customerEmail", "customerPhone"]);
  const revised = await turn({ quotationRevision: { previewId: preview.action.id, changes: { customerName: "Bình", customerPhone: "0901234567" } } });
  expect(revised.status, revised.reply).toBe("confirmation");
  expect(revised.action.id).not.toBe(preview.action.id);
  const repriced = await turn({ estimateRevision: { previewId: revised.action.id, rows: [{ position: 0, quantity: 1, unitPrice: 123000, note: "Bếp" }] } });
  expect(repriced.status, repriced.reply).toBe("confirmation");
  expect(repriced.action.estimateLines[0].unitPrice).toBe(123000);
  expect(quotes).toHaveLength(0);
  const created = await confirm(repriced);
  expect(created.status, created.reply).toBe("completed");
  expect(quotes).toHaveLength(1);
  expect(quotes[0]).toMatchObject({ customerName: "Bình", customerPhone: "0901234567", items: [{ catalogItemId: productId, unitPrice: 123000, note: "Bếp" }] });
  expect(products[0].price).toBe(250000);
});

it("keeps a created quotation privately for an email supplement and preserves its existing product lines", async () => {
  products.push({ _id: productId, sku: "ML01", name: "Máy lọc", unit: "cái", price: 250000, currency: "VND", active: true, updatedAt: "2026-11-11T01:00:00.000Z" });
  interpreted("customer-quote.create", { customerName: "An", templateId: "Mẫu chuẩn", items: JSON.stringify([{ catalogItemId: "ML01" }]) });
  const preview = await turn({ text: "Lập báo giá khách hàng An, máy lọc ML01, mẫu Mẫu chuẩn" }); expect(preview.status).toBe("confirmation");
  expect(JSON.stringify(preview)).not.toMatch(/507f|__assistant/);
  const created = await confirm(preview); expect(created.status).toBe("completed"); expect(created.reply).toMatch(/Bạn có muốn bổ sung(?: [^?\n]+)? không\?/);
  interpreted("quote.update", { customerEmail: "an@example.com" });
  const update = await turn({ text: "Bổ sung email báo giá an@example.com" }); expect(update.status).toBe("confirmation");
  const saved = await confirm(update); expect(saved.status).toBe("completed");
  expect(quotes).toHaveLength(1); expect(quotes[0].customerEmail).toBe("an@example.com"); expect(quotes[0].items).toMatchObject([{ catalogItemId: productId, quantity: 1, unit: "cái" }]);
  expect(parseAssistantResultTable(saved.reply)?.rows[0].values["Email khách hàng"]).toBe("an@example.com");
  const rendered = renderToStaticMarkup(createElement(AssistantMessageContent, { content: saved.reply }));
  expect(rendered).toContain("<table"); expect(rendered).toContain("an@example.com");
});

it("retries a customer quote export on the saved quote after the user signs in again", async () => {
  products.push({ _id: productId, sku: "ML01", name: "Máy lọc", unit: "cái", price: 250000, currency: "VND", active: true, updatedAt: "2026-11-11T01:00:00.000Z" });
  const original = fetcher.getMockImplementation()! as (url: URL, init?: RequestInit) => Promise<Response>;
  fetcher.mockImplementation(async (url, init) => {
    const parsed = new URL(String(url));
    const path = parsed.pathname.replace("/api/v1/quotation", "");
    if (path === "/generated-export-files/latest") return new Response(JSON.stringify({ message: "Mã xác thực không hợp lệ hoặc đã hết hạn." }), { status: 401, headers: { "Content-Type": "application/json" } });
    if (path === `/export-jobs/${templateId}`) return json({ job: { status: "completed", fileId: acceptanceId } });
    if (path === `/files/${acceptanceId}/download`) return new Response(new Uint8Array([1, 2]), { headers: {
      "Content-Type": "application/pdf", "Content-Disposition": "attachment; filename=bao-gia.pdf",
    } });
    if (path === `/quotes/${quoteId}/export/retry` && init?.method === "POST") return new Response(JSON.stringify({ jobId: templateId, status: "queued" }), { status: 202, headers: { "Content-Type": "application/json" } });
    return original(url, init);
  });
  interpreted("customer-quote.create", {
    customerName: "An",
    templateId: "Mẫu chuẩn",
    items: JSON.stringify([{ catalogItemId: "ML01", quantity: 1 }]),
  });

  const preview = await turn({ text: "Lập báo giá khách hàng An, máy lọc ML01, mẫu Mẫu chuẩn" });
  expect(preview.status).toBe("confirmation");
  const created = await confirm(preview);

  expect(created.status).toBe("completed");
  expect(created.reply).toContain("Phiên đăng nhập đã hết hạn");
  expect(created.reply).toContain("thử tạo lại file báo giá này");
  expect(quotes).toHaveLength(1);
  expect(JSON.stringify({ reply: created.reply, action: created.action })).not.toContain(quoteId);
  expect(state.turns.at(-1)?.payload.__assistantQuotationFileRetryFollowUp).toEqual({
    actionId: "quotation.quote.export-retry",
    values: { path_id: quoteId, targetBranch: branchId },
  });

  interpreted("quote.export-retry", {});
  const retryPreview = await turn({ text: "Thử tạo lại file báo giá này" });
  expect(retryPreview.status, JSON.stringify(retryPreview)).toBe("confirmation");
  expect(JSON.stringify(retryPreview)).not.toContain(quoteId);
  const retried = await confirm(retryPreview);

  expect(retried.status).toBe("completed");
  expect(quotes).toHaveLength(1);
  expect(fetcher.mock.calls.filter(([url, init]) => new URL(String(url)).pathname.endsWith("/customer-quotes") && init?.method === "POST")).toHaveLength(1);
  expect(fetcher.mock.calls.filter(([url, init]) => new URL(String(url)).pathname === `/api/v1/quotation/quotes/${quoteId}/export/retry` && init?.method === "POST")).toHaveLength(1);
  expect(retried.files).toMatchObject([{ fileName: "bao-gia.pdf" }]);
  expect(JSON.stringify(retried)).not.toContain(quoteId);
});

it.each([false, true])("retries a failed contract file on the saved contract (legacy context: %s)", async legacy => {
  const original = fetcher.getMockImplementation() as (url: URL, init?: RequestInit) => Promise<Response>;
  quotes.push({ _id: quoteId, quoteNumber: "DT-03", kind: "estimate", status: "approved", customerName: "Hiệp", lines: [] });
  let fileAttempts = 0;
  fetcher.mockImplementation(async (url, init) => {
    const parsed = new URL(String(url));
    if (parsed.pathname.endsWith("/contracts") && init?.method === "POST") {
      const record = { ...JSON.parse(String(init.body)), _id: contractId, contractNumber: "HD-08AD2490", status: "draft" };
      contracts.push(record);
      return json({ contract: record });
    }
    if (parsed.pathname.endsWith(`/contracts/${contractId}/file`)) {
      expect(parsed.searchParams.get("background")).toBe("1");
      if (++fileAttempts === 1) return new Response("Lỗi mẫu", { status: 422 });
      return json({ jobId: templateId, status: "completed", fileId: acceptanceId });
    }
    if (parsed.pathname.endsWith(`/files/${acceptanceId}/download`)) {
      return new Response(new Uint8Array([1, 2]), { headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "Content-Disposition": "attachment; filename=HD-08AD2490.docx" } });
    }
    return original(url, init);
  });
  interpreted("contract.create", { quoteId, customerAddress: "Hà Nội", customerRepresentative: "Mu", scope: "Lắp đặt", projectName: "Nhà Hiệp", projectAddress: "Bắc Ninh", deliverables: "Biên bản", paymentTerms: "Một lần", deliveryTerms: "10 ngày", signingPlace: "Bắc Ninh", signedDate: "2026-12-11" });
  const preview = await turn({ assistantScope: "quotation", text: "Tạo hợp đồng từ dự toán DT-03" });
  expect(preview.status, preview.reply).toBe("confirmation");
  const revised = await turn({ assistantScope: "quotation", previewId: preview.action.id,
    text: "Đổi đại diện khách hàng thành Anh Hà, ngày ký sang 25/12/2026 và tiền cọc thành 1,5 triệu" });
  expect(revised.status, revised.reply).toBe("confirmation");
  const ambiguous = await turn({ previewId: revised.action.id, text: "Cho anh Minh ký thay nhé" });
  expect(ambiguous.reply).toContain("bên khách hàng hay bên bán");
  expect(ambiguous.action.id).toBe(revised.action.id);
  const signer = await turn({ previewId: ambiguous.action.id, text: "bên bán nhé" });
  expect(signer.status, signer.reply).toBe("confirmation");
  const address = await turn({ previewId: signer.action.id, text: "Đổi địa chỉ sang Huế, các mục khác giữ nguyên" });
  expect(address.reply).toContain("khách hàng, bên bán hay công trình");
  const site = await turn({ previewId: address.action.id, text: "địa chỉ công trình" });
  const moved = await turn({ previewId: site.action.id, text: "Dời lịch ký sang 28/12/2026 nhé" });
  expect(moved.status, moved.reply).toBe("confirmation");
  const deposit = await turn({ previewId: moved.action.id, text: "coc 2 trieu nhe" });
  expect(deposit.status, deposit.reply).toBe("confirmation");
  const finalPreview = await turn({ assistantScope: "quotation", previewId: deposit.action.id,
    text: "Sửa phạm vi công việc thành lắp camera và wifi, kiểm tra thiết bị" });
  expect(finalPreview.status, finalPreview.reply).toBe("confirmation");
  expect(contracts).toHaveLength(0);
  const created = await confirm(finalPreview);
  expect(created.status).toBe("completed");
  expect(contracts[0]).toMatchObject({ quoteId, projectAddress: "Huế", customerRepresentative: "Anh Hà", companyRepresentative: "anh Minh", depositAmount: 2000000,
    signedDate: "2026-12-28", scope: "lắp camera và wifi, kiểm tra thiết bị", projectName: "Nhà Hiệp" });
  expect(state.turns.at(-1)?.payload.__assistantQuotationFileRetryFollowUp?.values.path_id).toBe(contractId);
  if (legacy) {
    delete state.turns.at(-1).payload.__assistantQuotationFileRetryFollowUp;
    state.session.pending = { id: randomUUID(), actionId: "quotation.contract.export", provided: {}, intent: "tạo lại file đi",
      workflowVersion: 1, preview: { id: randomUUID(), title: "Xuất file hợp đồng", values: [] } };
    state.session.lastReply = { status: "collecting", reply: "Bạn chọn chứng từ cần xuất bên dưới nhé." };
  }
  let retry = await turn({ assistantScope: "quotation", text: "tạo lại file đi" });
  if (retry.status === "confirmation") retry = await confirm(retry);
  expect(retry.files, retry.reply).toMatchObject([{ fileName: "HD-08AD2490.docx" }]);
  expect(contracts).toHaveLength(1);
});

it("previews and confirms signing the contract just created even after a file export", async () => {
  contracts.push({ _id: contractId, contractNumber: "HD-08AD2490", signedDate: "2026-12-11", status: "draft" });
  state.turns.push({ actionId: "quotation.contract.create", payload: { targetBranch: branchId },
    result: { status: "completed", link: `/bao-gia?sub=chung-tu&view=hop-dong&id=${contractId}` } },
    { actionId: "quotation.contract.export", result: { status: "completed" } });
  const original = fetcher.getMockImplementation() as (url: URL, init?: RequestInit) => Promise<Response>;
  fetcher.mockImplementation(async (url, init) => {
    if (new URL(String(url)).pathname.endsWith(`/contracts/${contractId}/sign`) && init?.method === "POST") {
      expect(JSON.parse(String(init.body)).signedDate).toBe("2026-12-11");
      contracts[0].status = "signed";
      return json({ contract: contracts[0] });
    }
    return original(url, init);
  });
  const preview = await turn({ assistantScope: "quotation", text: "xác nhận ký hợp đồng vừa tạo" });
  expect(preview.status, preview.reply).toBe("confirmation");
  expect(contracts[0].status).toBe("draft");
  expect(state.session.pending.resolved.path_id).toBe(contractId);
  expect((await confirm(preview)).status).toBe("completed");
  expect(contracts[0].status).toBe("signed");
  expect(state.interpret).not.toHaveBeenCalled();
});

it("waits for a created budget plan file and attaches it to the assistant chat message", async () => {
  interpreted("budget.create", { description: "Cải tạo văn phòng", budget: 100000000 });
  const original = fetcher.getMockImplementation()! as (url: URL, init?: RequestInit) => Promise<Response>;
  fetcher.mockImplementation(async (url, init) => {
    const parsed = new URL(String(url));
    const path = parsed.pathname.replace("/api/v1/quotation", "");
    if (path === "/budget-plans/suggest" && init?.method === "POST") {
      return json({ id: quoteId, description: "Cải tạo văn phòng", budget: 100000000, total: 85000000, createdAt: "2026-11-11T01:00:00.000Z" });
    }
    if (path === `/budget-plans/${quoteId}/export` && parsed.searchParams.get("background") === "1") {
      return json({ jobId: templateId, status: "completed", fileId: acceptanceId });
    }
    if (path === `/files/${acceptanceId}/download`) {
      return new Response(new Uint8Array([1, 2, 3]), {
        headers: {
          "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "Content-Disposition": "attachment; filename*=UTF-8''phuong-an-ngan-sach.xlsx",
        },
      });
    }
    return original(url, init);
  });

  const preview = await turn({ text: "Tạo phương án dự toán ngân sách cải tạo văn phòng, 100 triệu" });
  expect(preview.status).toBe("confirmation");
  const created = await confirm(preview);

  expect(created.status, created.reply).toBe("completed");
  expect(created.files).toMatchObject([{ fileName: "phuong-an-ngan-sach.xlsx", format: "xlsx", conversationId: "conversation" }]);
  expect(state.documents).toHaveBeenCalledTimes(1);
  expect(state.documents.mock.calls[0][0].files[0].bytes).toEqual(Buffer.from([1, 2, 3]));
  expect(state.session.messages.at(-1).files).toEqual(created.files);
  expect(created.reply).toContain("File đã được tạo theo mẫu và đính kèm bên dưới.");
});

it("lets the user choose between manual product selection and AI product suggestions when creating a customer quotation", async () => {
  products.push({ _id: productId, sku: "ML01", name: "Máy lọc", unit: "cái", price: 250000, currency: "VND", active: true, updatedAt: "2026-11-11T01:00:00.000Z" });
  interpreted("customer-quote.create", { customerName: "Bình", templateId: "Mẫu chuẩn" });
  const modeStep = await turn({ text: "Lập báo giá khách hàng cho Bình, dùng Mẫu chuẩn" });
  expect(modeStep.status).toBe("collecting");
  expect(modeStep.reply).toContain("tự chọn sản phẩm từ bảng giá hay để AI gợi ý sản phẩm");
  expect(modeStep.referenceSelections).toEqual([
    {
      key: "customerQuoteMode",
      label: "Cách chọn sản phẩm báo giá",
      required: true,
      multiple: false,
      options: [
        { value: "manual", label: "Tự chọn sản phẩm từ bảng giá", aliases: ["tự chọn", "tự chọn sản phẩm", "chọn sản phẩm từ bảng giá", "sản phẩm từ bảng giá"] },
        { value: "ai", label: "Để AI gợi ý sản phẩm theo yêu cầu", aliases: ["AI gợi ý", "AI gợi ý sản phẩm", "để AI gợi ý", "gợi ý sản phẩm theo yêu cầu"] },
        { value: "file", label: "Gửi tệp để AI đọc sản phẩm", aliases: ["gửi file", "gửi tệp", "đọc file"] },
      ],
    },
  ]);
  const aiPromptStep = await turn({ referenceSelections: { customerQuoteMode: ["ai"] } });
  expect(aiPromptStep.status).toBe("collecting");
  expect(aiPromptStep.reply).toContain("nhập mô tả yêu cầu của khách hàng");
  expect(aiPromptStep.referenceSelections).toBeUndefined();
  interpreted("customer-quote.create", { customerName: "Bình", sourceRequirements: "Gia đình 4 người cần máy lọc nước và vòi inox phụ" });
  const preview = await turn({ text: "Gia đình 4 người cần máy lọc nước và vòi inox phụ" });
  expect(preview.status).toBe("confirmation");
  expect(preview.action?.values).toEqual(expect.arrayContaining([
    expect.objectContaining({ label: "Sản phẩm AI gợi ý", value: "ML01 — Máy lọc" }),
    expect.objectContaining({ label: "Chưa có trong bảng giá", value: "Vòi inox phụ" }),
  ]));
  const formattedPreviewValues = formatActionPreviewValues(preview.action!.values);
  const suggestedProductField = formattedPreviewValues.find(item => item.label === "Sản phẩm AI gợi ý");
  expect(suggestedProductField?.fullWidth).toBe(true);
  expect(suggestedProductField?.productTable).toEqual({
    hasSku: true,
    hasQuantity: false,
    rows: [{ number: 1, sku: "ML01", name: "Máy lọc" }],
  });
  const previewTableMarkup = renderToStaticMarkup(
    createElement(AssistantActionProductTable, {
      label: suggestedProductField!.label,
      table: suggestedProductField!.productTable!,
    }),
  );
  expect(previewTableMarkup).toContain("<table");
  expect(previewTableMarkup).toContain("Mã sản phẩm");
  expect(previewTableMarkup).toContain("Tên sản phẩm");
  expect(previewTableMarkup).toContain("ML01");
  expect(previewTableMarkup).toContain("Máy lọc");
  expect(JSON.stringify(preview)).not.toMatch(/507f|__assistant/);
  const created = await confirm(preview);
  expect(created.status).toBe("completed");
  expect(quotes).toHaveLength(1);
  expect(quotes[0]).toMatchObject({
    customerName: "Bình",
    sourceRequirements: "Gia đình 4 người cần máy lọc nước và vòi inox phụ",
    items: [{ catalogItemId: productId, unit: "cái", quantity: 1 }],
    missingProducts: ["Vòi inox phụ"],
  });
});

it.each([
  ["để tôi tự chọn sản phẩm", "manual"],
  ["Mình muốn để tôi tự chọn sản phẩm", "manual"],
  ["mình chọn phương án thứ nhất", "manual"],
  ["AI gợi ý sản phẩm giúp mình nhé", "ai"],
])("accepts a natural quotation-mode answer in the conversation: %s", async (answer, expectedMode) => {
  products.push({ _id: productId, sku: "ML01", name: "Máy lọc", unit: "cái", price: 250000, currency: "VND", active: true, updatedAt: "2026-11-11T01:00:00.000Z" });
  interpreted("customer-quote.create", { customerName: "Bình", templateId: "Mẫu chuẩn" });
  const modePrompt = await turn({ text: "Lập báo giá khách hàng cho Bình, dùng Mẫu chuẩn" });
  expect(modePrompt.referenceSelections?.map((group: any) => group.key)).toEqual(["customerQuoteMode"]);

  const answerReply = await turn({ text: answer });
  expect(answerReply.status).toBe("collecting");
  expect(state.session.pending.provided.__assistantQuotationMode).toBe(expectedMode);
  if (expectedMode === "manual") expect(answerReply.referenceSelections?.some((group: any) => group.key === "items")).toBe(true);
  else expect(answerReply.reply).toContain("nhập mô tả yêu cầu của khách hàng");
  expect(state.interpret).toHaveBeenCalledTimes(1);
});

it.each(["image", "document"])("creates a customer quote from information extracted from an attached %s", async kind => {
  products.push({ _id: productId, sku: "CAM01", name: "Camera DAHUA 2MP", unit: "cái", price: 650000, currency: "VND", active: true, updatedAt: "2026-11-11T01:00:00.000Z" });
  const fileName = kind === "image" ? "yeu-cau.png" : "yeu-cau.txt";
  const buffer = kind === "image"
    ? await sharp({ create: { width: 1, height: 1, channels: 3, background: "white" } }).png().toBuffer()
    : Buffer.from("Khách hàng: Nguyễn An\nĐiện thoại: 0901234567\nNội dung: Camera CAM01, số lượng 1", "utf8");
  state.provider.mockResolvedValueOnce({ text: JSON.stringify({ fields: {
    customerName: { value: "Nguyễn An", confidence: "high", evidence: "Khách hàng: Nguyễn An" },
    customerPhone: { value: "0901234567", confidence: "high", evidence: "Điện thoại: 0901234567" },
    sourceRequirements: { value: "Camera CAM01, số lượng 1", confidence: "high", evidence: "Nội dung: Camera CAM01, số lượng 1" },
  } }) });
  interpreted("customer-quote.create", {});

  const collecting = await turn({
    text: "Tạo báo giá khách hàng theo thông tin trong tệp đính kèm",
    moduleContext: "quotation",
    conversationUpload: { buffer, fileName },
  });
  expect(collecting.status, JSON.stringify(collecting)).toBe("collecting");
  expect(collecting.referenceSelections?.map((group: any) => group.key)).toContain("templateId");
  expect(state.provider).toHaveBeenCalledTimes(1);

  const original = fetcher.getMockImplementation()! as (url: URL, init?: RequestInit) => Promise<Response>;
  fetcher.mockImplementation(async (url, init) => {
    const path = new URL(String(url)).pathname;
    if (path.endsWith("/generated-export-files/latest")) return json({ file: { id: acceptanceId }, job: { status: "completed" } });
    if (path.endsWith(`/files/${acceptanceId}/download`)) {
      return new Response(new Uint8Array([1, 2, 3]), { headers: { "Content-Type": "application/pdf", "Content-Disposition": 'attachment; filename="bao-gia.pdf"' } });
    }
    return original(url, init);
  });

  const preview = await turn({ referenceSelections: { templateId: ["Mẫu chuẩn"] } });
  expect(preview.status, JSON.stringify(preview)).toBe("confirmation");
  expect(preview.action?.values).toEqual(expect.arrayContaining([
    expect.objectContaining({ label: "Tên khách hàng", value: "Nguyễn An" }),
    expect.objectContaining({ label: "Số điện thoại khách hàng", value: "0901234567" }),
    expect.objectContaining({ label: "Yêu cầu khách hàng (để AI gợi ý sản phẩm)", value: "Camera CAM01, số lượng 1" }),
  ]));
  const created = await confirm(preview);
  expect(created.status, JSON.stringify(created)).toBe("completed");
  expect(quotes).toHaveLength(1);
  expect(quotes[0]).toMatchObject({ customerName: "Nguyễn An", customerPhone: "0901234567", sourceRequirements: "Camera CAM01, số lượng 1" });
  expect(created.files).toMatchObject([{ fileName: "bao-gia.pdf", format: "pdf", conversationId: "conversation" }]);
  expect(parseAssistantResultTable(created.reply)?.rows[0].values).toMatchObject({ "Khách hàng": "Nguyễn An", "Điện thoại khách hàng": "0901234567" });
  expect(created.reply).toContain("File đã được tạo theo mẫu và đính kèm bên dưới.");
  expect(created.reply).toMatch(/Bạn có muốn bổ sung .* không\?/);
});

it("routes an explicit image quote request without waiting for AI intent classification", async () => {
  const buffer = await sharp({ create: { width: 1, height: 1, channels: 3, background: "white" } }).png().toBuffer();
  const originalLocalPort = req.socket.localPort;
  req.socket.localPort = undefined;
  vi.stubEnv("PORT", "4050");
  state.interpret.mockRejectedValueOnce(new AssistantInterpretationError(undefined, true));
  state.provider.mockResolvedValueOnce({ text: JSON.stringify({ fields: {
    customerName: { value: "Toàn", confidence: "high", evidence: "Khách hàng: Toàn" },
    sourceRequirements: { value: "Lắp camera DAHUA", confidence: "high", evidence: "Nội dung: Lắp camera DAHUA" },
  } }) });

  try {
    const reply = await turn({
      text: "Tạo báo giá theo yêu cầu trong ảnh cho anh Toàn",
      conversationUpload: { buffer, fileName: "nhucau.PNG" },
    });

    expect(reply.status, JSON.stringify(reply)).toBe("collecting");
    expect(state.session.pending.actionId).toBe("quotation.customer-quote.create");
    expect(state.session.pending.provided).toMatchObject({ customerName: "Toàn", sourceRequirements: "Lắp camera DAHUA" });
    expect(state.interpret).not.toHaveBeenCalled();
    const content = state.provider.mock.calls[0][0].messages.at(-1).content;
    expect(content.some((part: any) => part.type === "image_url")).toBe(true);
    expect(content[0].text).toContain("Tạo báo giá theo yêu cầu trong ảnh cho anh Toàn");
    expect(fetcher.mock.calls.length).toBeGreaterThan(0);
    expect(fetcher.mock.calls.every(([url]) => new URL(String(url)).port === "4050")).toBe(true);
  } finally {
    req.socket.localPort = originalLocalPort;
  }
});

it("routes an explicit spreadsheet quote request to extraction when intent classification is unavailable", async () => {
  const cameraSku = "WEB-44558355-205456284";
  const wifiSku = "WEB-90025761-224598614";
  products.push(
    { _id: productId, sku: cameraSku, name: "Bộ KIT Camera HiLook Hikvision IK-4042TH-MH/P", unit: "sản phẩm", price: 6500000, currency: "VND", active: true, updatedAt: "2026-11-11T01:00:00.000Z" },
    { _id: secondProductId, sku: wifiSku, name: "Bộ phát Wifi TP-LINK Archer AX53", unit: "sản phẩm", price: 1500000, currency: "VND", active: true, updatedAt: "2026-11-11T01:00:00.000Z" },
  );
  const worksheet = XLSX.utils.aoa_to_sheet([
    ["YÊU CẦU BÁO GIÁ"],
    ["Khách hàng", "Anh Toàn"],
    ["Công trình", "Nhà anh Toàn"],
    ["Địa chỉ", "Hà Nội"],
    ["Nhu cầu", "Hệ thống camera và Wi-Fi cho nhà 3 tầng"],
    ["Yêu cầu lập báo giá", "Dùng đúng SKU trong danh sách; không thêm sản phẩm ngoài danh sách."],
    [],
    ["STT", "Mã SKU", "Tên sản phẩm", "Quy cách đối chiếu", "Đơn vị", "Số lượng"],
    ["1", cameraSku, "Bộ KIT Camera HiLook Hikvision IK-4042TH-MH/P", "NVR 4 cổng PoE và 4 camera IP Dome 2MP", "sản phẩm", "1"],
    ["2", wifiSku, "Bộ phát Wifi TP-LINK Archer AX53", "Wi-Fi 6 AX3000; hỗ trợ OneMesh", "sản phẩm", "3"],
  ]);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, "Yêu cầu");
  const buffer = XLSX.write(workbook, { bookType: "xlsx", type: "buffer" }) as Buffer;
  state.interpret.mockRejectedValueOnce(new AssistantInterpretationError(undefined, true));
  state.provider.mockResolvedValueOnce({ text: JSON.stringify({ fields: {
    customerName: { value: "Anh Toàn", confidence: "high", evidence: "Khách hàng: Anh Toàn" },
    items: { value: [{ catalogItemId: cameraSku, unit: "sản phẩm", quantity: 1 }], confidence: "high", evidence: `1 ${cameraSku} Bộ KIT Camera HiLook Hikvision IK-4042TH-MH/P sản phẩm` },
  } }) });

  const reply = await turn({
    text: "Tạo báo giá theo file đính kèm",
    moduleContext: "quotation",
    conversationUpload: { buffer, fileName: "Yeu_cau_bao_gia_camera_wifi_Toan_v2.xlsx" },
  });

  expect(reply.status, JSON.stringify(reply)).toBe("collecting");
  expect(reply.referenceSelections?.map((group: any) => group.key)).toContain("templateId");
  expect(state.session.pending.actionId).toBe("quotation.customer-quote.create");
  expect(state.interpret).not.toHaveBeenCalled();
  expect(state.provider).toHaveBeenCalledTimes(1);

  const preview = await turn({ referenceSelections: { templateId: ["Mẫu chuẩn"] } });
  expect(preview.status, JSON.stringify(preview)).toBe("confirmation");
  const previewValues = JSON.stringify(preview.action?.values);
  expect(previewValues, previewValues).toContain("Bộ KIT Camera HiLook Hikvision IK-4042TH-MH/P");
  expect(previewValues, previewValues).toContain("Bộ phát Wifi TP-LINK Archer AX53");
  expect(fetcher.mock.calls.some(([url]) => String(url).includes("/customer-quotes/suggest"))).toBe(false);
});

it("does not append screen guidance when AI intent analysis times out", async () => {
  state.interpret.mockRejectedValueOnce(new AssistantInterpretationError(undefined, true));

  const reply = await turn({ text: "Tạo báo giá cho anh Long" });

  expect(reply.status).toBe("failed");
  expect(reply.reply).toContain("Dịch vụ AI phản hồi quá lâu");
  expect(reply.reply).not.toContain("tên màn hình đang thao tác");
  expect(reply.reply).not.toContain("Mở Báo giá");
  expect(fetcher).not.toHaveBeenCalled();
});

it("keeps the original quote request when the user resends only the image after being asked for it", async () => {
  const buffer = await sharp({ create: { width: 1, height: 1, channels: 3, background: "white" } }).png().toBuffer();
  state.interpret.mockResolvedValueOnce({
    actionId: null,
    values: {},
    intentType: "ambiguous",
    clarification: "Bạn gửi ảnh yêu cầu báo giá giúp mình nhé.",
  });
  const first = await turn({ text: "Tạo báo giá theo yêu cầu trong ảnh cho anh Toàn" });
  expect(first.status).toBe("collecting");

  state.interpret.mockResolvedValueOnce({ actionId: null, values: {}, intentType: "general_question" });
  state.provider.mockResolvedValueOnce({ text: JSON.stringify({ fields: {
    customerName: { value: "Toàn", confidence: "high", evidence: "Khách hàng: Toàn" },
    sourceRequirements: { value: "Lắp camera DAHUA", confidence: "high", evidence: "Nội dung: Lắp camera DAHUA" },
  } }) });
  const reply = await turn({
    text: "Đính kèm yeu-cau.png",
    conversationUpload: { buffer, fileName: "yeu-cau.png" },
  });

  expect(state.interpret).toHaveBeenCalledTimes(2);
  expect(state.provider).toHaveBeenCalledTimes(1);
  expect(reply.status, JSON.stringify(reply)).toBe("collecting");
  expect(state.session.pending.actionId).toBe("quotation.customer-quote.create");
  expect(state.session.pending.provided).toMatchObject({ customerName: "Toàn", sourceRequirements: "Lắp camera DAHUA" });
  const content = state.provider.mock.calls[0][0].messages.at(-1).content;
  expect(content[0].text).toContain("Tạo báo giá theo yêu cầu trong ảnh cho anh Toàn");
  expect(content.some((part: any) => part.type === "image_url")).toBe(true);
});

it("creates a customer quote from product rows in an attached CSV table", async () => {
  products.push({ _id: productId, sku: "CAM01", name: "Camera DAHUA 2MP", unit: "cái", price: 650000, currency: "VND", active: true, updatedAt: "2026-11-11T01:00:00.000Z" });
  interpreted("customer-quote.create", { customerName: "Nguyễn An" });

  const collecting = await turn({
    text: "Tạo báo giá khách hàng cho Nguyễn An từ danh sách sản phẩm trong tệp",
    moduleContext: "quotation",
    attachment: { fileName: "san-pham.csv", headers: ["Tên hoặc SKU sản phẩm"], rows: [{ "Tên hoặc SKU sản phẩm": "CAM01" }] },
  });
  expect(collecting.status, JSON.stringify(collecting)).toBe("collecting");
  expect(collecting.referenceSelections?.map((group: any) => group.key)).toContain("templateId");

  const preview = await turn({ referenceSelections: { templateId: ["Mẫu chuẩn"] } });
  expect(preview.status, JSON.stringify(preview)).toBe("confirmation");
  expect(preview.action?.values).toEqual(expect.arrayContaining([
    expect.objectContaining({ label: "Dữ liệu từ tệp", value: "Bạn kiểm tra nội dung đã đọc từ tệp trước khi xác nhận nhé." }),
    expect.objectContaining({ label: "Sản phẩm khách hàng cần báo giá", value: expect.stringContaining("CAM01 — Camera DAHUA 2MP") }),
  ]));

  const original = fetcher.getMockImplementation()! as (url: URL, init?: RequestInit) => Promise<Response>;
  fetcher.mockImplementation(async (url, init) => {
    const path = new URL(String(url)).pathname;
    if (path.endsWith("/generated-export-files/latest")) return json({ file: { id: acceptanceId }, job: { status: "completed" } });
    if (path.endsWith(`/files/${acceptanceId}/download`)) {
      return new Response(new Uint8Array([1, 2, 3]), { headers: { "Content-Type": "application/pdf", "Content-Disposition": 'attachment; filename="bao-gia.pdf"' } });
    }
    return original(url, init);
  });
  const created = await confirm(preview);
  expect(created.status, JSON.stringify(created)).toBe("completed");
  expect(quotes).toHaveLength(1);
  expect(quotes[0]).toMatchObject({ items: [{ catalogItemId: productId, unit: "cái", quantity: 1 }] });
  expect(created.files).toMatchObject([{ fileName: "bao-gia.pdf", format: "pdf", conversationId: "conversation" }]);
});

it.each([
  ["tạo báo giá cho a nguyễn văn hiệp giúp tôi. yêu cầu là xây dựng hế thống camera và wifi cho că nhà 3 tầng", "a nguyễn văn hiệp", "xây dựng hế thống camera và wifi cho că nhà 3 tầng"],
  ["lap bao gia cho chi Ha, nhu cau: lap camera cho nha 2 tang", "chi Ha", "lap camera cho nha 2 tang"],
])("uses the recipient and the project brief from the initial quote request: %s", async (text, customerName, sourceRequirements) => {
  interpreted("customer-quote.create", { sourceRequirements: text });
  const reply = await turn({ text, moduleContext: "quotation", assistantScope: "quotation" });
  expect(state.session.pending.provided).toMatchObject({ customerName, sourceRequirements });
  expect(reply.reply).not.toMatch(/tên khách hàng/i);
  expect(reply.referenceSelections?.some(group => group.key === "templateId")).toBe(true);
});

it("keeps collecting a customer name by label while the quotation template is still missing", async () => {
  const requirement = "xây dựng 1 hệ thống camera, wifi cho 1 căn nhà 3 tầng";
  state.interpret.mockResolvedValueOnce({
    actionId: "quotation.customer-quote.create",
    values: { sourceRequirements: requirement },
    intentType: "workflow",
    newRequest: true,
  });

  const first = await turn({ text: requirement, moduleContext: "quotation" });
  expect(first.status).toBe("collecting");
  expect(state.session.pending.actionId).toBe("quotation.customer-quote.create");
  expect(state.session.pending.provided.sourceRequirements).toBe(requirement);
  state.session.lastReply = { ...state.session.lastReply, status: "failed", reply: "Mình chưa kết nối được Codex runner." };

  const afterName = await turn({ text: "tên khách là a Mo", moduleContext: "quotation" });
  expect(afterName.status).toBe("collecting");
  expect(afterName.reply).toContain("mẫu báo giá");
  expect(state.session.pending.actionId).toBe("quotation.customer-quote.create");
  expect(state.session.pending.provided).toMatchObject({ customerName: "a Mo", sourceRequirements: requirement });
  expect(state.interpret).toHaveBeenCalledTimes(1);
  expect(fetcher.mock.calls.some(([url, init]) => new URL(String(url)).pathname.endsWith("/customer-quotes") && init?.method === "POST")).toBe(false);
});

it("shows the price-book product selector after the user chooses manual product selection", async () => {
  products.push(
    { _id: productId, sku: "ML01", name: "Máy lọc", unit: "cái", price: 250000, currency: "VND", active: true, updatedAt: "2026-11-11T01:00:00.000Z" },
    { _id: "507f1f77bcf86cd799439099", sku: "ML99", name: "Máy lọc cũ", unit: "cái", price: 150000, currency: "VND", active: false, updatedAt: "2026-11-11T01:00:00.000Z" },
  );
  interpreted("customer-quote.create", { customerName: "Chi", templateId: "Mẫu chuẩn" });
  const modeStep = await turn({ text: "Lập báo giá khách hàng cho Chi, dùng Mẫu chuẩn" });
  expect(modeStep.referenceSelections?.some((group: any) => group.key === "customerQuoteMode")).toBe(true);
  const manualStep = await turn({ referenceSelections: { customerQuoteMode: ["manual"] } });
  expect(manualStep.status).toBe("collecting");
  expect(manualStep.reply).toContain("chọn một hoặc nhiều sản phẩm từ bảng giá bên dưới");
  const itemSelection = manualStep.referenceSelections?.find((group: any) => group.key === "items");
  expect(itemSelection).toMatchObject({
    hideProductQuantity: true,
    key: "items",
    required: true,
    multiple: true,
    options: [{ value: "ML01 · Máy lọc", label: "ML01 · Máy lọc" }],
  });
  const value = itemSelection!.options[0].value;
  const preview = await turn({ referenceSelections: { items: [value] }, quotationProducts: [{ value, quantity: 4, note: "Giao chiều" }] });
  expect(JSON.stringify(preview.action)).toContain("Giao chiều");
  expect(preview.status).toBe("confirmation");
  const created = await confirm(preview);
  expect(created.status).toBe("completed");
  expect(quotes).toHaveLength(1);
  expect(quotes[0]).toMatchObject({ customerName: "Chi", items: [{ catalogItemId: productId, unit: "cái", quantity: 4, note: "Giao chiều" }] });
});

it("accepts natural language answers for pending choices and keeps unanswered choices pending", async () => {
  products.push({ _id: productId, sku: "ML01", name: "Máy lọc", unit: "cái", price: 250000, currency: "VND", active: true, updatedAt: "2026-11-11T01:00:00.000Z" });
  interpreted("customer-quote.create", {});
  const startStep = await turn({ text: "tạo báo giá mới" });
  expect(startStep.referenceSelections?.map((group: any) => group.key)).toEqual(["templateId", "customerQuoteMode"]);

  const modeStep = await turn({ text: "Tôi muốn chọn sản phẩm từ bảng giá" });
  expect(modeStep.status).toBe("collecting");
  expect(state.session.pending.provided.__assistantQuotationMode).toBe("manual");
  expect(modeStep.referenceSelections?.map((group: any) => group.key)).toContain("templateId");
  expect(state.interpret).toHaveBeenCalledTimes(1);

  const productStep = await turn({ text: "Mẫu chuẩn" });
  expect(productStep.status).toBe("collecting");
  expect(productStep.referenceSelections?.some((group: any) => group.key === "items")).toBe(true);

  const afterProduct = await turn({ text: "Máy lọc" });
  expect(afterProduct.status).toBe("collecting");
  expect(JSON.parse(state.session.pending.provided.items)).toHaveLength(1);
  expect(state.interpret).toHaveBeenCalledTimes(1);
});

it("asks again when a natural language choice matches multiple options", async () => {
  interpreted("customer-quote.create", {});
  const startStep = await turn({ text: "tạo báo giá mới" });
  const clarify = await turn({ text: "chọn sản phẩm" });

  expect(clarify.status).toBe("collecting");
  expect(clarify.reply).toContain("chưa xác định được lựa chọn");
  expect(clarify.referenceSelections).toEqual(startStep.referenceSelections);
  expect(state.session.pending.provided.__assistantQuotationMode).toBeUndefined();
  expect(state.interpret).toHaveBeenCalledTimes(1);
});

it("keeps the same quotation choices through an unrelated question and answers the next in-scope question", async () => {
  const ask = (text: string) => turn({ assistantScope: "quotation", text });
  interpreted("customer-quote.create", {});
  const start = await ask("lập báo giá mới");
  const draft = structuredClone(state.session.pending);
  fetcher.mockClear();
  state.provider.mockResolvedValueOnce({ text: JSON.stringify({ withinQuotation: false, answer: "Nội dung ngoài phân hệ" }) });
  const outside = await ask("Giải thích cái này giúp tôi");
  expect(outside.reply).toBe("Mình chỉ hỗ trợ các nghiệp vụ trong phân hệ Báo giá.");
  expect(outside.referenceSelections).toEqual(start.referenceSelections);
  expect(state.session.pending).toEqual(draft);
  state.provider.mockResolvedValueOnce({ text: JSON.stringify({ withinQuotation: true, answer: "Bạn tự chọn sản phẩm trong bảng giá." }) });
  const inside = await ask("Tự chọn sản phẩm là gì?");
  expect(inside.reply).toContain("Bạn tự chọn sản phẩm trong bảng giá.");
  expect(inside.referenceSelections).toEqual(start.referenceSelections);
  expect(fetcher).not.toHaveBeenCalled();
});

it.each(["general_question", "ambiguous", "unsupported"] as const)("keeps a pending choice after an unclear %s reply", async intentType => {
  interpreted("customer-quote.create", {});
  const startStep = await turn({ text: "tạo báo giá mới" });
  state.interpret.mockResolvedValueOnce({ actionId: null, values: {}, intentType,
    ...(intentType === "ambiguous" ? { clarification: "Mình chưa hiểu phần bạn đang hỏi." } : {}) });

  const question = await turn({ text: "Mình chưa rõ phải chọn cái nào?" });

  expect(question.status, JSON.stringify(question)).toBe("collecting");
  expect(state.session.pending.provided.__assistantQuotationMode).toBeUndefined();
  expect(question.referenceSelections).toEqual(startStep.referenceSelections);
  expect(state.interpret).toHaveBeenCalledTimes(2);
  expect(startStep.referenceSelections?.map((group: any) => group.key)).toContain("customerQuoteMode");
});

it.each([
  "Giải thích cái này giúp tôi",
  "Là sao",
  "Giải tích cái này giúp tôi",
  "Tôi chưa hiểu các lựa chọn này",
  "Tự chọn sản phẩm là gì?",
])("explains pending quotation choices from their visible labels: %s", async questionText => {
  interpreted("customer-quote.create", {});
  const startStep = await turn({ text: "tạo báo giá mới" });
  state.provider.mockResolvedValueOnce({ text: "Tự chọn: bạn tự chọn sản phẩm trong bảng giá. AI gợi ý: bạn mô tả nhu cầu để nhận gợi ý." });

  const explanation = await turn({ text: questionText });

  expect(explanation.status).toBe("collecting");
  expect(explanation.reply).toContain("bạn tự chọn sản phẩm");
  expect(explanation.reply).toContain("chọn phương án bên dưới khi sẵn sàng");
  expect(explanation.referenceSelections).toEqual(startStep.referenceSelections);
  expect(state.session.pending.provided.__assistantQuotationMode).toBeUndefined();
  expect(state.interpret).toHaveBeenCalledTimes(1);
  const request = state.provider.mock.calls.at(-1)?.[0];
  expect(request.messages[0].content).toContain("Không chọn thay người dùng");
  const context = JSON.parse(request.messages[1].content);
  expect(context.pendingChoiceContext).toContainEqual(expect.objectContaining({
    label: "Cách chọn sản phẩm báo giá",
    options: ["Tự chọn sản phẩm từ bảng giá", "Để AI gợi ý sản phẩm theo yêu cầu", "Gửi tệp để AI đọc sản phẩm"],
  }));
  expect(JSON.stringify(context.pendingChoiceContext)).not.toContain("manual");
  expect(quotes).toHaveLength(0);

  const selected = await turn({ text: "để tôi tự chọn sản phẩm" });
  expect(selected.status).toBe("collecting");
  expect(state.session.pending.provided.__assistantQuotationMode).toBe("manual");
  expect(quotes).toHaveLength(0);
});

it("captures the customer name and manual choice from the user's mixed quotation reply", async () => {
  products.push({ _id: productId, sku: "CAM01", name: "Camera DAHUA 2MP", unit: "cái", price: 650000, currency: "VND", active: true, updatedAt: "2026-11-11T01:00:00.000Z" });
  interpreted("customer-quote.create", {});
  const start = await turn({ text: "tạo báo giá" });
  expect(start.referenceSelections?.map((group: any) => group.key)).toEqual(["templateId", "customerQuoteMode"]);

  const reply = await turn({ text: "tên khách là a Mai, sản phẩm thì tôi sẽ tự chọn" });

  expect(reply.status).toBe("collecting");
  expect(state.session.pending.provided.customerName).toBe("a Mai");
  expect(state.session.pending.provided.__assistantQuotationMode).toBe("manual");
  expect(state.session.pending.provided.sourceRequirements).toBeUndefined();
  expect(state.session.pending.provided.__assistantQuotationSuggested).toBeUndefined();
  expect(reply.referenceSelections?.some((group: any) => group.key === "items")).toBe(true);
  expect(reply.reply).not.toContain("AI chưa tìm thấy sản phẩm phù hợp");
  expect(state.interpret).toHaveBeenCalledTimes(1);
});

it("combines natural language choices with explicitly labeled information in the same reply", async () => {
  products.push({ _id: productId, sku: "ML01", name: "Máy lọc", unit: "cái", price: 250000, currency: "VND", active: true, updatedAt: "2026-11-11T01:00:00.000Z" });
  interpreted("customer-quote.create", {});
  await turn({ text: "tạo báo giá mới" });
  const reply = await turn({ text: "Mẫu chuẩn, tên khách hàng: Chi, để tôi tự chọn sản phẩm" });

  expect(reply.status).toBe("collecting");
  expect(state.session.pending.provided).toMatchObject({
    customerName: "Chi",
    templateId: "Mẫu chuẩn",
    __assistantQuotationMode: "manual",
  });
  expect(reply.referenceSelections?.some((group: any) => group.key === "items")).toBe(true);
  expect(state.interpret).toHaveBeenCalledTimes(1);
});

it("handles a bare 'tạo báo giá mới' flow when the user selects template + AI mode and then replies with customer name and requirement together or separately", async () => {
  products.push({ _id: productId, sku: "CAM01", name: "Camera DAHUA 2MP", unit: "cái", price: 650000, currency: "VND", active: true, updatedAt: "2026-11-11T01:00:00.000Z" });
  interpreted("customer-quote.create", {});
  const startStep = await turn({ text: "tạo báo giá mới" });
  expect(startStep.status).toBe("collecting");
  expect(startStep.reply).toMatch(/tên khách hàng/iu);
  expect(startStep.referenceSelections?.map((group: any) => group.key)).toEqual(["templateId", "customerQuoteMode"]);

  const selectedModeStep = await turn({
    referenceSelections: {
      templateId: ["Mẫu chuẩn"],
      customerQuoteMode: ["ai"],
    },
  });
  expect(selectedModeStep.status).toBe("collecting");
  expect(selectedModeStep.reply).toMatch(/tên khách hàng/iu);
  expect(selectedModeStep.reply).toContain("nhập mô tả yêu cầu của khách hàng");

  interpreted("customer-quote.create", { customerName: "Hiệp", sourceRequirements: "lắp đặt camera cho căn nhà 2 tầng 40m" });
  const preview = await turn({ text: 'khách tên Hiệp yêu cầu là "lắp đặt camera cho căn nhà 2 tầng 40m"' });
  expect(preview.status).toBe("confirmation");
  expect(preview.action?.values).toEqual(expect.arrayContaining([
    expect.objectContaining({ label: "Tên khách hàng", value: "Hiệp" }),
    expect.objectContaining({ label: "Yêu cầu khách hàng (để AI gợi ý sản phẩm)", value: "lắp đặt camera cho căn nhà 2 tầng 40m" }),
    expect.objectContaining({ label: "Sản phẩm AI gợi ý", value: "CAM01 — Camera DAHUA 2MP" }),
  ]));
  const created = await confirm(preview);
  expect(created.status).toBe("completed");
  expect(quotes).toHaveLength(1);
  expect(quotes[0]).toMatchObject({
    customerName: "Hiệp",
    sourceRequirements: "lắp đặt camera cho căn nhà 2 tầng 40m",
    items: [{ catalogItemId: productId, unit: "cái", quantity: 1, catalogUpdatedAt: "2026-11-11T01:00:00.000Z" }],
  });
});

it("does not mistake a customer-name-only reply for the AI requirement when both customerName and sourceRequirements were missing", async () => {
  products.push({ _id: productId, sku: "CAM01", name: "Camera DAHUA 2MP", unit: "cái", price: 650000, currency: "VND", active: true, updatedAt: "2026-11-11T01:00:00.000Z" });
  interpreted("customer-quote.create", {});
  await turn({ text: "tạo báo giá mới" });
  await turn({
    referenceSelections: {
      templateId: ["Mẫu chuẩn"],
      customerQuoteMode: ["ai"],
    },
  });
  interpreted("customer-quote.create", { customerName: "Vương" });
  const afterNameOnly = await turn({ text: "Vương" });
  expect(afterNameOnly.status).toBe("collecting");
  expect(afterNameOnly.reply).toContain("nhập mô tả yêu cầu của khách hàng");
  expect(fetcher.mock.calls.filter(([url]) => String(url).endsWith("/customer-quotes/suggest"))).toHaveLength(0);

  interpreted("customer-quote.create", { sourceRequirements: "lắp đặt camera và wifi cho 1 tòa nhà 5 tầng diện tích sàn 50m2" });
  const preview = await turn({ text: "lắp đặt camera và wifi cho 1 tòa nhà 5 tầng diện tích sàn 50m2" });
  expect(preview.status).toBe("confirmation");
  expect(preview.action?.values).toEqual(expect.arrayContaining([
    expect.objectContaining({ label: "Tên khách hàng", value: "Vương" }),
    expect.objectContaining({ label: "Yêu cầu khách hàng (để AI gợi ý sản phẩm)", value: "lắp đặt camera và wifi cho 1 tòa nhà 5 tầng diện tích sàn 50m2" }),
  ]));
});

it("answers a quotation question without requiring a module keyword", async () => {
  state.interpret.mockResolvedValueOnce({ actionId: null, values: {}, intentType: "general_question" });
  state.provider.mockResolvedValueOnce({ text: JSON.stringify({ withinQuotation: true, answer: "Thời hạn hiệu lực là khoảng thời gian khách có thể chấp nhận mức giá đã gửi." }) });
  const reply = await turn({ assistantScope: "quotation", text: "Thời hạn hiệu lực nghĩa là gì?" });
  expect(reply.status).toBe("completed");
  expect(reply.reply).toContain("khách có thể chấp nhận");
  state.interpret.mockResolvedValueOnce({ actionId: null, values: {}, intentType: "general_question" });
  state.provider.mockResolvedValueOnce({ text: JSON.stringify({ withinQuotation: true, answer: "Khi hết thời hạn đó, bạn có thể lập lại báo giá." }) });
  const followUp = await turn({ assistantScope: "quotation", text: "Hết hạn thì sao?" });
  expect(followUp.reply).toContain("lập lại báo giá");
  expect(state.provider.mock.calls.at(-1)![0].messages).toEqual(expect.arrayContaining([
    expect.objectContaining({ role: "assistant", content: expect.stringContaining("khách có thể chấp nhận") }),
  ]));
  expect(fetcher).not.toHaveBeenCalled();
});

it.each([true, false])("deletes only the selected quotation after confirmation: %s", async confirmed => {
  const target = { _id: quoteId, quoteNumber: "BG-2026-00001", kind: "customer", status: "draft", customerName: "An", updatedAt: "2026-11-11T01:00:00.000Z" };
  const other = { ...target, _id: secondProductId, quoteNumber: "BG-2026-00002" };
  quotes.push(target, other);
  interpreted("quote.delete", { path_id: target.quoteNumber });
  const preview = await turn({ assistantScope: "quotation", text: "Xóa báo giá BG-2026-00001" });
  expect(preview.status).toBe("confirmation");
  expect(quotes).toEqual([target, other]);
  const result = await turn({ assistantScope: "quotation", decision: { id: preview.action!.id, confirmed } });
  expect(result.status).toBe(confirmed ? "completed" : "cancelled");
  expect(quotes).toEqual(confirmed ? [other] : [target, other]);
  expect(fetcher.mock.calls.filter(([, init]) => init?.method === "DELETE")).toHaveLength(confirmed ? 1 : 0);
});

it("accepts manual product selection and a delegated quote template together without another AI turn", async () => {
  products.push({ _id: productId, sku: "ML01", name: "Máy lọc", unit: "cái", price: 250000, currency: "VND", active: true });
  interpreted("customer-quote.create", { customerName: "Bình" });
  await turn({ assistantScope: "quotation", text: "Tạo báo giá cho Bình" });
  const reply = await turn({ assistantScope: "quotation", text: "tôi sẽ tự chọn sản phẩm. còn mẫu báo giá thì chọn bất kì" });
  expect(reply.status).toBe("collecting");
  expect(reply.referenceSelections?.map(group => group.key)).toContain("items");
  expect(state.session.pending.provided).toMatchObject({ __assistantQuotationMode: "manual", templateId: "Mẫu chuẩn" });
  expect(state.interpret).toHaveBeenCalledTimes(1);
  expect(quotes).toHaveLength(0);
});

it.each(["contract", "acceptance"])("confirms changes to the correct %s without overwriting the linked document", async kind => {
  const isAcceptance = kind === "acceptance";
  contracts.push({ _id: contractId, contractNumber: "HD-01", status: isAcceptance ? "signed" : "draft", customerName: "An",
    customerAddress: "Huế", customerRepresentative: "Anh An", companyName: "Nhà máy", projectName: "Công trình A",
    projectAddress: "Hà Nội", updatedAt: "2026-11-11T01:00:00.000Z" });
  acceptances.push({ _id: acceptanceId, acceptanceNumber: "NT-01", contractId, contractNumber: "HD-01", status: "draft", updatedAt: "2026-11-11T02:00:00.000Z" });
  const number = isAcceptance ? "NT-01" : "HD-01";
  interpreted(kind + ".update", { path_id: number, customerName: "Bình", companyPhone: "0987654321" });
  const preview = await turn({ text: "Sửa tên khách thành Bình và điện thoại bên B 0987654321 trong " + number });
  expect(preview.status, preview.reply).toBe("confirmation");
  expect(JSON.stringify(preview.action)).not.toContain(contractId);
  expect(contracts[0].customerName).toBe("An");
  const revised = await turn({ quotationRevision: { previewId: preview.action.id, changes: { companyPhone: "0987654322" } } });
  expect(revised.status, revised.reply).toBe("confirmation");
  const saved = await confirm(revised);
  expect(saved.status, saved.reply).toBe("completed");
  expect(parseAssistantResultTable(saved.reply)?.rows[0].values["Khách hàng"]).toBe("Bình");
  expect(isAcceptance ? acceptances[0].documentInfo : contracts[0]).toMatchObject({
    customerName: "Bình", companyPhone: "0987654322", projectAddress: "Hà Nội", customerAddress: "Huế",
  });
  if (isAcceptance) expect(contracts[0].customerName).toBe("An");
});

it.each(["customer", "estimate"])("edits a product on the %s snapshot without changing catalog prices", async kind => {
  const customer = kind === "customer";
  const number = customer ? "BG-01" : "DT-01";
  quotes.push({ _id: quoteId, quoteNumber: number, kind, status: customer ? "draft" : "needs_info", customerName: "An",
    lines: [{ catalogItemId: productId, quantity: 2, name: "Máy lọc", priceUnavailable: true, unit: "cái" },
      { catalogItemId: secondProductId, quantity: 3, name: "Van", unit: "bộ" }], updatedAt: "2026-11-11T01:00:00.000Z" });
  interpreted("quote.update", { path_id: number, productEdits: JSON.stringify([{ product: "Máy lọc", unitPrice: 300000, unit: "bộ" }]) });
  const preview = await turn({ text: "Sửa đơn giá Máy lọc trong " + number + " thành 300000, đơn vị bộ" });
  expect(preview.status, preview.reply).toBe("confirmation");
  expect(JSON.stringify(preview.action)).not.toContain(productId);
  const saved = await confirm(preview);
  expect(saved.status, saved.reply).toBe("completed");
  const fields = { unitPrice: 300000, unit: "bộ" };
  if (customer) expect(quotes[0].customerProduct).toEqual({ index: 0, catalogItemId: productId, fields });
  else expect(quotes[0]).toMatchObject({ editProducts: true, items: [{ quantity: 2, product: fields }, { quantity: 3, catalogItemId: secondProductId }] });
  expect(fetcher.mock.calls.filter(([, init]) => init?.method === "PATCH")).toHaveLength(1);
});

it("removes only a selected estimate line and keeps the file products and external items", async () => {
  quotes.push({ _id: quoteId, quoteNumber: "DT-01", kind: "estimate", status: "draft", customerName: "An",
    lines: [{ catalogItemId: productId, name: "Van", quantity: 2 }, { catalogItemId: secondProductId, name: "Máy", quantity: 3 },
      { catalogItemId: "supplemental:1", source: "supplemental", name: "Công lắp", quantity: 1, unitPrice: 50000 }], updatedAt: "2026-11-11T01:00:00.000Z" });
  interpreted("quote.update", { path_id: "DT-01", removeProduct: "dòng 1" });
  const preview = await turn({ text: "Xóa dòng 1 trong dự toán DT-01" });
  expect(preview.status, preview.reply).toBe("confirmation");
  expect((await confirm(preview)).status).toBe("completed");
  expect(quotes[0].items).toEqual([{ catalogItemId: secondProductId, quantity: 3 }]);
  expect(quotes[0].supplementalProducts).toBeUndefined();
  expect(fetcher.mock.calls.some(([, init]) => init?.method === "DELETE")).toBe(false);
});

it.each(["customer", "estimate"])("picks additional products for an existing %s and confirms the same record", async kind => {
  const customer = kind === "customer";
  const number = customer ? "BG-01" : "DT-01";
  quotes.push({ _id: quoteId, quoteNumber: number, kind, status: "draft", customerName: "An",
    lines: [{ catalogItemId: secondProductId, quantity: 3, name: "Van", unit: "bộ" }], updatedAt: "2026-11-11T01:00:00.000Z" });
  products.push({ _id: productId, sku: "ML01", name: "Máy lọc", unit: "cái", price: 250000, currency: "VND", active: true, updatedAt: "2026-11-11T01:00:00.000Z" });
  interpreted("quote.update", { path_id: number });
  const picker = await turn({ text: "Thêm sản phẩm vào " + number });
  expect(picker.status, picker.reply).toBe("collecting");
  const group = picker.referenceSelections?.find(group => group.key === "additions");
  expect(group, picker.reply).toMatchObject({ hideProductQuantity: customer, quotationProducts: true });
  const value = group!.options[0].value;
  const preview = await turn({ referenceSelections: { additions: [value] }, quotationProducts: [{ value, quantity: customer ? 1 : 3, note: "Bếp" }] });
  expect(preview.status, preview.reply).toBe("confirmation");
  expect(JSON.stringify(preview.action)).toContain("Bếp");
  expect((await confirm(preview)).status).toBe("completed");
  expect(quotes).toHaveLength(1);
  const added = customer ? quotes[0].customerProduct.additions[0] : quotes[0].items[1];
  expect(added).toMatchObject({ catalogItemId: productId, catalogUpdatedAt: products[0].updatedAt });
  if (customer) { expect(added.quantity).toBeUndefined(); expect(added.note).toBe("Bếp"); }
  else expect(added).toMatchObject({ quantity: 3, product: { note: "Bếp" } });
});

it.each(["Chuyển DT-01 về nháp rồi sửa giá dòng 1 thành 250000", "dua DT-01 ve nhap, sau do sua gia dong 1 thanh 250000"])("requires a fresh confirmation on the revised estimate: %s", async text => {
  quotes.push({ _id: quoteId, quoteNumber: "DT-01", kind: "estimate", status: "approved", customerName: "An",
    updatedAt: "2026-11-11T01:00:00.000Z", lines: [{ name: "Van", catalogItemId: productId, unitPrice: 100, quantity: 1 }] });
  const original = fetcher.getMockImplementation()! as (url: URL, init?: RequestInit) => Promise<Response>;
  fetcher.mockImplementation(async (url, init) => {
    if (!new URL(String(url)).pathname.endsWith("/return-to-draft")) return original(url, init);
    Object.assign(quotes[0], { status: "draft", updatedAt: "2026-11-11T01:01:00.000Z" });
    return json({ quote: quotes[0] });
  });
  interpreted("quote.return-to-draft", { path_id: "DT-01" });
  interpreted("quote.update", { productEdits: JSON.stringify([{ product: "dong 1", unitPrice: 250000 }]) });
  const first = await turn({ assistantScope: "quotation", text });
  expect(first.status, first.reply).toBe("confirmation");
  expect(state.interpret.mock.calls[0][0]).not.toContain("250000");
  expect(quotes[0].status).toBe("approved");
  const second = await turn({ assistantScope: "quotation", decision: { id: first.action!.id, confirmed: true } });
  expect(second.status, second.reply).toBe("confirmation");
  expect(second.action!.id).not.toBe(first.action!.id);
  expect(quotes[0].status).toBe("draft");
  expect(quotes[0].items).toBeUndefined();
  const result = await turn({ assistantScope: "quotation", decision: { id: second.action!.id, confirmed: true } });
  expect(result.status, result.reply).toBe("completed");
  expect(quotes[0].items[0].product.unitPrice).toBe(250000);
  expect(new Headers(fetcher.mock.calls.find(([, init]) => init?.method === "PATCH")![1]?.headers).get("If-Unmodified-Since")).toBe("2026-11-11T01:01:00.000Z");
  expect(state.session.remainingRequests).toEqual([]);
});

it.each([true, false])("keeps distinct document targets and stops when the first edit is declined (%s)", async proceed => {
  quotes.push({ _id: quoteId, quoteNumber: "BG-01", kind: "customer", status: "draft", customerName: "An",
    updatedAt: "2026-11-11T01:00:00.000Z", lines: [] });
  contracts.push({ _id: contractId, contractNumber: "HD-02", status: "draft", customerName: "Mai", projectName: "Chợ",
    updatedAt: "2026-11-11T01:00:00.000Z" });
  interpreted("quote.update", { path_id: "BG-01", customerName: "Lan", customerPhone: "0901234567" });
  interpreted("contract.update", { path_id: "HD-02", projectName: "Phố" });
  const first = await turn({ assistantScope: "quotation", text: "Đổi tên khách BG-01 thành Lan và điện thoại 0901234567 rồi sửa tên công trình HD-02 thành Phố" });
  expect(first.status, first.reply).toBe("confirmation");
  expect(state.interpret.mock.calls[0][0]).toBe("Đổi tên khách BG-01 thành Lan và điện thoại 0901234567");
  const second = await turn({ assistantScope: "quotation", decision: { id: first.action!.id, confirmed: proceed } });
  expect(contracts[0].projectName).toBe("Chợ");
  if (!proceed) {
    expect(second.status, second.reply).toBe("cancelled");
    expect(quotes[0].customerName).toBe("An");
    expect(state.session.remainingRequests).toEqual([]);
    expect(state.interpret).toHaveBeenCalledTimes(1);
    return;
  }
  expect(second.status, second.reply).toBe("confirmation");
  expect(quotes[0]).toMatchObject({ customerName: "Lan", customerPhone: "0901234567" });
  expect(state.interpret.mock.calls[1][0]).toBe("sửa tên công trình HD-02 thành Phố");
  const final = await turn({ assistantScope: "quotation", decision: { id: second.action!.id, confirmed: true } });
  expect(final.status, final.reply).toBe("completed");
  expect(contracts[0]).toMatchObject({ customerName: "Mai", projectName: "Phố" });
});

it("resolves every numbered removal and price change against one estimate revision", async () => {
  quotes.push({ _id: quoteId, quoteNumber: "DT-01", kind: "estimate", status: "draft", customerName: "An",
    lines: [productId, secondProductId, templateId].map((catalogItemId, i) => ({ catalogItemId, name: "Van " + i, quantity: 1, unitPrice: 100 })),
    updatedAt: "2026-11-11T01:00:00.000Z" });
  interpreted("quote.update", { path_id: "DT-01", removeProducts: JSON.stringify([{ product: "dòng 1" }, { product: "dòng 3" }]),
    productEdits: JSON.stringify([{ product: "dòng 2", unitPrice: 200 }]) });
  const preview = await turn({ assistantScope: "quotation", text: "Xóa dòng 1 trong DT-01 và xóa dòng 3, sửa giá dòng 2 thành 200" });
  expect(preview.status, preview.reply).toBe("confirmation");
  expect(state.session.remainingRequests).toEqual([]);
  expect(JSON.stringify(preview.action)).not.toContain(secondProductId);
  const saved = await turn({ assistantScope: "quotation", decision: { id: preview.action!.id, confirmed: true } });
  expect(saved.status, saved.reply).toBe("completed");
  expect(quotes[0].items).toEqual([{ catalogItemId: secondProductId, quantity: 1, product: { unitPrice: 200 } }]);
  expect(fetcher.mock.calls.filter(([, init]) => init?.method === "PATCH")).toHaveLength(1);
});
