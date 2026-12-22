import type { AssistantChartType } from '../../src/shared/assistant-chart';
import type { AssistantImageAspectRatio, AssistantImageTier } from '../../src/shared/assistant-image-generation';

export const campaignVideoModels = ['google/gemini-omni-1.2-flash', 'google/gemini-omni-1.1-flash'] as const;
export const campaignVideoResolutions = ['360p', '720p', '1080p', '4K'] as const;
// Only metadata goes to the estimate endpoint. Local bytes are staged on confirmation.
export type StudioReference = { kind: 'image' | 'video' | 'data'; name: string; mime: string; id?: string; dataUrl?: string; file?: File };
export type CampaignStudioPlan = { post: number; prompt?: string; refs?: StudioReference[] } & (
  | { tool: 'image' | 'infographic'; ratio: AssistantImageAspectRatio; tier: AssistantImageTier; layout?: string; instruction?: string; count?: number }
  | { tool: 'edit-image'; ratio: 'original'; mode: 'custom' | 'erase' | 'remove-background' | 'change-background' | 'enhance' }
  | { tool: 'chart'; ratio: 'original'; chartType: AssistantChartType }
  | { tool: 'ai-presenter'; ratio: '9:16' | '16:9' | '1:1'; avatar: import('../../server/modules/marketing-suite/shared/service/heygen.service').CreateAvatarVideoInput }
  | { tool: 'image-motion'; ratio: 'original'; motion: { mode: 'std' | 'pro'; modelName: string; characterOrientation: 'video' | 'image'; keepOriginalSound: boolean; videoDuration?: number } }
  | { tool: 'long-to-short'; ratio: '9:16'; clip: { videoUrl: string; name?: string; sourceLang: string; lengthOption: 'auto' | '<30s' | '30s-60s' | '60s-90s' | '90s-3m'; brandTemplateId?: string } }
  | { tool: 'video'; ratio: '9:16' | '16:9'; model: typeof campaignVideoModels[number];
      resolution: typeof campaignVideoResolutions[number]; duration: number }
);

export function studioMedium(tool: CampaignStudioPlan['tool']) {
  return tool === 'video' || tool === 'ai-presenter' || tool === 'image-motion' || tool === 'long-to-short' ? 'video' : 'image';
}

export function defaultStudioPlan(post: number, tool: 'image' | 'video' | 'infographic', ratio: '1:1' | '9:16' | '16:9'): CampaignStudioPlan {
  return tool === 'video'
    ? { post, tool, model: campaignVideoModels[0], ratio: '9:16', resolution: '720p', duration: 6 }
    : { post, tool, ratio, tier: 'nano-banana-21-1k' };
}
