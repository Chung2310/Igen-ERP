import { withUploadQuota } from "../service/erp-usage";
import { Response } from "express";
import type { AuthenticatedRequest } from "../middleware/auth";
import { cloudinaryService } from "../service/cloudinary.service";
import { managedUploadService } from "../service/managed-upload.service";
import { DEFAULT_MEDIA_UPLOAD_LIMITS, getMediaUploadLimits, type MediaUploadLimits } from "../service/media-upload-limits";

interface MediaControllerDependencies {
  cloudinary: Pick<typeof cloudinaryService, "uploadMedia">;
  managedUpload: Pick<typeof managedUploadService, "createPendingUpload">;
  getUploadLimits?: () => Promise<MediaUploadLimits>;
}

function formatMegabytes(bytes: number): string {
  const rounded = Math.round((bytes / (1024 * 1024)) * 10) / 10;
  return Number.isInteger(rounded) ? `${rounded} MB` : `${rounded.toFixed(1)} MB`;
}

function isVideoUpload(mimeType?: unknown, fileName?: unknown, file?: unknown): boolean {
  const mime = String(mimeType || "").trim().toLowerCase();
  if (mime.startsWith("video/") || mime.startsWith("audio/")) return true;
  const dataUri = String(file || "").slice(0, 64).toLowerCase();
  if (dataUri.startsWith("data:video/") || dataUri.startsWith("data:audio/")) return true;
  const name = String(fileName || "").trim().toLowerCase();
  return /\.(mp4|mov|webm|avi|mkv|m4v|wmv|mp3|wav|flac|aac|m4a|ogg|opus|aiff)$/i.test(name);
}

function estimateBase64Bytes(file?: unknown): number | null {
  if (typeof file !== "string" || !file.startsWith("data:")) return null;
  const commaIndex = file.indexOf(",");
  if (commaIndex === -1) return null;
  const base64Length = file.length - commaIndex - 1;
  if (base64Length <= 0) return null;
  const padding = file.endsWith("==") ? 2 : file.endsWith("=") ? 1 : 0;
  return Math.max(0, Math.floor((base64Length * 3) / 4) - padding);
}

function uploadMaxBytes(meta: { mimeType?: unknown; fileName?: unknown; file?: unknown }, limits: MediaUploadLimits) {
  if (isVideoUpload(meta.mimeType, meta.fileName, meta.file)) return limits.video;
  const isImage = String(meta.mimeType || "").startsWith("image/")
    || meta.mimeType === "application/pdf"
    || String(meta.file || "").startsWith("data:image/")
    || String(meta.file || "").startsWith("data:application/pdf;")
    || /\.(png|jpe?g|webp|gif|bmp|svg|tiff?|avif|heic|pdf)$/i.test(String(meta.fileName || ""));
  return isImage ? limits.image : limits.raw;
}

function formatMediaSizeLimitError(
  errorMessage: string,
  meta?: { size?: unknown; mimeType?: unknown; fileName?: unknown; file?: unknown },
  limits: MediaUploadLimits = DEFAULT_MEDIA_UPLOAD_LIMITS,
): string | null {
  const isExplicitSizeError =
    /file size too large|request entity too large|payload too large|entity too large|maximum.*size|exceeds.*limit|\b413\b/i.test(
      errorMessage,
    );
  const isTransportFailure =
    /econnreset|socket hang up|epipe|etimedout|timeout|\[object object\]/i.test(errorMessage);

  const gotMatch = errorMessage.match(/got\s+(\d+)/i);
  const maxMatch = errorMessage.match(/maximum(?:\s+is)?\s+(\d+)/i);
  const gotBytes = gotMatch
    ? Number(gotMatch[1])
    : typeof meta?.size === "number" && Number.isFinite(meta.size) && meta.size > 0
      ? meta.size
      : estimateBase64Bytes(meta?.file);

  const inferredMaxBytes = uploadMaxBytes(meta || {}, limits);
  const maxBytes = maxMatch ? Number(maxMatch[1]) : inferredMaxBytes;

  if (!isExplicitSizeError && !(isTransportFailure && gotBytes && gotBytes > inferredMaxBytes)) {
    return null;
  }

  if (gotBytes && maxBytes) {
    return `Tệp quá lớn (${formatMegabytes(gotBytes)}). Dung lượng tối đa cho loại tệp này là ${formatMegabytes(maxBytes)}. Vui lòng nén tệp nhỏ hơn.`;
  }
  if (maxBytes) {
    return `Tệp quá lớn. Dung lượng tối đa cho loại tệp này là ${formatMegabytes(maxBytes)}. Vui lòng nén tệp nhỏ hơn.`;
  }
  return "Tệp quá lớn so với dung lượng tối đa cho phép. Vui lòng nén tệp nhỏ hơn.";
}

export function createMediaController(dependencies: MediaControllerDependencies) {
  return {
    async uploadLimits(_req: AuthenticatedRequest, res: Response) {
      const limits = await dependencies.getUploadLimits?.() || DEFAULT_MEDIA_UPLOAD_LIMITS;
      return res.status(200).json({ status: "success", limits });
    },
    /** POST /api/v1/media/upload */
    async upload(req: AuthenticatedRequest, res: Response) {
      let limits = DEFAULT_MEDIA_UPLOAD_LIMITS;
      try {
        limits = await dependencies.getUploadLimits?.() || DEFAULT_MEDIA_UPLOAD_LIMITS;
        const { file, folder, sourceType, name, fileName, mimeType, size, companyCode } = req.body;
        const declaredBytes =
          typeof size === "number" && Number.isFinite(size) && size > 0
            ? size
            : estimateBase64Bytes(file);
        const gotBytes = Math.max(declaredBytes || 0, estimateBase64Bytes(file) || 0);
        const inferredMaxBytes = uploadMaxBytes({ mimeType, fileName: fileName || name, file }, limits);
        if (gotBytes && gotBytes > inferredMaxBytes) {
          return res.status(413).json({
            status: "error",
            message: `Tệp quá lớn (${formatMegabytes(gotBytes)}). Dung lượng tối đa cho loại tệp này là ${formatMegabytes(inferredMaxBytes)}. Vui lòng nén tệp nhỏ hơn.`,
          });
        }
        if (sourceType) {
          if (!req.user?.id || !req.user.companyCode) {
            return res.status(401).json({ status: "error", message: "Người dùng chưa xác thực." });
          }
          const target = req.user.role === "superadmin" && companyCode ? String(companyCode).trim().toUpperCase() : req.user.companyCode;
          const pending = await withUploadQuota(target, estimateBase64Bytes(file) || gotBytes || 0, () => dependencies.managedUpload.createPendingUpload(
            {
              companyCode: req.user.role === "superadmin" && companyCode
                ? String(companyCode).trim().toUpperCase()
                : req.user.companyCode,
              branchId: req.user.branchId,
              actorId: req.user.id,
              actorName: req.user.email,
            },
            {
              sourceType,
              file,
              fileName: fileName || name,
              mimeType,
              size,
            },
          ), () => null);
          return res.status(200).json({
            status: "success",
            url: pending.fileUrl,
            storagePublicId: pending.storagePublicId,
            uploadToken: pending.token,
          });
        }

        const secureUrl = await withUploadQuota(req.user?.companyCode || "", estimateBase64Bytes(file) || gotBytes || 0,
          () => dependencies.cloudinary.uploadMedia(file, folder, { fileName: fileName || name, mimeType }), url => ({ url }));
        return res.status(200).json({ status: "success", url: secureUrl });
      } catch (error: any) {
        if (error?.code === "ERP_LIMIT") return res.status(error.statusCode).json({ status: "error", message: error.message, code: error.code });
        console.error("[mediaController.upload] Error:", error);
        const errorText = String(error?.message || error);
        if (/cloud_name is disabled/i.test(errorText)) {
          return res.status(503).json({
            status: "error",
            message: "Dịch vụ lưu trữ tệp đang tạm ngưng hoạt động. Vui lòng liên hệ quản trị viên để kiểm tra lại.",
          });
        }
        const sizeLimitMessage = formatMediaSizeLimitError(errorText, {
          size: req.body?.size,
          mimeType: req.body?.mimeType,
          fileName: req.body?.fileName || req.body?.name,
          file: req.body?.file,
        }, limits);
        if (sizeLimitMessage) {
          return res.status(413).json({
            status: "error",
            message: sizeLimitMessage,
          });
        }
        return res.status(500).json({
          status: "error",
          message: "Lỗi tải file. Vui lòng tải lại sau.",
        });
      }
    },
  };
}

export const mediaController = createMediaController({
  cloudinary: cloudinaryService,
  managedUpload: managedUploadService,
  getUploadLimits: getMediaUploadLimits,
});
