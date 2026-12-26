import mongoose from "mongoose";
import sharp from "sharp";
import { cloudinaryService } from "../../shared/service/cloudinary.service";

const schema = new mongoose.Schema({
  companyCode: { type: String, required: true, unique: true },
  publicId: { type: String, required: true },
  url: { type: String, required: true },
  enabled: { type: Boolean, default: true },
}, { timestamps: true });
const Logo = mongoose.model("CompanyKnowledgeLogo", schema);

export async function normalizeLogo(base64: string) {
  const bytes = Buffer.from(base64, "base64");
  if (!bytes.length || bytes.length > 2 * 1024 * 1024) return null;
  try {
    const image = sharp(bytes, { limitInputPixels: 16000000 });
    const meta = await image.metadata();
    if (!["png", "jpeg", "webp"].includes(meta.format) || (meta.pages || 1) > 1) return null;
    return await image.rotate().resize(1024, 1024, { fit: "inside", withoutEnlargement: true }).png().toBuffer();
  } catch {
    return null;
  }
}

export async function activeLogo(companyCode: string) {
  if (!companyCode) return undefined;
  return (await Logo.findOne({ companyCode, enabled: true }).select("publicId").lean())?.publicId;
}

export async function companyLogo(companyCode: string, update?: { enabled: boolean; fileBase64?: string }) {
  let asset;
  if (update?.fileBase64) {
    const png = await normalizeLogo(update.fileBase64);
    if (!png) return null;
    asset = await cloudinaryService.uploadCompanyLogo(png);
  }
  const record = update
    ? await Logo.findOneAndUpdate({ companyCode }, { $set: { ...asset, enabled: update.enabled } }, { new: true, upsert: !!asset })
    : await Logo.findOne({ companyCode });
  if (update && !record) return null;
  return { url: record?.url || "", enabled: record?.enabled ?? true };
}
