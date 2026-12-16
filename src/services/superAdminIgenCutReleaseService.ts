import { superAdminRequest } from "./superAdminRequest";

export interface SuperAdminIgenCutRelease {
  platform: "win32";
  arch: "x64";
  version: string;
  releaseNotes: string;
  releaseDate: string;
  fileName: string;
  size: number;
  hasBlockmap: boolean;
}

export type IgenCutUploadKind = "installer" | "blockmap";

export interface IgenCutUpload {
  id: string;
  kind: IgenCutUploadKind;
  fileName: string;
  size: number;
  chunkSize: number;
  chunkCount: number;
  receivedChunks: number[];
  status: "uploading" | "ready";
}

export type IgenCutPublishJobStatus = "queued" | "processing" | "succeeded" | "failed";

export interface IgenCutPublishJob {
  id: string;
  status: IgenCutPublishJobStatus;
  version: string;
  message: string;
  release?: SuperAdminIgenCutRelease;
  createdAt: string;
  updatedAt: string;
}

const root = "/api/v1/super-admin/igencut-updates";
const quiet = { suppressErrorToast: true, suppressSuccessToast: true };
const CHUNK_ATTEMPTS = 4;

function wait(ms: number, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const timer = window.setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => { window.clearTimeout(timer); reject(signal.reason); }, { once: true });
  });
}

function isRetryable(error: unknown) {
  const status = (error as { status?: number }).status;
  // Network failures carry no status; 5xx, 408 and 429 are transient. 4xx validation errors are final.
  return status === undefined || status >= 500 || status === 408 || status === 429;
}

export const superAdminIgenCutReleaseService = {
  async list(): Promise<{ releases: SuperAdminIgenCutRelease[]; job: IgenCutPublishJob | null }> {
    const result = await superAdminRequest(`${root}/releases`, quiet) as { releases?: SuperAdminIgenCutRelease[]; job?: IgenCutPublishJob | null };
    return { releases: result.releases || [], job: result.job || null };
  },

  /**
   * Sends the file in server-sized chunks, resuming from chunks the server already has.
   * Reports progress after each chunk and resolves once the server has verified the whole file.
   */
  async upload(kind: IgenCutUploadKind, file: File, onProgress: (uploadedBytes: number) => void, signal: AbortSignal, existingId?: string): Promise<IgenCutUpload> {
    let upload: IgenCutUpload = existingId
      ? (await superAdminRequest(`${root}/uploads/${existingId}`, { ...quiet, signal }) as { upload: IgenCutUpload }).upload
      : (await superAdminRequest(`${root}/uploads`, {
        ...quiet,
        method: "POST",
        body: JSON.stringify({ kind, fileName: file.name, size: file.size }),
        signal,
      }) as { upload: IgenCutUpload }).upload;

    const received = new Set(upload.receivedChunks);
    const bytesOf = (index: number) => Math.min(upload.chunkSize, upload.size - index * upload.chunkSize);
    let uploadedBytes = [...received].reduce((total, index) => total + bytesOf(index), 0);
    onProgress(uploadedBytes);

    for (let index = 0; index < upload.chunkCount; index += 1) {
      if (received.has(index)) continue;
      const chunk = file.slice(index * upload.chunkSize, index * upload.chunkSize + bytesOf(index));
      for (let attempt = 1; ; attempt += 1) {
        try {
          await superAdminRequest(`${root}/uploads/${upload.id}/chunks/${index}`, {
            ...quiet,
            method: "PUT",
            headers: { "Content-Type": "application/octet-stream" },
            body: chunk,
            signal,
          });
          break;
        } catch (error) {
          if (signal.aborted || attempt >= CHUNK_ATTEMPTS || !isRetryable(error)) {
            throw Object.assign(error instanceof Error ? error : new Error("Không thể tải tệp lên."), { uploadId: upload.id });
          }
          await wait(1000 * 2 ** (attempt - 1), signal);
        }
      }
      uploadedBytes += bytesOf(index);
      onProgress(uploadedBytes);
    }

    upload = (await superAdminRequest(`${root}/uploads/${upload.id}/complete`, { ...quiet, method: "POST", signal }) as { upload: IgenCutUpload }).upload;
    return upload;
  },

  async discardUpload(id: string) {
    await superAdminRequest(`${root}/uploads/${id}`, { ...quiet, method: "DELETE" }).catch(() => undefined);
  },

  async publish(input: { version: string; releaseNotes: string; installerUploadId: string; blockmapUploadId?: string }): Promise<IgenCutPublishJob> {
    const result = await superAdminRequest(`${root}/releases`, {
      ...quiet,
      method: "POST",
      body: JSON.stringify(input),
    }) as { job: IgenCutPublishJob };
    return result.job;
  },

  async getJob(id: string): Promise<IgenCutPublishJob> {
    const result = await superAdminRequest(`${root}/releases/jobs/${id}`, quiet) as { job: IgenCutPublishJob };
    return result.job;
  },
};
