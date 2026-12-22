import { useState } from 'react';
import { CircleCheck, CircleDashed, Sparkles, Clapperboard, FolderOpen } from 'lucide-react';
import { cn } from '../../../../student-management/lib/utils';
import { planNames, type StudioPlans } from './CampaignStudioPlanForm';
import type { PostFiles } from './campaignMediaFiles';

type Filter = 'assigned' | 'ai' | 'empty';
const filters = [
  { key: 'assigned', title: 'Đã gán', icon: CircleCheck },
  { key: 'ai', title: 'AI sẽ tạo', icon: Sparkles },
  { key: 'empty', title: 'Còn trống', icon: CircleDashed },
] as const;

export function CampaignMediaOverview({ posts, owners, locked, files, plans, custom, credits, busy, single, openStudio, editVideo, remove }: {
  locked?: ReadonlyMap<number, string>;
  posts: string[]; owners: ReadonlyMap<number, string>; files: PostFiles; plans: StudioPlans[number][];
  custom: StudioPlans; credits: Record<number, number>; busy: boolean; single: boolean;
  openStudio: (post: number) => void; editVideo: () => void; remove: (post: number) => void;
}) {
  const [filter, setFilter] = useState<Filter | null>(null);
  const ai = new Map(plans.map(plan => [plan.post, plan]));
  const rows = posts.map((label, i) => {
    const post = i + 1;
    const owner = owners.get(post);
    const plan = ai.get(post);
    const status: Filter = owner ? 'assigned' : plan ? 'ai' : 'empty';
    return { post, label, owner, plan, status };
  });
  const counts = { assigned: owners.size, ai: ai.size, empty: rows.length - owners.size - ai.size };
  const active = filter && counts[filter] ? filter : null;
  const visible = active ? rows.filter(row => row.status === active) : rows;
  const action = 'min-h-9 shrink-0 rounded-lg px-2 text-xs font-medium text-on-surface hover:bg-surface-container focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-50';
  return <section aria-label="Media theo bài đăng" className={cn('min-w-0 text-sm',
    single ? 'mx-4 mb-4 overflow-hidden rounded-xl border border-outline-variant sm:mx-6' :
      'flex min-h-0 flex-col border-t border-outline-variant bg-surface md:col-span-5 md:col-start-8 md:row-span-3 md:row-start-1 md:border-t-0 md:border-l')}>
    {!single && <div className="flex items-center justify-between gap-2 px-4 py-4 lg:px-5">
      <h3 className="text-balance text-base font-semibold">Media theo bài đăng</h3>
      <span className="text-xs font-medium tabular-nums text-on-surface-variant">{counts.assigned + counts.ai}/{posts.length} bài</span>
    </div>}
    {!single && <div role="group" aria-label="Lọc theo trạng thái media" className="grid grid-cols-3 gap-1.5 px-3 pb-4 lg:px-5">
      {filters.map(({ key, title, icon: Icon }) => <button type="button" key={key}
        disabled={!counts[key]} aria-pressed={active === key} onClick={() => setFilter(active === key ? null : key)}
        className={cn('flex min-h-11 flex-col items-center justify-center gap-1 rounded-lg border py-1.5 text-xs focus-visible:outline-2 focus-visible:outline-primary disabled:text-on-surface-variant lg:flex-row lg:gap-2',
          active === key ? 'border-primary bg-primary/10' : 'border-outline-variant bg-surface-container-lowest enabled:hover:bg-surface-container-low')}>
        <span className="inline-flex items-center gap-1.5 text-sm font-semibold tabular-nums">
          <Icon size={15} aria-hidden="true" className={key === 'ai' ? 'text-primary' : 'text-on-surface-variant'} />{counts[key]}
        </span>{title}
      </button>)}
    </div>}
    {!visible.length && <p className="border-t border-outline-variant px-3 py-4 text-center text-pretty text-sm text-on-surface-variant">
      Chưa có bài nào được gán media.
    </p>}
    {!!visible.length && <ol key={active ?? 'all'} aria-label="Media theo lịch đăng" tabIndex={0}
      className={cn('min-h-0 md:overflow-y-auto md:overscroll-contain focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary',
        !single && 'border-t border-outline-variant px-3 py-2 md:flex-1 lg:px-5')}>
      {visible.map(({ post, label, owner, plan }) => {
        const names = files[post]?.map(file => file.name).join(', ');
        const draft = !owner && !plan && locked?.get(post);
        const Icon = plan ? Sparkles : names ? FolderOpen : owner || draft ? Clapperboard : CircleDashed;
        const detail = plan ? [custom[post] ? 'AI Studio' : 'AI tự động', planNames[plan.tool],
          plan.ratio === 'original' ? '' : plan.ratio, plan.tool === 'video' ? plan.duration + ' giây · ' + plan.resolution : '',
          plan.tool === 'image' && (plan.count ?? 1) > 1 ? plan.count + ' ảnh' : ''].filter(Boolean).join(' · ') : owner || draft || 'Chưa gán media';
        return <li key={post} className={cn('relative flex items-start gap-2 py-3', single ? 'px-3' :
          'before:absolute before:inset-y-0 before:left-3 before:w-px before:bg-outline-variant first:before:top-6 last:before:bottom-auto last:before:h-6 only:before:hidden')}>
          <span className={cn('relative grid size-6 shrink-0 place-items-center rounded-full bg-surface ring-4 ring-surface',
            plan ? 'text-primary' : 'text-on-surface-variant')}>
            <Icon size={16} aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1 tabular-nums">
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <strong className="font-semibold">Bài {post}</strong>
              <span className="text-xs text-on-surface-variant">{label}</span>
            </div>
            <div className={cn("mt-1 text-pretty text-xs", owner || plan ? "font-medium text-on-surface" : "text-on-surface-variant")}>{detail}</div>
            {names && <div title={names} className="truncate text-xs text-on-surface-variant">{names}</div>}
          </div>
          <div className="flex shrink-0 flex-col items-end">
            {plan && credits[post] != null && <span className="text-xs font-medium tabular-nums">{credits[post].toLocaleString('vi-VN')} Credit</span>}
            {names ? <button type="button" disabled={busy} aria-label={'Gỡ tệp khỏi bài ' + post} className={action} onClick={() => remove(post)}>Gỡ tệp</button>
              : owner || draft ? <button type="button" disabled={busy} aria-haspopup="dialog" className={action} onClick={editVideo}>Sửa video</button>
              : <button type="button" disabled={busy} aria-haspopup="dialog" className={action}
                aria-label={(plan ? 'Sửa AI cho bài ' : 'Chọn AI cho bài ') + post}
                onClick={() => openStudio(post)}>{plan ? 'Sửa AI' : 'Chọn AI'}</button>}
          </div>
        </li>;
      })}
    </ol>}
  </section>;
}
