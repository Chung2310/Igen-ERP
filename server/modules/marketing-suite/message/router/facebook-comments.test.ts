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

async function request(query: Record<string, string>, method = "GET", path = "/comments/reply") {
  const res = { json: vi.fn(), status: vi.fn().mockReturnThis(), set: vi.fn() };
  await facebookComments({ user: { id: "user" }, query, method, path, body: { text: " OK " } } as never, res as never, vi.fn());
  return res;
}

it("publishes only to a listed post and permits replying to the new comment", async () => {
  const fetcher = vi.fn().mockResolvedValueOnce(Response.json({ data: [{ id: "123_5" }] }))
    .mockResolvedValueOnce(Response.json({ id: "5_7" }))
    .mockResolvedValueOnce(Response.json({ id: "5_8" }));
  vi.stubGlobal("fetch", fetcher);
  const posts = (await request({ pageId: "123" })).json.mock.calls[0][0];
  const query = { pageId: "123", postId: "123_5", proof: posts.rows[0].proof };
  expect((await request(query, "POST")).status).toHaveBeenCalledWith(400);
  expect((await request({ ...query, postId: "123_6" }, "POST", "/comments")).status).toHaveBeenCalledWith(403);
  expect((await request({ ...query, commentId: "5_7" }, "POST", "/comments")).status).toHaveBeenCalledWith(400);
  const comment = (await request(query, "POST", "/comments")).json.mock.calls[0][0];
  expect(fetcher.mock.calls[1][0]).toContain("/123_5/comments?");
  expect(fetcher.mock.calls[1][1].body.get("message")).toBe("OK");
  expect(comment).toMatchObject({ id: "5_7", own: true, text: "OK" });
  await request({ ...query, commentId: comment.id, proof: comment.proof }, "POST");
  expect(fetcher.mock.calls[2][0]).toContain("/5_7/comments?");
});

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

it("filters posts by a full Vietnam calendar day and rejects invalid dates", async () => {
  const fetcher = vi.fn().mockResolvedValueOnce(Response.json({ data: [] }));
  vi.stubGlobal("fetch", fetcher);
  const query = { pageId: "123", from: "2026-12-31", to: "2026-12-31", after: "cursor" };
  await request(query);
  const params = new URL(fetcher.mock.calls[0][0]).searchParams;
  expect(Number(params.get("since")) * 1000).toBe(Date.parse("2026-12-30T17:00Z"));
  expect(Number(params.get("until")) * 1000).toBe(Date.parse("2026-12-31T17:00Z"));
  expect(params.get("after")).toBe("cursor");
  expect((await request({ ...query, to: "2026-12-30" })).status).toHaveBeenCalledWith(400);
  expect((await request({ ...query, from: "2026-02-30" })).status).toHaveBeenCalledWith(400);
  expect(fetcher).toHaveBeenCalledTimes(1);
});
