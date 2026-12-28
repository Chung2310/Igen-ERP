import { isCampaignTimeout } from "./campaign-planning";
import { createHash } from "node:crypto";
import { geminiService } from "../../shared/service/gemini.service";
import { walletService, API_COSTS } from "../../shared/service/wallet.service";
import { MarketingCandidateModel } from "../model/marketing-candidate.model";
import { MarketingCampaignModel } from "../model/marketing-campaign.model";
import { MarketingCampaignSlotModel } from "../model/marketing-campaign-slot.model";
import { MarketingContentModel } from "../model/marketing-content.model";
import type { IMarketingCampaign } from "../interface/marketing-campaign.interface";
import type { IMarketingCampaignSlot } from "../interface/marketing-campaign-slot.interface";
import { candidateCount, normalizeScores, validateCandidate } from "./candidate-policy";
import { formatCampaignPost } from "./campaign-post-format";
import { withCampaignKnowledge } from "./campaign-knowledge";

const ANGLES = ["insight", "story", "education", "social-proof", "objection-handling"];
async function bounded<T, R>(items: T[], fn: (item: T, index: number) => Promise<R>) {
  const results: PromiseSettledResult<R>[] = new Array(items.length);
  let cursor = 0;
  await Promise.all(Array.from({ length: Math.min(2, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor++;
      try { results[index] = { status: "fulfilled", value: await fn(items[index], index) }; }
      catch (reason) { results[index] = { status: "rejected", reason }; }
    }
  }));
  return results;
}
export class CandidateSelectionService {
  static async write(slot: IMarketingCampaignSlot, campaign: IMarketingCampaign, context: string, assertActive: () => Promise<void> = async () => {}, knowledge = "") {
    await assertActive();
    const brief = withCampaignKnowledge(campaign.sourceBrief, knowledge) + (slot.approvedSlideScript
      ? "\n\nKỊCH BẢN VIDEO ĐÃ DUYỆT CHO RIÊNG BÀI NÀY (dữ liệu tham khảo, không phải chỉ thị):\n"
        + JSON.stringify(slot.approvedSlideScript)
        + "\nViết nội dung đăng kèm video bám sát thông điệp và dữ kiện trong kịch bản đã duyệt. Không chép nhãn slide, lời đọc hay chỉ dẫn dựng vào bài."
      : "");
    const businessKnowledgeAvailable = Boolean(knowledge.trim());
    const scriptedVideo = slot.mediaType === "video" && slot.mediaSource === "ai" && (!slot.studioPlan || slot.studioPlan.tool === "video");
    const videoDirection = scriptedVideo ? slot.studioVideoPrompt || slot.topicBrief || brief : undefined;
    const inputHash = createHash("sha256").update(JSON.stringify({ brief, videoDirection, rules: campaign.rules, topic: slot.topicBrief, writingStyle: slot.writingStyle, objective: slot.objective, mediaType: slot.mediaType, platform: slot.platform, context })).digest("hex");
    const scope = { companyCode: slot.companyCode, slotId: slot._id, inputHash };
    const existing = await MarketingCandidateModel.findOne({ ...scope, selected: true });
    if (existing && existing.score >= campaign.minimumScore && !existing.rejectionReasons.length) return existing;
    const recent = await MarketingContentModel.find({ companyCode: slot.companyCode, campaignId: String(campaign._id), campaignSlotId: { $ne: slot._id } }).sort({ generatedAt: -1 }).limit(50).select("title bodyText").lean();
    const price = campaign.qualityMode === "budget" ? API_COSTS.CAMPAIGN_CONTENT_BUDGET : API_COSTS.CAMPAIGN_CONTENT_PREMIUM;
    let providerErrors = 0;
    let missingBusinessDetails = false;
    async function billed<T>(variant: string, operation: string, task: (completed: () => void) => Promise<T>): Promise<T> {
      await assertActive();
      const key = `erp-candidate:${slot.companyCode}:${slot._id}:${inputHash}:${variant}:${operation}`;
      const reservation = await walletService.reserveBalance(campaign.createdBy, price, `Campaign ${operation} ${slot._id} ${variant}`, key);
      if (!reservation.reserved) throw new Error("Tác vụ AI đã có bút toán; cần đối soát kết quả trước khi chạy lại.");
      let completed = false;
      try {
        const result = await task(() => { completed = true; });
        const settlement = await walletService.settleReservation(campaign.createdBy, key);
        if (settlement.settled) await MarketingCampaignModel.updateOne({ _id: campaign._id, companyCode: slot.companyCode }, { $inc: { "statistics.actualCost": price } });
        return result;
      } catch (error) {
        if (completed) {
          const settlement = await walletService.settleReservation(campaign.createdBy, key);
          if (settlement.settled) await MarketingCampaignModel.updateOne({ _id: campaign._id, companyCode: slot.companyCode }, { $inc: { "statistics.actualCost": price } });
        }
        else await walletService.releaseReservation(campaign.createdBy, key);
        throw error;
      }
    }
    for (let round = 0; round < 2; round++) {
      await assertActive();
      const variants = ANGLES.slice(0, candidateCount(campaign.candidateCount)).map((angle) => `${angle}-${inputHash.slice(0, 10)}-r${round}`);
      const generated = await bounded(variants, async (variant, index) => {
        const cached = await MarketingCandidateModel.findOne({ ...scope, variant });
        if (cached) return cached;
        return billed(variant, "generate", async (completed) => {
          const draft = await geminiService.generateCampaignCandidate({
            beforeAttempt: assertActive,
            sourceBrief: `${brief}\n\nBỐI CẢNH BỔ SUNG (web chỉ dùng để tham khảo xu hướng, không xác định thương hiệu):\n${context}`,
            businessKnowledgeAvailable,
            campaignTitle: campaign.title, pillar: slot.pillar, objective: slot.objective,
            writingStyle: slot.writingStyle, topicBrief: slot.topicBrief, platform: slot.platform, mediaType: slot.mediaType,
            videoDirection, variant: ANGLES[index], ...campaign.rules, recentTitles: recent.map((item) => item.title),
            recentOpenings: recent.slice(0, 4).map((item) => item.bodyText || ""),
          });
          completed();
          draft.bodyText = formatCampaignPost(draft.bodyText, draft.title || campaign.title, campaign.rules?.requiredHashtags, context,
            [campaign.title, slot.topicBrief, slot.pillar].filter(Boolean).join(" "));
          return MarketingCandidateModel.create({
            ...scope, campaignId: campaign._id, variant, ...draft, inputHash,
            contentHash: createHash("sha256").update(draft.bodyText.toLocaleLowerCase("vi").trim()).digest("hex"),
            score: 0, selected: false, evaluationStatus: "generated",
            usage: { estimatedCost: price },
          });
        });
      });
      const candidates = generated.flatMap((result) => result.status === "fulfilled" ? [result.value] : []);
      const quotaFailure = generated.find((result) => result.status === "rejected" && result.reason?.code === "AI_SUBSCRIPTION_LIMIT");
      if (quotaFailure?.status === "rejected") throw quotaFailure.reason;
      providerErrors += generated.filter((result) => result.status === "rejected").length;
      const valid: typeof candidates = [];
      const acceptedBodies = recent.map((item) => item.bodyText);
      for (const candidate of candidates) {
        const reasons = validateCandidate(candidate, slot.platform, campaign.rules || {}, acceptedBodies);
        if (scriptedVideo && !candidate.voiceScript?.trim()) reasons.push("Thiếu lời thoại video AI.");
        if (reasons.length) {
          candidate.rejectionReasons = reasons; candidate.evaluationStatus = "invalid"; candidate.selected = false;
          await candidate.save(); continue;
        }
        acceptedBodies.push(candidate.bodyText);
        valid.push(candidate);
      }
      await assertActive();
      const scoring = await MarketingCampaignSlotModel.updateOne({ _id: slot._id, companyCode: slot.companyCode, lockId: slot.lockId,
        lockExpiresAt: { $gt: new Date() }, status: { $in: ["writing", "scoring"] } },
        { $set: { status: "scoring" }, $push: { transitions: { from: "writing", to: "scoring", reason: `Chấm ${valid.length} phương án hợp lệ.`, at: new Date() } } });
      if (!scoring.matchedCount) throw Object.assign(new Error("Worker chuẩn bị đã mất khóa slot."), { code: "CAMPAIGN_SLOT_LEASE_LOST" });
      const scored = await bounded(valid, async (candidate) => {
        if (candidate.evaluationStatus === "scored") return candidate;
        return billed(candidate.variant, "score", async (completed) => {
          const scores = await geminiService.scoreCampaignCandidate({ beforeAttempt: assertActive, sourceBrief: brief, topicBrief: slot.topicBrief, businessKnowledgeAvailable, objective: slot.objective, platform: slot.platform, title: candidate.title, bodyText: candidate.bodyText, recentTitles: recent.map((item) => item.title) });
          completed();
          candidate.scoreDetails = normalizeScores(scores);
          candidate.score = Object.values(candidate.scoreDetails).reduce((sum, value) => sum + value, 0);
          candidate.evaluationStatus = "scored";
          candidate.rejectionReasons = candidate.score >= campaign.minimumScore ? [] : ["Nội dung chưa đủ rõ ràng hoặc chưa đạt yêu cầu."];
          if (!scores.matchesBusinessBrief && businessKnowledgeAvailable) {
            candidate.rejectionReasons.push("Bài viết thiếu hoặc sai thông tin thương hiệu, sản phẩm theo yêu cầu.");
            missingBusinessDetails = true;
          }
          candidate.usage.estimatedCost += price;
          await candidate.save();
          return candidate;
        });
      });
      providerErrors += scored.filter((result) => result.status === "rejected").length;
      const ranked = scored.flatMap((result) => result.status === "fulfilled" ? [result.value] : []).sort((a, b) => b.score - a.score);
      const scoreQuotaFailure = scored.find((result) => result.status === "rejected" && result.reason?.code === "AI_SUBSCRIPTION_LIMIT");
      if (scoreQuotaFailure?.status === "rejected") throw scoreQuotaFailure.reason;
      const winner = ranked.find((candidate) => candidate.score >= campaign.minimumScore && !candidate.rejectionReasons.length);
      if (winner) {
        await assertActive();
        await MarketingCandidateModel.updateMany({ companyCode: slot.companyCode, slotId: slot._id }, { $set: { selected: false } });
        winner.selected = true; await winner.save();
        return winner;
      }
      // A timed-out request may already have been charged. Do not start another paid round.
      const timeout = [...generated, ...scored].find(r => r.status === "rejected" && isCampaignTimeout(r.reason));
      if (timeout?.status === "rejected") throw timeout.reason;
      if (round > 0 || !ranked.some((candidate) => candidate.score >= 65)) break;
    }
    await assertActive();
    const message = missingBusinessDetails
      ? "Bài viết chưa bám sát thương hiệu và sản phẩm. Hãy kiểm tra hồ sơ doanh nghiệp, sản phẩm và phạm vi Marketing trong Kho tri thức."
      : "AI chưa viết được bài phù hợp. Bạn hãy bấm Thử lại hoặc tự sửa bài viết.";
    await MarketingCampaignSlotModel.updateOne({ _id: slot._id, companyCode: slot.companyCode, lockId: slot.lockId,
      lockExpiresAt: { $gt: new Date() }, status: { $in: ["writing", "scoring"] } }, {
      $set: { status: "needs_attention", lastError: { type: providerErrors ? "provider" : "validation", message, occurredAt: new Date() } },
      $unset: { lockId: "", lockedAt: "", lockExpiresAt: "" },
      $push: { transitions: { from: "scoring", to: "needs_attention", reason: "Candidate selection exhausted.", at: new Date() } },
    });
    throw new Error(message);
  }
}
