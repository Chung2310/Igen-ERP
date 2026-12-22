import type { CampaignStudioPlan } from "../../../../../shared/marketing-suite/campaign-studio";
import { billAiCall } from "../../shared/service/ai-subscription.service";
import { API_COSTS, walletService } from "../../shared/service/wallet.service";
import { readReferences } from "./campaign-studio-references";

type Video = Extract<CampaignStudioPlan, { tool: "ai-presenter" | "image-motion" | "long-to-short" }>;
export async function submitVideo(plan: Video, userId: string, companyCode: string) {
  if (plan.tool === "ai-presenter") {
    const { heygenService } = await import("../../shared/service/heygen.service");
    const durationSeconds = await heygenService.estimateVideoDurationSeconds(userId, plan.avatar);
    const job = await billAiCall("video", "heygen:" + (plan.avatar.engineType || "avatar"),
      () => heygenService.createAvatarVideo(userId, plan.avatar), { durationSeconds });
    return job.videoId;
  }
  const cost = plan.tool === "image-motion" ? API_COSTS.KLING_VIDEO : API_COSTS.OPUSCLIP;
  await walletService.checkBalance(userId, cost);
  if (plan.tool === "image-motion") {
    const { klingService } = await import("../../shared/service/kling.service");
    const [image, video] = await readReferences(plan, userId, companyCode);
    const job = await billAiCall("video", plan.motion.modelName + ":" + plan.motion.mode, () =>
      klingService.createMotionControlTask({ ...plan.motion, prompt: plan.prompt, imageUrl: image.dataUrl, videoUrl: video.dataUrl }));
    return job.taskId;
  }
  const { opusclipService } = await import("../../shared/service/opusclip.service");
  const job = await billAiCall("video", "opusclip", () => opusclipService.createProject(plan.clip));
  if (!job.id && !job.projectId) throw new Error("Không nhận được mã dự án cắt video.");
  return String(job.id || job.projectId);
}

export async function checkVideo(plan: Video, userId: string, id: string): Promise<{ status: string; url?: string; error?: string }> {
  if (plan.tool === "ai-presenter") {
    const { heygenService } = await import("../../shared/service/heygen.service");
    const job = await heygenService.getVideoStatus(userId, id, plan.avatar);
    return { status: job.videoUrl ? "completed" : String(job.jobStatus).toLowerCase(), url: job.videoUrl, error: job.error && String(job.error) };
  }
  if (plan.tool === "image-motion") {
    const { klingService } = await import("../../shared/service/kling.service");
    return klingService.getMotionControlTaskStatus(id);
  }
  const { opusclipService } = await import("../../shared/service/opusclip.service");
  const project = await opusclipService.getProjectDetail(id);
  const stage = project.stage || project.status;
  if (stage !== "COMPLETE") return { status: ["FAILED", "STALLED"].includes(stage) ? "failed" : "processing" };
  type Clip = { uriForExport?: string; videoUrl?: string; viralScore?: number; viralityScore?: number };
  const clips: Clip[] = (await opusclipService.getClips(id)).list ?? [];
  const score = (clip: Clip) => Number(clip.viralityScore ?? clip.viralScore ?? 0);
  const best = clips.filter(clip => clip.uriForExport || clip.videoUrl).sort((a,b) => score(b) - score(a))[0];
  return { status: "completed", url: best?.uriForExport || best?.videoUrl };
}

export async function processImage(plan: Extract<CampaignStudioPlan, { tool: "chart" | "edit-image" }>, userId: string, companyCode: string) {
  const [source] = await readReferences(plan, userId, companyCode);
  if (plan.tool === "edit-image") {
    const { editStudioImage } = await import("../../../../assistant/studio-image-edit");
    return (await editStudioImage({ sourceImage: source.dataUrl, mode: plan.mode, prompt: plan.prompt! })).image;
  }
  const { createStudioChart, resolveStudioChartPrompt } = await import("../../../../assistant/studio-charts");
  const { createAssistantChartSvg } = await import("../../../../../src/components/common/assistant-studio-chart-png");
  const { default: sharp } = await import("sharp");
  const chart = await createStudioChart({ buffer: source.buffer, fileName: source.name, prompt: resolveStudioChartPrompt(plan.prompt),
    chartType: plan.chartType, userId, companyCode });
  const png = await sharp(Buffer.from(createAssistantChartSvg(chart))).png().toBuffer();
  return { url: "data:image/png;base64," + png.toString("base64") };
}
