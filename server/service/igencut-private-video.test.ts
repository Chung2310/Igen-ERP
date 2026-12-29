import { PassThrough } from "node:stream";
import { expect, it, vi } from "vitest";
import { cloudinaryService } from "./cloudinary.service";

const sdk = vi.hoisted(() => ({
  config: vi.fn(), url: vi.fn(),
  uploader: { upload_stream: vi.fn(), destroy: vi.fn() },
}));
vi.mock("cloudinary", () => ({ v2: sdk }));

it("uploads, signs and deletes the authenticated video in the same Cloudinary namespace", async () => {
  const publicId = "folder/task";
  const options = { type: "authenticated", resource_type: "video" };
  sdk.uploader.upload_stream.mockImplementation((_, finish) => {
    const stream = new PassThrough();
    stream.on("finish", () => finish(null, { ...options, public_id: publicId }));
    return stream;
  });
  const asset = await cloudinaryService.uploadPrivateVideo(Buffer.from("mp4"), "folder", "task");
  expect(sdk.uploader.upload_stream).toHaveBeenCalledWith(expect.objectContaining({
    ...options, public_id: "task", folder: "folder", timeout: 180_000,
  }), expect.any(Function));
  expect(asset).toEqual({ publicId, resourceType: "video" });
  cloudinaryService.createSignedVideoUrl(asset.publicId, new Date());
  expect(sdk.url).toHaveBeenCalledWith(publicId, expect.objectContaining({ ...options, sign_url: true, format: "mp4" }));
  await cloudinaryService.deleteVideoAsset(asset.publicId);
  expect(sdk.uploader.destroy).toHaveBeenCalledWith(publicId, expect.objectContaining(options));
});
