import { LeadIntakeProfileModel } from "../model/lead-intake-profile.model";
import { LeadExcelImportJobModel as Jobs, LeadExcelImportRowModel as Rows } from "../model/lead-excel-import.model";
import { CRMTicketModel } from "../model/crm-ticket.model";
import { columnKey, importError, importHash, normalizeImportLabel } from "./lead-excel-parser";
import { broadcastEvent } from "../../shared/socket";
import type { LeadExcelBindings, LeadExcelColumnSource, LeadExcelFieldMapping, LeadExcelScope } from "../../../../../shared/marketing-suite/lead-excel-import";
import type { ILeadIntakeFieldSnapshot } from "../interface/crm-ticket.interface";
import mongoose from "mongoose";

import { hasAdvancedFeatures } from "../../../../service/erp-features";

export async function excelTargetFields(companyCode: string, scope?: LeadExcelScope) {
  if (!await hasAdvancedFeatures(companyCode)) return [];
  const allowedScopes = [{ platform: { $exists: false } }, ...(scope ? [{ platform: scope.platform, accountId: { $in: [scope.accountId, "default"] } }] : [])];
  const profiles = await LeadIntakeProfileModel.find({ companyCode, status: "active", $or: allowedScopes }).sort({ version: -1 }).lean();
  const company = profiles.find(p => !p.platform);
  const profile = !scope || company?.applyToAllAccounts ? company
    : profiles.find(p => p.platform === scope.platform && p.accountId === scope.accountId)
      ?? profiles.find(p => p.platform === scope.platform && p.accountId === "default") ?? company;
  return (profile?.fields || []) as ILeadIntakeFieldSnapshot[];
}

export async function excelFieldScopesForLeads(companyCode: string, leadIds: string[]) {
  const scopes = new Map<string, Array<LeadExcelScope & { keys: string[] }>>();
  if (!leadIds.length) return scopes;
  const pairs = await Rows.aggregate<{ _id: { leadId: string; jobId: string } }>([
    { $match: { companyCode, leadId: { $in: leadIds }, result: { $in: ["existing", "created"] } } },
    { $group: { _id: { leadId: "$leadId", jobId: "$jobId" } } },
  ]);
  const jobs = await Jobs.find({ companyCode, _id: { $in: [...new Set(pairs.map(p => p._id.jobId))] }, fieldScope: { $exists: true }, mappingConfirmedAt: { $exists: true } })
    .select("fieldScope targetFields.key").lean();
  const byJob = new Map(jobs.map(j => [String(j._id), j]));
  for (const { _id: { leadId, jobId } } of pairs) {
    const job = byJob.get(jobId);
    if (!job?.fieldScope || !job.targetFields?.length) continue;
    const list = scopes.get(leadId) ?? [];
    list.push({ ...job.fieldScope, keys: job.targetFields.map(f => f.key) });
    scopes.set(leadId, list);
  }
  return scopes;
}

async function context(companyCode: string, id: string) {
  if (!mongoose.isValidObjectId(id)) throw importError("Mã đợt nhập không hợp lệ.");
  const job = await Jobs.findOne({ companyCode, _id: id }).lean();
  if (!job) throw importError("Không tìm thấy đợt nhập.", 404);
  const fields = await excelTargetFields(companyCode, job.fieldScope);
  const columns: LeadExcelColumnSource[] = job.columns ?? [
    ...job.fields.map(f => ({ key: f.key, label: f.label, path: "answers" })),
    ...[["Số điện thoại", "phone"], ["Tên khách hàng", "customerName"], ["Email", "email"], ["Doanh nghiệp", "company"]]
      .map(([label, path]) => ({ key: columnKey(label), label, path })),
  ];
  const signature = (cols: LeadExcelColumnSource[]) => importHash(cols.map(c => [c.key, c.path].join(":")).sort());
  const legacyTemplate = "legacy_" + signature(columns.filter(c => c.path === "answers"));
  const template = job.mappingTemplate ?? (job.columns ? signature(columns) : legacyTemplate);
  return { job, fields, columns, template, legacyTemplate };
}

export async function readExcelFieldMapping(companyCode: string, id: string): Promise<LeadExcelFieldMapping> {
  const { job, fields, columns, template, legacyTemplate } = await context(companyCode, id);
  const scopeFilter = job.fieldScope ? { "fieldScope.platform": job.fieldScope.platform, "fieldScope.accountId": job.fieldScope.accountId } : { fieldScope: { $exists: false } };
  const previous = (mappingTemplate: string) => Jobs.findOne({ companyCode, source: job.source, mappingTemplate, ...scopeFilter })
    .sort({ mappingConfirmedAt: -1 }).select("bindings").lean();
  const saved = job.mappingConfirmedAt ? job : await previous(template) ?? (template !== legacyTemplate ? await previous(legacyTemplate) : null);
  const bindings: LeadExcelBindings = {};
  for (const col of columns) {
    if (!job.mappingConfirmedAt && Object.hasOwn(job.draftBindings || {}, col.key)) {
      const chosen = job.draftBindings[col.key];
      if (fields.some(f => f.key === chosen)) bindings[col.key] = chosen;
      continue;
    }
    const old = saved?.bindings?.[col.key];
    const matches = fields.filter(f => normalizeImportLabel(f.label) === normalizeImportLabel(col.label));
    if (old && fields.some(f => f.key === old)) bindings[col.key] = old;
    else if (!saved && matches.length === 1) bindings[col.key] = matches[0].key;
  }
  return { columns, targets: fields.map(({ key, label }) => ({ key, label })), bindings, confirmed: Boolean(job.mappingConfirmedAt) };
}

type ImportRow = { answers?: Record<string, string>; values?: Array<{ label: string; value: string }>; phoneColumnKeys?: string[]; phone?: string; customerName?: string; email?: string; company?: string };
export function mappedExcelAnswers(row: ImportRow, columns: LeadExcelColumnSource[], bindings: LeadExcelBindings) {
  const answers: Record<string, string> = {};
  for (const col of columns) {
    const target = bindings[col.key];
    if (!target) continue;
    if (col.path === "phone" && row.phoneColumnKeys && !row.phoneColumnKeys.includes(col.key)) continue;
    const value = col.path === "answers" ? row.answers?.[col.key]
      : col.path === "cell" ? row.values?.find(v => v.label === col.label)?.value
      : row[col.path as "phone" | "customerName" | "email" | "company"];
    if (value) answers[target] = value;
  }
  return answers;
}

export async function confirmExcelFieldMapping(companyCode: string, id: string, input: unknown) {
  const { job, fields, columns, template } = await context(companyCode, id);
  if (!input || typeof input !== "object" || Array.isArray(input)) throw importError("Ghép cột không hợp lệ.");
  const bindings: LeadExcelBindings = {};
  const targets = new Set<string>();
  for (const [key, value] of Object.entries(input)) {
    if (!columns.some(c => c.key === key) || typeof value !== "string" || !fields.some(f => f.key === value)
      || !/^[a-z][a-z0-9_]{0,39}$/.test(value) || value in Object.prototype || targets.has(value)) {
      throw importError("Mỗi trường Lead cần ghép với một cột Excel riêng trong cấu hình hiện tại.");
    }
    bindings[key] = value;
    targets.add(value);
  }
  const targetFields = fields.filter(f => targets.has(f.key));
  if (job.status !== "ready" && job.status !== "complete") throw importError("Đợt nhập đang được xử lý.", 409);
  if (!job.mappingConfirmedAt) {
    const result = await Jobs.updateOne({ companyCode, _id: id, status: job.status, mappingConfirmedAt: { $exists: false } },
      { $set: { bindings, targetFields, columns, mappingTemplate: template, mappingConfirmedAt: new Date() } });
    if (!result.matchedCount) throw importError("Đợt nhập đã thay đổi. Hãy mở lại để kiểm tra.", 409);
  } else if (Object.keys(job.bindings || {}).length !== targets.size || Object.entries(bindings).some(([k,v]) => job.bindings?.[k] !== v)) {
    throw importError("Đợt nhập đã xác nhận một cấu hình ghép cột khác.", 409);
  }
  if (job.status !== "complete" || !targetFields.length) return;
  // Replaying a completed batch only fills missing values. Staff edits and cleared fields win.
  const cursor = Rows.find({ companyCode, jobId: id, result: { $in: ["created", "existing"] }, leadId: { $exists: true } }).sort({ _id: 1 }).lean().cursor();
  let writes: Parameters<typeof CRMTicketModel.bulkWrite>[0] = [];
  for await (const row of cursor) {
    const values = mappedExcelAnswers(row, columns, bindings);
    if (!Object.keys(values).length) continue;
    const set = Object.fromEntries(Object.entries(values).map(([k, value]) => [`answers.${k}`, { $cond: [
      { $and: [{ $eq: [{ $ifNull: [`$answers.${k}`, ""] }, ""] }, { $not: [{ $in: [k, { $ifNull: ["$intakeStaffFields", []] }] }] }] },
      { $literal: value }, `$answers.${k}`,
    ] }]));
    writes.push({ updateOne: { filter: { companyCode, _id: row.leadId }, update: [{ $set: set }, { $set: {
      intakeFields: { $concatArrays: [{ $ifNull: ["$intakeFields", []] }, { $filter: { input: { $literal: targetFields }, as: "f", cond: { $not: [{ $in: ["$$f.key", { $ifNull: ["$intakeFields.key", []] }] }] } } }] },
      intakeSearchText: { $substrCP: [{ $reduce: { input: { $objectToArray: "$answers" }, initialValue: "", in: { $concat: ["$$value", " ", "$$this.v"] } } }, 0, 100000] },
    } }] } });
    if (writes.length >= 250) { await CRMTicketModel.bulkWrite(writes); writes = []; }
  }
  if (writes.length) await CRMTicketModel.bulkWrite(writes);
  broadcastEvent("crm_leads_changed", { companyCode });
}
