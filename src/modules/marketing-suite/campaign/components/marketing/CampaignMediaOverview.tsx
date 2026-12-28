import { hasVideoSource, type VideoDraft } from './CampaignRenderVideos';
import { CampaignWeekButtons } from './CampaignWeeks';
import type { StudioWeek } from './CampaignAiMediaChoices';
import { useState, type ReactNode } from 'react';
import { CalendarDays, Clock, CircleCheck, Clapperboard, Pencil } from 'lucide-react';
import { cn } from '../../../../student-management/lib/utils';
import { AiCreateIllustration, IgenAiIcon, VideoEditIllustration } from './CampaignMediaIllustrations';
import { planNames, StudioReferenceImages, type StudioPlans } from './CampaignStudioPlanForm';
import { CampaignPostSource, videoWithoutAI, type PostSource } from './CampaignPostSource';
import { MediaPreview, type PostFiles } from './campaignMediaFiles';

export function CampaignMediaOverview({ videoRows, sources, changeSource, schedule, weeks, platforms, upload, posts, owners, locked, files, plans, custom, credits, busy, single, textOnly, openStudio, editVideo, remove }: {
  videoRows?: ReadonlyMap<number, VideoDraft>;
  sources?: Record<number, PostSource>; changeSource?: (post: number, source?: PostSource) => void;
  weeks: StudioWeek[]; schedule: { date: string; time: string }[]; platforms: string[];
  upload: (post: number, chooseSource?: () => void, visualCard?: boolean) => ReactNode;
  locked?: ReadonlyMap<number, string>;
  posts: string[]; owners: ReadonlyMap<number, string>; files: PostFiles; plans: StudioPlans[number][];
  custom: StudioPlans; credits: Record<number, number>; busy: boolean; single: boolean; textOnly?: boolean;
  openStudio: (post: number) => void; editVideo: (post?: number) => void; remove: (post: number) => void;
}) {
  const [week, setWeek] = useState(0);
  const current = weeks[week] ? week : 0;
  const { start, end } = weeks[current] ?? { start: 0, end: posts.length };
  const ai = new Map(plans.map(plan => [plan.post, plan]));
  const rows = posts.slice(start, end).map((label, i) => {
    const post = start + i + 1;
    const owner = owners.get(post);
    const plan = ai.get(post);
    return { post, label, owner, plan };
  });
  const count = posts.filter((_, i) => files[i + 1]?.length || (owners.has(i + 1) && (!videoRows?.has(i + 1) || hasVideoSource(videoRows.get(i + 1)!))) || ai.has(i + 1)).length;
  const control = single
    ? 'inline-flex min-h-11 flex-col items-center justify-center gap-1.5 rounded-lg border border-outline-variant bg-surface-container-lowest px-2 text-sm font-medium hover:bg-surface-container focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-50 sm:flex-row sm:px-3'
    : 'inline-flex min-h-9 cursor-pointer flex-col items-center justify-center gap-1.5 rounded-lg border border-outline-variant bg-surface-container-lowest px-2.5 text-xs font-medium text-on-surface transition-colors hover:border-primary/40 hover:bg-primary/5 focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-50 sm:flex-row';
  const visualCardClass = 'flex h-full w-full flex-col overflow-hidden rounded-xl border border-outline-variant bg-surface-container-lowest text-center text-on-surface enabled:hover:border-primary enabled:hover:bg-primary/5 focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-50';
  return <section aria-label="Media theo bài đăng" className={cn('min-w-0 text-sm',
    single ? 'mx-4 mb-4 overflow-hidden rounded-xl border border-outline-variant sm:mx-6' : 'bg-surface')}>
    {!single && <div className="space-y-2 border-b border-outline-variant bg-surface-container-lowest px-4 py-2.5 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
          <h3 className="text-balance text-base font-semibold text-on-surface">Chọn ảnh hoặc video cho từng bài</h3>
          {weeks.length === 1 && <span className="text-xs tabular-nums text-on-surface-variant">{weeks[0].range}</span>}
        </div>
        <span role="status" className="rounded-full bg-surface-container-low px-2.5 py-0.5 text-xs font-medium tabular-nums text-on-surface-variant">Đã chọn {count}/{posts.length} bài</span>
      </div>
      {weeks.length > 1 && <CampaignWeekButtons ranges={weeks.map(item => item.range)} current={current} onChange={setWeek} />}
    </div>}
    {!rows.length && <p className="p-4 text-center text-pretty text-on-surface-variant">
      Tuần này chưa có bài đăng. Chọn “Quay lại” để thêm giờ đăng.
    </p>}
    <ol key={current} aria-label={single ? 'Ảnh và video' : 'Media theo lịch đăng'} className={cn(!single && 'px-3 pb-4 sm:px-6')}>
      {rows.map(({ post, label, owner, plan }, index) => {
        const slot = single ? undefined : schedule[post - 1];
        const platform = platforms[(post - 1) % platforms.length];
        const showDay = slot && (!index || schedule[post - 2].date !== slot.date);
        const endDay = slot && (index === rows.length - 1 || schedule[post].date !== slot.date);
        const names = owner && files[post]?.map(file => file.name).join(', ');
        const video = !names && (!!owner || (!plan && locked?.has(post)));
        const assigned = !!(owner || plan || video);
        const allowSource = !owner && !video && !custom[post];
        const videoRow = video ? videoRows?.get(post) : undefined;
        const imagePlan = !owner && plan?.tool === 'image' ? plan : undefined;
        const canUseAI = !locked?.has(post) && !videoWithoutAI(sources?.[post]);
        const canCreateVideo = allowSource && platform !== 'Zalo';
        const showSingleVisualGrid = single && !assigned && !sources?.[post] && !videoRow && !imagePlan;
        const actions = <div role="group" aria-label={'Thiết lập media bài ' + post}
          className={cn('flex flex-wrap items-center gap-2', !assigned && 'grid w-full sm:flex sm:w-auto', canUseAI && canCreateVideo && 'grid-cols-2')}>
          {canUseAI && <button type="button" disabled={busy} aria-haspopup="dialog" className={control}
            aria-label={(plan ? 'Sửa AI cho bài ' : 'Nhờ AI tạo cho bài ') + post}
            onClick={() => openStudio(post)}><IgenAiIcon size={17} className="text-primary" />{plan ? 'Sửa AI' : 'Nhờ AI tạo'}</button>}
          {names && locked?.has(post) && upload(post)}
          {(video || canCreateVideo) && <button type="button" disabled={busy}
            aria-haspopup="dialog" className={control} aria-label={(video ? 'Sửa video cho bài ' : 'Dựng video cho bài ') + post}
            onClick={() => editVideo(post)}><Clapperboard size={17} aria-hidden="true" />{video ? 'Sửa video' : 'Dựng video'}</button>}
          {names && <button type="button" disabled={busy} aria-label={'Gỡ tệp khỏi bài ' + post} className={control} onClick={() => remove(post)}>Gỡ tệp</button>}
        </div>;
        const rowClass = cn('bg-surface-container-lowest', !single && 'border-x border-b border-outline-variant',
          showDay && 'mt-2.5 rounded-t-xl border-t', endDay && 'rounded-b-xl');
        const content = <>
          {showDay && <h4 className="flex items-center gap-1.5 rounded-t-xl border-b border-outline-variant bg-surface-container-low/70 px-3 py-1.5 text-balance text-xs font-semibold tabular-nums text-on-surface-variant sm:px-4">
            <CalendarDays size={14} className="text-primary" aria-hidden="true" />
            {new Date(slot.date).toLocaleDateString('vi-VN', { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' })}
          </h4>}
          <div className="px-3 sm:px-4">
            <div className={cn('flex flex-wrap items-center justify-between gap-2', single ? 'py-3' : 'py-2', showSingleVisualGrid && 'pb-2')}>
              <div className="min-w-0 flex-auto basis-48 tabular-nums">
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                  <strong className={cn('font-semibold', single ? 'text-base' : 'text-sm')}>Bài {post}</strong>
                  {slot && <time className="inline-flex items-center gap-1 text-sm font-semibold text-on-surface"><Clock size={14} className="text-on-surface-variant" aria-hidden="true" />{slot.time}</time>}
                  <span className="inline-flex items-center gap-1.5 text-sm text-on-surface-variant">
                    <img
                      src={platform === 'Zalo' ? '/marketing-suite/zalo-logo.svg' : platform === 'TikTok' ? '/marketing-suite/tiktok-logo.svg' : '/marketing-suite/facebook-logo.svg'}
                      alt=""
                      className={cn('size-4 object-contain', platform === 'TikTok' && '[.dark_&]:invert')}
                    />
                    {slot ? platform : label}
                  </span>
                </div>
                {assigned && <p className="mt-1 flex items-center gap-1 text-pretty text-on-surface-variant">
                  <CircleCheck size={16} className="shrink-0" aria-hidden="true" />
                  {plan ? (plan.tool === 'image' ? 'Ảnh AI' : plan.tool === 'video' ? 'Video AI' : 'AI · ' + planNames[plan.tool])
                    : owner || locked?.get(post)}
                  {plan && credits[post] != null && <span> · {credits[post].toLocaleString('vi-VN')} Credit</span>}
                </p>}
              </div>
              {names && <div className="size-12 overflow-hidden rounded-lg" title={names}><MediaPreview item={files[post][0]} thumbnail /></div>}
              {!names && plan && (!allowSource || imagePlan) && <StudioReferenceImages plan={plan} />}
              {!showSingleVisualGrid && (assigned ? <details key={owner || plan?.tool || 'draft'} className="open:w-full">
                <summary className={cn(control, 'cursor-pointer list-none flex-row')} aria-label={'Thay đổi bài ' + post}>
                  <Pencil size={16} aria-hidden="true" />Thay đổi
                </summary>
                <div className="mt-2">{actions}</div>
              </details> : actions)}
            </div>
          </div>
        </>;
        if (showSingleVisualGrid) {
          return <CampaignPostSource
            videoRow={videoRow}
            imagePlan={imagePlan}
            key={post}
            className={cn(rowClass, textOnly && 'opacity-70')}
            post={post}
            platform={platform}
            busy={busy}
            source={sources?.[post]}
            picker={choose => (
              <div
                role="group"
                aria-label={'Thiết lập media bài ' + post}
                className={cn('grid w-full grid-cols-1 gap-3.5', canUseAI && canCreateVideo ? 'sm:grid-cols-3' : 'sm:grid-cols-2')}
              >
                {upload(post, choose, true)}
                {canUseAI && (
                  <button
                    type="button"
                    disabled={busy}
                    aria-haspopup="dialog"
                    className={visualCardClass}
                    aria-label={'Nhờ AI tạo cho bài ' + post}
                    onClick={() => openStudio(post)}
                  >
                    <AiCreateIllustration />
                    <span className="flex flex-1 items-center justify-center px-2.5 py-2.5 text-balance text-sm font-semibold text-on-surface">Nhờ AI tạo</span>
                  </button>
                )}
                {canCreateVideo && (
                  <button
                    type="button"
                    disabled={busy}
                    aria-haspopup="dialog"
                    className={visualCardClass}
                    aria-label={'Dựng video cho bài ' + post}
                    onClick={() => editVideo(post)}
                  >
                    <VideoEditIllustration />
                    <span className="flex flex-1 items-center justify-center px-2.5 py-2.5 text-balance text-sm font-semibold text-on-surface">Dựng video</span>
                  </button>
                )}
              </div>
            )}
            change={value => changeSource?.(post, value)}
          >
            {content}
          </CampaignPostSource>;
        }
        return allowSource || imagePlan || videoRow ? <CampaignPostSource videoRow={videoRow} imagePlan={imagePlan} key={post} className={rowClass} post={post} platform={platform}
          busy={busy} source={sources?.[post]} picker={choose => upload(post, choose)}
          change={value => changeSource?.(post, value)}>{content}</CampaignPostSource>
          : <li key={post} className={rowClass}>{content}</li>;
      })}
    </ol>
  </section>;
}
