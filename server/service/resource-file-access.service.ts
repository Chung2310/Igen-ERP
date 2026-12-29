import type { ResourceStorageAccess, ResourceStorageProvider } from "../model/resource-item.model";
import { cloudinaryService } from "./cloudinary.service";

export interface FileAccessibleResource {
  _id: unknown;
  fileUrl?: string;
  name?: string;
  mimeType?: string;
  storageProvider?: ResourceStorageProvider;
  storagePublicId?: string;
  storageResourceType?: string;
  storageAccess?: ResourceStorageAccess;
}

interface ResourceUrlSigner {
  signVideo(publicId: string, expiresAt: Date): string;
  signRaw(publicId: string, expiresAt: Date): string;
  signImage(publicId: string, expiresAt: Date, format?: string): string;
}

interface ResourceFileAccessDependencies {
  signer: ResourceUrlSigner;
  now?: () => Date;
}

function imageFormat(item: FileAccessibleResource): string | undefined {
  // Legacy image IDs contain a literal extension. New IDs can serve the original
  // without specifying a format, even if the user renames the Drive file.
  const suffix = /\.(png|jpe?g|webp|gif|avif|svg|bmp|ico)$/i.exec(item.storagePublicId || "")?.[1];
  if (!suffix) return undefined;
  const format = /^image\/(png|jpe?g|webp|gif|avif|svg|bmp|ico)(?:\+xml)?(?:;|$)/i.exec(item.mimeType || "")?.[1] || suffix;
  return format.toLowerCase().replace(/^jpeg$/, "jpg");
}

export function createResourceFileAccessService(dependencies: ResourceFileAccessDependencies) {
  return {
    withReadableFileUrl<T extends FileAccessibleResource>(item: T): T {
      if (
        item.storageAccess !== "authenticated"
        || item.storageProvider !== "cloudinary"
        || !item.storagePublicId
      ) {
        return item;
      }
      const now = dependencies.now?.() || new Date();
      const expiresAt = new Date(now.getTime() + 5 * 60 * 1000);
      if (item.storageResourceType === "video") {
        return { ...item, fileUrl: dependencies.signer.signVideo(item.storagePublicId, expiresAt) };
      }
      const fileUrl = item.storageResourceType === "raw"
        ? dependencies.signer.signRaw(item.storagePublicId, expiresAt)
        : dependencies.signer.signImage(item.storagePublicId, expiresAt, imageFormat(item));
      return { ...item, fileUrl };
    },
  };
}

export const resourceFileAccessService = createResourceFileAccessService({
  signer: {
    signVideo: (publicId, expiresAt) => cloudinaryService.createSignedVideoUrl(publicId, expiresAt),
    signRaw: (publicId, expiresAt) => cloudinaryService.createSignedRawUrl(publicId, expiresAt),
    signImage: (publicId, expiresAt, format) => cloudinaryService.createSignedImageUrl(publicId, expiresAt, format),
  },
});
