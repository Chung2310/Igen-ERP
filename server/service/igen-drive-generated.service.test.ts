import { describe, expect, it, vi } from "vitest";
import { createGeneratedIgenDriveService, generatedIgenDriveService, saveGeneratedFileBufferToIgenDrive } from "./igen-drive-generated.service";
import { ResourceItemModel } from "../model/resource-item.model";
import { cloudinaryService } from "./cloudinary.service";

const input = {
  companyCode: "acme",
  userId: "user-1",
  sourceKey: "assistant:record-1",
  name: "Ảnh tạo AI.png",
  fileUrl: "https://res.cloudinary.com/acme/image/upload/result.png",
  mimeType: "image/png",
  size: 123,
  sourceModule: "AI Studio",
};

describe("generatedIgenDriveService", () => {
  it("stores a 75 MiB iGenCut MP4 as an authenticated video", async () => {
    try {
      vi.spyOn(ResourceItemModel, "findOne").mockReturnValue({ lean: async () => null } as never);
      const upload = vi.spyOn(cloudinaryService, "uploadPrivateVideo")
        .mockResolvedValue({ publicId: "private/video", resourceType: "video" });
      const register = vi.spyOn(generatedIgenDriveService, "register").mockResolvedValue({});
      const buffer = Buffer.alloc(75 * 1024 * 1024);
      await saveGeneratedFileBufferToIgenDrive({
        ...input, sourceKey: "igencut:task", name: "video.mp4", mimeType: "video/mp4", buffer,
      });
      expect(upload.mock.calls[0][0]).toBe(buffer);
      expect(upload.mock.calls[0][2]).not.toMatch(/\.mp4$/);
      expect(register.mock.calls[0][0]).toMatchObject({
        size: buffer.length, storageResourceType: "video", storageAccess: "authenticated", fileUrl: "",
      });
    } finally {
      vi.restoreAllMocks();
    }
  });
  it("registers generated output in the user's internal Drive scope", async () => {
    const upsert = vi.fn(async (value) => value);
    const service = createGeneratedIgenDriveService({ upsert });

    const result = await service.register(input);

    expect(upsert).toHaveBeenCalledWith(expect.objectContaining({
      ...input,
      name: "Ảnh tạo AI.png",
      companyCode: "acme",
    }));
    expect(result).toMatchObject({ fileUrl: input.fileUrl, sourceKey: input.sourceKey });
  });

  it("rejects missing and non-file URLs before writing metadata", async () => {
    const upsert = vi.fn(async (value) => value);
    const service = createGeneratedIgenDriveService({ upsert });

    await expect(service.register({ ...input, fileUrl: "data:image/png;base64,abc" })).rejects.toThrow("không hợp lệ");
    await expect(service.register({ ...input, userId: "" })).rejects.toThrow("Thiếu thông tin");
    expect(upsert).not.toHaveBeenCalled();
  });

  it("registers authenticated Cloudinary files without exposing a public URL", async () => {
    const upsert = vi.fn(async (value) => value);
    const service = createGeneratedIgenDriveService({ upsert });

    const result = await service.register({
      ...input,
      fileUrl: "",
      storageProvider: "cloudinary",
      storagePublicId: "generated-private-id",
      storageResourceType: "raw",
      storageAccess: "authenticated",
    });

    expect(result).toMatchObject({
      fileUrl: "",
      storageProvider: "cloudinary",
      storagePublicId: "generated-private-id",
      storageResourceType: "raw",
      storageAccess: "authenticated",
    });
  });
});
