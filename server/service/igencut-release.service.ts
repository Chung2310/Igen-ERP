import { createReadStream } from "node:fs";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, open, readFile, rename, stat, unlink, writeFile } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { parse, stringify } from "yaml";

export type IgenCutPlatform = "win32" | "darwin";
export type IgenCutArchitecture = "x64" | "arm64";

export interface IgenCutReleaseInput {
  platform: IgenCutPlatform;
  arch: IgenCutArchitecture;
  version: string;
  releaseNotes: string;
  filePath: string;
}

export interface IgenCutReleaseSummary {
  platform: IgenCutPlatform;
  arch: IgenCutArchitecture;
  version: string;
  releaseNotes: string;
  releaseDate: string;
  fileName: string;
  size: number;
}

export class IgenCutReleaseError extends Error {
  constructor(message: string, public readonly statusCode = 400) {
    super(message);
    this.name = "IgenCutReleaseError";
  }
}

const stableVersion = /^(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})$/;
const targets: Array<{ platform: IgenCutPlatform; arch: IgenCutArchitecture }> = [
  { platform: "win32", arch: "x64" },
  { platform: "darwin", arch: "x64" },
  { platform: "darwin", arch: "arm64" },
];

export function getIgenCutReleaseRoot() {
  return resolve(process.env.IGENCUT_RELEASE_DIR || "igencut-releases");
}

function metadataName(platform: IgenCutPlatform) {
  return platform === "win32" ? "latest.yml" : "latest-mac.yml";
}

function compareVersions(left: string, right: string) {
  const a = left.split(".").map(Number);
  const b = right.split(".").map(Number);
  for (let index = 0; index < 3; index += 1) {
    if (a[index] !== b[index]) return a[index] - b[index];
  }
  return 0;
}

async function readMetadata(directory: string, platform: IgenCutPlatform) {
  try {
    const contents = await readFile(join(directory, metadataName(platform)), "utf8");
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

function releaseSummary(platform: IgenCutPlatform, arch: IgenCutArchitecture, release: any): IgenCutReleaseSummary {
  const file = release.files[0];
  const fileName = typeof release.path === "string" ? release.path : typeof file?.url === "string" ? decodeURIComponent(file.url) : "";
  if (!fileName || basename(fileName) !== fileName || /[\\/:]/.test(fileName)) {
    throw new IgenCutReleaseError("Tên gói trong metadata bản phát hành không hợp lệ.", 503);
  }
  return {
    platform,
    arch,
    version: release.version,
    releaseNotes: typeof release.releaseNotes === "string" ? release.releaseNotes : "",
    releaseDate: typeof release.releaseDate === "string" ? release.releaseDate : "",
    fileName,
    size: Number.isFinite(file?.size) ? file.size : 0,
  };
}

export async function listIgenCutReleases(root = getIgenCutReleaseRoot()): Promise<IgenCutReleaseSummary[]> {
  const releases: IgenCutReleaseSummary[] = [];
  for (const target of targets) {
    const directory = join(root, target.platform, target.arch);
    const release = await readMetadata(directory, target.platform);
    if (release) releases.push(releaseSummary(target.platform, target.arch, release));
  }
  return releases;
}

async function sha512File(filePath: string) {
  const hash = createHash("sha512");
  for await (const chunk of createReadStream(filePath)) hash.update(chunk);
  return hash.digest("base64");
}

async function assertZipFile(filePath: string) {
  const handle = await open(filePath, "r");
  try {
    const signature = Buffer.alloc(4);
    const { bytesRead } = await handle.read(signature, 0, signature.length, 0);
    const valid = bytesRead >= 4 && signature[0] === 0x50 && signature[1] === 0x4b
      && ((signature[2] === 0x03 && signature[3] === 0x04)
        || (signature[2] === 0x05 && signature[3] === 0x06)
        || (signature[2] === 0x07 && signature[3] === 0x08));
    if (!valid) throw new IgenCutReleaseError("Tệp tải lên không có định dạng ZIP hợp lệ.");
  } finally {
    await handle.close();
  }
}

export async function publishIgenCutRelease(input: IgenCutReleaseInput, root = getIgenCutReleaseRoot()): Promise<IgenCutReleaseSummary> {
  if (!stableVersion.test(input.version)) throw new IgenCutReleaseError("Phiên bản phải theo dạng X.Y.Z.");
  if (!targets.some(target => target.platform === input.platform && target.arch === input.arch)) {
    throw new IgenCutReleaseError("Nền tảng hoặc kiến trúc iGenCut không được hỗ trợ.");
  }
  if (input.releaseNotes.length > 20_000) throw new IgenCutReleaseError("Ghi chú phát hành không được vượt quá 20.000 ký tự.");

  const directory = join(root, input.platform, input.arch);
  const current = await readMetadata(directory, input.platform);
  if (current && compareVersions(input.version, current.version) < 0) {
    throw new IgenCutReleaseError(`Phiên bản ${current.version} đã được phát hành cho nền tảng này.`, 409);
  }

  const fileInfo = await stat(input.filePath);
  if (!fileInfo.isFile() || !fileInfo.size) throw new IgenCutReleaseError("Tệp ZIP tải lên đang trống.");
  await assertZipFile(input.filePath);
  const sha512 = await sha512File(input.filePath);
  await mkdir(directory, { recursive: true });

  const fileName = `IgenCut-v${input.version}-${input.platform}-${input.arch}-${randomUUID().slice(0, 8)}.zip`;
  const artifactPath = join(directory, fileName);
  await rename(input.filePath, artifactPath);

  const releaseDate = new Date().toISOString();
  const release = {
    version: input.version,
    files: [{ url: fileName, sha512, size: fileInfo.size }],
    path: fileName,
    sha512,
    releaseDate,
    releaseNotes: input.releaseNotes,
  };
  const metadataPath = join(directory, metadataName(input.platform));
  const temporaryMetadataPath = `${metadataPath}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporaryMetadataPath, stringify(release), { encoding: "utf8", flag: "wx" });
    await rename(temporaryMetadataPath, metadataPath);
  } catch (error) {
    await unlink(temporaryMetadataPath).catch(() => undefined);
    throw error;
  }

  return releaseSummary(input.platform, input.arch, release);
}
