import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it, vi } from "vitest";

vi.mock("./studio-videos", () => ({ fetchStudioVideoBinary: vi.fn() }));

import { fetchStudioVideoBinary } from "./studio-videos";
import { captureStudioVideoLastFrame, mergeStudioVideoJobs } from "./studio-video-merge";

let directory = "";
let first: Buffer;
let second: Buffer;
let third: Buffer;
const localBinary = join(process.cwd(), "node_modules", "ffmpeg-static", process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg");
const ffmpegBinary = process.env.FFMPEG_PATH || (existsSync(localBinary) ? localBinary : "ffmpeg");
const ffmpegAvailable = spawnSync(ffmpegBinary, ["-version"], { windowsHide: true }).status === 0;
const originalFfmpegPath = process.env.FFMPEG_PATH;

beforeAll(async () => {
  if (!ffmpegAvailable) return;
  process.env.FFMPEG_PATH = ffmpegBinary;
  directory = await mkdtemp(join(tmpdir(), "igen-merge-test-"));
  const firstPath = join(directory, "first.mp4");
  const secondPath = join(directory, "second.mp4");
  const thirdPath = join(directory, "third.mp4");
  const firstRun = spawnSync(ffmpegBinary, ["-y", "-f", "lavfi", "-i", "color=c=red:s=640x360:r=30:d=0.8", "-f", "lavfi", "-i", "sine=frequency=440:duration=0.8", "-shortest", "-c:v", "libx264", "-c:a", "aac", "-pix_fmt", "yuv420p", firstPath], { windowsHide: true });
  const secondRun = spawnSync(ffmpegBinary, ["-y", "-f", "lavfi", "-i", "color=c=blue:s=320x180:r=30:d=0.8", "-c:v", "libx264", "-pix_fmt", "yuv420p", secondPath], { windowsHide: true });
  const thirdRun = spawnSync(ffmpegBinary, ["-y", "-f", "lavfi", "-i", "color=c=green:s=640x360:r=30:d=0.8", "-f", "lavfi", "-i", "sine=frequency=660:duration=0.8", "-shortest", "-c:v", "libx264", "-c:a", "aac", "-pix_fmt", "yuv420p", thirdPath], { windowsHide: true });
  if (firstRun.status !== 0 || secondRun.status !== 0 || thirdRun.status !== 0) throw new Error("Could not generate merge test clips.");
  first = await readFile(firstPath);
  second = await readFile(secondPath);
  third = await readFile(thirdPath);
});

afterAll(async () => {
  if (directory) await rm(directory, { recursive: true, force: true });
  if (originalFfmpegPath === undefined) delete process.env.FFMPEG_PATH;
  else process.env.FFMPEG_PATH = originalFfmpegPath;
});

it.skipIf(!ffmpegAvailable)("combines differently sized clips into one playable MP4 and preserves audio when another clip is silent", async () => {
  vi.mocked(fetchStudioVideoBinary).mockImplementation(async jobId => ({ buffer: jobId === "first" ? first : second, contentType: "video/mp4" }));
  expect(await captureStudioVideoLastFrame("first")).toMatch(/^data:image\/jpeg;base64,/);
  const video = await mergeStudioVideoJobs(["first", "second"], "360p", "16:9");
  expect(video.subarray(4, 8).toString()).toBe("ftyp");
  const path = join(directory, "result.mp4");
  await writeFile(path, video);
  const probe = spawnSync(ffmpegBinary, ["-hide_banner", "-i", path], { windowsHide: true, encoding: "utf8" });
  const output = probe.stderr;
  expect(output).toContain("Video: h264");
  expect(output).toContain("Audio: aac");
  expect(output).toContain("640x360");
  const duration = /Duration:\s*00:00:(\d+(?:\.\d+)?)/.exec(output);
  expect(Number(duration?.[1])).toBeGreaterThan(1.5);
  expect(Number(duration?.[1])).toBeLessThan(1.8);
});

it.skipIf(!ffmpegAvailable)("joins matching clips without re-encoding and preserves their full duration", async () => {
  vi.mocked(fetchStudioVideoBinary).mockImplementation(async jobId => ({ buffer: jobId === "first" ? first : third, contentType: "video/mp4" }));
  const merged = await mergeStudioVideoJobs(["first", "third"], "360p", "16:9");
  const path = join(directory, "copied.mp4");
  await writeFile(path, merged);
  const probe = spawnSync(ffmpegBinary, ["-hide_banner", "-i", path], { windowsHide: true, encoding: "utf8" });
  expect(probe.stderr).toContain("Audio: aac");
  const duration = /Duration:\s*00:00:(\d+(?:\.\d+)?)/.exec(probe.stderr);
  expect(Number(duration?.[1])).toBeGreaterThan(1.5);
});
