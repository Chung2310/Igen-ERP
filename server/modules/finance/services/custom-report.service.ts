import Joi from "joi";
import { model, Schema } from "mongoose";
import { groupReport, reportColumns, reportGroups, type ReportLayout, type ReportTemplate } from "../../../../src/shared/financeCustomReport";
import type { FinanceBranchScope } from "../contracts";
import { financeReport } from "./management.service";

const templateSchema = new Schema({
  companyCode: { type: String, required: true }, branchId: { type: String, required: true },
  owner: { type: String, required: true }, name: { type: String, required: true },
  group: { type: String, required: true }, columns: [String],
}, { timestamps: true });
templateSchema.index({ companyCode: 1, branchId: 1, owner: 1, name: 1 }, { unique: true });
const Template = model("FinanceReportTemplate", templateSchema);

const layout = Joi.object({
  group: Joi.string().valid(...Object.keys(reportGroups)).required(),
  columns: Joi.array().items(Joi.string().valid(...Object.keys(reportColumns))).min(1).unique().required(),
}).unknown(false);
const template = layout.keys({ name: Joi.string().trim().min(1).max(80).required() });
const query = layout.keys({ from: Joi.string().isoDate().required(), to: Joi.string().isoDate().required() });
function parse<T>(schema: Joi.ObjectSchema, input: unknown): T {
  const { value, error } = schema.required().validate(input, { convert: false });
  if (error) throw Object.assign(new Error("Kiểm tra lại tên, kỳ và chỉ số báo cáo."), { status: 400 });
  return value;
}
export async function runCustomReport(scope: FinanceBranchScope, body: unknown) {
  const config = parse<ReportLayout & { from: string; to: string }>(query, body);
  const report = await financeReport(scope, { from: config.from, to: config.to });
  return groupReport(report.trends, config);
}
export async function reportTemplates(scope: FinanceBranchScope, owner: string, body?: unknown) {
  if (!owner) throw Object.assign(new Error("Không xác định được người dùng."), { status: 403 });
  const filter = { ...scope, owner };
  if (body !== undefined) {
    const input = parse<ReportTemplate>(template, body);
    await Template.updateOne({ ...filter, name: input.name }, { $set: { group: input.group, columns: input.columns } }, { upsert: true });
  }
  return Template.find(filter).select("name group columns -_id").sort({ name: 1 }).lean();
}
