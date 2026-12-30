import { hasAdvancedFeatures } from "../../../../../service/erp-features";
import { SocialIntegrationModel } from "../../../shared/model/social-integration.model.ts";
import type { ChatOrderFlow, ChatOrderFlowInput } from "./core/types";
import { PageChatFlowModel } from "../../model/page-chat-flow.model";
import { readChatLeadProfile } from "../read-lead-intake-profiles";
import { pageIntakeFlow } from "./flows/page-intake";
import { bakeryDefaultFlow } from "./flows/bakery-default/index";

// The conversation always collects Lead data. A transactional adapter can additionally
// validate a catalogue or execute a confirmed order, but never replaces intake.
function usesLegacyCheckout(companyCode: string) {
  return Boolean(companyCode.trim()) && (process.env.MARKETING_BAKERY_COMPANY_CODES || "")
    .split(",").some(code => code.trim().toUpperCase() === companyCode.trim().toUpperCase());
}

export const chatOrderFlowRegistry = {
  async resolveForCompanyPage(companyCode: string, pageId: string, platform: "facebook" | "zalo" | "tiktok" = "facebook") {
    const intakeProfile = await readChatLeadProfile(companyCode, platform, pageId);
    if (!intakeProfile) return undefined;
    return {
      ...pageIntakeFlow,
      process: (input: ChatOrderFlowInput) => {
        if (input.companyCode !== companyCode || input.pageId !== pageId || (input.platform || "facebook") !== platform) {
          throw new Error("Lead intake scope mismatch");
        }
        return pageIntakeFlow.process({ ...input, intakeProfile });
      },
    };
  },

  async checkoutForPage(companyCode: string, pageId: string): Promise<ChatOrderFlow | undefined> {
    const configured = await PageChatFlowModel.findOne({ companyCode, pageId, status: "active",
      $or: [{ platform: "facebook" }, { platform: { $exists: false } }] }).select("flowKey").lean();
    return (configured ? configured.flowKey === "bakery-default" : usesLegacyCheckout(companyCode))
      ? bakeryDefaultFlow : undefined;
  },

  async resolveForPage(pageId: string) {
    const integration = await SocialIntegrationModel.findOne({ platform: "Facebook", username: pageId })
      .select("companyCode")
      .lean();
    if (!integration?.companyCode || !await hasAdvancedFeatures(integration.companyCode)) return undefined;
    return await this.checkoutForPage(integration.companyCode, pageId)
      ?? this.resolveForCompanyPage(integration.companyCode, pageId);
  },
};
