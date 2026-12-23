import type { PostLocks } from './campaignMediaAssignments';
import { videoWithoutAI, type PostSource } from './CampaignPostSource';
import { useState } from 'react';
import { Image, Video, SlidersHorizontal, Square, RectangleVertical, RectangleHorizontal } from 'lucide-react';
import { CampaignWeekButtons } from './CampaignWeeks';
import { cn } from '../../../../student-management/lib/utils';

type MediaType = 'image' | 'video';
const modes = [
  { type: 'image', title: 'Ảnh', Icon: Image },
  { type: 'video', title: 'Video', Icon: Video },
] as const;
const control = 'inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg px-2.5 text-xs font-medium hover:bg-surface-container disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-primary';

const ratios = [
  { value: '1:1', label: 'Vuông', Icon: Square },
  { value: '9:16', label: 'Dọc', Icon: RectangleVertical },
  { value: '16:9', label: 'Ngang', Icon: RectangleHorizontal },
] as const;
type StudioRatio = typeof ratios[number]['value'];

export type StudioWeek = { range: string; start: number; end: number };

export function CampaignAiMediaChoices({ sources, weeks, posts, platforms, types, onChange, disabled, ratio, onRatioChange, onEdit, postStatus, locked }: {
  locked?: PostLocks;
  sources?: Record<number, PostSource>;
  weeks: StudioWeek[];
  postStatus: (index: number) => string;
  onEdit: (index: number) => void;
  ratio: StudioRatio;
  onRatioChange: (value: StudioRatio) => void;
  posts: string[];
  platforms: string[];
  types: MediaType[];
  onChange: (types: MediaType[]) => void;
  disabled: boolean;
}) {
  const single = posts.length === 1;
  const [week, setWeek] = useState(0);
  const { start, end } = weeks[week] ?? { start: 0, end: posts.length };
  const canChoose = (i: number) => platforms[i % platforms.length] === 'Facebook' && sources?.[i + 1]?.kind !== 'video';
  const available = types.filter((_, i) => !locked?.has(i + 1));
  const videos = available.filter(type => type === 'video').length;
  return <section aria-label="Loại media AI từng bài" className="space-y-3 text-on-surface">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span role="status" className="text-sm font-medium tabular-nums">{available.length - videos} ảnh · {videos} video</span>
      {types.some((_, i) => canChoose(i) && !locked?.has(i + 1) && !postStatus(i)) && !single && <div className="flex items-center gap-1">
        <span className="mr-1 text-xs text-on-surface-variant">Tất cả bài Facebook</span>
        {modes.map(({ type, title }) => <button key={type} type="button" disabled={disabled}
          aria-label={'Chọn ' + title.toLowerCase() + ' cho tất cả bài Facebook'}
          onClick={() => onChange(types.map((current, index) => !locked?.has(index + 1) && !postStatus(index) && canChoose(index) ? type : current))}
          className={cn(control, 'border border-outline-variant')}>{title}</button>)}
      </div>}
    </div>
    {available.includes('image') && <div role="group" aria-label="Tỷ lệ ảnh" className="flex flex-wrap items-center gap-1.5">
      <span className="mr-1 text-xs font-medium text-on-surface-variant">Tỷ lệ ảnh</span>
      {ratios.map(({ value, label, Icon }) => <button key={value} type="button" disabled={disabled}
        aria-pressed={ratio === value} onClick={() => onRatioChange(value)}
        className={cn(control, 'border tabular-nums', ratio === value ? 'border-primary bg-primary/10' : 'border-outline-variant')}>
        <Icon size={15} aria-hidden="true" /><span className="sr-only sm:not-sr-only">{label}</span>{value}
      </button>)}
    </div>}
    <p className="text-pretty text-xs text-on-surface-variant">Thiết lập chung chỉ áp dụng cho bài chưa gắn tệp hoặc cấu hình riêng.</p>
    <CampaignWeekButtons ranges={weeks.map(item => item.range)} current={week} onChange={setWeek} />
    <ol key={week} start={start + 1} aria-label={weeks.length ? 'Bài viết tuần ' + (week + 1) : 'Bài viết'}
      className="max-h-96 overflow-y-auto divide-y divide-outline-variant border-y border-outline-variant">
      {posts.slice(start, end).map((label, offset) => {
        const i = start + offset;
        const platform = platforms[i % platforms.length];
        const status = postStatus(i);
        if (locked?.has(i + 1)) return <li key={label} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
          <span className="font-medium">Bài {i + 1} · {label}</span>
          <span className="text-xs text-on-surface-variant">{locked.get(i + 1)}{!videoWithoutAI(sources?.[i + 1]) && ' · Đã gán'}</span>
        </li>;
        return <li key={label} className="py-2">
          <div className="flex items-center gap-1 sm:gap-3">
            <div className="min-w-0 flex-1">
              <span className="block text-sm font-medium">{single ? platform : 'Bài ' + (i + 1) + ' · ' + platform}</span>
              {!single && <span className="block text-xs tabular-nums text-on-surface-variant">{label.split(' · ').slice(0, 2).join(' · ')}</span>}
              {status && <span className="block text-xs font-medium text-on-surface-variant">{status}</span>}
            </div>
            {!canChoose(i) ? <span className="inline-flex items-center gap-1.5 px-2 text-xs font-medium text-on-surface-variant">
              {platform === 'Zalo' ? <Image size={15} aria-hidden="true" /> : <Video size={15} aria-hidden="true" />}
              {platform === 'Zalo' ? 'Chỉ ảnh' : 'Chỉ video'}
            </span> :
              <div role="group" aria-label={'Loại media bài ' + (i + 1)} className="inline-flex shrink-0 rounded-lg bg-surface-container-low p-1">
                {modes.map(({ type, title, Icon }) => <button key={type} type="button" aria-pressed={types[i] === type} disabled={disabled || !!status}
                  onClick={() => onChange(types.map((current, index) => index === i ? type : current))}
                  className={cn(control, 'px-2', types[i] === type && 'bg-surface-container-lowest text-on-surface shadow-sm ring-1 ring-outline-variant')}>
                  <Icon className="hidden sm:block" size={15} aria-hidden="true" />{title}
                </button>)}
              </div>}
            <button type="button" className={cn(control, 'px-2')} disabled={disabled}
              aria-label={'Tùy chỉnh media bài ' + (i + 1)}
              onClick={() => onEdit(i)}>
              <span className="hidden sm:inline">Tùy chỉnh</span>
              <SlidersHorizontal className="size-4" aria-hidden="true" />
            </button>
          </div>
        </li>;
      })}
    </ol>
    {videos > 0 && <p className="text-pretty text-xs text-on-surface-variant">Video dọc 9:16 · 720p · Thời lượng theo kịch bản. {platforms.includes('TikTok') && 'Bạn cần duyệt video TikTok trước khi đăng.'}</p>}
  </section>;
}
