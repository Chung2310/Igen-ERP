import { afterEach, expect, it, vi } from "vitest";
import { socialIntegrationService } from "./socialIntegrationService";

vi.mock("./authService", () => ({ getAccessToken: () => "test" }));
afterEach(() => { vi.unstubAllGlobals(); });

it("loads all integration pages with the same filter and requests quota once", async () => {
  const quota = { used: 2, limit: 5 };
  const onQuota = vi.fn();
  const request = vi.fn()
    .mockResolvedValueOnce(Response.json({ data: [{ _id: "1" }], total: 2, page: 1, limit: 1, quota }))
    .mockResolvedValueOnce(Response.json({ data: [{ _id: "2" }], total: 2, page: 2, limit: 1 }));
  vi.stubGlobal("fetch", request);
  const items = await socialIntegrationService.getIntegrations("Facebook", onQuota);
  expect(items.map(item => item._id)).toEqual(["1", "2"]);
  expect(request.mock.calls.map(([url]) => url)).toEqual([
    "/api/v1/social-integrations?platform=Facebook&includeQuota=1",
    "/api/v1/social-integrations?platform=Facebook&page=2",
  ]);
  expect(onQuota).toHaveBeenCalledExactlyOnceWith(quota);
});
