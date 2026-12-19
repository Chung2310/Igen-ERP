import { expect, it } from "vitest";
import { estimateCampaignAi, type CampaignAiEstimateInput } from "./campaign-ai-estimate";

const plan: CampaignAiEstimateInput = {
  startDate: "2030-04-01", endDate: "2030-04-02", postsPerDay: 1, postingTimes: ["09:00"],
  customSchedule: { "2030-04-02": ["10:00", "15:00"] },
  platforms: ["Facebook", "TikTok"], campaignType: "campaign", imageMode: "ai",
  aiMediaTypes: ["video", "video", "image"],
};

it("counts each selected medium once in custom schedule order", () => {
  expect(estimateCampaignAi(plan)).toMatchObject({ videoCalls: 2, imageCalls: 1, estimatedCalls: 30, maximumCalls: 48 });
  expect(estimateCampaignAi({ ...plan, captionMode: "combined" }).captionCalls).toBe(4);
  expect(estimateCampaignAi({ ...plan, aiMediaTypes: undefined })).toMatchObject({ videoCalls: 0, imageCalls: 2 });
});

it("skips generation for attached Studio files but still counts video captions", () => {
  expect(estimateCampaignAi({ ...plan, studioFilePosts: [2, 3], captionMode: "combined" }))
    .toMatchObject({ videoCalls: 1, imageCalls: 0, captionCalls: 4 });
  expect(() => estimateCampaignAi({ ...plan, studioFilePosts: [4] })).toThrow(/ngoài lịch/);
  expect(() => estimateCampaignAi({ ...plan, postMedia: [{ post: 2 }] })).toThrow(/media AI/);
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
