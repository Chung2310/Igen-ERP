import { afterEach, expect, it, vi } from "vitest";
import { openrouterGenerateImage } from "./openrouter.service";

vi.mock("./ai-subscription.service", () => ({
  billAiCall: (_kind: string, _model: string, action: () => Promise<unknown>) => action(),
}));

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

it("uses the next image model and preserves reference images after a provider failure", async () => {
  vi.stubEnv("OPENROUTER_API_KEY", "test-key");
  vi.stubEnv("OPENROUTER_IMAGE_MODEL", "google/gemini-3.1-flash-lite-image");
  vi.stubEnv("OPENROUTER_FALLBACK_IMAGE_MODELS", "");
  vi.stubEnv("OPENROUTER_FALLBACK_IMAGE_MODEL", "");
  const fetchMock = vi.fn()
    .mockResolvedValueOnce(new Response("provider unavailable", { status: 503 }))
    .mockResolvedValueOnce(Response.json({ choices: [{ message: { images: [{ image_url: { url: "data:image/png;base64,Yg==" } }] } }] }));
  vi.stubGlobal("fetch", fetchMock);

  const result = await openrouterGenerateImage({
    prompt: "Giữ nguyên logo và thay nền",
    referenceImages: ["https://example.com/logo.png"],
  });

  expect(result.url).toBe("data:image/png;base64,Yg==");
  expect(fetchMock).toHaveBeenCalledTimes(2);
  const fallbackRequest = JSON.parse(String((fetchMock.mock.calls[1][1] as RequestInit).body));
  expect(fallbackRequest.model).toBe("google/gemini-3.1-flash-image");
  expect(fallbackRequest.messages[0].content).toContainEqual({ type: "image_url", image_url: { url: "https://example.com/logo.png" } });
});
