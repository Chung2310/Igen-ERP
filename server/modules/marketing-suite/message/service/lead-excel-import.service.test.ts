import { CompanyModel } from "../../../../model/company.model";
import mongoose from "mongoose";
import * as XLSX from "xlsx";
import { MongoMemoryServer } from "mongodb-memory-server";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { CRMTicketModel } from "../model/crm-ticket.model";
import { LeadExcelHistoryModel, LeadExcelImportJobModel as Jobs, LeadExcelImportRowModel as Rows } from "../model/lead-excel-import.model";
import { createLeadImport, getLeadImport, leadImportIssues, listLeadImports, processLeadImportBatch, readLeadExcelHistory } from "./lead-excel-import.service";
vi.mock("../../shared/socket", () => ({ broadcastEvent: vi.fn() }));
let mongo: MongoMemoryServer;
beforeAll(async () => {
  mongo = await MongoMemoryServer.create(); await mongoose.connect(mongo.getUri());
  await CompanyModel.create(["A", "B", "CLINIC"].map(code => ({ code, name: code, ownerEmail: code + "@test.example" })));
  await Promise.all([CRMTicketModel.init(), Jobs.init(), Rows.init(), LeadExcelHistoryModel.init()]);
}, 60_000);
afterAll(async () => { await mongoose.disconnect(); await mongo?.stop(); });
beforeEach(async () => { await Promise.all([CRMTicketModel.deleteMany({}), Jobs.deleteMany({}), Rows.deleteMany({}), LeadExcelHistoryModel.deleteMany({})]); });
function file(rows = [["An", "KH1", "0912345678/0987654321", "1978", ""], ["Bình", "KH2", "0912345678", "", ""], ["Chi", "KH3", "0", "", ""]]) {
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([["Tên bệnh nhân", "Mã bệnh nhân", "Số điện thoại", "Ngày sinh", "Địa chỉ"], ...rows]), "Tháng 10");
  return XLSX.write(book, { type: "buffer", bookType: "xlsx" }) as Buffer;
}
it("previews without creating Leads, splits phones, preserves shared numbers and isolates tenants", async () => {
  const job = await createLeadImport("A", "user", "khach.xlsx", file(), {}, "Excel");
  expect(job).toMatchObject({ totalRows: 4 - 1, total: 3, skippedRows: 1, expectedNew: 3, processed: 0 });
  expect(await CRMTicketModel.countDocuments()).toBe(0);
  await expect(getLeadImport("B", job.id)).rejects.toMatchObject({ statusCode: 404 });
  await expect(processLeadImportBatch("B", job.id)).rejects.toMatchObject({ statusCode: 404 });
  expect(await listLeadImports("B")).toEqual([]);
  const done = await processLeadImportBatch("A", job.id);
  expect(done).toMatchObject({ status: "complete", created: 3, existing: 0, failed: 0 });
  expect(await CRMTicketModel.countDocuments({ companyCode: "A", phone: "0912345678" })).toBe(2);
  expect(await LeadExcelHistoryModel.countDocuments()).toBe(3);
  expect(await leadImportIssues("A", job.id)).toHaveLength(1);
  const lead = await CRMTicketModel.findOne({ companyCode: "A" }).lean();
  await expect(readLeadExcelHistory("B", String(lead!._id))).rejects.toMatchObject({ statusCode: 404 });
  expect((await readLeadExcelHistory("A", String(lead!._id))).items).toHaveLength(1);
  expect((await processLeadImportBatch("A", job.id)).created).toBe(3);
});
it("reimports do not duplicate Leads or history, and never overwrite staff edits", async () => {
  const first = await createLeadImport("A", "user", "old.xlsx", file(), {}, "Excel"); await processLeadImportBatch("A", first.id);
  const lead = await CRMTicketModel.findOne({ customerName: "An", phone: "0912345678" }).lean();
  const birthday = lead!.intakeFields!.find(f => f.label === "Ngày sinh")!.key;
  await CRMTicketModel.updateOne({ _id: lead!._id }, { $set: { customerName: "Tên do nhân viên sửa", [`answers.${birthday}`]: "1980", status: "warm" } });
  const second = await createLeadImport("A", "user", "renamed.xlsx", file(), {}, "Excel");
  expect(second.expectedNew).toBe(0); expect(second.expectedExisting).toBe(3);
  expect(await processLeadImportBatch("A", second.id)).toMatchObject({ created: 0, existing: 3 });
  expect(await CRMTicketModel.countDocuments()).toBe(3); expect(await LeadExcelHistoryModel.countDocuments()).toBe(3);
  const updated = await CRMTicketModel.findById(lead!._id).lean();
  expect(updated).toMatchObject({ customerName: "Tên do nhân viên sửa", status: "warm", answers: { [birthday]: "1980" } });
  const third = await createLeadImport("A", "user", "next.xlsx", file([["An", "KH1", "0912345678", "1978", "Địa chỉ mới"]]), {}, "Excel");
  await processLeadImportBatch("A", third.id);
  const filled = await CRMTicketModel.findById(lead!._id).lean();
  expect(Object.values(filled!.answers!)).toContain("Địa chỉ mới");
  expect((await readLeadExcelHistory("A", String(lead!._id))).items).toHaveLength(2);
  const other = await createLeadImport("B", "user", "khach.xlsx", file(), {}, "Excel");
  expect((await processLeadImportBatch("B", other.id)).created).toBe(3);
});
it("processes bounded batches and resumes pending rows without replaying completed work", async () => {
  const data = Array.from({ length: 103 }, (_, n) => [`Khách ${n}`, `KH${n}`, "0912345678", "", ""]);
  const job = await createLeadImport("A", "user", "many.xlsx", file(data), {}, "Excel");
  expect(await processLeadImportBatch("A", job.id)).toMatchObject({ processed: 100, status: "running", created: 100 });
  expect(await processLeadImportBatch("A", job.id)).toMatchObject({ processed: 103, status: "complete", created: 103 });
  expect(await CRMTicketModel.countDocuments()).toBe(103);
}, 30_000);
it("rejects another worker's lease and safely resumes a row interrupted after creating its Lead", async () => {
  const job = await createLeadImport("A", "user", "one.xlsx", file([["An", "KH1", "0912345678", "", ""]]), {}, "Excel");
  await Jobs.updateOne({ _id: job.id }, { $set: { leaseUntil: new Date(Date.now() + 30_000), leaseToken: "other" } });
  await expect(processLeadImportBatch("A", job.id)).rejects.toMatchObject({ statusCode: 409 });
  await Jobs.updateOne({ _id: job.id }, { $unset: { leaseUntil: 1, leaseToken: 1 } });
  const row = await Rows.findOne({ jobId: job.id }).lean();
  await CRMTicketModel.create({ companyCode: "A", customerName: row!.customerName, phone: row!.phone, excelImportKey: row!.key, excelImportRowId: String(row!._id) });
  expect(await processLeadImportBatch("A", job.id)).toMatchObject({ created: 1, processed: 1 });
  expect(await CRMTicketModel.countDocuments()).toBe(1);
});

it("maps a past job and reuses the confirmed keys for the next import without changing identity or staff values", async () => {
  const { LeadIntakeProfileModel } = await import("../model/lead-intake-profile.model");
  const { confirmExcelFieldMapping, readExcelFieldMapping } = await import("./lead-excel-field-mapping");
  await LeadIntakeProfileModel.create({ companyCode: "A", status: "active", version: 1, goal: "Lead", completionMessage: "OK",
    fields: [{ key: "birth", label: "Ngày sinh", question: "Ngày sinh" }, { key: "patient", label: "Mã bệnh nhân", question: "Mã" }] });
  const old = await createLeadImport("A", "user", "old.xlsx", file(), {}, "Excel");
  await Jobs.updateOne({ _id: old.id }, { $unset: { columns: 1 } });
  await processLeadImportBatch("A", old.id);
  await CRMTicketModel.updateOne({ customerName: "An", phone: "0912345678" }, { $set: { "answers.birth": "1980" } });
  const plan = await readExcelFieldMapping("A", old.id);
  expect(Object.values(plan.bindings).sort()).toEqual(["birth", "patient"]);
  await expect(confirmExcelFieldMapping("B", old.id, plan.bindings)).rejects.toMatchObject({ statusCode: 404 });
  await confirmExcelFieldMapping("A", old.id, plan.bindings);
  await confirmExcelFieldMapping("A", old.id, plan.bindings);
  expect(await CRMTicketModel.findOne({ phone: "0987654321" }).lean()).toMatchObject({ answers: { birth: "1978", patient: "KH1" } });
  expect(await CRMTicketModel.findOne({ customerName: "An", phone: "0912345678" }).lean()).toMatchObject({ answers: { birth: "1980" } });
  const next = await createLeadImport("A", "user", "new.xlsx", file([["Lan", "KH4", "0988888888", "1990", ""]]), {}, "Excel");
  const nextPlan = await readExcelFieldMapping("A", next.id);
  expect(nextPlan.bindings).toEqual(plan.bindings);
  const birthdayColumn = nextPlan.columns.find(c => c.label === "Ngày sinh")!;
  const draft = await createLeadImport("A", "user", "draft.xlsx", file(), {}, "Excel", { [birthdayColumn.key]: "" });
  expect((await readExcelFieldMapping("A", draft.id)).bindings[birthdayColumn.key]).toBeUndefined();
  await confirmExcelFieldMapping("A", next.id, nextPlan.bindings);
  await processLeadImportBatch("A", next.id);
  expect(await CRMTicketModel.findOne({ customerName: "Lan" }).lean()).toMatchObject({ answers: { birth: "1990", patient: "KH4" } });
});

it("validates, restores and imports the active Page fields, respecting the shared profile override", async () => {
  const { LeadIntakeProfileModel } = await import("../model/lead-intake-profile.model");
  const { confirmExcelFieldMapping, excelTargetFields, readExcelFieldMapping } = await import("./lead-excel-field-mapping");
  const { columnKey } = await import("./lead-excel-parser");
  const scope = { platform: "zalo" as const, accountId: "oa-1" };
  const base = { companyCode: "Clinic", status: "active" as const, goal: "Lead", completionMessage: "OK" };
  await LeadIntakeProfileModel.create({ ...base, version: 1, fields: [{ key: "shared", label: "Chung", question: "Chung" }] });
  await LeadIntakeProfileModel.create({ ...base, ...scope, version: 2, fields: [{ key: "patient_code", label: "Mã riêng", question: "Mã" }] });
  const bindings = { [columnKey("Mã bệnh nhân")]: "patient_code" };
  const job = await createLeadImport("Clinic", "user", "test.xlsx", file(), {}, "Excel", bindings, scope);
  expect((await readExcelFieldMapping("Clinic", job.id)).targets).toEqual([{ key: "patient_code", label: "Mã riêng" }]);
  await expect(createLeadImport("Clinic", "user", "test.xlsx", file(), {}, "Excel", bindings, { ...scope, accountId: "oa-2" })).rejects.toMatchObject({ statusCode: 400 });
  await confirmExcelFieldMapping("Clinic", job.id, bindings);
  await processLeadImportBatch("Clinic", job.id);
  expect(await CRMTicketModel.findOne({ companyCode: "Clinic", customerName: "An" }).lean()).toMatchObject({ answers: { patient_code: "KH1" } });
  await LeadIntakeProfileModel.updateOne({ companyCode: "Clinic", version: 1 }, { applyToAllAccounts: true });
  expect((await excelTargetFields("Clinic", scope)).map(f => f.key)).toEqual(["shared"]);
});
