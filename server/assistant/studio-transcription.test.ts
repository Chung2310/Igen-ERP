import { spawnSync } from "node:child_process";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { model } from "mongoose";
import { normalizeStudioAudio, prepareStudioAudioForProvider, transcribeAudioToText, transcribeStudioAudio } from "./studio-transcription";
import { resolveMediaBinary } from "../modules/marketing-suite/shared/service/media-binary.service";

const ffmpegAvailable = spawnSync(resolveMediaBinary("ffmpeg"), ["-version"], { stdio: "ignore", windowsHide: true }).status === 0;

vi.mock("../modules/marketing-suite/shared/service/ai-subscription.service", () => ({
  withAiUsage: (_owner: unknown, run: () => unknown) => run(),
  billAiCall: (_kind: string, _model: string, run: () => unknown) => run(),
}));
vi.mock("../service/igen-drive-generated.service", () => ({ saveGeneratedFileBufferToIgenDrive: vi.fn(async () => {}) }));

describe("OpenRouter-only transcription", () => {
  const input = { buffer: silentWav(), fileName: "meeting.wav", companyCode: "QA", userId: "test" };
  const request = vi.fn<typeof fetch>();
  beforeEach(() => {
    vi.stubEnv("OPENROUTER_API_KEY", "shared-key");
    vi.stubEnv("VBEE_APP_ID", "test-app");
    vi.stubEnv("VBEE_API_TOKEN", "test-token");
    vi.stubGlobal("fetch", request.mockReset());
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("uses the shared OpenRouter key and skips Vbee on success", async () => {
    request.mockResolvedValueOnce(Response.json({ text: "Biên bản" }));
    await expect(transcribeAudioToText(input)).resolves.toBe("Biên bản");
    expect(request).toHaveBeenCalledOnce();
    expect(request).toHaveBeenCalledWith("https://openrouter.ai/api/v1/audio/transcriptions",
      expect.objectContaining({ headers: expect.objectContaining({ Authorization: "Bearer shared-key" }) }));
  });

  it.skipIf(!ffmpegAvailable)("skips silent meeting segments before billing or calling OpenRouter", async () => {
    const original = Buffer.from(input.buffer);
    await expect(transcribeAudioToText({ ...input, meeting: true })).resolves.toBe("");
    expect(request).not.toHaveBeenCalled();
    expect(input.buffer.equals(original)).toBe(true);
  });

  it.skipIf(!ffmpegAvailable)("checks even MP3 meeting uploads for silence", async () => {
    const mp3 = await normalizeStudioAudio(input.buffer);
    const create = vi.spyOn(model("AssistantStudioTranscript"), "create").mockResolvedValue({ _id: "id" } as never);
    const update = vi.spyOn(model("AssistantStudioTranscript"), "updateOne").mockResolvedValue({} as never);
    await transcribeStudioAudio({ ...input, meeting: true, buffer: mp3, fileName: "hop.mp3" });
    await vi.waitFor(() => expect(update).toHaveBeenCalled(), { timeout: 5000 });
    expect(create).toHaveBeenCalledOnce();
    expect(update.mock.calls[0][1]).toMatchObject({ $set: { status: "failed", error: expect.stringContaining("Không phát hiện lời nói") } });
    expect(request).not.toHaveBeenCalled();
  });

  it("does not send audio to Vbee after a timeout", async () => {
    request.mockRejectedValueOnce(new DOMException("timeout", "TimeoutError"));
    await expect(transcribeAudioToText(input)).rejects.toThrow("timeout");
    expect(request).toHaveBeenCalledOnce();
    expect(request.mock.calls[0][0]).toBe("https://openrouter.ai/api/v1/audio/transcriptions");
  });

  it("requires OpenRouter even when Vbee credentials exist", async () => {
    vi.stubEnv("OPENROUTER_API_KEY", "");
    await expect(transcribeAudioToText(input)).rejects.toThrow("OPENROUTER_API_KEY");
    await expect(transcribeStudioAudio(input)).rejects.toThrow("OPENROUTER_API_KEY");
    expect(request).not.toHaveBeenCalled();
  });

  it.each([200, 503])("records the upload outcome for OpenRouter HTTP %i without fallback", async status => {
    const Transcript = model("AssistantStudioTranscript");
    const saved = { _id: "upload-1", fileName: input.fileName, status: "processing", createdAt: new Date() };
    vi.spyOn(Transcript, "create").mockImplementation(vi.fn().mockResolvedValue(saved));
    const update = vi.spyOn(Transcript, "updateOne").mockResolvedValue({ acknowledged: true, matchedCount: 1, modifiedCount: 1, upsertedCount: 0, upsertedId: null });
    request.mockResolvedValueOnce(Response.json({ text: "Biên bản" }, { status }));
    const upload = await transcribeStudioAudio(input);
    await vi.waitFor(() => expect(update).toHaveBeenCalled());
    expect(update.mock.calls[0][0]).toEqual({ _id: upload.id });
    expect(request).toHaveBeenCalledOnce();
    expect(request.mock.calls[0][0]).toBe("https://openrouter.ai/api/v1/audio/transcriptions");
    expect(update.mock.calls[0][1]).toMatchObject({
      $set: status === 200 ? { status: "completed", text: "Biên bản" } : { status: "failed" },
    });
  });
});

function silentWav() {
  const samples = 16_000;
  const audio = Buffer.alloc(44 + samples * 2);
  audio.write("RIFF", 0); audio.writeUInt32LE(audio.length - 8, 4); audio.write("WAVEfmt ", 8);
  audio.writeUInt32LE(16, 16); audio.writeUInt16LE(1, 20); audio.writeUInt16LE(1, 22);
  audio.writeUInt32LE(16_000, 24); audio.writeUInt32LE(32_000, 28);
  audio.writeUInt16LE(2, 32); audio.writeUInt16LE(16, 34); audio.write("data", 36);
  audio.writeUInt32LE(samples * 2, 40);
  return audio;
}

describe("studio audio normalization", () => {
  it.skipIf(!ffmpegAvailable)("transcodes uploaded WAV data into a compact MP3 for OpenRouter", async () => {
    const mp3 = await normalizeStudioAudio(silentWav());
    expect(mp3.length).toBeGreaterThan(100);
    expect(mp3.length).toBeLessThan(silentWav().length);
    expect(mp3.subarray(0, 3).toString()).toBe("ID3");
  });

  it("rejects a file without audio data", async () => {
    await expect(normalizeStudioAudio(Buffer.from("not audio"))).rejects.toThrow("Tệp không chứa âm thanh hợp lệ");
  });

  it("passes a supported MP3 under the provider limit through without requiring ffmpeg", async () => {
    const mp3 = Buffer.concat([Buffer.from("ID3\u0004\u0000\u0000"), Buffer.alloc(256)]);
    await expect(normalizeStudioAudio(mp3, "voice.mp3")).resolves.toBe(mp3);
  });

  it("prepares M4A audio under the provider limit even when ffmpeg is unavailable", async () => {
    const m4a = Buffer.concat([Buffer.from([0x00, 0x00, 0x00, 0x18]), Buffer.from("ftypmp42"), Buffer.alloc(256)]);
    vi.stubEnv("FFMPEG_PATH", "missing-ffmpeg-for-studio-test");
    try {
      const prepared = await prepareStudioAudioForProvider(m4a, "testau.m4a");
      expect(prepared.audio).toBe(m4a);
      expect(prepared.format).toBe("m4a");
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
