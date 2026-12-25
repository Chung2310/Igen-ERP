import { ChevronRight, MessageCircle, Pause, Play, Settings2, XCircle } from 'lucide-react';
import { CampaignStatus, MarketingCampaignSummary } from '../../services/marketingCampaignService';

interface CampaignItemProps {
  campaign: MarketingCampaignSummary;
  statusLabel: Record<CampaignStatus, string>;
  onOpenDetail: (campaignId: string) => void;
  onOpenChat?: (campaignId: string) => void;
  onLifecycle: (campaign: MarketingCampaignSummary, action: 'pause' | 'resume' | 'cancel') => void;
  compact?: boolean;
  selected?: boolean;
}

export default function CampaignItem({
  campaign,
  statusLabel,
  onOpenDetail,
  onOpenChat,
  onLifecycle,
  compact = false,
  selected = false,
}: CampaignItemProps) {
  const { totalSlots: total, publishedSlots: published } = campaign.statistics;
  const unpublished = total - published;
  const percent = total === 0 ? 0 : unpublished === 0 ? 100 : Math.min(99, Math.round(published * 100 / total));
  const progress = (
    <div className="mt-2 space-y-1.5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-normal tabular-nums text-on-surface-variant">
        <span>Đã đăng <strong className="font-semibold text-on-surface">{published}</strong></span>
        <span>Chưa đăng <strong className="font-semibold text-on-surface">{unpublished}</strong></span>
        <span className="ml-auto font-semibold text-on-surface">{percent}%</span>
      </div>
      <div role="progressbar" aria-label={`Tiến độ đăng bài của ${campaign.title}`} aria-valuenow={percent}
        aria-valuetext={`Đã đăng ${published} trên ${total} bài (${percent}%)`}
        className="h-1.5 overflow-hidden rounded-full bg-surface-container-high">
        <div className="h-full rounded-full bg-primary" style={{ width: `${percent}%` }} />
      </div>
    </div>
  );

  if (compact) {
    return (
      <div className={`campaign-side-item group !block !p-2 ${selected ? 'is-active' : ''}`}>
        <div className="flex items-start gap-1">
          <button type="button" onClick={() => (onOpenChat || onOpenDetail)(campaign._id)} className="min-w-0 flex-1 cursor-pointer text-left">
            <span className="campaign-side-label block truncate text-sm font-medium text-on-surface" title={campaign.title}>{campaign.title}</span>
            <span className="mt-0.5 block text-xs font-normal text-on-surface-variant">{campaign.waitingForIgenCut ? "Chờ iGenCut" : statusLabel[campaign.status]} · {campaign.statistics.totalSlots} bài</span>
          </button>
          {campaign.status === 'active' && <button type="button" onClick={() => onLifecycle(campaign, 'pause')} title="Tạm dừng" aria-label="Tạm dừng chiến dịch" className="shrink-0 rounded-md p-1 text-on-surface-variant hover:bg-surface-container-lowest hover:text-primary"><Pause size={14} /></button>}
          {campaign.status === 'paused' && <button type="button" onClick={() => onLifecycle(campaign, 'resume')} title="Tiếp tục" aria-label="Tiếp tục chiến dịch" className="shrink-0 rounded-md p-1 text-on-surface-variant hover:bg-surface-container-lowest hover:text-primary"><Play size={14} /></button>}
        </div>
        {progress}
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-slate-200 p-4 hover:border-slate-350 hover:shadow-2xs transition-all">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="cursor-pointer group flex-1" onClick={() => onOpenDetail(campaign._id)}>
          <div className="flex items-center gap-2">
            <h4 className="text-sm font-bold text-slate-850 group-hover:text-indigo-600 transition flex items-center gap-1 select-none">
              {campaign.title}
              <ChevronRight size={14} className="opacity-0 group-hover:opacity-100 transition-opacity" />
            </h4>
            <span className={`rounded-full px-2 py-0.5 text-[9px] font-bold ${campaign.campaignType === 'single' ? 'bg-indigo-50 text-indigo-700' : 'bg-cyan-50 text-cyan-700'}`}>
              {campaign.campaignType === 'single' ? 'Bài đăng nhanh' : 'Chiến dịch'}
            </span>
            <span className={`rounded-full px-2 py-0.5 text-[9px] font-bold uppercase ${campaign.status === 'active' ? 'bg-green-50 text-green-700' : campaign.status === 'paused' ? 'bg-amber-50 text-amber-700' : campaign.status === 'completed' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200/60 font-extrabold' : 'bg-slate-100 text-slate-600'}`}>{campaign.waitingForIgenCut ? "Chờ iGenCut" : statusLabel[campaign.status] || campaign.status}</span>
          </div>
          <p className="mt-1 text-[11px] text-slate-550">{campaign.campaignType === 'single'
            ? '1 bài · Bắt đầu sau khi xác nhận'
            : `${campaign.startDate} → ${campaign.endDate} · ${campaign.statistics.totalSlots} slot · ${campaign.candidateCount} phương án/slot`}</p>
        </div>
        <div className="flex gap-2">
          {onOpenChat && <button type="button" onClick={() => onOpenChat(campaign._id)} className="flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-[10px] font-bold text-slate-600 transition hover:bg-slate-50"><MessageCircle size={12} /> Hội thoại</button>}
          {campaign.status === 'draft' && <button type="button" onClick={() => onOpenDetail(campaign._id)} className="flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-[10px] font-bold text-indigo-700 transition hover:bg-indigo-100 active:scale-98"><Settings2 size={12} /> Thiết lập & chạy</button>}
          {campaign.status === 'active' && <button type="button" onClick={() => onLifecycle(campaign, 'pause')} className="flex items-center gap-1 rounded-lg border border-amber-255 hover:bg-amber-50/50 px-2.5 py-1.5 text-[10px] font-bold text-amber-700 transition active:scale-98"><Pause size={12} /> Tạm dừng</button>}
          {campaign.status === 'paused' && <button type="button" onClick={() => onLifecycle(campaign, 'resume')} className="flex items-center gap-1 rounded-lg border border-green-255 hover:bg-green-50/50 px-2.5 py-1.5 text-[10px] font-bold text-green-700 transition active:scale-98"><Play size={12} /> Tiếp tục</button>}
          {['active', 'paused', 'failed', 'draft', 'preparing'].includes(campaign.status) && <button type="button" onClick={() => onLifecycle(campaign, 'cancel')} className="flex items-center gap-1 rounded-lg border border-red-255 hover:bg-red-50/50 px-2.5 py-1.5 text-[10px] font-bold text-red-600 transition active:scale-98"><XCircle size={12} /> Hủy</button>}
        </div>
      </div>
      {progress}
    </div>
  );
}
