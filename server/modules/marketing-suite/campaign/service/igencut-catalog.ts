import mongoose from "mongoose";
import Joi from "joi";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { IGENCUT_RENDER_STYLE_LIBRARY, type IGenCutRenderStyle } from "../../../../../shared/marketing-suite/igencut-render-styles";

export const fingerprint = (data: string | Buffer) => createHash("sha256").update(data).digest("hex");
export const digestPattern = /^[a-f0-9]{64}$/;
const hash = Joi.string().pattern(digestPattern);
export const catalogSchema = Joi.object({
  version: Joi.string().pattern(/^\d+\.\d+\.\d+(?:[-+][\w.-]+)?$/).max(50).required(),
  styles: Joi.array().min(1).max(200).unique("id").items(Joi.object({
    id: Joi.string().pattern(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,99}$/).required(),
    name: Joi.string().trim().max(150).required(),
    category: Joi.string().trim().max(100).required(),
    description: Joi.string().max(1500).allow("").required(),
    tags: Joi.array().items(Joi.string().max(100)).max(30).required(),
    fromText: Joi.boolean().required(), posterHash: hash, previewHash: hash,
  })).required(),
}).required();

export type PublishedStyle = IGenCutRenderStyle & { posterHash?: string; previewHash?: string };
const schema = new mongoose.Schema({
  owner: {type:String, required:true}, device: {type:String, required:true},
  version: String, revision: String, name: String,
  styles: {type:[mongoose.Schema.Types.Mixed],required:true},
}, {timestamps:true});
schema.index({owner:1,device:1},{unique:true});
export const RenderCatalog = mongoose.model("IGenCutRenderCatalog", schema);
export const PreviewAsset = mongoose.model("IGenCutPreview", new mongoose.Schema({
  _id: String, mime: String, data: Buffer,
}));

// Reuse matching previews shipped in Vite's public directory, even with older clients.
let builtIn: Promise<Map<string,string>> | undefined;
function staticAssets() {
  return builtIn ??= (async () => {
    const files = new Map<string,string>();
    const folder = "igencut-style-previews";
    for (const style of IGENCUT_RENDER_STYLE_LIBRARY) {
      for (const file of [style.posterFile ?? style.id+".webp",style.previewFile ?? style.id+".mp4"]) {
        try {
          const bytes = await readFile(join(process.cwd(),process.env.NODE_ENV === "production" ? "dist" : "public",folder,file));
          files.set(fingerprint(bytes),"/"+folder+"/"+file);
        } catch { /* The worker can supply missing files. */ }
      }
    }
    return files;
  })();
}

export async function assetLinks(styles: PublishedStyle[]) {
  const bundled = await staticAssets();
  const hashes = new Set(styles.flatMap(s => [s.previewHash,s.posterHash]).filter((v): v is string => !!v));
  const links = new Map<string,string>();
  for (const value of hashes) {
    const path = bundled.get(value);
    if (path) links.set(value,path);
  }
  const missing = [...hashes].filter(value => !links.has(value));
  if (missing.length) {
    const found = await PreviewAsset.find({_id:{$in:missing}}).select("_id").lean();
    for (const item of found) links.set(String(item._id),"/api/v1/igencut-worker/previews/"+item._id);
  }
  return {links,missing:missing.filter(value=>!links.has(value))};
}

export function displayStyle(style: PublishedStyle, links: Map<string,string>): IGenCutRenderStyle {
  const {previewHash,posterHash,...fields} = style;
  const previewUrl = previewHash && links.get(previewHash);
  const posterUrl = posterHash && links.get(posterHash);
  return {...fields,previewUrl,posterUrl,imageOnly:!previewUrl,noPoster:!posterUrl};
}
