import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import express, { type ErrorRequestHandler } from "express";
import type { AddressInfo } from "node:net";
import { createServer, type Server } from "node:http";
import mongoose from "mongoose";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import { ObjectId } from "mongodb";
import PizZip from "pizzip";
import quotationRouter from "./router";
import { config } from "./config";
import * as cloudinary from "./cloudinary";
import { CompanyModel } from "../../model/company.model";
import { BranchModel } from "../../model/branch.model";
import { UserModel } from "../../model/user.model";
import { RolePermissionModel } from "../../model/role-permission.model";
import { quotationScopeId } from "./context";
import { quotationCollectionName } from "./db";
import * as estimateEngine from "./quote-estimate-adjustment";
import * as quotationJobs from "./jobs";
import * as aiUsageService from "../../service/ai-usage.service";
const { aiSubscriptionService } = aiUsageService;
import type { Quote } from "./types";

describe("quotation routes use ERP scope and capability checks", () => {
  let mongo: MongoMemoryReplSet, server: Server, base: string;
  const companyCode = "QUOTE_HTTP", branch = new ObjectId().toHexString(), otherBranch = new ObjectId().toHexString();
  const manager = new ObjectId().toHexString(), viewer = new ObjectId().toHexString();
  const editor = new ObjectId().toHexString(), unicodeActor = new ObjectId().toHexString(), unicodeBranch = new ObjectId().toHexString(), unicodeCode = "ĐƠN VỊ KIỂM THỬ";
  const quoteId = new ObjectId(), contractFileId = new ObjectId();
  const actors = { manager: { id: manager, role: "admin", companyCode, branchId: branch }, viewer: { id: viewer, role: "quote_viewer", companyCode, branchId: branch }, editor: { id: editor, role: "quote_editor", companyCode, branchId: branch }, unicode: { id: unicodeActor, role: "admin", companyCode: unicodeCode, branchId: unicodeBranch } };
  beforeAll(async () => {
    mongo = await MongoMemoryReplSet.create({ replSet: { count: 1, dbName: "quotation_http" } });
    await mongoose.connect(mongo.getUri());
    const completeSubscription = { status: "active", startsAt: new Date(0), expiresAt: new Date(Date.now() + 86400000),
      contract: { revision: "quotation-route-test", pricing: { plan: "complete" }, monitor: [],
        limits: { employees: 1000, operators: 1000, sales: 1000, branches: 1000, storage: 100e9, chat: 1000, creative: 1000 } } };
    await CompanyModel.collection.insertOne({ code: companyCode, name: "QA", ownerEmail: "qa@example.test", lifecycleStatus: "active", enabledModules: ["quotation"], serviceSubscription: completeSubscription });
    await BranchModel.collection.insertMany([{ _id: new mongoose.Types.ObjectId(branch), companyCode, code: "MAIN", name: "A", isActive: true }, { _id: new mongoose.Types.ObjectId(otherBranch), companyCode, code: "SECOND", name: "B", isActive: true }]);
    await UserModel.collection.insertMany([{ _id: new mongoose.Types.ObjectId(manager), email: "quotation.manager@example.test", role: "admin", companyCode, branchId: branch }, { _id: new mongoose.Types.ObjectId(viewer), email: "quotation.viewer@example.test", role: "quote_viewer", companyCode, branchId: branch }]);
    await RolePermissionModel.collection.insertOne({ companyCode, role: "quote_viewer", level: 10, permissions: ["quotation:read"] });
    await RolePermissionModel.collection.insertOne({ companyCode, role: "quote_editor", level: 10, permissions: ["quotation:read", "quotation:manage"] });
    await CompanyModel.collection.insertOne({ code: unicodeCode, name: "QA Unicode", ownerEmail: "unicode@example.test", lifecycleStatus: "active", enabledModules: ["quotation"], serviceSubscription: completeSubscription });
    await BranchModel.collection.insertOne({ _id: new mongoose.Types.ObjectId(unicodeBranch), companyCode: unicodeCode, code: "MAIN", name: "QA", isActive: true });
    await UserModel.collection.insertMany([{ _id: new mongoose.Types.ObjectId(editor), email: "editor@example.test", role: "quote_editor", companyCode, branchId: branch }, { _id: new mongoose.Types.ObjectId(unicodeActor), email: "unicode@example.test", role: "admin", companyCode: unicodeCode, branchId: unicodeBranch }]);
    const now = new Date(1000), scope = { companyCode, branchId: branch, companyId: quotationScopeId(companyCode, branch) };
    await mongoose.connection.db!.collection(quotationCollectionName("quotes")).insertOne({ ...scope, _id: quoteId, kind: "estimate", quoteNumber: "BG-HTTP", customerName: "Khách QA", customerEmail: "", lines: [{ catalogItemId: new ObjectId().toHexString(), name: "Dịch vụ", sku: "DV", quantity: 1.5, unit: "giờ", unitPrice: 100, lineTotal: 150, currency: "VND", attributes: {} }], informationNeeded: [], additionalInformation: {}, informationConfirmed: true, taxRate: 0, taxAmount: 0, taxRateConfirmed: true, shippingFee: 0, shippingFeeConfirmed: true, subtotal: 150, total: 150, currency: "VND", status: "draft", createdBy: manager, createdAt: now, updatedAt: now });
    await mongoose.connection.db!.collection(quotationCollectionName("companyFiles")).insertOne({ ...scope, _id: contractFileId, kind: "contract", originalFilename: "hop-dong.docx", createdAt: now });
    const app = express(); app.use(express.json());
    // Fixture identity stands in for ERP requireAuth; the module runs its real scope and permission middleware.
    app.use((req, _res, next) => { Object.assign(req, { user: actors[String(req.headers["x-test-actor"]) as keyof typeof actors] }); next(); });
    app.use("/api/v1/quotation", quotationRouter);
    const errors: ErrorRequestHandler = (error: Error & { statusCode?: number }, _req, res, next) => { if (res.headersSent) { next(error); return; } res.status(error.statusCode || 500).json({ error: error.message }); };
    app.use(errors);
    server = createServer(app); await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1/quotation`;
  }, 120_000);
  afterAll(async () => { if (server) await new Promise<void>(resolve => server.close(() => resolve())); await mongoose.disconnect(); await mongo?.stop(); });
  afterEach(() => vi.restoreAllMocks());
  const request = (path: string, actor = "manager", init: RequestInit = {}) => fetch(`${base}${path}`, { ...init, headers: { "Content-Type": "application/json", "x-test-actor": actor, ...init.headers } });
  const scope = () => ({ companyCode, branchId: branch, companyId: quotationScopeId(companyCode, branch) });
  const collection = (name: string) => mongoose.connection.db!.collection(quotationCollectionName(name));
  const bypassAiCreditBilling = () => vi.spyOn(aiUsageService, "billAiCall").mockImplementation(async (_kind, _model, action) => action());
  it.each(["customer", "estimate"])("clones an approved %s into an independent draft for a new customer", async kind => {
    const original = await collection("quotes").findOne({ _id: quoteId });
    const queue = vi.spyOn(quotationJobs, "queueQuotationExport").mockResolvedValue({ jobId: String(new ObjectId()), status: "queued" } as never);
    const id = new ObjectId(), key = String(new ObjectId());
    const source = { ...original!, _id: id, kind, status: "approved", approvedAt: new Date(), approvedBy: manager,
      customerPhone: "0999999999", customerEmail: "old@example.org", sourceRequirements: "Riêng cho khách A",
      requestId: "old-request", requestFile: { id: "old-file" }, quoteNumber: "BG-" + id, updatedAt: new Date() };
    await collection("quotes").insertOne(source);
    const path = "/" + (kind === "customer" ? "customer-quotes" : "quotes") + "/" + id + "/clone";
    const post = (actor = "manager", version = source.updatedAt.toISOString()) => request(path, actor, {
      method: "POST", headers: { "If-Unmodified-Since": version },
      body: JSON.stringify({ customerName: "Anh C", idempotencyKey: key, status: "approved", lines: [] }),
    });
    try {
      expect((await post("viewer")).status).toBe(403);
      expect((await post("manager", new Date(0).toISOString())).status).toBe(409);
      const response = await post();
      expect(response.status, await response.clone().text()).toBe(201);
      const { quote } = await response.json();
      expect(quote).toMatchObject({ kind, customerName: "Anh C", customerEmail: "", customerPhone: "", status: "draft",
        lines: original!.lines, total: original!.total, requestId: "" });
      for (const field of ["approvedAt", "approvedBy", "requestFile", "sourceRequirements", "sourceQuote"]) expect(quote[field]).toBeUndefined();
      expect(quote.quoteNumber).not.toBe(source.quoteNumber);
      expect((await (await post()).json()).quote._id).toBe(quote._id);
      const changedRecipient = await request(path, "manager", { method: "POST", headers: { "If-Unmodified-Since": source.updatedAt.toISOString() },
        body: JSON.stringify({ customerName: "Khách khác", idempotencyKey: key }) });
      expect(changedRecipient.status).toBe(409);
      expect(await collection("quotes").findOne({ _id: id })).toEqual(source);
      if (kind === "estimate") expect(queue).toHaveBeenCalledWith("estimate_draft", quote._id);
    } finally {
      queue.mockRestore();
      await collection("quotes").deleteMany({ $or: [{ _id: id }, { idempotencyKey: key }] });
    }
  });

  it("reviews prices before copying, strips notes by default and recalculates draft totals only after opt-in", async () => {
    const queue = vi.spyOn(quotationJobs, "queueQuotationExport").mockResolvedValue({ jobId: String(new ObjectId()), status: "queued" } as never);
    const original = await collection("quotes").findOne({ _id: quoteId });
    const productId = new ObjectId(), id = new ObjectId(), updatedAt = new Date();
    const line = { ...original!.lines[0], catalogItemId: String(productId), attributes: { "Ghi chú": "Riêng cho A" } };
    const source = { ...original!, _id: id, quoteNumber: "BG-CHECK-PRICE", updatedAt, lines: [line], taxRate: 0.1, taxAmount: 15, shippingFee: 5, total: 170 };
    await collection("quotes").insertOne(source);
    await collection("catalogItems").insertOne({ ...scope(), _id: productId, active: true, sku: "DV-COPY", unit: line.unit, currency: line.currency, price: 200 });
    const post = (options: object) => request(`/quotes/${id}/clone`, "manager", {
      method: "POST", headers: { "If-Unmodified-Since": updatedAt.toISOString() },
      body: JSON.stringify({ customerName: "C", idempotencyKey: String(new ObjectId()), ...options }),
    });
    try {
      const { cloneReview } = await (await request(`/quotes/${id}?clonePreview=1`, "manager")).json();
      expect(cloneReview.changes).toMatchObject([{ oldPrice: 100, price: 200 }]);
      const kept = await (await post({})).json();
      expect(kept.quote.lines[0].unitPrice).toBe(100);
      expect(kept.quote.lines[0].attributes).toEqual({});
      expect(kept.quote.shippingFee).toBeNull();
      expect(kept.quote.status).toBe("needs_info");
      const options = { useCurrentPrices: true, priceVersion: cloneReview.version, copyNotes: true, keepShippingFee: true };
      const fresh = await (await post(options)).json();
      expect(fresh.quote).toMatchObject({ subtotal: 300, taxAmount: 30, total: 335,
        lines: [{ attributes: line.attributes, unitPrice: 200, lineTotal: 300 }] });
      await collection("catalogItems").updateOne({ _id: productId }, { $set: { price: 250 } });
      expect((await post(options)).status).toBe(409);
      expect((await post({ priceVersion: cloneReview.version })).status).toBe(409);
      expect(queue).toHaveBeenCalledTimes(2);
    } finally {
      queue.mockRestore();
      await collection("quotes").deleteMany({ $or: [{ _id: id }, { clonedFromId: String(id) }] });
      await collection("catalogItems").deleteOne({ _id: productId });
    }
  });

  it("counts estimates and approved revenue even after export clears fileCreationPending", async () => {
    const source = await collection("quotes").findOne({ _id: quoteId });
    const estimates = [
      { status: "approved", total: 6_346_000 },
      { status: "approved", total: 67_369_500, fileCreationPending: false },
      { status: "draft", total: 17_525_000, fileCreationPending: true },
      { status: "draft", total: 5_017_500 },
      { status: "needs_info", total: 1_500_000 },
    ].map((fields, index) => ({
      ...source, _id: new ObjectId(), kind: "estimate", quoteNumber: `STATS-${index}`,
      createdAt: new Date("2026-12-01T08:00:00Z"), ...fields,
    }));
    await collection("quotes").insertMany(estimates);
    try {
      const response = await request("/quotes?kind=estimate&page=1&from=2026-12-01&to=2026-12-01");
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({
        total: 5,
        stats: { total: 5, approved: 2, drafts: 2, needsInfo: 1, pending: 0, approvedRevenue: 73_715_500 },
      });
    } finally {
      await collection("quotes").deleteMany({ _id: { $in: estimates.map(row => row._id) } });
    }
  });

  it("filters quote lists and statistics by Vietnamese creation dates without crossing branches", async () => {
    const source = await collection("quotes").findOne({ _id: quoteId });
    const ids = [new ObjectId(), new ObjectId(), new ObjectId(), new ObjectId()];
    await collection("quotes").insertMany([
      { ...source, _id: ids[0], quoteNumber: "DATE-START", status: "approved", fileCreationPending: false, createdAt: new Date("2026-10-31T17:00:00.000Z") },
      { ...source, _id: ids[1], quoteNumber: "DATE-BEFORE", status: "approved", fileCreationPending: false, createdAt: new Date("2026-10-31T16:59:59.999Z") },
      { ...source, _id: ids[2], quoteNumber: "DATE-AFTER", status: "approved", fileCreationPending: false, createdAt: new Date("2026-11-30T17:00:00.000Z") },
      { ...source, _id: ids[3], quoteNumber: "DATE-OTHER-BRANCH", branchId: otherBranch, companyId: quotationScopeId(companyCode, otherBranch), status: "approved", fileCreationPending: false, createdAt: new Date("2026-11-15T00:00:00.000Z") },
    ]);
    try {
      for (const pagination of ["", "&page=1"]) {
        const response = await request(`/quotes?kind=estimate&from=2026-11-01&to=2026-11-30${pagination}`);
        expect(response.status).toBe(200);
        const body = await response.json();
        expect(body.quotes.map((quote: any) => quote.quoteNumber)).toEqual(["DATE-START"]);
        if (pagination) { expect(body.total).toBe(1); expect(body.stats.total).toBe(1); }
      }
      expect((await request("/quotes?from=2026-11-01")).status).toBe(400);
      expect((await request("/quotes?from=2026-02-30&to=2026-03-01")).status).toBe(400);
    } finally { await collection("quotes").deleteMany({ _id: { $in: ids } }); }
  });
  it("scopes overview by branch and hides document metrics without their permissions", async () => {
    const viewerResponse = await request("/overview?from=1970-01-01&to=1970-01-01", "viewer");
    expect(viewerResponse.status).toBe(200);
    const viewerOverview = await viewerResponse.json();
    expect(viewerOverview.quotes.total).toBe(1);
    expect(viewerOverview.quotes.values).toEqual([{ currency: "VND", customer: 0, estimate: 150, approvedCustomer: 0, approvedEstimate: 0 }]);
    expect(viewerOverview.contracts).toBeNull();
    expect(viewerOverview.acceptances).toBeNull();
    const otherBranchResponse = await request("/overview?from=1970-01-01&to=1970-01-01", "manager", { headers: { "x-branch-id": otherBranch } });
    expect((await otherBranchResponse.json()).quotes.total).toBe(0);
    expect((await request("/overview?from=1970-02-30&to=1970-02-30")).status).toBe(400);
  });
  const seedEstimate = async () => {
    const original = await collection("quotes").findOne({ _id: quoteId });
    const estimate = { ...original, _id: new ObjectId(), quoteNumber: `REGEN-${new ObjectId()}`, status: "needs_info", taxRate: 0.1, taxRateConfirmed: true, shippingFee: 50, shippingFeeConfirmed: true, informationNeeded: ["Câu hỏi bổ sung: Cần bao nhiêu giờ?"], additionalInformation: {}, templateFillPlan: { edits: [] }, xlsxTemplateFillPlan: { cells: [] }, updatedAt: new Date(1000) };
    await collection("quotes").insertOne(estimate); return estimate as unknown as Quote & { _id: ObjectId };
  };
  const regenerate = (quote: Quote & { _id: ObjectId }, actor = "manager", answers = { "Câu hỏi bổ sung: Cần bao nhiêu giờ?": "4 giờ" }) => request(`/quotes/${quote._id}/recalculate`, actor, { method: "POST", headers: { "If-Unmodified-Since": quote.updatedAt.toISOString() }, body: JSON.stringify({ additionalInformation: answers }) });
  it("regenerates an estimate from answers, preserving snapshot prices, tax and shipping", async () => {
    const estimate = await seedEstimate(), source = new ObjectId();
    await collection("quoteRequests").insertOne({ ...scope(), _id: source, requestText: "Dịch vụ QA", suggestedProducts: [{ name: "Hạng mục cũ", quantity: 1, unit: "cái" }] });
    await collection("quotes").updateOne({ _id: estimate._id }, { $set: { requestId: String(source) } });
    vi.spyOn(aiSubscriptionService, "available").mockResolvedValue(undefined as never);
    bypassAiCreditBilling();
    const ai = vi.spyOn(estimateEngine, "adjustEstimateWithRequirements").mockImplementation(async (quote, prompt) => {
      expect(prompt).toContain("4 giờ"); expect(quote.informationNeeded).toEqual([]);
      return estimateEngine.applyAdjustment(quote, estimateEngine.validateAdjustment({ changes: [{ index: 0, quantity: 4 }], additions: [], questions: [] }, quote.lines.length));
    });
    const response = await regenerate(estimate); expect(response.status).toBe(200);
    const saved = (await response.json()).quote;
    expect(saved).toMatchObject({ status: "draft", subtotal: 400, taxAmount: 40, total: 490, shippingFee: 50, additionalInformation: { "Câu hỏi bổ sung: Cần bao nhiêu giờ?": "4 giờ" }, informationNeeded: [] });
    expect(saved.lines[0]).toMatchObject({ unitPrice: 100, quantity: 4 });
    expect(saved.templateFillPlan).toBeUndefined(); expect(saved.xlsxTemplateFillPlan).toBeUndefined();
    expect(saved.updatedAt).not.toBe(estimate.updatedAt.toISOString());
    expect((await (await request(`/quotes/${estimate._id}`)).json()).quote.informationNeeded).toEqual([]);
    expect((await regenerate(estimate)).status).toBe(409); expect(ai).toHaveBeenCalledOnce();
  });
  it("validates AI permission, answers, revision and document state before calling AI", async () => {
    const estimate = await seedEstimate(); const ai = vi.spyOn(estimateEngine, "adjustEstimateWithRequirements");
    expect((await regenerate(estimate, "editor")).status).toBe(403);
    expect((await request(`/quotes/${estimate._id}/recalculate`, "manager", { method: "POST", body: JSON.stringify({ additionalInformation: {} }) })).status).toBe(428);
    expect((await regenerate(estimate, "manager", {} as never)).status).toBe(422);
    expect((await regenerate(estimate, "manager", { forged: "4" } as never)).status).toBe(400);
    await collection("quotes").updateOne({ _id: estimate._id }, { $set: { status: "approved" } });
    expect((await regenerate(estimate)).status).toBe(409); expect(ai).not.toHaveBeenCalled();
  });
  it("keeps the saved estimate intact when AI fails", async () => {
    const estimate = await seedEstimate(); const before = await collection("quotes").findOne({ _id: estimate._id });
    vi.spyOn(aiSubscriptionService, "available").mockResolvedValue(undefined as never);
    vi.spyOn(estimateEngine, "adjustEstimateWithRequirements").mockRejectedValue(new Error("Provider unavailable"));
    expect((await regenerate(estimate)).status).toBe(422);
    expect(await collection("quotes").findOne({ _id: estimate._id })).toEqual(before);
  });
  it("rejects a late AI result if another tab edits or approves the estimate", async () => {
    const estimate = await seedEstimate();
    vi.spyOn(aiSubscriptionService, "available").mockResolvedValue(undefined as never);
    bypassAiCreditBilling();
    vi.spyOn(estimateEngine, "adjustEstimateWithRequirements").mockImplementation(async quote => {
      await collection("quotes").updateOne({ _id: estimate._id }, { $set: { status: "approved", total: 999, updatedAt: new Date(2000) } });
      return { ...quote, total: 1 };
    });
    expect((await regenerate(estimate)).status).toBe(409);
    expect(await collection("quotes").findOne({ _id: estimate._id })).toMatchObject({ status: "approved", total: 999, additionalInformation: {} });
  });
  const seedProducts = async () => {
    const template = { ...scope(), _id: new ObjectId(), category: "quote", name: "QA", originalFilename: "qa.xlsx", extension: "xlsx" };
    await collection("quoteTemplates").insertOne(template);
    const product = { ...scope(), _id: new ObjectId(), sku: `USD-${new ObjectId()}`, name: "Dịch vụ USD", unit: "giờ", price: 10, currency: "USD", attributes: { "Quy cách": "QA" }, active: true, createdAt: new Date(1000), updatedAt: new Date(1000) };
    await collection("catalogItems").insertOne(product); return { template, product };
  };
  it("updates draft customer information only and rejects stale, invalid and approved changes", async () => {
    const source = await collection("quotes").findOne({ _id: quoteId });
    const id = new ObjectId();
    await collection("quotes").insertOne({ ...source, _id: id, quoteNumber: String(id), kind: "customer", status: "draft",
      customerPhone: "0123", sourceRequirements: "Cũ", templateFillPlan: { old: true } });
    const info = { customerName: "  Khách mới ", customerPhone: "", customerEmail: "test@example.org", sourceRequirements: "Giao sáng" };
    const patch = (revision: string, customerInfo = info, actor = "manager") => request(`/quotes/${id}`, actor, {
      method: "PATCH", headers: { "If-Unmodified-Since": revision }, body: JSON.stringify({ customerInfo }),
    });
    const revision = source!.updatedAt.toISOString();
    expect((await patch(revision, info, "viewer")).status).toBe(403);
    expect((await patch(revision, { ...info, customerName: " " })).status).toBe(422);
    expect((await patch(revision, { ...info, customerEmail: "bad" })).status).toBe(422);
    const result = await patch(revision);
    expect(result.status).toBe(200);
    const { quote } = await result.json();
    expect(quote).toMatchObject({ ...info, customerName: "Khách mới", sourceRequirements: "Cũ" });
    const saved = await collection("quotes").findOne({ _id: id });
    expect(saved!.sourceRequirements).toBe("Cũ");
    expect(saved!.lines).toEqual(source!.lines);
    expect(saved!.templateFillPlan).toBeUndefined();
    expect((await patch(revision)).status).toBe(409);
    await collection("quotes").updateOne({ _id: id }, { $set: { status: "approved" } });
    expect((await patch(quote.updatedAt)).status).toBe(409);
  });
  it("adds current catalog products once to a draft customer quote using their original prices and units", async () => {
    const { product } = await seedProducts();
    const source = await collection("quotes").findOne({ _id: quoteId });
    const id = new ObjectId(), catalogItemId = String(product._id);
    await collection("quotes").insertOne({ ...source, _id: id, quoteNumber: String(id), kind: "customer", status: "draft",
      currency: "USD", subtotal: 0, total: 0, lines: [{ ...source!.lines[0], currency: "USD", lineTotal: 0 }] });
    const item = { catalogItemId, catalogUpdatedAt: product.updatedAt.toISOString(), note: "Giao sáng", unit: "sai", unitPrice: 2 };
    const add = (revision: string, additions: unknown[], actor = "manager") => request(`/quotes/${id}`, actor, {
      method: "PATCH", headers: { "If-Unmodified-Since": revision }, body: JSON.stringify({ customerProduct: { additions } }),
    });
    const revision = source!.updatedAt.toISOString();
    expect((await add(revision, [item], "editor")).status).toBe(403);
    expect((await add(revision, [item, item])).status).toBe(409);
    expect((await add(revision, [{ ...item, catalogUpdatedAt: "old" }])).status).toBe(409);
    const result = await add(revision, [item]);
    expect(result.status).toBe(200);
    const { quote } = await result.json();
    expect(quote.lines).toHaveLength(2);
    expect(quote.lines[1]).toMatchObject({ catalogItemId, unit: "giờ", unitPrice: 10, lineTotal: 0, attributes: { "Ghi chú": "Giao sáng" } });
    expect(quote.total).toBe(0);
    expect((await add(quote.updatedAt, [item])).status).toBe(409);
  });
  it("removes only matching draft products and keeps at least one item", async () => {
    const source = await collection("quotes").findOne({ _id: quoteId });
    const id = new ObjectId();
    await collection("quotes").insertOne({ ...source, _id: id, quoteNumber: String(id), kind: "customer", status: "draft",
      lines: [source!.lines[0]], missingProducts: ["Bơm", "Ống"] });
    const remove = (revision: string, target: object, actor = "manager") => request(`/quotes/${id}`, actor, {
      method: "PATCH", headers: { "If-Unmodified-Since": revision },
      body: JSON.stringify({ customerProduct: { remove: { index: 0, ...target } } }),
    });
    const revision = source!.updatedAt.toISOString();
    const line = { catalogItemId: source!.lines[0].catalogItemId };
    expect((await remove(revision, line, "viewer")).status).toBe(403);
    expect((await remove(revision, { missingName: "Ống" })).status).toBe(409);
    const first = await remove(revision, { missingName: "Bơm" });
    expect(first.status).toBe(200);
    const { quote } = await first.json();
    expect(quote.missingProducts).toEqual(["Ống"]);
    expect((await remove(revision, line)).status).toBe(409);
    const second = await remove(quote.updatedAt, line);
    expect(second.status).toBe(200);
    const saved = await collection("quotes").findOne({ _id: id });
    expect(saved!.lines).toEqual([]);
    expect((await remove(saved!.updatedAt.toISOString(), { missingName: "Ống" })).status).toBe(422);
  });
  it("edits one draft customer product without changing quantities, totals or catalog prices", async () => {
    const { product } = await seedProducts();
    const source = await collection("quotes").findOne({ _id: quoteId });
    const id = new ObjectId(), catalogItemId = String(product._id);
    await collection("quotes").insertOne({ ...source, _id: id, quoteNumber: String(id), kind: "customer", status: "draft",
      subtotal: 0, total: 0, lines: [{ ...source!.lines[0], catalogItemId, quantity: 3, lineTotal: 0 }] });
    const patch = (revision: string, unitPrice: number, actor = "manager") => request(`/quotes/${id}`, actor, {
      method: "PATCH", headers: { "If-Unmodified-Since": revision },
      body: JSON.stringify({ customerProduct: { index: 0, catalogItemId, fields: {
        name: "Ống", unit: "m", unitPrice, description: "Ống dài", note: "Giao sáng", quantity: 99,
      } } }),
    });
    const revision = source!.updatedAt.toISOString();
    expect((await patch(revision, 0, "viewer")).status).toBe(403);
    expect((await patch(revision, -1)).status).toBe(422);
    await collection("generatedExportJobs").insertOne({ ...scope(), sourceId: String(id), kind: "customer_quote",
      status: "completed", fileId: String(new ObjectId()), createdAt: new Date(1000) });
    const result = await patch(revision, 0);
    expect(result.status).toBe(200);
    const { quote } = await result.json();
    expect(quote).toMatchObject({ total: 0, lines: [{ name: "Ống", quantity: 3, unitPrice: 0, unit: "m",
      description: "Ống dài", attributes: { "Ghi chú": "Giao sáng" } }] });
    expect((await patch(revision, 20)).status).toBe(409);
    const latest = await request(`/generated-export-files/latest?sourceId=${id}&kind=customer_quote`);
    expect(await latest.json()).toEqual({ file: null, job: null });
    await collection("quotes").updateOne({ _id: id }, { $set: { status: "approved" } });
    expect((await patch(quote.updatedAt, 20)).status).toBe(409);
    expect(await collection("catalogItems").findOne({ _id: product._id })).toMatchObject({ price: 10 });
  });
  it("edits only the draft snapshot, checks catalog additions, deletes lines and recalculates totals", async () => {
    const { product } = await seedProducts();
    const source = await collection("quotes").findOne({ _id: quoteId });
    const id = new ObjectId();
    await collection("quotes").insertOne({ ...source, _id: id, quoteNumber: String(id), currency: "USD",
      lines: [{ ...source!.lines[0], currency: "USD", attributes: { Màu: "Đỏ" } }], templateFillPlan: { old: true } });
    const existing = { catalogItemId: source!.lines[0].catalogItemId, quantity: 2, product: {
      name: "Lắp đặt", description: "Ngoài trời", unit: "bộ", unitPrice: 25, note: "Giao sáng" } };
    const added = { catalogItemId: String(product._id), catalogUpdatedAt: product.updatedAt.toISOString(), quantity: 3, product: { note: "Giao chiều" } };
    let revision = source!.updatedAt.toISOString();
    const patch = (items: unknown[], actor = "manager") => request(`/quotes/${id}`, actor, {
      method: "PATCH", headers: { "If-Unmodified-Since": revision },
      body: JSON.stringify({ items, editProducts: true, shippingFee: 2, shippingFeeConfirmed: true, taxRate: 0.1, taxRateConfirmed: true }),
    });
    expect((await patch([existing, added], "editor")).status).toBe(403);
    expect((await patch([existing, { ...added, catalogUpdatedAt: new Date(0).toISOString() }])).status).toBe(409);
    expect((await patch([existing, existing])).ok).toBe(false);
    expect((await patch([])).ok).toBe(false);
    expect((await patch([{ ...existing, product: { unitPrice: -1 } }])).ok).toBe(false);
    const saved = await patch([existing, added]);
    expect(saved.status, await saved.clone().text()).toBe(200);
    const { quote } = await saved.json();
    expect(quote).toMatchObject({ subtotal: 80, taxAmount: 8, total: 90, lines: [
      { name: "Lắp đặt", description: "Ngoài trời", unit: "bộ", quantity: 2, unitPrice: 25, attributes: { Màu: "Đỏ", "Ghi chú": "Giao sáng" } },
      { sku: product.sku, unitPrice: 10, lineTotal: 30, attributes: { "Ghi chú": "Giao chiều" } },
    ] });
    expect((await patch([added])).status).toBe(409);
    revision = quote.updatedAt;
    const removed = await patch([{ ...added, product: { note: "", unitPrice: 12 } }]);
    expect((await removed.json()).quote).toMatchObject({ total: 41.6, lines: [{ unitPrice: 12, attributes: {} }] });
    expect((await collection("catalogItems").findOne({ _id: product._id }))?.price).toBe(10);
    const current = await collection("quotes").findOne({ _id: id });
    expect(current?.templateFillPlan).toBeUndefined();
    expect(current?.lines[0].attributes).not.toHaveProperty("Ghi chú");
    revision = current!.updatedAt.toISOString();
    for (const status of ["pending_review", "approved", "rejected"]) {
      await collection("quotes").updateOne({ _id: id }, { $set: { status } });
      expect((await patch([added])).status).toBe(409);
    }
  });
  it("clears a failed catalog search only after every suggested line has a price", async () => {
    const source = await collection("quotes").findOne({ _id: quoteId });
    const id = new ObjectId();
    const warning = "Không có ứng viên phù hợp với các đèn chiếu sáng cảnh quan và phụ kiện điện được yêu cầu.";
    const products = ["Đèn", "Dây điện"].map((name, i) => ({
      informationField: `Sản phẩm cần bổ sung giá #${i + 1}: ${name}`, name, unit: "bộ", quantity: 2, unitPrice: 100,
    }));
    const fields = [warning, ...products.map(row => row.informationField)];
    await collection("quotes").insertOne({ ...source, _id: id, quoteNumber: String(id), status: "needs_info",
      informationNeeded: fields, suggestedProducts: products });
    const patch = (revision: string, supplementalProducts: typeof products) => request(`/quotes/${id}`, "manager", {
      method: "PATCH", headers: { "If-Unmodified-Since": revision },
      body: JSON.stringify({ items: source!.lines, supplementalProducts }),
    });
    const partial = await patch(source!.updatedAt.toISOString(), products.slice(0, 1));
    const first = (await partial.json()).quote;
    expect(first.status).toBe("needs_info");
    expect(first.informationNeeded).toContain(warning);
    const saved = await patch(first.updatedAt, products);
    const { quote } = await saved.json();
    expect(quote.status).toBe("draft");
    expect(quote.informationNeeded).not.toContain(warning);
    const other = "Cần xác nhận điện áp thực tế.";
    await collection("quotes").updateOne({ _id: id }, { $set: { status: "needs_info", informationNeeded: [...fields, other] } });
    const approve = () => request(`/quotes/${id}/approve`, "manager", { method: "POST", body: "{}", headers: { "If-Unmodified-Since": quote.updatedAt } });
    expect((await approve()).status).toBe(409);
    await collection("quotes").updateOne({ _id: id }, { $set: { informationNeeded: fields } });
    const reopened = (await (await request(`/quotes/${id}`)).json()).quote;
    expect(reopened.status).toBe("draft");
    expect((await approve()).status).toBe(200);
  });
  it("adds products to an estimate from a file while preserving unpriced items and pending terms", async () => {
    const { product } = await seedProducts();
    const source = await collection("quotes").findOne({ _id: quoteId });
    const id = new ObjectId();
    const pending = { ...source!.lines[0], currency: "USD", source: "supplemental", catalogItemId: "supplemental:a", priceUnavailable: true, unitPrice: 0, lineTotal: 0 };
    await collection("quotes").insertOne({ ...source, _id: id, quoteNumber: String(id), currency: "USD", status: "needs_info",
      taxRateConfirmed: false, requestFile: { id: String(new ObjectId()), originalFilename: "hang.xlsx" }, lines: [pending] });
    const added = { catalogItemId: String(product._id), catalogUpdatedAt: product.updatedAt.toISOString(), quantity: 4, product: { note: "Giao sáng" } };
    const result = await request(`/quotes/${id}`, "manager", { method: "PATCH", headers: { "If-Unmodified-Since": source!.updatedAt.toISOString() },
      body: JSON.stringify({ editProducts: true, items: [added] }) });
    expect(result.status, await result.clone().text()).toBe(200);
    const current = (await result.json()).quote;
    expect(current).toMatchObject({ status: "needs_info", subtotal: 40, taxRateConfirmed: false, lines: [
      { sku: product.sku, quantity: 4, attributes: { "Ghi chú": "Giao sáng" } }, pending,
    ] });
    const saved = await request("/quotes/" + id, "manager", { method: "PATCH", headers: { "If-Unmodified-Since": current.updatedAt },
      body: JSON.stringify({ editProducts: true, items: [{ catalogItemId: added.catalogItemId, quantity: 4 }],
        supplementalProducts: [{ id: pending.catalogItemId, name: pending.name, unit: pending.unit, quantity: 1, priceUnavailable: true, unitPrice: 0, note: "Chờ giá" },
          { name: "Vận hành", unit: "giờ", quantity: 1, unitPrice: 20 }] }) });
    expect(saved.status, await saved.clone().text()).toBe(200);
    expect((await saved.json()).quote.lines[1]).toMatchObject({ priceUnavailable: true, attributes: { "Ghi chú": "Chờ giá" } });
  });
  it("prices revised and external items in one draft and keeps unpriced lines pending", async () => {
    const { template, product } = await seedProducts();
    const templateId = new ObjectId();
    await collection("quoteTemplates").insertOne({ ...template, _id: templateId, category: "estimate" });
    const post = (items: unknown[]) => request("/quotes/direct", "manager", { method: "POST", body: JSON.stringify({
      customerName: "An", templateId: String(templateId), idempotencyKey: String(new ObjectId()), items,
    }) });
    const outside = { externalName: "Công lắp", unit: "giờ", quantity: 1.5, note: "Tầng 2" };
    const catalog = { catalogItemId: String(product._id), catalogUpdatedAt: product.updatedAt.toISOString(), unit: product.unit, quantity: 2, unitPrice: 12 };
    const saved = await post([{ ...outside, unitPrice: 30 }, catalog]);
    expect(saved.status, await saved.clone().text()).toBe(201);
    expect((await saved.json()).quote).toMatchObject({ total: 69, lines: [
      { source: "supplemental", lineTotal: 45, attributes: { "Ghi chú": "Tầng 2" } }, { unitPrice: 12, lineTotal: 24 },
    ] });
    expect((await collection("catalogItems").findOne({ _id: product._id }))?.price).toBe(10);
    expect((await (await post([outside])).json()).quote).toMatchObject({ status: "needs_info", lines: [{ priceUnavailable: true, quantity: 1.5 }] });
    expect((await post([outside, outside])).status).toBe(422);
    expect((await post([{ ...catalog, unitPrice: -1 }])).status).toBe(422);
  });
  it("prices a standalone estimate without creating a customer quote or request", async () => {
    const { template, product } = await seedProducts();
    const templateId = new ObjectId();
    await collection("quoteTemplates").insertOne({ ...template, _id: templateId, category: "estimate" });
    const body = { customerName: "An", templateId: String(templateId), idempotencyKey: String(new ObjectId()), items: [{ catalogItemId: String(product._id), quantity: 3, note: "Giao sáng", unit: product.unit, catalogUpdatedAt: product.updatedAt.toISOString() }] };
    const post = (data = body) => request("/quotes/direct", "manager", { method: "POST", body: JSON.stringify(data) });
    expect((await post({ ...body, templateId: String(template._id) })).status).toBe(404);
    const created = await post();
    expect(created.status, await created.clone().text()).toBe(201);
    const { quote } = await created.json();
    expect(quote).toMatchObject({ kind: "estimate", requestId: "", total: 30, lines: [{ quantity: 3, attributes: { "Ghi chú": "Giao sáng" }, unitPrice: 10, lineTotal: 30 }] });
    expect(quote.sourceQuote).toBeUndefined();
    expect((await (await post()).json()).quote._id).toBe(quote._id);
    expect(await collection("quotes").countDocuments({ idempotencyKey: body.idempotencyKey })).toBe(1);
  });
  it("enforces v11 estimate gates and custom-template limits by plan", async () => {
    const company = await CompanyModel.findOne({ code: companyCode }).lean();
    const originalSubscription = company?.serviceSubscription;
    const templateCompanyId = scope().companyId;
    const fillers: ObjectId[] = [];
    try {
      await CompanyModel.updateOne({ code: companyCode }, { $set: { serviceSubscription: {
        status: "active", startsAt: new Date(0), expiresAt: new Date(Date.now() + 86400000), assignedBy: "test",
        contract: { revision: "plan-gate-test", pricing: { plan: "basic" } },
      } } });
      const basicUsage = await (await request("/usage")).json();
      expect(basicUsage.templates).toMatchObject({ limit: 0, remaining: 0 });
      expect((await request("/quotes/direct", "manager", { method: "POST", body: "{}" })).status).toBe(403);
      expect((await request("/quotes/from-customer", "manager", { method: "POST", body: "{}" })).status).toBe(403);

      await CompanyModel.updateOne({ code: companyCode }, { $set: { "serviceSubscription.contract.pricing.plan": "advanced" } });
      const advancedUsage = await (await request("/usage")).json();
      expect(advancedUsage.templates.limit).toBe(5);
      const existing = await collection("quoteTemplates").countDocuments({ companyId: templateCompanyId, deletedAt: { $exists: false } });
      const missing = Math.max(0, 5 - existing);
      for (let index = 0; index < missing; index += 1) fillers.push(new ObjectId());
      if (fillers.length) await collection("quoteTemplates").insertMany(fillers.map(_id => ({ _id, companyId: templateCompanyId, createdAt: new Date() })));
      const upload = await request("/quote-template", "manager", {
        method: "POST",
        headers: { "Content-Type": "application/octet-stream" },
        body: new Uint8Array([1]),
      });
      expect(upload.status).toBe(429);
    } finally {
      if (originalSubscription) await CompanyModel.updateOne({ code: companyCode }, { $set: { serviceSubscription: originalSubscription } });
      else await CompanyModel.updateOne({ code: companyCode }, { $unset: { serviceSubscription: 1 } });
      if (fillers.length) await collection("quoteTemplates").deleteMany({ _id: { $in: fillers } });
    }
  });
  it("saves the requirements once and defers export through a retry", async () => {
    const { template, product } = await seedProducts();
    const queue = vi.spyOn(quotationJobs, "queueQuotationExport");
    const idempotencyKey = String(new ObjectId());
    const sourceRequirements = "Camera cho nhà 3 tầng, ngân sách 20 triệu";
    const body = JSON.stringify({ customerName: "Anh Hiệp", templateId: String(template._id), idempotencyKey,
      sourceRequirements, deferExport: true, items: [{ catalogItemId: String(product._id), quantity: 4, note: "Giao chiều", unitPrice: 15, unit: product.unit, catalogUpdatedAt: product.updatedAt.toISOString() }] });
    const create = () => request("/customer-quotes", "manager", { method: "POST", body });
    expect((await create()).status).toBe(201);
    expect((await create()).status).toBe(200);
    const saved = await collection("quotes").find({ ...scope(), idempotencyKey }).toArray();
    expect(saved).toHaveLength(1);
    expect(saved[0].sourceRequirements).toBe(sourceRequirements);
    expect(saved[0].lines[0]).toMatchObject({ quantity: 4, unitPrice: 15, customerPriceEdited: true, attributes: { "Ghi chú": "Giao chiều" } });
    expect(queue).not.toHaveBeenCalled();
  });
  it("captures product currency and attributes and rejects stale or mixed-currency selection", async () => {
    const { template, product } = await seedProducts();
    const queue = vi.spyOn(quotationJobs, "queueQuotationExport").mockResolvedValue({ jobId: String(new ObjectId()), status: "queued" } as never);
    const item = { catalogItemId: String(product._id), quantity: 1, unit: "giờ", catalogUpdatedAt: product.updatedAt.toISOString() };
    const create = (items = [item]) => request("/customer-quotes", "manager", { method: "POST", body: JSON.stringify({ customerName: "QA", templateId: String(template._id), idempotencyKey: String(new ObjectId()), items }) });
    const created = await create(); expect(created.status).toBe(201); const saved = (await created.json()).quote;
    expect(saved.currency).toBe("USD"); expect(saved.lines[0]).toMatchObject({ unitPrice: 10, currency: "USD", catalogAttributes: { "Quy cách": "QA" } });
    await collection("catalogItems").updateOne({ _id: product._id }, { $set: { price: 20, updatedAt: new Date(2000) } });
    expect((await create()).status).toBe(409);
    const vnd = { ...product, _id: new ObjectId(), sku: `VND-${new ObjectId()}`, currency: "VND" }; await collection("catalogItems").insertOne(vnd);
    expect((await create([{ ...item, catalogUpdatedAt: new Date(2000).toISOString() }, { ...item, catalogItemId: String(vnd._id) }])).status).toBe(422);
    expect((await collection("quotes").findOne({ _id: new ObjectId(saved._id) }))?.lines[0].unitPrice).toBe(10);
    const estimateTemplateId = new ObjectId(); await collection("quoteTemplates").insertOne({ ...template, _id: estimateTemplateId, category: "estimate" });
    const missingRequirements = await request("/quotes/from-customer", "manager", { method: "POST", body: JSON.stringify({ sourceQuoteId: saved._id, templateId: String(estimateTemplateId), idempotencyKey: String(new ObjectId()) }) });
    expect(missingRequirements.status).toBe(400);
    const requirement = "Lắp đặt trọn gói, giao hàng tại Hà Nội trước ngày 30/11.";
    vi.spyOn(aiSubscriptionService, "available").mockResolvedValue(undefined as never);
    const adjust = vi.spyOn(estimateEngine, "adjustEstimateWithRequirements").mockImplementation(async estimate => estimate);
    bypassAiCreditBilling();
    const converted = await request("/quotes/from-customer", "manager", { method: "POST", body: JSON.stringify({ sourceQuoteId: saved._id, templateId: String(estimateTemplateId), sourceRequirements: requirement, idempotencyKey: String(new ObjectId()) }) });
    expect(converted.status).toBe(201); const estimate = (await converted.json()).quote;
    expect(estimate).toMatchObject({ currency: "USD", subtotal: 10, total: 10, sourceRequirements: requirement }); expect(estimate.lines[0].unitPrice).toBe(10);
    expect(adjust).toHaveBeenCalledOnce();
    expect(queue).toHaveBeenCalledOnce();
  });
  it("uses only current active catalog products when creating estimates and keeps saved prices", async () => {
    const { template, product } = await seedProducts(), source = new ObjectId();
    await collection("quoteRequests").insertOne({ ...scope(), _id: source, analyzedAt: new Date(), template: { id: String(template._id), originalFilename: "qa.xlsx" }, requestText: "QA", customerName: "QA", customerEmail: "", items: [{ catalogItemId: String(product._id), attributes: {} }], missingFields: [], suggestedProducts: [] });
    const create = (items: unknown[]) => request("/quotes", "manager", { method: "POST", body: JSON.stringify({ requestId: String(source), customerName: "QA", idempotencyKey: String(new ObjectId()), items }) });
    const item = { catalogItemId: String(product._id), quantity: 2, unit: "giờ", catalogUpdatedAt: product.updatedAt.toISOString() };
    expect((await create([item, item])).status).toBe(400);
    const response = await create([{ ...item, note: "Giao chiều" }]); expect(response.status).toBe(201); const saved = (await response.json()).quote;
    expect(saved.lines[0].attributes["Ghi chú"]).toBe("Giao chiều");
    expect(saved).toMatchObject({ currency: "USD", subtotal: 20 });
    await collection("catalogItems").updateOne({ _id: product._id }, { $set: { price: 100, updatedAt: new Date(2000) } });
    expect((await create([item])).status).toBe(409);
    await collection("catalogItems").updateOne({ _id: product._id }, { $set: { deletedAt: new Date() } });
    expect((await create([{ ...item, catalogUpdatedAt: new Date(2000).toISOString() }])).status).toBe(409);
    expect((await (await request(`/quotes/${saved._id}`)).json()).quote.lines[0].unitPrice).toBe(10);
  });
  it("requires an ERP session", async () => { expect((await request("/quotes", "unknown")).status).toBe(401); });
  it("accepts a Unicode company code in the query while rejecting cross-company access", async () => {
    expect((await request(`/budget-plans?companyCode=${encodeURIComponent(unicodeCode)}`, "unicode")).status).toBe(200);
    expect((await request(`/budget-plans?companyCode=${encodeURIComponent(unicodeCode)}`, "manager")).status).toBe(403);
  });
  const seedBudget = async (missingProducts: string[] = [], questions: string[] = []) => {
    const id = new ObjectId();
    await mongoose.connection.db!.collection(quotationCollectionName("budgetPlans")).insertOne({ _id: id, companyCode, branchId: branch, companyId: quotationScopeId(companyCode, branch), input: { description: "QA", budget: 1000 }, result: { scope: "QA", budget: 1000, currency: "VND", lines: [{ catalogItemId: "budget-product", sku: "QA", name: "QA", unit: "cái", unitPrice: 100, quantity: 1, lineTotal: 100, currency: "VND", reason: "QA" }], questions, assumptions: [], missingProducts }, createdAt: new Date(1000) });
    return id;
  };
  it("upgrades a legacy budget revision on save and rejects the other tab's stale edit", async () => {
    const id = await seedBudget();
    const listing = await (await request("/budget-plans", "editor")).json();
    const revision = listing.plans.find((plan: { id: string }) => plan.id === String(id)).updatedAt;
    expect(revision).toBe(new Date(1000).toISOString());
    const patch = (quantity: number) => request(`/budget-plans/${id}`, "editor", { method: "PATCH", headers: { "If-Unmodified-Since": revision }, body: JSON.stringify({ action: "quantity", catalogItemId: "budget-product", quantity }) });
    const saved = await patch(2); expect(saved.status).toBe(200); expect((await saved.json()).updatedAt).not.toBe(revision);
    expect((await patch(3)).status).toBe(409);
    expect((await mongoose.connection.db!.collection(quotationCollectionName("budgetPlans")).findOne({ _id: id }))?.result.lines[0].quantity).toBe(2);
  });
  it("requires every budget clarification before recalculation", async () => {
    const questions = ["Cần bao nhiêu bóng đèn?", "Camera lắp ở khu vực nào?"];
    const id = await seedBudget([], questions);
    const recalculate = await request(`/budget-plans/${id}`, "editor", { method: "PATCH", body: JSON.stringify({ action: "recalculate" }) });
    expect(recalculate.status).toBe(422);
    const partial = await request(`/budget-plans/${id}`, "editor", { method: "PATCH", body: JSON.stringify({ action: "answers", answers: { [questions[0]!]: "12" } }) });
    expect(partial.status).toBe(422);
    const saved = await collection("budgetPlans").findOne({ _id: id });
    expect(saved?.result.questions).toEqual(questions);
  });
  it("hides repeated questions on existing budget plans and saves the deduplicated list", async () => {
    const questions = [
      "Wi-Fi hiện có modem/router và đường mạng ở các tầng chưa? Nhà có sẵn dây mạng không?",
      "Nhà đã có modem/router, đường mạng hoặc dây mạng giữa các tầng chưa?",
      "Cần camera ở những vị trí nào, trong nhà hay ngoài trời; có cần ghi hình liên tục và lưu trữ trong bao lâu không?",
      "Dự kiến lắp camera ở những vị trí nào, trong nhà hay ngoài trời, và cần lưu hình trong bao lâu?",
    ];
    const id = await seedBudget([], questions);
    const listing = await (await request("/budget-plans", "editor")).json();
    const savedPlan = listing.plans.find((plan: { id: string }) => plan.id === String(id));
    expect(savedPlan.result.questions).toHaveLength(2);
    const patch = await request(`/budget-plans/${id}`, "editor", { method: "PATCH", body: JSON.stringify({ action: "quantity", catalogItemId: "budget-product", quantity: 2 }) });
    expect((await patch.json()).result.questions).toHaveLength(2);
    expect((await collection("budgetPlans").findOne({ _id: id }))?.result.questions).toHaveLength(2);
  });
  it("does not allow a quote editor to create price-book products through a budget", async () => {
    const id = await seedBudget(["Mục thiếu"]);
    const response = await request(`/budget-plans/${id}`, "editor", { method: "PATCH", body: JSON.stringify({ action: "missing", name: "Mục thiếu", quantity: 1, newProduct: { sku: "NO-PERMISSION", name: "Mục thiếu", unit: "cái", price: 100 } }) });
    expect(response.status).toBe(403);
    expect(await mongoose.connection.db!.collection(quotationCollectionName("catalogItems")).countDocuments({ sku: "NO-PERMISSION" })).toBe(0);
  });
  it("rejects missing AI permission before persisting a customer quote", async () => {
    const response = await request("/customer-quotes", "editor", { method: "POST", body: JSON.stringify({ customerName: "QA", templateId: String(new ObjectId()), idempotencyKey: "unauthorized-create", items: [] }) });
    expect(response.status).toBe(403);
    expect(await mongoose.connection.db!.collection(quotationCollectionName("quotes")).countDocuments({ idempotencyKey: "unauthorized-create" })).toBe(0);
  });
  it("works with only quotation enabled and lists its own price book", async () => {
    expect((await request("/catalog")).status).toBe(200);
    expect((await request("/erp/products")).status).toBe(404);
    expect((await request(`/quotes/${quoteId}`)).status).toBe(200);
  });
  it("does not find documents in another branch", async () => {
    expect((await request(`/quotes/${quoteId}`, "manager", { headers: { "x-branch-id": otherBranch } })).status).toBe(404);
    expect((await request(`/quotes/${quoteId}`, "viewer", { headers: { "x-branch-id": otherBranch } })).status).toBe(403);
  });
  it("separates read access from approval and commercial files", async () => {
    expect((await request(`/quotes/${quoteId}/approve`, "viewer", { method: "POST", body: "{}" })).status).toBe(403);
    expect((await request(`/files/${contractFileId}/download`, "viewer")).status).toBe(403);
    const listing = await request("/files", "viewer"); expect((await listing.json()).files).toEqual([]);
  });
  it("rejects stale approval and keeps an approved quote for reference", async () => {
    expect((await request(`/quotes/${quoteId}/approve`, "manager", { method: "POST", body: "{}", headers: { "If-Unmodified-Since": new Date(0).toISOString() } })).status).toBe(409);
    const approved = await request(`/quotes/${quoteId}/approve`, "manager", { method: "POST", body: "{}", headers: { "If-Unmodified-Since": new Date(1000).toISOString() } });
    expect(approved.status).toBe(200); const approvedQuote = (await approved.json()).quote;
    expect(approvedQuote.status).toBe("approved");
    expect((await request(`/quotes/${quoteId}`, "manager", { method: "DELETE" })).status).toBe(409);
    expect((await request(`/quotes/${quoteId}/return-to-draft`, "editor", { method: "POST", body: "{}" })).status).toBe(403);
    expect((await request(`/quotes/${quoteId}/return-to-draft`, "manager", { method: "POST", body: "{}", headers: { "If-Unmodified-Since": new Date(0).toISOString() } })).status).toBe(409);
    const returned = await request(`/quotes/${quoteId}/return-to-draft`, "manager", { method: "POST", body: "{}", headers: { "If-Unmodified-Since": approvedQuote.updatedAt } });
    expect(returned.status).toBe(200);
    expect((await returned.json()).quote).toMatchObject({ status: "draft" });
    expect(await collection("quotes").findOne({ _id: quoteId })).not.toHaveProperty("approvedBy");
  });
  it("returns success after saving an edited price-book row with the loaded revision", async () => {
    const id = new ObjectId(), revision = new Date(1000);
    const item = { companyCode, branchId: branch, companyId: quotationScopeId(companyCode, branch), sku: "EDIT-HTTP", name: "Hàng kiểm thử", description: "", unit: "cái", price: 100, currency: "VND", active: true, attributes: {}, createdAt: revision, updatedAt: revision };
    await mongoose.connection.db!.collection(quotationCollectionName("catalogItems")).insertOne({ _id: id, ...item });
    const updated = await request(`/catalog/${id}`, "manager", { method: "PATCH", headers: { "If-Unmodified-Since": revision.toISOString() }, body: JSON.stringify({ ...item, price: 120 }) });
    expect(updated.status).toBe(200);
    expect((await updated.json()).item.price).toBe(120);
    const stale = await request(`/catalog/${id}`, "manager", { method: "PATCH", headers: { "If-Unmodified-Since": revision.toISOString() }, body: JSON.stringify({ ...item, price: 150 }) });
    expect(stale.status).toBe(409);
    expect((await mongoose.connection.db!.collection(quotationCollectionName("catalogItems")).findOne({ _id: id }))?.price).toBe(120);
  });
  it("replays single-product delete and restore requests without changing the product twice", async () => {
    const creation = await request("/catalog", "manager", { method: "POST", headers: { "Idempotency-Key": "http-create-replay" }, body: JSON.stringify({ sku: "HTTP-REPLAY", name: "QA", unit: "cái", price: 100, currency: "VND" }) });
    expect(creation.status).toBe(201); const item = (await creation.json()).item;
    const remove = () => request(`/catalog/${item._id}`, "manager", { method: "DELETE", headers: { "If-Unmodified-Since": item.updatedAt, "Idempotency-Key": "http-delete-replay" } });
    const first = await remove(); expect(first.status).toBe(200); const deleted = (await first.json()).items[0];
    expect((await remove()).status).toBe(200);
    const restore = () => request(`/catalog/${item._id}/restore`, "manager", { method: "POST", headers: { "If-Unmodified-Since": deleted.updatedAt, "Idempotency-Key": "http-restore-replay" }, body: "{}" });
    expect((await restore()).status).toBe(200); expect((await restore()).status).toBe(200);
    expect((await mongoose.connection.db!.collection(quotationCollectionName("catalogItems")).findOne({ _id: new ObjectId(item._id) }))?.active).toBe(false);
  });
  it("completes the approved estimate, contract and partial acceptance lifecycle with immutable final documents", async () => {
    const quote = await mongoose.connection.db!.collection(quotationCollectionName("quotes")).findOne({ _id: quoteId });
    const id = new ObjectId();
    await mongoose.connection.db!.collection(quotationCollectionName("quotes")).insertOne({ ...quote, _id: id, quoteNumber: "BG-WORKFLOW", status: "draft" });
    const values = { quoteId: String(id), customerName: "Bên mua", customerAddress: "Hà Nội", customerRepresentative: "B", companyName: "Bên bán", companyAddress: "Hà Nội", companyRepresentative: "A", scope: "Dịch vụ", projectName: "Dự án", projectAddress: "Hà Nội", deliverables: "Hồ sơ", paymentTerms: "Sau nghiệm thu", deliveryTerms: "Trong tháng", signingPlace: "Hà Nội", signedDate: "2026-11-06", depositAmount: 0, bankDetails: "", otherTerms: "", customerEmail: "", customerPhone: "", customerTaxId: "", companyTaxId: "", companyPhone: "", companyEmail: "" };
    const post = (path: string, body: unknown, revision?: string, method = "POST") => request(path, "manager", { method, body: JSON.stringify(body), ...(revision ? { headers: { "If-Unmodified-Since": revision } } : {}) });
    expect((await post("/contracts", values)).status).toBe(409);
    expect((await post(`/quotes/${id}/approve`, {})).status).toBe(200);
    expect((await post("/contracts", { ...values, depositAmount: 151 })).status).toBe(400);
    const createdResponse = await post("/contracts", values); expect(createdResponse.status).toBe(201);
    const created = (await createdResponse.json()).contract;
    const duplicate = await post("/contracts", values); expect(duplicate.status).toBe(200); expect((await duplicate.json()).contract._id).toBe(created._id);
    const acceptanceValues = { contractId: created._id, acceptedDate: "2026-11-06", location: "Hà Nội", result: "Đạt", notes: "", startTime: "09:00", endTime: "10:00", handoverDetails: "Hồ sơ", qualityAssessment: "Đạt", paymentDueDays: 7, lines: [{ lineIndex: 0, acceptedQuantity: 1, acceptedDetails: "Nghiệm thu nguyên vẹn" }] };
    expect((await post("/acceptance-records", acceptanceValues)).status).toBe(409);
    const documentInfo = { ...values, customerName: "Khách hợp đồng", scope: "Không sửa", status: "signed" };
    const contractPath = "/contracts/" + created._id;
    expect((await post(contractPath, { documentInfo: { ...documentInfo, customerEmail: "bad" } }, created.updatedAt, "PATCH")).status).toBe(422);
    const updated = (await (await post(contractPath, { documentInfo }, created.updatedAt, "PATCH")).json()).contract;
    expect(updated).toMatchObject({ customerName: "Khách hợp đồng", scope: values.scope, status: "draft" });
    const changedResponse = await post(`/contracts/${created._id}`, { ...values, scope: "Phạm vi đã sửa" }, updated.updatedAt, "PATCH"); expect(changedResponse.status).toBe(200);
    const changed = (await changedResponse.json()).contract;
    expect((await post(`/contracts/${created._id}/sign`, { signedDate: "2026-11-06" }, created.updatedAt)).status).toBe(409);
    expect((await post(`/contracts/${created._id}/sign`, { signedDate: "2026-11-06" }, changed.updatedAt)).status).toBe(200);
    expect((await post(`/contracts/${created._id}`, values, undefined, "PATCH")).status).toBe(409);
    expect((await post("/acceptance-records", { ...acceptanceValues, lines: [{ lineIndex: 0, acceptedQuantity: 2 }] })).status).toBe(400);
    expect((await post("/acceptance-records", { ...acceptanceValues, acceptedDate: "2026-11-05" })).status).toBe(400);
    const acceptedResponse = await post("/acceptance-records", { ...acceptanceValues, settlementAmount: 1000, amountPaid: 1000 }); expect(acceptedResponse.status).toBe(201);
    const accepted = (await acceptedResponse.json()).record;
    expect(accepted).toMatchObject({ settlementAmount: created.total, amountPaid: created.depositAmount, lines: acceptanceValues.lines });
    const acceptancePath = "/acceptance-records/" + accepted._id;
    const acceptanceInfo = { documentInfo: { ...documentInfo, customerName: "Khách nghiệm thu" } };
    const revised = (await (await post(acceptancePath, acceptanceInfo, accepted.updatedAt, "PATCH")).json()).record;
    expect(revised.documentInfo.customerName).toBe("Khách nghiệm thu");
    expect((await (await request(acceptancePath)).json()).contract.customerName).toBe("Khách hợp đồng");
    vi.spyOn(config, "cloudinary", "get").mockReturnValue({ cloudName: "test", apiKey: "test", apiSecret: "test" });
    const upload = vi.spyOn(cloudinary, "uploadCompanyFile").mockResolvedValue({
      publicId: "qa/acceptance", assetId: "qa-asset", resourceType: "raw",
    });
    const acceptanceFileResponse = await request(`/acceptance-records/${accepted._id}/docx`);
    expect(acceptanceFileResponse.status).toBe(200);
    const bytes = Buffer.from(await acceptanceFileResponse.arrayBuffer());
    expect(upload).toHaveBeenCalledTimes(1);
    expect(upload.mock.calls[0][0]).toEqual(bytes);
    const stored = await collection("companyFiles").findOne({ publicId: "qa/acceptance" });
    expect(stored).toMatchObject({ bytes: bytes.length, companyId: scope().companyId });
    const acceptanceDocument = new PizZip(bytes).file("word/document.xml")?.asText() || "";
    const acceptanceDocumentText = acceptanceDocument.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">");
    expect(acceptanceDocumentText).toContain("Dịch vụ");
    expect(acceptanceDocumentText).toContain("Khách nghiệm thu");
    expect(acceptanceDocumentText).toContain("1.5");
    expect(acceptanceDocumentText).toContain("Nghiệm thu nguyên vẹn");
    expect(acceptanceDocumentText).toContain(`${created.total.toLocaleString("vi-VN")} VND`);
    expect(acceptanceDocumentText).toContain(`${created.depositAmount.toLocaleString("vi-VN")} VND`);
    const editedResponse = await post(`/acceptance-records/${accepted._id}`, { ...acceptanceValues, settlementAmount: accepted.settlementAmount, amountPaid: 30 }, revised.updatedAt, "PATCH"); expect(editedResponse.status).toBe(200);
    const edited = (await editedResponse.json()).record;
    expect((await post(`/acceptance-records/${accepted._id}/complete`, {}, accepted.updatedAt)).status).toBe(409);
    expect((await post(`/acceptance-records/${accepted._id}/complete`, {}, edited.updatedAt)).status).toBe(200);
    expect((await post(`/acceptance-records/${accepted._id}`, acceptanceValues, undefined, "PATCH")).status).toBe(409);
    expect((await post(`/acceptance-records/${accepted._id}/complete`, {})).status).toBe(409);
  });
});
