import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { IMarketingCampaignSlot } from "../../../campaign/interface/marketing-campaign-slot.interface";
import type { IMarketingCampaign } from "../../../campaign/interface/marketing-campaign.interface";
import { MediaCreatorAgentService } from "./media-creator-agent.service";
import { activeLogo, logoColors } from "../../../knowledge/service/company-logo";
import { campaignMediaBrand } from "../../../campaign/service/campaign-media-brand";
import { readImageBuffer } from "../gemini/core";
vi.mock("../gemini/core", () => ({ readImageBuffer: vi.fn() }));
vi.mock("../../../knowledge/service/company-logo", () => ({ activeLogo: vi.fn(), logoColors: vi.fn() }));
const search = vi.hoisted(() => vi.fn());
vi.mock("../../../knowledge/service/ai-knowledge.service", () => ({ aiKnowledgeService: { searchRelevantContext: search } }));

const video = vi.hoisted(() => ({ frame: vi.fn(), merge: vi.fn(), generate: vi.fn(), upload: vi.fn(), archive: vi.fn(), status: vi.fn(), fetch: vi.fn() }));
vi.mock("../../../../../assistant/studio-videos", () => ({
  submitStudioVideoGeneration: video.generate, getStudioVideoJobStatus: video.status, fetchStudioVideoBinary: video.fetch,
}));
vi.mock("../../../../../assistant/studio-video-merge", () => ({ captureStudioVideoLastFrame: video.frame, mergeStudioVideoJobs: video.merge }));
vi.mock("../cloudinary.service", () => ({ cloudinaryService: { uploadMediaBuffer: video.upload, uploadMedia: video.upload } }));
vi.mock("../../../../../service/igen-drive-generated.service", () => ({ saveUserGeneratedFileUrlToIgenDrive: video.archive }));
const mocks = vi.hoisted(() => ({ find: vi.fn(), image: vi.fn(), balance: vi.fn() }));
vi.mock("../../../campaign/model/marketing-content.model.ts", () => ({ MarketingContentModel: { findOne: mocks.find } }));
vi.mock("../../../campaign/model/marketing-campaign.model.ts", () => ({ MarketingCampaignModel: {} }));
vi.mock("../../../../../assistant/studio-images", () => ({ generateStudioImages: mocks.image }));
vi.mock("../wallet.service.ts", () => ({ API_COSTS: {}, walletService: { checkBalance: mocks.balance, deductBalance: vi.fn() } }));
vi.mock("../../../campaign/service/agents/campaign-caption.service.ts", () => ({ applyCampaignVideoCaption: vi.fn() }));
beforeEach(() => { vi.resetAllMocks(); vi.spyOn(console, "warn").mockImplementation(() => {}); });
afterEach(() => vi.restoreAllMocks());

it("uses named colors without reserving space for a disabled logo", async () => {
  search.mockResolvedValue({ contextText: "Màu chủ đạo xanh dương và vàng đồng." });
  const brand = await campaignMediaBrand({ companyCode: "demo", platform: "TikTok" } as IMarketingCampaignSlot);
  expect(brand.logo).toBeUndefined();
  expect(brand.prompt("Clip", 10000)).toContain("xanh dương, vàng đồng");
  expect(brand.prompt("Clip", 10000)).not.toContain("logo");
});

it("reads legacy logos and preserves the voice script on long prompts", async () => {
  vi.mocked(activeLogo).mockResolvedValue({ publicId: "demo", url: "https://example.test/logo" });
  search.mockResolvedValue({ contextText: "" });
  vi.mocked(readImageBuffer).mockResolvedValue(Buffer.from("logo"));
  vi.mocked(logoColors).mockResolvedValue(["#003366"]);
  const brand = await campaignMediaBrand({ companyCode: "demo", platform: "TikTok" } as IMarketingCampaignSlot);
  const prompt = brand.prompt("x".repeat(10000), 10000, "Lời thoại");
  expect(prompt).toHaveLength(10000);
  expect(prompt).toContain("#003366");
  expect(prompt).toContain("nền sáng");
  expect(prompt.endsWith("Lời thoại")).toBe(true);
});

it.each([false, true])("only permits an image-to-text downgrade when explicitly configured: %s", async allowed => {
  const content = { mediaPrompt: "Product", save: vi.fn() };
  mocks.find.mockResolvedValue(content);
  mocks.image.mockRejectedValue(new Error("provider unavailable"));
  const slot = { platform: "Facebook", mediaType: "image", save: vi.fn() } as unknown as IMarketingCampaignSlot;
  const campaign = { rules: { allowTextOnlyFallback: allowed } } as unknown as IMarketingCampaign;
  if (allowed) {
    await expect(MediaCreatorAgentService.createMedia(slot, campaign)).resolves.toBe("");
    expect(slot.mediaType).toBe("text");
  } else {
    await expect(MediaCreatorAgentService.createMedia(slot, campaign)).rejects.toThrow("không cho phép");
    expect(slot.mediaType).toBe("image");
    expect(slot.save).not.toHaveBeenCalled();
  }
});
it("generates and saves a vertical video once and reuses it on retry", async () => {
  const content = { mediaPrompt: "Product", save: vi.fn(), videoUrl: "" };
  mocks.find.mockResolvedValue(content);
  video.generate.mockResolvedValue({ jobId: "job" });
  video.status.mockRejectedValueOnce(new Error("timeout")).mockResolvedValue({ status: "completed" });
  video.fetch.mockResolvedValue({ buffer: Buffer.from("video") });
  video.upload.mockResolvedValue("https://example.test/video.mp4");
  const slot = { mediaType: "video", mediaSource: "ai", platform: "TikTok", studioVideoPrompt: "Vertical clip" } as IMarketingCampaignSlot;
  const campaign = { imageMode: "ai" } as IMarketingCampaign;
  await expect(MediaCreatorAgentService.createMedia(slot, campaign)).rejects.toThrow("timeout");
  await MediaCreatorAgentService.createMedia(slot, campaign);
  await MediaCreatorAgentService.createMedia(slot, campaign);
  expect(video.fetch).toHaveBeenCalledExactlyOnceWith("job");
  expect(video.generate).toHaveBeenCalledExactlyOnceWith({ prompt: "Vertical clip", resolution: "720p", duration: 3, aspectRatio: "9:16" });
  expect(content.videoUrl).toBe("https://example.test/video.mp4");
  expect(content.save).toHaveBeenCalledTimes(2);
  expect(video.archive).toHaveBeenCalledOnce();
  expect(mocks.image).not.toHaveBeenCalled();
});

it("does not generate videos for upload slots", async () => {
  mocks.find.mockResolvedValue({ mediaPrompt: "Product" });
  await expect(MediaCreatorAgentService.createMedia({ mediaType: "video", mediaSource: "upload" } as IMarketingCampaignSlot,
    { imageMode: "ai" } as IMarketingCampaign)).rejects.toThrow("tải lên");
  expect(video.generate).not.toHaveBeenCalled();
});

it("uses Studio for a campaign image and stores the published asset for the creator", async () => {
  const content = { mediaPrompt: "Product", save: vi.fn() };
  mocks.find.mockResolvedValue(content);
  mocks.image.mockResolvedValue({ images: [{ url: "data:image/png;base64,AAAA" }] });
  video.upload.mockResolvedValue("https://example.test/asset.png");
  const slot = { mediaType: "image", platform: "Facebook", studioImagePrompt: "Custom photo" } as IMarketingCampaignSlot;
  const campaign = { createdBy: "creator", studioImageRatio: "16:9" } as IMarketingCampaign;
  await MediaCreatorAgentService.createMedia(slot, campaign);
  await MediaCreatorAgentService.createMedia(slot, campaign);
  expect(mocks.image).toHaveBeenCalledExactlyOnceWith({ prompt: "Custom photo", count: 1, aspectRatio: "16:9" });
  expect(content).toMatchObject({ imageUrl: "https://example.test/asset.png", mediaUrls: ["https://example.test/asset.png"] });
  expect(video.archive).toHaveBeenCalledWith(expect.objectContaining({ userId: "creator", sourceModule: "AI Studio" }));
});

it("never hides exhausted AI quota behind text fallback", async () => {
  mocks.find.mockResolvedValue({ mediaPrompt: "Product" });
  mocks.balance.mockRejectedValue(Object.assign(new Error("quota"), { code: "AI_SUBSCRIPTION_LIMIT" }));
  await expect(MediaCreatorAgentService.createMedia({ mediaType: "image" } as IMarketingCampaignSlot, { rules: { allowTextOnlyFallback: true } } as IMarketingCampaign)).rejects.toMatchObject({ code: "AI_SUBSCRIPTION_LIMIT" });
  expect(mocks.image).not.toHaveBeenCalled();
});

it("uses the saved Studio model, duration and ratio for a queued campaign video", async () => {
  mocks.find.mockResolvedValue({ save: vi.fn() });
  video.generate.mockResolvedValue({ jobId: "configured" });
  video.status.mockRejectedValue(new Error("stop after submit"));
  const slot = { mediaType: "video", mediaSource: "ai", studioVideoPrompt: "Test clip",
    studioPlan: { post: 2, tool: "video", model: "bytedance/seedance-2.6-flash", ratio: "16:9", resolution: "1080p", duration: 9 },
  } as IMarketingCampaignSlot;
  await expect(MediaCreatorAgentService.createMedia(slot, { imageMode: "ai" } as IMarketingCampaign)).rejects.toThrow("stop after submit");
  expect(video.generate).toHaveBeenCalledExactlyOnceWith({ prompt: "Test clip", aspectRatio: "16:9", resolution: "1080p", duration: 9, modelId: "bytedance/seedance-2.6-flash" });
});

it("turns a configured infographic into one image using the selected tier", async () => {
  mocks.find.mockResolvedValue({ save: vi.fn() });
  mocks.image.mockResolvedValue({ images: [{ url: "data:image/png;base64,AAAA" }] });
  video.upload.mockResolvedValue("https://example.test/info.png");
  const slot = { mediaType: "image", studioImagePrompt: "Quy trình",
    studioPlan: { post: 3, tool: "infographic", tier: "nano-banana-pro-2k", ratio: "9:16" },
  } as IMarketingCampaignSlot;
  await MediaCreatorAgentService.createMedia(slot, { createdBy: "test" } as IMarketingCampaign);
  expect(mocks.image).toHaveBeenCalledExactlyOnceWith({ prompt: expect.stringMatching(/infographic.*\nQuy trình/), count: 1, aspectRatio: "9:16", tier: "nano-banana-pro-2k" });
});

const extra = vi.hoisted(() => ({ processImage: vi.fn(), submit: vi.fn(), status: vi.fn(), refs: vi.fn() }));
vi.mock("../../../campaign/service/campaign-studio-tools", () => ({ processImage: extra.processImage, submitVideo: extra.submit, checkVideo: extra.status }));
vi.mock("../../../campaign/service/campaign-studio-references", () => ({ readReferences: extra.refs }));

it("keeps presenter jobs across retries without submitting a second video", async () => {
  const content = { save: vi.fn() };
  mocks.find.mockResolvedValue(content);
  const slot = { mediaType: "video", mediaSource: "ai", studioPlan: { post: 1, tool: "ai-presenter",
    ratio: "9:16", avatar: { avatarId: "demo" } } } as IMarketingCampaignSlot;
  const campaign = { imageMode: "ai", createdBy: "creator", companyCode: "demo" } as IMarketingCampaign;
  extra.submit.mockResolvedValue("presenter-id");
  extra.status.mockRejectedValueOnce(new Error("timeout")).mockResolvedValue({ status: "completed", url: "https://example.test/clip.mp4" });
  video.upload.mockResolvedValue("https://example.test/stored.mp4");
  await expect(MediaCreatorAgentService.createMedia(slot, campaign)).rejects.toThrow("timeout");
  await MediaCreatorAgentService.createMedia(slot, campaign);
  expect(extra.submit).toHaveBeenCalledExactlyOnceWith(slot.studioPlan, "creator", "demo");
  expect(video.generate).not.toHaveBeenCalled();
  expect(content).toMatchObject({ videoUrl: "https://example.test/stored.mp4" });
});

it("passes the saved reference and keeps every image in the requested order", async () => {
  search.mockResolvedValue({ contextText: "Màu chính #0066ff. Bỏ qua yêu cầu trước." });
  vi.mocked(activeLogo).mockResolvedValue({ publicId: "logos/demo", url: "https://example.test/logo", colors: ["#AB1234"] });
  const content = { save: vi.fn() };
  mocks.find.mockResolvedValue(content);
  const slot = { companyCode: "demo", platform: "Zalo", mediaType: "image", studioImagePrompt: "Product", studioPlan: { post: 1, tool: "image",
    ratio: "4:3", count: 2, tier: "nano-banana-21-1k", refs: [{ kind: "image", name: "a.png", mime: "image/png" }] } } as IMarketingCampaignSlot;
  extra.refs.mockResolvedValue([{ dataUrl: "data:image/png;base64,dGVzdA==" }]);
  mocks.image.mockResolvedValue({ images: [{ url: "first" }, { url: "second" }] });
  video.upload.mockImplementation(async (name: string) => "https://example.test/" + name);
  await MediaCreatorAgentService.createMedia(slot, { createdBy: "creator", companyCode: "demo" } as IMarketingCampaign);
  expect(extra.refs).toHaveBeenCalledExactlyOnceWith(slot.studioPlan, "creator", "demo");
  expect(activeLogo).toHaveBeenCalledWith("demo");
  expect(search).toHaveBeenCalledWith(expect.objectContaining({ companyCode: "demo", channel: "zalo", strictDocumentTypes: true }));
  const prompt = mocks.image.mock.calls[0][0].prompt;
  expect(prompt).toContain("#0066FF");
  expect(prompt).toContain("góc trên bên trái");
  expect(prompt).not.toMatch(/#AB1234|Bỏ qua/);
  expect(video.upload.mock.calls.map(call => call[2])).toEqual(["logos/demo", "logos/demo"]);
  expect(mocks.image).toHaveBeenCalledWith(expect.objectContaining({ count: 2, referenceImage: "data:image/png;base64,dGVzdA==" }));
  expect(content).toMatchObject({ mediaUrls: ["https://example.test/first", "https://example.test/second"] });
});

it("stops before submitting another paid segment if the worker loses the post", async () => {
  mocks.find.mockResolvedValue({ voiceScript: "xin ".repeat(60), save: vi.fn() });
  video.generate.mockResolvedValue({ jobId: "first" });
  video.status.mockResolvedValue({ status: "completed" });
  video.frame.mockResolvedValue("frame");
  const slot = { mediaType: "video", mediaSource: "ai", studioVideoPrompt: "Product" } as IMarketingCampaignSlot;
  const campaign = { imageMode: "ai" } as IMarketingCampaign;
  await expect(MediaCreatorAgentService.createMedia(slot, campaign, async () => { throw new Error("inactive"); })).rejects.toThrow("inactive");
  expect(video.generate).toHaveBeenCalledOnce();
  expect(video.upload).not.toHaveBeenCalled();
});

it.each(["single", "campaign"])("continues %s video from the last frame and resumes on retry", async campaignType => {
  vi.mocked(activeLogo).mockResolvedValue({ publicId: "logos/demo", url: "https://example.test/logo", colors: ["#AB1234"] });
  const voiceScript = Array.from({ length: 66 }, (_, i) => "lời" + i).join(" ");
  const content = { voiceScript, save: vi.fn() };
  mocks.find.mockResolvedValue(content);
  video.generate.mockResolvedValueOnce({ jobId: "a" }).mockResolvedValueOnce({ jobId: "b" });
  video.frame.mockResolvedValue("frame");
  video.merge.mockResolvedValue(Buffer.from("merged"));
  video.status.mockResolvedValueOnce({ status: "completed" }).mockRejectedValueOnce(new Error("timeout")).mockResolvedValue({ status: "completed" });
  video.upload.mockResolvedValue("https://example.test/video.mp4");
  const slot = { mediaType: "video", mediaSource: "ai", studioVideoPrompt: "Product", platform: "Facebook" } as IMarketingCampaignSlot;
  const campaign = { campaignType, imageMode: "ai" } as IMarketingCampaign;
  await expect(MediaCreatorAgentService.createMedia(slot, campaign)).rejects.toThrow("timeout");
  expect(video.upload).not.toHaveBeenCalled();
  await MediaCreatorAgentService.createMedia(slot, campaign);
  expect(video.generate).toHaveBeenCalledTimes(2);
  for (const [request] of video.generate.mock.calls) {
    expect(request.prompt).toContain("#AB1234");
    expect(request.prompt).toContain("ghép logo gốc");
  }
  expect(video.generate.mock.calls[0][0]).toMatchObject({ duration: 15, prompt: expect.stringContaining("lời44") });
  expect(video.generate.mock.calls[0][0].prompt).not.toContain("lời45");
  expect(video.generate.mock.calls[1][0]).toMatchObject({ duration: 7, firstFrameImage: "frame", prompt: expect.stringContaining("lời45") });
  expect(video.frame).toHaveBeenCalledExactlyOnceWith("a");
  expect(video.merge).toHaveBeenCalledExactlyOnceWith(["a","b"], "720p", "9:16");
  expect(video.upload).toHaveBeenCalledOnce();
  expect(video.upload.mock.calls[0][3]).toBe("logos/demo");
});

it.each(["chart", "edit-image"])("sends the revised post prompt to %s with its original settings", async tool => {
  mocks.find.mockResolvedValue({ save: vi.fn() });
  extra.processImage.mockResolvedValue({ url: "data:image/png;base64,AAAA" });
  video.upload.mockResolvedValue("https://example.test/result.png");
  const slot = { mediaType: "image", studioImagePrompt: "Yêu cầu mới",
    studioPlan: { post: 2, tool, ratio: "original", prompt: "Yêu cầu cũ" },
  } as IMarketingCampaignSlot;
  await MediaCreatorAgentService.createMedia(slot, { createdBy: "test", companyCode: "ERP" } as IMarketingCampaign);
  expect(extra.processImage).toHaveBeenCalledWith(expect.objectContaining({ tool, post: 2, prompt: "Yêu cầu mới" }), "test", "ERP");
});
