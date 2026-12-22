import { spawn } from "node:child_process";
import { appendFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { resolveMediaBinary } from "../modules/marketing-suite/shared/service/media-binary.service";
import { AssistantError } from "./policy";
import { fetchStudioVideoBinary, type StudioVideoAspectRatio, type StudioVideoResolution } from "./studio-videos";

const maxClips = 8;
const maxClipBytes = 40 * 1024 * 1024;
const maxOutputBytes = 250 * 1024 * 1024;
const ffmpegBinary = () => resolveMediaBinary("ffmpeg");

function runFfmpeg(args: string[], allowProbeFailure = false): Promise<string> {
  return new Promise((resolve, reject) => {
    let output = "";
    let settled = false;
    const child = spawn(ffmpegBinary(), ["-hide_banner", "-nostdin", ...args], { windowsHide: true, stdio: ["ignore", "ignore", "pipe"] });
    const timeout = setTimeout(() => child.kill(), 300_000);
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      if (error) reject(error);
      else resolve(output);
    };
    child.stderr.on("data", (chunk: Buffer) => { output = `${output}${chunk.toString()}`.slice(-64_000); });
    child.on("error", (error: NodeJS.ErrnoException) => finish(new AssistantError(
      error.code === "ENOENT" ? "Máy chủ chưa có FFmpeg để ghép video." : "Không thể khởi chạy công cụ ghép video.", 503,
    )));
    child.on("close", code => {
      if (code !== 0 && !allowProbeFailure) {
        const detail = output.slice(-4_000);
        console.error("[assistant studio video merge:ffmpeg]", { code, detail });
        const logDirectory = join(process.cwd(), "logs");
        void mkdir(logDirectory, { recursive: true })
          .then(() => appendFile(join(logDirectory, "studio-video-merge-errors.log"), `${JSON.stringify({ at: new Date().toISOString(), code, detail })}\n`))
          .catch(() => {});
        finish(new AssistantError("Không thể ghép các đoạn video. Vui lòng thử lại từ lịch sử.", 502));
      } else finish();
    });
  });
}

function mediaInfo(output: string, maxDuration = 20): { duration: number; hasAudio: boolean; signature: string } {
  const match = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(output);
  const videoLine = output.split("\n").find(line => /Stream #\d+:\d+.*Video:/.test(line));
  const audioLine = output.split("\n").find(line => /Stream #\d+:\d+.*Audio:/.test(line));
  if (!match || !videoLine) throw new AssistantError("Không đọc được video để ghép.", 422);
  const duration = Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]);
  if (!Number.isFinite(duration) || duration <= 0 || duration > maxDuration) throw new AssistantError("Thời lượng video không hợp lệ để ghép.", 422);
  const videoCodec = /Video:\s*([^\s,]+)/.exec(videoLine)?.[1] || "";
  const size = /(\d{2,5}x\d{2,5})/.exec(videoLine)?.[1] || "";
  const frameRate = /(\d+(?:\.\d+)?)\s+fps/.exec(videoLine)?.[1] || "";
  const audioCodec = audioLine && /Audio:\s*([^\s,]+)/.exec(audioLine)?.[1] || "";
  const sampleRate = audioLine && /(\d+)\s+Hz/.exec(audioLine)?.[1] || "";
  return { duration, hasAudio: Boolean(audioLine), signature: [videoCodec, size, frameRate, audioCodec, sampleRate].join(":") };
}

/** Server equivalent of the Studio extension tool's last-frame capture. */
export async function captureStudioVideoLastFrame(jobId: string): Promise<string> {
  const { buffer } = await fetchStudioVideoBinary(jobId);
  if (!buffer.length || buffer.length > maxClipBytes) throw new AssistantError("Không thể đọc đoạn video trước để tạo tiếp.", 422);
  const dir = await mkdtemp(join(tmpdir(), "igen-video-frame-"));
  try {
    const input = join(dir, "previous.mp4");
    const output = join(dir, "last.jpg");
    await writeFile(input, buffer);
    // Decode the tail in presentation order, overwriting the same output until EOF.
    await runFfmpeg(["-y", "-sseof", "-1", "-i", input, "-map", "0:v:0", "-an", "-vf",
      "scale='min(1920,iw)':'min(1920,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2", "-q:v", "3", "-update", "1", output]);
    const frame = await readFile(output);
    if (!frame.length || frame.length > 4 * 1024 * 1024) throw new AssistantError("Khung hình cuối không hợp lệ.", 422);
    return "data:image/jpeg;base64," + frame.toString("base64");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

export async function mergeStudioVideoJobs(jobIds: string[], resolution: StudioVideoResolution, aspectRatio: StudioVideoAspectRatio): Promise<Buffer> {
  if (jobIds.length < 2 || jobIds.length > maxClips || new Set(jobIds).size !== jobIds.length) {
    throw new AssistantError("Danh sách video cần ghép không hợp lệ.", 400);
  }
  const workdir = await mkdtemp(join(tmpdir(), "igen-video-merge-"));
  try {
    const inputs: string[] = [];
    const info: Array<{ duration: number; hasAudio: boolean; signature: string }> = [];
    for (const [index, jobId] of jobIds.entries()) {
      const media = await fetchStudioVideoBinary(jobId);
      if (!media.buffer.length || media.buffer.length > maxClipBytes) throw new AssistantError("Video quá lớn để ghép.", 413);
      const input = join(workdir, `clip-${index}.mp4`);
      await writeFile(input, media.buffer);
      inputs.push(input);
      info.push(mediaInfo(await runFfmpeg(["-i", input], true)));
    }

    const height = { "360p": 360, "720p": 720, "1080p": 1080, "4K": 2160 }[resolution];
    const width = Math.round(height * 16 / 9 / 2) * 2;
    const [targetWidth, targetHeight] = aspectRatio === "16:9" ? [width, height] : [height, width];
    const concatList = join(workdir, "concat.txt");
    const mergedOutput = join(workdir, "merged.mp4");
    const copyCompatible = info.every(item => item.hasAudio && item.signature === info[0].signature)
      && info[0].signature.includes(`${targetWidth}x${targetHeight}`);
    if (copyCompatible) {
      await writeFile(concatList, inputs.map((_, index) => `file 'clip-${index}.mp4'`).join("\n"));
      try {
        await runFfmpeg(["-y", "-f", "concat", "-safe", "0", "-i", concatList, "-c", "copy", "-movflags", "+faststart", mergedOutput]);
        const mergedInfo = mediaInfo(await runFfmpeg(["-i", mergedOutput], true), maxClips * 20);
        const expectedDuration = info.reduce((total, item) => total + item.duration, 0);
        if (mergedInfo.duration < expectedDuration - 0.5 || mergedInfo.duration > expectedDuration + 1) {
          throw new Error("Merged video duration differs from source clips.");
        }
        const copied = await readFile(mergedOutput);
        if (copied.length && copied.length <= maxOutputBytes) return copied;
      } catch { /* Re-encode each segment below if their streams cannot be copied safely. */ }
    }
    const normalized: string[] = [];
    for (const [index, item] of info.entries()) {
      const output = join(workdir, `normalized-${index}.mp4`);
      const audioIndex = item.hasAudio ? 0 : 1;
      const args = ["-y", "-i", inputs[index]];
      if (!item.hasAudio) args.push("-f", "lavfi", "-t", String(item.duration), "-i", "anullsrc=r=48000:cl=stereo");
      const filter = [
        `[0:v:0]scale=w=${targetWidth}:h=${targetHeight}:force_original_aspect_ratio=decrease,pad=w=${targetWidth}:h=${targetHeight}:x=(ow-iw)/2:y=(oh-ih)/2,setsar=1,fps=30,format=yuv420p,setpts=PTS-STARTPTS[v]`,
        `[${audioIndex}:a:0]aresample=async=1:first_pts=0,aformat=sample_rates=48000:channel_layouts=stereo,apad,atrim=duration=${item.duration},asetpts=PTS-STARTPTS[a]`,
      ].join(";");
      await runFfmpeg([...args, "-filter_complex", filter, "-map", "[v]", "-map", "[a]", "-t", String(item.duration), "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-c:a", "aac", "-b:a", "160k", output]);
      normalized.push(output);
    }
    await writeFile(concatList, normalized.map((_, index) => `file 'normalized-${index}.mp4'`).join("\n"));
    await runFfmpeg(["-y", "-f", "concat", "-safe", "0", "-i", concatList, "-c", "copy", "-movflags", "+faststart", mergedOutput]);
    const result = await readFile(mergedOutput);
    if (!result.length || result.length > maxOutputBytes) throw new AssistantError("Video đã ghép quá lớn để tải xuống.", 413);
    return result;
  } finally {
    await rm(workdir, { recursive: true, force: true });
  }
}
