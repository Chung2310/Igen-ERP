import { CampaignMediaPicker } from './CampaignMediaPicker';
import { MediaPreview, MediaFileName, readDriveMedia, type MediaFile } from './campaignMediaFiles';
import type { ResourceItem } from '../../../../../types/resource';
import type { PostLocks } from './campaignMediaAssignments';
import { validateEditorMediaMetadata, uploadEditorMedia } from '../../../shared/services/videoProjectMediaService';
import { createContext, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { ArrowRight, Check, ChevronDown, ChevronRight, Copy, Monitor, Plus, Pause, Play, Film, Presentation, Search, Trash2, Upload, X } from 'lucide-react';
import { ErpModal } from '../../../../../components/common/ErpModal';
import { DriveFilledFolderIcon } from '../../../../../components/resource/DriveFilledIcons';
import { cn } from '../../../../../modules/student-management/lib/utils';
import { deviceStyles, IGENCUT_RENDER_STYLE_LIBRARY } from '../../../../../../shared/marketing-suite/igencut-render-styles';
import { marketingCampaignService as api, type RenderVideoInput, type RenderDeviceOption, type RenderSourceMedia, type RenderVideoState } from '../../services/marketingCampaignService';

export type VideoDraft = {
  key: string;
  targets: string;
  finished?: boolean;
  aspectRatio?: '9:16' | '16:9';
  prompt?: string;
  previousStyle?: string;
  slideStyle?: string;
  slideImage?: File;
  preferImage?: boolean;
  file?: File;
  sourceId?: string;
  sourceMedia?: RenderSourceMedia;
  driveVideo?: ResourceItem;
  clip?: File;
  clipId?: string;
  machine?: Pick<RenderDeviceOption, 'device' | 'name' | 'online' | 'version'>;
  template?: RenderStyle;
  unavailable?: boolean;
  style: string;
  notes: string;
};

export function draftStyle(row: VideoDraft) {
  return row.template?.id === row.style ? row.template : IGENCUT_RENDER_STYLE_LIBRARY.find(style => style.id === row.style);
}

export function usesVideoSource(row: VideoDraft) {
  return !row.finished && !draftStyle(row)?.fromText;
}

export function hasVideoSource(row: VideoDraft) {
  return !!(row.file || row.driveVideo || row.sourceMedia || row.sourceId);
}

export function replaceVideoSource(rows: VideoDraft[], post: number, key: string, file?: File): VideoDraft[] {
  return rows.flatMap(row => {
    const targets = row.targets.split(',').map(Number);
    if (!usesVideoSource(row) || !targets.includes(post)) return [row];
    const updated = { ...row, file, sourceId: undefined, sourceMedia: undefined, driveVideo: undefined };
    if (targets.length === 1) return [updated];
    return [
      { ...row, targets: targets.filter(target => target !== post).join(',') },
      { ...updated, key, targets: String(post) },
    ];
  });
}

export function validateFinishedVideo(file: File) {
  if (validateEditorMediaMetadata(file).mediaType !== 'video' || !/\.(mp4|mov|webm)$/i.test(file.name)) {
    throw new Error('Chọn video MP4, MOV hoặc WebM.');
  }
}

export function assignFinishedVideos(rows: VideoDraft[], key: string, files: File[], count: number, locked?: PostLocks) {
  const row = rows.find(item => item.key === key);
  if (!row || !files.length) return rows;
  files.forEach(validateFinishedVideo);
  const used = new Set(rows.flatMap(item => parsePostTargets(item.targets, count)));
  const free = Array.from({ length: count }, (_, i) => i + 1).filter(post => !used.has(post) && !locked?.has(post));
  if (parsePostTargets(row.targets, count).some(post => locked?.has(post))) throw new Error('Bài đã có media.');
  const first = row.targets.trim() || String(free.shift() || '');
  if (!first || files.length > free.length + 1) throw new Error('Không đủ bài trống. Hãy chọn ít video hơn hoặc thêm lịch đăng.');
  const next = rows.map(item => item.key !== key ? item : {
    ...item, targets: first, finished: true, file: files[0], sourceId: undefined, sourceMedia: undefined,
  });
  return [...next, ...files.slice(1).map((file, i) => ({
    key: crypto.randomUUID(), targets: String(free[i]), finished: true, file, style: 'amber-talk', notes: '',
  }))];
}

async function uploadFinished(row: VideoDraft) {
  let file = row.file;
  if (!file && row.sourceMedia) {
    const response = await fetch(row.sourceMedia.url, { credentials: 'omit', referrerPolicy: 'no-referrer' });
    if (!response.ok) throw new Error('Không tải được video đã chọn từ Media của bạn.');
    const extension = new URL(row.sourceMedia.url).pathname.split('.').pop() || 'mp4';
    const name = 'video.' + extension;
    const type = response.headers.get('content-type')?.split(';')[0] || '';
    const { maxBytes } = validateEditorMediaMetadata({ name, type, size: Number(response.headers.get('content-length')) || 1 });
    const blob = await response.blob();
    if (blob.size > maxBytes) throw new Error('Video vượt quá giới hạn dung lượng.');
    file = new File([blob], name, { type });
  }
  if (!file) throw new Error('Chọn video hoàn chỉnh.');
  validateFinishedVideo(file);
  return (await uploadEditorMedia(file)).url;
}

type VideoAssignment = { draft: VideoDraft; posts: number[]; render?: RenderVideoInput };

export function videoAssignments(rows: VideoDraft[], count: number): VideoAssignment[] {
  const used = new Set<number>();
  return rows.map((row, i) => {
    const posts = row.targets.split(',').map(n => Number(n.trim()));
    if (posts.some(n => !Number.isInteger(n) || n < 1 || n > count || used.has(n)) || new Set(posts).size !== posts.length)
      throw new Error(`Video ${i + 1}: kiểm tra lại số thứ tự bài. Mỗi bài chỉ nhận một video.`);
    posts.forEach(n => used.add(n));
    if (row.finished) {
      if (!row.file && !row.sourceMedia) throw new Error('Video ' + (i + 1) + ': chọn video hoàn chỉnh.');
      if (row.file) validateFinishedVideo(row.file);
      return { draft: row, posts };
    }
    return { draft: row, posts, render: { posts, ...videoRenderInput(row, i) } };
  });
}

export function videoRenderInput(row: VideoDraft, i: number, allowMissingSource = false): Omit<RenderVideoInput, 'posts'> {
  if (row.machine?.online === false) throw new Error('Video ' + (i + 1) + ': máy dựng đang ngoại tuyến. Hãy chọn máy khác.');
  if (row.unavailable) throw new Error('Video ' + (i + 1) + ': mẫu không còn trên máy dựng. Hãy chọn lại mẫu.');
  const style = draftStyle(row);
  if (!style) throw new Error('Video ' + (i + 1) + ': chọn lại phong cách dựng.');
  if (row.style === 'dao-ly' && row.notes.trim().length < 6) throw new Error('Video ' + (i + 1) + ': nhập ít nhất 6 ký tự lời thoại.');
  if (style?.fromText) {
    const notes = row.prompt?.trim() || '';
    if (notes && (notes.length < 4 || notes.length > 3000)) throw new Error('Video ' + (i + 1) + ': nội dung slide cần từ 4 đến 3000 ký tự.');
    return { notes, style: row.style, aspectRatio: row.aspectRatio || '9:16', targetDevice: row.machine?.device };
  }
  if (row.file && row.file.size > 100 * 1024 * 1024) throw new Error(`Video ${i + 1} vượt quá 100 MB.`);
  if (!allowMissingSource && !hasVideoSource(row))
    throw new Error(`Video ${i + 1}: vui lòng chọn video nguồn.`);
  if (style?.requiresClip && !row.clip) throw new Error(`Video ${i + 1}: hãy thêm video bổ sung cho mẫu ${style.name}.`);
  if (row.clip && (!row.clip.size || row.clip.size > 100 * 1024 * 1024)) throw new Error(`Video ${i + 1}: clip bổ sung phải có dung lượng từ 1 byte đến 100 MB.`);
  return { sourceId: row.sourceId || '', clipId: row.clipId, notes: row.notes.trim(), style: row.style, targetDevice: row.machine?.device };
}

export function renderInputs(rows: VideoDraft[], count: number) {
  return videoAssignments(rows, count).flatMap(item => item.render ? [item.render] : []);
}

export async function prepareStudioVideo(row: VideoDraft) {
  const input = videoRenderInput(row, 0);
  if (input.aspectRatio && !input.notes) throw new Error('Nhập ít nhất 4 ký tự cho nội dung slide.');
  if (!input.aspectRatio && !input.sourceId) {
    const file = row.driveVideo ? await readDriveMedia(row.driveVideo, true, 100 * 1024 * 1024) : row.file;
    input.sourceId = (file ? await api.uploadRenderSource(file) : await api.importRenderSourceFromMedia(row.sourceMedia!._id)).id;
  }
  if (!input.aspectRatio && row.clip && !input.clipId) input.clipId = (await api.uploadRenderSource(row.clip)).id;
  return input;
}

export async function prepareCampaignVideos(rows: VideoDraft[], count: number, progress: (message: string) => void, remember: (key: string, id: string) => void) {
  const renderVideos: RenderVideoInput[] = [];
  const postMedia: { post: number; urls: string[] }[] = [];
  for (const { draft, posts, render } of videoAssignments(rows, count)) {
    if (!render) {
      progress('Đang tải video hoàn chỉnh cho bài ' + posts.join(', ') + '…');
      const url = await uploadFinished(draft);
      for (const post of posts) postMedia.push({ post, urls: [url] });
      continue;
    }
    if (!render.aspectRatio && !render.sourceId) {
      progress('Đang tải video nguồn cho bài ' + posts.join(', ') + '…');
      const file = draft.driveVideo ? await readDriveMedia(draft.driveVideo, true, 100 * 1024 * 1024) : draft.file;
      const source = file ? await api.uploadRenderSource(file) : await api.importRenderSourceFromMedia(draft.sourceMedia!._id);
      render.sourceId = source.id;
      remember(draft.key, source.id);
    }
    if (!render.aspectRatio && draft.clip && !render.clipId) render.clipId = (await api.uploadRenderSource(draft.clip)).id;
    if (render.aspectRatio && draft.slideImage && draftStyle(draft)?.openingImage) {
      progress('Đang tải ảnh mở đầu cho bài ' + posts.join(', ') + '…');
      render.openingImageId = (await api.uploadOpeningImage(draft.slideImage)).id;
    }
    renderVideos.push(render);
  }
  return { renderVideos, postMedia };
}

function FinishedPreview({ row }: { row: VideoDraft }) {
  const [local, setLocal] = useState('');
  useEffect(() => {
    if (!row.file) return;
    const url = URL.createObjectURL(row.file);
    setLocal(url);
    return () => URL.revokeObjectURL(url);
  }, [row.file]);
  const src = row.file ? local : row.sourceMedia?.url;
  return src ? <video controls playsInline preload="metadata" src={src} aria-label="Xem trước video hoàn chỉnh"
    className="max-h-72 w-full rounded-xl bg-surface-container-low object-contain" /> : null;
}

function aiVideoItem(media: RenderSourceMedia): ResourceItem {
  return {
    _id: 'ai:' + media._id, name: mediaTitle(media), fileUrl: media.url,
    mimeType: 'video/mp4', section: 'local', type: 'file', companyCode: '', parentId: null,
    createdAt: media.createdAt || '', updatedAt: media.createdAt || '',
  };
}

function selectedSource(row: VideoDraft): MediaFile[] {
  if (row.driveVideo) return [row.driveVideo];
  if (row.sourceMedia) return [aiVideoItem(row.sourceMedia)];
  return row.file ? [{ _id: row.key, name: row.file.name, localFile: row.file, kind: 'video' }] : [];
}

function mediaTitle(media: RenderSourceMedia) {
  return media.metadata?.title || 'Video trong Media của bạn';
}

function sourceButtonClass(selected: boolean) {
  return cn(
    'flex min-h-20 min-w-0 cursor-pointer w-full items-center gap-3 rounded-lg border p-3 text-left focus-within:border-primary focus-within:bg-primary/5 hover:bg-surface-container-low',
    selected ? 'border-primary bg-primary/5' : 'border-outline-variant bg-surface-container-lowest',
  );
}

const previewRoot = '/igencut-style-previews/';
type RenderStyle = (typeof IGENCUT_RENDER_STYLE_LIBRARY)[number];

export function stylePoster(style: RenderStyle) {
  return style.noPoster ? undefined : style.posterUrl ?? previewRoot + (style.posterFile ?? style.id + '.webp');
}

export function stylePreviewVideo(style: RenderStyle) {
  return style.imageOnly ? undefined : style.previewUrl ?? previewRoot + (style.previewFile ?? style.id + '.mp4');
}

export function StyleThumbnailPreview({ style, className = 'h-16 w-11 shrink-0 rounded-md object-cover' }: { style: RenderStyle; className?: string }) {
  const player = useRef<HTMLVideoElement>(null);
  const videoSrc = stylePreviewVideo(style);
  const poster = stylePoster(style);

  useEffect(() => {
    const video = player.current;
    if (!video || !videoSrc) return;
    const reducedMotion = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)')
      : null;
    let visible = true;
    const safePause = () => { try { video.pause(); } catch { /* jsdom */ } };
    const safePlay = () => { try { const p = video.play(); if (p && typeof p.catch === 'function') void p.catch(() => { }); } catch { /* jsdom */ } };
    function syncPlayback() {
      if (!visible || document.hidden || reducedMotion?.matches) safePause();
      else safePlay();
    }
    const observer = typeof IntersectionObserver !== 'undefined'
      ? new IntersectionObserver(([entry]) => {
        visible = Boolean(entry?.isIntersecting);
        syncPlayback();
      }, { threshold: 0.1 })
      : null;
    observer?.observe(video);
    reducedMotion?.addEventListener?.('change', syncPlayback);
    document.addEventListener('visibilitychange', syncPlayback);
    if (!observer) syncPlayback();
    return () => {
      observer?.disconnect();
      safePause();
      reducedMotion?.removeEventListener?.('change', syncPlayback);
      document.removeEventListener('visibilitychange', syncPlayback);
    };
  }, [videoSrc]);

  if (videoSrc) {
    return (
      <video
        ref={player}
        key={videoSrc}
        muted
        loop
        playsInline
        preload="metadata"
        poster={poster}
        src={videoSrc}
        aria-hidden="true"
        className={cn('bg-surface-container-low', className)}
      />
    );
  }
  if (!poster) return null;
  return <img className={className} src={poster} alt="" loading="lazy" />;
}

function StyleDetailsPreview({ style }: { style: RenderStyle }) {
  const [open, setOpen] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const videoSrc = stylePreviewVideo(style);

  useEffect(() => {
    const video = videoRef.current;
    if (!open || !video || !videoSrc) return;
    const reducedMotion = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reducedMotion) return;
    video.muted = true;
    try {
      const p = video.play();
      if (p && typeof p.catch === 'function') void p.catch(() => {});
    } catch { /* jsdom */ }
    return () => {
      try { video.pause(); } catch { /* jsdom */ }
    };
  }, [open, videoSrc]);

  return (
    <div className="text-xs">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(current => !current)}
        className="inline-flex cursor-pointer items-center gap-1.5 py-1 font-medium text-on-surface-variant hover:text-on-surface focus-visible:outline-2 focus-visible:outline-primary"
      >
        <ChevronRight size={14} aria-hidden="true" className={cn('shrink-0 transition-transform duration-150', open && 'rotate-90')} />
        Xem trước mẫu {style.name}
      </button>
      {open && (
        <div className="mt-2.5 flex flex-col items-center gap-2.5 rounded-xl border border-outline-variant bg-surface-container-low/50 p-3 text-center">
          <div className="w-48 max-w-full shrink-0">
            {style.imageOnly ? (style.noPoster ? null : <img src={stylePoster(style)} alt={style.name} className="w-full rounded-lg" />) : (
              <video
                ref={videoRef}
                key={videoSrc}
                autoPlay
                controls
                muted
                loop
                playsInline
                preload="auto"
                poster={stylePoster(style)}
                aria-label={'Video mẫu ' + style.name}
                className="aspect-9/16 w-full rounded-lg bg-surface-container-low object-contain"
                src={videoSrc}
              />
            )}
          </div>
          {style.description && <p className="max-w-md text-pretty text-xs text-on-surface-variant">{style.description}</p>}
        </div>
      )}
    </div>
  );
}

function StylePreview({ style }: { style: RenderStyle }) {
  const player = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  const [failed, setFailed] = useState(false);
  const paused = useRef(false);

  useEffect(() => {
    const video = player.current;
    if (!video) return;
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    let visible = false;
    function syncPlayback() {
      if (!visible || document.hidden || reducedMotion.matches || paused.current) video.pause();
      else void video.play().catch(() => { });
    }
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting && entry.intersectionRatio >= 0.35;
      syncPlayback();
    }, { threshold: [0, 0.35] });
    observer.observe(video);
    reducedMotion.addEventListener('change', syncPlayback);
    document.addEventListener('visibilitychange', syncPlayback);
    return () => {
      observer.disconnect();
      video.pause();
      reducedMotion.removeEventListener('change', syncPlayback);
      document.removeEventListener('visibilitychange', syncPlayback);
    };
  }, []);

  return <div className="relative aspect-9/16 overflow-hidden rounded-lg bg-surface-container-low">
    <video ref={player} muted loop playsInline preload="none" poster={stylePoster(style)}
      src={style.previewUrl ?? previewRoot + (style.previewFile ?? style.id + '.mp4')}
      aria-hidden="true" className="size-full object-cover"
      onPlaying={() => setPlaying(true)} onPause={() => setPlaying(false)} onError={() => setFailed(true)} />
    {failed ? <span role="status" className="absolute inset-x-0 bottom-0 bg-surface p-2 text-xs">Không tải được video mẫu</span>
      : <button type="button" aria-label={(playing ? 'Tạm dừng' : 'Phát') + ' video mẫu ' + style.name}
        className="absolute inset-0 flex items-start justify-end rounded-lg p-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
        onClick={() => {
          const video = player.current;
          if (!video) return;
          paused.current = !video.paused;
          if (paused.current) video.pause();
          else void video.play().catch(() => setFailed(true));
        }}>
        <span className="grid size-8 place-items-center rounded-full bg-surface-container-lowest/90 text-on-surface">
          {playing ? <Pause size={16} aria-hidden="true" /> : <Play size={16} aria-hidden="true" />}
        </span>
      </button>}
  </div>;
}

export function normalizeSearch(value: string) {
  return value.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');
}

export function parsePostTargets(value: string, count: number): number[] {
  const unique = new Set<number>();
  for (const part of value.split(',')) {
    const num = Number(part.trim());
    if (Number.isInteger(num) && num >= 1 && num <= count) unique.add(num);
  }
  return Array.from(unique).sort((a, b) => a - b);
}

function formatPostTargets(posts: number[]): string {
  return [...new Set(posts)].sort((a, b) => a - b).join(', ');
}

function PostTargetDropdown({
  id,
  count,
  labels,
  value,
  usedByOther,
  locked,
  disabled,
  onChange,
}: {
  id: string;
  count: number;
  labels: string[];
  value: string;
  usedByOther: ReadonlyMap<number, number>;
  locked?: PostLocks;
  disabled?: boolean;
  onChange: (nextValue: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const selected = parsePostTargets(value, count);
  const selectedSet = new Set(selected);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open]);

  function togglePost(postNumber: number) {
    if (usedByOther.has(postNumber) || (locked?.has(postNumber) && !selectedSet.has(postNumber))) return;
    const next = selectedSet.has(postNumber)
      ? selected.filter(num => num !== postNumber)
      : [...selected, postNumber];
    onChange(formatPostTargets(next));
  }

  const summaryText = selected.length === 0
    ? 'Chọn ngày / bài nhận video'
    : selected.length === 1
      ? `Bài ${selected[0]}${labels[selected[0] - 1] ? ` · ${labels[selected[0] - 1]}` : ''}`
      : `Đã chọn ${selected.length} bài: ${selected.map(num => `Bài ${num}`).join(', ')}`;

  return (
    <div ref={containerRef} className="relative space-y-2">
      <button
        id={id}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => setOpen(current => !current)}
        className={cn(
          'flex min-h-10 w-full items-center justify-between gap-2 rounded-md border bg-surface-container-lowest px-3 py-2 text-left text-sm font-normal focus:border-primary focus:outline-none disabled:cursor-not-allowed disabled:opacity-60',
          open ? 'border-primary' : 'border-outline-variant',
          selected.length === 0 ? 'text-on-surface-variant' : 'text-on-surface',
        )}
      >
        <span className="min-w-0 flex-1 truncate">{summaryText}</span>
        <ChevronDown size={16} aria-hidden="true" className={cn('shrink-0 text-on-surface-variant', open && 'rotate-180')} />
      </button>

      {open && (
        <ul
          id={menuId}
          role="listbox"
          aria-multiselectable="true"
          aria-label="Danh sách bài nhận video theo thứ tự ngày"
          className="mt-1.5 max-h-56 w-full overflow-y-auto rounded-lg border border-outline-variant bg-surface-container-lowest p-1 shadow-sm"
        >
          {Array.from({ length: count }, (_, index) => {
            const postNumber = index + 1;
            const postLabel = labels[index] || `Bài ${postNumber}`;
            const isSelected = selectedSet.has(postNumber);
            const assignedVideoIndex = usedByOther.get(postNumber);
            const isTaken = assignedVideoIndex !== undefined || (locked?.has(postNumber) && !isSelected);
            return (
              <li key={postNumber} role="option" aria-selected={isSelected}>
                <button
                  type="button"
                  disabled={isTaken}
                  onClick={() => togglePost(postNumber)}
                  className={cn(
                    'flex min-h-9 w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-sm font-normal focus-visible:outline-2 focus-visible:outline-primary',
                    isSelected
                      ? 'bg-primary/10 text-primary'
                      : isTaken
                        ? 'cursor-not-allowed text-on-surface-variant opacity-50'
                        : 'text-on-surface hover:bg-primary/5',
                  )}
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      'flex size-4 shrink-0 items-center justify-center rounded border',
                      isSelected ? 'border-primary bg-primary text-on-primary' : 'border-outline-variant bg-surface-container-lowest',
                    )}
                  >
                    {isSelected && <Check size={12} strokeWidth={3} />}
                  </span>
                  <span className="shrink-0 tabular-nums font-medium">Bài {postNumber}</span>
                  <span className="min-w-0 flex-1 truncate text-xs text-on-surface-variant">{postLabel}</span>
                  {isTaken && (
                    <span className="shrink-0 rounded-full bg-surface-container-low px-2 py-0.5 text-xs text-on-surface-variant">
                      {assignedVideoIndex === undefined ? locked?.get(postNumber) : 'Video ' + (assignedVideoIndex + 1)}
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {selected.length > 1 && (
        <ul aria-label="Các bài đã chọn nhận video" className="flex max-h-28 flex-wrap overflow-y-auto gap-1.5">
          {selected.map(postNumber => {
            const postLabel = labels[postNumber - 1];
            return (
              <li
                key={postNumber}
                className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-primary/30 bg-primary/10 px-2.5 py-1 text-xs text-on-surface"
              >
                <span className="truncate tabular-nums">
                  Bài {postNumber}{postLabel ? ` · ${postLabel}` : ''}
                </span>
                <button
                  type="button"
                  disabled={disabled}
                  aria-label={`Bỏ chọn Bài ${postNumber}`}
                  onClick={() => togglePost(postNumber)}
                  className="flex size-4 shrink-0 items-center justify-center rounded-full text-on-surface-variant hover:bg-surface-container-lowest hover:text-on-surface focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-50"
                >
                  <X size={12} aria-hidden="true" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function useRenderDevices() {
  const [devices, setDevices] = useState<RenderDeviceOption[] | null>(null);
  const [error, setError] = useState(false);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        const result = await api.renderDevices(AbortSignal.any([controller.signal, AbortSignal.timeout(12000)]));
        if (controller.signal.aborted) return;
        if (!Array.isArray(result)) throw new Error();
        setDevices(result);
        setError(false);
      } catch {
        if (controller.signal.aborted) return;
        setError(true);
      }
      timer = setTimeout(refresh, 10000);
    }
    void refresh();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [reload]);

  return { devices, error, retry: () => setReload(n => n + 1) };
}

function deviceSummary(item: RenderDeviceOption) {
  if (!item.styles) return 'Thư viện mặc định';
  const slides = item.styles.filter(style => style.fromText).length;
  return 'v' + item.version + ' · ' + (item.styles.length - slides) + ' mẫu chỉnh sửa · ' + slides + ' mẫu slide';
}

function RenderMachinePicker({ machine, select, pairingControls, connection }: {
  pairingControls: ReactNode;
  connection: ReturnType<typeof useRenderDevices>;
  machine: VideoDraft['machine'];
  select: (machine?: RenderDeviceOption) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const { devices, error, retry } = connection;
  const online = devices?.filter(item => item.online !== false) ?? [];
  const selected = machine ? devices?.find(item => item.device === machine.device) : online.length === 1 ? online[0] : undefined;

  function choose(item?: RenderDeviceOption) {
    select(item);
    setOpen(false);
  }
  const matches = devices?.filter(item => normalizeSearch(item.name).includes(normalizeSearch(query.trim()))) ?? [];
  const option = 'flex w-full min-w-0 items-center gap-3 rounded-lg border border-outline-variant p-3 text-left text-sm hover:bg-surface-container-low aria-pressed:border-primary aria-pressed:bg-primary/5 focus-visible:outline-2 focus-visible:outline-primary';
  return <div>
    <span className="mb-1.5 block text-xs text-on-surface-variant">Thiết bị dựng iGenCut</span>
    <button type="button" aria-haspopup="dialog" aria-expanded={open} className={option}
      onClick={() => { setQuery(''); setOpen(true); }}>
      <Monitor size={18} className="shrink-0 text-primary" aria-hidden="true" />
      <span className="min-w-0 flex-1 truncate font-medium">{machine?.name || 'Tự động'}</span>
      <span className="flex shrink-0 items-center gap-1 text-xs font-medium text-primary">
        <Search size={14} aria-hidden="true" />{machine ? 'Đổi máy' : 'Tìm máy'}
      </span>
    </button>
    {selected && <p className="mt-1 text-pretty text-xs tabular-nums text-on-surface-variant">{!machine && selected.name + ' · '}{deviceSummary(selected)}</p>}
    {!machine && !online.length && !!devices?.length && <p role="status" className="mt-1 text-pretty text-xs text-on-surface-variant">Chưa có máy trực tuyến. Chọn máy để xem các mẫu đã đồng bộ.</p>}
    {!machine && online.length > 1 && <p className="mt-1 text-pretty text-xs text-on-surface-variant">Tổng hợp mẫu từ {online.length} máy trực tuyến.</p>}
    {machine?.online === false && <p role="status" className="mt-1 text-pretty text-xs text-error">Máy ngoại tuyến. Bạn có thể xem mẫu đã đồng bộ hoặc chọn máy khác để dựng.</p>}
    <ErpModal native isOpen={open} title="Chọn thiết bị dựng iGenCut" maxWidth="max-w-lg" onClose={() => setOpen(false)}>
      <input type="search" aria-label="Tìm tên hoặc mã máy" placeholder="Tìm tên hoặc mã máy" value={query}
        onChange={event => setQuery(event.target.value)}
        className="w-full rounded-lg border border-outline-variant bg-surface-container-lowest px-3 py-2 text-sm focus:border-primary focus:outline-none" />
      <button type="button" className={option} aria-pressed={!machine} onClick={() => choose()}>
        <span className="flex-1 font-medium">Tự động<span className="block text-xs font-normal text-on-surface-variant">Máy trực tuyến có mẫu đã chọn sẽ nhận video.</span></span>
        {!machine && <Check size={16} aria-hidden="true" />}
      </button>
      {error ? <div role="alert" className="space-y-2 text-sm">
        <p className="text-pretty">Không tải được danh sách máy iGenCut.</p>
        <button type="button" className="font-medium text-primary" onClick={() => { retry(); }}>Thử lại</button>
      </div> : !devices ? <p role="status" className="text-pretty text-sm">Đang tìm máy trực tuyến…</p> : <>
        {machine && !devices.some(item => item.device === machine.device) &&
          <p role="status" className="break-words text-pretty text-sm">{machine.name} đang ngoại tuyến. Hãy kết nối lại hoặc chọn máy khác.</p>}
        {matches.length ? <ul className="space-y-2">
          {matches.map(item => <li key={item.device}>
            <button type="button" className={option} aria-pressed={machine?.device === item.device} onClick={() => choose(item)}>
              <Monitor size={18} aria-hidden="true" className="shrink-0" />
              <span className="min-w-0 flex-1 break-words font-medium">{item.name}<span className="block text-xs font-normal tabular-nums text-on-surface-variant">{deviceSummary(item)}</span></span>
              <span className="shrink-0 text-xs text-on-surface-variant">{item.online === false ? 'Ngoại tuyến' : item.busy ? 'Đang bận' : 'Sẵn sàng'}</span>
              {machine?.device === item.device && <Check size={16} aria-hidden="true" />}
            </button>
          </li>)}
        </ul> : devices.length ? <p role="status" className="text-pretty text-sm">Không tìm thấy máy phù hợp. <button type="button" className="font-medium text-primary" onClick={() => setQuery('')}>Xóa tìm kiếm</button></p>
          : <p role="status" className="text-pretty text-sm">Chưa có máy trực tuyến. Mở ứng dụng iGenCut trên máy tính và đăng nhập cùng tài khoản ERP. Danh sách tự cập nhật sau mỗi 10 giây.</p>}
      </>}
      {pairingControls}
    </ErpModal>
  </div>;
}

function SlideContent({ row, brief, update, standalone }: {
  standalone: boolean;
  row: VideoDraft;
  brief?: string;
  update: (fields: Partial<VideoDraft>) => void;
}) {
  const prompt = row.prompt || '';
  const invalid = !!prompt.trim() && prompt.trim().length < 4;
  return <div>
    <label className="mb-1.5 block font-medium" htmlFor={row.key + '-notes'}>Nội dung</label>
    <div className={cn('overflow-hidden rounded-lg border bg-surface-container-lowest focus-within:ring-1 focus-within:ring-primary', invalid ? 'border-error' : 'border-outline-variant focus-within:border-primary')}>
      <textarea id={row.key + '-notes'} rows={3} maxLength={3000}
        value={prompt} onChange={event => update({ prompt: event.target.value })}
        aria-invalid={invalid} aria-describedby={row.key + '-hint'}
        placeholder={row.style === 'podcast-cam-hung' ? 'Nhập nội dung hoặc chủ đề podcast…' : row.style === 'chinese-saying' ? 'Ví dụ: 6 câu tiếng Trung khi gọi món ở nhà hàng.' : 'Ví dụ: 5 câu trắc nghiệm HSK 1 về gia đình, kèm đáp án.'}
        className="block w-full resize-y bg-transparent px-3 py-2 text-sm outline-none" />
      <div className="flex min-h-10 flex-wrap items-center justify-between gap-x-2 border-t border-outline-variant px-3 text-xs text-on-surface-variant">
        {brief?.trim() && !prompt.trim() ? <button type="button"
          className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-md font-medium text-on-surface no-underline transition-colors hover:text-primary focus-visible:outline-2 focus-visible:outline-primary"
          onClick={() => update({ prompt: brief.slice(0, 3000) })}>
          <Plus size={15} aria-hidden="true" className="text-primary" />Dùng nội dung chiến dịch{brief.length > 3000 ? ' (3000 ký tự đầu)' : ''}
        </button> : <span>{invalid ? '' : 'Tự tạo slide và giọng đọc'}</span>}
        <span className="ml-auto tabular-nums">{prompt.length}/3000</span>
      </div>
    </div>
    <p id={row.key + '-hint'} className={cn('mt-1 text-pretty text-xs', invalid ? 'text-error' : standalone ? 'sr-only' : 'text-on-surface-variant')}>
      {invalid || standalone ? 'Nhập ít nhất 4 ký tự cho nội dung slide.' : 'Để trống nếu bạn muốn AI soạn kịch bản theo chủ đề từng bài. Bạn sẽ duyệt trước khi gửi iGenCut.'}
    </p>
  </div>;
}

function SlideRatio({ row, update }: { row: VideoDraft; update: (ratio: '9:16' | '16:9') => void }) {
  return <fieldset className="min-w-0">
    <legend className="mb-1.5 text-xs text-on-surface-variant">Tỷ lệ khung hình</legend>
    <div className="grid grid-cols-2 gap-2">
      {(['9:16', '16:9'] as const).map(ratio => <label key={ratio} className="relative min-w-0">
        <input type="radio" name={row.key + '-ratio'} value={ratio} checked={(row.aspectRatio || '9:16') === ratio}
          onChange={() => update(ratio)} className="peer sr-only" />
        <span className="flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-lg border border-outline-variant py-3.5 text-xs font-medium hover:bg-surface-container-low peer-checked:border-primary peer-checked:bg-primary/5 peer-checked:ring-1 peer-checked:ring-inset peer-checked:ring-primary peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-primary">
          <span aria-hidden="true" className={cn('rounded-xs border', ratio === '9:16' ? 'h-4 w-2.5' : 'h-2.5 w-4')} />
          {ratio === '9:16' ? 'Dọc 9:16' : 'Ngang 16:9'}
        </span>
      </label>)}
    </div>
  </fieldset>;
}

export function RenderForm({ videoSourceOnly, rows, change, count, busy, labels, activeKey, brief, duplicate, locked, standalone = false }: {
  standalone?: boolean;
  locked?: PostLocks;
  activeKey?: string;
  videoSourceOnly?: boolean;
  brief?: string;
  duplicate?: () => void;
  labels: string[];
  rows: VideoDraft[];
  change: (rows: VideoDraft[]) => void;
  count: number;
  busy: boolean;
}) {
  const connection = useRenderDevices();
  const { devices } = connection;
  useEffect(() => {
    if (!devices || busy) return;
    let changed = false;
    const next = rows.map(row => {
      if (row.finished) return row;
      const device = row.machine && devices.find(item => item.device === row.machine?.device);
      const machine = row.machine && {
        device: row.machine.device, name: device?.name ?? row.machine.name,
        version: device?.version ?? row.machine.version, online: !!device && device.online !== false,
      };
      const options = deviceStyles(devices, machine?.device);
      const preferred = row.preferImage && row.slideImage && draftStyle(row)?.fromText
        ? options.find(item => item.fromText && item.openingImage) : undefined;
      const selected = preferred ?? options.find(item => item.id === row.style)
        ?? (row.preferImage && draftStyle(row)?.fromText ? options.find(item => item.fromText) : undefined);
      const fresh = !row.machine && !row.template && row.style === 'amber-talk' && !hasVideoSource(row) && !row.notes;
      const template = selected ?? (fresh ? options.find(item => !item.fromText) ?? (!videoSourceOnly ? options[0] : undefined) : undefined);
      const unavailable = !template;
      const snapshot = template && (row.template || template !== IGENCUT_RENDER_STYLE_LIBRARY.find(item => item.id === template.id)) ? template : row.template;
      if (Boolean(row.unavailable) === unavailable && JSON.stringify(machine) === JSON.stringify(row.machine)
        && JSON.stringify(snapshot) === JSON.stringify(row.template) && (!template || template.id === row.style)) return row;
      changed = true;
      return { ...row, machine, unavailable, preferImage: preferred ? false : row.preferImage, style: template?.id ?? row.style, template: snapshot };
    });
    if (changed) change(next);
  }, [devices, rows, busy, change, videoSourceOnly]);
  const [pairing, setPairing] = useState<{ pairingToken: string; expiresAt: number } | null>(null);
  const [pairBusy, setPairBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [pairError, setPairError] = useState('');
  const [stylePickerFor, setStylePickerFor] = useState<string | null>(null);
  const [styleSearch, setStyleSearch] = useState('');
  const [mediaPickerFor, setMediaPickerFor] = useState<string | null>(null);
  const [fileError, setFileError] = useState<{ key: string; message: string } | null>(null);

  useEffect(() => {
    if (!pairing) return;
    const timer = setTimeout(() => setPairing(null), Math.max(0, pairing.expiresAt - Date.now()));
    return () => clearTimeout(timer);
  }, [pairing]);

  async function pair() {
    setPairBusy(true);
    setPairError('');
    setCopied(false);
    try {
      setPairing(await api.pairDevice());
    } catch (error) {
      setPairError(error instanceof Error ? error.message : 'Không tạo được mã ghép máy.');
    } finally {
      setPairBusy(false);
    }
  }

  function patch(key: string, fields: Partial<VideoDraft>) {
    change(rows.map(row => row.key === key ? { ...row, ...fields } : row));
  }

  const field = 'block w-full rounded-lg border border-outline-variant bg-surface-container-lowest p-2 text-on-surface focus:border-primary focus:outline-none';
  const terms = normalizeSearch(styleSearch).trim().split(/\s+/);
  const selectedRow = rows.find(row => row.key === stylePickerFor);
  const currentStyle = selectedRow?.style;
  const library = deviceStyles(devices ?? [], selectedRow?.machine?.device);
  const libraryDevices = devices?.filter(item => selectedRow?.machine ? item.device === selectedRow.machine.device : item.online !== false) ?? [];
  const showSlides = Boolean(library.find(item => item.id === currentStyle)?.fromText ?? (selectedRow && draftStyle(selectedRow)?.fromText));
  const slideCount = library.filter(style => style.fromText).length;
  const filteredStyles = library.filter(style => {
    if (Boolean(style.fromText) !== showSlides) return false;
    const text = normalizeSearch([style.id, style.name, style.category, style.description, ...style.tags].join(' '));
    return terms.every(term => text.includes(term));
  });
  const pairingControls = (
    <div className="space-y-2 border-t border-outline-variant pt-3 text-sm text-on-surface-variant">
      <button type="button" className="block text-primary focus-visible:outline-2 focus-visible:outline-primary" disabled={pairBusy} onClick={() => void pair()}>
        {pairBusy ? 'Đang tạo mã ghép máy…' : 'Tạo mã ghép máy'}
      </button>
      {pairing && <label className="block">Mã ghép có hiệu lực 5 phút. Sao chép vào mục Tài khoản trên iGenCut.
        <input className={field} readOnly value={pairing.pairingToken} onFocus={event => event.currentTarget.select()} />
      </label>}
      {pairing && <button type="button" className="text-primary focus-visible:outline-2 focus-visible:outline-primary" onClick={async () => {
        try {
          await navigator.clipboard.writeText(pairing.pairingToken);
          setCopied(true);
          setPairError('');
        } catch {
          setPairError('Chọn mã ở trên và sao chép thủ công.');
        }
      }}>{copied ? 'Đã sao chép mã' : 'Sao chép mã ghép'}</button>}
      {pairError && <p role="alert" className="text-pretty">{pairError}</p>}
    </div>
  );
  const mediaTarget = rows.find(row => row.key === mediaPickerFor);

  return <>
    <fieldset disabled={busy} className="block w-full min-w-0 space-y-4 text-sm text-on-surface">
      <legend className="sr-only">Thiết lập video</legend>
      {rows.map((row, i) => {
        if (activeKey && activeKey !== row.key) return null;
        const options = deviceStyles(devices ?? [], row.machine?.device);
        const style = options.find(item => item.id === row.style) ?? draftStyle(row);
        const modeStyle = (slide: boolean) => {
          const preferred = slide ? row.slideStyle || 'chalkboard-quiz' : row.previousStyle || 'amber-talk';
          const matching = options.filter(item => Boolean(item.fromText) === slide);
          return matching.find(item => item.id === preferred) ?? matching[0];
        };
        const libraryName = row.driveVideo?.name || (row.sourceMedia && mediaTitle(row.sourceMedia));
        const mode = row.finished ? 'finished' : style?.fromText ? 'slide' : 'video';
        const showTargets = labels.length > 0 && (count !== 1 || row.targets.trim() !== '1');
        const usedByOther = new Map<number, number>();
        rows.forEach((other, otherIndex) => {
          if (other.key === row.key) return;
          for (const postNumber of parsePostTargets(other.targets, count)) {
            if (!usedByOther.has(postNumber)) usedByOther.set(postNumber, otherIndex);
          }
        });
        return <fieldset key={row.key} className={cn('@container block w-full min-w-0 space-y-3', !activeKey && (showTargets || rows.length > 1) && 'rounded-xl border border-outline-variant p-3')}>
          <legend className="sr-only">Video {i + 1}</legend>
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-2 font-semibold"><Film size={17} aria-hidden="true" className="text-primary" />
              {showTargets ? 'Video ' + (i + 1) : 'Thiết lập video'}
            </span>
            <div className="ml-auto flex items-center gap-1.5">
              {duplicate && <button type="button" onClick={duplicate} title="Nhân bản" aria-label="Nhân bản"
                className="inline-flex size-8 cursor-pointer items-center justify-center rounded-lg border border-outline-variant bg-surface-container-lowest text-on-surface-variant transition-colors hover:border-primary/40 hover:bg-primary/5 hover:text-primary focus-visible:outline-2 focus-visible:outline-primary">
                <Copy size={15} aria-hidden="true" />
                <span className="sr-only">Nhân bản</span>
              </button>}
              <button type="button" title="Bỏ video" className={cn('inline-flex cursor-pointer items-center justify-center rounded-lg focus-visible:outline-2 focus-visible:outline-primary',
                standalone ? 'min-h-9 border border-error/30 bg-error/10 px-3 text-sm font-semibold text-error hover:bg-error/20 disabled:opacity-50'
                  : 'size-8 border border-outline-variant bg-surface-container-lowest text-on-surface-variant transition-colors hover:border-error/40 hover:bg-error/5 hover:text-error')}
                aria-label={'Bỏ video ' + (i + 1)} onClick={() => change(rows.filter(item => item.key !== row.key))}>
                {standalone ? 'Bỏ video' : <><Trash2 size={15} aria-hidden="true" /><span className="sr-only">Bỏ video</span></>}
              </button>
            </div>
          </div>
          {showTargets && <div>
            <label htmlFor={row.key + '-posts'} className="mb-1 block text-xs font-medium text-on-surface-variant">Gắn vào bài đăng</label>
            <PostTargetDropdown
              id={row.key + '-posts'}
              count={count}
              labels={labels}
              value={row.targets}
              usedByOther={usedByOther} locked={locked}
              disabled={busy}
              onChange={nextValue => patch(row.key, { targets: nextValue })}
            />
          </div>}
          {!videoSourceOnly && <fieldset className="min-w-0 space-y-1.5">
            <legend className="sr-only">Cách tạo video {i + 1}</legend>
            <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-surface-container-low p-1">
              {[
                { value: 'video', icon: Film, label: 'Chỉnh sửa video', hint: 'Dựng từ video quay sẵn' },
                { value: 'slide', icon: Presentation, label: 'Tạo video theo mẫu', hint: 'AI tạo mới từ nội dung' },
              ].map(({ value, icon: Icon, label, hint }) => (
                <label key={label} className="relative min-w-0">
                  <input type="radio" className="peer sr-only" name={row.key + '-mode'} aria-label={label}
                    value={value} checked={mode === value} disabled={!modeStyle(value === 'slide')}
                    onChange={() => {
                      setFileError(null);
                      const slide = value === 'slide';
                      if (slide === Boolean(style?.fromText) && !row.unavailable) patch(row.key, { finished: false });
                      else {
                        const template = modeStyle(slide);
                        if (template) patch(row.key, {
                          finished: false, style: template.id, template, unavailable: false,
                          ...(slide ? { previousStyle: row.style } : { slideStyle: row.style })
                        });
                      }
                    }} />
                  <span className="flex h-full cursor-pointer items-center gap-2.5 rounded-lg px-3 py-2 text-left text-on-surface-variant transition-colors hover:bg-surface-container-high peer-checked:bg-surface-container-lowest peer-checked:text-on-surface peer-checked:shadow-xs peer-checked:ring-1 peer-checked:ring-primary peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-primary peer-disabled:cursor-not-allowed peer-disabled:opacity-50">
                    <span className={cn('flex size-8 shrink-0 items-center justify-center rounded-lg bg-surface-container-high/70', mode === value && 'bg-primary/10 text-primary')}>
                      <Icon size={16} aria-hidden="true" />
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-xs font-semibold sm:text-sm">{label}</span>
                      <span className="hidden truncate text-[11px] font-normal text-on-surface-variant sm:block">{hint}</span>
                    </span>
                  </span>
                </label>
              ))}
            </div>
            {mode !== 'slide' && (standalone || row.finished) && <p className={cn('text-pretty', standalone
              ? 'rounded-lg border-l-2 border-primary bg-primary/10 px-3 py-2 text-sm font-medium text-on-surface'
              : 'text-xs text-on-surface-variant')}>
              {row.finished ? 'Dùng trực tiếp, không qua iGenCut. Khi chọn nhiều tệp, video đầu dùng bài đã chọn, các video sau lần lượt nhận bài trống.' : 'Chọn video từ thiết bị hoặc thư viện Media, sau đó chọn phong cách dựng.'}
            </p>}
          </fieldset>}
          <div className="grid min-w-0 gap-3">
            {mode === 'slide' && row.slideImage && <div className="flex min-w-0 items-center gap-3 rounded-lg border border-outline-variant p-2">
              <div className="size-14 shrink-0 overflow-hidden rounded-lg">
                <MediaPreview item={{ _id: row.key, kind: 'image', name: row.slideImage.name, localFile: row.slideImage }} thumbnail />
              </div>
              <div className="min-w-0 text-sm">
                <MediaFileName name={row.slideImage.name} />
                <p role="status" className="text-pretty text-xs text-on-surface-variant">
                  {connection.error ? 'Chưa kiểm tra được mẫu hỗ trợ ảnh. Hãy thử kết nối lại máy dựng.' :
                    !devices ? 'Đang kiểm tra mẫu hỗ trợ ảnh…' : style?.openingImage ? 'Ảnh hiển thị trong 3 giây đầu video.' :
                      options.some(item => item.openingImage) ? 'Mẫu này chỉ dùng văn bản. Chọn Podcast truyền cảm hứng để dùng ảnh mở đầu.' :
                        'Mẫu này chỉ dùng văn bản. Hãy kết nối máy iGenCut hỗ trợ ảnh mở đầu để dùng ảnh này.'}
                </p>
              </div>
            </div>}
            {mode !== 'slide' && <div>
              {showTargets && <span className="mb-1.5 block text-xs text-on-surface-variant">{row.finished ? 'Video hoàn chỉnh' : 'Video nguồn'}</span>}
              <div role="group" aria-label={`Chọn nguồn video cho video ${i + 1}`} className="grid gap-2 sm:grid-cols-2">
                <label className={sourceButtonClass(Boolean(row.file))}>
                  <input
                    ref={input => {
                      if (!input || row.finished || typeof DataTransfer === 'undefined') return;
                      if (!row.file) {
                        if (input.files?.length) input.value = '';
                        return;
                      }
                      if (input.files?.[0] === row.file) return;
                      const transfer = new DataTransfer();
                      transfer.items.add(row.file);
                      input.files = transfer.files;
                    }}
                    className="sr-only"
                    type="file" multiple={row.finished}
                    accept="video/mp4,video/quicktime,video/webm,.mp4,.mov,.webm"
                    aria-describedby={`render-source-help-${row.key}`}
                    onChange={event => {
                      const files = Array.from(event.currentTarget.files || []);
                      if (row.finished) {
                        event.currentTarget.value = '';
                        try {
                          change(assignFinishedVideos(rows, row.key, files, count, locked));
                          setFileError(null);
                        } catch (error) { setFileError({ key: row.key, message: (error as Error).message }); }
                        return;
                      }
                      const file = files[0];
                      if (file) patch(row.key, { file, sourceId: undefined, sourceMedia: undefined, driveVideo: undefined });
                    }}
                  />
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-md bg-surface-container-low text-primary" aria-hidden="true">
                    <Upload size={18} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium text-on-surface">{row.file ? 'Video đã chọn' : 'Tải video từ thiết bị'}</span>
                    <span id={`render-source-help-${row.key}`} className="block min-w-0 truncate text-xs text-on-surface-variant">
                      {row.file ? <MediaFileName name={row.file.name} /> : (row.finished ? 'Chọn nhiều tệp · Tối đa 200\u00A0MB/tệp' : 'MP4, MOV, WebM · Tối đa 100\u00A0MB')}
                    </span>
                  </span>
                </label>
                <button
                  type="button"
                  aria-haspopup="dialog"
                  aria-expanded={mediaPickerFor === row.key}
                  aria-pressed={Boolean(libraryName)}
                  onClick={() => setMediaPickerFor(row.key)}
                  className={sourceButtonClass(Boolean(libraryName))}
                >
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-md bg-amber-500/10" aria-hidden="true">
                    <DriveFilledFolderIcon className="size-5" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium text-on-surface">Tải lên từ iGen Drive</span>
                    <span className="block truncate text-xs text-on-surface-variant">{libraryName || 'Chọn video đã lưu'}</span>
                  </span>
                  <ArrowRight size={16} aria-hidden="true" />
                </button>
              </div>
              {fileError?.key === row.key && <p role="alert" className="mt-2 text-pretty text-xs text-error">{fileError.message}</p>}
              {libraryName && <div className="mt-2 flex min-w-0 items-center justify-between gap-2 rounded-md border border-outline-variant bg-surface-container-lowest p-2">
                <span className="flex min-w-0 items-center gap-2 text-sm text-on-surface">
                  <Film size={16} className="shrink-0 text-primary" aria-hidden="true" />
                  <span className="truncate">Đã chọn: {libraryName}</span>
                </span>
                <button type="button" className="shrink-0 text-primary focus-visible:outline-2 focus-visible:outline-primary" onClick={() => patch(row.key, { sourceMedia: undefined, driveVideo: undefined, sourceId: undefined })}>
                  Bỏ chọn
                </button>
              </div>}
            </div>}

            {!row.finished && <div className="min-w-0">
              {row.unavailable && <p role="status" className="mb-1 text-pretty text-sm text-error">Mẫu này không còn trên máy dựng. Hãy chọn lại mẫu.</p>}
              <span className="mb-1.5 block text-xs text-on-surface-variant">{style?.fromText ? 'Mẫu slide' : 'Phong cách dựng'}</span>
              <button
                type="button"
                aria-haspopup="dialog"
                aria-expanded={stylePickerFor === row.key}
                onClick={() => { setStyleSearch(''); setStylePickerFor(row.key); }}
                className="flex w-full min-w-0 items-center gap-3 rounded-lg border border-outline-variant bg-surface-container-lowest px-3 py-2 text-left text-on-surface hover:bg-surface-container-low focus-visible:border-primary focus-visible:outline-2 focus-visible:outline-primary"
              >
                {style && <StyleThumbnailPreview style={style} />}
                <span className="min-w-0 flex-1">
                  <span className="block text-xs text-on-surface-variant">{style?.category === 'Video slide' ? 'Video theo mẫu' : style?.category || 'Thư viện iGenCut'}</span>
                  <span className="block text-balance font-medium">{style?.name || row.style}</span>
                </span>
                <span className="shrink-0 text-xs font-medium text-primary">Thư viện <ChevronRight size={14} className="ml-1 inline" aria-hidden="true" /></span>
              </button>
            </div>}
          </div>
          {row.finished ? <FinishedPreview row={row} /> : <>
            {activeKey && style && <StyleDetailsPreview key={style.id} style={style} />}
            <RenderMachinePicker connection={connection} pairingControls={pairingControls} machine={row.machine}
              select={item => {
                const next = deviceStyles(devices ?? [], item?.device);
                const sameMode = next.filter(entry => Boolean(entry.fromText) === Boolean(style?.fromText));
                const template = (row.slideImage ? sameMode.find(entry => entry.openingImage) : undefined) ?? sameMode.find(entry => entry.id === row.style) ?? sameMode[0] ?? (!videoSourceOnly ? next[0] : undefined);
                patch(row.key, {
                  machine: item && { device: item.device, name: item.name, online: item.online, version: item.version },
                  style: template?.id ?? row.style, template, unavailable: !template,
                  ...(template?.id !== row.style ? { clip: undefined, clipId: undefined } : {}),
                });
              }} />
            {style?.requiresClip && <label className={sourceButtonClass(Boolean(row.clip))}>
              <Upload size={18} aria-hidden="true" className="shrink-0 text-primary" />
              <span className="min-w-0">
                <span className="block text-sm font-medium text-on-surface">
                  {style.id === 'stan-style' ? 'Thêm bản quay màn hình' : style.id === 'pov-montage' ? 'Thêm cảnh quay góc nhìn thứ nhất' : 'Thêm cảnh quay minh họa'}
                </span>
                <span className="block truncate text-xs">{row.clip?.name || 'Bắt buộc · MP4, MOV, WebM · Tối đa 100 MB'}</span>
              </span>
              <input className="sr-only" type="file" accept="video/mp4,video/quicktime,video/webm" required={!row.clip}
              onChange={event => {
                const clip = event.currentTarget.files?.[0];
                if (clip) patch(row.key, { clip, clipId: undefined });
              }} />
          </label>}
          {mode === 'slide' ? <SlideContent standalone={standalone} row={row} brief={brief} update={fields => patch(row.key, fields)} /> : row.style === 'dao-ly' ? <div>
            <label className="mb-1.5 flex justify-between gap-2" htmlFor={row.key + '-notes'}>
              Lời thoại AI
              <span aria-hidden="true" className="tabular-nums">{row.notes.length}/3000</span>
            </label>
            <textarea id={row.key + '-notes'} rows={3}
              placeholder="Nhập lời thoại để AI đọc thay tiếng gốc, ít nhất 6 ký tự."
              className={cn(field, 'resize-y')} maxLength={3000} value={row.notes}
              onChange={event => patch(row.key, { notes: event.target.value })} />
          </div> : null}
        </>
      }
          { mode === 'slide' && <SlideRatio row={row} update={aspectRatio => patch(row.key, { aspectRatio })} />}
    </fieldset>;
      })}
    {!activeKey && rows.length < count && <button type="button" className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-outline-variant p-3 font-medium hover:border-primary hover:bg-primary/5 focus-visible:outline-2 focus-visible:outline-primary"
      onClick={() => {
        const used = new Set(rows.flatMap(item => parsePostTargets(item.targets, count)));
        let nextPost = '';
        for (let n = 1; n <= count; n += 1) {
          if (!used.has(n) && !locked?.has(n)) { nextPost = String(n); break; }
        }
        change([...rows, { key: crypto.randomUUID(), targets: nextPost, notes: '', style: 'amber-talk' }]);
      }}>
      <Plus size={16} aria-hidden="true" /> Thêm video cần dựng
    </button>}
  </fieldset >

    <ErpModal
      isOpen={stylePickerFor !== null}
      native
      title={showSlides ? 'Thư viện mẫu slide' : 'Thư viện phong cách iGenCut'}
      ariaLabel={showSlides ? 'Chọn mẫu slide' : 'Chọn phong cách dựng video'}
      maxWidth={showSlides && slideCount <= 2 ? "max-w-xl" : "max-w-5xl"}
      className="flex flex-col overflow-hidden rounded-xl [&>div]:shrink-0"
      onClose={() => setStylePickerFor(null)}
    >
      {libraryDevices.length > 0 && <p className="break-words text-pretty text-xs tabular-nums text-on-surface-variant">
        {libraryDevices.map(item => item.name + (item.version ? ' · v' + item.version : '') + (item.online === false ? ' · Ngoại tuyến' : '')).join(' / ')}
      </p>}
      <div className="flex items-center gap-2 rounded-lg border border-outline-variant px-3 focus-within:border-primary">
        <Search size={16} className="shrink-0 text-on-surface-variant" aria-hidden="true" />
        <input type="search" data-erp-inline-input className="min-w-0 flex-1 bg-transparent py-2 text-sm outline-none" aria-label={showSlides ? "Tìm mẫu slide" : "Tìm phong cách"} placeholder="Tìm theo tên hoặc chủ đề" value={styleSearch} onChange={event => setStyleSearch(event.target.value)} />
        <span role="status" className="text-xs tabular-nums text-on-surface-variant">{filteredStyles.length} mẫu</span>
      </div>
      {filteredStyles.length ? <ul className={cn('grid grid-cols-2 gap-3 overflow-y-auto overscroll-contain p-1', (!showSlides || slideCount > 2) && 'sm:grid-cols-3 lg:grid-cols-4')}>
        {filteredStyles.map(style => {
          const selected = rows.find(row => row.key === stylePickerFor)?.style === style.id;
          return <li key={style.id} className={cn('flex min-w-0 flex-col rounded-xl border p-1.5',
            selected ? 'border-primary bg-primary/5' : 'border-outline-variant')}>
            <div className="flex min-h-12 items-center justify-between gap-1 px-1 pb-1 text-balance text-sm font-semibold">
              {style.name}
              {selected && <Check size={16} className="shrink-0 text-primary" aria-label="Đang chọn" />}
            </div>
            <div className="relative">
              {style.imageOnly
                ? style.noPoster ? <p className="p-2 text-pretty text-xs text-on-surface-variant">Chưa có ảnh mẫu</p> : <img className="aspect-9/16 w-full rounded-lg bg-surface-container-low object-contain" src={stylePoster(style)} alt="" loading="lazy" />
                : <StylePreview key={style.previewUrl ?? style.id} style={style} />}
              <button type="button" aria-pressed={selected} aria-label={`Dùng mẫu này · ${style.name}`}
                className="sticky bottom-0 mt-2 inline-flex min-h-10 w-full items-center justify-center gap-1 rounded-lg bg-primary px-1 py-2 text-sm font-medium text-on-primary hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                onClick={() => {
                  if (stylePickerFor && !selected) patch(stylePickerFor, {
                    preferImage: false,
                    style: style.id, template: style, unavailable: false, clip: undefined, clipId: undefined,
                  });
                  setStylePickerFor(null);
                }}>
                Dùng mẫu này <ArrowRight size={14} aria-hidden="true" />
              </button>
            </div>
            {style.requiresClip && <span className="px-1 pt-2 text-xs font-medium">Cần video bổ sung</span>}
            <p className="px-1 py-2 text-pretty text-xs text-on-surface-variant">{style.description}</p>
          </li>;
        })}
      </ul> : <div className="rounded-lg border border-outline-variant p-5 text-center">
        <p className="text-pretty text-sm text-on-surface-variant">{showSlides ? 'Không tìm thấy mẫu slide phù hợp.' : 'Không tìm thấy phong cách phù hợp.'}</p>
        <button type="button" className="text-sm font-medium text-primary focus-visible:outline-2 focus-visible:outline-primary" onClick={() => setStyleSearch('')}>Xóa tìm kiếm</button>
      </div>}
    </ErpModal>

  {
    mediaTarget && <CampaignMediaPicker videoOnly renderSource
      title={count === 1 ? 'Video nguồn' : 'Video ' + (rows.indexOf(mediaTarget) + 1) + ' · Bài ' + mediaTarget.targets}
      initial={selectedSource(mediaTarget)}
      onClose={() => setMediaPickerFor(null)}
      onConfirm={([item]) => {
        if (item && !('localFile' in item) && (item.size || 0) > 100 * 1024 * 1024) {
          throw new Error('Video vượt quá 100 MB.');
        }
        if (item?._id !== selectedSource(mediaTarget)[0]?._id) {
          const library = item && !('localFile' in item) ? item : undefined;
          patch(mediaTarget.key, {
            sourceId: undefined, file: item && 'localFile' in item ? item.localFile : undefined,
            sourceMedia: undefined, driveVideo: library,
          });
        }
        setFileError(null);
      }} />
  }
  </>;
}

const SlotRenders = createContext<{
  bySlot: ReadonlyMap<string, RenderVideoState>;
  review: (id: string) => void;
  preview: (id: string) => void;
} | null>(null);

export function useSlotRenderTasks() {
  return useContext(SlotRenders)?.bySlot;
}

function RenderedVideo({ src, posts, expanded = false }: { src: string; posts: number[]; expanded?: boolean }) {
  const [failed, setFailed] = useState(false);
  const label = 'Video đã dựng cho bài ' + posts.join(', ');
  return <div className="space-y-2 text-xs">
    {failed ? <div role="alert" className="flex flex-wrap items-center gap-2 text-pretty">
      <span>Không phát được video đã dựng.</span>
      <button type="button" onClick={() => setFailed(false)} className="font-semibold underline focus-visible:outline-2 focus-visible:outline-primary">Thử lại</button>
    </div> : <video src={src} controls playsInline preload="metadata" aria-label={label}
      onError={() => setFailed(true)}
      className={cn('mx-auto block w-full rounded-lg bg-surface-container-low object-contain', expanded ? 'max-h-[65dvh]' : 'max-h-72')} />}
    <a href={src} target="_blank" rel="noreferrer" aria-label={label + ' (mở trong tab mới)'}
      className="inline-flex items-center gap-1 font-medium text-on-surface-variant underline underline-offset-2 hover:text-on-surface focus-visible:outline-2 focus-visible:outline-primary">
      Mở video trong tab mới
    </a>
  </div>;
}

function SlideReview({ campaign, row, close, approved }: {
  campaign: string;
  row: RenderVideoState;
  close: () => void;
  approved: (script: string) => void;
}) {
  const [script, setScript] = useState(row.notes || '');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const id = useId();
  const valid = script.trim().length >= 4 && script.length <= 3000;
  async function approve() {
    if (!valid || pending) return;
    setPending(true);
    setError('');
    try {
      await api.approveSlide(campaign, row._id, script.trim());
      approved(script.trim());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Chưa gửi được kịch bản. Vui lòng thử lại.');
      setPending(false);
    }
  }
  return <ErpModal native title={'Duyệt video slide · Bài ' + row.posts[0]} maxWidth="max-w-2xl" onClose={close} closeDisabled={pending}>
    <p className="text-pretty text-sm text-on-surface-variant">{[row.styleName, row.aspectRatio, row.targetDeviceName].filter(Boolean).join(' · ')}</p>
    {row.slideBrief && <details className="rounded-lg border border-outline-variant p-3 text-sm">
      <summary className="cursor-pointer font-medium focus-visible:outline-2 focus-visible:outline-primary">Nội dung đã nhập</summary>
      <p className="mt-2 whitespace-pre-wrap break-words text-pretty text-on-surface-variant">{row.slideBrief}</p>
    </details>}
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm font-semibold">Kịch bản từng slide</label>
      {!row.notes && <p role="status" className="mb-2 text-pretty text-sm text-on-surface-variant">AI chưa soạn được kịch bản. Bạn có thể nhập nội dung bên dưới.</p>}
      <textarea id={id} rows={11} maxLength={3000} disabled={pending} aria-describedby={id + '-hint'}
        value={script} onChange={event => { setScript(event.target.value); setError(''); }}
        className="block w-full resize-y rounded-lg border border-outline-variant bg-surface-container-lowest p-3 text-sm leading-6 text-on-surface focus:border-primary focus:outline-none" />
      <div id={id + '-hint'} className="mt-1 flex items-start justify-between gap-2 text-xs text-on-surface-variant">
        <span>{valid ? 'Duyệt để AI viết bài và iGenCut dựng video cùng lúc cho riêng bài này.' : 'Nhập ít nhất 4 ký tự để duyệt.'}</span>
        <span className="tabular-nums">{script.length}/3000</span>
      </div>
    </div>
    {error && <p role="alert" className="text-pretty text-sm text-error">{error}</p>}
    <div className="flex flex-wrap justify-end gap-2">
      <button type="button" disabled={pending} onClick={close} className="rounded-lg border border-outline-variant px-3 py-2 text-sm font-medium hover:bg-surface-container focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-50">Để sau</button>
      <button type="button" disabled={!valid || pending} onClick={() => void approve()} className="rounded-lg bg-primary px-3 py-2 text-sm font-medium text-on-primary hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-50">
        {pending ? 'Đang gửi…' : 'Duyệt và gửi iGenCut'}
      </button>
    </div>
  </ErpModal>;
}

function renderStatus(row: RenderVideoState) {
  if (row.status === 'awaiting_approval') return 'Chờ duyệt kịch bản';
  if (row.status === 'waiting') return 'Chờ máy nhận lệnh';
  if (row.status === 'running') return row.delivering ? 'Đang gửi video về ERP' : 'Đang dựng';
  if (row.status === 'done') return 'Hoàn tất';
  if (row.status === 'cancelled') return 'Đã hủy';
  return row.error || 'Dựng thất bại';
}

function machineLabel(row: RenderVideoState) {
  if (row.status === 'awaiting_approval' || row.status === 'waiting') return row.targetDeviceName || 'Tự động chọn máy';
  return row.workerDeviceName || row.targetDeviceName || 'iGenCut';
}

export function SlotRenderProgress({ slotId }: { slotId: string }) {
  const renders = useContext(SlotRenders);
  const row = renders?.bySlot.get(slotId);
  if (!renders || !row) return null;
  if (row.status === 'awaiting_approval') return <button type="button" aria-haspopup="dialog"
    className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-primary/35 bg-primary/10 px-3 py-1.5 text-xs font-semibold text-primary transition-colors hover:bg-primary/15 focus-visible:outline-2 focus-visible:outline-primary sm:text-sm"
    onClick={event => { event.stopPropagation(); renders.review(row._id); }}>
    <Presentation size={15} aria-hidden="true" className="shrink-0" />Xem và duyệt kịch bản slide
  </button>;
  if (row.status === 'done') return <button type="button" aria-haspopup="dialog"
    className="mb-1.5 inline-flex items-center gap-1.5 rounded-lg border border-primary/40 bg-primary/10 px-2 py-2 text-left text-xs font-semibold text-on-surface hover:bg-primary/20 focus-visible:outline-2 focus-visible:outline-primary"
    onClick={event => { event.stopPropagation(); renders.preview(row._id); }}>
    <Play size={15} aria-hidden="true" className="shrink-0 text-primary" />Xem video đã dựng
  </button>;
  return <div className="mb-1.5 space-y-1 rounded-lg border border-primary/40 bg-primary/10 px-2 py-1.5 text-xs text-on-surface">
    <div className="flex flex-wrap items-center justify-between gap-1 font-semibold">
      <span>{renderStatus(row)}</span>
      {row.status === 'running' && <span className="tabular-nums">{row.progress}%</span>}
    </div>
    <div className="flex items-center gap-1.5">
      <Monitor size={14} className="shrink-0 text-primary" aria-hidden="true" />
      <span className="min-w-0 break-all">{machineLabel(row)}</span>
    </div>
  </div>;
}

export function RenderProgress({ campaign, children }: { campaign?: string; children: ReactNode }) {
  const [rows, setRows] = useState<RenderVideoState[]>([]);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [reviewId, setReviewId] = useState<string | null>(null);
  const reviewRow = rows.find(row => row._id === reviewId && row.status === 'awaiting_approval');
  const previewRow = rows.find(row => row._id === previewId && row.status === 'done');
  const summary = useRef<HTMLElement>(null);
  const [online, setOnline] = useState<number | null>(null);
  const [busy, setBusy] = useState(0);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);

  useEffect(() => {
    if (!campaign) return;
    const id = campaign;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function read() {
      try {
        const result = await api.renderTasks(id);
        if (active) { setRows(result.tasks); setOnline(result.online); setBusy(result.busy || 0); setError(''); }
      } catch {
        if (active) setError('Không tải được tiến độ dựng video.');
      }
      if (active) timer = setTimeout(read, 5000);
    }
    void read();
    return () => { active = false; clearTimeout(timer); };
  }, [campaign, reload]);

  const bySlot = new Map<string, RenderVideoState>();
  for (const row of rows) {
    if (row.status !== 'awaiting_approval' && row.status !== 'running' && row.status !== 'waiting' && !(row.status === 'done' && row.result)) continue;
    row.slots?.forEach((id, index) => {
      if (!row.skippedPosts?.includes(row.posts[index])) bySlot.set(id, row);
    });
  }
  function preview(id: string) {
    summary.current?.querySelectorAll('video').forEach(video => { if (!video.paused) video.pause(); });
    setPreviewId(id);
  }
  return <SlotRenders.Provider value={{ bySlot, preview, review: setReviewId }}>
    {campaign && (online === null || rows.length > 0 || error) && <section ref={summary} aria-label="Tiến độ dựng video" className="mb-4 space-y-2.5 rounded-xl border border-outline-variant bg-surface-container-low/50 px-3.5 py-3 text-xs text-on-surface">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-1.5 text-balance text-xs font-semibold text-on-surface"><Film size={15} aria-hidden="true" className="text-primary" />Dựng video iGenCut</h3>
        {online !== null && <p className="text-pretty text-xs tabular-nums text-on-surface-variant">{online ? `${online} máy trực tuyến · ${busy} máy đang bận` : 'Chưa có máy iGenCut trực tuyến.'}</p>}
      </div>
      {online === null && !error && <p role="status" className="text-on-surface-variant">Đang tải tiến độ dựng video…</p>}
      {error && <p role="alert" className="text-pretty text-error">{error}</p>}
      <div className={cn('grid gap-2', rows.length > 1 && 'md:grid-cols-2')}>
        {rows.map(row => {
          const previewSummary = (row.notes || row.slideBrief || '').replace(/^\s*\d+\s*\n/, '').replace(/\s+/g, ' ').trim();
          return <div key={row._id} className={cn('min-w-0 rounded-lg border px-3 py-2.5', row.status === 'running' ? 'border-primary/40 bg-primary/8' : 'border-outline-variant bg-surface-container-lowest text-on-surface')}>
            {row.status === 'awaiting_approval' ? (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-on-surface">Bài {row.posts.join(', ')}</span>
                    <span className="rounded-full border border-outline-variant bg-surface-container-low px-2 py-0.5 text-[11px] font-medium text-on-surface-variant">{renderStatus(row)}</span>
                    <span className="inline-flex items-center gap-1 text-[11px] text-on-surface-variant">
                      <Monitor size={12} className="shrink-0" aria-hidden="true" />
                      <span className="truncate">{machineLabel(row)}</span>
                    </span>
                  </div>
                  {previewSummary && <p className="truncate text-xs text-on-surface-variant" title={previewSummary}>{previewSummary}</p>}
                </div>
                <button type="button" aria-haspopup="dialog" onClick={() => setReviewId(row._id)}
                  className="inline-flex min-h-9 shrink-0 cursor-pointer items-center rounded-lg border border-primary/40 bg-surface-container-lowest px-3 py-1.5 text-xs font-semibold text-primary transition-colors hover:bg-primary hover:text-on-primary focus-visible:outline-2 focus-visible:outline-primary">
                  Xem và duyệt bài {row.posts[0]}
                </button>
              </div>
            ) : (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 font-semibold">
                  <span className="break-words">Bài {row.posts.join(', ')}</span>
                  <span className="break-words tabular-nums">{renderStatus(row)}{row.status === 'running' && ' · ' + row.progress + '%'}</span>
                </div>
                {row.status === 'running' && <progress max={100} value={row.progress} aria-label={'Tiến độ dựng bài ' + row.posts.join(', ')} className="block h-2 w-full accent-primary" />}
                <div className="flex items-center gap-1.5 text-on-surface-variant">
                  <Monitor size={14} className="shrink-0" aria-hidden="true" />
                  <span className="min-w-0 break-all font-medium">{machineLabel(row)}</span>
                </div>
                {row.status === 'done' && row.result && <RenderedVideo key={row.result} src={row.result} posts={row.posts} />}
                {!!row.skippedPosts?.length && <span>Bài {row.skippedPosts.join(', ')} đã thay đổi hoặc bị xóa. Video dựng xong được lưu riêng.</span>}
                {row.status === 'failed' && <button type="button" className="text-primary focus-visible:outline-2 focus-visible:outline-primary" onClick={() => void api.retryRender(campaign, row._id).then(() => setReload(value => value + 1)).catch(() => setError('Không thể thử lại video.'))}>Dựng lại bài {row.posts.join(', ')}</button>}
              </div>
            )}
          </div>;
        })}
      </div>
    </section>}
    {children}
    {campaign && reviewRow && <SlideReview key={reviewRow._id} campaign={campaign} row={reviewRow}
      close={() => setReviewId(null)} approved={script => {
        setRows(current => current.map(item => item._id === reviewRow._id && item.status === 'awaiting_approval'
          ? { ...item, status: 'waiting', notes: script } : item));
        setReviewId(null);
        setReload(value => value + 1);
      }} />}
    {previewRow?.result && <ErpModal native isOpen title={'Video đã dựng · Bài ' + previewRow.posts.join(', ')}
      maxWidth="max-w-3xl" onClose={() => setPreviewId(null)}>
      <RenderedVideo key={previewRow.result} src={previewRow.result} posts={previewRow.posts} expanded />
    </ErpModal>}
  </SlotRenders.Provider>;
}
