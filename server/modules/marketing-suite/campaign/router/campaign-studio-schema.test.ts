import { expect, it } from "vitest";
import { studioPlansSchema } from "./campaign-studio-schema";

const image = { kind: "image", name: "file.png", mime: "image/png" };
const video = { kind: "video", name: "file.mp4", mime: "video/mp4" };
const presenter = { post: 1, tool: "ai-presenter", ratio: "9:16",
  avatar: { avatarId: "demo", voiceId: "test", inputText: "Example", aspectRatio: "9:16" } };

it("accepts all campaign Studio tools with reference metadata", () => {
  const plans = [presenter,
    { post: 2, tool: "image", ratio: "3:4", count: 3, tier: "nano-banana-21-1k", refs: [image] },
    { post: 3, tool: "edit-image", ratio: "original", mode: "erase", prompt: "Remove logo", refs: [image] },
    { post: 4, tool: "chart", ratio: "original", chartType: "Tự động", refs: [{ kind: "data", name: "a.csv", mime: "text/csv" }] },
    { post: 5, tool: "image-motion", ratio: "original", refs: [image,video],
      motion: { modelName: "kling-v3", mode: "pro", keepOriginalSound: true, characterOrientation: "video" } },
    { post: 6, tool: "long-to-short", ratio: "9:16", clip: { videoUrl: "https://example.org/source.mp4" } },
    { post: 7, tool: "infographic", ratio: "3:4", layout: "auto", tier: "nano-banana-21-1k" },
    { post: 8, tool: "video", ratio: "16:9", model: "google/gemini-omni-1.2-flash", duration: 8, resolution: "720p", refs: [video,image] },
    { post: 9, tool: "video", ratio: "9:16", model: "bytedance/seedance-2.6-flash", duration: 8, resolution: "1080p" },
  ];
  for (const plan of plans) expect(studioPlansSchema.validate([plan]).error, plan.tool).toBeUndefined();
});

it("rejects duplicate targets, mismatched presenter ratios and inline file bytes", () => {
  expect(studioPlansSchema.validate([presenter, presenter]).error).toBeDefined();
  expect(studioPlansSchema.validate([{ ...presenter, ratio: "16:9" }]).error).toBeDefined();
  expect(studioPlansSchema.validate([{ post: 1, tool: "edit-image", mode: "erase", ratio: "original", prompt: "remove",
    refs: [{ ...image, dataUrl: "data:..." }] }]).error).toBeDefined();
});

it("allows AI to write the edit prompt but still requires the original image", () => {
  const plan = { post: 2, tool: "edit-image", mode: "change-background", ratio: "original" };
  expect(studioPlansSchema.validate([{ ...plan, refs: [image] }]).error).toBeUndefined();
  expect(studioPlansSchema.validate([plan]).error).toBeDefined();
});
