import mongoose from "mongoose";

const CompanyHeyGenAvatarPreferenceSchema = new mongoose.Schema({
  companyCode: { type: String, required: true, uppercase: true, index: true },
  avatarGroupId: { type: String, required: true },
  defaultSceneAssetId: { type: String, required: true },
  createdBy: { type: String, required: true },
  updatedBy: { type: String, required: true },
}, { timestamps: true });

CompanyHeyGenAvatarPreferenceSchema.index({ companyCode: 1, avatarGroupId: 1 }, { unique: true });

export const CompanyHeyGenAvatarPreferenceModel: any = mongoose.models.CompanyHeyGenAvatarPreference
  || mongoose.model("CompanyHeyGenAvatarPreference", CompanyHeyGenAvatarPreferenceSchema);
