import { spawn } from "node:child_process";
import { once } from "node:events";
import { pipeline } from "node:stream/promises";
import { resolveMediaBinary } from "../modules/marketing-suite/shared/service/media-binary.service";
import { AssistantError } from "./policy";

// WebRTC accepts 10, 20 or 30 ms of mono 16-bit PCM at a time.
const frameBytes = 640;
const padding = 15; // keep 300 ms on either side of speech
const minVoice = 4; // ignore isolated clicks, keep short answers
type Detector = { processFrame(frame: Int16Array): number; destroy(): void };
type Factory = new (mode: number, rate: number) => Detector;
let factory: Promise<Factory> | undefined;

export async function* speechFrames(source: AsyncIterable<Buffer>, detector: Detector) {
  const frame = new Int16Array(frameBytes / 2);
  const bytes = Buffer.from(frame.buffer);
  const before: Buffer[] = [];
  let filled = 0, voiced = 0, tail = 0;
  for await (const chunk of source) {
    for (let offset = 0; offset < chunk.length;) {
      const count = Math.min(frameBytes - filled, chunk.length - offset);
      chunk.copy(bytes, filled, offset, offset + count);
      filled += count;
      offset += count;
      if (filled < frameBytes) continue;
      filled = 0;
      const event = detector.processFrame(frame);
      if (event < 0) throw new Error("VAD frame error");
      voiced = event === 1 ? voiced + 1 : 0;
      if (!tail) {
        before.push(Buffer.from(bytes));
        if (before.length > padding + minVoice) before.shift();
        if (voiced < minVoice) continue;
        yield Buffer.concat(before);
        before.length = 0;
        tail = padding;
      } else {
        yield Buffer.from(bytes);
        tail = event === 1 ? padding : tail - 1;
      }
    }
  }
  if (tail && filled) yield bytes.subarray(0, filled);
}

// Decode and re-encode only the copy sent to STT. Backpressure keeps a long
// meeting from accumulating an uncompressed WAV in memory or on disk.
export async function meetingSpeechMp3(path: string, maxBytes: number): Promise<Buffer | null> {
  factory ??= import("@ozymandiasthegreat/vad").then(module => module.default());
  const VAD = await factory;
  const detector = new VAD(1, 16000);
  const binary = resolveMediaBinary("ffmpeg");
  const common = ["-hide_banner", "-loglevel", "error", "-nostdin"];
  const pcm = ["-ac", "1", "-ar", "16000", "-f", "s16le"];
  // Minimal FFmpeg builds can read raw PCM but only write it in a WAV container.
  const decoder = spawn(binary, [...common, "-i", path, "-vn", "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", "-f", "wav", "pipe:1"],
    { windowsHide: true, stdio: ["ignore", "pipe", "ignore"] });
  const encoder = spawn(binary, [...common, ...pcm, "-i", "pipe:0", "-c:a", "libmp3lame", "-b:a", "40k", "-f", "mp3", "pipe:1"],
    { windowsHide: true, stdio: ["pipe", "pipe", "ignore"] });
  const stop = () => { decoder.kill(); encoder.kill(); };
  const timer = setTimeout(stop, 120_000);
  let hasVoice = false;
  const output: Buffer[] = [];
  let size = 0;
  try {
    const [[decoded], [encoded]] = await Promise.all([
      once(decoder, "close"), once(encoder, "close"),
      pipeline(decoder.stdout, async function* (stream) {
        for await (const block of speechFrames(wavSamples(stream), detector)) {
          hasVoice = true;
          yield block;
        }
      }, encoder.stdin),
      (async () => {
        for await (const block of encoder.stdout) {
          size += block.length;
          if (size > maxBytes) throw new AssistantError("Tệp âm thanh quá dài để xử lý trong một lần.", 413);
          output.push(block);
        }
      })(),
    ]);
    if (decoded !== 0 || (hasVoice && (encoded !== 0 || !size))) throw new Error("Invalid audio");
    return hasVoice ? Buffer.concat(output) : null;
  } catch (error) {
    if (error instanceof AssistantError) throw error;
    if ((error as NodeJS.ErrnoException).code === "ENOENT") throw new AssistantError("Máy chủ chưa cài ffmpeg để lọc âm thanh cuộc họp.", 503);
    throw new AssistantError("Không xử lý được âm thanh cuộc họp. Hãy kiểm tra lại tệp ghi âm.", 422);
  } finally {
    clearTimeout(timer);
    stop();
    detector.destroy();
  }
}

async function* wavSamples(stream: AsyncIterable<Buffer>) {
  let header = Buffer.alloc(0);
  let offset = 12;
  let started = false;
  for await (const chunk of stream) {
    if (started) { yield chunk; continue; }
    header = Buffer.concat([header, chunk]);
    while (offset + 8 <= header.length) {
      if (header.toString("ascii", offset, offset + 4) === "data") {
        started = true;
        yield header.subarray(offset + 8);
        break;
      }
      const size = header.readUInt32LE(offset + 4);
      offset += 8 + size + size % 2;
      if (offset > 65536) throw new Error("Unexpected PCM header");
    }
  }
  if (!started) throw new Error("Missing PCM data");
}
