import { Schema, model } from "mongoose";

const recipient = new Schema({
  recordId: String, name: String, email: String,
  subject: String, text: String,
  status: { type: String, enum: ["queued", "sending", "sent", "failed", "skipped"], required: true },
  error: String, sentAt: Date,
});
const schema = new Schema({
  companyCode: { type: String, required: true }, branchId: { type: String, required: true },
  source: { type: String, enum: ["retail", "student", "worker"], required: true },
  createdBy: { type: String, required: true },
  requestKey: { type: String, required: true },
  audienceSearch: { type: String, default: "" },
  audienceGroup: { type: String, default: "all" },
  title: { type: String, required: true }, content: { type: String, required: true },
  status: { type: String, enum: ["draft", "queued", "sending", "completed", "interrupted"], default: "draft" },
  recipients: [recipient], expiresAt: Date, sendAt: Date,
}, { timestamps: true });
schema.index({ companyCode: 1, createdBy: 1, requestKey: 1 }, { unique: true });
schema.index({ status: 1, createdAt: 1 });
schema.index({ status: 1, sendAt: 1, createdAt: 1 });
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0, partialFilterExpression: { status: "draft" } });
schema.index({ companyCode: 1, branchId: 1, source: 1, createdAt: -1 });
export const MarketingBroadcastModel = model("MarketingBroadcast", schema);
