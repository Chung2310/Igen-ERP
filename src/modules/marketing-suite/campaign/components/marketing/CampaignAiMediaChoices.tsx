import { useId, useState, type ReactNode } from 'react';
import { Image, Video, SlidersHorizontal, X, Square, RectangleVertical, RectangleHorizontal } from 'lucide-react';
import { CampaignWeekButtons } from './CampaignWeeks';
import { MarketingDialog } from '../../../shared/components/common/MarketingDialog';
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

export function CampaignAiMediaChoices({ weeks, posts, platforms, types, onChange, disabled, ratio, onRatioChange, renderTool, postStatus }: {
  weeks: StudioWeek[];
  postStatus: (index: number) => string;
  renderTool: (index: number) => ReactNode;
  ratio: StudioRatio;
  onRatioChange: (value: StudioRatio) => void;
  posts: string[];
  platforms: string[];
  types: MediaType[];
  onChange: (types: MediaType[]) => void;
  disabled: boolean;
}) {
  const id = useId();
  const [customizing, setCustomizing] = useState<number | null>(null);
  const single = posts.length === 1;
  const [week, setWeek] = useState(0);
  const { start, end } = weeks[week] ?? { start: 0, end: posts.length };
  const videos = types.filter(type => type === 'video').length;
  return <section aria-label="Loại media AI từng bài" className="space-y-3 text-on-surface">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span role="status" className="text-sm font-medium tabular-nums">{posts.length - videos} ảnh · {videos} video</span>
      {platforms.includes('Facebook') && !single && <div className="flex items-center gap-1">
        <span className="mr-1 text-xs text-on-surface-variant">Tất cả bài Facebook</span>
        {modes.map(({ type, title }) => <button key={type} type="button" disabled={disabled}
          aria-label={'Chọn ' + title.toLowerCase() + ' cho tất cả bài Facebook'}
          onClick={() => onChange(types.map((current, index) => platforms[index % platforms.length] === 'Facebook' ? type : current))}
          className={cn(control, 'border border-outline-variant')}>{title}</button>)}
      </div>}
    </div>
    {types.includes('image') && <div role="group" aria-label="Tỷ lệ ảnh" className="flex flex-wrap items-center gap-1.5">
      <span className="mr-1 text-xs font-medium text-on-surface-variant">Tỷ lệ ảnh</span>
      {ratios.map(({ value, label, Icon }) => <button key={value} type="button" disabled={disabled}
        aria-pressed={ratio === value} onClick={() => onRatioChange(value)}
        className={cn(control, 'border tabular-nums', ratio === value ? 'border-primary bg-primary/10' : 'border-outline-variant')}>
        <Icon size={15} aria-hidden="true" /><span className="sr-only sm:not-sr-only">{label}</span>{value}
      </button>)}
    </div>}
    <p className="text-pretty text-xs text-on-surface-variant">AI tự tạo khi chạy chiến dịch nếu bài chưa có tệp. Tối ưu prompt có thể dùng lượt AI.</p>
    <CampaignWeekButtons ranges={weeks.map(item => item.range)} current={week} onChange={setWeek} />
    <ol key={week} start={start + 1} aria-label={weeks.length ? 'Bài viết tuần ' + (week + 1) : 'Bài viết'}
      className="max-h-96 overflow-y-auto divide-y divide-outline-variant border-y border-outline-variant">
      {posts.slice(start, end).map((label, offset) => {
        const i = start + offset;
        const platform = platforms[i % platforms.length];
        const status = postStatus(i);
        return <li key={label} className="py-2">
          <div className="flex items-center gap-1 sm:gap-3">
            <div className="min-w-0 flex-1">
              <span className="block text-sm font-medium">{single ? platform : 'Bài ' + (i + 1) + ' · ' + platform}</span>
              {!single && <span className="block text-xs tabular-nums text-on-surface-variant">{label.split(' · ').slice(0, 2).join(' · ')}</span>}
              {status && <span className="block text-xs font-medium text-on-surface-variant">{status}</span>}
            </div>
            {platform !== 'Facebook' ? <span className="inline-flex items-center gap-1.5 px-2 text-xs font-medium text-on-surface-variant">
              {platform === 'Zalo' ? <Image size={15} aria-hidden="true" /> : <Video size={15} aria-hidden="true" />}
              {platform === 'Zalo' ? 'Chỉ ảnh' : 'Chỉ video'}
            </span> :
              <div role="group" aria-label={'Loại media bài ' + (i + 1)} className="inline-flex shrink-0 rounded-lg bg-surface-container-low p-1">
                {modes.map(({ type, title, Icon }) => <button key={type} type="button" aria-pressed={types[i] === type} disabled={disabled}
                  onClick={() => onChange(types.map((current, index) => index === i ? type : current))}
                  className={cn(control, 'px-2', types[i] === type && 'bg-surface-container-lowest text-on-surface shadow-sm ring-1 ring-outline-variant')}>
                  <Icon className="hidden sm:block" size={15} aria-hidden="true" />{title}
                </button>)}
              </div>}
            {!single && <button type="button" className={cn(control, 'px-2')} disabled={disabled}
              aria-haspopup="dialog" aria-label={'Tùy chỉnh prompt và tệp bài ' + (i + 1)}
              onClick={() => setCustomizing(i)}>
              <span className="hidden sm:inline">Tùy chỉnh</span>
              <SlidersHorizontal className="size-4" aria-hidden="true" />
            </button>}
          </div>
          {single && <div className="pt-3">{renderTool(i)}</div>}
        </li>;
      })}
    </ol>
    {videos > 0 && <p className="text-pretty text-xs text-on-surface-variant">Video dọc 9:16 · 720p · 6 giây. {platforms.includes('TikTok') && 'Bạn cần duyệt video TikTok trước khi đăng.'}</p>}
    {customizing !== null && <MarketingDialog open labelledBy={id} onClose={() => setCustomizing(null)} className="p-2 sm:p-4">
      <section className="flex max-h-full w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-outline-variant bg-surface-container-lowest text-on-surface shadow-xl">
        <header className="flex shrink-0 items-center justify-between gap-2 border-b border-outline-variant p-3 sm:px-5">
          <div className="min-w-0">
            <h3 id={id} className="text-balance text-base font-semibold">Tùy chỉnh bài {customizing + 1}</h3>
            <p className="text-xs tabular-nums text-on-surface-variant">{posts[customizing]}</p>
          </div>
          <button type="button" className={control} aria-label="Đóng tùy chỉnh" onClick={() => setCustomizing(null)}>
            <X size={18} aria-hidden="true" />
          </button>
        </header>
        <div className="min-h-0 overflow-y-auto overscroll-contain p-3 sm:p-5">
          {renderTool(customizing)}
          <p className="mt-2 text-pretty text-xs text-on-surface-variant">Thay đổi được giữ khi đóng cửa sổ này. Chọn “Áp dụng thiết lập” trong AI Studio để lưu.</p>
        </div>
      </section>
    </MarketingDialog>}
  </section>;
}
