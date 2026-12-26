import { readFile } from "node:fs/promises";
import path from "node:path";
import fontkit from "@pdf-lib/fontkit";
import mongoose from "mongoose";
import { brandFonts, type FontChoice, type FontSettings } from "../../../../../src/shared/company-font";

const CompanyFont = mongoose.model("CompanyKnowledgeFont", new mongoose.Schema({
  companyCode: { type: String, unique: true, required: true },
  choice: { type: String, required: true, enum: [...Object.keys(brandFonts), "custom", "none"] },
  imageTitle: Boolean,
  customName: String,
  data: { type: Buffer, select: false },
}));

export function inspectFont(data: Buffer) {
  if (data.length > 5 * 1024 * 1024 || data.length < 12 || ![0x00010000, 0x4f54544f].includes(data.readUInt32BE())) return null;
  try {
    const font = fontkit.create(data);
    const family = font.familyName?.trim();
    if (!family || !/^[\p{L}\p{M}\p{N} ._-]{1,100}$/u.test(family)) return null;
    const alphabet = "aăâeêioôơuưyđ";
    const chars = [...alphabet + alphabet.toUpperCase()];
    for (const letter of chars) {
      for (const mark of letter.toLowerCase() === "đ" ? [""] : ["", "\u0300", "\u0301", "\u0303", "\u0309", "\u0323"]) {
        if (!font.hasGlyphForCodePoint((letter + mark).normalize().codePointAt(0)!)) return null;
      }
    }
    return { family, name: font.fullName || family, bold: /bold|black|heavy/i.test(font.subfamilyName || ""), data };
  } catch {
    return null;
  }
}

export async function fontSettings(companyCode: string, update?: Omit<FontSettings, "customName"> & { fileBase64?: string }): Promise<FontSettings | null> {
  if (update) {
    const { choice, imageTitle, fileBase64 } = update;
    const custom = fileBase64 && choice === "custom" ? inspectFont(Buffer.from(fileBase64, "base64")) : null;
    if (fileBase64 && !custom) return null;
    const reuse = choice === "custom" && !custom;
    const saved = await CompanyFont.findOneAndUpdate(
      { companyCode, ...(reuse && { data: { $exists: true } }) },
      { $set: { choice, imageTitle, ...(custom && { customName: custom.name, data: custom.data }) } },
      { upsert: !reuse, new: true, runValidators: true },
    );
    if (!saved) return null;
  }
  const record = await CompanyFont.findOne({ companyCode }).lean();
  return { choice: record?.choice as FontChoice || "none", imageTitle: !!record?.imageTitle, customName: record?.customName || "" };
}

export async function campaignFont(companyCode: string, purpose: "image" | "caption" | "preview", previewChoice?: FontChoice) {
  if (!companyCode) return null;
  const record = await CompanyFont.findOne({ companyCode }).select("+data");
  const choice = previewChoice ?? record?.choice;
  if (!choice || choice === "none" || (purpose === "image" && !record?.imageTitle)) return null;
  if (choice === "custom") return record?.data ? inspectFont(record.data) : null;
  if (!Object.hasOwn(brandFonts, choice)) return null;
  return inspectFont(await readFile(path.join(process.cwd(), "server/assets/fonts", choice + ".ttf")));
}
export type CampaignFont = NonNullable<Awaited<ReturnType<typeof campaignFont>>>;
