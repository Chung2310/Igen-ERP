import { afterAll, beforeAll, expect, it, vi } from "vitest";
import express, { type RequestHandler } from "express";
import type { Server } from "node:http";
import mongoose from "mongoose";
import PizZip from "pizzip";
import { ResourceItemModel } from "../../../../model/resource-item.model";
import { cloudinaryService } from "../../../../service/cloudinary.service";
vi.mock("../../../../service/cloudinary.service", () => ({ cloudinaryService: {
  uploadPrivateRaw: vi.fn(async (_bytes, _folder, name) => ({ publicId: name })),
  deleteRawAsset: vi.fn(),
} }));
import { MongoMemoryReplSet } from "mongodb-memory-server";
import { attachLeadContracts, legalContractRouter } from "./legal-contract.router";
import { CRMTicketModel } from "../model/crm-ticket.model";
import { FinanceDebtModel } from "../../../finance/models/financial-reporting.model";
import { ReceivableModel } from "../../../finance/models/receivable.model";
import { ReceivableEntryModel } from "../../../finance/models/receivable-entry.model";
import { financeDebts } from "../../../finance/services/management.service";
import { financialReportingService } from "../../../finance/services/financial-reporting.service";
import { financeToday } from "../../../finance/services/financial-calculations";
import { FinanceClosedPeriodModel } from "../../../finance/models/finance-treasury.model";

vi.mock("../../../../middleware/auth", () => ({
  requirePermission: () => ((_req, _res, next) => next()) as RequestHandler,
  getEffectivePermissions: () => new Set(["*"]), hasAnyPermission: () => true,
}));
vi.mock("../../../../middleware/require-module", () => ({
  requireModule: () => ((_req, _res, next) => next()) as RequestHandler,
}));
let db: MongoMemoryReplSet, server: Server, url: string;
const scope = { companyCode: "FIRM", branchId: new mongoose.Types.ObjectId().toString() };
beforeAll(async () => {
  db = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(db.getUri());
  await Promise.all(Object.values(mongoose.models).map(m => m.init()));
  const id = new mongoose.Types.ObjectId();
  await CRMTicketModel.collection.insertOne({ _id: id, companyCode: scope.companyCode });
  const app = express();
  app.use(express.json(), (req, _res, next) => {
    Object.assign(req, { user: { ...scope, id: "admin", role: req.headers.role || "admin", companyCode: req.headers.company || scope.companyCode } });
    next();
  }, legalContractRouter);
  await new Promise<void>(resolve => { server = app.listen(0, "127.0.0.1", resolve); });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error();
  url = `http://127.0.0.1:${address.port}/leads/${id}/legal-contract`;
}, 120000);
afterAll(async () => { server?.close(); await mongoose.disconnect(); await db?.stop(); });
function send(path: string, body: unknown) {
  return fetch(url + path, { method: path === "/sign" ? "POST" : "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
}
it("archives separate uploads in iGen Drive, restores fees and validates contract totals", async () => {
  const company = "LIBRARY";
  const makeLead = async () => {
    const _id = new mongoose.Types.ObjectId();
    await CRMTicketModel.collection.insertOne({ companyCode: company, _id });
    return url.replace(/leads\/[^/]+/, "leads/" + _id);
  };
  const base = await makeLead(), other = await makeLead();
  const template = "{{so}} {{khach}} {{dich_vu}} {{bang_phi}} {{phi}}";
  function upload(shared: boolean, role = "admin") {
    const body = new FormData();
    body.append("file", new Blob([template]), "Luật.txt");
    return fetch(base + "/templates?shared=" + shared, { method: "POST", headers: { company, role }, body });
  }
  expect((await upload(true, "manager")).status).toBe(403);
  const first = await (await upload(true)).json();
  const second = await (await upload(false)).json();
  expect(first.entry.id).not.toBe(second.entry.id);
  expect(await ResourceItemModel.countDocuments({ companyCode: company, storageAccess: "authenticated", type: "file" })).toBe(2);
  const read = (path: string) => fetch(path, { headers: { company } });
  expect((await (await read(other)).json()).data.history).toEqual([first.entry]);
  expect((await read(other + "/templates/" + second.entry.id)).status).toBe(404);
  const fees = [{ name: "A", kind: "fixed", value: 1000, quantity: 1 },
    { name: "B", kind: "unit", value: 500, quantity: 3 }, { name: "C", kind: "percent", value: 2.5, quantity: 1 }];
  const put = (path: string, input: object, role = "admin") => fetch(base + path, {
    method: "PUT", headers: { company, role, "Content-Type": "application/json" }, body: JSON.stringify(input),
  });
  const source = { template, source: "history", historyId: first.entry.id };
  const trial = { ...source, template: template + " {{phi_1}} {{phi_chu}}", fees: fees.slice(0,1),
    number: "DEMO", customer: "QA", service: "DV", phone: "", address: "", basis: 0, revision: 0, version: 0 };
  expect((await put("", trial, "manager")).status).toBe(409);
  const testDraft = await fetch(other, { method: "PUT", headers: { company, "Content-Type": "application/json" }, body: JSON.stringify(trial) });
  const trialState = (await testDraft.json()).data;
  expect(trialState.policy).toBeNull();
  expect(trialState.contract.document).toContain("1.000 Một nghìn đồng chẵn");
  const mapped = template + " {{them:Số căn cước}}";
  expect((await put("/policy", { ...source, template: mapped, fixed: 0, rate: 0, days: 10, fees, revision: 0 })).status).toBe(200);
  expect(await (await read(base + "/templates/" + first.entry.id)).json()).toMatchObject({ fees, template: mapped });
  const fields = { ...source, number: "H01", customer: "An", service: "DV", phone: "", address: "", basis: 100020, revision: 1, version: 0 };
  expect((await put("", { ...fields, fees }, "manager")).status).toBe(403);
  expect((await put("", { ...fields, fees: [{ ...fees[0], value: -1 }] })).status).toBe(400);
  expect((await put("", { ...fields, template: mapped })).status).toBe(400);
  const saved = (await (await put("", { ...fields, template: mapped, extra: [{label:"Số căn cước", value:"00123"}] })).json()).data.contract;
  expect(saved.document).toContain("00123");
  expect(saved.total).toBe(5001);
  expect(saved.document).toContain("B (3 × 500): 1.500 đồng");
  vi.mocked(cloudinaryService.uploadPrivateRaw).mockRejectedValueOnce(new Error("offline"));
  expect((await upload(true)).status).toBe(503);
  expect((await (await read(base)).json()).data.history).toHaveLength(2);
}, 30000);

it("freezes the reviewed fee and posts one scoped receivable only on signing", async () => {
  expect((await fetch(url, { headers: { company: "OTHER" } })).status).toBe(404);
  const policy = { template: "{{so}} {{khach}} {{dich_vu}} {{phi}}", fixed: 50000, rate: 2.5, days: 10, revision: 0 };
  const configured = await send("/policy", policy);
  expect(configured.status).toBe(200);
  const savedPolicy = (await configured.json()).data.policy;
  expect(savedPolicy).toEqual({ ...policy, revision: 1 });
  const fields = { number: "HD01", customer: "An", phone: "", address: "", service: "Tư vấn", basis: 1000020, revision: 1, version: 0 };
  expect((await send("", { ...fields, total: 1 })).status).toBe(400);
  const saved = await send("", fields);
  expect((await saved.json()).data.contract.document).toBe("HD01 An Tư vấn 75.001");
  const user = { ...scope, id: "staff", role: "manager", email: "staff@example.test" };
  const row = { _id: url.split("/").at(-2) };
  const summary = { number: "HD01", branchId: scope.branchId, signed: false };
  await attachLeadContracts(user, scope.branchId, [row]);
  expect(row).toEqual({ _id: row._id, legalContract: summary });
  await expect(attachLeadContracts(user, "other", [row])).rejects.toMatchObject({ status: 403 });
  const other = { _id: row._id };
  await attachLeadContracts({ ...user, companyCode: "OTHER" }, scope.branchId, [other]);
  expect(other).not.toHaveProperty("legalContract");
  expect(await ReceivableModel.countDocuments()).toBe(0);
  expect(await FinanceDebtModel.countDocuments()).toBe(0);
  expect((await send("/policy", { ...savedPolicy, fixed: 90000 })).status).toBe(200);
  const sign = () => send("/sign", { version: 1 });
  await FinanceClosedPeriodModel.collection.insertOne({ ...scope, month: "2099-01", status: "closed" });
  expect((await sign()).status).toBe(409);
  expect(await ReceivableModel.countDocuments()).toBe(0);
  expect(await FinanceDebtModel.countDocuments()).toBe(0);
  await FinanceClosedPeriodModel.deleteMany(scope);
  expect((await Promise.all([sign(), sign()])).map(r => r.status)).toEqual([200, 200]);
  await attachLeadContracts(user, scope.branchId, [row]);
  expect(row).toEqual({ _id: row._id, legalContract: { ...summary, signed: true } });
  expect(await FinanceDebtModel.countDocuments()).toBe(0);
  const debts = await ReceivableModel.find().lean();
  expect(debts).toHaveLength(1);
  expect(debts[0]).toMatchObject({ ...scope, sourceType: "legal_contract", customerName: "An", originalAmount: 75001, balance: 75001, sourceCode: "HD01" });
  expect(Date.parse(financeToday(debts[0].dueDate)) - Date.parse(financeToday(debts[0].occurredAt))).toBe(864000000);
  expect(await ReceivableEntryModel.countDocuments({ ...scope, type: "charge", amount: 75001 })).toBe(1);
  expect((await financeDebts(scope)).receivables).toHaveLength(1);
  expect((await financialReportingService.debts(scope)).items).toHaveLength(1);
  expect((await send("", { ...fields, revision: 2, version: 1 })).status).toBe(409);
}, 30000);

it("edits uploaded Word templates, isolates drafts and keeps the signed Word file after replacing the company template", async () => {
  const company = "WORD";
  const id = new mongoose.Types.ObjectId();
  await CRMTicketModel.collection.insertOne({ _id: id, companyCode: company });
  const base = url.replace(/leads\/[^/]+/, "leads/" + id);
  const zip = new PizZip();
  const ns = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
  zip.file("[Content_Types].xml", "<Types/>");
  zip.file("word/document.xml", `<w:document xmlns:w="${ns}"><w:body>
    <w:p><w:r><w:t>Số {{so}}</w:t></w:r></w:p>
    <w:tbl><w:tr><w:tc><w:p><w:r><w:rPr><w:b/></w:rPr><w:t>{{kh</w:t></w:r><w:r><w:t>ach}} (A)</w:t></w:r></w:p></w:tc></w:tr></w:tbl>
    <w:p><w:r><w:t>{{dich_vu}} - {{phi}}</w:t></w:r></w:p>
    </w:body></w:document>`);
  zip.file("word/header1.xml", `<w:hdr xmlns:w="${ns}"><w:p><w:r><w:t>Công ty luật</w:t></w:r></w:p></w:hdr>`);
  const form = (payload?: object) => {
    const body = new FormData();
    body.append("file", new Blob([zip.generate({ type: "arraybuffer" })]), "Mẫu.docx");
    if (payload) body.append("payload", JSON.stringify(payload));
    return body;
  };
  const put = (path: string, payload: object) => fetch(base + path, {
    method: "PUT", headers: { company, "content-type": "application/json" }, body: JSON.stringify(payload),
  });
  const preview = await fetch(base + "/inspect", { method: "POST", headers: { company }, body: form() });
  const { template } = await preview.json();
  expect(template).toBe("Số {{so}}\n{{khach}} (A)\n{{dich_vu}} - {{phi}}\nCông ty luật");
  const settings = { fixed: 1000, rate: 0, revision: 0, days: 2, source: "upload", template: template.replace("Số", "HĐ") };
  expect((await fetch(base + "/policy", { method: "PUT", headers: { company, role: "user" }, body: form(settings) })).status).toBe(403);
  const configured = await fetch(base + "/policy", { method: "PUT", headers: { company }, body: form(settings) });
  const state = (await configured.json()).data;
  expect(state.policy.wordName).toBe("Mẫu.docx");
  const historyId = state.history[0].id;
  const original = await fetch(base + "/templates/" + historyId + "?download=true", { headers: { company } });
  expect(new PizZip(await original.arrayBuffer()).file("word/document.xml")!.asText()).toContain("Số {{so}}");
  const fields = { number: "L01", customer: "An & Hà", service: "Tư vấn", address: "", phone: "", basis: 0, revision: 1, version: 0 };
  expect((await put("", { ...fields, template: settings.template + "\nthêm" })).status).toBe(400);
  const draft = await put("", { ...fields, source: "history", historyId, template: settings.template });
  const snapshot = (await draft.json()).data.contract;
  expect(snapshot.word).toBeUndefined();
  expect(snapshot.policy.wordName).toBe("Mẫu.docx");
  expect((await put("", { ...fields, version: 1, source: "draft", template: settings.template.replace("(A)", "(B)") })).status).toBe(200);
  const signed = await fetch(base + "/sign", { method: "POST", headers: { company, "content-type": "application/json" }, body: JSON.stringify({ version: 2 }) });
  expect(signed.status).toBe(200);
  const changed = await put("/policy", { ...settings, revision: 1, source: "text", template: "{{so}} {{khach}} {{dich_vu}} {{phi}}" });
  expect((await changed.json()).data.policy.wordName).toBeUndefined();
  const file = await fetch(base + "/word?source=filled&version=2", { headers: { company } });
  expect(file.status).toBe(200);
  const output = new PizZip(await file.arrayBuffer());
  const xml = output.file("word/document.xml")!.asText();
  for (const part of ["w:tbl", "w:b", "HĐ L01", "An &amp; Hà", "(B)", "Tư vấn - 1.000"]) expect(xml).toContain(part);
  expect(xml).not.toContain("{{");
  expect(output.file("word/header1.xml")!.asText()).toContain("Công ty luật");
  zip.file("word/vbaProject.bin", "blocked");
  expect((await fetch(base + "/inspect", { method: "POST", headers: { company }, body: form() })).status).toBe(400);
}, 30000);
