import { hasVideoSource, type VideoDraft } from './CampaignRenderVideos';
import { type DragEvent, type ReactNode, useId, useRef, useState } from 'react';
import { Film, Images } from 'lucide-react';
import type { StudioReference } from '../../../../../../shared/marketing-suite/campaign-studio';
import { cn } from '../../../../student-management/lib/utils';
import { MarketingDialog } from '../../../shared/components/common/MarketingDialog';
import { validateEditorMediaMetadata } from '../../../shared/services/videoProjectMediaService';
import { MediaFileName, MediaPreview, type MediaFile } from './campaignMediaFiles';

export type PostSource = Extract<MediaFile, { localFile: File }> & { reference?: StudioReference };

export function videoWithoutAI(source?: PostSource) {
  return source?.kind === 'video' && !source.reference;
}

export function sourceForPosting(source: PostSource | undefined, platform: string) {
  if (!source) return;
  if (platform === 'TikTok' && source.kind !== 'video') return;
  if (platform === 'Zalo' && (source.kind !== 'image' || source.localFile.size > 20 * 1024 * 1024)) return;
  return [source];
}

function readReference(source: PostSource): Promise<StudioReference | undefined> {
  const { localFile: file, kind, name } = source;
  if (kind === 'image' && file.size > 4 * 1024 * 1024) return Promise.resolve(undefined);
  if (kind === 'video' && file.size > 15 * 1024 * 1024) return Promise.resolve(undefined);
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve({ kind, name, file, mime: file.type, dataUrl: String(reader.result) });
    reader.onerror = () => reject(new Error('Không đọc được tệp. Chọn lại tệp trên máy.'));
    reader.readAsDataURL(file);
  });
}

// Windows may omit the MIME type for a supported file extension.
const formats = new Map([
  ['jpg', 'image/jpeg'], ['jpeg', 'image/jpeg'], ['png', 'image/png'], ['webp', 'image/webp'],
  ['mp4', 'video/mp4'], ['mov', 'video/quicktime'], ['webm', 'video/webm'],
]);

function normalizeFile(file: File) {
  if (file.type && file.type !== 'application/octet-stream') return file;
  const type = formats.get(file.name.match(/\.([^.]+)$/)?.[1].toLowerCase() ?? '');
  return type ? new File([file], file.name, { type, lastModified: file.lastModified }) : file;
}

const button = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-outline-variant px-2 text-sm sm:px-3 font-medium hover:bg-surface-container-low focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-50';

export function CampaignPostSource({ videoRow, imagePlan, children, className, picker, post, platform, source, busy, change }: {
  videoRow?: VideoDraft;
  imagePlan?: import('./CampaignStudioPlanForm').StudioPlans[number];
  children: ReactNode; className: string;
  picker: (choose: () => void) => ReactNode;
  post: number; platform: string; source?: PostSource; busy: boolean; change: (value?: PostSource) => void;
}) {
  const title = useId();
  const input = useRef<HTMLInputElement>(null);
  const [candidate, setCandidate] = useState<PostSource>();
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [drag, setDrag] = useState(false);
  const hasVideo = videoRow && hasVideoSource(videoRow);
  const videoName = videoRow?.file?.name || videoRow?.driveVideo?.name || videoRow?.sourceMedia?.metadata?.title;
  const hasImage = imagePlan?.refs?.some(ref => ref.kind === 'image');
  const zalo = platform === 'Zalo';

  function choose(files: FileList | File[] | null, dropped = false) {
    if (busy || saving || !files?.length) return;
    setError('');
    try {
      if (files.length !== 1) throw new Error('Hãy chọn một tệp gốc cho mỗi bài.');
      const file = normalizeFile(files[0]);
      const { mediaType: kind } = validateEditorMediaMetadata(file);
      if (videoRow && kind !== 'video') throw new Error('Hãy chọn video MP4, MOV hoặc WebM để dựng.');
      if (imagePlan && kind !== 'image') throw new Error('Hãy chọn ảnh JPG, PNG hoặc WebP để làm tham chiếu.');
      if (kind === 'image') {
        const maxMB = zalo && !imagePlan ? 20 : 4;
        if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > maxMB * 1024 * 1024)
          throw new Error('Chọn ảnh JPG, PNG hoặc WebP tối đa ' + maxMB + ' MB.');
      } else if (zalo) throw new Error('Zalo OA chỉ dùng ảnh.');
      else if (kind !== 'video' || !['video/mp4', 'video/webm', 'video/quicktime'].includes(file.type) || file.size > 100 * 1024 * 1024)
        throw new Error('Chọn ảnh hoặc video MP4, MOV, WebM tối đa 100 MB.');
      const next: PostSource = { _id: crypto.randomUUID?.() ?? title + '-' + Date.now(), name: file.name, localFile: file, kind };
      if (dropped || imagePlan || videoRow) void save(next);
      else setCandidate(next);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không thể chọn tệp.');
    }
  }
  async function save(item: PostSource) {
    if (busy || saving) return;
    setSaving(true);
    try {
      const reference = videoRow ? undefined : await readReference(item);
      change({ ...item, reference });
      setCandidate(undefined);
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không thể lưu tệp.');
    } finally { setSaving(false); }
  }
  const limit = (item: PostSource) => item.kind === 'image' && item.localFile.size > 4 * 1024 * 1024
    ? <p className="text-pretty text-sm tabular-nums text-on-surface-variant">Ảnh dùng để đăng. AI Studio nhận ảnh tham chiếu tối đa 4 MB.</p>
    : item.kind === 'video' && item.localFile.size > 15 * 1024 * 1024
    ? <p className="text-pretty text-sm text-on-surface-variant">Chỉ dùng để dựng hoặc đăng. AI nhận video tối đa 15 MB.</p> : null;
  const accept = videoRow ? '.mp4,.mov,.webm' : '.jpg,.jpeg,.png,.webp' + (zalo || imagePlan ? '' : ',.mp4,.mov,.webm');
  function dragOver(event: DragEvent<HTMLLIElement>) {
    if (candidate || !event.dataTransfer.types?.includes('Files')) return;
    if (event.target instanceof Element && event.target.closest('dialog') !== event.currentTarget.closest('dialog')) return;
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = busy || saving ? 'none' : 'copy';
    setDrag(!busy && !saving);
  }

  function drop(event: DragEvent<HTMLLIElement>) {
    event.preventDefault();
    event.stopPropagation();
    setDrag(false);
    if (busy || saving || candidate) return;
    const { files, items } = event.dataTransfer;
    const dropped = files?.length ? files : Array.from(items ?? []).flatMap(item => {
      const file = item.kind === 'file' && item.getAsFile();
      return file ? [file] : [];
    });
    if (dropped.length) choose(dropped, true);
    else setError('Không đọc được tệp. Hãy chọn tệp trên máy.');
  }

  return <li className={cn(className, drag && 'bg-primary/10 outline-2 -outline-offset-2 outline-primary')}
    onDragEnter={dragOver} onDragOver={dragOver}
    onDragLeave={event => { if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setDrag(false); }}
    onDrop={drop}>
    {children}
    <div className="px-3 pb-3 sm:px-4">
      <fieldset disabled={busy || saving} aria-busy={saving} aria-label={'Tệp gốc cho bài ' + post}
        className="flex min-w-0 flex-wrap items-center gap-2 rounded-lg">
        <input ref={input} hidden type="file" accept={accept} aria-label={'Tệp gốc bài ' + post}
          aria-invalid={!!error} aria-describedby={error && !candidate ? title + '-error' : undefined}
          onChange={event => { choose(event.currentTarget.files); event.currentTarget.value = ''; }} />
        {videoRow ? <>
          {videoRow.file && <div className="size-14 overflow-hidden rounded-lg">
            <MediaPreview item={{ _id: videoRow.key, kind: 'video', name: videoRow.file.name, localFile: videoRow.file }} thumbnail />
          </div>}
          {hasVideo && <div className="min-w-0 flex-1 basis-20 text-sm" role="status">
            <MediaFileName name={videoName || 'Video nguồn'} />
          </div>}
          <button type="button" onClick={() => input.current?.click()}
            aria-label={(hasVideo ? 'Đổi video nguồn bài ' : 'Thêm video nguồn bài ') + post}
            className={cn(button, !hasVideo && 'w-full border-dashed')}>
            <Film size={18} className="shrink-0 text-primary" aria-hidden="true" />
            {hasVideo ? 'Đổi video' : 'Kéo thả hoặc chọn video nguồn'}
          </button>
          {hasVideo && <button type="button" className={button} aria-label={'Gỡ video nguồn bài ' + post}
            onClick={() => { change(); setError(''); }}>Gỡ video</button>}
        </> : imagePlan ? <>
          <button type="button" onClick={() => input.current?.click()}
            aria-label={(hasImage ? 'Đổi ảnh tham chiếu bài ' : 'Thêm ảnh tham chiếu bài ') + post}
            className={cn(button, !hasImage && 'w-full border-dashed')}>
            <Images size={18} className="shrink-0 text-primary" aria-hidden="true" />
            {hasImage ? 'Đổi ảnh tham chiếu' : 'Kéo thả hoặc chọn ảnh tham chiếu'}
          </button>
          {hasImage && <button type="button" className={button} aria-label={'Gỡ ảnh tham chiếu bài ' + post}
            onClick={() => { change(); setError(''); }}>Gỡ ảnh</button>}
        </> : <>
          {source && <>
            <div className="size-14 overflow-hidden rounded-lg"><MediaPreview item={source} thumbnail /></div>
            <div className="min-w-0 flex-1 basis-20 text-sm" role="status">
              <MediaFileName name={source.name} />
              {limit(source)}
            </div>
          </>}
          {!source && picker(() => input.current?.click())}
          {source && <>
            <button type="button" onClick={() => input.current?.click()} aria-label={'Đổi tệp gốc bài ' + post} className={button}>
              <Images size={18} className="shrink-0 text-primary" aria-hidden="true" />Đổi tệp
            </button>
            <button type="button" className={button} aria-label={'Gỡ tệp gốc bài ' + post}
              onClick={() => { change(); setError(''); }}>Gỡ tệp</button>
          </>}
        </>}
      </fieldset>
      {saving && !candidate && <p role="status" className="mt-2 text-sm text-on-surface-variant">Đang đọc tệp…</p>}
      {error && !candidate && <p id={title + '-error'} role="alert" className="mt-2 text-pretty text-sm text-error">{error}</p>}
      {candidate && <MarketingDialog open labelledBy={title} onClose={() => { if (!saving) setCandidate(undefined); }} className="p-3">
        <section className="max-h-full w-full max-w-md space-y-4 overflow-auto rounded-2xl bg-surface-container-lowest p-5 text-on-surface">
          <h2 id={title} className="text-balance text-lg font-semibold">Tệp gốc cho bài {post}</h2>
          <div className="mx-auto flex max-h-52 max-w-64 justify-center overflow-hidden rounded-lg [&_img]:object-contain"><MediaPreview item={candidate} /></div>
          <MediaFileName name={candidate.name} />
          {limit(candidate)}
          {error && <p role="alert" className="text-sm text-error">{error}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" disabled={saving} className={button} onClick={() => { setCandidate(undefined); setError(''); }}>Hủy</button>
            <button type="button" disabled={saving} className={cn(button, 'border-primary bg-primary text-on-primary hover:bg-primary/90')} onClick={() => save(candidate)}>
              {saving ? 'Đang lưu…' : 'Lưu tệp'}
            </button>
          </div>
        </section>
      </MarketingDialog>}
    </div>
  </li>;
}
