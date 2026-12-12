import mongoose from "mongoose";

export const HEYGEN_ASSET_KINDS = [
  "scene",
  "avatar_photo",
  "avatar_footage",
  "consent_video",
  "voice_recording",
] as const;
export type HeyGenAssetKind = typeof HEYGEN_ASSET_KINDS[number];

const CompanyHeyGenAssetSchema = new mongoose.Schema({
  companyCode: { type: String, required: true, uppercase: true, index: true },
  assetId: { type: String, required: true },
  kind: { type: String, enum: HEYGEN_ASSET_KINDS, required: true, index: true },
  name: { type: String, required: true },
  url: { type: String, default: "" },
  mimeType: { type: String, default: "" },
  sizeBytes: { type: Number, default: 0 },
  createdBy: { type: String, required: true },
}, { timestamps: true });

CompanyHeyGenAssetSchema.index({ companyCode: 1, assetId: 1 }, { unique: true });

export const CompanyHeyGenAssetModel: any = mongoose.models.CompanyHeyGenAsset
  || mongoose.model("CompanyHeyGenAsset", CompanyHeyGenAssetSchema);
