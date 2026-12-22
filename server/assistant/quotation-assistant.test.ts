import { cloneModifiers, mergeCloneChanges, quotationSteps } from "./quotation-intent";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
it("recognizes combined clone instructions and leaves negative instructions to interpretation", () => {
  expect(cloneModifiers("Clone dự toán của A cho B, tăng số lượng gấp đôi, giảm giá 5%, bỏ sản phẩm thứ 3"))
    .toMatchObject({ quantityMultiplier: 2, discountPercent: 5, removeProducts: '[{"product":"dòng 3"}]' });
  expect(cloneModifiers("Nhân bản dự toán, không giảm giá 5%")).toEqual({});
});
it("distinguishes original positions, line and global discounts and Vietnamese prices", () => {
  expect(cloneModifiers("chi lay dong 1, 3 va 5")).toEqual({ keepProducts: '[{"product":"dòng 1"},{"product":"dòng 3"},{"product":"dòng 5"}]' });
  expect(cloneModifiers("bỏ dòng 1 và dòng 3")).toEqual({ removeProducts: '[{"product":"dòng 1"},{"product":"dòng 3"}]' });
  expect(cloneModifiers("bỏ dòng 2 đến 4")).toEqual({ removeProducts: '[{"product":"dòng 2"},{"product":"dòng 3"},{"product":"dòng 4"}]' });
  expect(cloneModifiers("giảm 5% cho dòng 2")).toEqual({ productEdits: '[{"product":"dòng 2","discountPercent":5}]' });
  const copy = cloneModifiers("giảm toàn bộ 5%, riêng dòng 1 giảm giá 10%, dòng 2 giá 2,5 triệu, dòng 3 đơn giá 450k, dòng 4 tăng thêm 2");
  expect(copy.discountPercent).toBe(5);
  expect(JSON.parse(String(copy.productEdits))).toEqual([{ product: "dòng 1", discountPercent: 10 },
    { product: "dòng 2", unitPrice: 2500000 }, { product: "dòng 3", unitPrice: 450000 }, { product: "dòng 4", quantityDelta: 2 }]);
  const revised = mergeCloneChanges(copy, cloneModifiers("dòng 4 số lượng 3"));
  expect(JSON.parse(String(revised.productEdits))[3]).toEqual({ product: "dòng 4", quantity: 3 });
  expect(revised.discountPercent).toBe(5);
});
const provider = vi.hoisted(() => vi.fn());
vi.mock("../service/openrouter.service", () => ({ openrouterChat: provider }));
vi.mock("./workflows", async () => {
  const { operationById } = await import("./catalog");
  return { actorScope: () => ({ userId: "actor", companyCode: "TEST" }), assertOperation: vi.fn((_req, id: string) => operationById(id)) };
});
import { ASSISTANT_OPERATIONS, defaultWorkflow, operationById } from "./catalog";
import { interpretRequest } from "./interpreter";
import { interpretRequest as interpretSemanticRequest } from "./semantic-interpreter";
import { callOperation, lookupRecords, resolveReferences, UncertainExecutionError } from "./executor";
import { completeAssistantOperation, hasAssistantUpdatePayload } from "./completion";
import { collectValues } from "./policy";
import { formatQuotationResult } from "./quotation-result";
import { parseAssistantResultTable } from "../../src/shared/assistant-result-table";
import routeCoverage from "./quotation-route-coverage.json";

const branchId = "507f1f77bcf86cd799439012", id = "507f1f77bcf86cd799439021", templateId = "507f1f77bcf86cd799439022";
const req = { user: { id: "actor", companyCode: "TEST", branchId, role: "admin" }, headers: { authorization: "Bearer scoped" }, socket: { localPort: 4050, localAddress: "127.0.0.1" } } as any;
const op = (id: string) => operationById(`quotation.${id}`)!;
const workflows = ASSISTANT_OPERATIONS.map(defaultWorkflow);
const product = { _id: id, sku: "ML01", name: "Máy lọc", unit: "cái", price: 250000, currency: "VND", active: true, description: "", attributes: { Màu: "Trắng" }, effectiveFrom: "2026-01-01", updatedAt: "2026-11-11T01:00:00.000Z" };
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });
beforeEach(() => provider.mockReset());
afterEach(() => vi.unstubAllGlobals());

describe("quotation assistant routing and contracts", () => {
  it("uses the quotation workspace for a project brief even when the client is a labor partner", async () => {
    const text = "Lắp đặt camera cho công trình của đối tác cung ứng lao động";
    const plan = await interpretSemanticRequest(text, [defaultWorkflow(op("customer-quote.create"))], null, [],
      "", [], "", ["quotation"], false, false, "quotation");
    expect(plan).toMatchObject({ actionId: "quotation.customer-quote.create", values: { sourceRequirements: text } });
    expect(provider).not.toHaveBeenCalled();
  });
  it("does not ask for HR filters in the quotation workspace", async () => {
    const plan = await interpretSemanticRequest("Tỷ lệ chấm công hôm nay là bao nhiêu?", [defaultWorkflow(op("quote.list"))],
      null, [], "", [], "", ["quotation"], false, false, "quotation");
    expect(plan).toMatchObject({ actionId: null, intentType: "unsupported" });
    expect(plan.clarification).toBeUndefined();
  });
  it.each([
    ["Lấy báo giá gần nhất của anh A, cập nhật giá mới cho anh C", "customer-quote.clone"],
    ["Tạo cho anh C và chị D mỗi người một báo giá giống anh A", "customer-quote.clone"],
    ["Nhân bản báo giá của anh A cho anh C", "customer-quote.clone"], ["clone dự toán của chị B cho anh C", "estimate.clone"],
    ["Lập báo giá khách hàng cho An", "customer-quote.create"], ["tao du toan tu bao gia BG-2026-001", "estimate.from-customer"],
    ["Tạo dự toán độc lập từ file đính kèm", "estimate.direct"], ["Lập dự toán không cần báo giá trước", "estimate.direct"],
    ["Lập dự toán dựa trên báo giá BG-2026-001", "estimate.from-customer"],
    ["Lập dự toán từ yêu cầu đã phân tích", "estimate.create"], ["Tạo yêu cầu lập dự toán", "request.create"], ["Phân tích yêu cầu dự toán", "request.analyze"],
    ["Chuyển báo giá BG-01 đã duyệt về nháp", "quote.return-to-draft"], ["Hủy duyệt dự toán DT-02", "quote.return-to-draft"], ["dua DT-03 ve ban nhap", "quote.return-to-draft"],
    ["Thêm sản phẩm vào báo giá BG-01", "quote.update"], ["Xóa sản phẩm khỏi dự toán DT-01", "quote.update"],
    ["Xoa dong 2 trong DT-01", "quote.update"], ["Thêm sản phẩm ngoài bảng giá vào dự toán DT-01", "quote.update"],
    ["Sửa tên bên bán trong hợp đồng HD-01", "contract.update"], ["Đổi tên khách trong nghiệm thu NT-01", "acceptance.update"],
    ["Duyệt báo giá BG-01", "quote.approve"], ["Gửi duyệt dự toán BG-02", "quote.submit-review"], ["Trả lại báo giá BG-03", "quote.reject"],
    ["Xem danh sách báo giá", "quote.list"], ["Xem chi tiết dự toán BG-03", "quote.detail"], ["Tính lại dự toán BG-03", "quote.recalculate"],
    ["Thêm sản phẩm vào bảng giá Báo giá", "catalog.create"], ["Nhập Excel vào bảng giá", "catalog.import"], ["Tăng giá hàng loạt trong bảng giá", "catalog.bulk"],
    ["Tạo phương án dự toán ngân sách 100 triệu", "budget.create"], ["Tạo hợp đồng từ dự toán BG-03", "contract.create"],
    ["Xác nhận đã ký hợp đồng trong Báo giá", "contract.sign"], ["Lập biên bản nghiệm thu", "acceptance.create"], ["Hoàn tất nghiệm thu", "acceptance.complete"],
    ["Xuất file quyết toán nghiệm thu", "acceptance.settlement"], ["Xuất báo giá theo mẫu", "quote.export"], ["Xuất PDF báo giá", "quote.pdf"],
    ["Xem mẫu dự toán", "template.list"], ["Xem tiến độ file báo giá", "export.latest"], ["Xem danh sách tệp bảng giá đã nhập", "price-list.list"],
    ["Thử tạo lại file báo giá này", "quote.export-retry"],
    ["Xem danh sách file báo giá", "file.list"], ["Tải file báo giá BG-01", "file.download"],
  ])("routes the business request without repair/POS confusion: %s", async (text, action) => {
    provider.mockResolvedValueOnce({ text: JSON.stringify({ actionId: null, values: {} }) });
    expect(await interpretRequest(text, workflows, null, [])).toMatchObject({ actionId: `quotation.${action}`, intentType: "workflow" });
    expect(provider).toHaveBeenCalledTimes(action === "quote.detail" ? 0 : 1);
  });
  it("does not intercept repair quotations or expand an unauthorized approval request", async () => {
    provider.mockResolvedValueOnce({ text: JSON.stringify({ actionId: "api.post.1ee164077121787a", values: { path_id: "SC01" } }) });
    expect((await interpretRequest("Duyệt báo giá sửa chữa SC01", [defaultWorkflow(operationById("api.post.1ee164077121787a")!)], null, [])).actionId).toBe("api.post.1ee164077121787a");
    provider.mockClear();
    expect((await interpretRequest("Duyệt báo giá BG01", [defaultWorkflow(op("quote.list"))], null, [])).actionId).toBeNull();
    expect(provider).not.toHaveBeenCalled();
  });
  it("keeps a same-workflow collecting turn and requires confirmation on all mutations and exports", async () => {
    provider.mockResolvedValueOnce({ text: JSON.stringify({ actionId: null, values: { customerEmail: "an@example.com" }, newRequest: false }) });
    const reply = await interpretRequest("Bổ sung báo giá email an@example.com", workflows, { actionId: "quotation.quote.update" }, []);
    expect(reply).toMatchObject({ actionId: "quotation.quote.update", newRequest: false });

    const manualModeReply = await interpretRequest("Tự chọn sản phẩm từ bảng giá", workflows, { actionId: "quotation.customer-quote.create" }, []);
    expect(manualModeReply).toMatchObject({ actionId: "quotation.customer-quote.create", newRequest: false });
    expect(provider).toHaveBeenCalledTimes(1);

    provider.mockResolvedValueOnce({ text: JSON.stringify({ actionId: null, values: {}, newRequest: false }) });
    const requirementFollowUp = await interpretRequest(
      'khách tên Hiệp yêu cầu là "lặp đặt camera cho căn nhà 2 tầng 40m"',
      workflows,
      { actionId: "quotation.customer-quote.create" },
      [],
    );
    expect(requirementFollowUp).toMatchObject({ actionId: "quotation.customer-quote.create", newRequest: false });
    expect(provider).toHaveBeenCalledTimes(2);
    const all = ASSISTANT_OPERATIONS.filter(item => item.module === "quotation");
    expect(all.length).toBeGreaterThan(50);
    expect(new Set(all.map(item => item.id)).size).toBe(all.length);
    for (const item of all) {
      expect(item.permissionGroups).toContainEqual(["quotation:read", "quotation:manage"]);
      if (!item.readOnly) expect(defaultWorkflow(item).requireConfirmation).toBe(true);
      for (const f of item.fields) if (f.reference) expect(operationById(f.reference)).toBeDefined();
      expect(new Set(item.fields.map(field => field.key)).size).toBe(item.fields.length);
      expect(new Set(item.resultFields).size).toBe(item.resultFields.length);
      expect(routeCoverage.some(route => route.method === item.method && route.path === item.path && "operationId" in route)).toBe(true);
    }
    expect(op("quote.approve").permissionGroups).toContainEqual(["quotation-approval:manage"]);
  });
});

describe("quotation assistant execution, completion and output", () => {
  it("pins the catalog version, keeps other fields during update and uses a stable idempotency key", async () => {
    const fetcher = vi.fn(async (_url: URL, init?: RequestInit) => json(init?.method === "PATCH" ? { item: { ...product, ...JSON.parse(String(init.body)) } } : { items: [product] }));
    vi.stubGlobal("fetch", fetcher);
    const resolved = await resolveReferences(req, op("catalog.update"), { targetBranch: branchId, path_id: "ML01", description: "Mô tả mới" });
    expect(resolved.errors).toEqual([]);
    expect(resolved.labels.path_id).toContain("ML01");
    await callOperation(req, op("catalog.update"), resolved.values, undefined, "turn-01");
    const [, init] = fetcher.mock.calls.find(([, init]) => init?.method === "PATCH")!;
    expect(JSON.parse(String(init?.body))).toMatchObject({ sku: "ML01", price: 250000, description: "Mô tả mới", attributes: { Màu: "Trắng" }, effectiveFrom: "2026-01-01" });
    expect(init?.headers).toMatchObject({ "x-branch-id": branchId, "If-Unmodified-Since": product.updatedAt, Authorization: "Bearer scoped" });
    await callOperation(req, op("catalog.update"), resolved.values, undefined, "turn-01");
    const writes = fetcher.mock.calls.filter(([, init]) => init?.method === "PATCH");
    expect((writes[0][1]?.headers as any)["Idempotency-Key"]).toBe((writes[1][1]?.headers as any)["Idempotency-Key"]);
  });
  it("rejects a changed record after confirmation, duplicate names, and cross-branch operations", async () => {
    let current = product;
    const fetcher = vi.fn(async () => json({ items: [current] })); vi.stubGlobal("fetch", fetcher);
    const before = await resolveReferences(req, op("catalog.update"), { targetBranch: branchId, path_id: "ML01", price: 300000 });
    current = { ...product, price: 290000, updatedAt: "2026-11-11T02:00:00.000Z" };
    await expect(resolveReferences(req, op("catalog.update"), before.values)).rejects.toThrow("đã thay đổi");
    fetcher.mockImplementation(async () => json({ items: [product, { ...product, _id: templateId, sku: "ML02" }] }));
    expect((await resolveReferences(req, op("catalog.update"), { targetBranch: branchId, path_id: "Máy lọc", price: 300000 })).errors.join(" ")).toContain("nhiều kết quả");
    fetcher.mockClear();
    await expect(callOperation({ ...req, user: { ...req.user, role: "staff" } }, op("catalog.create"), { targetBranch: templateId, sku: "A", name: "A", unit: "cái", price: 1 })).rejects.toThrow("chi nhánh đã được gán");
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("resolves products and templates by public names and does not send raw identifiers to previews", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: URL) => json(String(url).includes("quote-templates") ? { templates: [{ id: templateId, name: "Mẫu chuẩn", category: "quote", createdAt: "2026-11-01T00:00:00.000Z" }] } : { items: [product] })));
    const resolved = await resolveReferences(req, op("customer-quote.create"), { targetBranch: branchId, templateId: "Mẫu chuẩn", customerName: "An", items: JSON.stringify([{ catalogItemId: "ML01" }]) });
    expect(resolved.errors).toEqual([]);
    expect(resolved.labels.items).toBe("ML01 — Máy lọc");
    expect(resolved.labels.items).not.toContain(id);
    expect(collectValues(defaultWorkflow(op("customer-quote.create")), Object.fromEntries(Object.entries(resolved.values).filter(([key]) => !key.startsWith("__assistant")))).errors).toEqual([]);
  });
  it("supports creating a customer quote via AI product suggestion from sourceRequirements or selecting products directly", async () => {
    const workflow = defaultWorkflow(op("customer-quote.create"));
    const missingBoth = collectValues(workflow, { targetBranch: branchId, customerName: "An", templateId: "Mẫu chuẩn" });
    expect(missingBoth.missing).toEqual(["Sản phẩm khách hàng cần báo giá (chọn sản phẩm từ bảng giá hoặc nhập Yêu cầu khách hàng để AI gợi ý)"]);
    const withPrompt = collectValues(workflow, { targetBranch: branchId, customerName: "An", templateId: "Mẫu chuẩn", sourceRequirements: "Cần máy lọc nước cho gia đình 4 người" });
    expect(withPrompt.missing).toEqual([]);
    expect(withPrompt.errors).toEqual([]);
    const fetcher = vi.fn(async (url: URL, init?: RequestInit) => {
      const path = String(url);
      if (path.includes("quote-templates")) return json({ templates: [{ id: templateId, name: "Mẫu chuẩn", category: "quote", createdAt: "2026-11-01T00:00:00.000Z" }] });
      if (path.endsWith("/customer-quotes/suggest")) return json({ items: [{ catalogItemId: id, quantity: 1, unit: "cái" }], missingProducts: ["Bình áp rời"] });
      if (path.endsWith("/customer-quotes") && init?.method === "POST") return json({ quote: { _id: id, quoteNumber: "BG-AI-01", kind: "customer", status: "draft" } });
      return json({ items: [product] });
    });
    vi.stubGlobal("fetch", fetcher);
    const resolved = await resolveReferences(req, op("customer-quote.create"), withPrompt.values);
    expect(resolved.errors).toEqual([]);
    expect(resolved.confirmationDetails.sourceRequirements).toEqual([
      { label: "Sản phẩm AI gợi ý", value: "ML01 — Máy lọc" },
      { label: "Chưa có trong bảng giá", value: "Bình áp rời" },
    ]);
    const rechecked = await resolveReferences(req, op("customer-quote.create"), resolved.values);
    expect(fetcher.mock.calls.filter(([url]) => String(url).endsWith("/customer-quotes/suggest"))).toHaveLength(1);
    await callOperation(req, op("customer-quote.create"), rechecked.values);
    const createCall = fetcher.mock.calls.find(([url, init]) => String(url).endsWith("/customer-quotes") && init?.method === "POST")!;
    expect(JSON.parse(String(createCall[1]?.body))).toMatchObject({
      customerName: "An",
      templateId,
      sourceRequirements: "Cần máy lọc nước cho gia đình 4 người",
      items: [{ catalogItemId: id, unit: "cái", quantity: 1, catalogUpdatedAt: product.updatedAt }],
      missingProducts: ["Bình áp rời"],
    });
  });
  it("runs common completion, preserves the created record and branch, and formats only public fields", async () => {
    const create = op("customer-quote.create");
    const record = { _id: id, quoteNumber: "BG-01", customerName: "2026-11-11", status: "draft", createdAt: "2026-11-11T01:00:00.000Z", companyId: "SECRET", credentials: "SECRET" };
    const completion: any = { operation: create, workflow: defaultWorkflow(create), values: { targetBranch: branchId, customerName: "2026-11-11", templateId }, result: record };
    const result = await completeAssistantOperation({ status: "completed", reply: formatQuotationResult(create, record) }, completion, ASSISTANT_OPERATIONS, async () => true);
    expect(result.reply).toMatch(/Bạn có muốn bổ sung(?: [^?\n]+)? không\?/);
    expect(completion.followUp).toEqual({ actionId: "quotation.quote.update", values: { path_id: id, targetBranch: branchId } });
    const table = parseAssistantResultTable(result.reply)!;
    expect(table.rows[0].values).toMatchObject({ "Khách hàng": "2026-11-11", "Thời gian tạo": expect.stringContaining("11/11/2026") });
    expect(result.reply).not.toMatch(/SECRET|507f|workflow|credentials/);
    const noPermission = await completeAssistantOperation({ status: "completed", reply: "Đã tạo" }, completion, ASSISTANT_OPERATIONS, async () => false);
    expect(noPermission.reply).not.toContain("bổ sung");
  });
  it("checks imports before writing and reports uncertain network outcomes without replay", async () => {
    const fetcher = vi.fn(async (_url: URL, _init?: RequestInit) => json({ rows: [], invalidCount: 1, errors: ["Thiếu đơn giá"] })); vi.stubGlobal("fetch", fetcher);
    await expect(callOperation(req, op("catalog.import"), { targetBranch: branchId, rows: "[]" })).rejects.toThrow();
    expect(fetcher.mock.calls.some(([url]) => String(url).includes("/confirm"))).toBe(false);
    fetcher.mockRejectedValue(new Error("lost response"));
    await expect(callOperation(req, op("catalog.create"), { targetBranch: branchId, sku: "A", name: "A", unit: "cái", price: 1 })).rejects.toBeInstanceOf(UncertainExecutionError);
  });
  it("looks up customer quotes as well as estimates and renders queued exports truthfully", async () => {
    const fetcher = vi.fn(async (url: URL) => json({ quotes: [{ _id: id, quoteNumber: String(url).includes("customer") ? "BG-KH" : "BG-DT", kind: String(url).includes("customer") ? "customer" : "estimate" }] })); vi.stubGlobal("fetch", fetcher);
    expect(await lookupRecords(req, "quotation.quote.list")).toHaveLength(2);
    const result = formatQuotationResult(op("quote.export"), { id, status: "queued", filename: "bao-gia.xlsx", error: null });
    expect(parseAssistantResultTable(result)?.rows[0].values["Trạng thái"]).toBe("Đang chờ xử lý");
    expect(result).toContain("đang được xử lý"); expect(result).not.toContain(id);
  });
  it("keeps untouched quote lines when only one quantity is changed", async () => {
    const other = "507f1f77bcf86cd799439099";
    const quote = { _id: templateId, quoteNumber: "BG-01", kind: "estimate", updatedAt: product.updatedAt, lines: [{ catalogItemId: id, quantity: 2, unit: "cái" }, { catalogItemId: other, quantity: 7, unit: "bộ" }] };
    const fetcher = vi.fn(async (url: URL, init?: RequestInit) => json(init?.method === "PATCH" ? { quote } : String(url).includes("catalog") ? { items: [product] } : String(url).endsWith(templateId) ? { quote } : { quotes: String(url).includes("kind=customer") ? [] : [quote] })); vi.stubGlobal("fetch", fetcher);
    const resolved = await resolveReferences(req, op("quote.update"), { targetBranch: branchId, path_id: "BG-01", items: JSON.stringify([{ catalogItemId: "ML01", quantity: 3 }]) });
    expect(resolved.errors).toEqual([]);
    const checked = await resolveReferences(req, op("quote.update"), resolved.values);
    await callOperation(req, op("quote.update"), checked.values);
    const body = JSON.parse(String(fetcher.mock.calls.find(([, init]) => init?.method === "PATCH")![1]?.body));
    expect(body.items).toMatchObject([{ catalogItemId: id, quantity: 3 }, { catalogItemId: other, quantity: 7, unit: "bộ" }]);
  });
  it("previews bulk price changes before applying the exact selection", async () => {
    const fetcher = vi.fn(async (url: URL, _init?: RequestInit) => json(String(url).includes("/bulk/preview") ? { previewHash: "pinned", rows: [{ ...product, before: { price: 250000 }, after: { price: 275000 } }] } : String(url).endsWith("/bulk") ? { items: [product] } : { items: [product] })); vi.stubGlobal("fetch", fetcher);
    const resolved = await resolveReferences(req, op("catalog.bulk"), { targetBranch: branchId, action: "price", selection: JSON.stringify(["ML01"]), adjustment: JSON.stringify({ mode: "percent", value: 10 }) });
    expect(resolved.errors).toEqual([]); expect(resolved.confirmationDetails.selection[0].value).toContain("275.000");
    await callOperation(req, op("catalog.bulk"), resolved.values);
    const body = JSON.parse(String(fetcher.mock.calls.find(([url]) => String(url).endsWith("/bulk"))![1]?.body));
    expect(body).toMatchObject({ previewHash: "pinned", selection: [{ id, updatedAt: product.updatedAt }], adjustment: { mode: "percent", value: 10 } });
    expect(hasAssistantUpdatePayload(op("budget.recalculate"), { path_id: id })).toBe(true);
  });
  it("surfaces backend denials and leaves protected downloads scoped to this listener", async () => {
    const fetcher = vi.fn(async (_url: URL, _init?: RequestInit) => json({ error: "Bạn không có quyền duyệt." }, 403)); vi.stubGlobal("fetch", fetcher);
    await expect(callOperation(req, op("catalog.create"), { targetBranch: branchId, sku: "A", name: "A", unit: "cái", price: 1 })).rejects.toThrow("không có quyền");
    fetcher.mockImplementation(async () => new Response(new Uint8Array([1, 2, 3]), { headers: { "Content-Type": "application/pdf", "Content-Disposition": 'attachment; filename="bao-gia.pdf"' } }));
    const file = await callOperation(req, op("file.download"), { targetBranch: branchId, path_id: id });
    expect(file.__assistantQuotationFile).toMatchObject({ fileName: "bao-gia.pdf", format: "pdf" });
    expect(file.__assistantQuotationFile.bytes).toEqual(Buffer.from([1, 2, 3]));
    expect(String(fetcher.mock.calls.at(-1)![0])).toBe(`http://127.0.0.1:4050/api/v1/quotation/files/${id}/download`);
  });
  it("does not silently discard a requested quantity when creating a customer product list", async () => {
    vi.stubGlobal("fetch", vi.fn(async (_url: URL) => json({ items: [product] })));
    const resolved = await resolveReferences(req, op("customer-quote.create"), { targetBranch: branchId, customerName: "An", items: JSON.stringify([{ catalogItemId: "ML01", quantity: 10 }]) });
    expect(resolved.errors).toEqual([]);
    expect(JSON.parse(String(resolved.values.items))[0]).toMatchObject({ quantity: 10 });
  });
  it("downloads the completed customer quotation artifact and queues an explicit Excel draft correctly", async () => {
    const quote = { _id: id, quoteNumber: "BG-01", kind: "customer", updatedAt: product.updatedAt, template: { id: templateId } };
    const fetcher = vi.fn(async (url: URL, _init?: RequestInit) => String(url).endsWith("/download?current=1")
      ? new Response(new Uint8Array([1, 2]), { headers: { "Content-Type": "application/pdf" } })
      : json(String(url).includes("generated-export-files") ? { file: { id: templateId }, job: { status: "completed" } } : String(url).includes("/export?") ? { status: "queued" } : { quote }));
    vi.stubGlobal("fetch", fetcher);
    const resolved = await resolveReferences(req, op("quote.export"), { targetBranch: branchId, path_id: id });
    const completed = await callOperation(req, op("quote.export"), resolved.values);
    expect(completed.__assistantQuotationFile.format).toBe("pdf");
    expect(fetcher.mock.calls.some(([url]) => String(url).includes(`/quotes/${id}/export`))).toBe(false);
    const estimate = { ...quote, kind: "estimate" };
    await callOperation(req, op("quote.export"), { targetBranch: branchId, path_id: id, draft: true, excel: true, __assistantQuotationRecord: JSON.stringify(estimate), __assistantQuotationSnapshot: "private" });
    const request = new URL(String(fetcher.mock.calls.at(-1)![0]));
    expect(Object.fromEntries(request.searchParams)).toMatchObject({ draft: "1", excel: "1", templateId: "none", background: "1" });
  });
  it("recreates a missing customer quotation file from the saved quote when requested", async () => {
    const quote = { _id: id, quoteNumber: "BG-01", kind: "customer", template: { id: templateId } };
    const fetcher = vi.fn(async (url: URL, init?: RequestInit) => {
      const parsed = new URL(String(url));
      const path = parsed.pathname.replace("/api/v1/quotation", "");
      if (path === "/generated-export-files/latest") return json({ job: null, file: null });
      if (path === `/quotes/${id}/export/retry` && init?.method === "POST") return json({ jobId: templateId, status: "completed", fileId: templateId }, 202);
      if (path === `/files/${templateId}/download`) return new Response(new Uint8Array([1, 2]), { headers: { "Content-Type": "application/pdf", "Content-Disposition": "attachment; filename=BG-01.pdf" } });
      throw new Error(`Unexpected API: ${init?.method || "GET"} ${path}`);
    });
    vi.stubGlobal("fetch", fetcher);

    const result = await callOperation(req, op("quote.export"), {
      targetBranch: branchId,
      path_id: id,
      __assistantQuotationRecord: JSON.stringify(quote),
      __assistantQuotationSnapshot: "private",
    });

    expect(result.__assistantExportStatus).toBe("completed");
    expect(result.__assistantQuotationFile).toMatchObject({ fileName: "BG-01.pdf", format: "pdf" });
    expect(fetcher.mock.calls.some(([url]) => String(url).includes(`/quotes/${id}/export/retry`))).toBe(true);
  });
  it.each([
    ["budget.create", "/budget-plans/suggest", "/budget-plans", "xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"],
    ["contract.create", "/contracts", "/contracts", "docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
    ["acceptance.create", "/acceptance-records", "/acceptance-records", "docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
  ] as const)("attaches the completed export after creating a %s", async (createOperation, createPath, exportPrefix, format, mimeType) => {
    const fetcher = vi.fn(async (url: URL, init?: RequestInit) => {
      const parsed = new URL(String(url));
      const path = parsed.pathname.replace("/api/v1/quotation", "");
      if (path === createPath && init?.method === "POST") {
        const record = { _id: id, ...(createOperation === "contract.create" ? { contractNumber: "HD-01" } : {}), ...(createOperation === "acceptance.create" ? { acceptanceNumber: "NT-01" } : {}) };
        return json(createOperation === "budget.create" ? { id, description: "Phương án", budget: 100000 } : createOperation === "contract.create" ? { contract: record } : { record });
      }
      if (path.startsWith(`${exportPrefix}/${id}/`) && parsed.searchParams.get("background") === "1") {
        return json({ jobId: templateId, status: "completed", fileId: templateId }, 202);
      }
      if (path === `/files/${templateId}/download`) {
        return new Response(new Uint8Array([1, 2, 3]), { headers: { "Content-Type": mimeType, "Content-Disposition": `attachment; filename*=UTF-8''created.${format}` } });
      }
      throw new Error(`Unexpected API: ${init?.method || "GET"} ${path}`);
    });
    vi.stubGlobal("fetch", fetcher);

    const result = await callOperation(req, op(createOperation), { targetBranch: branchId, description: "Phương án", budget: 100000, projectName: "Công trình A" });

    expect(result.__assistantExportStatus).toBe("completed");
    expect(result.__assistantQuotationFile).toMatchObject({ fileName: `created.${format}`, format, mimeType });
    expect(result.__assistantQuotationFile.bytes).toEqual(Buffer.from([1, 2, 3]));
    expect(fetcher.mock.calls.some(([url]) => new URL(String(url)).searchParams.get("background") === "1")).toBe(true);
  });
  it("retries a failed file export once without creating the contract again", async () => {
    let createCount = 0;
    let exportAttempts = 0;
    const fetcher = vi.fn(async (url: URL, init?: RequestInit) => {
      const parsed = new URL(String(url));
      const path = parsed.pathname.replace("/api/v1/quotation", "");
      if (path === "/contracts" && init?.method === "POST") {
        createCount++;
        return json({ contract: { _id: id, contractNumber: "HD-01" } });
      }
      if (path === `/contracts/${id}/file` && parsed.searchParams.get("background") === "1") {
        exportAttempts++;
        return json(exportAttempts === 1
          ? { jobId: templateId, status: "failed", error: "Tạm thời chưa tạo được file." }
          : { jobId: templateId, status: "completed", fileId: templateId }, 202);
      }
      if (path === `/files/${templateId}/download`) {
        return new Response(new Uint8Array([1, 2, 3]), { headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "Content-Disposition": "attachment; filename*=UTF-8''created.docx" } });
      }
      throw new Error(`Unexpected API: ${init?.method || "GET"} ${path}`);
    });
    vi.stubGlobal("fetch", fetcher);

    const result = await callOperation(req, op("contract.create"), { targetBranch: branchId, description: "Lắp camera", projectName: "Công trình A" });

    expect(result.__assistantExportStatus).toBe("completed");
    expect(result.__assistantQuotationFile).toMatchObject({ fileName: "created.docx", format: "docx" });
    expect(createCount).toBe(1);
    expect(exportAttempts).toBe(2);
  });
  it("refreshes an expired access token and retries the export request without recreating the record", async () => {
    let createCount = 0;
    let exportAttempts = 0;
    let refreshAttempts = 0;
    const requestWithRefresh = { ...req, headers: { ...req.headers, cookie: "refreshToken=refresh-secret" } } as any;
    const fetcher = vi.fn(async (url: URL, init?: RequestInit) => {
      const parsed = new URL(String(url));
      const path = parsed.pathname.replace("/api/v1/quotation", "");
      const headers = new Headers(init?.headers);
      if (parsed.pathname === "/api/v1/auth/refresh-token") {
        refreshAttempts++;
        expect(headers.get("cookie")).toBe("refreshToken=refresh-secret");
        return json({ accessToken: "fresh-access-token" });
      }
      if (path === "/contracts" && init?.method === "POST") {
        createCount++;
        return json({ contract: { _id: id, contractNumber: "HD-02" } });
      }
      if (path === `/contracts/${id}/file` && parsed.searchParams.get("background") === "1") {
        exportAttempts++;
        if (headers.get("authorization") !== "Bearer fresh-access-token") {
          return json({ message: "Mã xác thực không hợp lệ hoặc đã hết hạn. Vui lòng đăng nhập lại." }, 401);
        }
        return json({ jobId: templateId, status: "completed", fileId: templateId }, 202);
      }
      if (path === `/files/${templateId}/download`) {
        return new Response(new Uint8Array([1, 2, 3]), { headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "Content-Disposition": "attachment; filename*=UTF-8''created.docx" } });
      }
      throw new Error(`Unexpected API: ${init?.method || "GET"} ${path}`);
    });
    vi.stubGlobal("fetch", fetcher);

    const result = await callOperation(requestWithRefresh, op("contract.create"), { targetBranch: branchId, description: "Lắp camera", projectName: "Công trình A" });

    expect(result.__assistantExportStatus).toBe("completed");
    expect(result.__assistantQuotationFile).toMatchObject({ fileName: "created.docx", format: "docx" });
    expect(createCount).toBe(1);
    expect(exportAttempts).toBe(2);
    expect(refreshAttempts).toBe(1);
  });
  it("follows only scoped document redirects and returns the actual PDF format", async () => {
    const fetcher = vi.fn(async (url: URL, _init?: RequestInit) => String(url).endsWith("/pdf")
      ? new Response(null, { status: 307, headers: { location: `/files/${templateId}/download` } })
      : new Response(new Uint8Array([1]), { headers: { "Content-Type": "application/pdf" } }));
    vi.stubGlobal("fetch", fetcher);
    const values = { targetBranch: branchId, path_id: id, __assistantQuotationRecord: JSON.stringify({ kind: "customer" }), __assistantQuotationSnapshot: "private" };
    expect((await callOperation(req, op("quote.pdf"), values)).__assistantQuotationFile.format).toBe("pdf");
    expect(String(fetcher.mock.calls.at(-1)![0])).toBe(`http://127.0.0.1:4050/api/v1/quotation/files/${templateId}/download`);
    fetcher.mockClear().mockImplementation(async () => new Response(null, { status: 307, headers: { location: "https://outside.example/download" } }));
    await expect(callOperation(req, op("quote.pdf"), values)).rejects.toThrow("không hợp lệ");
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});

describe("quotation clauses", () => {
  it.each([
    ["Đưa DT-01 về nháp rồi sửa giá dòng 1 thành 50.000", ["Đưa DT-01 về nháp", "sửa giá dòng 1 thành 50.000"]],
    ["cho BG-01 ve nhap, sau do them san pham camera", ["cho BG-01 ve nhap", "them san pham camera"]],
    ["Xem DT-01 đồng thời xem HD-02", ["Xem DT-01", "xem HD-02"]],
    ["Tạo cho anh C và chị D mỗi người một báo giá giống anh A", ["Tạo cho anh C báo giá giống anh A", "Tạo cho chị D báo giá giống anh A"]],
    ["Nhân bản dự toán của anh A cho anh B và chị D", ["Nhân bản dự toán của anh A cho anh B", "Nhân bản dự toán của anh A cho chị D"]],
    ["Chỉnh giá DT-02 và đổi tên bên A trong HD-03", ["Chỉnh giá DT-02", "đổi tên bên A trong HD-03"]],
    ["Sửa BG-01 thành tên An; xem DT-02; xuất hợp đồng HD-03", ["Sửa BG-01 thành tên An", "xem DT-02", "xuất hợp đồng HD-03"]],
    ["Xem DT-01\nXem DT-02", ["Xem DT-01", "Xem DT-02"]],
    ["Mình muốn sửa tên khách trong BG-01 rồi xuất báo giá BG-01", ["Mình muốn sửa tên khách trong BG-01", "xuất báo giá BG-01"]],
  ] as const)("keeps exact steps in order for %s", (text, expected) => {
    expect(quotationSteps(text)).toEqual(expected);
  });
  it.each([
    "Clone dự toán của anh A cho chị B, xóa dòng 2 và giảm giá 5%",
    "Đổi tên khách BG-01 thành An và cập nhật email an@example.com",
    "Tạo dự toán cho An, thêm sản phẩm camera, cảm biến và dây điện",
    "Đổi giá dòng 1 trong DT-01 thành 250.000, à nhầm, đổi thành 220.000",
    "Nếu duyệt DT-01 rồi thì xuất báo giá BG-01",
    "Sửa ghi chú BG-01 thành giao hàng rồi xuất hóa đơn",
    "Xem DT-01 và đừng xóa dòng 2", "Xem DT-01 rồi xóa dòng 2 được không?",
    "Sửa tên công trình HD-01 thành “Thêm sản phẩm và xuất báo giá BG-01”",
    "Xóa dòng 1 và xóa dòng 3 trong DT-01", "Xóa dòng 1 trong DT-01 rồi sửa giá dòng 3 thành 20",
    "Xem DT-01 hoặc xem DT-02", "Xem DT-01 rồi xem DT-01",
  ])("keeps conditions, data and corrections together for %s", text => {
    expect(quotationSteps(text)).toEqual([text]);
  });
});
