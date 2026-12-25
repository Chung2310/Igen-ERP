import { v2 as cloudinary } from "cloudinary";

export type MediaUploadLimits = { image: number; video: number; raw: number };
export const DEFAULT_MEDIA_UPLOAD_LIMITS: MediaUploadLimits = {
  image: 10 * 1024 * 1024,
  video: 100 * 1024 * 1024,
  raw: 10 * 1024 * 1024,
};

// This relay uses an unchunked upload. Larger account allowances require a
// separate chunked upload flow, and must not be advertised by this endpoint.
const RELAY_MAX_BYTES = 100 * 1024 * 1024;

export function createMediaUploadLimitsService(loadUsage: () => Promise<unknown>) {
  let cached: MediaUploadLimits = { ...DEFAULT_MEDIA_UPLOAD_LIMITS };
  let expiresAt = 0;
  let pending: Promise<MediaUploadLimits> | undefined;
  return async (): Promise<MediaUploadLimits> => {
    if (Date.now() < expiresAt) return { ...cached };
    if (!pending) {
      pending = (async () => {
        try {
          const usage = await loadUsage() as { media_limits?: Record<string, unknown> };
          const next = { ...cached };
          for (const type of ["image", "video", "raw"] as const) {
            const value = usage?.media_limits?.[`${type}_max_size_bytes`];
            if (typeof value === "number" && Number.isSafeInteger(value) && value > 0) {
              next[type] = Math.min(value, RELAY_MAX_BYTES);
            }
          }
          cached = next;
          expiresAt = Date.now() + 10 * 60_000;
        } catch {
          // Keep the last known allowances through transient provider failures.
          expiresAt = Date.now() + 60_000;
        }
        return { ...cached };
      })();
    }
    try { return { ...await pending }; }
    finally { pending = undefined; }
  };
}

export const getMediaUploadLimits = createMediaUploadLimitsService(async () => {
  const { CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET } = process.env;
  if (!CLOUDINARY_CLOUD_NAME || !CLOUDINARY_API_KEY || !CLOUDINARY_API_SECRET) {
    throw new Error("Storage configuration unavailable");
  }
  cloudinary.config({ cloud_name: CLOUDINARY_CLOUD_NAME, api_key: CLOUDINARY_API_KEY, api_secret: CLOUDINARY_API_SECRET });
  return cloudinary.api.usage({ timeout: 5000 });
});
