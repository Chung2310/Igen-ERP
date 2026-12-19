import React from 'react';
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
  const clock = new Intl.DateTimeFormat('vi-VN', {
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: weeks.timezone || 'Asia/Ho_Chi_Minh',
  });
  return (
    <div className="flex min-w-0 flex-col items-start gap-4 md:flex-row lg:gap-6">
      <aside aria-label="Lịch đăng trong ngày" className="w-full shrink-0 space-y-3 md:sticky md:top-0 md:w-56 lg:w-64">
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
            const selected = weeks.active?._id === post._id;
            return (
              <li key={post._id} className="relative ml-2 border-l border-outline-variant pl-3">
                <span aria-hidden="true" className={cn('absolute -left-1 top-4 size-2 rounded-full', selected ? 'bg-primary' : 'bg-outline')} />
                <button type="button" aria-pressed={selected} onClick={() => weeks.selectPost(post)}
                  className={cn('w-full rounded-lg border p-3 text-left text-xs text-on-surface hover:bg-primary/10 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary',
                    selected ? 'border-primary bg-primary/10' : 'border-outline-variant bg-surface-container-lowest')}>
                  <span className="flex items-center justify-between gap-2 font-semibold">
                    <time dateTime={post.scheduledAt} className="tabular-nums">{clock.format(new Date(post.scheduledAt))}</time>
                    <span>{post.platform === 'Zalo' ? 'Zalo OA' : post.platform}</span>
                  </span>
                  <span className="my-1 line-clamp-2 break-words text-sm">{post.title || post.content?.title || post.topicBrief || 'Bài viết chưa có tiêu đề'}</span>
                  <span className="text-on-surface-variant">{labels[post.status] || post.status}</span>
                </button>
              </li>
            );
          })}
        </ol>
      </aside>
      <div className="w-full min-w-0 flex-1">
        {weeks.active ? children : (
          <p role="status" className="py-12 text-pretty text-center text-sm text-on-surface-variant">
            {weeks.day ? 'Ngày này chưa có bài viết. Hãy chọn ngày khác.' : 'Chiến dịch chưa có bài viết.'}
          </p>
        )}
      </div>
    </div>
  );
}
