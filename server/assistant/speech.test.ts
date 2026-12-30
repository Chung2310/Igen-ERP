import { afterEach, expect, it, vi } from "vitest";
import { synthesizeVietnameseSpeech } from "./speech";

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

it("uses Vbee MP3 with Ngọc Huyền when the meeting voice is omitted", async () => {
  vi.stubEnv("VBEE_APP_ID", "app");
  vi.stubEnv("VBEE_API_TOKEN", "token");
  const fetchMock = vi.fn()
    .mockResolvedValueOnce(Response.json({ result: { audio_link: "https://example.test/audio.mp3" } }))
    .mockResolvedValueOnce(new Response("mp3"));
  vi.stubGlobal("fetch", fetchMock);
  const audio = await synthesizeVietnameseSpeech("Họp nhóm", undefined, undefined, undefined, "vbee");
  expect(audio.toString()).toBe("mp3");
  expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({
    input_text: "Họp nhóm", voice_code: "hn_female_ngochuyen_full_48k-fhg", audio_type: "mp3",
  });
});

it("does not switch providers if the requested Vbee voice fails", async () => {
  vi.stubEnv("VBEE_APP_ID", "app");
  vi.stubEnv("VBEE_API_TOKEN", "token");
  vi.stubEnv("OPENROUTER_API_KEY", "test-key");
  const fetchMock = vi.fn().mockResolvedValue(new Response("", { status: 503 }));
  vi.stubGlobal("fetch", fetchMock);
  await expect(synthesizeVietnameseSpeech("Họp nhóm", undefined, "other-vbee", undefined, "vbee")).rejects.toThrow("Vbee");
  expect(JSON.parse(fetchMock.mock.calls[0][1].body).voice_code).toBe("other-vbee");
  expect(fetchMock).toHaveBeenCalledOnce();
});

it("falls through OpenRouter TTS models and uses the Vietnamese Qwen voice", async () => {
  vi.stubEnv("OPENROUTER_API_KEY", "test-key");
  vi.stubEnv("VBEE_APP_ID", "");
  vi.stubEnv("VBEE_API_TOKEN", "");
  const fetchMock = vi.fn()
    .mockResolvedValueOnce(new Response("provider unavailable", { status: 503 }))
    .mockResolvedValueOnce(new Response("provider unavailable", { status: 503 }))
    .mockResolvedValueOnce(new Response("provider unavailable", { status: 503 }))
    .mockResolvedValueOnce(new Response(Buffer.from("mp3"), { headers: { "content-type": "audio/mpeg" } }));
  vi.stubGlobal("fetch", fetchMock);

  const audio = await synthesizeVietnameseSpeech("Xin chào", undefined, "sarah");

  expect(audio.toString()).toBe("mp3");
  const requestedModels = fetchMock.mock.calls.map(([, init]) => JSON.parse(String((init as RequestInit).body)).model);
  expect(requestedModels).toEqual([
    "elevenlabs/eleven-flash-v2.5",
    "elevenlabs/eleven-turbo-v2.5",
    "elevenlabs/eleven-v4",
    "qwen/qwen-audio-3.1-tts-flash",
  ]);
  const qwenRequest = JSON.parse(String((fetchMock.mock.calls[3][1] as RequestInit).body));
  expect(qwenRequest).toMatchObject({ voice: "qwen-audio-3.1-tts-flash-may_vi", response_format: "mp3", input: "Xin chào" });
  expect(qwenRequest.provider).toBeUndefined();
});
