import { randomUUID } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdir, open, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Transform, type Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { IgenCutReleaseError } from "./igencut-release.service";

// Cloudflare rejects request bodies above 100 MB on non-Enterprise plans, so installers
// are sent in chunks well below that limit and assembled on disk.
const DEFAULT_CHUNK_BYTES = 16 * 1024 ** 2;

export function igenCutUploadChunkBytes() {
  const configured = Number(process.env.IGENCUT_UPLOAD_CHUNK_BYTES);
  return Number.isSafeInteger(configured) && configured > 0 && configured <= DEFAULT_CHUNK_BYTES ? configured : DEFAULT_CHUNK_BYTES;
}
export const IGENCUT_UPLOAD_MAX_BYTES = 1024 ** 3;
const STALE_UPLOAD_MS = 24 * 60 * 60 * 1000;
const uploadIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export type IgenCutUploadKind = "installer" | "blockmap";
export type IgenCutUploadStatus = "uploading" | "ready";

interface UploadMeta {
  id: string;
  kind: IgenCutUploadKind;
  fileName: string;
  size: number;
  chunkSize: number;
  chunkCount: number;
  received: number[];
  status: IgenCutUploadStatus;
  createdAt: string;
  updatedAt: string;
}

export interface IgenCutUploadSummary {
  id: string;
  kind: IgenCutUploadKind;
  fileName: string;
  size: number;
  chunkSize: number;
  chunkCount: number;
  receivedChunks: number[];
  status: IgenCutUploadStatus;
}

const extensions: Record<IgenCutUploadKind, RegExp> = { installer: /\.exe$/i, blockmap: /\.blockmap$/i };
const reserved = new Set<string>();
const locks = new Map<string, Promise<unknown>>();

function uploadsRoot(root: string) {
  return join(root, ".incoming");
}

function uploadDirectory(root: string, id: string) {
  if (!uploadIdPattern.test(id)) throw new IgenCutReleaseError("Không tìm thấy tệp đang tải lên.", 404);
  return join(uploadsRoot(root), id);
}

export function igenCutUploadDataPath(root: string, id: string) {
  return join(uploadDirectory(root, id), "data");
}

function summary(meta: UploadMeta): IgenCutUploadSummary {
  return {
    id: meta.id,
    kind: meta.kind,
    fileName: meta.fileName,
    size: meta.size,
    chunkSize: meta.chunkSize,
    chunkCount: meta.chunkCount,
    receivedChunks: [...meta.received].sort((a, b) => a - b),
    status: meta.status,
  };
}

function withLock<T>(id: string, task: () => Promise<T>): Promise<T> {
  const run = (locks.get(id) || Promise.resolve()).then(task);
  const settled = run.catch(() => undefined);
  locks.set(id, settled);
  void settled.then(() => { if (locks.get(id) === settled) locks.delete(id); });
  return run;
}

async function readMeta(root: string, id: string): Promise<UploadMeta> {
  try {
    return JSON.parse(await readFile(join(uploadDirectory(root, id), "meta.json"), "utf8")) as UploadMeta;
  } catch (error) {
    if (error instanceof IgenCutReleaseError) throw error;
    if ((error as NodeJS.ErrnoException).code === "ENOENT") throw new IgenCutReleaseError("Không tìm thấy tệp đang tải lên.", 404);
    throw error;
  }
}

async function writeMeta(root: string, meta: UploadMeta) {
  const path = join(uploadDirectory(root, meta.id), "meta.json");
  const temporary = `${path}.${randomUUID()}.tmp`;
  await writeFile(temporary, JSON.stringify({ ...meta, updatedAt: new Date().toISOString() }), "utf8");
  await rename(temporary, path);
}

async function removeStaleUploads(root: string) {
  const entries = await readdir(uploadsRoot(root), { withFileTypes: true }).catch(() => []);
  const now = Date.now();
  for (const entry of entries) {
    if (!entry.isDirectory() || !uploadIdPattern.test(entry.name) || reserved.has(entry.name)) continue;
    const info = await stat(join(uploadsRoot(root), entry.name)).catch(() => null);
    if (info && now - info.mtimeMs > STALE_UPLOAD_MS) await rm(join(uploadsRoot(root), entry.name), { recursive: true, force: true });
  }
}

export async function createIgenCutUpload(root: string, input: { kind: unknown; fileName: unknown; size: unknown }): Promise<IgenCutUploadSummary> {
  const kind = input.kind === "installer" || input.kind === "blockmap" ? input.kind : null;
  if (!kind) throw new IgenCutReleaseError("Loại tệp tải lên không hợp lệ.");
  const fileName = typeof input.fileName === "string" ? input.fileName.trim().slice(0, 255) : "";
  if (!fileName || !extensions[kind].test(fileName)) {
    throw new IgenCutReleaseError(kind === "installer" ? "Chỉ chấp nhận bộ cài Windows .exe." : "Tệp blockmap phải có đuôi .blockmap.");
  }
  const size = typeof input.size === "number" && Number.isSafeInteger(input.size) ? input.size : 0;
  if (size <= 0) throw new IgenCutReleaseError("Tệp tải lên đang trống.");
  if (size > IGENCUT_UPLOAD_MAX_BYTES) throw new IgenCutReleaseError("Tệp tải lên không được lớn hơn 1 GB.", 413);

  await mkdir(uploadsRoot(root), { recursive: true });
  await removeStaleUploads(root);
  const id = randomUUID();
  const directory = uploadDirectory(root, id);
  await mkdir(directory);
  const handle = await open(join(directory, "data"), "wx");
  try { await handle.truncate(size); } finally { await handle.close(); }
  const now = new Date().toISOString();
  const chunkSize = igenCutUploadChunkBytes();
  const meta: UploadMeta = {
    id, kind, fileName, size,
    chunkSize,
    chunkCount: Math.ceil(size / chunkSize),
    received: [], status: "uploading", createdAt: now, updatedAt: now,
  };
  await writeMeta(root, meta);
  return summary(meta);
}

export async function getIgenCutUpload(root: string, id: string) {
  return summary(await readMeta(root, id));
}

export async function writeIgenCutUploadChunk(root: string, id: string, indexText: string, body: Readable, declaredLength?: string) {
  const index = /^\d{1,6}$/.test(indexText) ? Number(indexText) : -1;
  const before = await readMeta(root, id);
  if (before.status !== "uploading") throw new IgenCutReleaseError("Tệp này đã tải lên xong.", 409);
  if (index < 0 || index >= before.chunkCount) throw new IgenCutReleaseError("Số thứ tự phần tải lên không hợp lệ.");
  const start = index * before.chunkSize;
  const expected = Math.min(before.chunkSize, before.size - start);
  if (declaredLength !== undefined && Number(declaredLength) !== expected) {
    throw new IgenCutReleaseError("Kích thước phần tải lên không khớp.");
  }

  let written = 0;
  const limiter = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      written += chunk.length;
      if (written > expected) return callback(new IgenCutReleaseError("Kích thước phần tải lên không khớp."));
      callback(null, chunk);
    },
  });
  // Each chunk owns a disjoint byte range, so chunks can be written without the metadata lock.
  await pipeline(body, limiter, createWriteStream(igenCutUploadDataPath(root, id), { flags: "r+", start }));
  if (written !== expected) throw new IgenCutReleaseError("Phần tải lên bị thiếu dữ liệu, vui lòng thử lại.");

  return withLock(id, async () => {
    const meta = await readMeta(root, id);
    if (!meta.received.includes(index)) meta.received.push(index);
    await writeMeta(root, meta);
    return summary(meta);
  });
}

async function readSignature(path: string) {
  const handle = await open(path, "r");
  try {
    const buffer = Buffer.alloc(2);
    const { bytesRead } = await handle.read(buffer, 0, 2, 0);
    return buffer.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
}

export function completeIgenCutUpload(root: string, id: string) {
  return withLock(id, async () => {
    const meta = await readMeta(root, id);
    if (meta.status === "ready") return summary(meta);
    if (meta.received.length !== meta.chunkCount) {
      throw new IgenCutReleaseError(`Mới nhận ${meta.received.length}/${meta.chunkCount} phần của tệp.`, 409);
    }
    const signature = await readSignature(igenCutUploadDataPath(root, id));
    const valid = meta.kind === "installer"
      ? signature[0] === 0x4d && signature[1] === 0x5a
      : signature[0] === 0x1f && signature[1] === 0x8b;
    if (!valid) {
      await rm(uploadDirectory(root, id), { recursive: true, force: true });
      throw new IgenCutReleaseError(meta.kind === "installer"
        ? "Tệp tải lên không phải bộ cài Windows (.exe) hợp lệ."
        : "Tệp .blockmap không hợp lệ.");
    }
    meta.status = "ready";
    await writeMeta(root, meta);
    return summary(meta);
  });
}

/** Keeps an upload from being deleted or expired while a publish job reads it. */
export function reserveIgenCutUpload(id: string) {
  reserved.add(id);
  return () => { reserved.delete(id); };
}

export async function deleteIgenCutUpload(root: string, id: string) {
  if (reserved.has(id)) throw new IgenCutReleaseError("Tệp đang được dùng để phát hành.", 409);
  await rm(uploadDirectory(root, id), { recursive: true, force: true });
}

export async function requireReadyIgenCutUpload(root: string, id: unknown, kind: IgenCutUploadKind) {
  if (typeof id !== "string") throw new IgenCutReleaseError(kind === "installer" ? "Vui lòng tải bộ cài lên trước." : "Tệp blockmap không hợp lệ.");
  const meta = await readMeta(root, id);
  if (meta.kind !== kind) throw new IgenCutReleaseError("Loại tệp tải lên không khớp.");
  if (meta.status !== "ready") throw new IgenCutReleaseError("Tệp chưa tải lên xong.", 409);
  return summary(meta);
}
