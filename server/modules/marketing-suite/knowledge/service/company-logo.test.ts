import { it, expect } from "vitest";
import sharp from "sharp";
import { normalizeLogo, logoColors } from "./company-logo";
import { logoOverlay } from "../../shared/service/cloudinary.service";

it("rejects fake images and oversized input", async () => {
  expect(await normalizeLogo(Buffer.from("<svg/>").toString("base64"))).toBeNull();
  expect(await normalizeLogo(Buffer.alloc(2097153).toString("base64"))).toBeNull();
});

it("preserves alpha and proportions and only applies the configured overlay", async () => {
  const png = await sharp({ create: { width: 2048, height: 512, channels: 4, background: "#0000" } }).png().toBuffer();
  const logo = await normalizeLogo(png.toString("base64"));
  expect(await sharp(logo!).metadata()).toMatchObject({ width: 1024, height: 256, hasAlpha: true });
  expect(logoOverlay()).toEqual({});
  expect(logoOverlay("logos/demo").raw_transformation).toMatch(/^l_logos:demo,/);
  expect(await logoColors(logo!)).toEqual([]);
});

it("extracts solid brand colors without the white background", async () => {
  const png = await sharp(Buffer.from([255,255,255,255, 0,102,255,255, 255,0,0,0]),
    { raw: { width: 3, height: 1, channels: 4 } }).png().toBuffer();
  expect(await logoColors(png)).toEqual(["#0066FF"]);
});
