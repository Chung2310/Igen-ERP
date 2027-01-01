import { afterEach, expect, it, vi } from "vitest";
import { facebookComments } from "./facebook-comments";

vi.mock("../controller/fb-messenger.controller", () => ({
  getFacebookPageConfig: async () => ({ pageId: "123", isConnected: true, tokenContext: { source: "company" } }),
}));
vi.mock("../service/fb-messenger.service", () => ({
  fbMessengerService: { getPageAccessTokenByPageId: async () => "private-token" },
}));
vi.mock("../../shared/service/facebook-token", () => ({ pageRequest: () => fetch }));
afterEach(() => vi.unstubAllGlobals());

async function request(query: Record<string, string>, method = "GET") {
  const res = { json: vi.fn(), status: vi.fn().mockReturnThis(), set: vi.fn() };
  await facebookComments({ user: { id: "user" }, query, method, body: { text: " OK " } } as never, res as never, vi.fn());
  return res;
}

it("rejects unconnected Pages and cross-Page posts before querying Facebook", async () => {
  vi.stubGlobal("fetch", vi.fn());
  expect((await request({ pageId: "999" })).status).toHaveBeenCalledWith(403);
  expect((await request({ pageId: "123", postId: "999_5" })).status).toHaveBeenCalledWith(400);
  expect(fetch).not.toHaveBeenCalled();
});

it("only permits replies to a comment from the selected post and strips Graph URLs", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(Response.json({
    data: [{ id: "5_7", message: "Hi" }], paging: { next: "url?access_token=private-token", cursors: { after: "cursor" } },
  })).mockResolvedValueOnce(Response.json({ id: "5_8" })));
  const query = { pageId: "123", postId: "123_5" };
  const result = (await request(query)).json.mock.calls[0][0];
  expect(JSON.stringify(result)).not.toContain("private-token");
  expect(result.next).toBe("cursor");
  const target = { ...query, commentId: "5_7", proof: result.rows[0].proof };
  expect((await request({ ...target, postId: "123_9" }, "POST")).status).toHaveBeenCalledWith(403);
  expect((await request(target, "POST")).json).toHaveBeenCalledWith(expect.objectContaining({ id: "5_8", text: "OK" }));
  expect(fetch).toHaveBeenCalledTimes(2);
});
