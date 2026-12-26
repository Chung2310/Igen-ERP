import { expect, it } from "vitest";
import { estimateCampaignAi, type CampaignAiEstimateInput } from "./campaign-ai-estimate";

const plan: CampaignAiEstimateInput = {
  startDate: "2030-04-01", endDate: "2030-04-02", postsPerDay: 1, postingTimes: ["09:00"],
  customSchedule: { "2030-04-02": ["10:00", "15:00"] },
  platforms: ["Facebook", "TikTok"], campaignType: "campaign", imageMode: "ai",
  aiMediaTypes: ["video", "video", "image"],
};

it("skips media costs for text-only Facebook posts while retaining TikTok video", () => {
  expect(estimateCampaignAi({ ...plan, mediaPolicy: "text" })).toMatchObject({ videoCalls: 1, imageCalls: 0 });
  expect(estimateCampaignAi({ ...plan, mediaPolicy: "text", platforms: ["Facebook"], aiMediaTypes: undefined }))
    .toMatchObject({ imageCalls: 0, videoCalls: 0, mediaCredits: 0 });
});

it("counts each selected medium once in custom schedule order", () => {
  expect(estimateCampaignAi(plan)).toMatchObject({ videoCalls: 2, imageCalls: 1, verificationCalls: 0, estimatedCalls: 27, estimatedCredits: 28, maximumCalls: 60 });
  expect(estimateCampaignAi({ ...plan, captionMode: "combined" }).captionCalls).toBe(4);
  expect(estimateCampaignAi({ ...plan, aiMediaTypes: undefined })).toMatchObject({ videoCalls: 0, imageCalls: 2 });
});

it("budgets one strategy call per batch plus fixed planning calls", () => {
  expect(estimateCampaignAi({ ...plan, aiMediaTypes: undefined, customSchedule: undefined, endDate: "2030-04-21" }))
    .toMatchObject({ totalSlots: 21, planningCalls: 5 });
});

it("skips generation for attached Studio files but still counts video captions", () => {
  expect(estimateCampaignAi({ ...plan, studioFilePosts: [1, 2, 3] })).toMatchObject({ mediaCredits: 0, estimatedCredits: 24 });
  expect(estimateCampaignAi({ ...plan, aiMediaTypes: undefined, imageMode: "order" })).toMatchObject({ mediaCredits: 0, estimatedCredits: 24 });
  expect(estimateCampaignAi({ ...plan, studioFilePosts: [2, 3], captionMode: "combined" }))
    .toMatchObject({ videoCalls: 1, imageCalls: 0, captionCalls: 4, estimatedCredits: 29 });
  expect(() => estimateCampaignAi({ ...plan, studioFilePosts: [4] })).toThrow(/ngoài lịch/);
  expect(() => estimateCampaignAi({ ...plan, postMedia: [{ post: 2 }] })).toThrow(/media AI/);
});

it("quotes a saved single-post image configuration", () => {
  expect(estimateCampaignAi({ ...plan, endDate: plan.startDate, customSchedule: undefined,
    campaignType: "single", platforms: ["Facebook"], aiMediaTypes: ["image"],
    studioPlans: [{ post: 1, tool: "image", ratio: "16:9", count: 2, tier: "nano-banana-pro-2k" }],
  })).toMatchObject({ planningCalls: 1, imageCalls: 2, mediaCredits: 10, studioCredits: [{ post: 1, credits: 10 }] });
});

it("quotes a single scripted video plus the possible extensions separately", () => {
  expect(estimateCampaignAi({ ...plan, endDate: plan.startDate, customSchedule: undefined,
    campaignType: "single", platforms: ["Facebook"], aiMediaTypes: ["video"],
    studioPlans: [{ post: 1, tool: "video", ratio: "9:16", resolution: "1080p", model: "google/gemini-omni-1.2-flash" }],
  })).toMatchObject({ videoCalls: 1, mediaCredits: 45, videoExtensionCredits: 315 });
});

it("counts one Studio video for a single TikTok post", () => {
  expect(estimateCampaignAi({ ...plan, endDate: plan.startDate, customSchedule: undefined,
    campaignType: "single", platforms: ["TikTok"], aiMediaTypes: ["video"] })).toMatchObject({ imageCalls: 0, videoCalls: 1 });
});

it("rejects mismatched, incompatible and non-AI selections", () => {
  expect(() => estimateCampaignAi({ ...plan, aiMediaTypes: ["video"] })).toThrow("từng bài");
  expect(() => estimateCampaignAi({ ...plan, aiMediaTypes: ["video", "image", "image"] })).toThrow("TikTok");
  expect(() => estimateCampaignAi({ ...plan, imageMode: "order" })).toThrow("media AI");
  expect(() => estimateCampaignAi({ ...plan, campaignType: "single" })).toThrow("media AI");
});

it("validates prompt targets before planning without counting extra generation calls", () => {
  expect(estimateCampaignAi({ ...plan, studioPrompts: [{ post: 2, video: "Clip" }] })).toEqual(estimateCampaignAi(plan));
  expect(() => estimateCampaignAi({ ...plan, studioPrompts: [{ post: 4, video: "Clip" }] })).toThrow("ngoài lịch");
  expect(() => estimateCampaignAi({ ...plan, studioPrompts: [{ post: 2, image: "Ảnh" }] })).toThrow("TikTok");
});

it("excludes uploaded files and iGenCut posts from automatic generation", () => {
  const input = { ...plan, studioFilePosts:[1,2], postMedia:[{post:1}], renderVideos:[{posts:[2]}] };
  expect(estimateCampaignAi(input)).toMatchObject({videoCalls:0,imageCalls:1});
  expect(() => estimateCampaignAi({...input,studioFilePosts:[1]})).toThrow(/Dựng video/);
});

it("prices explicit Studio settings only and rejects conflicts with supplied media", () => {
  const studioPlans = [
    { post: 2, tool: "video" as const, ratio: "9:16" as const, duration: 10, resolution: "1080p" as const, model: "google/gemini-omni-1.2-flash" as const },
    { post: 3, tool: "infographic" as const, ratio: "1:1" as const, tier: "nano-banana-pro-2k" as const },
  ];
  expect(estimateCampaignAi({ ...plan, studioPlans })).toMatchObject({
    videoCalls: 1, imageCalls: 1, mediaCredits: 35, estimatedCalls: 26, estimatedCredits: 59,
  });
  expect(() => estimateCampaignAi({ ...plan, studioPlans, studioFilePosts: [3] })).toThrow(/đã gắn/);
  expect(() => estimateCampaignAi({ ...plan, studioPlans: [studioPlans[0], studioPlans[0]] })).toThrow();
  expect(() => estimateCampaignAi({ ...plan, studioPlans: [{ ...studioPlans[0], post: 3 }] })).toThrow();
});

it("quotes presenter duration and multiple images per post", () => {
  const result = estimateCampaignAi({ ...plan, studioPlans: [
    { post: 2, tool: "ai-presenter", ratio: "9:16", avatar: { avatarId: "test", inputText: "Test", aspectRatio: "9:16" } },
    { post: 3, tool: "image", tier: "nano-banana-pro-2k", ratio: "4:3", count: 3 },
  ] }, new Map([[2, 10]]));
  expect(result).toMatchObject({ imageCalls: 3, videoCalls: 1, mediaCredits: 25.4,
    studioCredits: [{ post: 2, credits: 10.4 }, { post: 3, credits: 15 }] });
});
