import { IMarketingCampaignSlot } from "../../../campaign/interface/marketing-campaign-slot.interface.ts";
import { IMarketingCampaign } from "../../../campaign/interface/marketing-campaign.interface.ts";
import { MarketingContentModel } from "../../../campaign/model/marketing-content.model.ts";
import { resolveFacebookCredentials } from "../../../campaign/service/agents/campaign-utils";
import { assertCampaignMediaReady } from "../../../campaign/service/agents/campaign-media-readiness";
import { tiktokService } from "../tiktok.service.ts";

export class QcAgentService {
  public static async verify(
    slot: IMarketingCampaignSlot,
    campaign: IMarketingCampaign,
  ): Promise<{ passed: boolean; reasons: string[] }> {
    const content = await MarketingContentModel.findOne({
      _id: slot.marketingContentId,
      companyCode: slot.companyCode,
    });
    if (!content) {
      return { passed: false, reasons: ["Không tìm thấy nội dung bài đăng."] };
    }

    const reasons: string[] = [];

    // 1. Technical Checks
    if (!content.bodyText || !content.bodyText.trim()) {
      reasons.push("Nội dung bài viết trống.");
    }

    try {
      await assertCampaignMediaReady({ campaign, slot, content });
    } catch (err: unknown) {
      if ((err as { code?: string })?.code === "AI_SUBSCRIPTION_LIMIT") throw err;
      reasons.push(
        err instanceof Error
          ? err.message
          : "Media chiến dịch chưa sẵn sàng."
      );
    }

    // 2. Integration / Credential Verification
    try {
      if (slot.platform === "Zalo") {
        const { connectedOA } = await import("../../../campaign/service/zalo-article.service");
        await connectedOA(slot.companyCode, String(slot.integrationId || ""));
      } else if (slot.platform === "TikTok") {
        await tiktokService.getCreatorInfoForIntegration({
          integrationId: slot.integrationId ? String(slot.integrationId) : undefined,
          companyCode: slot.companyCode,
          userId: campaign.createdBy,
        });
      } else {
        await resolveFacebookCredentials({
          companyCode: slot.companyCode,
          createdBy: campaign.createdBy,
          integrationId: slot.integrationId,
        });
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      reasons.push(`Lỗi kết nối kênh đăng bài: ${msg}`);
    }

    return { passed: reasons.length === 0, reasons };
  }
}
