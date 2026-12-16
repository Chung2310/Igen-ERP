import { randomUUID } from "node:crypto";
import { mkdir, readdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  assertIgenCutVersionIsNewer,
  IgenCutReleaseError,
  publishIgenCutRelease,
  type IgenCutReleaseSummary,
} from "./igencut-release.service";
import {
  deleteIgenCutUpload,
  igenCutUploadDataPath,
  requireReadyIgenCutUpload,
  reserveIgenCutUpload,
} from "./igencut-release-upload.service";

export type IgenCutPublishJobStatus = "queued" | "processing" | "succeeded" | "failed";

export interface IgenCutPublishJob {
  id: string;
  status: IgenCutPublishJobStatus;
  version: string;
  message: string;
  release?: IgenCutReleaseSummary;
  createdAt: string;
  updatedAt: string;
}

export interface IgenCutPublishRequest {
  version: unknown;
  releaseNotes: unknown;
  installerUploadId: unknown;
  blockmapUploadId?: unknown;
}

const jobIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const runningJobs = new Set<string>();
const jobRuns = new Map<string, Promise<void>>();

function jobsRoot(root: string) {
  return join(root, ".jobs");
}

async function saveJob(root: string, job: IgenCutPublishJob) {
  await mkdir(jobsRoot(root), { recursive: true });
  const path = join(jobsRoot(root), `${job.id}.json`);
  const temporary = `${path}.${randomUUID()}.tmp`;
  await writeFile(temporary, JSON.stringify(job), "utf8");
  await rename(temporary, path);
}

// A job file left queued/processing by a process that is no longer running it was interrupted by a restart.
function withLiveness(job: IgenCutPublishJob): IgenCutPublishJob {
  if ((job.status === "queued" || job.status === "processing") && !runningJobs.has(job.id)) {
    return { ...job, status: "failed", message: "Máy chủ đã khởi động lại khi đang phát hành. Vui lòng phát hành lại." };
  }
  return job;
}

export async function getIgenCutPublishJob(root: string, id: string): Promise<IgenCutPublishJob> {
  if (!jobIdPattern.test(id)) throw new IgenCutReleaseError("Không tìm thấy tác vụ phát hành.", 404);
  try {
    return withLiveness(JSON.parse(await readFile(join(jobsRoot(root), `${id}.json`), "utf8")));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") throw new IgenCutReleaseError("Không tìm thấy tác vụ phát hành.", 404);
    throw error;
  }
}

export async function getLatestIgenCutPublishJob(root: string): Promise<IgenCutPublishJob | null> {
  const names = await readdir(jobsRoot(root)).catch(() => [] as string[]);
  let latest: IgenCutPublishJob | null = null;
  for (const name of names) {
    if (!name.endsWith(".json")) continue;
    const job = await readFile(join(jobsRoot(root), name), "utf8").then(text => JSON.parse(text) as IgenCutPublishJob).catch(() => null);
    if (job && (!latest || job.createdAt > latest.createdAt)) latest = job;
  }
  return latest ? withLiveness(latest) : null;
}

/** Test hook: resolves when the background run for a job has finished. */
export function waitForIgenCutPublishJob(id: string) {
  return jobRuns.get(id) || Promise.resolve();
}

/**
 * Validates the request synchronously, then publishes in the background so the
 * HTTP response returns immediately; clients poll the job for the outcome.
 */
export async function startIgenCutPublishJob(root: string, input: IgenCutPublishRequest): Promise<IgenCutPublishJob> {
  if (runningJobs.size) throw new IgenCutReleaseError("Đang có một bản phát hành được xử lý, vui lòng đợi hoàn tất.", 409);
  const version = typeof input.version === "string" ? input.version.trim() : "";
  const releaseNotes = typeof input.releaseNotes === "string" ? input.releaseNotes.trim() : "";
  await assertIgenCutVersionIsNewer(version, root);
  if (releaseNotes.length > 20_000) throw new IgenCutReleaseError("Ghi chú phát hành không được vượt quá 20.000 ký tự.");
  const installer = await requireReadyIgenCutUpload(root, input.installerUploadId, "installer");
  const blockmap = input.blockmapUploadId ? await requireReadyIgenCutUpload(root, input.blockmapUploadId, "blockmap") : null;
  if (runningJobs.size) throw new IgenCutReleaseError("Đang có một bản phát hành được xử lý, vui lòng đợi hoàn tất.", 409);

  const now = new Date().toISOString();
  const job: IgenCutPublishJob = {
    id: randomUUID(), status: "queued", version, message: "Đang chờ xử lý…", createdAt: now, updatedAt: now,
  };
  runningJobs.add(job.id);
  const releases = [reserveIgenCutUpload(installer.id), ...(blockmap ? [reserveIgenCutUpload(blockmap.id)] : [])];
  try {
    await saveJob(root, job);
  } catch (error) {
    runningJobs.delete(job.id);
    releases.forEach(release => release());
    throw error;
  }

  const update = async (patch: Partial<IgenCutPublishJob>) => {
    Object.assign(job, patch, { updatedAt: new Date().toISOString() });
    await saveJob(root, job).catch(error => console.error("[iGenCut release] Cannot save job state", error));
  };

  const run = (async () => {
    try {
      await update({ status: "processing", message: "Đang kiểm tra bộ cài và tạo metadata cập nhật…" });
      const release = await publishIgenCutRelease({
        platform: "win32",
        arch: "x64",
        version,
        releaseNotes,
        filePath: igenCutUploadDataPath(root, installer.id),
        blockmapPath: blockmap ? igenCutUploadDataPath(root, blockmap.id) : undefined,
      }, root);
      releases.forEach(release => release());
      await deleteIgenCutUpload(root, installer.id).catch(() => undefined);
      if (blockmap) await deleteIgenCutUpload(root, blockmap.id).catch(() => undefined);
      await update({ status: "succeeded", message: `Đã phát hành iGenCut ${release.version} cho Windows x64.`, release });
    } catch (error) {
      console.error("[iGenCut release] Publish job failed", error);
      // Uploaded files are kept on failure so the same upload can be published again after a fix.
      await update({
        status: "failed",
        message: error instanceof IgenCutReleaseError ? error.message : "Không thể phát hành phiên bản iGenCut.",
      });
    } finally {
      releases.forEach(release => release());
      runningJobs.delete(job.id);
      jobRuns.delete(job.id);
    }
  })();
  jobRuns.set(job.id, run);
  return { ...job };
}
