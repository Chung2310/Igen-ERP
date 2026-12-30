// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { assistantService } from "./assistantService";

const jsonResponse = (data: unknown, status = 200) => new Response(JSON.stringify({ success: status < 400, data, message: status === 404 ? "Not found" : undefined }), {
  status,
  headers: { "Content-Type": "application/json" },
});

beforeEach(() => {
  localStorage.setItem("accessToken", "test-token");
});

afterEach(() => {
  localStorage.clear();
  vi.unstubAllGlobals();
});

it("always requests Ngọc Huyền from Vbee for assistant replies", async () => {
  const fetcher = vi.fn().mockResolvedValue(new Response("mp3", { headers: { "content-type": "audio/mpeg" } }));
  vi.stubGlobal("fetch", fetcher);
  await assistantService.speakReply("Xin chào");
  expect(JSON.parse(fetcher.mock.calls[0][1].body)).toEqual({
    provider: "vbee", voice: "hn_female_ngochuyen_full_48k-fhg", text: "Xin chào",
  });
});

it("requests the selected Vbee voice for a meeting MP3", async () => {
  const fetcher = vi.fn().mockResolvedValue(new Response("mp3", { headers: { "content-type": "audio/mpeg" } }));
  vi.stubGlobal("fetch", fetcher);
  const audio = await assistantService.speech("Tóm tắt", undefined, "voice-code", undefined, "vbee");
  expect(audio.type).toBe("audio/mpeg");
  expect(JSON.parse(fetcher.mock.calls[0][1].body)).toEqual({ provider: "vbee", voice: "voice-code", text: "Tóm tắt" });
});

it("requests speech filtering only for meeting uploads", async () => {
  const fetcher = vi.fn(async (_url: string, _init: RequestInit) => jsonResponse({ status: "completed", text: "Chốt lịch" }));
  vi.stubGlobal("fetch", fetcher);
  const file = new File(["audio"], "hop.webm");
  await assistantService.transcribeStudioAudio(file, "meeting");
  await assistantService.transcribeStudioAudio(file);
  expect((fetcher.mock.calls[0][1].body as FormData).get("purpose")).toBe("meeting");
  expect((fetcher.mock.calls[1][1].body as FormData).has("purpose")).toBe(false);
});

it("reads a background job result directly", async () => {
  const result = { status: "completed", reply: "Đã xong." } as const;
  const fetcher = vi.fn().mockResolvedValue(jsonResponse({ result }));
  vi.stubGlobal("fetch", fetcher);

  await expect(assistantService.turnStatus("request-id", undefined, "branch-id")).resolves.toEqual(result);
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(fetcher.mock.calls[0]?.[0]).toContain("/jobs/request-id");
  expect(fetcher.mock.calls[0]?.[1]?.headers).toMatchObject({ "x-branch-id": "branch-id" });
});

it("falls back to the persisted turn status when no background job exists", async () => {
  const result = { status: "completed", reply: "Đã lưu kết quả." } as const;
  const fetcher = vi.fn()
    .mockResolvedValueOnce(jsonResponse({}, 404))
    .mockResolvedValueOnce(jsonResponse(result));
  vi.stubGlobal("fetch", fetcher);

  await expect(assistantService.turnStatus("request-id")).resolves.toEqual(result);
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(fetcher.mock.calls[1]?.[0]).toContain("/turns/request-id/status");
});

it("reports when neither a job nor a persisted turn exists", async () => {
  const fetcher = vi.fn().mockResolvedValue(jsonResponse({}, 404));
  vi.stubGlobal("fetch", fetcher);

  await expect(assistantService.turnStatus("request-id")).resolves.toBeNull();
  expect(fetcher).toHaveBeenCalledTimes(2);
});
