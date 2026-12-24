import { sourceForPosting, type PostSource } from './CampaignPostSource';
import { studioMedium } from '../../../../../../shared/marketing-suite/campaign-studio';
import { planNames, StudioReferenceImages, type StudioPlans } from './CampaignStudioPlanForm';
import type { PostLocks } from './campaignMediaAssignments';
import { lazy, Suspense, useId, useState } from 'react';
import { StyledSelect } from '../../../../../components/common/StyledSelect';
import { X, ChevronLeft, ChevronRight, SlidersHorizontal } from 'lucide-react';
import { cn } from '../../../../student-management/lib/utils';
import { MarketingDialog } from '../../../shared/components/common/MarketingDialog';
import { CampaignAiMediaChoices, type StudioWeek } from './CampaignAiMediaChoices';
import { CampaignMediaPicker } from './CampaignMediaPicker';
import { StudioPostContext, type StudioPostResult } from '../../../../../components/common/StudioPostContext';
import { fileType, MediaPreview, studioFile, type PostFiles } from './campaignMediaFiles';
import { CampaignStudioTools } from '../../../../../components/common/CampaignStudioTools';

const Studio = lazy(() => import('../../../../../components/common/AssistantStudio')
  .then(module => ({ default: module.AssistantStudio })));
const action = 'inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg border border-outline-variant px-2.5 text-xs font-medium hover:bg-surface-container focus-visible:outline-2 focus-visible:outline-primary';
const primary = 'min-h-10 rounded-lg bg-primary px-4 text-sm font-medium text-on-primary enabled:hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50';
type Ratio = '1:1' | '9:16' | '16:9';
type Medium = 'image' | 'video';

function planForPost(template: StudioPlans[number], post: number, platform: string, source?: PostSource) {
  const medium = studioMedium(template.tool);
  if (platform === 'TikTok' && medium !== 'video') return;
  if (platform === 'Zalo' && medium !== 'image') return;
  const ref = source?.reference;
  const plan = { ...template, post };
  if (platform === 'TikTok' && plan.tool === 'video') plan.ratio = '9:16';
  if (!ref) return plan;
  if (plan.tool === 'image-motion') {
    if (ref.kind === 'video' && !['video/mp4', 'video/quicktime'].includes(ref.mime)) return;
    plan.refs = plan.refs?.map(item => item.kind === ref.kind ? ref : item);
  } else if (plan.tool === 'video' || (ref.kind === 'image' && (plan.tool === 'image' || plan.tool === 'edit-image'))) {
    plan.refs = [ref];
  } else if (ref.kind === 'video') return;
  return plan;
}

export function CampaignStudioDialog(props: {
  locked?: PostLocks;
  weeks: StudioWeek[]; posts: string[]; platforms: string[]; types: Medium[]; ratio: Ratio; files: PostFiles;
  initialPost?: number;
  sources?: Record<number, PostSource>;
  singlePost: boolean; canUseVisualTools?: boolean; credits?: Record<number, number>;
  canUseMarketingTools: boolean; close: () => void;
  plans?: StudioPlans;
  fill?: boolean;
  apply: (types: Medium[], ratio: Ratio, files: PostFiles, plans?: StudioPlans, fill?: boolean, stayOpen?: boolean) => void;
}) {
  const title = useId();
  const toolTitle = useId();
  const [plans, setPlans] = useState<StudioPlans>(props.plans || {});
  const [fill, setFill] = useState(!!props.fill);

  const [ratio, setRatio] = useState(props.ratio);
  const [types, setTypes] = useState(() => props.types.map((type, i) => {
    const first = props.files[i + 1]?.[0];
    return first && props.platforms[i % props.platforms.length] === 'Facebook'
      ? fileType(first) === 'video' ? 'video' as const : 'image' as const : type;
  }));
  const [index, setIndex] = useState(() => {
    if (props.initialPost && props.posts[props.initialPost - 1]) return props.initialPost - 1;
    const free = props.posts.findIndex((_, i) => !props.locked?.has(i + 1) && !props.files[i + 1]?.length && !plans[i + 1]);
    return free >= 0 ? free : Math.max(0, props.posts.findIndex((_, i) => !props.locked?.has(i + 1)));
  });
  const bulk = !props.singlePost && props.initialPost === 0;
  const [overrides, setOverrides] = useState(new Set<number>());
  const [templatePost, setTemplatePost] = useState<number>();
  const [automatic, setAutomatic] = useState(false);
  const [toolKind, setToolKind] = useState<Medium>('image');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [files, setFiles] = useState(props.files);
  const [studio, setStudio] = useState<number | null>(null);
  const [picker, setPicker] = useState<number | null>(null);
  const [tool, setTool] = useState('');
  const [directToolId, setDirectToolId] = useState<string | null>(null);
  const post = index + 1;
  const platform = props.platforms[index % props.platforms.length];
  const locked = props.locked?.get(post);
  const source = props.sources?.[post];
  const videoOnly = platform === 'TikTok' || source?.kind === 'video';
  const attached = files[post] || [];
  function savePlan(value?: StudioPlans[number]) {
    const next = { ...plans };
    const nextTypes = [...types];
    if (value) {
      next[post] = value;
      nextTypes[index] = studioMedium(value.tool);
    } else delete next[post];
    setPlans(next);
    setTypes(nextTypes);
    setStudio(null);
    if (bulk) {
      if (value && !templatePost) setTemplatePost(post);
      if (templatePost && templatePost !== post) setOverrides(previous => new Set(previous).add(post));
      if (!value && templatePost === post) {
        setTemplatePost(undefined);
        setOverrides(new Set());
      }
    } else props.apply(nextTypes, ratio, files, next, fill, !props.singlePost || !value);
  }
  const template = templatePost && plans[templatePost];
  const appliedPlans = { ...plans };
  const appliedTypes = [...types];
  let affected = 0;
  if (template) {
    props.posts.forEach((_, i) => {
      const target = i + 1;
      if (props.locked?.has(target) || files[target]?.length) return;
      const individual = target === templatePost || overrides.has(target);
      const plan = individual ? plans[target] : planForPost(template, target, props.platforms[i % props.platforms.length], props.sources?.[target]);
      if (!plan) return;
      appliedPlans[target] = plan;
      appliedTypes[i] = studioMedium(plan.tool);
      affected++;
    });
  }
  const options = props.posts.map((label, i) => {
    const status = props.locked?.get(i + 1) || (files[i + 1]?.length ? 'Đã gắn ' + files[i + 1].length + ' tệp' : appliedPlans[i + 1] ? planNames[appliedPlans[i + 1].tool] + ' · Đã cấu hình' : fill ? 'Tự động' : 'Chưa gắn');
    return { value: String(i + 1), label: 'Bài ' + (i + 1) + ' · ' + label + ' · ' + status };
  });
  function choosePost(i: number) {

    setIndex(i);
    setAutomatic(false);
    setError('');
  }
  function assign(i: number, items: PostFiles[number]) {
    if (props.locked?.has(i + 1)) return;
    const next = { ...files };
    if (items.length) next[i + 1] = items;
    else delete next[i + 1];
    const nextTypes = [...types];
    if (items.length) nextTypes[i] = fileType(items[0]) === 'video' ? 'video' : 'image';
    if (props.singlePost) {
      props.apply(nextTypes, ratio, next);
      return;
    }
    setTypes(nextTypes);
    setFiles(next);
    setStudio(null);
  }
  async function selectResult(item: StudioPostResult) {
    if (studio === null || saving || props.locked?.has(studio + 1)) return;
    setSaving(true);
    setError('');
    try {
      const localFile = await studioFile(item, props.platforms[studio % props.platforms.length] === 'Zalo');
      assign(studio, [{ _id: crypto.randomUUID(), name: localFile.name, localFile, kind: item.kind }]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không thể chọn kết quả AI.');
    } finally {
      setSaving(false);
    }
  }
  return <MarketingDialog open labelledBy={title} onClose={props.close} className="p-2 sm:p-4">
    <section className="flex max-h-full w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-outline-variant bg-surface-container-lowest text-on-surface shadow-xl">
      <header className="flex shrink-0 items-center justify-between gap-2 border-b border-outline-variant p-3 sm:px-5">
        <h2 id={title} className="text-balance text-lg font-semibold">AI Studio</h2>
        <button type="button" aria-label="Đóng AI Studio" onClick={props.close} className={action}>
          <X size={18} aria-hidden="true" />
        </button>
      </header>
      {!props.singlePost && <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-outline-variant bg-surface-container-low px-3 py-2 sm:px-5">
        {!automatic && <div className="flex w-full min-w-0 flex-1 items-center gap-1">
          <button type="button" className={action} disabled={index === 0} aria-label="Bài trước" onClick={() => choosePost(index - 1)}>
            <ChevronLeft size={16} aria-hidden="true" />
          </button>
          <div className="min-w-0 flex-1">
            <StyledSelect ariaLabel="Chọn bài đăng" options={options} value={String(post)} searchable={options.length > 7}
              searchPlaceholder="Tìm theo bài, ngày hoặc nền tảng" onChange={value => choosePost(Number(value) - 1)} />
          </div>
          <button type="button" className={action} disabled={post >= options.length} aria-label="Bài sau" onClick={() => choosePost(index + 1)}>
            <ChevronRight size={16} aria-hidden="true" />
          </button>
        </div>}
        <button type="button" className={cn(action, 'w-full bg-surface-container-lowest sm:w-auto')} onClick={() => {  setAutomatic(!automatic); }}>
          {automatic ? <ChevronLeft size={16} aria-hidden="true" /> : <SlidersHorizontal size={16} aria-hidden="true" />}
          {automatic ? 'Quay lại công cụ' : 'Thiết lập tự động'}
        </button>
      </div>}
      <div key={automatic ? 'settings' : post} className="min-h-0 overflow-y-auto overscroll-contain p-3 sm:p-5">
        {automatic ? (
          <CampaignAiMediaChoices sources={props.sources} locked={props.locked} weeks={props.weeks} posts={props.posts} platforms={props.platforms} types={appliedTypes} onChange={next => { setTypes(next); setFill(true); }}
            postStatus={i => files[i + 1]?.length ? files[i + 1].length + ' tệp' : appliedPlans[i + 1] ? planNames[appliedPlans[i + 1].tool] + ' · Đã cấu hình' : ''}
            onEdit={choosePost} ratio={ratio} onRatioChange={next => { setRatio(next); setFill(true); }} disabled={false} />
        ) : locked ? <p role="status" className="text-pretty text-sm">
          Bài {post} · {locked}. {source?.kind === 'video' && !source.reference ? 'Chọn video tối đa 15 MB để dùng AI.' : 'Gỡ trong mục đã gán trước khi chọn media khác.'}
        </p> : attached.length ? <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <p role="status" className="mr-auto text-sm font-medium">Bài {post} · Đã gắn {attached.length} tệp</p>
            <button type="button" className={action} onClick={() => setPicker(index)} aria-haspopup="dialog">Sửa tệp</button>
            <button type="button" className={action} onClick={() => assign(index, [])}>Gỡ tệp</button>
          </div>
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {attached.map(item => <li key={item._id} className="min-w-0 space-y-1">
              <div className="grid aspect-video place-items-center overflow-hidden rounded-lg bg-surface-container-low"><MediaPreview item={item} /></div>
              <p className="truncate text-xs text-on-surface-variant">{item.name}</p>
            </li>)}
          </ul>
        </div> : <>
          {(!props.singlePost || appliedPlans[post]) && <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
            {appliedPlans[post] ? <>
              <StudioReferenceImages plan={appliedPlans[post]} />
              <strong>{planNames[appliedPlans[post].tool]} · Đã lưu{props.credits?.[post] != null && ' · ' + props.credits[post] + ' Credit'}</strong>
              <button type="button" className={action} onClick={() => savePlan()}>Gỡ cấu hình</button>
              <span>Chọn lại công cụ để sửa hoặc lưu công cụ khác để thay thế.</span>
            </> : bulk && !template ? 'Chọn công cụ để thiết lập cho tất cả bài phù hợp.' : 'Chọn công cụ để thiết lập cho bài ' + post + '. AI chỉ chạy khi bạn xác nhận tạo chiến dịch.'}
          </div>}
          <CampaignStudioTools canUseVisualTools={props.canUseVisualTools} embedded canUseMarketingTools={props.canUseMarketingTools}
            campaignKind={videoOnly ? 'video' : platform === 'Zalo' ? 'image' : undefined}
            videoSourceMime={source?.kind === 'video' ? source.reference?.mime : undefined}
            onSelect={chosen => {
              setToolKind(chosen.category === 'Video' ? 'video' : 'image');
              setDirectToolId(chosen.id);
              setTool(chosen.title);
              setError('');
              setStudio(index);
            }} />
        </>}
      </div>
      {!props.singlePost && <footer className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-outline-variant p-3 sm:px-5">
        {template && <span role="status" className="mr-auto text-sm tabular-nums">Áp dụng cho {affected}/{props.posts.length} bài</span>}
        <button type="button" onClick={() => props.apply(appliedTypes, ratio, files, appliedPlans, fill || (automatic && !template))} className={primary}>Áp dụng thiết lập</button>
      </footer>}
    </section>
    {studio !== null && <MarketingDialog open labelledBy={toolTitle} onClose={() => { if (!saving) setStudio(null); }} className="p-2 sm:p-4">
      <section className={cn('flex max-h-full w-full max-w-6xl flex-col overflow-hidden rounded-2xl bg-surface-container-lowest text-on-surface', tool && 'h-full')}>
        <header className="flex items-center justify-between gap-2 border-b border-outline-variant p-3">
          <h3 id={toolTitle} className="text-balance font-semibold">Bài {studio + 1} · {tool || (types[studio] === 'image' ? 'Chọn công cụ tạo ảnh' : 'Chọn công cụ tạo video')}</h3>
          <button type="button" className={action} disabled={saving} aria-label="Đóng công cụ" onClick={() => setStudio(null)}><X size={18} aria-hidden="true" /></button>
        </header>
        <Suspense fallback={<p className="p-4 text-sm" role="status">Đang mở công cụ…</p>}>
          <StudioPostContext.Provider value={{ batch: { post, current: appliedPlans[post], source: source?.reference, save: savePlan }, prompt: '',
            vertical: props.platforms[studio % props.platforms.length] === 'TikTok', select: selectResult }}>
            <Studio canUseVisualTools={props.canUseVisualTools} campaignMedia campaignKind={toolKind} canUseMarketingTools={props.canUseMarketingTools}
              initialToolRequest={directToolId ? { toolId: directToolId, requestId: 1 } : undefined}
              onCampaignTool={name => {
                if (!name) setStudio(null);
                else setTool(name);
              }} />
          </StudioPostContext.Provider>
        </Suspense>
        <footer className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-outline-variant p-3">
          {error ? <p role="alert" className="text-sm text-error">{error}</p> :
            <p role="status" className="text-pretty text-xs text-on-surface-variant">{props.singlePost ? 'Lưu cấu hình chưa trừ Credit. AI sẽ tạo media khi bạn xác nhận tạo bài.' : 'Bài ' + post + ' · Lưu cấu hình chưa trừ Credit.'}</p>}
        </footer>
      </section>
    </MarketingDialog>}
    {picker !== null && <CampaignMediaPicker title={'Bài ' + (picker + 1) + ' · ' + props.posts[picker]}
      initial={files[picker + 1] ?? sourceForPosting(props.sources?.[picker + 1], platform)}
      videoOnly={videoOnly}
      imageOnly={platform === 'Zalo'}
      onClose={() => setPicker(null)} onConfirm={items => assign(picker, items)} />}
  </MarketingDialog>;
}
