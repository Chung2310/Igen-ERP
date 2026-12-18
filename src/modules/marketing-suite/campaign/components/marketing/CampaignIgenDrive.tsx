import { useEffect, useId, useRef, useState } from 'react';
import { StyledSelect } from '../../../../../components/common/StyledSelect';
import { FolderOpen, Image as ImageIcon, Video } from 'lucide-react';
import { resourceService } from '../../../../../services/resourceService';
import type { ResourceItem } from '../../../../../types/resource';
import { uploadEditorMedia, validateEditorMediaMetadata } from '../../../shared/services/videoProjectMediaService';

export type MediaFile = ResourceItem | { _id: string; name: string; localFile: File; kind: 'video' | 'image' };
export type PostFiles = Record<number, MediaFile[]>;

export function fileType(item: MediaFile) {
  if ('localFile' in item) return item.kind;
  if (item.type === 'folder') return 'folder';
  if (item.storageProvider === 'google-drive' || item.section !== 'local' || item.fileUrl?.includes('drive.google.com/')) return null;
  const mime = item.mimeType?.split(';')[0].toLowerCase();
  const byName = !mime || mime === 'application/octet-stream';
  if (byName ? /\.(mp4|mov|webm)$/i.test(item.name) : /^video\/(mp4|quicktime|webm)$/.test(mime)) return 'video';
  if (byName ? /\.(jpe?g|png|webp|gif)$/i.test(item.name) : /^image\/(jpeg|png|webp|gif)$/.test(mime)) return 'image';
  return null;
}

function MediaPreview({ item }: { item: MediaFile }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    if (!('localFile' in item)) return;
    const src = URL.createObjectURL(item.localFile);
    setUrl(src);
    return () => URL.revokeObjectURL(src);
  }, [item]);
  const src = 'localFile' in item ? url : item.fileUrl;
  if (!src) return null;
  return fileType(item) === 'video'
    ? <video src={src} controls preload="metadata" aria-label={item.name} className="max-h-32 w-full rounded-lg" />
    : <img src={src} alt="" referrerPolicy="no-referrer" className="size-12 shrink-0 rounded-lg object-cover" />;
}

// Resolve a fresh readable URL only after confirmation. Drive links can expire before publication.
export async function copyDriveMedia(items: MediaFile[], videoOnly: boolean) {
  const urls: string[] = [];
  for (const item of items) {
    try {
      if ('localFile' in item) {
        if (videoOnly && item.kind !== 'video') throw new Error('TikTok chỉ nhận video.');
        urls.push((await uploadEditorMedia(item.localFile)).url);
        continue;
      }
      const fresh = await resourceService.getDetail(item._id);
      const kind = fileType(fresh);
      if (!fresh.fileUrl || !kind || kind === 'folder' || kind !== fileType(item) || (videoOnly && kind !== 'video')) {
        throw new Error('Tệp không còn khả dụng.');
      }
      const type = fresh.mimeType?.split(';')[0] || '';
      const { maxBytes } = validateEditorMediaMetadata({ name: fresh.name, type, size: fresh.size ?? 1 });
      const response = await fetch(fresh.fileUrl, { credentials: 'omit', referrerPolicy: 'no-referrer' });
      if (!response.ok) throw new Error('Không tải được tệp từ iGen Drive.');
      if (Number(response.headers.get('content-length')) > maxBytes) throw new Error('Tệp quá lớn.');
      const blob = await response.blob();
      const file = new File([blob], fresh.name, { type: blob.type || type });
      if (validateEditorMediaMetadata(file).mediaType !== kind) throw new Error('Định dạng tệp đã thay đổi.');
      urls.push((await uploadEditorMedia(file)).url);
    } catch (error) {
      throw new Error(item.name + ' — ' + (error instanceof Error ? error.message : 'Không thể sao chép tệp.'));
    }
  }
  return urls;
}

export function CampaignPostFiles({ posts, platforms, value, change, disabled }: {
  posts: string[]; platforms: string[]; value: PostFiles; change: (files: PostFiles) => void; disabled: boolean;
}) {
  const [selected, setSelected] = useState(1);
  const post = Math.min(selected, Math.max(posts.length, 1));
  const videoOnly = platforms[(post - 1) % platforms.length] === 'TikTok';
  const overflow = Object.keys(value).filter(key => Number(key) > posts.length);
  return <div className="space-y-2">
    {posts.length > 1 && <StyledSelect ariaLabel="Chọn bài để gắn tệp" value={String(post)} disabled={disabled}
      options={posts.map((label, index) => ({
        value: String(index + 1),
        label: 'Bài ' + (index + 1) + ' · ' + label + (value[index + 1]?.length ? ' · ' + value[index + 1].length + ' tệp' : ''),
      }))}
      onChange={key => setSelected(Number(key))} searchable={posts.length > 8} />}
    {overflow.map(key => <button key={key} type="button" className="text-sm text-error underline" disabled={disabled}
      onClick={() => { const next = { ...value }; delete next[Number(key)]; change(next); }}>
      Gỡ tệp của bài {key} đã nằm ngoài lịch
    </button>)}
    {!!posts.length && <CampaignIgenDrive files={value[post] ?? []} videoOnly={videoOnly} limit={videoOnly ? 1 : 10} disabled={disabled}
      change={files => {
        const next = { ...value };
        if (files.length) next[post] = files;
        else delete next[post];
        change(next);
      }} />}
  </div>;
}

type Props = {
  files: MediaFile[];
  change: (files: MediaFile[]) => void;
  limit: number;
  videoOnly: boolean;
  disabled: boolean;
};

export default function CampaignIgenDrive({ files, change, limit, videoOnly, disabled }: Props) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [selectionError, setSelectionError] = useState('');
  const hasVideo = files.some(file => fileType(file) === 'video');
  const full = files.length >= limit || hasVideo;
  function move(index: number, direction: number) {
    const next = [...files];
    const [item] = next.splice(index, 1);
    next.splice(index + direction, 0, item);
    change(next);
  }
  const [open, setOpen] = useState(false);
  const [folders, setFolders] = useState<ResourceItem[]>([]);
  const [rows, setRows] = useState<ResourceItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const folder = folders.at(-1);
  useEffect(() => {
    if (!open) return;
    let active = true;
    setBusy(true);
    setError('');
    resourceService.list('local', folder?._id ?? null).then(items => {
      if (active) setRows(items);
    }).catch(() => {
      if (active) setError('Không mở được iGen Drive. Hãy kiểm tra quyền truy cập và thử lại.');
    }).finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, [open, folder, retry]);
  const visible = rows.filter(item => {
    const type = fileType(item);
    return type === 'folder' || type === 'video' || (!videoOnly && type === 'image');
  });
  const action = 'rounded-lg px-2 py-2 text-sm font-medium text-primary hover:bg-surface-container-low focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-50';
  return <fieldset disabled={disabled} className="min-w-0 space-y-2 text-sm text-on-surface">
    <button type="button" aria-expanded={open} aria-controls={id} className={action} onClick={() => setOpen(!open)}>
      {open ? 'Đóng iGen Drive' : 'Chọn từ iGen Drive'}
    </button>
    <button type="button" disabled={full} className={action} onClick={() => input.current?.click()}>Chọn từ thiết bị</button>
    <input ref={input} type="file" hidden aria-label="Tệp từ thiết bị" multiple={!videoOnly}
      accept={videoOnly || hasVideo ? '.mp4,.mov,.webm' : files.length ? '.jpg,.jpeg,.png,.webp,.gif' : '.jpg,.jpeg,.png,.webp,.gif,.mp4,.mov,.webm'}
      onChange={event => {
        const local = Array.from(event.currentTarget.files ?? []);
        event.currentTarget.value = '';
        try {
          const additions = local.map(localFile => {
            const { mediaType } = validateEditorMediaMetadata(localFile);
            if (mediaType === 'audio' || (videoOnly && mediaType !== 'video')) throw new Error('Định dạng không phù hợp với bài viết.');
            return { localFile, name: localFile.name, kind: mediaType, _id: crypto.randomUUID() } satisfies MediaFile;
          });
          const next = [...files, ...additions];
          if (next.length > limit || (next.length > 1 && next.some(item => fileType(item) === 'video'))) throw new Error('Chọn một video hoặc tối đa ' + limit + ' ảnh.');
          setSelectionError('');
          change(next);
        } catch (e) { setSelectionError((e as Error).message); }
      }} />
    <p className="text-pretty text-xs text-on-surface-variant">{videoOnly ? 'Một video tối đa 200 MB.' : 'Tối đa 10 ảnh (20 MB mỗi ảnh) hoặc một video (200 MB).'} {full && 'Gỡ tệp để chọn tệp khác.'}</p>
    {selectionError && <p role="alert" className="text-error">{selectionError}</p>}
    <div hidden={!open} id={id} className="space-y-2 rounded-xl border border-outline-variant p-3">
      <div className="flex items-center gap-2">
        {folder && <button type="button" className={action} onClick={() => setFolders(folders.slice(0, -1))}>Quay lại</button>}
        <span className="truncate font-medium" aria-live="polite">{folder?.name || 'iGen Drive'}</span>
      </div>
      {busy ? <p role="status">Đang tải tệp…</p> : error ? <div role="alert">{error} <button type="button" className={action} onClick={() => setRetry(retry + 1)}>Thử lại</button></div>
        : !visible.length ? <p role="status">Không có tệp phù hợp. Hãy chọn thư mục khác hoặc tải tệp lên iGen Drive.</p>
        : <ul className="max-h-48 overflow-y-auto">
          {visible.map(item => {
            const type = fileType(item);
            const Icon = type === 'folder' ? FolderOpen : type === 'video' ? Video : ImageIcon;
            const selected = files.some(file => file._id === item._id);
            const remove = () => change(files.filter(file => file._id !== item._id));
            return <li key={item._id}>
              <button type="button" aria-pressed={type === 'folder' ? undefined : selected}
                disabled={type !== 'folder' && !selected && (full || (files.length > 0 && type === 'video'))}
                onClick={() => {
                  setSelectionError('');
                  if (type === 'folder') setFolders([...folders, item]);
                  else if (selected) remove();
                  else change([...files, item]);
                }}
                className="flex w-full items-center gap-2 rounded-lg p-2 text-left hover:bg-surface-container-low focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary disabled:opacity-50">
                <Icon size={16} aria-hidden="true" className="shrink-0" />
                <span className="min-w-0 flex-1 break-all">{item.name}</span>
                {selected && <span className="text-primary">Đã chọn</span>}
              </button>
            </li>;
          })}
        </ul>}
    </div>
    {files.length > 0 && <div>
      <p role="status" className="text-pretty text-xs text-on-surface-variant">Đã chọn {files.length} tệp. Hệ thống sẽ sao chép tệp khi bạn xác nhận.</p>
      <ol className="max-h-52 overflow-y-auto">{files.map((item, index) => <li key={item._id} className="flex flex-wrap items-center gap-1">
        <MediaPreview item={item} />
        <span className="min-w-0 flex-1 break-all tabular-nums">{index + 1}. {item.name}</span>
        {files.length > 1 && <>
          <button type="button" className={action} disabled={!index} aria-label={'Đưa lên ' + item.name} onClick={() => move(index, -1)}>↑</button>
          <button type="button" className={action} disabled={index === files.length - 1} aria-label={'Đưa xuống ' + item.name} onClick={() => move(index, 1)}>↓</button>
        </>}
        <button type="button" className={action} aria-label={'Gỡ ' + item.name} onClick={() => change(files.filter(file => file._id !== item._id))}>Gỡ</button>
      </li>)}</ol>
    </div>}
  </fieldset>;
}
