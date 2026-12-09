import { expect, it, vi } from "vitest";
const { generate, insert, getRecord, upload } = vi.hoisted(() => ({
  generate: vi.fn(),
  insert: vi.fn().mockResolvedValue({}),
  getRecord: vi.fn().mockResolvedValue({ _id: "customer-1" }),
  upload: vi.fn(),
}));
vi.mock("../../config/cloudinary", () => ({
  cloudinary: { uploader: { upload_stream: upload } },
}));
vi.mock("../marketing-suite/shared/service/gemini/image.service", () => ({
  geminiImageService: { generateImage: generate },
}));
vi.mock("./store", () => ({
  records: () => ({ insertOne: insert, findOne: vi.fn().mockResolvedValue(null) }),
  publicRecord: (value: unknown) => value,
  saveRecord: vi.fn(),
  getRecord,
}));
import { getAiUsageContext } from "../../service/ai-usage.service";
import sharp from "sharp";
import { saveImage, uploadSessionPhoto, uploadTrainerAvatar } from "./media";
const actor = {
  role: "pt",
  userId: "pt-1",
  companyCode: "GYM_A",
  branchId: "branch-1",
};
it("uses the ERP AI usage context and calls the existing image provider exactly once", async () => {
  generate.mockImplementationOnce(async () => {
    expect(getAiUsageContext()).toMatchObject({
      companyCode: "GYM_A",
      userId: "pt-1",
    });
    return { url: "https://example.invalid/meal.webp", isMock: false };
  });
  const result = await saveImage(
    actor,
    { name: "Cá hồi áp chảo", category: "PROTEIN" },
    undefined,
    true,
  );
  expect(result.source).toBe("AI");
  expect(generate).toHaveBeenCalledTimes(1);
  expect(insert).toHaveBeenCalledTimes(1);
  expect(getAiUsageContext()).toBeUndefined();
});
it("does not bypass the ERP quota or store fake images when generation fails", async () => {
  generate.mockReset();
  insert.mockClear();
  generate.mockRejectedValueOnce(new Error("Đã hết lượt sử dụng AI."));
  await expect(
    saveImage(actor, { name: "Cơm gà" }, undefined, true),
  ).rejects.toThrow("Đã hết lượt");
  expect(generate).toHaveBeenCalledTimes(1);
  expect(insert).not.toHaveBeenCalled();
});

it("uploads a trainer avatar and a customer progress photo in the correct company branch", async () => {
  upload.mockImplementation((options, callback) => ({
    end: () => callback(null, { secure_url: "https://example.invalid/upload.webp" }),
  }));
  const buffer = await sharp({ create: { width: 2, height: 2, channels: 3, background: "white" } }).png().toBuffer();
  const file = { buffer, mimetype: "image/png", size: buffer.length } as Express.Multer.File;
  expect(await uploadTrainerAvatar({ ...actor, role: "admin" }, file)).toEqual({ avatarUrl: "https://example.invalid/upload.webp" });
  expect(upload.mock.calls[0][0].folder).toBe("erp/gym/GYM_A/branch-1/trainers");
  expect(await uploadSessionPhoto(actor, "customer-1", file)).toEqual({ photoUrl: "https://example.invalid/upload.webp" });
  expect(getRecord).toHaveBeenCalledWith(actor, "customers", "customer-1");
  expect(upload.mock.calls[1][0].folder).toBe("erp/gym/GYM_A/branch-1/progress");
});

it("rejects invalid uploads before sending them to Cloudinary", async () => {
  upload.mockClear();
  const file = { buffer: Buffer.from("not an image"), mimetype: "text/plain", size: 12 } as Express.Multer.File;
  await expect(uploadTrainerAvatar({ ...actor, role: "admin" }, file)).rejects.toThrow();
  await expect(uploadSessionPhoto(actor, "customer-1", file)).rejects.toThrow();
  expect(upload).not.toHaveBeenCalled();
});
