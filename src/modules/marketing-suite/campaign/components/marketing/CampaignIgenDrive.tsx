import { useEffect, useId, useState } from 'react';
import { FolderOpen, Image as ImageIcon, Video } from 'lucide-react';
import { resourceService } from '../../../../../services/resourceService';
import type { ResourceItem } from '../../../../../types/resource';
import { uploadEditorMedia, validateEditorMediaMetadata } from '../../../shared/services/videoProjectMediaService';

function fileType(item: ResourceItem) {
  if (item.type === 'folder') return 'folder';
  if (item.storageProvider === 'google-drive' || item.section !== 'local' || item.fileUrl?.includes('drive.google.com/')) return null;
  const mime = item.mimeType?.split(';')[0].toLowerCase();
  const byName = !mime || mime === 'application/octet-stream';
  if (byName ? /\.(mp4|mov|webm)$/i.test(item.name) : /^video\/(mp4|quicktime|webm)$/.test(mime)) return 'video';
  if (byName ? /\.(jpe?g|png|webp|gif)$/i.test(item.name) : /^image\/(jpeg|png|webp|gif)$/.test(mime)) return 'image';
  return null;
}

// Resolve a fresh readable URL only after confirmation. Drive links can expire before publication.
export async function copyDriveMedia(items: ResourceItem[], videoOnly: boolean) {
  const urls: string[] = [];
  for (const item of items) {
    try {
      const fresh = await resourceService.getDetail(item._id);
      const kind = fileType(fresh);
      if (!fresh.fileUrl || !kind || kind === 'folder' || (videoOnly && kind !== 'video')) {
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

type Props = {
  files: ResourceItem[];
  change: (files: ResourceItem[]) => void;
  limit: number;
  videoOnly: boolean;
  disabled: boolean;
};

export default function CampaignIgenDrive({ files, change, limit, videoOnly, disabled }: Props) {
  const id = useId();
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
    <div hidden={!open} id={id} className="space-y-2 rounded-xl border border-outline-variant p-3">
      <div className="flex items-center gap-2">
        {folder && <button type="button" className={action} onClick={() => setFolders(folders.slice(0, -1))}>Quay lại</button>}
        <span className="truncate font-medium" aria-live="polite">{folder?.name || 'iGen Drive'}</span>
      </div>
      <p className="text-pretty text-xs text-on-surface-variant">{videoOnly ? 'Chỉ chọn video.' : 'Ảnh tối đa 20 MB.'} Video tối đa 200 MB. Mỗi bài dùng một tệp theo thứ tự chọn.</p>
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
                disabled={type !== 'folder' && !selected && files.length >= limit}
                onClick={() => {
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
      <p role="status" className="text-pretty text-xs text-on-surface-variant">Khi xác nhận, hệ thống sẽ sao chép tệp vào chiến dịch. {files.length >= limit && 'Gỡ tệp để chọn tệp khác.'}</p>
      <ol className="max-h-40 overflow-y-auto">{files.map((item, index) => <li key={item._id} className="flex items-center gap-2">
        <span className="min-w-0 flex-1 break-all tabular-nums">Bài {index + 1} · {item.name}</span>
        <button type="button" className={action} aria-label={'Gỡ ' + item.name} onClick={() => change(files.filter(file => file._id !== item._id))}>Gỡ</button>
      </li>)}</ol>
    </div>}
  </fieldset>;
}
