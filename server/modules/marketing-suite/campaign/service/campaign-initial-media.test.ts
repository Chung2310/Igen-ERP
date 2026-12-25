import { afterEach, expect, it, vi } from "vitest";
import { resolveCampaignUploads, resolveInitialMediaType, resolvePostMedia } from "./campaign-initial-media";

it("uses text only for unassigned Facebook slots and preserves explicit media", () => {
  const slot = { platform: "Facebook", suggested: "image", mediaPolicy: "text", hasVideo: false, hasPlan: false } as const;
  expect(resolveInitialMediaType(slot)).toBe("text");
  expect(resolveInitialMediaType({ ...slot, suggested: "video" })).toBe("text");
  expect(resolveInitialMediaType({ ...slot, upload: "image" })).toBe("image");
  expect(resolveInitialMediaType({ ...slot, hasVideo: true })).toBe("video");
  expect(resolveInitialMediaType({ ...slot, hasPlan: true })).toBe("image");
  expect(resolveInitialMediaType({ ...slot, platform: "TikTok" })).toBe("video");
  expect(resolveInitialMediaType({ ...slot, platform: "Zalo", suggested: "text" })).toBe("image");
});

it("assigns albums to explicit posts without shifting empty slots or applying TikTok restrictions to Facebook", () => {
  vi.stubEnv("CLOUDINARY_CLOUD_NAME", "test");
  const photo = "https://res.cloudinary.com/test/image/upload/v1/igen_erp/campaign-media/QUJD/me/photo.jpg";
  const second = photo.replace("photo.jpg", "other.png");
  const video = photo.replace("/image/", "/video/").replace("photo.jpg", "movie.mp4");
  const schedule = ["Facebook", "TikTok", "Facebook", "TikTok"].map(platform => ({ platform }));
  const resolve = (entries: { post: number; urls: string[] }[]) => resolvePostMedia("ABC", "me", entries, schedule, true);
  const result = resolve([{ post: 3, urls: [second, photo] }, { post: 2, urls: [video] }]);
  expect(result.has(0)).toBe(false);
  expect(result.get(1)).toEqual({ type: "video", urls: [video] });
  expect(result.get(2)).toEqual({ type: "image", urls: [second, photo] });
  expect(result.has(3)).toBe(false);
  expect(() => resolve([{ post: 2, urls: [photo] }])).toThrow();
  expect(() => resolve([{ post: 1, urls: [photo, video] }])).toThrow();
  expect(() => resolve([{ post: 5, urls: [photo] }])).toThrow();
  expect(() => resolve([{ post: 1, urls: [photo] }, { post: 1, urls: [second] }])).toThrow();
});

afterEach(() => vi.unstubAllEnvs());
it("assigns uploaded files in order and leaves remaining posts unassigned", () => {
  vi.stubEnv("CLOUDINARY_CLOUD_NAME", "test");
  const image = "https://res.cloudinary.com/test/image/upload/v122/igen_erp/campaign-media/QUJD/me/demo.jpg";
  const video = image.replace("image/", "video/").replace(".jpg", ".mp4");
  expect(resolveCampaignUploads("ABC", "me", [image, video], 3, true, false)).toEqual([
    { type: "image", url: image }, { type: "video", url: video },
  ]);
  expect(resolveCampaignUploads("ABC", "me", [], 1, false, true)).toEqual([]);
  expect(() => resolveCampaignUploads("ABC", "other", [video], 1, true, true)).toThrow();
  expect(() => resolveCampaignUploads("XYZ", "me", [video], 1, true, true)).toThrow();
  expect(() => resolveCampaignUploads("ABC", "me", [image], 1, true, true)).toThrow();
  expect(() => resolveCampaignUploads("ABC", "me", [image, video], 1, true, false)).toThrow();
  expect(() => resolveCampaignUploads("ABC", "me", [image], 1, false, false)).toThrow();
});

it("accepts finished campaign videos on separate slots and rejects overlapping edits", () => {
  vi.stubEnv("CLOUDINARY_CLOUD_NAME", "test");
  const video = "https://res.cloudinary.com/test/video/upload/v1/igen_erp/campaign-media/QUJD/me/movie.mp4";
  const schedule = Array.from({length:7}, () => ({platform:"Facebook"}));
  const resolve = (posts:number[]) => resolvePostMedia("ABC","me",posts.map(post=>({post,urls:[video]})),schedule,true,new Set([1,3,5,7]));
  expect([...resolve([2,4,6]).keys()]).toEqual([1,3,5]);
  expect(() => resolve([2,3])).toThrow(/chờ dựng/);
  expect(() => resolvePostMedia("ABC","another",[{post:2,urls:[video]}],schedule,true,new Set([1]))).toThrow();
});

it("keeps an uploaded image and video separate from a pending iGenCut task", () => {
  vi.stubEnv("CLOUDINARY_CLOUD_NAME", "test");
  const photo = "https://res.cloudinary.com/test/image/upload/v1/igen_erp/campaign-media/QUJD/me/photo.jpg";
  const clip = photo.replace("/image/","/video/").replace("photo.jpg","clip.mp4");
  const schedule = ["Facebook","TikTok","Facebook"].map(platform => ({platform}));
  const media = resolvePostMedia("ABC","me",[{post:1,urls:[photo]},{post:2,urls:[clip]}],schedule,true,new Set([3]));
  expect([...media.keys()]).toEqual([0,1]);
  expect(() => resolvePostMedia("ABC","me",[{post:3,urls:[photo]}],schedule,true,new Set([3]))).toThrow(/chờ dựng/);
});
