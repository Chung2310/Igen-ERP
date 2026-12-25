import { describe, expect, it, vi } from "vitest";
import { createMediaController } from "./media.controller";

function response() {
  const res: any = {
    statusCode: 200,
    body: undefined,
    status(code: number) { this.statusCode = code; return this; },
    json(body: unknown) { this.body = body; return this; },
  };
  return res;
}

describe("mediaController managed upload", () => {
  it("returns only effective per-type limits for client preflight checks", async () => {
    const limits = { image: 1024, video: 4096, raw: 2048 };
    const controller = createMediaController({
      cloudinary: { uploadMedia: vi.fn() },
      managedUpload: { createPendingUpload: vi.fn() },
      getUploadLimits: async () => limits,
    });
    const res = response();
    await controller.uploadLimits({} as any, res);
    expect(res.body).toEqual({ status: "success", limits });
  });

  it("uses account limits instead of hard-coded limits when rejecting a resource upload", async () => {
    const uploadMedia = vi.fn();
    const controller = createMediaController({
      cloudinary: { uploadMedia },
      managedUpload: { createPendingUpload: vi.fn() },
      getUploadLimits: async () => ({ image: 1024 ** 2, video: 4 * 1024 ** 2, raw: 2 * 1024 ** 2 }),
    });
    const res = response();
    await controller.upload({ body: { file: "data:application/zip;base64,QQ==", size: 3 * 1024 ** 2, fileName: "document.docx" } } as any, res);
    expect(res.statusCode).toBe(413);
    expect(res.body.message).toContain("2 MB");
    expect(uploadMedia).not.toHaveBeenCalled();
  });

  it("checks the encoded file even if the declared size is smaller", async () => {
    const uploadMedia = vi.fn();
    const controller = createMediaController({
      cloudinary: { uploadMedia },
      managedUpload: { createPendingUpload: vi.fn() },
      getUploadLimits: async () => ({ image: 2, video: 2, raw: 2 }),
    });
    const res = response();
    await controller.upload({ body: { file: "data:application/pdf;base64,QUJD", size: 1 } } as any, res);
    expect(res.statusCode).toBe(413);
    expect(uploadMedia).not.toHaveBeenCalled();
  });

  it("explains when the uploaded file exceeds Cloudinary's per-type size limit", async () => {
    const controller = createMediaController({
      cloudinary: { uploadMedia: vi.fn() },
      managedUpload: {
        createPendingUpload: vi.fn().mockRejectedValue(
          new Error("Tải lên Cloudinary thất bại: File size too large. Got 16387948. Maximum is 10485760. Upgrade your plan to enjoy higher limits."),
        ),
      },
    });
    const res = response();
    await controller.upload(
      {
        user: { id: "user-1", email: "admin@acme.vn", companyCode: "ACME" },
        body: { file: "data:application/pdf;base64,QQ==", sourceType: "hr.org-chart", fileName: "test-omnireel.pdf", size: 16387948 },
      } as any,
      res,
    );
    expect(res.statusCode).toBe(413);
    expect(res.body).toEqual({
      status: "error",
      message: "Tệp quá lớn (15.6 MB). Dung lượng tối đa cho loại tệp này là 10 MB. Vui lòng nén tệp nhỏ hơn.",
    });
  });

  it("explains when a very large PDF fails at Cloudinary edge with 413 or transport reset", async () => {
    const controller = createMediaController({
      cloudinary: { uploadMedia: vi.fn() },
      managedUpload: {
        createPendingUpload: vi.fn().mockRejectedValue(
          new Error("Tải lên Cloudinary thất bại: Request Entity Too Large"),
        ),
      },
    });
    const res = response();
    await controller.upload(
      {
        user: { id: "user-1", email: "admin@acme.vn", companyCode: "ACME" },
        body: {
          file: "data:application/pdf;base64,QQ==",
          sourceType: "resource.document",
          fileName: "SLIDE_Lợi nhuận trong cuộc đua AI.pdf",
          mimeType: "application/pdf",
          size: 129724631,
        },
      } as any,
      res,
    );
    expect(res.statusCode).toBe(413);
    expect(res.body).toEqual({
      status: "error",
      message: "Tệp quá lớn (123.7 MB). Dung lượng tối đa cho loại tệp này là 10 MB. Vui lòng nén tệp nhỏ hơn.",
    });
  });

  it("explains when the configured storage account is disabled without exposing provider name", async () => {
    const controller = createMediaController({
      cloudinary: { uploadMedia: vi.fn().mockRejectedValue(new Error("Tải lên Cloudinary thất bại: cloud_name is disabled")) },
      managedUpload: { createPendingUpload: vi.fn() },
    });
    const res = response();
    await controller.upload({ body: { file: "data:image/webp;base64,QQ==" } } as any, res);
    expect(res.statusCode).toBe(503);
    expect(res.body.message).toContain("tạm ngưng hoạt động");
    expect(res.body.message).not.toMatch(/cloudinary/i);
    expect(res.body.url).toBeUndefined();
  });

  it("returns a generic Vietnamese upload error without exposing Cloudinary on unexpected failures", async () => {
    const controller = createMediaController({
      cloudinary: { uploadMedia: vi.fn().mockRejectedValue(new Error("Tải lên Cloudinary thất bại: Invalid signature")) },
      managedUpload: { createPendingUpload: vi.fn() },
    });
    const res = response();
    await controller.upload({ body: { file: "data:image/webp;base64,QQ==" } } as any, res);
    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({
      status: "error",
      message: "Lỗi tải file. Vui lòng tải lại sau.",
    });
  });
  it("creates a tenant-bound pending upload when sourceType is present", async () => {
    const createPendingUpload = vi.fn(async () => ({
      _id: "pending-1",
      token: "token-1",
      companyCode: "ACME",
      branchId: "branch-a",
      actorId: "user-1",
      actorName: "admin@acme.vn",
      sourceType: "hr.contract",
      fileName: "hop-dong.pdf",
      fileUrl: "https://res.cloudinary.com/acme/file.pdf",
      mimeType: "application/pdf",
      size: 10,
      storageProvider: "cloudinary" as const,
      storagePublicId: "asset-1",
      storageResourceType: "raw",
      status: "pending" as const,
      createdAt: new Date("2026-08-08T00:00:00.000Z"),
      expiresAt: new Date("2026-08-09T00:00:00.000Z"),
    }));
    const controller = createMediaController({
      cloudinary: { uploadMedia: vi.fn() },
      managedUpload: { createPendingUpload },
    });
    const req: any = {
      user: { id: "user-1", email: "admin@acme.vn", companyCode: "ACME", branchId: "branch-a" },
      body: {
        file: "data:application/pdf;base64,QQ==",
        name: "hop-dong.pdf",
        mimeType: "application/pdf",
        size: 10,
        sourceType: "hr.contract",
        folder: "client/cannot/choose",
      },
    };
    const res = response();

    await controller.upload(req, res);

    expect(createPendingUpload).toHaveBeenCalledWith(
      { companyCode: "ACME", branchId: "branch-a", actorId: "user-1", actorName: "admin@acme.vn" },
      {
        sourceType: "hr.contract",
        file: "data:application/pdf;base64,QQ==",
        fileName: "hop-dong.pdf",
        mimeType: "application/pdf",
        size: 10,
      },
    );
    expect(res.body).toEqual(expect.objectContaining({
      status: "success",
      url: "https://res.cloudinary.com/acme/file.pdf",
      storagePublicId: "asset-1",
      uploadToken: "token-1",
    }));
  });

  it("keeps the legacy upload response while callers are migrated", async () => {
    const uploadMedia = vi.fn(async () => "https://res.cloudinary.com/acme/legacy.png");
    const controller = createMediaController({
      cloudinary: { uploadMedia },
      managedUpload: { createPendingUpload: vi.fn() },
    });
    const req: any = { user: { id: "user-1", companyCode: "ACME" }, body: { file: "data:image/png;base64,QQ==", folder: "igen_erp/legacy" } };
    const res = response();

    await controller.upload(req, res);

    expect(uploadMedia).toHaveBeenCalledWith(req.body.file, "igen_erp/legacy", { fileName: undefined, mimeType: undefined });
    expect(res.body).toEqual({ status: "success", url: "https://res.cloudinary.com/acme/legacy.png" });
  });

  it("allows only a superadmin to bind a managed upload to a selected tenant", async () => {
    const createPendingUpload = vi.fn(async () => ({
      token: "token-1", fileUrl: "https://example.com/import.xlsx", storagePublicId: "asset-1",
    } as any));
    const controller = createMediaController({
      cloudinary: { uploadMedia: vi.fn() },
      managedUpload: { createPendingUpload },
    });
    const req: any = {
      user: { id: "super-1", role: "superadmin", companyCode: "SYSTEM", email: "root@example.com" },
      body: { file: "data:base64,QQ==", sourceType: "import.student", companyCode: "ACME", fileName: "students.xlsx" },
    };

    await controller.upload(req, response());

    expect(createPendingUpload).toHaveBeenCalledWith(
      expect.objectContaining({ companyCode: "ACME", actorId: "super-1" }),
      expect.objectContaining({ sourceType: "import.student" }),
    );
  });
});
