import { useState } from 'react';
import { ChevronLeft, ChevronRight, Image, Video } from 'lucide-react';
import { cn } from '../../../../student-management/lib/utils';

type MediaType = 'image' | 'video';
const modes = [
  { type: 'image', title: 'Ảnh', Icon: Image },
  { type: 'video', title: 'Video', Icon: Video },
] as const;
const control = 'inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg px-2.5 text-xs font-medium hover:bg-surface-container disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-primary';

export function CampaignAiMediaChoices({ posts, platforms, types, onChange, disabled }: {
  posts: string[];
  platforms: string[];
  types: MediaType[];
  onChange: (types: MediaType[]) => void;
  disabled: boolean;
}) {
  const [start, setStart] = useState(0);
  const videos = types.filter(type => type === 'video').length;
  const end = Math.min(posts.length, start + 7);
  const isTikTok = (i: number) => platforms[i % platforms.length] === 'TikTok';
  return <section aria-label="Loại media AI từng bài" className="space-y-3 pt-2">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h4 className="text-sm font-semibold">Media AI theo bài</h4>
      <span role="status" className="text-sm tabular-nums text-on-surface-variant">{posts.length - videos} ảnh · {videos} video</span>
    </div>
    {platforms.includes('Facebook') && posts.length > 1 && <div className="flex flex-wrap items-center gap-2">
      <span className="text-xs text-on-surface-variant">Tất cả bài Facebook</span>
      {modes.map(({ type, title }) => <button key={type} type="button" disabled={disabled}
        aria-label={'Chọn ' + title.toLowerCase() + ' cho tất cả bài Facebook'}
        onClick={() => onChange(types.map((current, index) => isTikTok(index) ? current : type))}
        className={cn(control, 'border border-outline-variant')}>{title}</button>)}
    </div>}
    <ol start={start + 1} className="divide-y divide-outline-variant border-y border-outline-variant">
      {posts.slice(start, end).map((label, offset) => {
        const i = start + offset;
        return <li key={i} className="flex flex-wrap items-center justify-between gap-2 py-2">
          <div>
            <p className="text-sm font-medium">Bài {i + 1}</p>
            <p className="text-xs tabular-nums text-on-surface-variant">{label}</p>
          </div>
          {isTikTok(i) ? <span className="inline-flex items-center gap-1.5 text-xs font-medium"><Video size={16} aria-hidden="true" />Chỉ video</span> :
            <div role="group" aria-label={'Loại media bài ' + (i + 1)} className="inline-flex rounded-xl bg-surface-container-low p-1">
              {modes.map(({ type, title, Icon }) => <button key={type} type="button" aria-pressed={types[i] === type} disabled={disabled}
                onClick={() => onChange(types.map((current, index) => index === i ? type : current))}
                className={cn(control, types[i] === type && 'bg-surface-container-lowest text-on-surface shadow-sm ring-1 ring-primary')}>
                <Icon size={15} aria-hidden="true" />{title}
              </button>)}
            </div>}
        </li>;
      })}
    </ol>
    {posts.length > 7 && <div className="flex items-center justify-between">
      <span aria-live="polite" className="text-xs tabular-nums">Bài {start + 1} – {end} trong {posts.length} bài</span>
      <div className="flex gap-1">
        <button type="button" className={control} disabled={start === 0} aria-label="Trang trước" onClick={() => setStart(start - 7)}><ChevronLeft size={16} aria-hidden="true" /></button>
        <button type="button" className={control} disabled={end === posts.length} aria-label="Trang sau" onClick={() => setStart(end)}><ChevronRight size={16} aria-hidden="true" /></button>
      </div>
    </div>}
    {videos > 0 && <p className="text-pretty text-xs text-on-surface-variant">AI tạo video dọc 9:16, mỗi video dài 6 giây. {platforms.includes('TikTok') && 'Bạn cần duyệt video TikTok trước khi đăng.'}</p>}
  </section>;
}
