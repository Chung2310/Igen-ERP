import { studioPromptSpec } from '../../../../../../shared/marketing-suite/campaign-studio-prompt';
import type { CampaignStudioPlan } from '../../../../../../shared/marketing-suite/campaign-studio';
import { lazy, Suspense, useId, useState } from 'react';
import { Film, Paperclip, Pencil, Sparkles, X } from 'lucide-react';
import { toast } from '../../../../../pages/Toast';
import { cn } from '../../../../student-management/lib/utils';
import { MarketingDialog } from '../../../shared/components/common/MarketingDialog';
import { geminiApi } from '../../../shared/api/gemini';
import { uploadEditorMedia } from '../../../shared/services/videoProjectMediaService';
import { marketingCampaignService as api, type CampaignSheetRow, type MarketingCampaignSummary } from '../../services/marketingCampaignService';
import { datetimeLocalValue } from './campaignDateTime';
import { StudioPostContext, type StudioPostResult } from '../../../../../components/common/StudioPostContext';
import PostMediaDialog, { canChooseMedia } from './PostMediaDialog';
import { studioFile, type MediaFile } from './campaignMediaFiles';
import type { TimelinePost } from './CampaignWeeks';

const VideoEditor = lazy(() => import('./StudioVideoEditor').then(module => ({ default: module.StudioVideoEditor })));
const Studio = lazy(() => import('../../../../../components/common/AssistantStudio').then(module => ({ default: module.AssistantStudio })));

const button = 'inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-outline-variant px-3 py-2 text-sm text-on-surface enabled:hover:bg-surface-container-low focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50';
const primary = cn(button, 'border-transparent bg-primary text-on-primary enabled:hover:bg-primary/90');
const postAction = cn(button, 'min-h-9 shrink-0 cursor-pointer bg-surface-container-lowest px-3 py-1.5 text-xs font-medium @xl:text-sm');
const actionIcon = 'size-3.5 shrink-0 text-primary';
const field = 'mt-1 block min-h-10 w-full rounded-lg border border-outline-variant bg-surface-container-lowest px-3 py-2 text-sm text-on-surface focus:border-primary focus:outline-none disabled:opacity-60';

type Props = {
  campaign: MarketingCampaignSummary;
  post: TimelinePost;
  images: string[];
  video?: boolean;
  canUseVisualTools?: boolean;
  canUseMarketingTools?: boolean;
  awaitingIgenCut?: boolean;
  row?: CampaignSheetRow;
  preview?: {
    title?: string; caption?: string; mediaType?: string; mediaPrompt?: string;
    studioPlan?: CampaignStudioPlan; mediaSource?: string;
    studioImagePrompt?: string; studioVideoPrompt?: string;
  };
  onChooseMedia?: () => void;
  onSaved: (scheduledAt?: string) => Promise<void>;
};

const promptFields = [
  { key: 'studioImagePrompt', label: 'Prompt tạo ảnh', limit: 2000, exclude: 'TikTok' },
  { key: 'studioVideoPrompt', label: 'Prompt tạo video', limit: 10000, exclude: 'Zalo' },
] as const;
type PromptKey = typeof promptFields[number]['key'];
type Draft = { title: string; bodyText: string; scheduledAt: string } & Record<PromptKey, string>;
type Mode = 'copy' | 'image' | 'studio' | 'render';

function postPrompts(post: TimelinePost, preview: Props['preview'], row?: CampaignSheetRow) {
  const copy = [...new Set([preview?.title, preview?.caption].filter(Boolean))].join('\n') || post.topicBrief;
  const video = ['video', 'human-video'].includes(String(preview?.mediaType || row?.system.mediaType)) || post.platform === 'TikTok';
  const spec = preview?.studioPlan && studioPromptSpec(preview.studioPlan);
  const legacy = preview?.mediaPrompt || row?.system.mediaPrompt;
  function resolve(key: PromptKey, matching: boolean, fallback: string, limit: number) {
    const candidates = [row?.fields[key]?.value, row?.system[key], preview?.[key], spec?.field === key && preview?.studioPlan?.prompt, !spec && matching && legacy];
    if (spec?.field === key) fallback = spec.guidance + '\n' + copy;
    const saved = candidates.find((value): value is string => typeof value === 'string' && !!value.trim());
    return (saved || fallback).slice(0, limit);
  }
  return {
    studioImagePrompt: resolve('studioImagePrompt', !video,
      'Tạo ảnh minh họa với chủ thể nổi bật, bố cục rõ ràng và ánh sáng tự nhiên. Bám sát nội dung sau, không thêm chữ vào ảnh.\n' + copy, 2000),
    studioVideoPrompt: resolve('studioVideoPrompt', video,
      'Tạo video ' + (post.platform === 'TikTok' ? 'dọc 9:16 ' : '') +
      'mở bằng cảnh toàn, chuyển động máy nhẹ về phía chủ thể và kết bằng cận cảnh chi tiết chính. Bám sát nội dung sau.\n' + copy, 10000),
  };
}

function initialCopy(row: CampaignSheetRow | undefined, post: TimelinePost, preview: Props['preview']) {
  function text(key: 'title' | 'bodyText', visible?: string) {
    const values = [visible, row?.fields[key]?.value, row?.system[key]];
    return values.find((value): value is string => typeof value === 'string' && !!value.trim()) ?? '';
  }
  // Planned slots store the angle and brief together until copy is generated.
  const brief = post.topicBrief?.trim() || String(row?.system.topicBrief ?? '').trim();
  const [angle, ...description] = brief.split(' — ');
  const title = text('title', preview?.title) || angle.trim();
  const bodyText = text('bodyText', preview?.caption) || description.join(' — ').trim() || brief;
  return {
    title, bodyText,
    ...postPrompts(post, { ...preview, title, caption: bodyText }, row),
  };
}

function initialDraft(row: CampaignSheetRow, post: TimelinePost, timezone: string, preview: Props['preview']): Draft {
  return {
    ...initialCopy(row, post, preview),
    scheduledAt: datetimeLocalValue(row.system.scheduledAt, timezone) || datetimeLocalValue(post.scheduledAt, timezone),
  };
}

async function transformImage(url: string, operation: 'rotate' | 'square') {
  const image = new Image();
  image.crossOrigin = 'anonymous';
  image.src = url;
  await image.decode();
  const canvas = document.createElement('canvas');
  const width = image.naturalWidth;
  const height = image.naturalHeight;
  const side = Math.min(width, height);
  canvas.width = operation === 'rotate' ? height : side;
  canvas.height = operation === 'rotate' ? width : side;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Không thể chỉnh ảnh trong trình duyệt này.');
  if (operation === 'rotate') {
    ctx.translate(height, 0);
    ctx.rotate(Math.PI / 2);
    ctx.drawImage(image, 0, 0);
  } else {
    ctx.drawImage(image, (width - side) / 2, (height - side) / 2, side, side, 0, 0, side, side);
  }
  return canvas.toDataURL('image/webp', 0.92);
}

export function CampaignPostEditor(props: Props) {
  const { campaign, post, row } = props;
  const [editor, setEditor] = useState<{ mode: Mode; row: CampaignSheetRow }>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const editable = !['cancelled', 'completed'].includes(campaign.status) && !row?.readOnly &&
    canChooseMedia(post.status);
  const canReplace = !props.awaitingIgenCut && !row?.system.awaitingIgenCut;
  if (!editable) return null;

  async function open(mode: Mode) {
    setLoading(true);
    setError('');
    try {
      const source = row && (mode === 'copy' || row.slotUpdatedAt)
        ? row
        : (await api.getSheet(campaign._id)).rows.find(item => item.slotId === post._id);
      if (!source || source.readOnly || source.system.status !== post.status || ((mode === 'studio' || mode === 'render') && (!source.slotUpdatedAt || source.system.awaitingIgenCut))) {
        throw new Error('Trạng thái bài viết đã thay đổi. Hãy tải lại chiến dịch.');
      }
      setEditor({ mode, row: source });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không tải được bài viết.');
    } finally {
      setLoading(false);
    }
  }
  return (
    <div className="@container w-full min-w-0 space-y-2">
      <div role="group" aria-label="Chỉnh sửa bài viết" className="flex flex-wrap items-center gap-2">
        <button type="button" className={postAction} disabled={loading} aria-haspopup="dialog" onClick={() => void open('copy')}>
          <Pencil className={actionIcon} aria-hidden="true" />Sửa bài viết
        </button>
        {canReplace && (
          <button type="button" className={postAction} disabled={loading} aria-haspopup="dialog" onClick={() => void open('studio')}>
            <Sparkles className={actionIcon} aria-hidden="true" />{post.platform === 'TikTok' ? 'Tạo video AI' : post.platform === 'Zalo' ? 'Tạo ảnh AI' : 'Tạo ảnh / video AI'}
          </button>
        )}
        {canReplace && post.platform !== 'Zalo' && (
          <button type="button" className={postAction} disabled={loading} aria-haspopup="dialog" onClick={() => void open('render')}>
            <Film className={actionIcon} aria-hidden="true" />Dựng video iGenCut
          </button>
        )}
        {canReplace && props.onChooseMedia && (
          <button type="button" className={postAction} disabled={loading} aria-haspopup="dialog" onClick={props.onChooseMedia}>
            <Paperclip className={actionIcon} aria-hidden="true" />Chọn tệp cho bài viết
          </button>
        )}
      </div>
      {loading && <span role="status" className="text-xs text-on-surface-variant">Đang tải bài viết…</span>}
      {error && <p role="alert" className="text-pretty text-sm text-error">{error}</p>}
      {editor?.mode === 'studio' || editor?.mode === 'render' ? (
        <PostStudio {...props} renderVideo={editor.mode === 'render'} row={editor.row} close={() => setEditor(undefined)}
          editImage={() => setEditor({ mode: 'image', row: editor.row })} />
      ) : editor && <EditDialog {...props} {...editor} onClose={() => setEditor(undefined)} />}
    </div>
  );
}

function PostStudio({ renderVideo, post, row, campaign, preview, images, video, canUseVisualTools, canUseMarketingTools, onSaved, close, editImage }: Props & {
  renderVideo: boolean; row: CampaignSheetRow; close: () => void; editImage: () => void;
}) {
  const id = useId();
  const [tool, setTool] = useState('');
  const [selection, setSelection] = useState<MediaFile[]>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const videoOnly = post.platform === 'TikTok';
  const imageOnly = post.platform === 'Zalo';
  const draft = initialDraft(row, post, campaign.timezone, preview);
  const prompt = videoOnly ? draft.studioVideoPrompt : draft.studioImagePrompt;
  const imagePrompt = preview?.studioPlan && preview.studioPlan.tool !== 'image'
    ? ['Tạo ảnh minh họa cho bài viết sau.', draft.title, draft.bodyText || post.topicBrief].filter(Boolean).join('\n')
    : draft.studioImagePrompt;

  async function select(result: StudioPostResult) {
    if (loading) return;
    setLoading(true);
    setError('');
    try {
      const localFile = await studioFile(result, imageOnly);
      setSelection([{ _id: crypto.randomUUID(), name: localFile.name, localFile, kind: result.kind }]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không thể chọn kết quả AI.');
    } finally {
      setLoading(false);
    }
  }

  return <MarketingDialog open labelledBy={id} onClose={close} className="p-2 sm:p-4">
    <section className={cn('flex max-h-full w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-outline-variant bg-surface-container-lowest text-on-surface', (tool || renderVideo) && 'relative h-full')}>
      <header className="flex shrink-0 items-center gap-2 border-b border-outline-variant p-3">
        <h3 id={id} className="min-w-0 flex-1 text-balance font-semibold">{renderVideo ? 'Dựng video iGenCut' : 'AI Studio'} · {tool || post.platform}</h3>
        {!renderVideo && !tool && !videoOnly && !video && !!images.length && <button type="button" className={button} onClick={editImage}>Sửa ảnh</button>}
        <button type="button" aria-label="Đóng AI Studio" className={cn(button, 'size-10 p-0')} onClick={close}>
          <X className="size-4" aria-hidden="true" />
        </button>
      </header>
      <Suspense fallback={<p role="status" className="p-4 text-sm">Đang mở AI Studio…</p>}>
        {renderVideo ? <VideoEditor onBack={close} selecting={loading} onSelect={url => void select({ kind: 'video', url })} /> :
          <StudioPostContext.Provider value={{ prompt, imagePrompt, plan: preview?.studioPlan, videoPrompt: draft.studioVideoPrompt, vertical: videoOnly, select }}>
            <Studio campaignMedia campaignKind={videoOnly ? 'video' : imageOnly ? 'image' : undefined}
              onCampaignTool={name => { setTool(name); setError(''); }} canUseVisualTools={canUseVisualTools} canUseMarketingTools={canUseMarketingTools} />
          </StudioPostContext.Provider>}
      </Suspense>
      <footer className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-outline-variant p-3 text-xs">
        {error ? <p role="alert" className="text-error">{error}</p> :
          <p role="status" className="text-pretty text-on-surface-variant">{loading ? 'Đang chuẩn bị tệp…' : renderVideo ? 'Chọn video đã dựng trong Lịch sử, sau đó xác nhận thay tệp cho bài viết.' : 'Tạo ảnh hoặc video dùng lượt AI. Bạn sẽ xem lại tệp trước khi lưu.'}</p>}
        {tool && <button type="button" className={button} disabled={loading} aria-haspopup="dialog" onClick={() => setSelection([])}>Chọn tệp đã lưu</button>}
      </footer>
    </section>
    {selection && <PostMediaDialog campaignId={campaign._id} slotId={post._id} updatedAt={row.slotUpdatedAt!}
      status={campaign.status === 'active' ? post.status : undefined}
      title={draft.title || post.topicBrief} videoOnly={videoOnly} imageOnly={imageOnly} initial={selection} existing={images}
      onClose={() => setSelection(undefined)} onSaved={() => { close(); void onSaved(); }} />}
  </MarketingDialog>;
}

function EditDialog({ post, campaign, images, row, preview, mode, onSaved, onClose }: Props & {
  mode: Mode; row: CampaignSheetRow; onClose: () => void;
}) {
  const id = useId();
  const [original] = useState(() => initialDraft(row, post, campaign.timezone || 'Asia/Ho_Chi_Minh', preview));
  const [draft, setDraft] = useState(original);
  const spec = preview?.studioPlan && studioPromptSpec(preview.studioPlan);
  const source = preview?.mediaSource || row.system.mediaSource;
  const activeFields = promptFields.filter(item => {
    if (source && source !== 'ai') return false;
    if (preview?.studioPlan) return item.key === spec?.field;
    if (source === 'ai') return item.key === (['video', 'human-video'].includes(String(preview?.mediaType || row.system.mediaType)) ? 'studioVideoPrompt' : 'studioImagePrompt');
    return item.exclude !== post.platform;
  });
  const [instruction, setInstruction] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [index, setIndex] = useState(0);
  const [generated, setGenerated] = useState('');
  const [originalImages] = useState(images);
  const imageMode = mode === 'image';
  const canSchedule = canChooseMedia(post.status) && (post.status !== 'ready_to_publish' || campaign.prepareInDraft) && !row.fields.scheduledAt?.locked;
  const editable = (['title', 'bodyText'] as const).filter(key => !row.fields[key]?.locked);
  const changes = (Object.keys(original) as (keyof Draft)[]).filter(key => draft[key] !== original[key])
    .map(key => ({ key, value: draft[key] }));
  const now = datetimeLocalValue(new Date().toISOString(), campaign.timezone);
  const earliest = [campaign.startDate + 'T00:00', now].sort().at(-1)!;
  const latest = campaign.endDate + 'T23:59';

  async function run(message: string, action: () => Promise<void>) {
    setError('');
    setBusy(message);
    try { await action(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Không thể xử lý yêu cầu.'); }
    finally { setBusy(''); }
  }

  async function suggest(target: 'copy' | 'scheduledAt' | PromptKey) {
    const keys = target === 'copy' ? editable : [target];
    const { title, bodyText, scheduledAt } = draft;
    const guidance = {
      copy: 'Viết lại bài rõ ràng, tự nhiên, giữ nguyên thông tin và ngôn ngữ.',
      scheduledAt: 'Đề xuất giờ đăng phù hợp.',
      studioImagePrompt: 'Viết prompt tạo ảnh bằng tiếng Việt, mô tả chủ thể, bối cảnh, bố cục, màu sắc và ánh sáng.',
      studioVideoPrompt: 'Viết prompt tạo video bằng tiếng Việt, mô tả cảnh mở, hành động, chuyển động máy và cảnh kết.' +
        (post.platform === 'TikTok' ? ' Dùng khung dọc 9:16.' : ''),
    };
    const promptRequest = target === 'studioImagePrompt' || target === 'studioVideoPrompt';
    const result = await api.previewSheetAI(campaign._id, {
      slotId: post._id, expectedRevision: row.revision, targetFieldKeys: [...keys],
      overwritePolicy: 'suggest_only', postDraft: { title, bodyText, scheduledAt }, idempotencyKey: crypto.randomUUID(),
      instruction: promptRequest
        ? [spec ? 'Viết prompt bằng tiếng Việt. ' + spec.guidance : guidance[target], 'Bám sát bản bài viết hiện tại và nhận diện thương hiệu. Chỉ trả về prompt, tối đa 1500 ký tự.',
        instruction.trim(), 'Prompt hiện tại: ' + draft[target]].join('\n').slice(0, 3000)
        : instruction.trim() || guidance[target],
    });
    const proposal = result.proposals.find(item => item.slotId === post._id);
    const next = { ...draft };
    for (const key of keys) {
      const value = proposal?.fields.find(item => item.key === key)?.value;
      if (typeof value !== 'string' || !value.trim()) throw new Error(proposal?.warnings.join(' ') || 'AI chưa tạo được đề xuất phù hợp.');
      next[key] = value;
    }
    setDraft(next);
  }

  async function suggestImage() {
    const source = generated || originalImages[index];
    if (source?.startsWith('data:') && source.length > 2_000_000) throw new Error('Ảnh đã chỉnh quá lớn để gửi AI. Hãy đặt lại ảnh và dùng AI trước khi cắt hoặc xoay.');
    const result = source
      ? await geminiApi.editImage({ sourceImageUrl: source, instruction: instruction.trim(), requestId: crypto.randomUUID() })
      : await geminiApi.generateImage([post.topicBrief, draft.title, draft.bodyText, instruction.trim()].filter(Boolean).join('\n'));
    if (!result.url || result.isMock) throw new Error('AI chưa tạo được ảnh. Hãy thử lại.');
    setGenerated(result.url);
  }

  async function save() {
    let scheduledAt: string | undefined;
    if (imageMode) {
      if (!row.slotUpdatedAt || !generated) throw new Error('Hãy tải lại bài viết trước khi lưu ảnh.');
      const next = [...originalImages];
      next[index] = generated;
      const urls: string[] = [];
      for (const url of next) {
        const file = await studioFile({ kind: 'image', url }, post.platform === 'Zalo');
        urls.push((await uploadEditorMedia(file)).url);
      }
      await api.setPostMedia(campaign._id, post._id, urls, row.slotUpdatedAt);
    } else {
      if (!changes.length) return;
      if (post.platform === 'TikTok' && draft.bodyText !== original.bodyText && draft.bodyText.length > 2200) throw new Error('Caption TikTok không được vượt quá 2.200 ký tự.');
      if (changes.some(change => !change.value.trim())) throw new Error('Không thể lưu trường đã sửa với giá trị trống.');
      if (draft.scheduledAt !== original.scheduledAt && (draft.scheduledAt <= now || draft.scheduledAt < earliest || draft.scheduledAt > latest)) {
        throw new Error('Chọn thời điểm đăng trong tương lai, thuộc thời gian chiến dịch.');
      }
      const result = await api.updateSheetRow(campaign._id, post._id, { expectedRevision: row.revision, changes });
      if (draft.scheduledAt !== original.scheduledAt) scheduledAt = String(result.system.scheduledAt);
    }
    onClose();
    try {
      await onSaved(scheduledAt);
      toast.success(imageMode ? 'Đã lưu ảnh cho bài viết.' : 'Đã lưu thay đổi của bài viết.');
    } catch {
      toast.error('Đã lưu nhưng chưa tải lại được bài viết. Hãy làm mới chiến dịch.');
    }
  }

  return (
    <MarketingDialog open labelledBy={id} onClose={() => { if (!busy) onClose(); }}>
      <form onSubmit={event => { event.preventDefault(); void run('Đang lưu…', save); }}
        className="flex max-h-full min-h-0 w-full min-w-0 max-w-xl flex-col overflow-hidden rounded-xl border border-outline-variant bg-surface-container-lowest text-sm text-on-surface shadow-lg">
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-outline-variant px-4 py-3">
          <h3 id={id} className="text-balance text-lg font-semibold">{imageMode ? 'Ảnh bài viết' : 'Sửa bài viết'}</h3>
          <button type="button" aria-label="Đóng cửa sổ chỉnh sửa"
            className="inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full bg-error text-on-error transition-colors hover:bg-error/90 focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-50"
            disabled={!!busy} onClick={onClose}>
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>
        <div className="min-h-0 flex-auto overflow-y-auto overscroll-contain">
          <fieldset disabled={!!busy} className="min-w-0 space-y-3 p-4">
            {imageMode ? (
              <>
                {originalImages.length > 1 && <label className="block">Ảnh cần sửa
                  <select className={field} value={index} onChange={event => { setIndex(Number(event.target.value)); setGenerated(''); }}>
                    {originalImages.map((url, i) => <option key={url + i} value={i}>Ảnh {i + 1}</option>)}
                  </select>
                </label>}
                <div className="flex gap-2">
                  {originalImages[index] && <img src={originalImages[index]} alt="Ảnh hiện tại" className="max-h-52 min-w-0 flex-1 object-contain" />}
                  {generated && <img src={generated} alt="Ảnh sau chỉnh sửa" className="max-h-52 min-w-0 flex-1 object-contain" />}
                </div>
                {originalImages[index] && (
                  <div className="flex flex-wrap gap-2">
                    {(['rotate', 'square'] as const).map(operation => (
                      <button type="button" className={button} key={operation}
                        onClick={() => void run('Đang chỉnh ảnh…', async () => {
                          setGenerated(await transformImage(generated || originalImages[index], operation));
                        })}>
                        {operation === 'rotate' ? 'Xoay 90°' : 'Cắt vuông ở giữa'}
                      </button>
                    ))}
                    {generated && <button type="button" className={button} onClick={() => setGenerated('')}>Đặt lại ảnh</button>}
                  </div>
                )}
              </>
            ) : (
              <>
                <label className="block">Tiêu đề
                  <input className={field} disabled={row.fields.title?.locked} value={draft.title} maxLength={1000}
                    onChange={event => setDraft({ ...draft, title: event.target.value })} />
                </label>
                <label className="block">Nội dung
                  <textarea className={field} disabled={row.fields.bodyText?.locked} value={draft.bodyText} rows={6}
                    maxLength={post.platform === 'TikTok' ? 2200 : 10000} onChange={event => setDraft({ ...draft, bodyText: event.target.value })} />
                </label>
                <label className="block">Thời gian đăng ({campaign.timezone})
                  <input type="datetime-local" className={cn(field, 'tabular-nums')} disabled={!canSchedule}
                    min={draft.scheduledAt === original.scheduledAt ? undefined : earliest} max={latest} value={draft.scheduledAt}
                    onChange={event => setDraft({ ...draft, scheduledAt: event.target.value })} />
                </label>
                {(!canSchedule || editable.length < 2) && <p className="text-pretty text-xs text-on-surface-variant">
                  Các trường bị khóa hoặc lịch đã duyệt không thể chỉnh sửa.
                </p>}
                {activeFields.length > 0 && <details open={draft.title !== original.title || draft.bodyText !== original.bodyText}
                  className="space-y-3 rounded-lg border border-outline-variant p-3">
                  <summary className="cursor-pointer font-medium focus-visible:outline-2 focus-visible:outline-primary">Prompt AI</summary>
                  {activeFields.map(({ key, label, limit }) => (
                    <div key={key} className="space-y-2">
                      <label className="block">{spec?.label || label}
                        <textarea className={field} rows={4} maxLength={limit} value={draft[key]} disabled={row.fields[key]?.locked}
                          onChange={event => setDraft({ ...draft, [key]: event.target.value })} />
                      </label>
                      <button type="button" className={button} disabled={row.fields[key]?.locked}
                        onClick={() => void run('AI đang viết prompt…', () => suggest(key))}>
                        AI viết lại {(spec?.label || label).toLowerCase()}
                      </button>
                    </div>
                  ))}
                </details>}
              </>
            )}
            <label className="block">{imageMode ? 'Yêu cầu cho AI (ít nhất 2 ký tự)' : 'Yêu cầu cho AI'}
              <textarea className={field} value={instruction} rows={2} maxLength={3000}
                placeholder={imageMode ? 'Ví dụ: Đổi nền thành màu kem, giữ nguyên sản phẩm' : 'Ví dụ: Viết ngắn hơn, giữ giá bán hoặc chọn giờ đăng buổi tối'}
                onChange={event => setInstruction(event.target.value)} />
            </label>
            <div className="flex flex-wrap gap-2">
              {imageMode ? (
                <button type="button" className={button} disabled={instruction.trim().length < 2}
                  onClick={() => void run('AI đang xử lý ảnh…', suggestImage)}>
                  {originalImages.length ? 'AI sửa ảnh' : 'AI tạo ảnh'}
                </button>
              ) : (
                <>
                  <button type="button" className={button} disabled={!editable.length}
                    onClick={() => void run('AI đang viết lại…', () => suggest('copy'))}>AI viết lại</button>
                  {canSchedule && <button type="button" className={button}
                    onClick={() => void run('AI đang chọn giờ…', () => suggest('scheduledAt'))}>AI đề xuất giờ đăng</button>}
                </>
              )}
            </div>
            <p className="text-pretty text-xs text-on-surface-variant">Mỗi yêu cầu AI có thể tính phí. Chỉ cập nhật bài viết khi bạn lưu.</p>
          </fieldset>
        </div>
        <div className="shrink-0 space-y-2 border-t border-outline-variant p-4">
          {error && <p role="alert" className="max-h-20 overflow-y-auto text-pretty wrap-anywhere text-sm text-error">{error}</p>}
          <div className="flex flex-wrap items-center justify-end gap-2">
            <span role="status" className="mr-auto text-xs text-on-surface-variant">{busy}</span>
            <button type="button" disabled={!!busy} className={button} onClick={onClose}>Hủy</button>
            <button type="submit" disabled={!!busy || (imageMode ? !generated : !changes.length)} className={primary}>
              {imageMode ? 'Lưu ảnh' : 'Lưu thay đổi'}
            </button>
          </div>
        </div>
      </form>
    </MarketingDialog>
  );
}
