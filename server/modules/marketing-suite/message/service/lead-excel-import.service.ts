import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import type { LeadExcelScope, LeadImportHistory, LeadImportIssue, LeadImportJob, LeadImportMapping, LeadImportSample, LeadImportSheet } from "../../../../../shared/marketing-suite/lead-excel-import";
import { CRMTicketModel } from "../model/crm-ticket.model";
import { LeadExcelHistoryModel, LeadExcelImportJobModel as Jobs, LeadExcelImportRowModel as Rows } from "../model/lead-excel-import.model";
import { importError, prepareLeadImport, readLeadWorkbook } from "./lead-excel-parser";
import { broadcastEvent } from "../../shared/socket";
import { requireCustomFields } from "../../../../service/erp-custom-fields";
import { excelTargetFields, mappedExcelAnswers } from "./lead-excel-field-mapping";

function jobId(id: string) { if (!mongoose.isValidObjectId(id)) throw importError("Mã đợt nhập không hợp lệ."); return id; }
export async function getLeadImport(companyCode: string, id: string): Promise<LeadImportJob> {
  const job = await Jobs.findOne({ _id: jobId(id), companyCode, status: { $ne: "preparing" } }).lean();
  if (!job) throw importError("Không tìm thấy đợt nhập.", 404);
  const scope = { companyCode, jobId: id };
  const [counts, samples, failed] = await Promise.all([
    Rows.aggregate<{ _id: string; count: number }>([{ $match: scope }, { $group: { _id: "$result", count: { $sum: 1 } } }]),
    Rows.find(scope).sort({ _id: 1 }).limit(20).lean(),
    Rows.find({ ...scope, result: "failed" }).sort({ _id: 1 }).limit(100).lean(),
  ]);
  const stats = Object.fromEntries(counts.map(c => [c._id, c.count]));
  const existingKeys = await CRMTicketModel.find({ companyCode, excelImportKey: { $in: samples.map(s => s.key) } }).select("excelImportKey").lean();
  const keys = new Set(existingKeys.map(l => l.excelImportKey));
  const issues = (job.issues || []) as LeadImportIssue[];
  return {
    id, fileName: job.fileName, source: job.source, createdAt: job.createdAt.toISOString(),
    status: job.status as LeadImportJob["status"], sheets: job.sheets as LeadImportSheet[],
    totalRows: job.totalRows || 0, skippedRows: job.skippedRows || 0, invalidPhones: job.invalidPhones || 0,
    total: job.total || 0, processed: (stats.created || 0) + (stats.existing || 0) + (stats.failed || 0),
    created: stats.created || 0, existing: stats.existing || 0, failed: stats.failed || 0,
    expectedNew: job.expectedNew || 0, expectedExisting: job.expectedExisting || 0,
    issues: [...issues.slice(0, 100), ...failed.map(r => ({ sheet: r.sheet || "", row: r.row || 0, value: r.phone || "", reason: r.issue || "Không lưu được Lead" }))],
    issueCount: issues.length + (stats.failed || 0),
    samples: samples.map(r => ({ sheet: r.sheet, row: r.row, customerName: r.customerName, phone: r.phone, code: r.code, exists: keys.has(r.key) })) as LeadImportSample[],
  };
}

export async function createLeadImport(companyCode: string, createdBy: string, fileName: string, bytes: Buffer, mapping: LeadImportMapping, source: string, draftBindings?: unknown, fieldScope?: LeadExcelScope) {
  const workbook = readLeadWorkbook(bytes);
  const prepared = prepareLeadImport(workbook, mapping, source);
  const columns = workbook.columns.flatMap(c => {
    const role = mapping[c.key] ?? c.target;
    if (role === "ignore") return [];
    const path = role === "phone" ? "phone" : role === "extra" || role === "code" ? "answers" : "cell";
    return [{ key: c.key, label: c.label, path }];
  });
  if (columns.some(column => column.path === "answers") || Object.values(draftBindings || {}).some(Boolean)) {
    await requireCustomFields(companyCode);
  }
  const keys = [...new Set(prepared.candidates.map(c => c.key))];
  if (draftBindings !== undefined) {
    const targets = await excelTargetFields(companyCode, fieldScope);
    if (!draftBindings || typeof draftBindings !== "object" || Array.isArray(draftBindings) || Object.entries(draftBindings).some(([key, value]) =>
      !columns.some(c => c.key === key) || (value !== "" && !targets.some(t => t.key === value)))) {
      throw importError("Trường Lead đã thay đổi hoặc không hợp lệ. Hãy chọn lại file để kiểm tra.");
    }
  }
  const existing = await CRMTicketModel.countDocuments({ companyCode, excelImportKey: { $in: keys } });
  const job = await Jobs.create({ companyCode, createdBy, fileName: fileName.slice(0, 255), source: source.trim(),
    sheets: workbook.sheets, fields: prepared.fields, columns, draftBindings, fieldScope, issues: prepared.issues,
    totalRows: workbook.totalRows, skippedRows: prepared.skippedRows, invalidPhones: prepared.invalidPhones,
    total: prepared.candidates.length, expectedNew: keys.length - existing, expectedExisting: existing,
  });
  const id = String(job._id);
  try {
    for (let offset = 0; offset < prepared.candidates.length; offset += 500) {
      await Rows.insertMany(prepared.candidates.slice(offset, offset + 500).map(row => ({ ...row, companyCode, jobId: id })));
    }
    await Jobs.updateOne({ _id: id, companyCode }, { $set: { status: prepared.candidates.length ? "ready" : "complete" } });
  } catch (error) {
    await Rows.deleteMany({ companyCode, jobId: id });
    await Jobs.deleteOne({ companyCode, _id: id });
    throw error;
  }
  return getLeadImport(companyCode, id);
}

export async function listLeadImports(companyCode: string) {
  const jobs = await Jobs.find({ companyCode, status: { $ne: "preparing" } }).sort({ createdAt: -1 }).limit(20).select("_id fileName source status createdAt").lean();
  return jobs.map(j => ({ id: String(j._id), fileName: j.fileName, source: j.source, status: j.status, createdAt: j.createdAt.toISOString() }));
}

export async function processLeadImportBatch(companyCode: string, id: string) {
  const token = randomUUID();
  const job = await Jobs.findOneAndUpdate({ _id: jobId(id), companyCode, status: { $in: ["ready", "running"] },
    $or: [{ leaseUntil: { $exists: false } }, { leaseUntil: { $lte: new Date() } }] },
  { $set: { status: "running", leaseToken: token, leaseUntil: new Date(Date.now() + 60_000) } }, { returnDocument: "after" }).lean();
  if (!job) {
    const current = await getLeadImport(companyCode, id);
    if (current.status === "complete") return current;
    throw importError("Đợt nhập đang được xử lý. Vui lòng thử tiếp tục sau ít giây.", 409);
  }
  try {
    if (job.fields.length || job.targetFields?.length || Object.values(job.bindings || {}).some(Boolean)) {
      await requireCustomFields(companyCode);
    }
    const rows = await Rows.find({ companyCode, jobId: id, result: "pending" }).sort({ _id: 1 }).limit(100).lean();
    for (const row of rows) {
      // Renew the lease before each write. A restarted process can safely replay this row.
      const lease = await Jobs.updateOne({ _id: id, companyCode, leaseToken: token }, { $set: { leaseUntil: new Date(Date.now() + 60_000) } });
      if (!lease.matchedCount) throw importError("Đợt nhập đã được tiếp tục ở phiên khác.", 409);
      try {
        const identity = { companyCode, excelImportKey: row.key };
        const answers = { ...row.answers, ...mappedExcelAnswers(row, job.columns || [], job.bindings || {}) };
        const fields = [...job.fields, ...(job.targetFields || [])];
        const snapshot = { customerName: row.customerName!, phone: row.phone!, email: row.email || "", company: row.company || "",
          status: "cold" as const, value: 0, avatar: "", productOfChoice: "", lastInteraction: "Nhập từ Excel",
          excelImportSource: job.source, excelImportRowId: String(row._id), answers, intakeFields: fields,
          intakeSearchText: Object.values(answers).join(" ").slice(0, 100000) };
        let lead;
        try { lead = await CRMTicketModel.findOneAndUpdate(identity, { $setOnInsert: snapshot }, { upsert: true, returnDocument: "after" }).lean(); }
        catch (error) {
          if ((error as { code?: number }).code !== 11000) throw error;
          lead = await CRMTicketModel.findOne(identity).lean();
        }
        if (!lead) throw new Error("Không lưu được Lead");
        // Conditional pipeline updates fill empty fields without overwriting a concurrent staff edit.
        const fill = (path: string, value: string, fieldKey?: string) => {
          const empty = { $eq: [{ $ifNull: [`$${path}`, ""] }, ""] };
          const writable = fieldKey ? { $and: [empty, { $not: [{ $in: [fieldKey, { $ifNull: ["$intakeStaffFields", []] }] }] }] } : empty;
          return { $cond: [writable, { $literal: value }, `$${path}`] };
        };
        const additions: Record<string, unknown> = {};
        for (const [key, value] of Object.entries(answers)) if (value) additions[`answers.${key}`] = fill(`answers.${key}`, String(value), key);
        for (const key of ["email", "company"] as const) if (row[key]) additions[key] = fill(key, row[key]!);
        const knownFields = new Set((lead.intakeFields || []).map(f => f.key));
        const newFields = fields.filter(f => !knownFields.has(f.key));
        // Snapshot definitions are additive; medical source values are also retained in history.
        if (newFields.length) await CRMTicketModel.updateOne(identity, { $addToSet: { intakeFields: { $each: newFields } } });
        if (Object.keys(additions).length) await CRMTicketModel.updateOne(identity, [
          { $set: additions },
          { $set: { intakeSearchText: { $substrCP: [{ $reduce: { input: { $objectToArray: "$answers" }, initialValue: "", in: { $concat: ["$$value", " ", "$$this.v"] } } }, 0, 100000] } } },
        ], { updatePipeline: true });
        await LeadExcelHistoryModel.updateOne({ companyCode, leadId: String(lead._id), eventKey: row.eventKey },
          { $setOnInsert: { fileName: job.fileName, source: job.source, sheet: row.sheet, row: row.row, values: row.values } }, { upsert: true });
        await Rows.updateOne({ _id: row._id, companyCode }, { $set: { leadId: String(lead._id), result: lead.excelImportRowId === String(row._id) ? "created" : "existing" } });
      } catch (error) {
        // Infrastructure failures leave the row pending for an explicit resume.
        if ((error as { name?: string }).name !== "ValidationError") throw error;
        await Rows.updateOne({ _id: row._id, companyCode }, { $set: { result: "failed", issue: "Dữ liệu không phù hợp với trường Lead. Kiểm tra lại dòng gốc." } });
      }
    }
    const remaining = await Rows.exists({ companyCode, jobId: id, result: "pending" });
    await Jobs.updateOne({ _id: id, companyCode, leaseToken: token }, { $set: { status: remaining ? "running" : "complete" } });
    broadcastEvent("crm_leads_changed", { companyCode });
  } finally {
    await Jobs.updateOne({ _id: id, companyCode, leaseToken: token }, { $unset: { leaseUntil: 1, leaseToken: 1 } });
  }
  return getLeadImport(companyCode, id);
}

export async function leadImportIssues(companyCode: string, id: string): Promise<LeadImportIssue[]> {
  const job = await Jobs.findOne({ companyCode, _id: jobId(id) }).lean();
  if (!job) throw importError("Không tìm thấy đợt nhập.", 404);
  const failures = await Rows.find({ companyCode, jobId: id, result: "failed" }).lean();
  return [...job.issues as LeadImportIssue[], ...failures.map(r => ({ sheet: r.sheet || "", row: r.row || 0, value: r.phone || "", reason: r.issue || "Không lưu được Lead" }))];
}
export async function readLeadExcelHistory(companyCode: string, leadId: string, before?: string): Promise<{ items: LeadImportHistory[]; before?: string }> {
  jobId(leadId);
  if (!await CRMTicketModel.exists({ _id: leadId, companyCode })) throw importError("Không tìm thấy Lead.", 404);
  const rows = await LeadExcelHistoryModel.find({ companyCode, leadId, ...(before ? { _id: { $lt: jobId(before) } } : {}) }).sort({ _id: -1 }).limit(21).lean();
  return { items: rows.slice(0, 20).map(r => ({ id: String(r._id), source: r.source || "", fileName: r.fileName || "", sheet: r.sheet || "", row: r.row || 0,
    importedAt: r.createdAt.toISOString(), values: r.values as LeadImportHistory["values"] })), before: rows.length > 20 ? String(rows[19]._id) : undefined };
}
