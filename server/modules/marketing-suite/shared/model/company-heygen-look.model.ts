import mongoose from "mongoose";

const CompanyHeyGenLookSchema = new mongoose.Schema({
  companyCode: { type: String, required: true, uppercase: true, index: true },
  lookId: { type: String, required: true, unique: true, index: true },
  groupId: { type: String, required: true, index: true },
  name: { type: String, required: true },
  imageUrl: { type: String, required: true },
  prompt: { type: String, default: "" },
  createdBy: { type: String, required: true },
}, { timestamps: true });

CompanyHeyGenLookSchema.index({ companyCode: 1, groupId: 1, createdAt: -1 });

export const CompanyHeyGenLookModel: any = mongoose.models.CompanyHeyGenLook
  || mongoose.model("CompanyHeyGenLook", CompanyHeyGenLookSchema);
