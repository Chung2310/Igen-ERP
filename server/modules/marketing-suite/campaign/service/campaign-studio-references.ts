import mongoose from "mongoose";
import type { Response } from "express";
import type { AuthenticatedRequest } from "../../shared/middleware/auth";
import type { CampaignStudioPlan, StudioReference } from "../../../../../shared/marketing-suite/campaign-studio";

function bucket() {
  return new mongoose.mongo.GridFSBucket(mongoose.connection.db!, { bucketName: "campaignStudio" });
}

export async function uploadReference(req: AuthenticatedRequest, res: Response) {
  if (!Buffer.isBuffer(req.body) || !req.body.length) return res.status(400).json({ message: "Thiếu tệp tham chiếu." });
  try {
    const store = bucket();
    const stream = store.openUploadStream("studio", { metadata: { userId: req.user!.id, companyCode: req.user!.companyCode } });
    await new Promise<void>((resolve, reject) => stream.once("error", reject).once("finish", () => resolve()).end(req.body));
    res.json({ status: "success", data: { id: String(stream.id) } });
    // Sweep abandoned uploads and old inputs without deleting generated media.
    const stale = store.find({ uploadDate: { $lt: new Date(Date.now() - 90 * 86400000) } }).limit(10);
    for await (const file of stale) await store.delete(file._id);
  } catch (error) {
    if (!res.headersSent) res.status(500).json({ message: "Không lưu được tệp tham chiếu." });
  }
}

async function lookup(plan: CampaignStudioPlan, ref: StudioReference, userId: string, companyCode: string) {
  const maxMB = ref.kind === "data" ? 20 : plan.tool === "image-motion" ? (ref.kind === "image" ? 10 : 50)
    : plan.tool === "edit-image" || ref.kind === "video" ? 15 : 4;
  const valid = ref.kind === "data" ? /\.(pdf|xlsx?|docx|csv)$/i.test(ref.name) : ref.kind === "image"
    ? /^image\/(jpeg|png|webp)$/i.test(ref.mime) : /^video\/(mp4|webm|quicktime|mov)$/i.test(ref.mime);
  if (!valid || !ref.id) throw new Error("Tệp tham chiếu không hợp lệ cho bài " + plan.post);
  const id = new mongoose.Types.ObjectId(ref.id);
  const file = await bucket().find({ _id: id, "metadata.userId": userId, "metadata.companyCode": companyCode }).next();
  if (!file || file.length > maxMB * 1024 * 1024) throw new Error("Không tìm thấy tệp hoặc tệp quá lớn cho bài " + plan.post);
  return id;
}

export async function verifyReferences(plans: CampaignStudioPlan[], userId: string, companyCode: string) {
  for (const plan of plans) for (const ref of plan.refs ?? []) await lookup(plan, ref, userId, companyCode);
}

export async function readReferences(plan: CampaignStudioPlan, userId: string, companyCode: string) {
  return Promise.all((plan.refs ?? []).map(async ref => {
    const id = await lookup(plan, ref, userId, companyCode);
    const chunks: Buffer[] = [];
    for await (const chunk of bucket().openDownloadStream(id)) chunks.push(chunk);
    const buffer = Buffer.concat(chunks);
    return { ...ref, buffer, dataUrl: ref.kind === "data" ? "" : "data:" + ref.mime + ";base64," + buffer.toString("base64") };
  }));
}
