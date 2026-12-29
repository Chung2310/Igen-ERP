import Joi from "joi";
import { deviceStyles } from "../../../../../shared/marketing-suite/igencut-render-styles";
import { validateRender, validateSources } from "../service/igencut-render";
import express, { Router, type Request, type Response, type RequestHandler } from "express";
import mongoose from "mongoose";
import { createHash, createHmac, randomUUID } from "node:crypto";
import { Transform } from "node:stream";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { assetLinks, catalogSchema, digestPattern, fingerprint, PreviewAsset, RenderCatalog } from "../service/igencut-catalog";
import { renderStyles, slideStyles, listRenderDevices, renderDeviceName, RenderDevice, RenderTask, sourceBucket, ticketOwner } from "../service/igencut-render";
import { saveUserGeneratedFileUrlToIgenDrive } from "../../../../service/igen-drive-generated.service";
import { scanAndEnqueueDueSlots } from "../service/campaign-scheduler.service";
import { campaignQueueService } from "../queue/campaign-queue";
import { MarketingCampaignModel } from "../model/marketing-campaign.model";
import { MarketingCampaignSlotModel } from "../model/marketing-campaign-slot.model";
import { cloudinaryService } from "../../shared/service/cloudinary.service";
import { AIMediaModel } from "../../shared/model/ai-media.model.ts";
import type { AuthenticatedRequest } from "../../shared/middleware/auth";

export const renderWeb = Router();
export const studioRender = Router();
const resources = Router();
renderWeb.use(resources);
studioRender.use(resources);
export const renderWorker = Router();
const limit = 100 * 1024 * 1024;
const route = (fn: (req: Request, res: Response) => Promise<unknown>): RequestHandler => (req,res,next) => { void fn(req,res).catch(next); };
const objectId = /^[a-f0-9]{24}$/i;
const ownerScope = (req: Request) => {
  const user = (req as AuthenticatedRequest).user;
  if (!user?.id || !user.companyCode) throw new Error("Thiếu thông tin người dùng.");
  return { owner: String(user.id), company: user.companyCode };
};
resources.post("/pair-device", route(async (req,res) => {
  const key = process.env.IGENCUT_WORKER_SECRET;
  if (!key || key.length < 32) return res.status(503).json({message:"ERP chưa cấu hình ghép máy dựng."});
  const {owner} = ownerScope(req);
  const email = (req as AuthenticatedRequest).user?.email;
  if (!email || !objectId.test(owner)) return res.sendStatus(403);
  const expiresAt = Date.now() + 5 * 60_000;
  const payload = Buffer.from(JSON.stringify({id:owner,email,expiresAt,nonce:randomUUID()})).toString("base64url");
  const signature = createHmac("sha256",key).update("igencut-pair-v1:" + payload).digest("base64url");
  return res.set("Cache-Control","no-store").json({data:{pairingToken:payload+"."+signature,expiresAt}});
}));
resources.post("/render-sources/opening-image", express.raw({type:["image/png","image/jpeg","image/webp"],limit:"4mb"}), route(async (req,res) => {
  const scope = ownerScope(req);
  if (!Buffer.isBuffer(req.body) || !req.body.length) return res.sendStatus(400);
  const {default:sharp} = await import("sharp");
  const info = await sharp(req.body).metadata().catch(()=>null);
  if (!info || !["png","jpeg","webp"].includes(info.format) || !req.is("image/"+info.format)) return res.sendStatus(415);
  const bucket = sourceBucket();
  const stream = bucket.openUploadStream("opening-image", {metadata:{...scope,mime:"image/"+info.format}});
  try {
    await pipeline([req.body],stream);
    return res.status(201).json({data:{id:stream.id.toString()}});
  } catch {
    await bucket.delete(stream.id).catch(()=>{});
    return res.status(400).json({message:"Không tải được ảnh mở đầu."});
  }
}));
resources.post("/render-sources", route(async (req,res) => {
  const scope = ownerScope(req);
  if (!req.is(["video/mp4","video/webm","video/quicktime"]) || Number(req.headers["content-length"]) > limit) return res.sendStatus(400);
  const bucket = sourceBucket();
  const stream = bucket.openUploadStream("source", { metadata: { ...scope, mime: req.headers["content-type"] } });
  let size = 0;
  const bounded = new Transform({ transform(chunk, _encoding, done) {
    size += chunk.length;
    done(size > limit ? new Error("Video vượt quá 100 MB.") : null, chunk);
  } });
  try {
    await pipeline(req,bounded,stream);
    if (!size) throw new Error("Video trống.");
    return res.status(201).json({ data: { id: stream.id.toString() } });
  } catch {
    await bucket.delete(stream.id).catch(() => {});
    if (!res.headersSent) res.status(400).json({ message: "Không tải được video (tối đa 100 MB)." });
  }
}));
resources.get("/render-sources/media-library", route(async (req,res) => {
  const {owner} = ownerScope(req);
  const cloudName = String(process.env.CLOUDINARY_CLOUD_NAME || "").trim();
  if (!cloudName) return res.json({data:[]});
  const rows = await AIMediaModel.find({userId:owner,mediaType:"video","metadata.status":{$ne:"failed"}})
    .select("url prompt createdAt metadata.title metadata.status metadata.thumbnailUrl")
    .sort({createdAt:-1})
    .limit(50)
    .lean();
  const media = rows.filter(row => {
    try {
      const url = new URL(row.url);
      return url.protocol === "https:" && url.hostname === "res.cloudinary.com"
        && url.pathname.startsWith(`/${cloudName}/video/upload/`);
    } catch { return false; }
  });
  return res.json({data:media});
}));
resources.post("/render-sources/from-media/:mediaId", route(async (req,res) => {
  const {owner,company} = ownerScope(req);
  const mediaId = String(req.params.mediaId);
  if (!objectId.test(mediaId)) return res.sendStatus(400);
  const media = await AIMediaModel.findOne({ _id:mediaId, userId:owner, mediaType:"video" })
    .select("url")
    .lean();
  if (!media?.url || media.url.startsWith("Không tìm thấy video trong Media của bạn.")) return res.status(404).json({message:"KhÃ´ng tÃ¬m tháº¥y video trong Media cá»§a báº¡n."});

  let sourceUrl: URL;
  try { sourceUrl = new URL(media.url); } catch { return res.sendStatus(400); }
  const cloudName = String(process.env.CLOUDINARY_CLOUD_NAME || "").trim();
  if (sourceUrl.protocol !== "https:" || sourceUrl.hostname !== "res.cloudinary.com" || !cloudName
    || !sourceUrl.pathname.startsWith(`/${cloudName}/video/upload/`)) return res.sendStatus(400);

  const response = await fetch(sourceUrl, { redirect:"error", signal:AbortSignal.timeout(120_000) });
  const mime = response.headers.get("content-type")?.split(";")[0].toLowerCase() || "";
  const length = Number(response.headers.get("content-length") || 0);
  if (!response.ok || !response.body || !mime.startsWith("video/") || (length && length > limit)) {
    return res.status(400).json({message:"Video không hợp lệ hoặc vượt quá 100 MB."});
  }

  const bucket = sourceBucket();
  const stream = bucket.openUploadStream("source", { metadata:{ owner, company, mime } });
  let size = 0;
  const bounded = new Transform({ transform(chunk, _encoding, done) {
    size += chunk.length;
    done(size > limit ? new Error("Video vượt quá 100 MB.") : null, chunk);
  } });
  try {
    await pipeline(Readable.fromWeb(response.body as unknown as import("node:stream/web").ReadableStream), bounded, stream);
    if (!size) throw new Error("Video trống.");
    return res.status(201).json({data:{id:stream.id.toString()}});
  } catch {
    await bucket.delete(stream.id).catch(() => {});
    if (!res.headersSent) return res.status(400).json({message:"Không thể chuẩn bị video từ Media của bạn."});
  }
}));
resources.get("/render-devices", route(async (req,res) => {
  const devices = await listRenderDevices(ownerScope(req).owner,true);
  return res.set("Cache-Control","no-store").json({data:devices});
}));
const studioInput = Joi.object({
  style: Joi.string().max(100).required(),
  notes: Joi.string().trim().allow("").max(3000).default(""),
  aspectRatio: Joi.string().valid("9:16","16:9"),
  sourceId: Joi.string().pattern(objectId),
  clipId: Joi.string().pattern(objectId),
  targetDevice: Joi.string().pattern(/^[a-f0-9-]{36}$/i),
}).required();
studioRender.post("/tasks", route(async (req,res) => {
  const scope = ownerScope(req);
  const {value, error} = studioInput.validate(req.body);
  if (error) return res.status(400).json({message:"Kiểm tra lại thiết lập video."});
  const devices = await listRenderDevices(scope.owner);
  const device = devices.find(d => d.device === value.targetDevice);
  if (value.targetDevice && !device) return res.status(409).json({message:"Máy dựng đã ngoại tuyến. Hãy chọn lại máy."});
  let styleName: string;
  try {
    styleName = validateRender(value,devices).name;
    await validateSources([value], scope.owner, scope.company);
  } catch {
    return res.status(400).json({message:"Kiểm tra nội dung, phong cách và video nguồn."});
  }
  const task = await RenderTask.create({...scope, ...value, styleName, studio:true, targetDeviceName:device?.name});
  return res.status(201).json({data:{id:task.id}});
}));
studioRender.get("/tasks", route(async (req,res) => {
  const tasks = await RenderTask.find({...ownerScope(req), studio:true})
    .select("style styleName status progress result until generation finalizing targetDeviceName workerDeviceName createdAt")
    .sort({_id:-1}).limit(50).lean();
  return res.set("Cache-Control","no-store").json({data:tasks.map(({until,...task}) =>
    task.status === "running" && until && until <= new Date() ? {...task,status:"waiting",progress:0,finalizing:false} : task)});
}));
studioRender.post("/tasks/:task/cancel", route(async (req,res) => {
  const generation = req.body?.generation;
  if (!objectId.test(String(req.params.task)) || !Number.isSafeInteger(generation) || generation < 0) return res.sendStatus(400);
  const result = await RenderTask.updateOne({
    ...ownerScope(req),studio:true,_id:req.params.task,generation,status:{$in:["waiting","running"]},
    $or:[{finalizing:{$ne:true}},{until:{$lte:new Date()}}],
  }, {$set:{status:"cancelled",progress:0,delivering:false},$unset:{lease:1,until:1,finalizing:1}});
  return result.modifiedCount ? res.json({data:true}) : res.sendStatus(409);
}));
async function canRetry(owner: string, task: {style?:string|null;targetDevice?:string|null;aspectRatio?:string|null}) {
  const live = await listRenderDevices(owner);
  if (task.targetDevice && !live.some(item=>item.device === task.targetDevice)) return false;
  return deviceStyles(live,task.targetDevice ?? undefined).some(style =>
    style.id === task.style && Boolean(style.fromText) === Boolean(task.aspectRatio));
}
studioRender.post("/tasks/:task/retry", route(async (req,res) => {
  if (!objectId.test(String(req.params.task))) return res.sendStatus(400);
  const filter = {...ownerScope(req),studio:true,_id:req.params.task,status:{$in:["failed","cancelled"]}};
  const task = await RenderTask.findOne(filter).lean();
  if (!task || !await canRetry(filter.owner,task)) return res.sendStatus(409);
  const result = await RenderTask.updateOne({...filter,generation:task.generation},
    {$inc:{generation:1},$unset:{workerDeviceName:1,lease:1,until:1,finalizing:1},$set:{status:"waiting",progress:0,error:"",delivering:false}});
  return result.modifiedCount ? res.json({data:true}) : res.sendStatus(409);
}));
renderWeb.get("/:id/render-tasks", route(async (req,res) => {
  const tasks = await RenderTask.find({ ...ownerScope(req), campaign: String(req.params.id) }).select("slots posts skippedPosts status progress error result delivering until targetDeviceName workerDeviceName notes slideBrief styleName aspectRatio").sort({ _id: 1 }).lean();
  const devices = await listRenderDevices(ownerScope(req).owner);
  const states = tasks.map(({until,...task}) => task.status === "running" && until && until <= new Date()
    ? {...task,status:"waiting",progress:0,delivering:false,workerDeviceName:undefined} : task);
  return res.json({ data: {tasks:states,online:devices.length,busy:devices.filter(device=>device.busy).length} });
}));
renderWeb.post("/:id/render-tasks/:task/approve", express.json({ limit: "32kb" }), route(async (req,res) => {
  const campaign = String(req.params.id);
  const taskId = String(req.params.task);
  const notes = typeof req.body?.notes === "string" ? req.body.notes.trim() : "";
  if (!objectId.test(campaign) || !objectId.test(taskId) || notes.length < 4 || notes.length > 3000) {
    return res.status(400).json({ message: "Nội dung slide cần từ 4 đến 3.000 ký tự." });
  }
  const scope = ownerScope(req);
  const filter = { ...scope, _id: taskId, campaign, status: "awaiting_approval", studio: { $ne: true },
    aspectRatio: { $in: ["9:16", "16:9"] }, slots: { $size: 1 }, posts: { $size: 1 } };
  const approved = await mongoose.connection.transaction(async session => {
    const task = await RenderTask.findOne(filter).session(session).lean();
    if (!task || !await MarketingCampaignModel.exists({
      _id: campaign, companyCode: scope.company, createdBy: scope.owner,
      status: { $in: ["draft", "preparing", "active", "paused"] },
    }).session(session)) return false;
    const slot = await MarketingCampaignSlotModel.findOneAndUpdate({
      _id: task.slots[0], campaignId: campaign, companyCode: scope.company, awaitingIgenCut: true,
      status: "planned", mediaType: "video", mediaSource: "drive",
      "realImageDirectUrls.0": { $exists: false }, "realImageDriveUrls.0": { $exists: false },
    }, { $set: { approvedSlideScript: notes, prepareAt: new Date() } }, { session });
    if (!slot) return false;
    const result = await RenderTask.updateOne(filter, {
      $set: { notes, status: "waiting", approvedAt: new Date() },
    }, { session });
    if (!result.modifiedCount) throw new Error("Không thể lưu duyệt kịch bản.");
    return String(slot._id);
  });
  if (!approved) return res.status(409).json({ message: "Bài đã được duyệt hoặc không còn chờ dựng slide. Hãy tải lại chi tiết chiến dịch." });
  // The scheduled scan retries if dispatch is unavailable after the transaction.
  await scanAndEnqueueDueSlots({ campaignId: campaign, slotId: approved })
    .catch(error => console.error("[iGenCut] Chưa xếp hàng viết bài", error));
  return res.json({ data: true });
}));
renderWeb.post("/:id/render-tasks/:task/retry", route(async (req,res) => {
  if (!objectId.test(String(req.params.task))) return res.sendStatus(400);
  const filter = { ...ownerScope(req), campaign: String(req.params.id), _id: req.params.task, status: "failed" };
  const task = await RenderTask.findOne(filter).lean();
  if (!task || !await canRetry(filter.owner,task)) return res.sendStatus(409);
  const update = await RenderTask.updateOne({...filter,generation:task.generation}, { $inc:{generation:1}, $unset:{workerDeviceName:1}, $set: { status: "waiting", progress: 0, error: "", delivering:false } });
  return update.modifiedCount ? res.json({ data: true }) : res.sendStatus(409);
}));
// Only immutable artwork from published templates is exposed here, never source or result videos.
renderWorker.get("/previews/:hash", route(async (req,res) => {
  const hash = String(req.params.hash);
  if (!digestPattern.test(hash)) return res.sendStatus(404);
  const asset = await PreviewAsset.findById(hash);
  if (!asset?.data || !asset.mime) return res.sendStatus(404);
  const bytes = asset.data;
  res.set({"Cache-Control":"public, max-age=31536000, immutable","Accept-Ranges":"bytes","X-Content-Type-Options":"nosniff","Content-Security-Policy":"default-src 'none'; sandbox"}).type(asset.mime);
  const ranges = req.range(bytes.length);
  if (ranges === -1) return res.set("Content-Range","bytes */"+bytes.length).sendStatus(416);
  if (Array.isArray(ranges) && ranges.type === "bytes" && ranges.length === 1) {
    const {start,end} = ranges[0];
    return res.status(206).set("Content-Range","bytes "+start+"-"+end+"/"+bytes.length).send(bytes.subarray(start,end+1));
  }
  return res.send(bytes);
}));
renderWorker.use((req,res,next) => {
  const owner = ticketOwner(req.get("authorization")?.replace(/^Bearer /,"") || "", process.env.IGENCUT_WORKER_SECRET || "");
  if (!owner) { res.sendStatus(401); return; }
  res.locals.owner = owner;
  next();
});
const leaseUntil = () => new Date(Date.now() + 120_000);
function workerDevice(req: Request) {
  const device = req.get("x-igencut-device");
  return device && /^[a-f0-9-]{36}$/i.test(device) ? device : null;
}
function deviceScope(req: Request) {
  const device = workerDevice(req);
  // A null target also matches older tasks with no device preference.
  return {targetDevice: device ? {$in:[null, device]} : null};
}
renderWorker.post("/catalog",route(async (req,res)=>{
  const device = workerDevice(req);
  const {value,error} = catalogSchema.validate(req.body,{convert:false});
  if (!device || error) return res.sendStatus(400);
  const revision = fingerprint(JSON.stringify(req.body));
  const owner = res.locals.owner;
  const {missing} = await assetLinks(value.styles);
  await RenderCatalog.updateOne({owner,device},{$set:{...value,revision}},{upsert:true});
  return res.json({missing});
}));
renderWorker.post("/catalog/:hash",express.raw({type:"application/octet-stream",limit:"12mb"}),route(async(req,res)=>{
  const device = workerDevice(req);
  const hash = String(req.params.hash);
  const bytes = req.body;
  if (!device || !digestPattern.test(hash) || !Buffer.isBuffer(bytes) || fingerprint(bytes)!==hash) return res.sendStatus(400);
  const mime = bytes.toString("latin1",4,8)==="ftyp" ? "video/mp4"
    : bytes.toString("latin1",0,4)==="RIFF" && bytes.toString("latin1",8,12)==="WEBP" ? "image/webp"
    : bytes[0]===255 && bytes[1]===216 && bytes[2]===255 ? "image/jpeg" : null;
  if (!mime) return res.sendStatus(415);
  const key = mime==="video/mp4" ? "styles.previewHash" : "styles.posterHash";
  if (!await RenderCatalog.exists({owner:res.locals.owner,device,[key]:hash})) return res.sendStatus(403);
  await PreviewAsset.updateOne({_id:hash},{$setOnInsert:{mime,data:bytes}},{upsert:true});
  return res.sendStatus(201);
}));
async function markOnline(req: Request, owner: string, busy=true) {
  const device = workerDevice(req);
  if (!device) return null;
  const name = typeof req.body?.deviceName === "string" ? req.body.deviceName.trim().slice(0,100) : "";
  const revision = req.path === "/claim" ? {revision:req.body?.catalogRevision || null,openingImage:req.body?.openingImage === true} : {};
  await RenderDevice.updateOne({owner,device},{ $set:{seen:new Date(),busy,...revision,...(name ? {name} : {})} },{upsert:true});
  return renderDeviceName(device,name);
}
renderWorker.post("/claim", route(async (req,res) => {
  const resume = req.body?.resume;
  const revision = req.body?.catalogRevision;
  const device = workerDevice(req);
  if (revision !== undefined && (!device || typeof revision !== "string" || !digestPattern.test(revision))) return res.sendStatus(400);
  const catalog = revision && await RenderCatalog.findOne({owner:res.locals.owner,device,revision}).lean();
  if (revision && !catalog) return res.json({syncCatalog:true});
  if (catalog && req.body.deviceName && typeof req.body.deviceName === "string" && catalog.name !== req.body.deviceName) {
    await RenderCatalog.updateOne({_id:catalog._id},{$set:{name:req.body.deviceName.trim().slice(0,100)}});
  }
  const edits: string[] = catalog ? catalog.styles.filter((s: {fromText:boolean})=>!s.fromText).map((s:{id:string})=>s.id) : renderStyles.filter(id=>!slideStyles.includes(id));
  const slides: string[] = req.body?.slides !== true ? [] : catalog ? catalog.styles.filter((s:{fromText:boolean})=>s.fromText).map((s:{id:string})=>s.id) : slideStyles;
  const compatible = {...(req.body?.openingImage === true ? {} : {openingImageId:null}), $or:[{style:{$in:edits},aspectRatio:null},{style:{$in:slides},aspectRatio:{$in:["9:16","16:9"]}}]};
  const workerDeviceName = await markOnline(req,res.locals.owner,Boolean(resume) || req.body?.ready !== true);
  if (resume) {
    if (!objectId.test(String(resume.id)) || typeof resume.lease !== "string" || !resume.lease) return res.sendStatus(400);
    const identity = {_id:String(resume.id),owner:res.locals.owner,lease:resume.lease,...deviceScope(req)};
    const current = await RenderTask.findOneAndUpdate({...identity,...compatible,status:"running"},{$set:{until:leaseUntil(),workerDeviceName}},{returnDocument:"after"});
    if (current) return res.json({id:current.id,lease:current.lease,style:current.style,...(current.openingImageId ? {openingImage:true} : {}),aspectRatio:current.aspectRatio,notes:current.notes,posts:current.posts,generation:current.generation || 0});
    if (await RenderTask.exists({...identity,status:"done"})) return res.json({done:true});
    return res.sendStatus(409);
  }
  if (req.body?.ready !== true) return res.json(null);
  const lease = randomUUID();
  const job = await RenderTask.findOneAndUpdate({ owner: res.locals.owner, ...deviceScope(req),
    $and:[compatible], $or: [{status:"waiting"}, {status:"running",until:{$lte:new Date()}}] },
    { $set: { status:"running", lease, until:leaseUntil(), progress:0, delivering:false, finalizing:false, workerDeviceName } }, { sort:{ _id:1 },returnDocument:"after" });
  return res.json(job ? { id:job.id, lease, style:job.style, ...(job.openingImageId ? {openingImage:true} : {}), aspectRatio:job.aspectRatio, notes:job.notes, posts:job.posts,generation:job.generation || 0 } : null);
}));
function claim(req: Request,res: Response) {
  return { _id: String(req.params.task), owner:res.locals.owner, ...deviceScope(req), status:"running", lease:req.get("x-render-lease") || "" };
}
renderWorker.use("/:task", (req,res,next) => { if (!objectId.test(String(req.params.task))) { res.sendStatus(400); return; } next(); });
renderWorker.get(["/:task/source", "/:task/clip", "/:task/opening-image"], route(async (req,res) => {
  const job = await RenderTask.findOne(claim(req,res));
  if (!job) return res.sendStatus(409);
  const bucket = sourceBucket();
  const sourceId = req.path.endsWith("/opening-image") ? job.openingImageId : req.path.endsWith("/clip") ? job.clipId : job.sourceId;
  if (!sourceId) return res.sendStatus(404);
  const id = new mongoose.mongo.ObjectId(sourceId);
  const source = await bucket.find({ _id:id, "metadata.owner":job.owner, "metadata.company":job.company }).next();
  if (!source) return res.sendStatus(404);
  res.type(source.metadata?.mime || "video/mp4");
  res.set("Content-Length",String(source.length));
  await pipeline(bucket.openDownloadStream(id),res);
}));
renderWorker.post("/:task/progress", route(async (req,res) => {
  await markOnline(req,res.locals.owner);
  const progress = Number(req.body?.progress);
  if (!Number.isInteger(progress) || progress < 0 || progress > 99) return res.sendStatus(400);
  const failed = typeof req.body?.error === "string" && req.body.error.trim();
  const update = await RenderTask.updateOne(claim(req,res), { $max:{progress}, $set:failed ? {status:"failed",error:failed.slice(0,500)} : {until:leaseUntil(),...(req.body?.delivering === true ? {delivering:true} : {})} });
  return res.sendStatus(update.matchedCount ? 200 : 409);
}));
renderWorker.post("/:task/result", route(async (req,res) => {
  const completed = () => RenderTask.exists({_id:String(req.params.task),owner:res.locals.owner,lease:req.get("x-render-lease") || "",status:"done"});
  const renewed = await RenderTask.findOneAndUpdate(claim(req,res), {$set:{until:leaseUntil()}}).select("studio");
  if (!renewed) return res.sendStatus(await completed() ? 200 : 409);
  await new Promise<void>((resolve,reject) => express.raw({type:"video/mp4",limit:"100mb"})(req,res,(error?: unknown)=>error ? reject(error) : resolve()));
  if (!Buffer.isBuffer(req.body) || req.body.toString("ascii",4,8) !== "ftyp") return res.sendStatus(400);
  if (renewed.studio && !await RenderTask.exists(claim(req,res))) return res.sendStatus(409);
  const hash = createHash("sha256").update(req.body).digest("hex");
  const url = await cloudinaryService.uploadMediaBuffer(req.body, "igencut-results", [req.params.task,req.get("x-render-lease"),hash].join("-"));
  if (renewed.studio) {
    const locked = await RenderTask.updateOne(claim(req,res), {$set:{finalizing:true,until:leaseUntil()}});
    if (!locked.matchedCount) return res.sendStatus(await completed() ? 200 : 409);
    await saveUserGeneratedFileUrlToIgenDrive({
      userId: String(res.locals.owner),
      sourceKey: `igencut:${req.params.task}`,
      sourceModule: "Marketing",
      name: `Video-IgenCut-${req.params.task}.mp4`,
      mimeType: "video/mp4",
      fileUrl: url,
    }).catch(async error => {
      await RenderTask.updateOne(claim(req,res), {$unset:{finalizing:1}});
      throw error;
    });
    const studio = await RenderTask.updateOne(claim(req,res), {$set:{status:"done",result:url,progress:100},$unset:{finalizing:1}});
    return res.sendStatus(studio.matchedCount || await completed() ? 200 : 409);
  }
  const accepted = await mongoose.connection.transaction(async session => {
    // Commit the Drive sync request together with the video and its campaign slots.
    const job = await RenderTask.findOneAndUpdate({...claim(req,res),studio:{$ne:true}},
      { $set:{ status:"done",result:url,progress:100,delivering:false,driveSyncAt:new Date() } }, { session });
    if (!job) return false;
    const targets = { _id:{$in:job.slots}, campaignId:job.campaign, companyCode:job.company };
    if (await MarketingCampaignSlotModel.exists({...targets,status:"planned",lockExpiresAt:{$gt:new Date()}}).session(session)) {
      throw new Error("Bài đang lưu thay đổi. Vui lòng thử lại.");
    }
    const eligible = await MarketingCampaignSlotModel.find({
      ...targets, mediaType:"video", mediaSource:"drive",
      $or: [
        { status: "planned" },
        { approvedSlideScript: { $exists: true }, awaitingIgenCut: true,
          status: { $in: ["queued", "generating", "researching", "writing", "scoring", "awaiting_assets", "retrying", "needs_attention", "failed"] } },
      ],
      "realImageDirectUrls.0":{$exists:false}, "realImageDriveUrls.0":{$exists:false},
    }).select("_id status").session(session).lean();
    const ids = new Set(eligible.map(slot => String(slot._id)));
    await MarketingCampaignSlotModel.updateMany({...targets,_id:{$in:[...ids]}},
      {$set:{mediaSource:"upload",realImageDirectUrls:[url]}},{session});
    await MarketingCampaignSlotModel.updateMany(targets,{$set:{awaitingIgenCut:false}},{session});
    // If the text arrived first, resume at media without writing over the user's edits.
    const ready = eligible.filter(slot => slot.status === "awaiting_assets").map(slot => String(slot._id));
    if (ready.length) await MarketingCampaignSlotModel.updateMany({
      ...targets, _id: { $in: ready }, status: "awaiting_assets",
    }, {
      $set: { status: "generating_media" },
      $push: { transitions: { from: "awaiting_assets", to: "generating_media", reason: "Đã nhận video iGenCut.", at: new Date() } },
    }, { session });
    const skippedPosts = job.posts.filter((_,index) => !ids.has(job.slots[index]));
    if (skippedPosts.length) await RenderTask.updateOne({_id:job._id},{$set:{skippedPosts}},{session});
    return ready;
  });
  if (accepted) {
    for (const slotId of accepted) {
      await campaignQueueService.addMediaJob(slotId)
        .catch(error => console.error("[iGenCut] Chờ khôi phục tác vụ gắn video", error));
    }
  }
  return res.sendStatus(accepted || await completed() ? 200 : 409);
}));
