import mongoose from "mongoose";
import { createHmac, timingSafeEqual } from "node:crypto";
import { deviceStyles, IGENCUT_RENDER_STYLE_LIBRARY, type IGenCutDevice } from "../../../../../shared/marketing-suite/igencut-render-styles";
import { assetLinks, displayStyle, RenderCatalog } from "./igencut-catalog";

export type RenderInput = { posts: number[]; sourceId?: string; openingImageId?: string; aspectRatio?: "9:16" | "16:9"; clipId?: string; style: string; notes: string; targetDevice?: string };
export const slideStyles = IGENCUT_RENDER_STYLE_LIBRARY.filter(style => style.fromText).map(style => style.id);
export const renderStyles = IGENCUT_RENDER_STYLE_LIBRARY.map(({ id }) => id);
export const RenderTask = mongoose.model("IGenCutRenderTask", new mongoose.Schema({
  owner: { type: String, required: true, index: true }, company: String, studio: Boolean, campaign: { type: String, required: function(this: { studio?: boolean }) { return !this.studio; }, index: true },
  slots: [String], posts: [Number], skippedPosts: [Number], sourceId: String, openingImageId: String, aspectRatio: String, clipId: String, notes: String, style: String,
  targetDevice: String, targetDeviceName: String, workerDeviceName: String, styleName:String,
  approvedAt: Date, slideBrief: String,
  status: { type: String, default: "waiting" }, lease: String, until: Date, finalizing: Boolean, progress: { type: Number, default: 0 },
  delivering: { type:Boolean, default:false }, generation: { type:Number, default:0 }, result: String, error: String,
  driveSyncAt: { type: Date, index: true, sparse: true },
}, { timestamps: true }));
const deviceSchema = new mongoose.Schema({ owner: {type:String,required:true}, device:{type:String,required:true}, name:String, revision:String, openingImage:Boolean, busy:Boolean, seen:{type:Date,required:true,expires:90} });
deviceSchema.index({owner:1,device:1},{unique:true});
export const RenderDevice = mongoose.model("IGenCutRenderDevice",deviceSchema);
export async function waitingRenderCampaigns(company: string, ids: string[]) {
  if (!ids.length) return new Set<string>();
  const rows = await RenderTask.aggregate<{_id:string;running:number}>([
    {$match:{company,campaign:{$in:ids},status:{$in:["waiting","running"]}}},
    {$group:{_id:"$campaign",running:{$sum:{$cond:[{$and:[{$eq:["$status","running"]},{$gt:["$until",new Date()]}]},1,0]}}}},
  ]);
  return new Set(rows.filter(row=>!row.running).map(row=>row._id));
}

export function onlineRenderDevices(owner: string) {
  return {owner,seen:{$gt:new Date(Date.now()-35_000)}};
}
export function renderDeviceName(device: string, name?: string | null) {
  return (name || "iGenCut") + " · " + device.slice(-6).toUpperCase();
}
export async function listRenderDevices(owner: string, includeOffline = false): Promise<IGenCutDevice[]> {
  const live = await RenderDevice.find(onlineRenderDevices(owner)).sort({name:1,device:1}).lean();
  const catalogs = await RenderCatalog.find({owner,...(includeOffline ? {} : {device:{$in:live.map(d=>d.device)}})}).sort({updatedAt:-1}).lean();
  const {links} = includeOffline ? await assetLinks(catalogs.flatMap(item=>item.styles)) : {links:new Map<string,string>()};
  const devices: IGenCutDevice[] = [];
  for (const item of live) {
    const catalog = catalogs.find(c=>c.device === item.device && c.revision === item.revision);
    if (item.revision && !catalog) continue;
    devices.push({device:item.device,name:renderDeviceName(item.device,item.name),busy:!!item.busy,online:true,
      version:catalog?.version,styles:catalog?.styles.map(s=>({
        ...displayStyle(s,links), openingImage:!!item.openingImage && s.id === "podcast-cam-hung" && s.fromText,
      }))});
  }
  if (includeOffline) for (const catalog of catalogs) {
    if (!live.some(item=>item.device === catalog.device)) devices.push({
      device:catalog.device,name:renderDeviceName(catalog.device,catalog.name),busy:false,online:false,
      version:catalog.version,styles:catalog.styles.map(s=>displayStyle(s,links)),
    });
  }
  return devices;
}
export const sourceBucket = () => new mongoose.mongo.GridFSBucket(mongoose.connection.db!, { bucketName: "igencutSource" });

export function ticketOwner(ticket: string, secret: string, now = Date.now()) {
  const match = /^([a-f0-9]{24})\.(\d{10})\.([a-f0-9]{64})$/.exec(ticket);
  if (!match || secret.length < 32 || Number(match[2]) <= now / 1000 || Number(match[2]) > now / 1000 + 95) return null;
  const digest = createHmac("sha256", secret).update("igencut-render:" + match[1] + "." + match[2]).digest();
  return timingSafeEqual(digest, Buffer.from(match[3], "hex")) ? match[1] : null;
}

export function validateRender(edit: Omit<RenderInput, "posts">, devices: IGenCutDevice[] = [], mode: "studio" | "campaign" = "studio") {
  if (edit.targetDevice && !devices.some(d=>d.device === edit.targetDevice && d.online !== false)) throw new Error("Máy dựng đã ngoại tuyến. Hãy chọn lại máy.");
  const style = deviceStyles(devices,edit.targetDevice).find(item => item.id === edit.style);
  if (!style) throw new Error("Máy dựng không hỗ trợ mẫu này. Hãy chọn lại mẫu hoặc máy dựng.");
  if (edit.style === "dao-ly" && (edit.notes?.trim().length || 0) < 6) throw new Error("Nhập ít nhất 6 ký tự lời thoại cho mẫu Đạo lý.");
  if (edit.openingImageId && !style.openingImage) throw new Error("Máy dựng hoặc mẫu đã chọn không hỗ trợ ảnh mở đầu. Hãy cập nhật iGenCut.");
  if (style?.fromText) {
    const length = edit.notes?.trim().length ?? 0;
    const missing = length === 0 && mode === "studio";
    if (edit.sourceId || edit.clipId || missing || (length > 0 && length < 4) || length > 3000 ||
        (edit.aspectRatio !== "9:16" && edit.aspectRatio !== "16:9")) throw new Error("Kiểm tra nội dung và tỷ lệ video slide.");
  } else if (!edit.sourceId || edit.aspectRatio) throw new Error("Kiểm tra video nguồn.");
  if (Boolean(style?.requiresClip) !== Boolean(edit.clipId)) throw new Error("Kiểm tra video bổ sung cho phong cách đã chọn.");
  return style;
}

// A text template can be reused, but each post must be reviewed independently.
export function campaignRenderJobs(edits: RenderInput[], devices: IGenCutDevice[]) {
  return edits.flatMap(edit => {
    const style = validateRender(edit, devices, "campaign");
    const groups = style.fromText ? edit.posts.map(post => [post]) : [edit.posts];
    return groups.map(posts => ({
      ...edit, posts, styleName: style.name,
      status: style.fromText ? "awaiting_approval" : "waiting",
    }));
  });
}

export function validateAssignments(edits: RenderInput[], count: number, devices: IGenCutDevice[] = []) {
  const assigned = new Set<number>();
  for (const edit of edits) {
    if (!edit.posts.length) throw new Error("Thiếu thông tin dựng video.");
    validateRender(edit, devices, "campaign");
    for (const post of edit.posts) {
      if (!Number.isInteger(post) || post < 1 || post > count || assigned.has(post)) throw new Error("Mỗi bài chỉ được gán một video và phải nằm trong lịch chiến dịch.");
      assigned.add(post);
    }
  }
  return assigned;
}

export async function validateSources(inputs: Omit<RenderInput, "posts">[], owner: string, company: string) {
  const ids = [...new Set(inputs.flatMap(input => [input.sourceId, input.clipId].filter((id): id is string => !!id)))].map(id => new mongoose.mongo.ObjectId(id));
  if (ids.length && (await sourceBucket().find({ _id: { $in: ids }, "metadata.owner": owner, "metadata.company": company, "metadata.mime": /^video\// }).toArray()).length !== ids.length) throw new Error("Không tìm thấy video nguồn thuộc tài khoản này.");
  const images = [...new Set(inputs.flatMap(input => input.openingImageId ? [input.openingImageId] : []))].map(id => new mongoose.mongo.ObjectId(id));
  if (images.length && (await sourceBucket().find({
    _id: { $in: images }, "metadata.owner": owner, "metadata.company": company, "metadata.mime": /^image\/(png|jpeg|webp)$/,
  }).toArray()).length !== images.length) throw new Error("Không tìm thấy ảnh mở đầu thuộc tài khoản này.");
}
