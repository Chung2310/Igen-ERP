import { execFileSync, spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { DEFAULT_VIDEO_CAPTION_STYLE, type VideoCaptionSegmentDto } from "../../../../../shared/marketing-suite/video-caption.contract";
import { createVideoCaptionRenderProvider } from "../../shared/service/video-caption-render.service";
import { resolveMediaBinary } from "../../shared/service/media-binary.service";
import { cloudinaryService } from "../../shared/service/cloudinary.service";
import { inspectFont } from "./company-font";

vi.mock("../../shared/service/cloudinary.service", () => ({ cloudinaryService: { uploadMedia: vi.fn() } }));
const ffmpeg = resolveMediaBinary("ffmpeg", process.env.VIDEO_CAPTION_FFMPEG_PATH);
const available = spawnSync(ffmpeg, ["-filters"], { windowsHide: true, encoding: "utf8" }).stdout?.includes(" ass ");

it.skipIf(!available)("renders Vietnamese campaign subtitles with different font files", async () => {
  const temp = await mkdtemp(join(tmpdir(), "test-company-font-"));
  const source = join(temp, "video.mp4");
  const outputs: Buffer[] = [];
  try {
    execFileSync(ffmpeg, ["-loglevel", "error", "-f", "lavfi", "-i", "color=black:s=640x360:d=1", source], { windowsHide: true });
    vi.mocked(cloudinaryService.uploadMedia).mockImplementation(async file => {
      outputs.push(execFileSync(ffmpeg, ["-loglevel", "error", "-i", file, "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "gray", "-"], { windowsHide: true }));
      return "https://example.test/video.mp4";
    });
    for (const name of ["Roboto-Regular", "BeVietnamPro-Bold"]) {
      const font = inspectFont(await readFile("server/assets/fonts/" + name + ".ttf"));
      await createVideoCaptionRenderProvider(640, 360).render({
        font, videoUrl: source, style: DEFAULT_VIDEO_CAPTION_STYLE, preview: false, idempotencyKey: name,
        segments: [{ lane: "speech", startMs: 0, endMs: 1000, text: "Thương hiệu Việt" } as VideoCaptionSegmentDto],
      });
    }
    expect(outputs.every(frame => frame.some(pixel => pixel > 150))).toBe(true);
    expect(outputs[0].equals(outputs[1])).toBe(false);
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}, 30000);
