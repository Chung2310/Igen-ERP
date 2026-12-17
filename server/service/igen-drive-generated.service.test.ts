import { describe, expect, it, vi } from "vitest";
import { createGeneratedIgenDriveService } from "./igen-drive-generated.service";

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
