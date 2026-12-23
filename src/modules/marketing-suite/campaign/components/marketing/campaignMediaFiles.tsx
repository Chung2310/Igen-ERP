import type { StudioPostResult } from '../../../../../components/common/StudioPostContext';
import { useEffect, useState } from 'react';
import { Image as ImageIcon, Video } from 'lucide-react';
import { resourceService } from '../../../../../services/resourceService';
import type { ResourceItem } from '../../../../../types/resource';
import { uploadEditorMedia, validateEditorMediaMetadata } from '../../../shared/services/videoProjectMediaService';

export type MediaFile = ResourceItem | { _id: string; name: string; localFile: File; kind: 'video' | 'image' };
export async function studioFile({ kind, url }: StudioPostResult, zalo: boolean): Promise<File> {
  const response = await fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer' });
  if (!response.ok) throw new Error('Không tải được kết quả từ AI Studio.');
  const blob = await response.blob();
  const extensions: Record<string, string> = {
    'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif',
    'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov',
  };
  const mime = blob.type.split(';')[0];
  const ext = extensions[mime];
  if (!ext || !mime.startsWith(kind + '/')) throw new Error('Định dạng tệp không được hỗ trợ.');
  if (zalo && blob.size > 1024 * 1024) throw new Error('Ảnh Zalo OA cần có dung lượng tối đa 1 MB.');
  const name = 'AI Studio.' + ext;
  const localFile = new File([blob], name, { type: mime });
  validateEditorMediaMetadata(localFile);
  return localFile;
}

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

export function MediaFileName({ name, prefix = '' }: { name: string; prefix?: string }) {
  const dot = name.lastIndexOf('.');
  const split = dot > 0 && name.length - dot <= 6 ? dot : name.length;
  const stem = Array.from(name.slice(0, split));
  const short = stem.length > 18;
  const end = short ? stem.slice(-4).join('') + name.slice(split) : name.slice(split);
  return <span title={name} className="flex min-w-0 max-w-full">
    <span className="sr-only">{prefix}{name}</span>
    <span aria-hidden="true" className="truncate">{prefix}{short ? stem.slice(0, 12).join('') + '…' : name.slice(0, split)}</span>
    <span aria-hidden="true" className="shrink-0">{end}</span>
  </span>;
}

export function MediaPreview({ item, thumbnail = false }: { item: MediaFile; thumbnail?: boolean }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    if (!('localFile' in item)) return;
    const src = URL.createObjectURL(item.localFile);
    setUrl(src);
    return () => URL.revokeObjectURL(src);
  }, [item]);
  const src = 'localFile' in item ? url : item.fileUrl;
  const [failed, setFailed] = useState('');
  if (!src || src === failed) {
    const Icon = fileType(item) === 'video' ? Video : ImageIcon;
    return <Icon aria-hidden="true" className="size-6 text-on-surface-variant" />;
  }
  if (thumbnail && fileType(item) === 'video') return <video aria-hidden="true" muted playsInline preload="metadata" src={src.split('#')[0] + '#t=0.1'} onError={() => setFailed(src)} className="size-full object-cover" />;
  return fileType(item) === 'video'
    ? <video src={src} controls preload="metadata" aria-label={item.name} className="max-h-32 w-full rounded-lg" />
    : <img src={src} alt="" referrerPolicy="no-referrer" loading="lazy" className="size-full object-cover" onError={() => setFailed(src)} />;
}

export async function readDriveMedia(item: ResourceItem, videoOnly: boolean, limit = Infinity) {
  const fresh = await resourceService.getDetail(item._id);
  const kind = fileType(fresh);
  if (!fresh.fileUrl || !kind || kind === 'folder' || kind !== fileType(item) || (videoOnly && kind !== 'video')) {
    throw new Error('Tệp không còn khả dụng.');
  }
  const type = fresh.mimeType?.split(';')[0] || '';
  const { maxBytes } = validateEditorMediaMetadata({ name: fresh.name, type, size: fresh.size ?? 1 });
  if ((fresh.size || 0) > limit) throw new Error('Video vượt quá 100 MB.');
  const response = await fetch(fresh.fileUrl, { credentials: 'omit', referrerPolicy: 'no-referrer' });
  if (!response.ok) throw new Error('Không tải được tệp từ iGen Drive.');
  if (Number(response.headers.get('content-length')) > Math.min(maxBytes, limit)) throw new Error('Tệp quá lớn.');
  const blob = await response.blob();
  if (blob.size > limit) throw new Error('Video vượt quá 100 MB.');
  const file = new File([blob], fresh.name, { type: blob.type || type });
  if (validateEditorMediaMetadata(file).mediaType !== kind) throw new Error('Định dạng tệp đã thay đổi.');
  return file;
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
      const file = await readDriveMedia(item, videoOnly);
      urls.push((await uploadEditorMedia(file)).url);
    } catch (error) {
      throw new Error(item.name + ' — ' + (error instanceof Error ? error.message : 'Không thể sao chép tệp.'));
    }
  }
  return urls;
}
