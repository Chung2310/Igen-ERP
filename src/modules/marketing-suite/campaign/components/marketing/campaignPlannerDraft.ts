import { useEffect, useRef, useState } from 'react';
import { marketingCampaignService as api } from '../../services/marketingCampaignService';
import type { CampaignStudioPlan } from '../../../../../../shared/marketing-suite/campaign-studio';
import type { VideoDraft } from './CampaignRenderVideos';
import type { PostFiles } from './campaignMediaFiles';
import type { PostSource } from './CampaignPostSource';

type Platform = 'Facebook' | 'TikTok' | 'Zalo';
type Medium = 'image' | 'video';
export type StudioWorkspace = {
  index: number;
  plans: Record<number, CampaignStudioPlan>;
  types: Medium[];
  files: PostFiles;
  templatePost?: number;
  overrides: number[];
  toolId?: string;
  toolKind: Medium;
  scratch?: CampaignStudioPlan;
};
export type PlannerSnapshot = {
  version: 1;
  prompt: string;
  initialBrief: string;
  selectedPlatforms: Platform[];
  integrationIds: Partial<Record<Platform, string[]>>;
  startDate: string;
  endDate: string;
  postsPerDay: number;
  postingTimes: string[];
  customSchedule: Record<string, string[]>;
  showCustomSchedule: boolean;
  publishMode: 'auto' | 'manual';
  isSinglePost: boolean;
  showSetup: boolean;
  setupStep: 'schedule' | 'media' | 'quick';
  quickMedia: '1:1' | '9:16' | '16:9' | 'video';
  textOnly: boolean;
  imageMode: 'ai' | 'order';
  studioImageRatio: '1:1' | '9:16' | '16:9';
  studioTarget: number | null;
  studioDraft?: StudioWorkspace;
  plansByLabel: Record<string, CampaignStudioPlan>;
  aiChoices: Record<string, Medium>;
  videoDrafts: VideoDraft[];
  videoKey?: string;
  editingVideos: VideoDraft[] | null;
  pendingVideos: VideoDraft[] | null;
  uploadedFiles: PostFiles;
  studioFiles: PostFiles;
  missing: string[];
};

export function packPlannerDraft(state: PlannerSnapshot, sources: Record<number, PostSource>, documentName: string) {
  const missing = new Set(state.missing);
  if (documentName) missing.add(documentName);
  for (const [post, source] of Object.entries(sources)) missing.add('Bài ' + post + ' · ' + source.name);
  function files(groups: PostFiles) {
    const kept: PostFiles = {};
    for (const [post, items] of Object.entries(groups)) {
      const saved = items.filter(item => {
        if (!('localFile' in item)) return true;
        missing.add('Bài ' + post + ' · ' + item.name);
        return false;
      });
      if (saved.length) kept[Number(post)] = saved;
    }
    return kept;
  }
  function plan(item: CampaignStudioPlan): CampaignStudioPlan {
    const refs = item.refs?.filter(ref => {
      if (ref.id) return true;
      missing.add('Bài ' + item.post + ' · ' + (ref.name || 'Tệp tham chiếu'));
      return false;
    });
    return { ...item, refs: refs?.length ? refs : undefined };
  }
  function plans(items: Record<string, CampaignStudioPlan>) {
    return Object.fromEntries(Object.entries(items).map(([key, item]) => [key, plan(item)]));
  }
  function video(row: VideoDraft) {
    if (row.file && !row.sourceId) missing.add('Bài ' + row.targets + ' · ' + row.file.name);
    if (row.clip && !row.clipId) missing.add('Bài ' + row.targets + ' · ' + row.clip.name);
    if (row.slideImage) missing.add('Bài ' + row.targets + ' · ' + row.slideImage.name);
    return { ...row, file: undefined, clip: undefined, slideImage: undefined };
  }
  const studio = state.studioDraft;
  const snapshot = {
    ...state,
    plansByLabel: plans(state.plansByLabel),
    uploadedFiles: files(state.uploadedFiles), studioFiles: files(state.studioFiles),
    videoDrafts: state.videoDrafts.map(video),
    editingVideos: state.editingVideos?.map(video) ?? null,
    pendingVideos: state.pendingVideos?.map(video) ?? null,
    studioDraft: studio && { ...studio, files: files(studio.files), plans: plans(studio.plans),
      scratch: studio.scratch && plan(studio.scratch) },
    missing: [...missing],
  };
  if (!state.prompt.trim() && !state.initialBrief && !missing.size && !Object.keys(snapshot.uploadedFiles).length
    && !Object.keys(snapshot.studioFiles).length && !Object.keys(snapshot.plansByLabel).length
    && !state.videoDrafts.length && !state.pendingVideos?.length && !state.editingVideos?.length) return null;
  const text = JSON.stringify(snapshot, (key, value) => {
    if (key === 'dataUrl' || value instanceof Blob || (/url$/i.test(key) && typeof value === 'string' && /^(blob:|data:)/i.test(value))) return undefined;
    return value;
  });
  return { text, needsFiles: missing.size > 0 };
}

export type DraftRecord = { scope: string; revision: number; snapshot: string | null };
export function usePlannerAutosave(initial: DraftRecord | undefined, snapshot: string | null | undefined) {
  const [message, setMessage] = useState(initial?.snapshot ? 'Đã khôi phục bản nháp' : '');
  const state = useRef({
    saved: initial?.snapshot ?? null, desired: initial?.snapshot ?? null, revision: initial?.revision ?? 0,
    changedAt: 0, busy: false, conflict: false, mounted: false, timer: undefined as ReturnType<typeof setTimeout> | undefined,
  }).current;

  async function flush() {
    clearTimeout(state.timer);
    if (!initial || state.busy || state.conflict || state.desired === state.saved) return;
    state.busy = true;
    state.changedAt = 0;
    const sending = state.desired;
    try {
      const result = await api.savePlannerDraft(state.revision, sending, initial.scope);
      state.saved = sending;
      state.revision = result.revision;
      if (state.mounted && state.desired === sending) setMessage(sending ? 'Đã lưu bản nháp' : '');
    } catch (error) {
      const status = (error as { status?: number }).status;
      state.conflict = status === 409;
      if (state.mounted) {
        setMessage(state.conflict ? 'Bản nháp đã thay đổi trên máy khác. Tải lại trang để xem bản mới.'
          : 'Chưa lưu được bản nháp. Hệ thống sẽ thử lại.');
        if (!state.conflict) state.timer = setTimeout(flush, 5000);
      }
    } finally {
      state.busy = false;
      if (state.desired !== sending && !state.conflict) void flush();
    }
  }

  useEffect(() => {
    if (!initial) return;
    state.mounted = true;
    const leave = () => { void flush(); };
    const visibility = () => { if (document.hidden) leave(); };
    window.addEventListener('pagehide', leave);
    document.addEventListener('visibilitychange', visibility);
    return () => {
      state.mounted = false;
      window.removeEventListener('pagehide', leave);
      document.removeEventListener('visibilitychange', visibility);
      leave();
    };
  }, [state]);

  useEffect(() => {
    if (!initial || snapshot === undefined || state.conflict || snapshot === state.desired) return;
    state.desired = snapshot;
    clearTimeout(state.timer);
    if (!state.busy && snapshot === state.saved) {
      setMessage(snapshot ? 'Đã lưu bản nháp' : '');
      return;
    }
    setMessage('Đang lưu bản nháp…');
    if (snapshot === null) void flush();
    else {
      state.changedAt ||= Date.now();
      state.timer = setTimeout(flush, Math.min(500, Math.max(0, state.changedAt + 2000 - Date.now())));
    }
  }, [snapshot, state, initial]);

  return message;
}
