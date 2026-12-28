import React from 'react';
import { Clock3 } from 'lucide-react';
import { useSlotRenderTasks } from './CampaignRenderVideos';
import { cn } from '../../../../student-management/lib/utils';
import type { useCampaignWeeks } from './CampaignWeeks';

const dateLabel = new Intl.DateTimeFormat('vi-VN', {
  weekday: 'long', day: '2-digit', month: '2-digit', timeZone: 'UTC',
});

export function CampaignTimeline({ weeks, labels, onDayChange, children }: {
  weeks: ReturnType<typeof useCampaignWeeks>;
  labels: Record<string, string>;
  onDayChange?: () => void;
  children: React.ReactNode;
}) {
  const tasks = useSlotRenderTasks();
  const approvals = new Map<string, string>();
  for (const post of weeks.sorted) {
    if (tasks?.get(post._id)?.status === 'awaiting_approval') approvals.set(post._id, 'Chờ duyệt kịch bản slide');
    else if (post.status === 'pending_approval') approvals.set(post._id, 'Chờ duyệt bài viết');
  }
  const dailyIds = new Set(weeks.daily.map(post => post._id));
  const otherDays = weeks.sorted.filter(post => approvals.has(post._id) && !dailyIds.has(post._id));
  const otherDay = otherDays.find(post => Date.parse(post.scheduledAt) > Date.parse(weeks.active?.scheduledAt)) ?? otherDays[0];
  const clock = new Intl.DateTimeFormat('vi-VN', {
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: weeks.timezone || 'Asia/Ho_Chi_Minh',
  });
  const hideSidebar = weeks.sorted.length === 1 && !weeks.day && approvals.size === 0;
  return (
    <div className="flex min-w-0 flex-col items-start gap-4 md:flex-row lg:gap-6">
      {!hideSidebar && <aside aria-label="Lịch đăng trong ngày" className="w-full shrink-0 space-y-3 md:sticky md:top-0 md:w-56 lg:w-64">
        {approvals.size > 0 && (
          <div className="rounded-lg border border-tertiary bg-tertiary-container px-3 py-2 text-sm text-on-tertiary-container">
            <p role="status" className="text-pretty font-semibold tabular-nums">{approvals.size} bài chờ duyệt trong chiến dịch</p>
            {otherDay && <button type="button" className="min-h-9 text-left text-xs font-medium underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-primary"
              onClick={() => { weeks.selectPost(otherDay); onDayChange?.(); }}>
              Xem bài chờ duyệt ngày {new Intl.DateTimeFormat('vi-VN', { timeZone: weeks.timezone || 'Asia/Ho_Chi_Minh' }).format(new Date(otherDay.scheduledAt))}
            </button>}
          </div>
        )}
        {weeks.day && (
          <label className="block space-y-1 text-xs text-on-surface-variant">
            <span>Ngày đăng</span>
            <select value={weeks.day} onChange={event => {
              weeks.select(weeks.current, event.target.value);
              onDayChange?.();
            }} className="block min-h-10 w-full rounded-lg border border-outline-variant bg-surface-container-lowest px-2 text-sm font-normal tabular-nums text-on-surface focus:border-primary focus:outline-none">
              {weeks.days.map(day => (
                <option key={day} value={day}>
                  {dateLabel.format(new Date(day))} · {weeks.byDay.get(day)?.length || 0} bài
                </option>
              ))}
            </select>
          </label>
        )}
        <h4 className="text-balance text-sm font-semibold tabular-nums text-on-surface">Bài viết ({weeks.daily.length})</h4>
        <ol className="max-h-48 space-y-2 overflow-y-auto py-1 pr-1 md:max-h-96">
          {weeks.daily.map(post => {
            const approval = approvals.get(post._id);
            const selected = weeks.active?._id === post._id;
            return (
              <li key={post._id} className="relative ml-2 border-l border-outline-variant pl-3">
                <span aria-hidden="true" className={cn('absolute -left-1 top-4 size-2 rounded-full', approval ? 'bg-tertiary' : selected ? 'bg-primary' : 'bg-outline')} />
                <button type="button" aria-pressed={selected} onClick={() => weeks.selectPost(post)}
                  className={cn('w-full rounded-lg border p-3 text-left text-xs text-on-surface focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary',
                    approval
                      ? 'border-tertiary bg-tertiary-container text-on-tertiary-container hover:ring-1 hover:ring-inset hover:ring-tertiary'
                      : selected ? 'border-primary bg-primary/10' : 'border-outline-variant bg-surface-container-lowest hover:bg-primary/10',
                    approval && selected && 'ring-2 ring-inset ring-tertiary hover:ring-2')}>
                  <span className="flex items-center justify-between gap-2 font-semibold">
                    <time dateTime={post.scheduledAt} className="tabular-nums">{clock.format(new Date(post.scheduledAt))}</time>
                    <span>{post.platform === 'Zalo' ? 'Zalo OA' : post.platform}</span>
                  </span>
                  <span className="my-1 line-clamp-2 break-words text-sm">{post.title || post.content?.title || post.topicBrief || 'Bài viết chưa có tiêu đề'}</span>
                  {approval ? (
                    <span className="flex items-center gap-1.5 font-semibold">
                      <Clock3 aria-hidden="true" className="size-4 shrink-0" />{approval}
                    </span>
                  ) : <span className="text-on-surface-variant">{post.awaitingIgenCut && post.status === 'awaiting_assets' ? 'Đã có bài viết · Chờ video iGenCut' : labels[post.status] || post.status}</span>}
                </button>
              </li>
            );
          })}
        </ol>
      </aside>}
      <div className={cn('w-full min-w-0 flex-1', hideSidebar && 'mx-auto max-w-3xl')}>
        {weeks.active ? children : (
          <p role="status" className="py-12 text-pretty text-center text-sm text-on-surface-variant">
            {weeks.day ? 'Ngày này chưa có bài viết. Hãy chọn ngày khác.' : 'Chiến dịch chưa có bài viết.'}
          </p>
        )}
      </div>
    </div>
  );
}
