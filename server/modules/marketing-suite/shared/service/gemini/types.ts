import type { OpenRouterChatParams } from "../openrouter.service.ts";

export type ChatIntent = "small_talk" | "company_faq" | "product_pricing_policy" | "out_of_scope";

export type NormalizedImageRegion = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export interface GenerateTextConfig {
  keyScope?: OpenRouterChatParams["keyScope"];
  systemInstruction?: string;
  temperature?: number;
  responseMimeType?: string;
  responseSchema?: Record<string, unknown>;
  images?: string[];
  maxRetries?: number;
  timeoutMs?: number;
  timeoutPerModel?: boolean;
  deadlineAt?: number;
  fallbackModel?: string;
  allowImageFallback?: boolean;
  fallbackOnForbidden?: boolean;
  beforeAttempt?: OpenRouterChatParams["beforeAttempt"];
  fallbackMaxRetries?: number;
  fallbackTimeoutMs?: number;
  maxTokens?: number;
  reasoning?: OpenRouterChatParams["reasoning"];
  operation?: string;
  provider?: "openrouter";
}

export interface ChatRagContext {
  leadIntake?: import("../../../message/service/chat-ordering/core/types").LeadIntakeContext;
  imageObservation?: import("../../../message/service/chat-image-context").ChatImageObservation;
  imageDescription?: string;
  visualInput?: import("../../../message/service/chat-visual-context").ChatVisualInput;
  visualContext?: import("../../../message/service/chat-visual-context").ChatVisualResult;
  replyDeadlineAt?: number;
  pricingContextText?: string;
  contextText?: string;
  companyCode?: string;
  matches?: number;
  bestScore?: number;
  productCandidateNames?: string[];
  shouldAskProductConfirmation?: boolean;
  scenarioContextText?: string;
}

export interface SourceBriefExtraction {
  userRequest: string;
  attachedDocumentName: string;
  attachedDocumentExcerpt: string;
  normalizedBrief: string;
}

export interface FaithFulVisualGuardrailInput {
  sourceBrief?: string;
  title?: string;
  summary?: string;
  suggestedContent?: string;
  outline?: string;
  bodyText?: string;
  channels?: string[];
  selectedPillars?: string[];
}
