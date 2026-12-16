import { createReadStream } from "node:fs";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, open, readFile, rename, stat, unlink, writeFile } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { parse, stringify } from "yaml";

// iGenCut ships only as a Windows NSIS installer; electron-updater runs the downloaded file directly.
export type IgenCutPlatform = "win32";
export type IgenCutArchitecture = "x64";

export interface IgenCutReleaseInput {
  platform: IgenCutPlatform;
  arch: IgenCutArchitecture;
  version: string;
  releaseNotes: string;
  filePath: string;
  blockmapPath?: string;
}

export interface IgenCutReleaseSummary {
  platform: IgenCutPlatform;
  arch: IgenCutArchitecture;
  version: string;
  releaseNotes: string;
  releaseDate: string;
  fileName: string;
  size: number;
  hasBlockmap: boolean;
}

export class IgenCutReleaseError extends Error {
  constructor(message: string, public readonly statusCode = 400) {
    super(message);
    this.name = "IgenCutReleaseError";
  }
}

const stableVersion = /^(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})$/;
const target = { platform: "win32", arch: "x64" } as const;
const metadataName = "latest.yml";

export function getIgenCutReleaseRoot() {
  return resolve(process.env.IGENCUT_RELEASE_DIR || "igencut-releases");
}

function releaseDirectory(root: string) {
  return join(root, target.platform, target.arch);
}

function compareVersions(left: string, right: string) {
  const a = left.split(".").map(Number);
  const b = right.split(".").map(Number);
  for (let index = 0; index < 3; index += 1) {
    if (a[index] !== b[index]) return a[index] - b[index];
  }
  return 0;
}

async function exists(path: string) {
  try {
    return (await stat(path)).isFile();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw error;
  }
}

async function readMetadata(directory: string) {
  try {
    const contents = await readFile(join(directory, metadataName), "utf8");
    const release = parse(contents);
    if (typeof release?.version !== "string" || !stableVersion.test(release.version) || !Array.isArray(release.files) || !release.files.length) {
      throw new IgenCutReleaseError("Metadata bản phát hành hiện tại không hợp lệ.", 503);
    }
    return release;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

async function releaseSummary(directory: string, release: any): Promise<IgenCutReleaseSummary> {
  const file = release.files[0];
  const fileName = typeof release.path === "string" ? release.path : typeof file?.url === "string" ? decodeURIComponent(file.url) : "";
  if (!fileName || basename(fileName) !== fileName || /[\\/:]/.test(fileName)) {
    throw new IgenCutReleaseError("Tên gói trong metadata bản phát hành không hợp lệ.", 503);
  }
  return {
    platform: target.platform,
    arch: target.arch,
    version: release.version,
    releaseNotes: typeof release.releaseNotes === "string" ? release.releaseNotes : "",
    releaseDate: typeof release.releaseDate === "string" ? release.releaseDate : "",
    fileName,
    size: Number.isFinite(file?.size) ? file.size : 0,
    hasBlockmap: await exists(join(directory, `${fileName}.blockmap`)),
  };
}

export async function listIgenCutReleases(root = getIgenCutReleaseRoot()): Promise<IgenCutReleaseSummary[]> {
  const directory = releaseDirectory(root);
  const release = await readMetadata(directory);
  return release ? [await releaseSummary(directory, release)] : [];
}

async function sha512File(filePath: string) {
  const hash = createHash("sha512");
  for await (const chunk of createReadStream(filePath)) hash.update(chunk);
  return hash.digest("base64");
}

async function readSignature(filePath: string, length: number) {
  const handle = await open(filePath, "r");
  try {
    const signature = Buffer.alloc(length);
    const { bytesRead } = await handle.read(signature, 0, length, 0);
    return signature.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
}

async function assertWindowsExecutable(filePath: string) {
  const signature = await readSignature(filePath, 2);
  if (signature.length < 2 || signature[0] !== 0x4d || signature[1] !== 0x5a) {
    throw new IgenCutReleaseError("Tệp tải lên không phải bộ cài Windows (.exe) hợp lệ.");
  }
}

async function assertBlockmap(filePath: string) {
  const info = await stat(filePath);
  const signature = await readSignature(filePath, 2);
  // electron-builder writes blockmaps as gzip-compressed JSON.
  if (!info.size || signature.length < 2 || signature[0] !== 0x1f || signature[1] !== 0x8b) {
    throw new IgenCutReleaseError("Tệp .blockmap không hợp lệ.");
  }
}

let publishQueue: Promise<unknown> = Promise.resolve();

// Serialize publishes so two uploads cannot both pass the version check and overwrite each other.
export function publishIgenCutRelease(input: IgenCutReleaseInput, root = getIgenCutReleaseRoot()): Promise<IgenCutReleaseSummary> {
  const run = publishQueue.then(() => publish(input, root));
  publishQueue = run.catch(() => undefined);
  return run;
}

export async function assertIgenCutVersionIsNewer(version: string, root = getIgenCutReleaseRoot()) {
  if (!stableVersion.test(version)) throw new IgenCutReleaseError("Phiên bản phải theo dạng X.Y.Z.");
  const current = await readMetadata(releaseDirectory(root));
  if (current && compareVersions(version, current.version) <= 0) {
    throw new IgenCutReleaseError(`Phiên bản mới phải lớn hơn ${current.version} đang phát hành.`, 409);
  }
}

async function publish(input: IgenCutReleaseInput, root: string): Promise<IgenCutReleaseSummary> {
  if (input.platform !== target.platform || input.arch !== target.arch) {
    throw new IgenCutReleaseError("iGenCut chỉ phát hành cho Windows x64.");
  }
  if (input.releaseNotes.length > 20_000) throw new IgenCutReleaseError("Ghi chú phát hành không được vượt quá 20.000 ký tự.");
  await assertIgenCutVersionIsNewer(input.version, root);

  const directory = releaseDirectory(root);

  const fileInfo = await stat(input.filePath);
  if (!fileInfo.isFile() || !fileInfo.size) throw new IgenCutReleaseError("Tệp bộ cài tải lên đang trống.");
  await assertWindowsExecutable(input.filePath);
  if (input.blockmapPath) await assertBlockmap(input.blockmapPath);
  const sha512 = await sha512File(input.filePath);
  await mkdir(directory, { recursive: true });

  // The version must appear in the file name: electron-updater derives the installed
  // version's blockmap URL by replacing the new version with the old one.
  const fileName = `IgenCut-Setup-${input.version}.exe`;
  const artifactPath = join(directory, fileName);
  if (await exists(artifactPath)) {
    throw new IgenCutReleaseError(`Bộ cài phiên bản ${input.version} đã tồn tại trên máy chủ.`, 409);
  }
  await rename(input.filePath, artifactPath);
  if (input.blockmapPath) await rename(input.blockmapPath, `${artifactPath}.blockmap`);

  const releaseDate = new Date().toISOString();
  const release = {
    version: input.version,
    files: [{ url: fileName, sha512, size: fileInfo.size }],
    path: fileName,
    sha512,
    releaseDate,
    releaseNotes: input.releaseNotes,
  };
  const metadataPath = join(directory, metadataName);
  const temporaryMetadataPath = `${metadataPath}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporaryMetadataPath, stringify(release), { encoding: "utf8", flag: "wx" });
    await rename(temporaryMetadataPath, metadataPath);
  } catch (error) {
    await unlink(temporaryMetadataPath).catch(() => undefined);
    throw error;
  }

  return releaseSummary(directory, release);
}
