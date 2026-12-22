import { hasCompleteFeatures } from "../../../service/erp-features";
import type { IAiAutoReplyConfig } from "./interface/user.interface.ts";

export type AiCarePlatform = "Facebook" | "TikTok" | "Zalo";

/** Defaults for a genuinely new social Page; existing Page settings are never replaced. */
export async function getNewPageAiCareConfig(platform: AiCarePlatform, companyCode: string): Promise<IAiAutoReplyConfig> {
  const enabled = await hasCompleteFeatures(companyCode);
  return {
    enabled,
    chatReplyEnabled: enabled,
    commentReplyEnabled: enabled && platform === "Facebook",
    autoFollowUpEnabled: enabled && (platform === "Facebook" || platform === "Zalo"),
    imageReplyEnabled: true,
    humanReplyPauseMinutes: 30,
    followUpDelayHours: 2,
    autoClassify: true,
    autoCloseDeal: true,
    autoFeedback: true,
    replyDelay: 15,
    advancedInstructions: "",
    trainingKnowledge: "",
    customerServiceScript: "",
    customerServiceScriptFileName: "",
    customerAddressStyle: "",
    followUpPrompt: "",
    businessIndustry: "general",
    scenarioDocumentId: "",
    disabledAt: null,
  };
}
