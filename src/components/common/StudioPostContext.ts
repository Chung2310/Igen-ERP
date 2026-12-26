import type { CampaignStudioPlan, StudioReference } from '../../../shared/marketing-suite/campaign-studio';
import { createContext, useContext, useEffect } from 'react';

export type StudioPostResult = { kind: 'image' | 'video'; url: string };

export const StudioPostContext = createContext<{
  batch?: {
    post: number;
    current?: CampaignStudioPlan;
    source?: StudioReference;
    onDraft?: (plan: CampaignStudioPlan) => void;
    save: (plan: CampaignStudioPlan) => void;
  };
  plan?: CampaignStudioPlan;
  imagePrompt?: string;
  prompt: string;
  videoPrompt?: string;
  vertical: boolean;
  select: (result: StudioPostResult) => void;
} | null>(null);

export function useStudioBatch() {
  return useContext(StudioPostContext)?.batch;
}

export function studioReference(kind: 'image' | 'video', name: string, dataUrl: string): StudioReference {
  return { kind, name: name || kind, dataUrl, mime: dataUrl.slice(5, dataUrl.indexOf(';')) };
}

export function useStudioPost() {
  const post = useContext(StudioPostContext);
  return post?.batch ? null : post;
}

export function useCampaignToolDraft(plan: CampaignStudioPlan | undefined) {
  const onDraft = useStudioBatch()?.onDraft;
  // Keep unconfirmed tool inputs separate from the plan used for campaign creation.
  const snapshot = onDraft && plan ? JSON.stringify(plan) : '';
  useEffect(() => {
    if (snapshot) onDraft?.(JSON.parse(snapshot));
  }, [onDraft, snapshot]);
}
