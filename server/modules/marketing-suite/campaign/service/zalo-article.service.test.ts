import { afterEach, expect, it, vi } from "vitest";
import { articlePayload, publishArticles } from "./zalo-article.service";
import type { IMarketingContent } from "../interface/marketing-content.interface";

const mocks = vi.hoisted(() => ({
  findOne: vi.fn(), findById: vi.fn(), create: vi.fn(), updateOne: vi.fn(), deleteOne: vi.fn(), fetch: vi.fn(),
}));
vi.mock("mongoose", () => ({ default: { Schema: class {}, model: () => mocks } }));
vi.mock("../../shared/model/social-integration.model", () => ({ SocialIntegrationModel: mocks }));
vi.mock("../../message/service/zalo-messenger.service", () => ({
  zaloMessengerService: { getAccessTokenByOAId: async () => "test" },
}));
const content = { title: "Mới", bodyText: "Sản phẩm", imageUrl: "https://test/1", mediaUrls: ["https://test/1", "https://test/2"] } as IMarketingContent;
const query = (value: unknown) => ({ select: () => ({ lean: async () => value }) });
const prepare = vi.hoisted(() => vi.fn());
vi.mock("./zalo-image", () => ({ prepareZaloImage: prepare }));
afterEach(() => { vi.unstubAllGlobals(); vi.resetAllMocks(); });

it.each([
  ["cover.photo_url is invalid! https://private.test/secret", "cover.photo_url"],
  ["body[1].url is invalid!", "body[1].url"],
  ["Invalid parameter: secret", "chưa chỉ rõ"],
])("reports a safe field for -201 and releases the rejected reservation (%s)", async (message, expected) => {
  vi.stubGlobal("fetch", mocks.fetch);
  mocks.findOne.mockReturnValue(query({ username: "oa" }));
  mocks.findById.mockReturnValue(query(null));
  mocks.fetch.mockResolvedValueOnce(Response.json({ error: -201, message }));
  const result = publishArticles("A", "slot", ["id"], content);
  await expect(result).rejects.toThrow(expected);
  await expect(result).rejects.not.toThrow(/secret|private\.test/);
  expect(mocks.deleteOne).toHaveBeenCalledWith({ _id: "A:slot:id" });
  expect(mocks.fetch).toHaveBeenCalledTimes(1);
});

it("keeps line breaks in the body and supplies a nonempty author", () => {
  expect(articlePayload({ ...content, bodyText: "Một\n\nHai" }, "  ")).toMatchObject({
    author: "Zalo OA", description: "Một Hai", body: [{ content: "Một\n\nHai" }, { type: "image" }],
  });
});

it("compresses the cover and body once for all OAs without changing the original", async () => {
  vi.stubGlobal("fetch", mocks.fetch);
  mocks.findOne.mockReturnValue(query({ username: "oa" }));
  mocks.findById.mockReturnValue(query(null));
  prepare.mockImplementation(async url => url + ".jpg");
  mocks.fetch.mockImplementation(async url => Response.json({ error: 0, data: url.endsWith("create") ? { token: "ok" } : { id: "42" } }));
  await publishArticles("A", "slot", ["a", "b"], content, new Set(content.mediaUrls));
  expect(prepare).toHaveBeenCalledTimes(2);
  for (const index of [0, 2]) {
    expect(JSON.parse(mocks.fetch.mock.calls[index][1].body)).toMatchObject({
      cover: { photo_url: "https://test/1.jpg" }, body: [{ type: "text" }, { url: "https://test/2.jpg" }],
    });
  }
  expect(content.mediaUrls).toEqual(["https://test/1", "https://test/2"]);
});

it("uses the first image once as cover and requires a title", () => {
  expect(articlePayload(content, "OA")).toMatchObject({
    cover: { photo_url: content.imageUrl }, body: [{ type: "text", content: content.bodyText }, { type: "image", url: "https://test/2" }],
  });
  expect(() => articlePayload({ ...content, title: "" }, "OA")).toThrow();
});

it("blocks disconnected and mock OAs before any external request", async () => {
  vi.stubGlobal("fetch", mocks.fetch);
  mocks.findOne.mockReturnValueOnce(query(null)).mockReturnValueOnce(query({ username: "oa", isMock: true }));
  await expect(publishArticles("A", "slot", ["id"], content)).rejects.toThrow(/kết nối/);
  await expect(publishArticles("A", "slot", ["id"], content)).rejects.toThrow(/giả lập/);
  expect(mocks.findOne).toHaveBeenCalledWith({ _id: "id", companyCode: "A", platform: "Zalo", isConnected: true });
  expect(mocks.fetch).not.toHaveBeenCalled();
});

it("reuses the verification token after interruption and skips already confirmed OAs", async () => {
  vi.stubGlobal("fetch", mocks.fetch);
  mocks.findOne.mockReturnValue(query({ username: "oa" }));
  mocks.findById.mockReturnValueOnce(query(null)).mockReturnValueOnce(query({ token: "pending" })).mockReturnValueOnce(query({ articleId: "42" }));
  mocks.fetch.mockResolvedValueOnce(Response.json({ error: 0, data: { token: "pending" } }))
    .mockRejectedValueOnce(new Error("timeout")).mockResolvedValueOnce(Response.json({ error: 0, data: { id: "42" } }));
  const run = () => publishArticles("A", "slot", ["id"], content);
  await expect(run()).rejects.toThrow("timeout");
  expect(mocks.updateOne).toHaveBeenCalledWith({ _id: "A:slot:id" }, { $set: { token: "pending" } });
  expect(await run()).toBe("42");
  expect(await run()).toBe("42");
  expect(mocks.fetch.mock.calls.map(([url]) => url.split("/").pop())).toEqual(["create", "verify", "verify"]);
});
