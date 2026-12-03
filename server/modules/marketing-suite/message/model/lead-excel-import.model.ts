import { Schema, model } from "mongoose";

const jobSchema = new Schema({
  companyCode: { type: String, required: true }, createdBy: String,
  fileName: { type: String, required: true }, source: { type: String, required: true },
  status: { type: String, enum: ["preparing", "ready", "running", "complete"], default: "preparing" },
  leaseToken: String, leaseUntil: Date,
  sheets: { type: [Schema.Types.Mixed], default: [] }, fields: { type: [Schema.Types.Mixed], default: [] },
  columns: { type: [Schema.Types.Mixed], default: undefined },
  bindings: Schema.Types.Mixed,
  draftBindings: Schema.Types.Mixed,
  targetFields: { type: [Schema.Types.Mixed], default: [] },
  mappingConfirmedAt: Date,
  mappingTemplate: String,
  fieldScope: { type: new Schema({
    platform: { type: String, enum: ["facebook", "zalo", "tiktok"], required: true },
    accountId: { type: String, required: true },
  }, { _id: false }), default: undefined },
  issues: { type: [Schema.Types.Mixed], default: [] },
  totalRows: Number, skippedRows: Number, invalidPhones: Number, total: Number,
  expectedNew: Number, expectedExisting: Number,
}, { timestamps: true });
jobSchema.index({ companyCode: 1, createdAt: -1 });
export const LeadExcelImportJobModel = model("LeadExcelImportJob", jobSchema);

const rowSchema = new Schema({
  companyCode: { type: String, required: true }, jobId: { type: String, required: true },
  sheet: String, row: Number, customerName: String, phone: String, code: String, email: String, company: String,
  key: { type: String, required: true }, eventKey: { type: String, required: true },
  answers: { type: Schema.Types.Mixed, default: {} }, values: { type: [Schema.Types.Mixed], default: [] },
  phoneColumnKeys: { type: [String], default: undefined },
  result: { type: String, enum: ["pending", "created", "existing", "failed"], default: "pending" },
  issue: String, leadId: String,
});
rowSchema.index({ companyCode: 1, jobId: 1, result: 1, _id: 1 });
rowSchema.index({ companyCode: 1, leadId: 1, jobId: 1 });
export const LeadExcelImportRowModel = model("LeadExcelImportRow", rowSchema);

const historySchema = new Schema({
  companyCode: { type: String, required: true }, leadId: { type: String, required: true },
  eventKey: { type: String, required: true }, source: String, fileName: String, sheet: String, row: Number,
  values: { type: [Schema.Types.Mixed], default: [] },
}, { timestamps: true });
historySchema.index({ companyCode: 1, leadId: 1, eventKey: 1 }, { unique: true });
historySchema.index({ companyCode: 1, leadId: 1, _id: -1 });
export const LeadExcelHistoryModel = model("LeadExcelHistory", historySchema);
