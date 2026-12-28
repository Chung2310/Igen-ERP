import React, { useState, useEffect } from 'react';
import { CalendarClock, X, Loader2, Play, RotateCcw } from 'lucide-react';
import { CampaignStatus, MarketingCampaignSummary, MarketingCampaignRequestError, type CampaignActivationIssue } from '../../services/marketingCampaignService';
import { CampaignSlotDetail } from './CampaignSlotDetail';
import { socketService } from '../../../../../services/socketService';
import { RenderProgress } from './CampaignRenderVideos';
import { MarketingDialog } from '../../../shared/components/common/MarketingDialog';

import { CampaignTimeline } from './CampaignTimeline';
import { CampaignWeeks, useCampaignWeeks } from './CampaignWeeks';

export interface CampaignSlot {
  updatedAt?: string;
  awaitingIgenCut?: boolean;
  _id: string;
  aiCallsUsed?: number;
  mediaType?: string;
  customBodyText?: string;
  studioPlan?: import('../../../../../../shared/marketing-suite/campaign-studio').CampaignStudioPlan;
  mediaSource?: string;
  studioImagePrompt?: string;
  studioVideoPrompt?: string;
  draftContent?: { title?: string; bodyText?: string };
  pillar: string;
  objective?: string;
  topicBrief: string;
  scheduledAt: string;
  status: string;
  variant?: string;
  platform?: string;
  integrationId?: string;
  errorMessage?: string;
  publishedPostUrl?: string;
  realImageDirectUrls?: string[];
  ingestedMedia?: Array<{ sourceUrl: string; url: string; uploadedAt: string }>;
  researchAnalysis?: {
    context: string;
    model: string;
    researchedAt: string;
    cost: number;
    evidence: Array<{
      source: 'google' | 'facebook' | 'tiktok';
      sourceUrl: string;
      title?: string;
      text: string;
      author?: string;
      publishedAt?: string;
      collectedAt: string;
      metrics?: { views?: number; likes?: number; comments?: number; shares?: number };
    }>;
    apifyRuns: Array<{
      source: 'google' | 'facebook' | 'tiktok';
      actorId: string;
      runId?: string;
      datasetId?: string;
      status: 'succeeded' | 'failed' | 'skipped';
      itemCount: number;
      estimatedCostUsd: number;
      providerCostUsd: number;
      billingMode: 'shadow' | 'live';
      executedAt: string;
      error?: string;
    }>;
    providerCostUsd: number;
    billingMode: 'shadow' | 'live';
    billedAt?: string;
  };
  visualAnalysis?: {
    sourceUrls: string[];
    summary: string;
    subjects: string[];
    visibleText: string[];
    setting: string;
    visualStyle: string;
    mood: string;
    factualDetails: string[];
    marketingAngles: string[];
    cautions: string[];
    model: string;
    analyzedAt: string;
    cost: number;
    billedAt?: string;
  };
  lastError?: {
    type: string;
    message: string;
    occurredAt: string;
  };
  content?: {
    _id: string;
    title?: string;
    bodyText?: string;
    outline?: string;
    mediaPrompt?: string;
    mediaUrls?: string[];
    videoUrl?: string;
    mediaType?: 'text' | 'image' | 'video';
  } | null;
}

interface CampaignDetailModalProps {
  canUseVisualTools?: boolean;
  canUseMarketingTools?: boolean;
  isOpen: boolean;
  onClose: () => void;
  loadingDetail: boolean;
  campaignDetail: { campaign: MarketingCampaignSummary; slots: CampaignSlot[] } | null;
  statusLabel: Record<CampaignStatus, string>;
  slotStatusColors: Record<string, string>;
  slotStatusLabel: Record<string, string>;
  onRetrySlot?: (campaignId: string, slotId: string) => Promise<void>;
  onRetryAll?: (campaignId: string) => Promise<void>;
  onActivate?: (campaignId: string) => Promise<void>;
  onRefresh?: () => Promise<void>;
  onUpdateSlot?: (slotId: string, updatedFields: Partial<CampaignSlot>) => void;
}

export default function CampaignDetailModal(props: CampaignDetailModalProps) {
  if (!props.isOpen) return null;
  return <CampaignDetail key={props.campaignDetail?.campaign._id} {...props} />;
}

function CampaignDetail({
  canUseVisualTools,
  canUseMarketingTools,
  isOpen,
  onClose,
  loadingDetail,
  campaignDetail,
  slotStatusColors,
  slotStatusLabel,
  onRetrySlot,
  onRetryAll,
  onActivate,
  onRefresh,
  onUpdateSlot,
}: CampaignDetailModalProps) {
  const [retryingAll, setRetryingAll] = useState(false);
  const bodyRef = React.useRef<HTMLDivElement>(null);
  const [activating, setActivating] = useState(false);
  const [activationIssues, setActivationIssues] = useState<CampaignActivationIssue[]>([]);
  const campaignSlots = campaignDetail?.slots;
  const campaignStatus = campaignDetail?.campaign.status;

  const campaignId = campaignDetail?.campaign._id;
  const weeks = useCampaignWeeks(campaignDetail?.campaign ?? { startDate: '', endDate: '', timezone: '' }, campaignSlots ?? []);
  const activeSlot = weeks.active;

  // Subscribe to real-time socket updates for campaign slots
  useEffect(() => {
    if (!isOpen || !campaignDetail?.campaign?._id) return;

    let timer: NodeJS.Timeout | null = null;
    const unsub = socketService.onCampaignSlotUpdate((data) => {
      if (data.campaignId === campaignDetail.campaign._id) {
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => {
          onRefresh?.();
        }, 1200);
      }
    });

    return () => {
      unsub();
      if (timer) clearTimeout(timer);
    };
  }, [isOpen, campaignDetail?.campaign?._id, onRefresh]);

  const sortedSlots = weeks.sorted;

  const operationalIssues = sortedSlots
    .filter((slot) => ['failed', 'needs_attention'].includes(slot.status))
    .map((slot) => ({
      slot,
      message: slot.lastError?.message || slot.errorMessage || 'Worker không thể hoàn tất bài này. Mở bài để xem và xử lý chi tiết.',
    }));

  return (
    <MarketingDialog open={isOpen} onClose={onClose} labelledBy="campaign_detail_title">
      <div className="campaign-detail-modal relative flex h-[90dvh] w-full max-w-7xl flex-col overflow-hidden rounded-2xl border border-outline-variant bg-surface-container-lowest shadow-2xl transition-all duration-200 animate-scaleIn">

        {/* Modal Header */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-outline-variant bg-surface-container-lowest px-5 py-3.5 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <CalendarClock size={18} aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h3 id="campaign_detail_title" className="truncate text-base font-semibold text-on-surface">
                  {loadingDetail ? 'AI đang tổng hợp chiến dịch...' : campaignDetail?.campaign?.title || 'Chi tiết chiến dịch'}
                </h3>
                {campaignDetail?.campaign?.companyCode && (
                  <span className="shrink-0 rounded-md border border-outline-variant bg-surface-container-low px-1.5 py-0.5 font-mono text-[11px] font-medium text-on-surface-variant">
                    {campaignDetail.campaign.companyCode}
                  </span>
                )}
              </div>
              <p className="mt-0.5 truncate text-xs tabular-nums text-on-surface-variant">
                {!loadingDetail && campaignDetail && `${campaignDetail.campaign.startDate === campaignDetail.campaign.endDate
                  ? campaignDetail.campaign.startDate.slice(0, 10).split('-').reverse().join('/')
                  : `${campaignDetail.campaign.startDate.slice(0, 10).split('-').reverse().join('/')} – ${campaignDetail.campaign.endDate.slice(0, 10).split('-').reverse().join('/')}`} · ${campaignDetail.campaign.statistics.totalSlots} bài viết`}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng chi tiết chiến dịch"
            autoFocus
            className="flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-full text-on-surface-variant transition-colors hover:bg-surface-container-low focus-visible:outline-2 focus-visible:outline-primary"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        {!loadingDetail && campaignDetail && (
          <CampaignWeeks weeks={weeks} onChange={weeks.select}>
            {campaignStatus === 'draft' && onActivate && (
              <button
                type="button"
                disabled={activating} aria-busy={activating}
                onClick={async () => {
                  setActivating(true);
                  try {
                    await onActivate(campaignDetail.campaign._id);
                    setActivationIssues([]);
                  } catch (error: unknown) {
                    const issues = error instanceof MarketingCampaignRequestError ? error.issues : [];
                    setActivationIssues(issues.length > 0 ? issues : [{
                      code: 'ACTIVATION_FAILED',
                      message: error instanceof Error ? error.message : 'Không thể khởi chạy chiến dịch.',
                    }]);
                    if (bodyRef.current) bodyRef.current.scrollTop = 0;
                  } finally {
                    setActivating(false);
                  }
                }}
                className="ml-auto inline-flex shrink-0 items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-on-primary hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60"
              >
                {activating ? <Loader2 size={14} aria-hidden="true" className="motion-safe:animate-spin" /> : <Play size={14} aria-hidden="true" />}
                Khởi chạy
              </button>
            )}
          </CampaignWeeks>
        )}

        {/* Modal Content Body */}
        <div ref={bodyRef} className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-5">
          <RenderProgress key={campaignId} campaign={campaignDetail?.campaign.renderCount ? campaignId : undefined}>
          {loadingDetail ? (
            <div className="flex flex-col items-center justify-center py-20 space-y-3">
              <Loader2 className="h-8 w-8 animate-spin text-primary" />
              <span className="text-xs text-on-surface-variant">AI đang tổng hợp chi tiết chiến dịch...</span>
            </div>
          ) : campaignDetail ? (
            <>
              {campaignStatus === 'draft' && campaignDetail.campaign.prepareInDraft && (
                <p role="status" className="mb-3 text-pretty text-xs tabular-nums text-on-surface-variant">
                  Đã có nội dung cho {campaignDetail.slots.filter(slot => slot.content?.bodyText?.trim()).length}/{campaignDetail.slots.length} bài.
                  {campaignDetail.campaign.campaignType === 'single'
                    ? ' Bạn có thể chỉnh sửa bản nháp trước khi bấm “Khởi chạy”.'
                    : ' Chưa bài nào được đăng. Khi bạn khởi chạy, các bài sẵn sàng sẽ được đăng theo lịch.'}
                </p>
              )}
              {activationIssues.length > 0 && (
                <div role="alert" className="mb-5 rounded-xl border border-error/20 bg-error/5 p-4 text-xs text-error">
                  <p>Chưa thể khởi chạy chiến dịch. Hãy xử lý các mục sau:</p>
                  <ul className="mt-2 list-disc space-y-1 pl-5 leading-relaxed">
                    {activationIssues.map((issue, index) => <li key={`${issue.code}-${issue.slotId || index}`}>{issue.message}</li>)}
                  </ul>
                </div>
              )}
              {operationalIssues.length > 0 && (
                <div className="mb-5 rounded-xl border border-outline-variant bg-surface-container-lowest p-4 text-xs text-on-surface">
                  <p className="font-semibold text-on-surface">Có {operationalIssues.length} bài cần xử lý trước khi có thể đăng:</p>
                  <div className="mt-2 space-y-2">
                    {operationalIssues.map(({ slot, message }) => (
                      <button
                        key={slot._id}
                        type="button"
                        onClick={() => weeks.selectPost(slot)}
                        className="block w-full cursor-pointer rounded-lg border border-outline-variant bg-surface-container-lowest px-3 py-2 text-left text-on-surface transition-colors hover:bg-surface-container-low focus-visible:outline-2 focus-visible:outline-primary"
                      >
                        <span className="font-medium text-on-surface">{slot.platform || 'Kênh đăng'} · {slot.topicBrief}</span>
                        <span className="mt-1 block leading-relaxed text-on-surface-variant">
                          {message === 'Không có phương án hợp lệ đạt điểm tối thiểu.'
                            ? 'AI chưa viết được bài phù hợp. Bạn hãy bấm Thử lại hoặc tự sửa bài viết.'
                            : message}
                        </span>
                      </button>
                    ))}
                  </div>
                  {onRetryAll && (campaignDetail.campaign.status === 'active' || campaignDetail.campaign.prepareInDraft) && (
                    <button
                      type="button"
                      disabled={retryingAll}
                      onClick={async () => {
                        setRetryingAll(true);
                        try {
                          await onRetryAll(campaignDetail.campaign._id);
                        } finally {
                          setRetryingAll(false);
                        }
                      }}
                      className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-outline-variant bg-surface-container-lowest px-4 py-2 text-xs text-on-surface hover:bg-surface-container-low focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-50"
                    >
                      {retryingAll ? <Loader2 size={14} className="animate-spin" /> : <RotateCcw size={14} />}
                      Thử lại
                    </button>
                  )}
                </div>
              )}
              <CampaignTimeline weeks={weeks} labels={slotStatusLabel}>
                {activeSlot && (
                  <CampaignSlotDetail
                    canUseVisualTools={canUseVisualTools} canUseMarketingTools={canUseMarketingTools}
                    campaign={campaignDetail.campaign}
                    activeSlot={activeSlot}
                    onReschedule={scheduledAt => weeks.selectPost({ ...activeSlot, scheduledAt })}
                    onRefresh={onRefresh}
                    onUpdateSlot={onUpdateSlot}
                    onRetrySlot={onRetrySlot}
                    slotStatusColors={slotStatusColors}
                    slotStatusLabel={slotStatusLabel}
                    key={activeSlot._id}
                  />
                )}
              </CampaignTimeline>
            </>
          ) : (
            <div className="text-center py-10 text-slate-400 font-sans">Không có thông tin chi tiết.</div>
          )}
          </RenderProgress>
        </div>
      </div>
    </MarketingDialog>
  );
}
