import { SlotRenderProgress } from './CampaignRenderVideos';
import { CampaignPostEditor } from './CampaignPostEditor';
import { CampaignPostPreview } from './CampaignPostPreview';
import React, { useState } from 'react';
import { X, Loader2, AlertTriangle, RotateCcw, Check, Zap, Lightbulb } from 'lucide-react';
import { CampaignSlot } from './CampaignDetailModal';
import PostMediaDialog, { canChooseMedia } from './PostMediaDialog';
import { MarketingCampaignSummary, marketingCampaignService, type TikTokCampaignPublishOptions } from '../../services/marketingCampaignService';
import { toast } from '../../../../../pages/Toast';
import { ConfirmDialog } from '../../../../../components/common/ConfirmDialog';
import TikTokPublishModal from './TikTokPublishModal';
import type { ContentApprovalCard } from '../../types/marketing';

const DEFAULT_SLOT_STATUS_COLORS: Record<string, string> = {
  planned: 'bg-slate-100 text-slate-700 border-slate-200',
  queued: 'bg-blue-50 text-blue-755 border-blue-200',
  generating: 'bg-indigo-50 text-indigo-700 border-indigo-200 animate-pulse',
  researching: 'bg-teal-50 text-teal-700 border-teal-200 animate-pulse',
  writing: 'bg-violet-50 text-violet-750 border-violet-200 animate-pulse',
  scoring: 'bg-purple-50 text-purple-700 border-purple-200 animate-pulse',
  awaiting_assets: 'bg-amber-50 text-amber-700 border-amber-200',
  generating_media: 'bg-pink-50 text-pink-700 border-pink-200 animate-pulse',
  verifying: 'bg-cyan-50 text-cyan-700 border-cyan-200 animate-pulse',
  pending_approval: 'bg-amber-50 text-amber-700 border-amber-200 animate-pulse',
  ready_to_publish: 'bg-teal-50 text-teal-755 border-teal-200',
  publishing: 'bg-yellow-50 text-yellow-700 border-yellow-200 animate-pulse',
  published: 'bg-green-50 text-green-700 border-green-200',
  failed: 'bg-red-50 text-red-755 border-red-200',
  cancelled: 'bg-slate-150 text-slate-500 border-slate-200',
  skipped: 'bg-gray-150 text-gray-500 border-gray-200',
  retrying: 'bg-orange-50 text-orange-700 border-orange-200 animate-pulse',
  needs_attention: 'bg-amber-50 text-amber-700 border-amber-200',
};

const DEFAULT_SLOT_STATUS_LABEL: Record<string, string> = {
  planned: 'Lên lịch',
  queued: 'Đang xếp hàng',
  generating: 'Đang chuẩn bị',
  researching: 'Đang nghiên cứu web',
  writing: 'Đang viết bài',
  scoring: 'Đang chấm điểm AI',
  awaiting_assets: 'Chờ bổ sung media',
  generating_media: 'Đang kiểm tra media',
  verifying: 'Đang chuẩn bị đăng',
  pending_approval: 'Chờ duyệt',
  ready_to_publish: 'Sẵn sàng đăng',
  publishing: 'Đang đăng',
  published: 'Đã đăng bài',
  failed: 'Thất bại',
  cancelled: 'Đã hủy',
  skipped: 'Bỏ qua',
  retrying: 'Đang thử lại',
  needs_attention: 'Cần chú ý',
};

interface CampaignSlotDetailProps {
  canUseVisualTools?: boolean;
  canUseMarketingTools?: boolean;
  campaign: MarketingCampaignSummary;
  activeSlot: CampaignSlot;
  onRefresh?: () => Promise<void>;
  onReschedule?: (scheduledAt: string) => void;
  onUpdateSlot?: (slotId: string, updatedFields: Partial<CampaignSlot>) => void;
  onRetrySlot?: (campaignId: string, slotId: string) => Promise<void>;
  slotStatusColors?: Record<string, string>;
  slotStatusLabel?: Record<string, string>;
}

const slotAction = 'inline-flex min-h-10 items-center justify-center gap-1 whitespace-nowrap rounded-lg px-3 text-xs font-semibold focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50';

export const CampaignSlotDetail: React.FC<CampaignSlotDetailProps> = ({
  campaign,
  canUseVisualTools,
  canUseMarketingTools,
  activeSlot,
  onRefresh,
  onReschedule,
  onUpdateSlot,
  onRetrySlot,
  slotStatusColors = DEFAULT_SLOT_STATUS_COLORS,
  slotStatusLabel = DEFAULT_SLOT_STATUS_LABEL,
}) => {
  const [isApproving, setIsApproving] = useState(false);
  const [isPublishingNow, setIsPublishingNow] = useState(false);
  const [confirmPublish, setConfirmPublish] = useState(false);
  const [publishError, setPublishError] = useState('');
  const [isRejecting, setIsRejecting] = useState(false);
  const [mediaTarget, setMediaTarget] = useState<CampaignSlot | null>(null);
  const [retryingSlotId, setRetryingSlotId] = useState<string | null>(null);
  const [tiktokAction, setTiktokAction] = useState<'approve' | 'publish' | null>(null);

  const tiktokPreviewVideoUrl = activeSlot.content?.videoUrl
    || activeSlot.content?.mediaUrls?.[0]
    || activeSlot.ingestedMedia?.[0]?.url
    || activeSlot.realImageDirectUrls?.[0]
    || '';
  const tiktokCard: ContentApprovalCard | null = activeSlot.platform === 'TikTok' && activeSlot.content?._id && tiktokPreviewVideoUrl
    ? {
      id: activeSlot.content._id,
      title: activeSlot.content.title || activeSlot.topicBrief,
      channel: 'TikTok',
      contentType: 'video',
      status: 'approved',
      bodyText: activeSlot.content.bodyText || '',
      videoUrl: tiktokPreviewVideoUrl,
      mediaType: 'video',
      generatedAt: new Date().toISOString(),
      integrationId: activeSlot.integrationId,
    }
    : null;

  // Handle Slot Approval
  const handleApproveSlot = async () => {
    if (activeSlot.platform === 'TikTok') {
      if (!tiktokCard) {
        toast.warning('TikTok cần video hoàn chỉnh trước khi duyệt đăng.');
        return;
      }
      setTiktokAction('approve');
      return;
    }
    setIsApproving(true);
    if (onUpdateSlot) {
      onUpdateSlot(activeSlot._id, { status: 'ready_to_publish' });
    }
    try {
      await marketingCampaignService.approveSlot(campaign._id, activeSlot._id);
      toast.success('Đã duyệt đăng bài thành công.');
      if (onRefresh) {
        await onRefresh();
      }
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : 'Không thể duyệt đăng bài.');
      if (onRefresh) {
        await onRefresh();
      }
    } finally {
      setIsApproving(false);
    }
  };

  // Handle Instant Publish (Đăng ngay)
  const handlePublishNowSlot = () => {
    if (activeSlot.platform === 'TikTok') {
      if (!tiktokCard) {
        toast.warning('TikTok cần video hoàn chỉnh trước khi đăng.');
        return;
      }
      setTiktokAction('publish');
      return;
    }
    setPublishError('');
    setConfirmPublish(true);
  };

  const publishConfirmed = async () => {
    if (!confirmPublish || isPublishingNow) return;
    setIsPublishingNow(true);
    setPublishError('');
    try {
      await marketingCampaignService.publishNowSlot(campaign._id, activeSlot._id);
    } catch (error: unknown) {
      setPublishError(error instanceof Error ? error.message : 'Không thể đăng bài ngay. Vui lòng thử lại.');
      return;
    } finally {
      setIsPublishingNow(false);
    }
    setConfirmPublish(false);
    onUpdateSlot?.(activeSlot._id, { status: 'publishing' });
    toast.success('Đã gửi yêu cầu đăng bài.');
    try {
      await onRefresh?.();
    } catch {
      toast.error('Đã gửi yêu cầu đăng bài. Hãy tải lại để xem trạng thái mới nhất.');
    }
  };

  const handleTikTokConfirm = async (options: TikTokCampaignPublishOptions) => {
    if (!tiktokAction) return;
    setIsPublishingNow(tiktokAction === 'publish');
    setIsApproving(tiktokAction === 'approve');
    try {
      if (tiktokAction === 'publish') {
        await marketingCampaignService.publishNowSlot(campaign._id, activeSlot._id, options);
        toast.success('TikTok đang nhận video để đăng. Hệ thống sẽ cập nhật trạng thái khi hoàn tất.');
      } else {
        await marketingCampaignService.approveSlot(campaign._id, activeSlot._id, options);
        toast.success('Đã duyệt video TikTok theo lịch đăng.');
      }
      setTiktokAction(null);
      if (onRefresh) await onRefresh();
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : 'Không thể gửi video TikTok.');
    } finally {
      setIsPublishingNow(false);
      setIsApproving(false);
    }
  };

  // Handle Slot Rejection
  const handleRejectSlot = async () => {
    const reason = window.prompt('Nhập lý do từ chối bài viết này:');
    if (reason === null) return;
    if (!reason.trim()) {
      toast.warning('Vui lòng nhập lý do từ chối.');
      return;
    }
    setIsRejecting(true);
    if (onUpdateSlot) {
      onUpdateSlot(activeSlot._id, { status: 'needs_attention', errorMessage: reason.trim() });
    }
    try {
      await marketingCampaignService.rejectSlot(campaign._id, activeSlot._id, reason.trim());
      toast.success('Đã từ chối đăng bài thành công.');
      if (onRefresh) {
        await onRefresh();
      }
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : 'Không thể từ chối đăng bài.');
      if (onRefresh) {
        await onRefresh();
      }
    } finally {
      setIsRejecting(false);
    }
  };

  const copy = {
    mediaPrompt: activeSlot.content?.mediaPrompt,
    mediaType: activeSlot.content?.mediaType || activeSlot.mediaType,
    studioPlan: activeSlot.studioPlan,
    mediaSource: activeSlot.mediaSource,
    studioImagePrompt: activeSlot.studioImagePrompt,
    studioVideoPrompt: activeSlot.studioVideoPrompt,
    title: activeSlot.content?.title || activeSlot.draftContent?.title,
    caption: activeSlot.content?.bodyText || activeSlot.draftContent?.bodyText || activeSlot.customBodyText,
  };
  const images = activeSlot.content?.mediaUrls?.length ? activeSlot.content.mediaUrls : activeSlot.realImageDirectUrls || [];
  const video = activeSlot.platform === 'TikTok' ? tiktokPreviewVideoUrl : activeSlot.content?.videoUrl
    || (['video', 'human-video'].includes(activeSlot.content?.mediaType || activeSlot.mediaType || '') ? images[0] : undefined);
  const currentMedia = video ? [video] : images;
  const singleTikTok = campaign.campaignType === 'single' && activeSlot.platform === 'TikTok';
  const facebookReconnect = activeSlot.platform === "Facebook" && activeSlot.lastError?.type === "authentication";
  const autoPost = campaign.campaignType === 'single' && campaign.publishMode === 'auto' && !singleTikTok;
  const actionBusy = isApproving || isPublishingNow || isRejecting || retryingSlotId === activeSlot._id;
  const scheduledDate = new Date(activeSlot.scheduledAt);
  const dateFormatted = new Intl.DateTimeFormat('vi-VN', {
    timeZone: campaign.timezone || 'Asia/Bangkok',
    month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit'
  }).format(scheduledDate);

  return (
    <div className="min-w-0 space-y-4">
      <div className="@container mx-auto min-w-0 max-w-3xl space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          {activeSlot.awaitingIgenCut && <SlotRenderProgress slotId={activeSlot._id} />}
          <CampaignPostEditor key={activeSlot._id} campaign={campaign} preview={copy} post={activeSlot} images={currentMedia}
            canUseVisualTools={canUseVisualTools} canUseMarketingTools={canUseMarketingTools} awaitingIgenCut={activeSlot.awaitingIgenCut}
            onChooseMedia={activeSlot.updatedAt && !activeSlot.awaitingIgenCut && canChooseMedia(activeSlot.status)
              ? () => setMediaTarget(activeSlot) : undefined}
            video={!!video || !!activeSlot.awaitingIgenCut || activeSlot.mediaType === 'video' || activeSlot.mediaType === 'human-video'}
            onSaved={async scheduledAt => {
              if (scheduledAt) onReschedule?.(scheduledAt);
              await onRefresh?.();
            }} />
        </div>
        <CampaignPostPreview post={activeSlot} name={campaign.title} timezone={campaign.timezone}
          title={copy.title} caption={copy.caption}
          statusLabel={actionBusy ? 'Đang xử lý…' : activeSlot.awaitingIgenCut && activeSlot.status === 'awaiting_assets'
            ? 'Đã có bài viết · Chờ video iGenCut' : slotStatusLabel[activeSlot.status] || activeSlot.status}
          statusColor={slotStatusColors[activeSlot.status]}
          images={images} video={video} />
        {mediaTarget?.updatedAt && mediaTarget._id === activeSlot._id && <PostMediaDialog
          status={campaign.status === 'active' ? mediaTarget.status : undefined}
          campaignId={campaign._id} slotId={mediaTarget._id} updatedAt={mediaTarget.updatedAt}
          title={mediaTarget.content?.title || mediaTarget.topicBrief || dateFormatted} videoOnly={mediaTarget.platform === 'TikTok'} imageOnly={mediaTarget.platform === 'Zalo'}
          existing={currentMedia}
          onClose={() => setMediaTarget(null)} onSaved={() => void onRefresh?.()}
        />}
        {campaign.status === 'active' && activeSlot.status === 'ready_to_publish' && (
          <p role="status" className="text-pretty text-sm text-on-surface-variant">Bài viết đã sẵn sàng và sẽ được đăng tự động.</p>
        )}
        {campaign.status !== 'draft' && (['pending_approval', 'needs_attention', 'failed'].includes(activeSlot.status)
          || (!autoPost && activeSlot.status === 'ready_to_publish')) && (
          <div role="group" aria-label="Thao tác bài viết" aria-busy={actionBusy} className="flex flex-wrap items-center gap-2">
            {!facebookReconnect && !singleTikTok && ['pending_approval', 'needs_attention', 'failed'].includes(activeSlot.status) && (
              <button
                type="button"
                disabled={actionBusy}
                onClick={handleApproveSlot}
                className={`${slotAction} border border-transparent bg-primary text-on-primary enabled:hover:bg-primary/90`}
              >
                {isApproving ? <Loader2 size={14} aria-hidden="true" className="hidden motion-safe:animate-spin @sm:block" /> : <Check size={14} aria-hidden="true" className="hidden @sm:block" />}
                {autoPost ? 'Duyệt bài viết' : 'Duyệt theo lịch'}
              </button>
            )}
            {(!autoPost || facebookReconnect) && (
              <button
                type="button"
                disabled={actionBusy}
                onClick={handlePublishNowSlot}
                aria-haspopup="dialog"
                className={`${slotAction} border border-outline-variant bg-surface-container-lowest text-on-surface enabled:hover:bg-surface-container-low`}
              >
                {isPublishingNow ? <Loader2 size={14} aria-hidden="true" className="hidden motion-safe:animate-spin @sm:block" /> : <Zap size={14} aria-hidden="true" className="hidden @sm:block" />}
                {singleTikTok ? 'Xác nhận đăng TikTok' : 'Đăng ngay'}
              </button>
            )}
            {activeSlot.status === 'pending_approval' && (
              <button
                type="button"
                disabled={actionBusy}
                onClick={handleRejectSlot}
                className={`${slotAction} border border-error/20 bg-error/5 text-error enabled:hover:bg-error/10`}
              >
                {isRejecting ? <Loader2 size={14} aria-hidden="true" className="hidden motion-safe:animate-spin @sm:block" /> : <X size={14} aria-hidden="true" className="hidden @sm:block" />}
                Từ chối
              </button>
            )}
            {['needs_attention', 'failed'].includes(activeSlot.status) && !facebookReconnect && onRetrySlot && campaign.status === 'active' && (
              <button
                type="button"
                disabled={actionBusy}
                onClick={async () => {
                  setRetryingSlotId(activeSlot._id);
                  if (onUpdateSlot) {
                    onUpdateSlot(activeSlot._id, { status: 'planned', errorMessage: undefined });
                  }
                  try {
                    await onRetrySlot(campaign._id, activeSlot._id);
                  } finally {
                    setRetryingSlotId(null);
                  }
                }}
                className={`${slotAction} border border-outline-variant bg-surface-container-lowest text-on-surface enabled:hover:bg-surface-container-low`}
              >
                {retryingSlotId === activeSlot._id ? <Loader2 size={14} aria-hidden="true" className="hidden motion-safe:animate-spin @sm:block" /> : <RotateCcw size={14} aria-hidden="true" className="hidden @sm:block" />}
                Thử lại
              </button>
            )}
          </div>
        )}
        <ConfirmDialog
          native appearance="erp" tone="warning" icon="question"
          isOpen={confirmPublish && activeSlot.platform !== 'TikTok'}
          title={`Đăng ngay lên ${activeSlot.platform === 'Zalo' ? 'Zalo OA' : activeSlot.platform}?`}
          description={`Bài “${copy.title || activeSlot.topicBrief || dateFormatted}” sẽ được gửi đăng ngay, không chờ đến giờ đã lên lịch.`}
          cancelLabel="Hủy" confirmLabel="Đăng ngay"
          isSubmitting={isPublishingNow} error={publishError}
          onClose={() => setConfirmPublish(false)}
          onConfirm={publishConfirmed}
        />
        {campaign.status !== 'draft' && activeSlot.status === 'pending_approval' && activeSlot.platform === 'TikTok' && (
          <div className="border-t border-slate-100 pt-2 text-[10px] font-semibold leading-relaxed text-indigo-650">
            TikTok cần duyệt tại màn hình này để xem video và chọn quyền riêng tư, tương tác, thời lượng cùng điều khoản đăng.
          </div>
        )}

        {campaign.status !== 'draft' && activeSlot.status === 'pending_approval' && activeSlot.platform !== 'TikTok' && (() => {
          const localDateString = new Intl.DateTimeFormat('en-CA', {
            timeZone: campaign.timezone || 'Asia/Bangkok',
            year: 'numeric', month: '2-digit', day: '2-digit'
          }).format(scheduledDate);

          return (
            <div className="border-t border-slate-100 pt-2 flex flex-col gap-1 text-[10px] text-slate-500 font-sans leading-relaxed">
              <span className="flex items-center gap-1 font-semibold text-slate-600">
                <Lightbulb size={12} />Cần gửi link duyệt nhanh?
              </span>
              <div className="flex gap-2 mt-1">
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      const response = await marketingCampaignService.getShareLink(campaign._id, activeSlot._id);
                      await navigator.clipboard.writeText(response.shareLink);
                      toast.success('Đã sao chép link duyệt bài đăng này!');
                    } catch {
                      toast.error('Lỗi khi lấy link chia sẻ.');
                    }
                  }}
                  className="text-indigo-650 hover:underline hover:text-indigo-850 font-bold transition text-left cursor-pointer"
                >
                  [Sao chép link slot này]
                </button>
                <div className="text-slate-300">|</div>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      const response = await marketingCampaignService.getDailyShareLink(campaign._id, localDateString);
                      await navigator.clipboard.writeText(response.shareLink);
                      toast.success(`Đã sao chép link duyệt ngày ${localDateString}!`);
                    } catch {
                      toast.error('Lỗi khi lấy link chia sẻ.');
                    }
                  }}
                  className="text-indigo-650 hover:underline hover:text-indigo-850 font-bold transition text-left cursor-pointer"
                >
                  [Sao chép link cả ngày {localDateString}]
                </button>
              </div>
            </div>
          );
        })()}
        {activeSlot.status === 'needs_attention' && activeSlot.errorMessage && (
          <div className="rounded-xl border border-outline-variant bg-surface-container-lowest p-3 text-xs leading-relaxed text-on-surface">
            <div className="mb-1 flex items-center gap-1.5 font-semibold text-on-surface select-none">
              <AlertTriangle size={14} className="shrink-0 text-on-surface-variant" /><span>Cần chỉnh sửa trước khi đăng:</span>
            </div>
            <p className="whitespace-pre-wrap text-on-surface-variant">
              {activeSlot.errorMessage === 'Không có phương án hợp lệ đạt điểm tối thiểu.'
                ? 'AI chưa viết được bài phù hợp. Bạn hãy bấm Thử lại hoặc tự sửa bài viết.'
                : activeSlot.errorMessage}
            </p>
          </div>
        )}

        {activeSlot.status === 'failed' && activeSlot.errorMessage && (
          <div className="bg-red-50 border border-red-200 rounded-xl p-3 text-xs text-red-800 leading-relaxed font-sans shadow-2xs">
            <div className="flex items-center gap-1.5 font-bold mb-1">
              <AlertTriangle size={14} className="text-red-500 shrink-0" />
              <span>Lỗi thực thi / đăng bài:</span>
            </div>
            <p className="whitespace-pre-wrap font-mono text-[11px] bg-white/60 p-2 rounded border border-red-100/50 mt-1 max-h-24 overflow-y-auto">{activeSlot.errorMessage}</p>
          </div>
        )}
      </div>

      <TikTokPublishModal
        isOpen={Boolean(tiktokAction)}
        onClose={() => setTiktokAction(null)}
        card={tiktokCard}
        tiktokAccount={{ isConnected: true, integrationId: activeSlot.integrationId }}
        onConfirmPublish={handleTikTokConfirm}
        isPublishing={isPublishingNow || isApproving}
      />
    </div>
  );
};
