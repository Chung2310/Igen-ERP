import { afterEach, expect, it, vi } from "vitest";
import { openrouterVideoService } from "./openrouter-video.service";

vi.mock("./cloudinary.service.ts", () => ({ cloudinaryService: { uploadMedia: vi.fn(async (uri: string) => uri) } }));

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

it("submits a video to another model after a temporary provider failure", async () => {
  vi.stubEnv("OPENROUTER_API_KEY", "test-key");
  const fetchMock = vi.fn()
    .mockResolvedValueOnce(new Response("provider unavailable", { status: 503 }))
    .mockResolvedValueOnce(Response.json({ id: "video-fallback-job", status: "pending" }, { status: 202 }));
  vi.stubGlobal("fetch", fetchMock);

  const result = await openrouterVideoService.createVideoTask(
    "A product reveal",
    "google/veo-3.1-fast",
    8,
    { aspectRatio: "16:9", resolution: "720p", referenceImageUris: ["https://example.com/reference.png"] },
  );

  expect(result.modelUsed).toBe("bytedance/seedance-2.6-flash");
  expect(result.fallbackModels).toContain("bytedance/seedance-2.0");
  const fallbackRequest = JSON.parse(String((fetchMock.mock.calls[1][1] as RequestInit).body));
  expect(fallbackRequest).toMatchObject({ model: "bytedance/seedance-2.6-flash", generate_audio: true });
  expect(fallbackRequest.frame_images[0].image_url.url).toBe("https://example.com/reference.png");
});
