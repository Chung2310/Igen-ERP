import multer from "multer";
import { randomUUID } from "node:crypto";
import { cloudinaryService } from "../../../../service/cloudinary.service";

export type MessengerAttachmentType = "image" | "video" | "file";

export interface UploadedMessengerAttachment {
  type: MessengerAttachmentType;
  url: string;
  filename: string;
  mimeType: string;
  buffer: Buffer;
}

export const messengerAttachmentMulter = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 25 * 1024 * 1024, // 25 MB per file
    files: 10,
  },
});

export function classifyAttachmentType(mimeType: string, filename = ""): MessengerAttachmentType {
  const mime = String(mimeType || "").toLowerCase();
  if (mime.startsWith("image/")) return "image";
  if (mime.startsWith("video/")) return "video";
  const lowerName = filename.toLowerCase();
  if (/\.(png|jpe?g|gif|webp|bmp|avif)$/i.test(lowerName)) return "image";
  if (/\.(mp4|mov|webm|mkv|avi|m4v)$/i.test(lowerName)) return "video";
  return "file";
}

function sanitizeFilename(filename: string): string {
  const trimmed = String(filename || "file").trim();
  const safe = trimmed.replace(/[^a-zA-Z0-9._-]+/g, "_").replace(/^_+|_+$/g, "");
  return safe || "file";
}

export async function uploadMessengerAttachmentToCloudinary(
  file: Express.Multer.File,
  folder = "igen_erp/messenger_attachments",
): Promise<UploadedMessengerAttachment> {
  const type = classifyAttachmentType(file.mimetype, file.originalname);
  const safeName = sanitizeFilename(file.originalname);

  let url = "";
  if (type === "image" || type === "video") {
    url = await cloudinaryService.uploadMediaBuffer(file.buffer, folder);
  } else {
    const publicId = `${Date.now()}_${randomUUID().slice(0, 8)}_${safeName}`;
    const uploaded = await cloudinaryService.uploadPublicRaw(file.buffer, folder, publicId);
    url = uploaded.secureUrl;
  }

  return {
    type,
    url,
    filename: file.originalname || safeName,
    mimeType: file.mimetype || "application/octet-stream",
    buffer: file.buffer,
  };
}

export function attachmentTypeLabel(type: MessengerAttachmentType, filename?: string): string {
  if (type === "image") return "[Hình ảnh]";
  if (type === "video") return "[Video]";
  return filename ? `[Tệp: ${filename}]` : "[Tệp đính kèm]";
}
