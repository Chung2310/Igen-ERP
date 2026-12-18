import { buildCampaignSchedule } from "./marketing-campaign-schedule.service";

export type CampaignAiEstimateInput = Omit<Parameters<typeof buildCampaignSchedule>[0], "generationLeadMinutes" | "verificationLeadMinutes" | "timezone"> & {
  timezone?: string; generationLeadMinutes?: number; verificationLeadMinutes?: number;
  campaignType?: string;
  aiMediaTypes?: ("image" | "video")[];
  renderVideos?: unknown[];
  initialVideoUrl?: string;
  postMedia?: unknown[];
  initialMediaUrls?: string[];
  candidateCount?: number; imageMode?: string; mediaPolicy?: string; captionMode?: string;
};
/** No provider calls: compute the plan before any AI usage is reserved. */
export function estimateCampaignAi(input: CampaignAiEstimateInput) {
  const slots = buildCampaignSchedule({ ...input, timezone: input.timezone || "Asia/Ho_Chi_Minh",
    generationLeadMinutes: input.generationLeadMinutes ?? 60, verificationLeadMinutes: input.verificationLeadMinutes ?? 15 });
  const candidates = Math.min(5, Math.max(2, input.candidateCount ?? 3));
  const planningCalls = 3; // Research, strategy, content matrix.
  const researchCalls = slots.length;
  const verificationCalls = slots.length;
  const candidateCalls = slots.length * candidates * 2; // Generate and score each candidate.
  const types = input.aiMediaTypes;
  if (types) {
    if (input.campaignType !== "campaign" || input.imageMode !== "ai" || input.renderVideos?.length ||
        input.initialVideoUrl || input.postMedia?.length || input.initialMediaUrls?.length) {
      throw new Error("Chỉ chọn loại media AI cho chiến dịch nhiều bài không kèm tệp hoặc yêu cầu dựng.");
    }
    if (types.length !== slots.length) throw new Error("Hãy chọn ảnh hoặc video cho từng bài trong lịch.");
    slots.forEach((slot, index) => {
      const type = types[index];
      if (type !== "image" && type !== "video") throw new Error("Loại media AI không hợp lệ.");
      if (slot.platform === "TikTok" && type !== "video") throw new Error(`Bài ${index + 1} trên TikTok chỉ nhận video.`);
    });
  }
  const videoCalls = types?.filter(type => type === "video").length ?? 0;
  const imageCalls = types ? types.length - videoCalls : input.imageMode === "ai" && input.mediaPolicy !== "video"
    ? slots.filter((slot) => slot.platform === "Facebook").length : 0;
  const captionCalls = input.captionMode && input.captionMode !== "none"
    ? (types ? videoCalls : slots.length) * (input.captionMode === "combined" ? 2 : 1) : 0;
  const estimatedCalls = planningCalls + researchCalls + verificationCalls + candidateCalls + imageCalls + videoCalls + captionCalls;
  return { totalSlots: slots.length, planningCalls, researchCalls, verificationCalls, candidateCalls, imageCalls, videoCalls, captionCalls,
    estimatedCalls, maximumCalls: estimatedCalls + candidateCalls };
}
