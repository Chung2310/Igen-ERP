import type { MarketingCampaignSlotStatus } from "../interface/marketing-campaign-slot.interface.ts";
import { MarketingCampaignModel } from "../model/marketing-campaign.model.ts";
import { MarketingCampaignSlotModel } from "../model/marketing-campaign-slot.model.ts";

const READY_FOR_REVIEW_STATUSES = new Set<MarketingCampaignSlotStatus>([
  "awaiting_assets",
  "pending_approval",
  "ready_to_publish",
  "needs_attention",
  "failed",
  "skipped",
  "cancelled",
]);

export function isCampaignReviewPreparationComplete(statuses: MarketingCampaignSlotStatus[], expectedTotal: number) {
  return statuses.length === expectedTotal && statuses.every(status => READY_FOR_REVIEW_STATUSES.has(status));
}

export async function finalizeCampaignContentPreparation(campaignId: string, companyCode: string) {
  const campaign = await MarketingCampaignModel.findOne({ _id: campaignId, companyCode, status: "preparing" })
    .select("statistics.totalSlots")
    .lean();
  if (!campaign) return false;
  const slots = await MarketingCampaignSlotModel.find({ campaignId, companyCode }).select("status").lean();
  const statuses = slots.map(slot => slot.status as MarketingCampaignSlotStatus);
  if (!isCampaignReviewPreparationComplete(statuses, campaign.statistics.totalSlots)) return false;
  const result = await MarketingCampaignModel.updateOne(
    { _id: campaignId, companyCode, status: "preparing" },
    { $set: { status: "draft" } },
  );
  return result.modifiedCount > 0;
}
