import { MarketingCampaignModel } from "../model/marketing-campaign.model.ts";
import { MarketingCampaignSlotModel } from "../model/marketing-campaign-slot.model.ts";
import type { ReportProgress } from "./campaign-planning";
import { isCampaignReviewPreparationComplete, finalizeCampaignContentPreparation } from "./campaign-review-state.service";
import { scanAndEnqueueDueSlots } from "./campaign-scheduler.service.ts";

export { isCampaignReviewPreparationComplete } from "./campaign-review-state.service";

export async function prepareCampaignContentForReview(input: {
  campaignId: string;
  companyCode: string;
  slotIds: string[];
  report?: ReportProgress;
}) {
  let enqueued = 0;
  let deferred = 0;
  let lastProgressAt = 0;

  for (;;) {
    const campaign = await MarketingCampaignModel.findOne({ _id: input.campaignId, companyCode: input.companyCode })
      .select("status")
      .lean();
    if (!campaign) throw new Error("Chiến dịch không còn tồn tại trong lúc chuẩn bị nội dung.");
    if (campaign.status !== "preparing") return { enqueued, deferred, campaignStatus: campaign.status };

    const slots = await MarketingCampaignSlotModel.find({
      _id: { $in: input.slotIds },
      campaignId: input.campaignId,
      companyCode: input.companyCode,
    }).select("status").lean();
    const statuses = slots.map(slot => slot.status);
    const finished = statuses.filter(status => isCampaignReviewPreparationComplete([status], 1)).length;

    if (isCampaignReviewPreparationComplete(statuses, input.slotIds.length)) {
      await finalizeCampaignContentPreparation(input.campaignId, input.companyCode);
      return { enqueued, deferred: 0, campaignStatus: "draft" as const };
    }

    const batch = await scanAndEnqueueDueSlots({ campaignId: input.campaignId, limit: Math.min(input.slotIds.length, 100) });
    enqueued += batch.enqueued;
    deferred = batch.deferred;

    if (input.report && Date.now() - lastProgressAt >= 4_000) {
      lastProgressAt = Date.now();
      await input.report(`Đang tạo và kiểm tra nội dung: ${finished}/${input.slotIds.length} bài đã xong.`);
    }
    await new Promise(resolve => setTimeout(resolve, 1_500));
  }
}
