import { afterEach, expect, it, vi } from "vitest";
import { synthesizeVietnameseSpeech } from "./speech";

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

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
