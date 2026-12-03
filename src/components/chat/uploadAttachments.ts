export interface UploadAttachmentsProgress {
  currentIndex: number;
  total: number;
  file: File;
}

export interface UploadAttachmentsOptions {
  signal?: AbortSignal;
  onProgress?: (progress: UploadAttachmentsProgress) => void;
}

export function isUploadAbortError(error: unknown): boolean {
  if (typeof DOMException !== "undefined" && error instanceof DOMException && error.name === "AbortError") {
    return true;
  }
  return Boolean(
    error &&
      typeof error === "object" &&
      "name" in error &&
      (error as { name?: unknown }).name === "AbortError",
  );
}

export async function uploadAttachments<T>(
  files: File[],
  upload: (file: File, signal?: AbortSignal) => Promise<T>,
  onUploaded: (attachment: T) => void,
  options?: UploadAttachmentsOptions,
) {
  const errors: string[] = [];
  const signal = options?.signal;

  for (let index = 0; index < files.length; index += 1) {
    if (signal?.aborted) break;
    const file = files[index];
    options?.onProgress?.({ currentIndex: index + 1, total: files.length, file });
    try {
      const uploaded = await upload(file, signal);
      if (signal?.aborted) break;
      onUploaded(uploaded);
    } catch (error: unknown) {
      if (signal?.aborted || isUploadAbortError(error)) {
        break;
      }
      errors.push(`${file.name}: ${error instanceof Error ? error.message : "Không thể tải tệp lên."}`);
    }
  }
  return errors;
}
