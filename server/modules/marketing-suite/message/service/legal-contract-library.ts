import { model, Schema, Types } from "mongoose";
import { cloudinaryService } from "../../../../service/cloudinary.service";
import { resourceIndexingService } from "../../../../service/resource-indexing.service";
import { invalid } from "../../../finance/services/financial-calculations";
import { wordTemplate } from "./legal-contract-word";
import type { FeeLine } from "../../../../../shared/marketing-suite/legal-contract";

type Scope = { companyCode: string; branchId: string; leadId: string };
const schema = new Schema({
  companyCode: String, branchId: String, leadId: String, uploader: String, shared: Boolean,
  name: String, template: String, mappedTemplate: String, word: { type: Buffer, select: false },
  fees: { type: Schema.Types.Mixed, default: undefined }, resourceId: String,
}, { timestamps: true });
schema.index({ companyCode: 1, shared: 1, branchId: 1, leadId: 1, createdAt: -1 });
const Library = model("LeadContractTemplate", schema);

function access(scope: Scope, sharedOnly = false) {
  const { companyCode, branchId, leadId } = scope;
  return sharedOnly ? { companyCode, shared: true } :
    { companyCode, $or: [{ shared: true }, { shared: false, branchId, leadId }] };
}

export async function listTemplates(scope: Scope) {
  const rows = await Library.find(access(scope)).sort({ createdAt: -1, _id: -1 })
    .select("name createdAt shared").lean();
  return rows.map(({ _id, name, createdAt, shared }) => ({ id: String(_id), name, createdAt, shared }));
}

export async function loadTemplate(scope: Scope, id: unknown, sharedOnly = false) {
  const row = typeof id === "string" && /^[a-f0-9]{24}$/.test(id) &&
    await Library.findOne({ ...access(scope, sharedOnly), _id: id }).select("+word");
  if (!row) throw invalid("Không tìm thấy mẫu hợp đồng.", 404);
  return row;
}

export async function rememberFees(scope: Scope, id: string, shared: boolean, fees: FeeLine[], mappedTemplate: string) {
  await Library.updateOne({ ...access(scope), _id: id, shared, fees: { $exists: false } }, { $set: { fees, mappedTemplate } });
}

export async function archiveTemplate(scope: Scope, userId: string, shared: boolean, file: Express.Multer.File) {
  const id = new Types.ObjectId();
  const name = Buffer.from(file.originalname, "latin1").toString("utf8").replace(/[\\/\x00-\x1f]/g, "_").slice(-180);
  const docx = /\.docx$/i.test(name);
  const template = docx ? wordTemplate(file.buffer).template : file.buffer.toString("utf8").replace(/\r\n?/g, "\n").trim();
  if (!template || template.length > 60000 || /[\u0000\uFFFD]/.test(template))
    throw invalid("Mẫu phải có nội dung hợp lệ và tối đa 60.000 ký tự.");
  const { companyCode, leadId, branchId } = scope;
  const sourceKey = "lead.contract-template:" + id;
  let publicId: string | undefined;
  let resourceId: string | undefined;
  try {
    const asset = await cloudinaryService.uploadPrivateRaw(file.buffer, "lead/contract-templates", id + (docx ? ".docx" : ".txt"));
    publicId = asset.publicId;
    const resource = await resourceIndexingService.registerUploadedResource({
      companyCode, branchId: shared ? undefined : branchId, sourceKey, sourceType: "lead.contract-template",
      entityType: "contract-template", entityId: shared ? "company" : branchId + "-" + leadId + "-" + userId,
      entityLabel: shared ? "Mẫu công ty" : "Lead " + leadId.slice(-6),
      sourceRecordId: String(id), fileName: name, fileUrl: "", size: file.size,
      mimeType: docx ? "application/vnd.openxmlformats-officedocument.wordprocessingml.document" : "text/plain",
      storageProvider: "cloudinary", storagePublicId: publicId, storageResourceType: "raw",
      storageAccess: "authenticated", uploaderId: userId, sourceAudienceIds: shared ? undefined : [userId],
    });
    resourceId = String(resource._id);
    const row = await Library.create({ _id: id, companyCode, ...(!shared && { leadId, branchId }),
      uploader: userId, shared, template, name, resourceId, word: docx ? file.buffer : undefined });
    return { entry: { id: String(id), name, shared, createdAt: row.createdAt }, template };
  } catch {
    if (resourceId) await resourceIndexingService.trashSourceResource(companyCode, sourceKey).catch(() => undefined);
    if (publicId) await cloudinaryService.deleteRawAsset(publicId).catch(() => undefined);
    throw invalid("Không thể lưu mẫu vào iGen Drive. Hãy thử tải lại tệp.", 503);
  }
}
