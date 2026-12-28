import mongoose from "mongoose";
import sharp from "sharp";
import { cloudinaryService } from "../../shared/service/cloudinary.service";

const schema = new mongoose.Schema({
  companyCode: { type: String, required: true, unique: true },
  publicId: { type: String, required: true },
  url: { type: String, required: true },
  enabled: { type: Boolean, default: true },
  colors: { type: [String], default: undefined },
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

export async function logoColors(png: Buffer) {
  const pixels = await sharp(png, { limitInputPixels: 16000000 }).resize(96, 96, { fit: "inside", withoutEnlargement: true })
    .toColourspace("srgb").ensureAlpha().raw().toBuffer();
  const counts = new Map<string, number>();
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i + 3] < 192) continue;
    const color = pixels.subarray(i, i + 3);
    if (Math.min(...color) > 240) continue;
    const hex = "#" + color.toString("hex").toUpperCase();
    counts.set(hex, (counts.get(hex) ?? 0) + 1);
  }
  const palette: string[] = [];
  for (const [hex] of [...counts].sort((a, b) => b[1] - a[1])) {
    const rgb = Buffer.from(hex.slice(1), "hex");
    if (palette.some(other => Buffer.from(other.slice(1), "hex").every((v, i) => Math.abs(v - rgb[i]) < 40))) continue;
    palette.push(hex);
    if (palette.length === 3) break;
  }
  return palette;
}

export async function activeLogo(companyCode: string): Promise<{ publicId: string; url: string; colors?: string[] } | null | undefined> {
  if (!companyCode) return undefined;
  return Logo.findOne({ companyCode, enabled: true }).select("publicId url colors").lean();
}

export async function companyLogo(companyCode: string, update?: { enabled: boolean; fileBase64?: string }) {
  let asset;
  if (update?.fileBase64) {
    const png = await normalizeLogo(update.fileBase64);
    if (!png) return null;
    asset = { ...await cloudinaryService.uploadCompanyLogo(png), colors: await logoColors(png) };
  }
  const record = update
    ? await Logo.findOneAndUpdate({ companyCode }, { $set: { ...asset, enabled: update.enabled } }, { new: true, upsert: !!asset })
    : await Logo.findOne({ companyCode });
  if (update && !record) return null;
  return { url: record?.url || "", enabled: record?.enabled ?? true };
}
