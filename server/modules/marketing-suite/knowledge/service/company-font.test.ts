import { readFile } from "node:fs/promises";
import { expect, it, vi } from "vitest";
import mongoose from "mongoose";
import sharp from "sharp";
import { brandFonts } from "../../../../../src/shared/company-font";
import { drawCampaignTitle } from "../../campaign/service/campaign-image-title";
import { campaignFont, fontSettings, inspectFont } from "./company-font";

it("stores the uploaded file for its company and respects image opt-in", async () => {
  const model = mongoose.model("CompanyKnowledgeFont");
  const data = await readFile("server/assets/fonts/BeVietnamPro-Bold.ttf");
  const record = { data, choice: "custom", imageTitle: false, customName: "Be Vietnam Pro Bold" };
  const update = vi.spyOn(model, "findOneAndUpdate").mockResolvedValue(record);
  const find = vi.spyOn(model, "findOne").mockReturnValue({
    lean: async () => record, select: async () => record,
  } as unknown as ReturnType<typeof model.findOne>);
  try {
    await fontSettings("DEMO", { choice: "custom", imageTitle: false, fileBase64: data.toString("base64") });
    expect(update).toHaveBeenCalledWith({ companyCode: "DEMO" }, { $set: expect.objectContaining({ choice: "custom", data }) }, expect.anything());
    expect(await campaignFont("DEMO", "image")).toBeNull();
    expect((await campaignFont("DEMO", "caption"))?.family).toBe("Be Vietnam Pro");
    expect(find).toHaveBeenLastCalledWith({ companyCode: "DEMO" });
  } finally {
    vi.restoreAllMocks();
  }
});

it.each(Object.keys(brandFonts))("renders Vietnamese titles with %s", async name => {
  const selected = inspectFont(await readFile("server/assets/fonts/" + name + ".ttf"));
  expect(selected?.family).toBeTruthy();
  const image = await sharp({ create: { width: 720, height: 480, channels: 3, background: "#777" } }).png().toBuffer();
  const png = await drawCampaignTitle(image, "Thương hiệu Việt – Sáng tạo để khác biệt", selected!);
  const { data, info } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  expect(info.width).toBe(720);
  expect(info.height).toBe(480);
  expect(data[0]).toBe(119);
  expect(data.some(value => value > 235)).toBe(true);
});

it("rejects invalid and oversized font files", () => {
  expect(inspectFont(Buffer.from("not a font file"))).toBeNull();
  expect(inspectFont(Buffer.alloc(5242881))).toBeNull();
});
