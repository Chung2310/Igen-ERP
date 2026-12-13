import type { IAiAutoReplyConfig } from "./interface/user.interface.ts";

export type AiCarePlatform = "Facebook" | "TikTok" | "Zalo";

/** Defaults for a genuinely new social Page; existing Page settings are never replaced. */
export function getNewPageAiCareConfig(platform: AiCarePlatform): IAiAutoReplyConfig {
  return {
    enabled: true,
    chatReplyEnabled: true,
    commentReplyEnabled: platform === "Facebook",
    autoFollowUpEnabled: platform === "Facebook" || platform === "Zalo",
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
