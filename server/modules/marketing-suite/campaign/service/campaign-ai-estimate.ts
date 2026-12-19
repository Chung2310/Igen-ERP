import { buildCampaignSchedule } from "./marketing-campaign-schedule.service";

export type CampaignAiEstimateInput = Omit<Parameters<typeof buildCampaignSchedule>[0], "generationLeadMinutes" | "verificationLeadMinutes" | "timezone"> & {
  timezone?: string; generationLeadMinutes?: number; verificationLeadMinutes?: number;
  campaignType?: string;
  aiMediaTypes?: ("image" | "video")[];
  renderVideos?: unknown[];
  initialVideoUrl?: string;
  postMedia?: { post: number }[];
  studioFilePosts?: number[];
  studioPrompts?: { post: number; image?: string; video?: string }[];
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
  for (const { post, image, video } of input.studioPrompts || []) {
    const slot = slots[post - 1];
    if (!slot) throw new Error("Prompt AI nằm ngoài lịch đăng.");
    if (slot.platform === "TikTok" && image) throw new Error("TikTok chỉ nhận prompt video.");
    if (slot.platform === "Zalo" && video) throw new Error("Zalo OA chỉ nhận prompt ảnh.");
  }
  const types = input.aiMediaTypes;
  const supplied = new Set(input.studioFilePosts || []);
  if (supplied.size && (!types || [...supplied].some(post => !Number.isInteger(post) || post < 1 || post > slots.length))) {
    throw new Error("Bài gắn tệp Studio nằm ngoài lịch.");
  }
  if (types) {
    if ((input.campaignType === "single" && (slots.length !== 1 || input.platforms.length !== 1)) || input.imageMode !== "ai" || input.renderVideos?.length ||
        input.initialVideoUrl || input.postMedia?.some(item => !supplied.has(item.post)) || input.initialMediaUrls?.length) {
      throw new Error("Chọn media AI cho từng bài theo lịch, không kèm tệp hoặc yêu cầu dựng.");
    }
    if (types.length !== slots.length) throw new Error("Hãy chọn ảnh hoặc video cho từng bài trong lịch.");
    slots.forEach((slot, index) => {
      const type = types[index];
      if (type !== "image" && type !== "video") throw new Error("Loại media AI không hợp lệ.");
      if (slot.platform === "Zalo" && type !== "image") throw new Error(`Bài ${index + 1} trên Zalo OA cần ảnh bìa.`);
      if (slot.platform === "TikTok" && type !== "video") throw new Error(`Bài ${index + 1} trên TikTok chỉ nhận video.`);
    });
  }
  const generated = types?.filter((_, index) => !supplied.has(index + 1));
  const videoCalls = generated?.filter(type => type === "video").length ?? 0;
  const imageCalls = generated ? generated.length - videoCalls : input.imageMode === "ai" && input.mediaPolicy !== "video"
    ? slots.filter((slot) => slot.platform !== "TikTok").length : 0;
  const captionCalls = input.captionMode && input.captionMode !== "none"
    ? (types ? types.filter(type => type === "video").length : slots.length) * (input.captionMode === "combined" ? 2 : 1) : 0;
  const estimatedCalls = planningCalls + researchCalls + verificationCalls + candidateCalls + imageCalls + videoCalls + captionCalls;
  return { totalSlots: slots.length, planningCalls, researchCalls, verificationCalls, candidateCalls, imageCalls, videoCalls, captionCalls,
    estimatedCalls, maximumCalls: estimatedCalls + candidateCalls };
}
