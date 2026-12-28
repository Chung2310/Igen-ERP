import { randomBytes } from "node:crypto";
import sharp from "sharp";
import { afterEach, expect, it, vi } from "vitest";
import { compressZaloImage } from "./zalo-image";
import { assertCampaignMediaReady } from "./agents/campaign-media-readiness";

vi.mock("../../shared/service/gemini/core", () => ({ readImageBuffer: vi.fn() }));
vi.mock("../../shared/service/cloudinary.service", () => ({ cloudinaryService: {} }));
vi.mock("./agents/campaign-caption.service", () => ({ assertCampaignVideoReady: vi.fn() }));
afterEach(() => { vi.unstubAllGlobals(); });

it("keeps small files intact and preserves proportions and brand colors", async () => {
  const original = await sharp(randomBytes(1200 * 800 * 3), { raw: { width: 1200, height: 800, channels: 3 } })
    .composite([{ input: { create: { width: 200, height: 100, channels: 3, background: "#0066ff" } }, left: 30, top: 30 }])
    .png().toBuffer();
  expect(original.length).toBeGreaterThan(1_000_000);
  const jpeg = await compressZaloImage(original);
  expect(jpeg.length).toBeLessThan(1_000_000);
  expect(await sharp(jpeg).metadata()).toMatchObject({ width: 1200, height: 800 });
  const pixel = await sharp(jpeg).extract({ left: 80, top: 80, width: 1, height: 1 }).raw().toBuffer();
  expect(pixel[0]).toBeLessThan(5);
  expect(Math.abs(pixel[1] - 102)).toBeLessThan(5);
  expect(pixel[2]).toBeGreaterThan(250);
  expect(await compressZaloImage(jpeg)).toBe(jpeg);
});

it("keeps animation frames and their timing", async () => {
  const source = await sharp(randomBytes(800 * 1200 * 3), {
    raw: { width: 800, height: 1200, pageHeight: 600, channels: 3 },
  }).gif({ effort: 1, delay: [120, 240] }).toBuffer();
  expect(source.length).toBeGreaterThan(1_000_000);
  const result = await compressZaloImage(source);
  expect(result.length).toBeLessThan(1_000_000);
  expect(await sharp(result).metadata()).toMatchObject({ pages: 2, delay: [120, 240] });
}, 15000);

it("flags only large and unknown sizes for Zalo and rejects sources above 20 MB", async () => {
  const urls = ["https://test/1", "https://test/2", "https://test/3"];
  const check = (platform: string) => assertCampaignMediaReady({
    slot: { platform, mediaType: "image" }, campaign: {}, content: { imageUrl: urls[0], mediaUrls: urls },
  } as Parameters<typeof assertCampaignMediaReady>[0]);
  let bytes = 20 * 1024 * 1024;
  vi.stubGlobal("fetch", async (url: string) => {
    const headers = new Headers({ "content-type": "image/png" });
    if (url !== urls[2]) headers.set("content-length", url === urls[0] ? "999999" : String(bytes));
    return new Response(null, { headers });
  });
  expect(await check("Zalo")).toEqual(new Set(urls.slice(1)));
  bytes++;
  await expect(check("Zalo")).rejects.toThrow("20 MB");
  expect(await check("Facebook")).toEqual(new Set());
});
