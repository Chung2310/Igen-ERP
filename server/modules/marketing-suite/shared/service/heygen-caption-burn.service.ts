import { spawn } from "child_process";
import { promises as fs } from "fs";
import os from "os";
import path from "path";
import { cloudinaryService } from "./cloudinary.service";
import { resolveMediaBinary } from "./media-binary.service";

export interface HeyGenBurnCaptionStyle {
  presetId?: string;
  fontFamily?: string;
  fontSize?: number;
  primaryColor?: string;
  secondaryColor?: string;
  backgroundColor?: string;
  backgroundOpacity?: number;
  outlineColor?: string;
  outlineWidth?: number;
  uppercase?: boolean;
  italic?: boolean;
  bold?: boolean;
  borderStyle?: 1 | 3;
  positionX?: number;
  positionY?: number;
}

export interface SrtCue {
  startMs: number;
  endMs: number;
  text: string;
}

function parseSrtTimestamp(raw: string): number {
  const match = /(\d{1,2}):(\d{2}):(\d{2})[,.](\d{1,3})/.exec(raw.trim());
  if (!match) return 0;
  const hours = Number(match[1]) || 0;
  const minutes = Number(match[2]) || 0;
  const seconds = Number(match[3]) || 0;
  const ms = Number(match[4].padEnd(3, "0").slice(0, 3)) || 0;
  return ((hours * 3600 + minutes * 60 + seconds) * 1000) + ms;
}

export function parseSrtContent(srtText: string): SrtCue[] {
  const normalized = String(srtText || "").replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").trim();
  if (!normalized) return [];
  const blocks = normalized.split(/\n{2,}/);
  const cues: SrtCue[] = [];
  for (const block of blocks) {
    const lines = block.split("\n").map((l) => l.trim()).filter(Boolean);
    if (lines.length < 2) continue;
    const timingIdx = lines.findIndex((l) => l.includes("-->"));
    if (timingIdx === -1) continue;
    const [startRaw, endRaw] = lines[timingIdx].split("-->");
    const text = lines
      .slice(timingIdx + 1)
      .join("\n")
      .replace(/<[^>]+>/g, "")
      .trim();
    if (!text) continue;
    const startMs = parseSrtTimestamp(startRaw || "");
    const endMs = Math.max(startMs + 200, parseSrtTimestamp(endRaw || ""));
    cues.push({ startMs, endMs, text });
  }
  return cues;
}

function formatAssTime(ms: number): string {
  const totalCs = Math.max(0, Math.round(ms / 10));
  const hours = Math.floor(totalCs / 360_000);
  const minutes = Math.floor((totalCs % 360_000) / 6_000);
  const seconds = Math.floor((totalCs % 6_000) / 100);
  const cs = totalCs % 100;
  return `${hours}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}.${String(cs).padStart(2, "0")}`;
}

function toAssColor(hex: string | undefined, opacity = 1): string {
  const raw = typeof hex === "string" && hex.trim() ? hex.trim().replace("#", "") : "FFFFFF";
  const six = raw.length === 3
    ? raw.split("").map((c) => c + c).join("")
    : raw.padEnd(6, "0").slice(0, 6);
  const r = six.slice(0, 2);
  const g = six.slice(2, 4);
  const b = six.slice(4, 6);
  const alpha = Math.round((1 - Math.max(0, Math.min(1, opacity))) * 255)
    .toString(16)
    .padStart(2, "0");
  return `&H${alpha}${b}${g}${r}`.toUpperCase();
}

function escapeAssText(value: string): string {
  return String(value || "")
    .replace(/\\/g, "\\\\")
    .replace(/\{/g, "\\{")
    .replace(/\}/g, "\\}")
    .replace(/\r?\n/g, "\\N");
}

function resolvePrimaryFontName(fontFamily?: string): string {
  const first = String(fontFamily || "DejaVu Sans")
    .split(",")[0]
    .replace(/["']/g, "")
    .trim();
  if (!first) return "DejaVu Sans";
  if (/be vietnam/i.test(first)) return "DejaVu Sans";
  if (/georgia|times/i.test(first)) return "DejaVu Serif";
  return first;
}

export function buildHeyGenAssSubtitles(
  cues: SrtCue[],
  style: HeyGenBurnCaptionStyle,
  aspectRatio?: string,
): string {
  const isPortrait = aspectRatio === "9:16";
  const isSquare = aspectRatio === "1:1";
  const width = isPortrait ? 1080 : isSquare ? 1080 : 1920;
  const height = isPortrait ? 1920 : isSquare ? 1080 : 1080;

  const fontName = resolvePrimaryFontName(style.fontFamily);
  const baseFontSize = Number(style.fontSize) || 28;
  const scaledFontSize = Math.max(24, Math.round(baseFontSize * (isPortrait ? 1.85 : 2.1)));

  const primaryColour = toAssColor(style.primaryColor || "#FFFFFF", 1);
  const secondaryColour = toAssColor(style.secondaryColor || style.primaryColor || "#FFFFFF", 1);
  const borderStyle = style.borderStyle === 3 ? 3 : 1;
  const bgOpacity = typeof style.backgroundOpacity === "number" ? style.backgroundOpacity : borderStyle === 3 ? 0.9 : 0;
  const outlineColour = borderStyle === 3
    ? toAssColor(style.backgroundColor || "#111827", bgOpacity)
    : toAssColor(style.outlineColor || "#111827", 1);
  const backColour = toAssColor(style.backgroundColor || "#000000", borderStyle === 3 ? bgOpacity : 0.45);
  const outline = borderStyle === 3 ? 10 : Math.max(1, Math.min(6, Number(style.outlineWidth ?? 2)));
  const shadow = borderStyle === 3 ? 0 : 2;
  const bold = style.bold === false ? 0 : -1;
  const italic = style.italic ? -1 : 0;

  const posY = Math.max(8, Math.min(92, Number(style.positionY ?? 86)));
  const alignment = posY <= 33 ? 8 : posY <= 66 ? 5 : 2;
  const marginV = alignment === 8
    ? Math.max(48, Math.round((height * posY) / 100))
    : alignment === 2
      ? Math.max(48, Math.round((height * (100 - posY)) / 100))
      : 0;
  const marginH = Math.round(width * 0.08);

  const header = `[Script Info]
ScriptType: v4.00+
PlayResX: ${width}
PlayResY: ${height}
ScaledBorderAndShadow: yes
WrapStyle: 0

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,${fontName},${scaledFontSize},${primaryColour},${secondaryColour},${outlineColour},${backColour},${bold},${italic},0,0,100,100,0,0,${borderStyle},${outline},${shadow},${alignment},${marginH},${marginH},${marginV},1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text`;

  const hasDistinctAccent =
    Boolean(style.secondaryColor)
    && String(style.secondaryColor).toLowerCase() !== String(style.primaryColor || "#FFFFFF").toLowerCase();

  const events = cues.map((cue) => {
    const rawText = style.uppercase ? cue.text.toUpperCase() : cue.text;
    let formattedText = escapeAssText(rawText);
    if (hasDistinctAccent) {
      const words = rawText.split(/\s+/).filter(Boolean);
      if (words.length >= 2) {
        const head = escapeAssText(words.slice(0, -1).join(" "));
        const tail = escapeAssText(words[words.length - 1]);
        formattedText = `${head} {\\c${secondaryColour}}${tail}{\\c${primaryColour}}`;
      }
    }
    return `Dialogue: 0,${formatAssTime(cue.startMs)},${formatAssTime(cue.endMs)},Default,,0,0,0,,${formattedText}`;
  });

  return `${header}\n${events.join("\n")}\n`;
}

function runFfmpegBurn(args: string[], cwd: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      resolveMediaBinary("ffmpeg", process.env.VIDEO_CAPTION_FFMPEG_PATH),
      args,
      { shell: false, windowsHide: true, cwd },
    );
    let stderr = "";
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      child.kill("SIGKILL");
      reject(new Error("FFmpeg burn caption timeout."));
    }, 3 * 60 * 1000);

    child.stderr?.on("data", (chunk: Buffer) => {
      if (stderr.length < 4000) stderr += chunk.toString("utf8");
    });
    child.on("error", (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(err);
    });
    child.on("close", (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error(`FFmpeg exited with code ${code}: ${stderr.slice(-500)}`));
    });
  });
}

const inFlightBurns = new Map<string, Promise<string | null>>();

export function burnHeyGenCaptionVideo(input: {
  videoId: string;
  sourceVideoUrl: string;
  subtitleUrl: string;
  captionStyle: HeyGenBurnCaptionStyle;
  aspectRatio?: string;
}): Promise<string | null> {
  const existing = inFlightBurns.get(input.videoId);
  if (existing) return existing;

  const task = (async (): Promise<string | null> => {
    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "heygen-cap-"));
    try {
      const [videoRes, srtRes] = await Promise.all([
        fetch(input.sourceVideoUrl, { signal: AbortSignal.timeout(90_000) }),
        fetch(input.subtitleUrl, { signal: AbortSignal.timeout(30_000) }),
      ]);
      if (!videoRes.ok || !srtRes.ok) {
        console.warn("[heygenCaptionBurn] Download failed:", {
          videoStatus: videoRes.status,
          srtStatus: srtRes.status,
        });
        return null;
      }

      const srtText = await srtRes.text();
      const cues = parseSrtContent(srtText);
      if (cues.length === 0) return null;

      const inputPath = path.join(tempDir, "input.mp4");
      const assPath = path.join(tempDir, "captions.ass");
      const outputPath = path.join(tempDir, "output.mp4");

      const videoBuf = Buffer.from(await videoRes.arrayBuffer());
      await fs.writeFile(inputPath, videoBuf);

      const assContent = buildHeyGenAssSubtitles(cues, input.captionStyle, input.aspectRatio);
      await fs.writeFile(assPath, assContent, "utf8");

      await runFfmpegBurn(
        [
          "-y",
          "-i",
          "input.mp4",
          "-vf",
          "ass=captions.ass",
          "-c:v",
          "libx264",
          "-preset",
          "fast",
          "-crf",
          "20",
          "-c:a",
          "copy",
          "-movflags",
          "+faststart",
          "output.mp4",
        ],
        tempDir,
      );

      const uploadedUrl = await cloudinaryService.uploadMedia(
        outputPath,
        "igen_erp/marketing/heygen_captioned",
      );
      return uploadedUrl || null;
    } catch (err) {
      console.warn("[heygenCaptionBurn] Burn-in failed, falling back to HeyGen video:", err instanceof Error ? err.message : err);
      return null;
    } finally {
      await fs.rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
    }
  })().finally(() => {
    inFlightBurns.delete(input.videoId);
  });

  inFlightBurns.set(input.videoId, task);
  return task;
}
