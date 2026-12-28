import React, { useMemo, useState } from 'react';
import { cn } from '../../../../student-management/lib/utils';
import type { MarketingCampaignSummary } from '../../services/marketingCampaignService';
import type { CampaignSlot } from './CampaignDetailModal';

type Schedule = Pick<MarketingCampaignSummary, 'startDate' | 'endDate' | 'timezone' | 'campaignType'>;
const dayMs = 86_400_000;

// Compare local calendar dates, so midnight and daylight saving changes stay in the right week.
export function campaignWeeks({ startDate, endDate, timezone }: Schedule) {
  const formatter = new Intl.DateTimeFormat('sv-SE', {
    timeZone: timezone || 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit',
  });
  const start = Date.parse(startDate.slice(0, 10));
  const end = Date.parse(endDate.slice(0, 10));
  const count = Math.ceil(((end - start) / dayMs + 1) / 7);
  const shortDate = (time: number) => new Date(time).toISOString().slice(5, 10).split('-').reverse().join('/');
  const ranges = Array.from({ length: count }, (_, index) => {
    const first = start + index * 7 * dayMs;
    return shortDate(first) + ' – ' + shortDate(Math.min(end, first + 6 * dayMs));
  });
  const dayOf = (scheduledAt: unknown) => {
    const date = new Date(String(scheduledAt));
    return Number.isFinite(date.getTime()) ? formatter.format(date) : '';
  };
  function indexOf(scheduledAt: unknown) {
    const date = dayOf(scheduledAt);
    if (!date || !ranges.length) return 0;
    const offset = Date.parse(date) - start;
    return Math.max(0, Math.min(ranges.length - 1, Math.floor(offset / (7 * dayMs))));
  }
  function daysOf(index: number) {
    const days: string[] = [];
    const first = start + index * 7 * dayMs;
    for (let time = first; time <= Math.min(end, first + 6 * dayMs); time += dayMs) {
      days.push(new Date(time).toISOString().slice(0, 10));
    }
    return days;
  }
  return { ranges, indexOf, dayOf, daysOf };
}

export type TimelinePost = Pick<CampaignSlot, 'awaitingIgenCut' | '_id' | 'scheduledAt' | 'topicBrief' | 'platform' | 'status'> & {
  title?: string;
  content?: { title?: string } | null;
};

export function useCampaignWeeks<T extends TimelinePost>(
  { startDate, endDate, timezone, campaignType }: Schedule, posts: T[],
) {
  const [selection, setSelection] = useState({ week: 0, day: '', id: '' });
  const weeks = useMemo(() => campaignWeeks({ startDate, endDate, timezone }), [startDate, endDate, timezone]);
  const ranges = posts.length > 1 && campaignType !== 'single' ? weeks.ranges : [];
  const current = selection.week < ranges.length ? selection.week : 0;
  const days = ranges.length ? weeks.daysOf(current) : [];
  const sorted = useMemo(() => [...posts].sort((a, b) => Date.parse(a.scheduledAt) - Date.parse(b.scheduledAt)), [posts]);
  const byDay = useMemo(() => {
    const groups = new Map<string, T[]>();
    for (const post of sorted) {
      const day = weeks.dayOf(post.scheduledAt);
      const entries = groups.get(day);
      if (entries) entries.push(post);
      else groups.set(day, [post]);
    }
    return groups;
  }, [sorted, weeks]);
  const day = days.includes(selection.day) ? selection.day : days.find(date => byDay.has(date)) || days[0];
  const daily = day ? byDay.get(day) || [] : sorted;
  const active = daily.find(post => post._id === selection.id) || daily[0];
  return {
    ranges, current, days, day, daily, active, byDay, timezone, sorted,
    select: (week: number, day = '') => setSelection({ week, day, id: '' }),
    selectPost: (post: TimelinePost) => setSelection({
      week: weeks.indexOf(post.scheduledAt), day: weeks.dayOf(post.scheduledAt), id: post._id,
    }),
  };
}

export function CampaignWeeks({ weeks, onChange, children }: {
  children?: React.ReactNode;
  weeks: ReturnType<typeof useCampaignWeeks>;
  onChange: (index: number) => void;
}) {
  return (
    <div className="flex min-w-0 shrink-0 flex-wrap items-center gap-x-4 gap-y-1 border-b border-outline-variant bg-surface-container-lowest px-4 py-2 sm:px-6">
      <h4 className="text-balance text-sm font-semibold text-on-surface">Lịch nội dung</h4>
      {children && <div className="ml-auto sm:order-last">{children}</div>}
      <CampaignWeekButtons ranges={weeks.ranges} current={weeks.current} onChange={onChange} />
    </div>
  );
}

export function CampaignWeekButtons({ ranges, current, onChange }: {
  ranges: string[]; current: number; onChange: (index: number) => void;
}) {
  if (!ranges.length) return null;
  return (
    <div role="group" aria-label="Tuần chiến dịch" className="flex min-w-0 basis-full gap-1 overflow-x-auto py-1 sm:flex-1">
      {ranges.map((range, index) => (
        <button key={index} type="button" aria-pressed={current === index}
          onClick={() => { if (current !== index) onChange(index); }}
          className={cn('shrink-0 rounded-lg border px-3 py-2 text-xs tabular-nums text-on-surface hover:bg-primary/10 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary',
            current === index ? 'border-primary bg-primary/10 font-semibold' : 'border-transparent')}>
          Tuần {index + 1} <span className="text-on-surface-variant">{range}</span>
        </button>
      ))}
    </div>
  );
}
