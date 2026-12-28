import { secondsPerPart, maxVideoParts } from "./campaign-video-script";
import { studioMedium, type CampaignStudioPlan } from "../../../../../shared/marketing-suite/campaign-studio";
import { assistantImageTierDetails } from "../../../../../src/shared/assistant-image-generation";
import { buildCampaignSchedule } from "./marketing-campaign-schedule.service";
import { STRATEGY_BATCH_SIZE } from "./campaign-planning";
import { ERP_LLM_MODEL } from "../../../../../shared/llm-model";
import { GEMINI_OMNI_VIDEO_MODEL } from "../../../../service/openrouter-video-api";
import { getAiCreditCost, normalizeAiCreditAmount } from "../../shared/service/ai-credit-pricing";

export type CampaignAiEstimateInput = Omit<Parameters<typeof buildCampaignSchedule>[0], "generationLeadMinutes" | "verificationLeadMinutes" | "timezone"> & {
  timezone?: string; generationLeadMinutes?: number; verificationLeadMinutes?: number;
  campaignType?: string;
  aiMediaTypes?: ("image" | "video")[];
  renderVideos?: { posts: number[] }[];
  initialVideoUrl?: string;
  postMedia?: { post: number }[];
  studioFilePosts?: number[];
  studioPlans?: import("../../../../../shared/marketing-suite/campaign-studio").CampaignStudioPlan[];
  studioPrompts?: { post: number; image?: string; video?: string }[];
  initialMediaUrls?: string[];
  candidateCount?: number; imageMode?: string; mediaPolicy?: string; captionMode?: string;
};
/** No provider calls: compute the plan before any AI usage is reserved. */
export async function presenterDurations(plans: CampaignStudioPlan[] = [], userId: string) {
  const seconds = new Map<number, number>();
  for (const plan of plans) {
    if (plan.tool !== "ai-presenter") continue;
    const { heygenService } = await import("../../shared/service/heygen.service");
    seconds.set(plan.post, await heygenService.estimateVideoDurationSeconds(userId, plan.avatar));
  }
  return seconds;
}

function planCredits(plan: CampaignStudioPlan, seconds?: number) {
  switch (plan.tool) {
    case "video": return getAiCreditCost("video", plan.model, { resolution: plan.resolution, durationSeconds: plan.duration ?? secondsPerPart });
    case "ai-presenter": return getAiCreditCost("video", "heygen", { durationSeconds: seconds });
    case "image-motion": return getAiCreditCost("video", plan.motion.modelName);
    case "long-to-short": return getAiCreditCost("video", "opusclip");
    case "chart": return getAiCreditCost("text", ERP_LLM_MODEL);
    case "edit-image": return 1;
    default: {
      const model = plan.tier === "nano-banana-pro-2k" ? "google/gemini-3-pro-image" : "google/gemini-nano-banana-2.1";
      return (plan.count ?? 1) * getAiCreditCost("image", model, { resolution: assistantImageTierDetails[plan.tier].resolution });
    }
  }
}

export function estimateCampaignAi(input: CampaignAiEstimateInput, durations = new Map<number, number>()) {
  const slots = buildCampaignSchedule({ ...input, timezone: input.timezone || "Asia/Ho_Chi_Minh",
    generationLeadMinutes: input.generationLeadMinutes ?? 60, verificationLeadMinutes: input.verificationLeadMinutes ?? 15 });
  const candidates = Math.min(5, Math.max(2, input.candidateCount ?? 3));
  const batches = Math.ceil(slots.length / STRATEGY_BATCH_SIZE);
  const planningCalls = input.campaignType === "single" && slots.length === 1 ? 1 : 2 + batches;
  const researchCalls = slots.length;
  const verificationCalls = 0; // Readiness checks do not call an AI model.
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
    if ((input.campaignType === "single" && (slots.length !== 1 || input.platforms.length !== 1)) || input.imageMode !== "ai" ||
        input.initialVideoUrl || input.postMedia?.some(item => !supplied.has(item.post)) || input.initialMediaUrls?.length) {
      throw new Error("Kiểm tra media AI và các bài đã gắn tệp theo lịch.");
    }
    for (const video of input.renderVideos || []) {
      for (const post of video.posts) {
        if (!supplied.has(post) || types[post - 1] !== "video") throw new Error("Kiểm tra bài đã gán cho Dựng video.");
      }
    }
    if (types.length !== slots.length) throw new Error("Hãy chọn ảnh hoặc video cho từng bài trong lịch.");
    slots.forEach((slot, index) => {
      const type = types[index];
      if (type !== "image" && type !== "video") throw new Error("Loại media AI không hợp lệ.");
      if (slot.platform === "Zalo" && type !== "image") throw new Error(`Bài ${index + 1} trên Zalo OA cần ảnh bìa.`);
      if (slot.platform === "TikTok" && type !== "video") throw new Error(`Bài ${index + 1} trên TikTok chỉ nhận video.`);
    });
  }
  const plans = new Map(input.studioPlans?.map(plan => [plan.post, plan]));
  if (input.studioPlans) {
    if (!types || !plans.size || plans.size !== input.studioPlans.length ||
        (input.campaignType !== "campaign" && !(input.campaignType === "single" && input.studioPlans.length === 1))) {
      throw new Error("Kiểm tra cấu hình AI Studio của chiến dịch.");
    }
    for (const [post, plan] of plans) {
      if (supplied.has(post) || !Number.isInteger(post) || types[post - 1] !== studioMedium(plan.tool)) {
        throw new Error("Bài " + post + " đã gắn media hoặc sai loại cấu hình AI.");
      }
      if (plan.tool === "video" && ((plan.refs?.filter(ref => ref.kind === "image").length ?? 0) > 6 ||
        (plan.refs?.filter(ref => ref.kind === "video").length ?? 0) > ((plan.duration ?? 0) > 10 ? 1 : 3))) {
        throw new Error("Quá nhiều tệp tham chiếu cho bài " + post);
      }
      if (slots[post - 1].platform === "TikTok" && plan.tool !== "image-motion" && plan.ratio !== "9:16") throw new Error("TikTok cần video dọc 9:16.");
    }
  }
  const needsMedia = (platform: string) => input.mediaPolicy !== "text" || platform !== "Facebook";
  const generated = types?.filter((_, index) => !supplied.has(index + 1) &&
    (input.studioPlans ? plans.has(index + 1) : needsMedia(slots[index].platform)));
  const videoCalls = generated?.filter(type => type === "video").length ?? 0;
  const imageCalls = generated ? generated.length - videoCalls + (input.studioPlans ?? []).reduce((extra, plan) => extra + (plan.tool === "image" || plan.tool === "infographic" ? (plan.count ?? 1) - 1 : 0), 0) : input.imageMode === "ai" && input.mediaPolicy !== "video"
    ? slots.filter((slot) => slot.platform !== "TikTok" && needsMedia(slot.platform)).length : 0;
  const captionCalls = input.captionMode && input.captionMode !== "none"
    ? (types ? types.filter(type => type === "video").length : slots.length) * (input.captionMode === "combined" ? 2 : 1) : 0;
  const estimatedCalls = planningCalls + researchCalls + verificationCalls + candidateCalls + imageCalls + videoCalls + captionCalls;
  const studioCredits = input.studioPlans?.map(plan => ({
    post: plan.post, credits: normalizeAiCreditAmount(planCredits(plan, durations.get(plan.post))),
  }));
  const mediaCredits = !imageCalls && !videoCalls ? 0 : normalizeAiCreditAmount(studioCredits
    ? studioCredits.reduce((sum, item) => sum + item.credits, 0)
    : imageCalls * getAiCreditCost("image", "google/gemini-nano-banana-2.1", { resolution: "1K" })
      + videoCalls * getAiCreditCost("video", GEMINI_OMNI_VIDEO_MODEL, { resolution: "720p", durationSeconds: secondsPerPart }));
  const estimatedCredits = normalizeAiCreditAmount(
    (estimatedCalls - imageCalls - videoCalls) * getAiCreditCost("text", ERP_LLM_MODEL) + mediaCredits
  );
  const scripted = input.studioPlans?.filter(plan => plan.tool === "video");
  const extraCalls = (scripted?.length ?? videoCalls) * (maxVideoParts - 1);
  const videoExtensionCredits = scripted
    ? scripted.reduce((sum, plan) => sum + (maxVideoParts - 1) * planCredits({ ...plan, duration: secondsPerPart }), 0)
    : extraCalls * getAiCreditCost("video", GEMINI_OMNI_VIDEO_MODEL, { resolution: "720p", durationSeconds: secondsPerPart });
  return { videoExtensionCredits, studioCredits, mediaCredits, totalSlots: slots.length, planningCalls, researchCalls, verificationCalls, candidateCalls, imageCalls, videoCalls, captionCalls, estimatedCredits,
    estimatedCalls, maximumCalls: estimatedCalls + extraCalls + candidateCalls + (slots.length > 1 ? batches : 0) };
}
