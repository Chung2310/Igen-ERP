import { afterEach, expect, it, vi } from "vitest";
import { resolveCampaignUploads } from "./campaign-initial-media";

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
