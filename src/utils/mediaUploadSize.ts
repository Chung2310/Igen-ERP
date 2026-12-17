const MAX_STANDARD_MEDIA_BYTES = 10 * 1024 * 1024;
const MAX_VIDEO_MEDIA_BYTES = 100 * 1024 * 1024;

function formatMegabytes(bytes: number): string {
  const rounded = Math.round((bytes / (1024 * 1024)) * 10) / 10;
  return Number.isInteger(rounded) ? `${rounded} MB` : `${rounded.toFixed(1)} MB`;
}

function isVideoFile(file: File): boolean {
  const mime = String(file.type || "").trim().toLowerCase();
  if (mime.startsWith("video/")) return true;
  return /\.(mp4|mov|webm|avi|mkv|m4v|wmv)$/i.test(file.name);
}

/**
 * Kiểm tra dung lượng tệp theo giới hạn tùy chọn trước khi đọc base64 và gửi lên server.
 */
export function validateMaxUploadSize(
  file: File,
  maxBytes: number,
  suggestion = "Vui lòng nén tệp nhỏ hơn."
): void {
  if (file.size <= maxBytes) return;
  throw new Error(
    `Tệp quá lớn (${formatMegabytes(file.size)}). Dung lượng tối đa cho loại tệp này là ${formatMegabytes(maxBytes)}. ${suggestion}`
  );
}

/**
 * Kiểm tra dung lượng tệp trước khi đọc base64 và gửi lên `/api/v1/media/upload`
 * để báo lỗi tức thì ở cả localhost lẫn staging/production.
 */
export function validateMediaUploadSize(file: File): void {
  const maxBytes = isVideoFile(file) ? MAX_VIDEO_MEDIA_BYTES : MAX_STANDARD_MEDIA_BYTES;
  validateMaxUploadSize(file, maxBytes);
}
