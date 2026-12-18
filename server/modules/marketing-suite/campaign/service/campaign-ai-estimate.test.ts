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

it("rejects mismatched, incompatible and non-AI selections", () => {
  expect(() => estimateCampaignAi({ ...plan, aiMediaTypes: ["video"] })).toThrow("từng bài");
  expect(() => estimateCampaignAi({ ...plan, aiMediaTypes: ["video", "image", "image"] })).toThrow("TikTok");
  expect(() => estimateCampaignAi({ ...plan, imageMode: "order" })).toThrow("media AI");
  expect(() => estimateCampaignAi({ ...plan, campaignType: "single" })).toThrow("media AI");
});
