import { createHash } from "node:crypto";
import { isIP } from "node:net";
import { lookup } from "node:dns/promises";
import { ResourceItemModel, type ResourceStorageAccess, type ResourceStorageProvider } from "../model/resource-item.model";
import { uploadCompanyFile } from "../modules/quotation/cloudinary";
import { config as quotationConfig } from "../modules/quotation/config.js";
import { UserModel } from "../model/user.model";
import { resourceIndexingService } from "./resource-indexing.service";
import { cloudinaryService } from "./cloudinary.service";

const maxGeneratedFileBytes = 120 * 1024 * 1024;

export interface GeneratedIgenDriveFileInput {
  companyCode: string;
  userId: string;
  userName?: string;
  sourceKey: string;
  name: string;
  fileUrl: string;
  mimeType: string;
  size?: number;
  sourceModule: string;
  storageProvider?: ResourceStorageProvider;
  storagePublicId?: string;
  storageResourceType?: string;
  storageAccess?: ResourceStorageAccess;
}

export interface GeneratedIgenDriveRepository {
  upsert(input: GeneratedIgenDriveFileInput): Promise<unknown>;
}

function generatedGroup(sourceKey: string, mimeType: string) {
  if (sourceKey.startsWith("assistant-studio:image-edit:")) return "Chỉnh sửa ảnh";
  if (sourceKey.startsWith("assistant-studio:video-merge:")) return "Ghép video";
  if (sourceKey.startsWith("assistant-studio:transcript:")) return "Chuyển giọng nói thành văn bản";
  if (sourceKey.startsWith("opusclip:")) return "OpusClip";
  if (mimeType.startsWith("image/")) return "Tạo ảnh";
  if (mimeType.startsWith("video/")) return "Tạo video";
  if (mimeType.startsWith("audio/")) return "Tạo âm thanh";
  return "Tài liệu";
}

export async function ensureGeneratedFolder(input: Pick<GeneratedIgenDriveFileInput, "companyCode" | "userId" | "sourceModule" | "sourceKey" | "mimeType">) {
  const sourceModule = input.sourceModule.trim().normalize("NFC") || "AI";
  const group = generatedGroup(input.sourceKey, input.mimeType.toLowerCase());
  const key = createHash("sha256").update(JSON.stringify([input.userId, sourceModule.toLowerCase()])).digest("hex");
  const common = {
    companyCode: input.companyCode.trim().toUpperCase(), sourceModule, sourceType: "ai.generated",
    sourceAudienceIds: [input.userId], requiredPermissions: ["resource:read"],
  };
  const root = await resourceIndexingService.upsertSystemFolder({
    ...common, name: sourceModule, parentId: null, systemFolderKey: `generated:${key}`,
  });
  const folder = await resourceIndexingService.upsertSystemFolder({
    ...common, name: group, parentId: root._id, sourceGroup: group, systemFolderKey: `generated:${key}:${group}`,
  });
  return { parentId: folder._id, sourceGroup: group };
}

const mongooseRepository: GeneratedIgenDriveRepository = {
  async upsert(input) {
    const companyCode = input.companyCode.trim().toUpperCase();
    const sourceKey = `generated:${input.userId}:${input.sourceKey}`;
    const destination = await ensureGeneratedFolder(input);
    return ResourceItemModel.findOneAndUpdate(
      { companyCode, sourceKey },
      {
        $setOnInsert: {
          companyCode,
          section: "local",
          type: "file",
          name: input.name.trim(),
          ...destination,
          roomId: null,
          fileUrl: input.fileUrl.trim(),
          mimeType: input.mimeType.trim() || "application/octet-stream",
          size: Math.max(0, Number(input.size) || 0),
          creatorUid: input.userId,
          creatorName: input.userName?.trim() || input.userId,
          managedType: "user",
          sourceKey,
          sourceType: "ai.generated",
          sourceModule: input.sourceModule.trim().slice(0, 80),
          sourceEntityType: "generated-file",
          sourceEntityId: sourceKey,
          sourceEntityLabel: input.name.trim(),
          storageProvider: input.storageProvider,
          storagePublicId: input.storagePublicId,
          storageResourceType: input.storageResourceType,
          storageAccess: input.storageAccess,
        },
      },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    ).lean();
  },
};

export function createGeneratedIgenDriveService(repository: GeneratedIgenDriveRepository = mongooseRepository) {
  return {
    async register(input: GeneratedIgenDriveFileInput) {
      const companyCode = String(input.companyCode || "").trim();
      const userId = String(input.userId || "").trim();
      const sourceKey = String(input.sourceKey || "").trim();
      const name = String(input.name || "").trim();
      const fileUrl = String(input.fileUrl || "").trim();
      const hasAuthenticatedStorage = input.storageAccess === "authenticated"
        && input.storageProvider === "cloudinary"
        && Boolean(input.storagePublicId);
      if (!companyCode || !userId || !sourceKey || sourceKey.length > 240 || !name || (!fileUrl && !hasAuthenticatedStorage)) {
        throw new Error("Thiếu thông tin để lưu tệp đã tạo vào iGen Drive.");
      }
      if (fileUrl && !/^https:\/\//i.test(fileUrl) && !fileUrl.startsWith("/api/")) {
        throw new Error("Đường dẫn tệp đã tạo không hợp lệ.");
      }
      return repository.upsert({
        ...input,
        companyCode,
        userId,
        sourceKey,
        name: name.replace(/[\\/:*?"<>|]/g, "-").slice(0, 300),
        fileUrl,
        mimeType: String(input.mimeType || "application/octet-stream").trim().slice(0, 160),
        sourceModule: String(input.sourceModule || "AI").trim().slice(0, 80),
        size: Math.max(0, Number(input.size) || 0),
      });
    },
  };
}

export const generatedIgenDriveService = createGeneratedIgenDriveService();

async function findExistingGeneratedFile(input: Pick<GeneratedIgenDriveFileInput, "companyCode" | "userId" | "sourceKey">) {
  const companyCode = input.companyCode.trim().toUpperCase();
  const userId = input.userId.trim();
  const sourceKey = String(input.sourceKey || "").trim();
  if (!companyCode || !userId || !sourceKey) return null;
  return ResourceItemModel.findOne({ companyCode, sourceKey: `generated:${userId}:${sourceKey}` }).lean();
}

function generatedPublicId(sourceKey: string, fileName: string, mimeType: string) {
  const digest = createHash("sha256").update(sourceKey).digest("hex").slice(0, 32);
  const extension = mimeType.toLowerCase().startsWith("image/")
    ? ""
    : /\.[a-z0-9]{1,8}$/i.exec(fileName)?.[0] || "";
  return `generated-${digest}${extension}`;
}

function generatedFolder(companyCode: string, sourceModule: string) {
  const safeCompany = companyCode.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "_").slice(0, 80) || "SYSTEM";
  const safeModule = sourceModule.trim().toLowerCase().replace(/[^a-z0-9_-]/g, "-").slice(0, 80) || "ai";
  return `igen_erp/igen-drive/generated/${safeCompany}/${safeModule}`;
}

function isPrivateAddress(address: string) {
  if (isIP(address) === 4) {
    const octets = address.split(".").map(Number);
    const [a, b] = octets;
    return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127)
      || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && b === 168) || (a === 198 && (b === 18 || b === 19))
      || a >= 224;
  }
  const normalized = address.toLowerCase();
  return normalized === "::" || normalized === "::1" || normalized.startsWith("fc")
    || normalized.startsWith("fd") || normalized.startsWith("fe8")
    || normalized.startsWith("fe9") || normalized.startsWith("fea")
    || normalized.startsWith("feb") || normalized.startsWith("::ffff:127.")
    || normalized.startsWith("::ffff:10.") || normalized.startsWith("::ffff:192.168.");
}

async function assertPublicHttpsUrl(url: URL) {
  if (url.protocol !== "https:" || url.username || url.password || url.hostname === "localhost" || url.hostname.endsWith(".localhost") || url.hostname.endsWith(".local")) {
    throw new Error("Đường dẫn tệp đã tạo không an toàn.");
  }
  if (isIP(url.hostname)) {
    if (isPrivateAddress(url.hostname)) throw new Error("Đường dẫn tệp đã tạo không an toàn.");
    return;
  }
  const addresses = await lookup(url.hostname, { all: true, verbatim: true });
  if (!addresses.length || addresses.some(item => isPrivateAddress(item.address))) {
    throw new Error("Đường dẫn tệp đã tạo không an toàn.");
  }
}

async function fetchGeneratedFile(url: URL) {
  await assertPublicHttpsUrl(url);
  const response = await fetch(url, { signal: AbortSignal.timeout(120_000), redirect: "error" });
  if (!response.ok || !response.body) throw new Error("Không tải được tệp vừa tạo để lưu vào iGen Drive.");
  const contentLength = Number(response.headers.get("content-length") || 0);
  if (contentLength > maxGeneratedFileBytes) throw new Error("Tệp tạo ra vượt quá 120 MB.");
  const chunks: Buffer[] = [];
  let size = 0;
  const reader = response.body.getReader();
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      const bytes = Buffer.from(value);
      size += bytes.length;
      if (size > maxGeneratedFileBytes) {
        await reader.cancel();
        throw new Error("Tệp tạo ra vượt quá 120 MB.");
      }
      chunks.push(bytes);
    }
  } finally {
    reader.releaseLock();
  }
  if (!size) throw new Error("Tệp tạo ra đang trống.");
  return Buffer.concat(chunks, size);
}

export async function saveGeneratedFileBufferToIgenDrive(
  input: Omit<GeneratedIgenDriveFileInput, "fileUrl"> & { buffer: Buffer },
) {
  if (!input.companyCode.trim() || !input.userId.trim() || !input.sourceKey.trim() || !input.name.trim()) {
    throw new Error("Thiếu thông tin chủ sở hữu hoặc tên tệp đã tạo.");
  }
  if (!input.buffer.length || input.buffer.length > maxGeneratedFileBytes) {
    throw new Error("Tệp tạo ra đang trống hoặc vượt quá 120 MB.");
  }
  if (input.sourceKey.length > 240) throw new Error("Mã nguồn tệp tạo ra quá dài.");
  const existing = await findExistingGeneratedFile(input);
  if (existing) return existing;
  const publicId = generatedPublicId(input.sourceKey, input.name, input.mimeType);
  const folder = generatedFolder(input.companyCode, input.sourceModule);
  const uploaded = input.sourceKey.startsWith("igencut:") && input.mimeType === "video/mp4"
    ? await cloudinaryService.uploadPrivateVideo(input.buffer, folder, publicId.replace(/\.mp4$/i, ""))
    : await uploadCompanyFile(input.buffer, input.name, input.mimeType, input.companyCode,
      quotationConfig.cloudinary, folder, publicId);
  return generatedIgenDriveService.register({
    ...input,
    fileUrl: "",
    size: input.buffer.length,
    storageProvider: "cloudinary",
    storagePublicId: uploaded.publicId,
    storageResourceType: uploaded.resourceType,
    storageAccess: "authenticated",
  });
}

export async function saveGeneratedFileUrlToIgenDrive(
  input: Omit<GeneratedIgenDriveFileInput, "fileUrl"> & { fileUrl: string },
) {
  const existing = await findExistingGeneratedFile(input);
  if (existing) return existing;
  const sourceUrl = input.fileUrl.trim();
  if (sourceUrl.startsWith("data:")) {
    const match = /^data:([^;,]+);base64,([A-Za-z0-9+/]+={0,2})$/i.exec(sourceUrl);
    if (!match) throw new Error("Dữ liệu tệp tạo ra không hợp lệ.");
    const buffer = Buffer.from(match[2], "base64");
    return saveGeneratedFileBufferToIgenDrive({ ...input, mimeType: input.mimeType || match[1], buffer });
  }
  if (sourceUrl.startsWith("/api/")) return generatedIgenDriveService.register({ ...input, fileUrl: sourceUrl });
  let url: URL;
  try { url = new URL(sourceUrl); } catch { throw new Error("Đường dẫn tệp đã tạo không hợp lệ."); }
  const buffer = await fetchGeneratedFile(url);
  return saveGeneratedFileBufferToIgenDrive({ ...input, buffer });
}

export async function saveUserGeneratedFileUrlToIgenDrive(input: {
  userId: string;
  sourceKey: string;
  name: string;
  mimeType: string;
  fileUrl: string;
  size?: number;
  sourceModule: string;
}) {
  const user = await UserModel.findById(input.userId).select("companyCode email displayName").lean();
  if (!user?.companyCode) throw new Error("Người tạo chưa thuộc doanh nghiệp để lưu tệp vào iGen Drive.");
  return saveGeneratedFileUrlToIgenDrive({
    ...input,
    companyCode: user.companyCode,
    userName: user.displayName || user.email,
  });
}

export async function markGeneratedIgenDriveFileDeleted(companyCode: string, userId: string, sourceKey: string) {
  return ResourceItemModel.updateOne(
    { companyCode: companyCode.trim().toUpperCase(), creatorUid: userId, sourceKey: `generated:${userId}:${sourceKey}` },
    { $set: { isDeleted: true } },
  );
}
