import { afterEach, expect, it, vi } from "vitest";
import { openrouterSubmitVideoGeneration } from "./openrouter-video-api";

afterEach(() => vi.unstubAllGlobals());

it("sends the extracted last frame as the new video's first frame", async () => {
  const fetchSpy = vi.fn().mockResolvedValue({
    ok: true,
    json: async () => ({ id: "gen-vid-new", status: "pending" }),
  });
  vi.stubGlobal("fetch", fetchSpy);

  await openrouterSubmitVideoGeneration("test-key", {
    prompt: "Cảnh tiếp theo",
    aspectRatio: "16:9",
    resolution: "720p",
    duration: 8,
    firstFrameImage: "data:image/jpeg;base64,AAAA",
  });

  const [, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
  expect(JSON.parse(String(init.body))).toMatchObject({
    model: "google/gemini-omni-1.2-flash",
    prompt: "Cảnh tiếp theo",
    frame_images: [{ type: "image_url", image_url: { url: "data:image/jpeg;base64,AAAA" }, frame_type: "first_frame" }],
  });
});

it("retries video submission with a different model after a provider failure", async () => {
  const fetchSpy = vi.fn()
    .mockResolvedValueOnce(new Response("temporary provider outage", { status: 503 }))
    .mockResolvedValueOnce(Response.json({ id: "gen-vid-fallback", status: "pending" }, { status: 202 }));
  vi.stubGlobal("fetch", fetchSpy);

  const result = await openrouterSubmitVideoGeneration("test-key", {
    prompt: "Cáº£nh giá»›i thiá»‡u sáº£n pháº©m",
    aspectRatio: "16:9",
    resolution: "720p",
    duration: 8,
  });

  expect(result.modelUsed).toBe("bytedance/seedance-2.6-flash");
  expect(result.fallbackModels).toEqual(["bytedance/seedance-2.0"]);
  expect(fetchSpy).toHaveBeenCalledTimes(2);
  expect(JSON.parse(String(fetchSpy.mock.calls[1][1]?.body)).model).toBe("bytedance/seedance-2.6-flash");
});

it("retries another video model when Google reports storage is off", async () => {
  const fetchSpy = vi.fn()
    .mockResolvedValueOnce(Response.json({ error: { message: "Storage is off for this project" } }, { status: 403 }))
    .mockResolvedValueOnce(Response.json({ id: "gen-vid-storage-fallback", status: "pending" }, { status: 202 }));
  vi.stubGlobal("fetch", fetchSpy);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);

  const result = await openrouterSubmitVideoGeneration("test-key", {
    prompt: "A short product introduction",
    aspectRatio: "16:9",
    resolution: "360p",
    duration: 3,
  });

  expect(result.modelUsed).toBe("bytedance/seedance-2.6-flash");
  expect(result.resolutionUsed).toBe("720p");
  expect(result.durationUsed).toBe(4);
  expect(fetchSpy).toHaveBeenCalledTimes(2);
  expect(JSON.parse(String(fetchSpy.mock.calls[0][1]?.body)).model).toBe("google/gemini-omni-1.2-flash");
  expect(JSON.parse(String(fetchSpy.mock.calls[1][1]?.body))).toMatchObject({
    model: "bytedance/seedance-2.6-flash",
    resolution: "720p",
    duration: 4,
  });
});
