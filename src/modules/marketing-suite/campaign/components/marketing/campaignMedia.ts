export const CAMPAIGN_MEDIA_EVENT = "marketing:campaign-media";
// Keep previously generated files available while these campaign tools are paused.
export const campaignMediaTools = { googleDrive: false, bulkDesign: false };

export interface CampaignMediaLaunch {
  kind: "image" | "video" | "voice" | "bulk";
  cardId?: string;
  campaignId?: string;
  prompt?: string;
  image?: string;
  autoTrigger?: boolean;
  title?: string;
  description?: string;
}

export function openCampaignMedia(launch: CampaignMediaLaunch) {
  if (launch.kind === "bulk" && !campaignMediaTools.bulkDesign) return;
  if (launch.kind === "bulk" ? !launch.campaignId && !launch.cardId : !launch.cardId) return;
  window.dispatchEvent(new CustomEvent<CampaignMediaLaunch>(CAMPAIGN_MEDIA_EVENT, { detail: launch }));
}
