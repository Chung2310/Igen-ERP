import { lazy, Suspense, useId, useState } from 'react';
import { X, WandSparkles, FolderOpen } from 'lucide-react';
import { cn } from '../../../../student-management/lib/utils';
import { MarketingDialog } from '../../../shared/components/common/MarketingDialog';
import { CampaignAiMediaChoices, type StudioWeek } from './CampaignAiMediaChoices';
import { CampaignMediaPicker } from './CampaignMediaPicker';
import { StudioPostContext, type StudioPostResult } from '../../../../../components/common/StudioPostContext';
import { CampaignSetupPrompts, setupPrompt, type SetupPrompts } from './CampaignSetupPrompts';
import { fileType, studioFile, type MediaFile, type PostFiles } from './campaignMediaFiles';

const Studio = lazy(() => import('../../../../../components/common/AssistantStudio')
  .then(module => ({ default: module.AssistantStudio })));
const action = 'inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg border border-outline-variant px-2.5 text-xs font-medium hover:bg-surface-container focus-visible:outline-2 focus-visible:outline-primary';
const primary = 'min-h-10 rounded-lg bg-primary px-4 text-sm font-medium text-on-primary enabled:hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50';
type Ratio = '1:1' | '9:16' | '16:9';
type Medium = 'image' | 'video';

export function CampaignStudioDialog(props: {
  weeks: StudioWeek[]; posts: string[]; platforms: string[]; types: Medium[]; ratio: Ratio; files: PostFiles;
  brief: string; prompts: SetupPrompts;
  canUseMarketingTools: boolean; close: () => void;
  apply: (types: Medium[], ratio: Ratio, files: PostFiles, prompts: SetupPrompts) => void;
}) {
  const title = useId();
  const toolTitle = useId();
  const [ratio, setRatio] = useState(props.ratio);
  const [types, setTypes] = useState(() => props.types.map((type, i) => {
    const first = props.files[i + 1]?.[0];
    return first && props.platforms[i % props.platforms.length] === 'Facebook'
      ? fileType(first) === 'video' ? 'video' as const : 'image' as const : type;
  }));
  const [prompts, setPrompts] = useState(props.prompts);
  const [result, setResult] = useState<MediaFile>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [files, setFiles] = useState(props.files);
  const [studio, setStudio] = useState<number | null>(null);
  const [picker, setPicker] = useState<number | null>(null);
  const [tool, setTool] = useState('');
  const [labels, setLabels] = useState<Record<number, string>>({});
  const conflicts = Object.keys(files).map(Number).filter(post =>
    files[post].some(file => fileType(file) !== types[post - 1]));
  function promptFor(index: number) {
    const kind = types[index];
    return prompts[props.posts[index]]?.[kind]?.trim() ||
      setupPrompt(props.brief, index, props.platforms[index % props.platforms.length], kind);
  }
  async function selectResult(item: StudioPostResult) {
    if (studio === null || saving) return;
    setSaving(true);
    setError('');
    try {
      const localFile = await studioFile(item, props.platforms[studio % props.platforms.length] === 'Zalo');
      setResult({ _id: crypto.randomUUID(), name: localFile.name, localFile, kind: item.kind });
      setPicker(studio);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không thể chọn kết quả AI.');
    } finally {
      setSaving(false);
    }
  }
  function remove(post: number) {
    const next = { ...files };
    delete next[post];
    setFiles(next);
  }
  function renderTool(i: number) {
    const post = i + 1;
    const count = files[post]?.length;
    const kind = types[i] === 'image' ? 'ảnh' : 'video';
    return <div className="space-y-2 rounded-lg bg-surface-container-low p-3 text-sm">
      <CampaignSetupPrompts posts={props.posts} platforms={props.platforms} brief={props.brief}
        index={i} kind={types[i]} prompts={prompts} change={setPrompts} />
      <div className="flex flex-wrap items-center gap-2">
      <button type="button" className={cn(action, 'bg-surface-container-lowest')} aria-haspopup="dialog"
        aria-label={'Chọn công cụ tạo ' + kind + ' cho bài ' + post}
        onClick={() => { setTool(''); setError(''); setStudio(i); }}>
        <WandSparkles className="text-primary" size={16} aria-hidden="true" />Tạo {kind}
      </button>
      <button type="button" className={action} aria-haspopup="dialog" aria-label={'Gắn tệp cho bài ' + post}
        onClick={() => setPicker(i)}><FolderOpen size={15} aria-hidden="true" />Gắn tệp</button>
      {count ? <>
        <span className="text-xs tabular-nums">{labels[post] || 'Đã gắn'} · {count} tệp</span>
        <button type="button" className={action} aria-label={'Gỡ tệp bài ' + post + ' và dùng tự động'} onClick={() => remove(post)}>Dùng tự động</button>
      </> : null}
      </div>
    </div>;
  }
  return <MarketingDialog open labelledBy={title} onClose={props.close} className="p-2 sm:p-4">
    <section className="flex max-h-full w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-outline-variant bg-surface-container-lowest text-on-surface shadow-xl">
      <header className="flex shrink-0 items-center justify-between gap-2 border-b border-outline-variant p-3 sm:px-5">
        <h2 id={title} className="text-balance text-lg font-semibold">AI Studio</h2>
        <button type="button" aria-label="Đóng AI Studio" onClick={props.close} className={action}>
          <X size={18} aria-hidden="true" />
        </button>
      </header>
      <div className="min-h-0 overflow-y-auto overscroll-contain p-3 sm:p-5">
        <CampaignAiMediaChoices weeks={props.weeks} posts={props.posts} platforms={props.platforms} types={types} onChange={setTypes}
          postStatus={i => files[i + 1]?.length ? files[i + 1].length + ' tệp' :
            prompts[props.posts[i]]?.[types[i]]?.trim() ? 'Đã chỉnh prompt' : ''}
          renderTool={renderTool} ratio={ratio} onRatioChange={setRatio} disabled={false} />
      </div>
      <footer className="flex shrink-0 flex-wrap items-center justify-end gap-3 border-t border-outline-variant p-3 sm:px-5">
        {!!conflicts.length && <p role="alert" className="w-full text-pretty text-sm text-error">Hãy đổi hoặc gỡ tệp không khớp ở bài {conflicts.join(', ')}.</p>}
        <button type="button" onClick={props.close} className={action}>Hủy</button>
        <button type="button" disabled={!!conflicts.length} onClick={() => props.apply(types, ratio, files, prompts)}
          className={primary}>Áp dụng thiết lập</button>
      </footer>
    </section>
    {studio !== null && <MarketingDialog open labelledBy={toolTitle} onClose={() => { if (!saving) setStudio(null); }} className="p-2 sm:p-4">
      <section className={cn('flex max-h-full w-full max-w-6xl flex-col overflow-hidden rounded-2xl bg-surface-container-lowest text-on-surface', tool && 'h-full')}>
        <header className="flex items-center justify-between gap-2 border-b border-outline-variant p-3">
          <h3 id={toolTitle} className="text-balance font-semibold">Bài {studio + 1} · {tool || (types[studio] === 'image' ? 'Chọn công cụ tạo ảnh' : 'Chọn công cụ tạo video')}</h3>
          <button type="button" className={action} disabled={saving} aria-label="Đóng công cụ" onClick={() => setStudio(null)}><X size={18} aria-hidden="true" /></button>
        </header>
        <Suspense fallback={<p className="p-4 text-sm" role="status">Đang mở công cụ…</p>}>
          <StudioPostContext.Provider value={{ prompt: promptFor(studio),
            vertical: props.platforms[studio % props.platforms.length] === 'TikTok', select: selectResult }}>
            <Studio campaignMedia campaignKind={types[studio]} onCampaignTool={setTool} canUseMarketingTools={props.canUseMarketingTools} />
          </StudioPostContext.Provider>
        </Suspense>
        <footer className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-outline-variant p-3">
          {error ? <p role="alert" className="text-sm text-error">{error}</p> :
            <p role="status" className="text-pretty text-xs text-on-surface-variant">{saving ? 'Đang chuẩn bị tệp…' : 'Công cụ dùng lượt AI khi tạo. Bạn có thể chọn kết quả trực tiếp cho bài này.'}</p>}
          <button type="button" className={primary} disabled={saving} onClick={() => setPicker(studio)} aria-haspopup="dialog">Gắn kết quả vào bài {studio + 1}</button>
        </footer>
      </section>
    </MarketingDialog>}
    {picker !== null && <CampaignMediaPicker title={'Bài ' + (picker + 1) + ' · ' + props.posts[picker]}
      initial={result ? [result] : files[picker + 1]?.filter(file => fileType(file) === types[picker])}
      videoOnly={types[picker] === 'video'} restrictToImages={types[picker] === 'image'}
      imageOnly={props.platforms[picker % props.platforms.length] === 'Zalo'}
      onClose={() => { setPicker(null); setResult(undefined); }} onConfirm={items => {
        const post = picker + 1;
        if (items.length) setFiles({ ...files, [post]: items });
        else remove(post);
        setLabels({ ...labels, [post]: studio === picker ? tool : '' });
        setStudio(null);
      }} />}
  </MarketingDialog>;
}
