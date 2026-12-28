import { useEffect, useId, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Check, ChevronRight, CloudUpload, HardDrive, Home, Images, LayoutGrid, List, Search, Upload, X } from 'lucide-react';
import { DriveEmptyIllustration } from '../../../../../components/resource/DriveEmptyIllustration';
import { DriveFilledFolderIcon } from '../../../../../components/resource/DriveFilledIcons';
import { formatBytes, formatDate } from '../../../../../components/resource/resourceHelpers';
import { resourceService } from '../../../../../services/resourceService';
import type { ResourceItem } from '../../../../../types/resource';
import { cn } from '../../../../student-management/lib/utils';
import { MarketingDialog } from '../../../shared/components/common/MarketingDialog';
import { validateEditorMediaMetadata } from '../../../shared/services/videoProjectMediaService';
import { fileType, MediaFileName, MediaPreview, type MediaFile } from './campaignMediaFiles';

type PickerProps = {
  queueOnSave?: boolean;
  reviewOnSave?: boolean;
  chooseSource?: () => void;
  title: string;
  videoOnly: boolean;
  renderSource?: boolean;
  imageOnly?: boolean;
  restrictToImages?: boolean;
  initial?: MediaFile[];
  existing?: string[];
  onClose: () => void;
  onConfirm: (files: MediaFile[]) => Promise<void> | void;
};

const focus = 'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50';
const iconButton = cn('inline-flex size-9 shrink-0 items-center justify-center rounded-lg text-on-surface-variant hover:bg-surface-container', focus);
const primaryButton = cn('inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-on-primary enabled:hover:bg-primary/90', focus);

export function CampaignMediaPicker({ queueOnSave, reviewOnSave, chooseSource, title, videoOnly, renderSource, imageOnly, restrictToImages, initial = [], existing, onClose, onConfirm }: PickerProps) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState(initial);
  const [source, setSource] = useState<'drive' | 'device'>('drive');
  const [grid, setGrid] = useState(true);
  const [path, setPath] = useState<ResourceItem[]>([]);
  const [query, setQuery] = useState('');
  const [items, setItems] = useState<ResourceItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [dragging, setDragging] = useState(false);
  const maxVideoMB = renderSource ? 100 : 200;
  const folderId = path.at(-1)?._id ?? null;
  const hasVideo = files.some(item => fileType(item) === 'video');
  const full = hasVideo || files.length >= (videoOnly ? 1 : 10);
  const term = query.trim().toLocaleLowerCase('vi');
  const visible = items.filter(item => {
    const type = fileType(item);
    return item.name.toLocaleLowerCase('vi').includes(term) && (type === 'folder'
      ? item.name !== '_GOOGLE DOCUMENTS' && item.storageProvider !== 'google-drive'
      : (!imageOnly && !restrictToImages && type === 'video') || (!videoOnly && type === 'image'));
  });
  const selectedIds = new Set(files.map(item => item._id));
  const hint = imageOnly ? 'Ảnh đầu làm bìa · 20 MB mỗi ảnh · Tự nén trước khi đăng' : videoOnly ? 'Một video tối đa ' + maxVideoMB + ' MB' : restrictToImages ? 'Tối đa 10 ảnh · 20 MB mỗi ảnh' : 'Tối đa 10 ảnh hoặc 1 video';
  const savedPost = existing !== undefined;

  useEffect(() => {
    let active = true;
    if (source === 'device') return;
    resourceService.list('local', folderId).then(rows => {
      if (!active) return;
      setItems([...rows].sort((a, b) => Number(b.type === 'folder') - Number(a.type === 'folder') || a.name.localeCompare(b.name, 'vi', { numeric: true })));
    }).catch(() => { if (active) setLoadError(true); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [folderId, refresh, source]);

  function navigate(next: ResourceItem[]) {
    setQuery('');
    setError('');
    setPath(next);
    setLoading(true);
    setLoadError(false);
    setRefresh(value => value + 1);
  }

  function update(next: MediaFile[]) {
    if (imageOnly && next.some(item => !('localFile' in item) && Number(item.size) > 20 * 1024 * 1024)) {
      setError('Ảnh Zalo OA tối đa 20 MB.');
      return;
    }
    setError('');
    setFiles(next);
  }

  function move(index: number, offset: number) {
    const next = [...files];
    const [item] = next.splice(index, 1);
    next.splice(index + offset, 0, item);
    update(next);
  }

  function addLocal(list: FileList | null) {
    if (!list?.length || saving) return;
    try {
      const added = Array.from(list, localFile => {
        if (renderSource && localFile.size > 100 * 1024 * 1024) throw new Error('Video vượt quá 100 MB.');
        const { mediaType } = validateEditorMediaMetadata(localFile);
        if (mediaType === 'audio' || ((imageOnly || restrictToImages) && mediaType !== 'image') || (videoOnly && mediaType !== 'video')) throw new Error('Tệp không phù hợp với bài viết.');
        return { localFile, name: localFile.name, kind: mediaType, _id: crypto.randomUUID() } satisfies MediaFile;
      });
      const next = [...files, ...added];
      if (next.length > 10 || (next.length > 1 && next.some(item => fileType(item) === 'video'))) throw new Error(hint + '.');
      update(next);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không thể thêm tệp.');
    }
  }

  async function confirm() {
    if (saving) return;
    setSaving(true);
    setError('');
    try {
      await onConfirm(files);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không thể lưu tệp. Hãy thử lại.');
      setSaving(false);
    }
  }

  return <MarketingDialog open labelledBy={id} onClose={() => { if (!saving) onClose(); }} className="p-2 sm:p-4">
    <section onDragOver={event => { event.preventDefault(); event.stopPropagation(); }}
      onDrop={event => { event.preventDefault(); event.stopPropagation(); }}
      className="flex h-full max-h-176 w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-outline-variant bg-surface-container-lowest text-sm text-on-surface shadow-xl">
      <header className="flex items-center gap-3 px-4 py-3 sm:px-6 sm:py-4">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary"><Images size={21} aria-hidden="true" /></span>
        <div className="min-w-0 flex-1">
          <h2 id={id} className="text-balance text-lg font-semibold">{renderSource ? 'Chọn video nguồn' : 'Chọn tệp cho bài viết'}</h2>
          <p className="truncate text-xs text-on-surface-variant" title={title}>{title}</p>
        </div>
        <button type="button" aria-label="Đóng cửa sổ chọn tệp" disabled={saving} className={iconButton} onClick={onClose}><X size={19} aria-hidden="true" /></button>
      </header>
      <div role="group" aria-label="Nguồn tệp" className="flex flex-wrap gap-x-3 border-b border-outline-variant px-4 sm:gap-x-5 sm:px-6">
        {(renderSource ? (['drive'] as const) : (['drive', 'device'] as const)).map(key => {
          const Icon = key === 'drive' ? HardDrive : Upload;
          return <button type="button" key={key} aria-pressed={source === key} disabled={saving}
            onClick={() => { if (key !== source) { setSource(key); navigate([]); } }}
            className={cn('inline-flex min-h-11 items-center gap-2 border-b-2 px-1 font-medium', focus,
              source === key ? 'border-primary text-on-surface' : 'border-transparent text-on-surface-variant hover:text-on-surface')}>
            <Icon size={17} aria-hidden="true" className={source === key ? 'text-primary' : undefined} />
            {key === 'drive' ? 'iGen Drive' : 'Tải lên'}
          </button>;
        })}
        {chooseSource && <button type="button" disabled={saving} className={cn('min-h-11 font-medium hover:underline sm:ml-auto', focus)}
          onClick={() => { onClose(); chooseSource(); }}>Chọn tệp tham chiếu</button>}
      </div>
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto lg:flex-row">
        <div className="flex min-h-48 min-w-0 flex-1 flex-col px-4 py-3 sm:px-6 sm:py-4">
          {source !== 'device' ? <>
            <div className="flex items-center gap-3">
              <label className="relative min-w-0 flex-1">
                <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-on-surface-variant" aria-hidden="true" />
                <input type="search" aria-label="Tìm trong thư mục" value={query} onChange={event => setQuery(event.target.value)}
                  className="h-10 w-full rounded-lg border border-outline-variant bg-surface-container-low/60 pr-3 pl-9 text-sm text-on-surface placeholder:text-on-surface-variant focus-visible:outline-2 focus-visible:outline-primary"
                  placeholder="Tìm kiếm tên tệp, thư mục..." />
              </label>
              <div className="inline-flex rounded-lg border border-outline-variant bg-surface-container-low p-0.5" role="group" aria-label="Kiểu hiển thị">
                {[true, false].map(mode => {
                  const Icon = mode ? LayoutGrid : List;
                  return <button type="button" key={String(mode)} aria-pressed={grid === mode} aria-label={mode ? 'Dạng lưới' : 'Dạng danh sách'}
                    className={cn(iconButton, 'size-8 rounded-md', grid === mode && 'bg-surface-container-lowest text-primary shadow-sm')}
                    onClick={() => setGrid(mode)}><Icon size={17} aria-hidden="true" /></button>;
                })}
              </div>
            </div>
            <nav aria-label="Đường dẫn thư mục" className="flex shrink-0 items-center gap-1 overflow-x-auto py-2 text-xs">
              {[null, ...path].map((item, i) => <div key={item?._id ?? 'root'} className="flex shrink-0 items-center">
                {item && <ChevronRight size={14} className="text-on-surface-variant" aria-hidden="true" />}
                <button type="button" className={cn('flex max-w-44 items-center gap-1.5 rounded-lg p-2 font-medium hover:bg-surface-container-low', focus)}
                  aria-current={i === path.length ? 'page' : undefined} onClick={() => navigate(path.slice(0, i))}>
                  {!item && <Home size={14} aria-hidden="true" />}<span className="truncate">{item?.name ?? 'Tài liệu'}</span>
                </button>
              </div>)}
            </nav>
            <div aria-busy={loading} className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
              {loading ? <p role="status" className="py-6 text-center text-on-surface-variant">Đang tải tệp…</p>
                : loadError || !visible.length ? <div className="flex h-full flex-col items-center justify-center gap-2 py-3 text-center">
                  <DriveEmptyIllustration className="hidden h-24 w-36 sm:block" kind={term ? 'search' : 'folder'} />
                  <p role={loadError ? 'alert' : 'status'} className="text-pretty font-medium">
                    {loadError ? 'Không mở được iGen Drive.' : term ? 'Không tìm thấy tệp hoặc thư mục.' : 'Không có tệp phù hợp trong thư mục này.'}
                  </p>
                  {(loadError || term || path.length > 0 || !renderSource) && (
                    <button type="button" className={cn('rounded-lg px-3 py-2 text-sm font-medium text-primary hover:bg-surface-container-low', focus)}
                      onClick={() => loadError ? navigate(path) : term ? setQuery('') : path.length ? navigate(path.slice(0, -1)) : setSource('device')}>
                      {loadError ? 'Thử lại' : term ? 'Xóa tìm kiếm' : path.length ? 'Quay lại' : 'Tải tệp lên'}
                    </button>
                  )}
                </div> :
                <ul className={cn(grid ? 'grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4' : 'divide-y divide-outline-variant')}>
                  {visible.map(item => {
                    const folder = item.type === 'folder';
                    const selected = selectedIds.has(item._id);
                    const locked = !folder && !selected && (full || (files.length > 0 && fileType(item) === 'video'));
                    return <li key={item._id} className="min-w-0">
                      <button type="button" title={item.name} aria-label={item.name} aria-pressed={folder ? undefined : selected}
                        disabled={saving || locked}
                        onClick={() => folder ? navigate([...path, item]) : update(selected ? files.filter(file => file._id !== item._id) : [...files, item])}
                        className={cn('relative flex w-full items-center gap-2 rounded-xl p-2.5 text-left enabled:hover:bg-surface-container-low', focus,
                          grid ? 'flex-col border border-outline-variant' : 'flex-row',
                          selected && 'bg-primary/5 ring-2 ring-primary ring-inset')}>
                        <span className={cn('flex shrink-0 items-center justify-center overflow-hidden rounded-lg bg-surface-container-low',
                          grid ? 'aspect-video w-full' : 'size-10', folder && 'bg-amber-500/10')}>
                          {folder ? <DriveFilledFolderIcon className={grid ? 'size-11' : 'size-6'} /> : <MediaPreview item={item} thumbnail />}
                        </span>
                        <span className={cn('min-w-0 flex-1', grid && 'w-full')}>
                          <span className="block truncate text-xs font-semibold">{item.name}</span>
                          <span className="mt-0.5 block text-xs tabular-nums text-on-surface-variant">{folder ? 'Thư mục' : formatBytes(item.size)}</span>
                        </span>
                        {!grid && <span className="hidden text-xs tabular-nums text-on-surface-variant sm:inline">{formatDate(item.updatedAt)}</span>}
                        {!folder && <span aria-hidden="true" className={cn('grid size-5 shrink-0 place-items-center rounded-md border border-outline bg-surface-container-lowest',
                          grid && 'absolute top-3 right-3', selected && 'border-primary bg-primary text-on-primary')}>
                          {selected && <Check size={14} strokeWidth={3} />}
                        </span>}
                      </button>
                    </li>;
                  })}
                </ul>}
            </div>
          </> : <div className={cn('flex flex-1 flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed p-4 text-center',
            dragging ? 'border-primary bg-primary/10' : 'border-outline-variant bg-surface-container-low')}
            onDragOver={event => { event.preventDefault(); setDragging(true); }}
            onDragLeave={() => setDragging(false)}
            onDrop={event => { event.preventDefault(); setDragging(false); addLocal(event.dataTransfer.files); }}>
            <CloudUpload size={36} strokeWidth={1.5} className="text-primary" aria-hidden="true" />
            <div>
              <p className="font-semibold">Kéo và thả {videoOnly ? 'video' : 'tệp'} vào đây</p>
              <p className="mt-1 text-pretty text-xs text-on-surface-variant">{imageOnly || restrictToImages ? hint : <>{!videoOnly && 'JPG, PNG, WebP, GIF · 20 MB mỗi ảnh. '}MP4, MOV, WebM · {maxVideoMB} MB mỗi video.</>}</p>
            </div>
            <input ref={input} type="file" hidden aria-label="Tệp từ thiết bị" multiple={!videoOnly}
              aria-invalid={!!error} aria-describedby={error ? id + '-error' : undefined}
              accept={videoOnly ? '.mp4,.mov,.webm' : imageOnly || restrictToImages || files.length ? '.jpg,.jpeg,.png,.webp,.gif' : '.jpg,.jpeg,.png,.webp,.gif,.mp4,.mov,.webm'}
              onChange={event => { addLocal(event.currentTarget.files); event.currentTarget.value = ''; }} />
            <button type="button" aria-describedby={error ? id + '-error' : id + '-hint'} disabled={full || saving} onClick={() => input.current?.click()} className={primaryButton}>Chọn từ thiết bị</button>
          </div>}
        </div>
        <aside className="flex max-h-52 shrink-0 flex-col border-t border-outline-variant bg-surface-container-low px-4 py-3 lg:max-h-none lg:w-72 lg:border-t-0 lg:border-l lg:py-5">
          <h3 className="font-semibold" aria-live="polite">Đã chọn ({files.length})</h3>
          <p id={id + '-hint'} className="mt-1 text-pretty text-xs tabular-nums text-on-surface-variant">{full ? 'Gỡ tệp để chọn tệp khác.' : hint}</p>
          <div className="mt-2 min-h-0 overflow-y-auto" aria-busy={saving}>
            {!!existing?.length && <p className="mb-2 text-xs text-on-surface-variant">Khi lưu, lựa chọn mới sẽ thay thế {existing.length} tệp hiện tại.</p>}
            {!files.length && !!existing?.length && <div className="flex gap-2 overflow-x-auto">
              {existing.map((url, index) => videoOnly || url.includes('/video/') || /\.(mp4|mov|webm)(\?|$)/i.test(url)
                ? <video key={index} src={url} controls preload="metadata" className="max-h-32 max-w-full rounded-lg" aria-label="Video hiện tại" />
                : <img key={index} src={url} alt={'Ảnh hiện tại ' + (index + 1)} className="size-16 shrink-0 rounded-lg object-cover" />)}
            </div>}
            {!files.length && !existing?.length && <div className="flex items-center gap-2 py-2 text-xs text-on-surface-variant lg:flex-col lg:py-12">
              <Images size={24} aria-hidden="true" />Chưa chọn tệp nào
            </div>}
            <ol aria-label="Tệp đã chọn" className="space-y-2">
              {files.map((item, index) => <li key={item._id} className="rounded-lg border border-outline-variant bg-surface-container-lowest p-1.5">
                {fileType(item) === 'video' && <MediaPreview item={item} />}
                <div className="flex items-center">
                  {fileType(item) !== 'video' && <div className="mr-2 size-10 shrink-0 overflow-hidden rounded-md"><MediaPreview item={item} thumbnail /></div>}
                  <span className="min-w-0 flex-1 text-xs font-medium"><MediaFileName name={item.name} prefix={index + 1 + '. '} /></span>
                  {files.length > 1 && <>
                    <button type="button" aria-label={'Đưa lên ' + item.name} disabled={saving || !index} className={iconButton} onClick={() => move(index, -1)}><ArrowUp size={16} aria-hidden="true" /></button>
                    <button type="button" aria-label={'Đưa xuống ' + item.name} disabled={saving || index === files.length - 1} className={iconButton} onClick={() => move(index, 1)}><ArrowDown size={16} aria-hidden="true" /></button>
                  </>}
                  <button type="button" aria-label={'Gỡ ' + item.name} disabled={saving} className={iconButton} onClick={() => update(files.filter(file => file !== item))}><X size={16} aria-hidden="true" /></button>
                </div>
              </li>)}
            </ol>
          </div>
        </aside>
      </div>
      {error && <p id={id + '-error'} role="alert" className="px-4 py-2 text-pretty text-sm text-error">{error}</p>}
      {(queueOnSave || reviewOnSave) && <p id={id + '-queue'} className="shrink-0 px-4 py-2 text-pretty text-sm text-on-surface-variant sm:px-6">
        {reviewOnSave ? 'Sau khi thay tệp, bạn cần duyệt lại bài trước khi đăng.'
          : 'Bài sẽ tự động đăng theo lịch. Nếu đã đến giờ, bài sẽ được đăng ngay khi tệp sẵn sàng.'}
      </p>}
      <footer className="flex shrink-0 justify-end gap-3 border-t border-outline-variant px-4 py-3 sm:px-6">
        <button type="button" disabled={saving} onClick={onClose} className={cn('rounded-lg px-4 font-medium hover:bg-surface-container', focus)}>Hủy</button>
        <button type="button" aria-describedby={queueOnSave || reviewOnSave ? id + '-queue' : undefined} disabled={saving || (!files.length && (savedPost || !initial.length))} onClick={confirm} className={primaryButton}>
          {saving ? 'Đang lưu…' : queueOnSave ? 'Lưu và xếp hàng đăng' : savedPost ? existing?.length ? 'Thay tệp' : 'Lưu tệp' : 'Xác nhận'}
        </button>
      </footer>
    </section>
  </MarketingDialog>;
}
