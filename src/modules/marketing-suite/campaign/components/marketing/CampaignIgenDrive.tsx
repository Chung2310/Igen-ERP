import { sourceForPosting, type PostSource } from './CampaignPostSource';
import { useState } from 'react';
import { FolderOpen, Images } from 'lucide-react';
import { cn } from '../../../../student-management/lib/utils';
import { CampaignMediaPicker } from './CampaignMediaPicker';
import type { PostFiles } from './campaignMediaFiles';

export function CampaignPostFiles({ chooseSource, source, post, label, platform, value, change, disabled, locked, single }: {
  source?: PostSource; chooseSource?: () => void;
  post: number; label: string; platform: string; value: PostFiles; change: (files: PostFiles) => void;
  disabled: boolean; locked?: string; single: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const size = value[post]?.length;
  const Icon = single ? FolderOpen : Images;
  const initial = value[post] ?? sourceForPosting(source, platform);
  const useSource = !size && !!initial?.length;
  const dropLabel = platform === 'Zalo' ? 'Kéo thả hoặc chọn ảnh' : 'Kéo thả hoặc chọn ảnh, video';
  if (single && locked) return <p role="status" className="rounded-lg bg-surface-container-low p-3 text-pretty text-sm">
    Bài {post} · {locked}. Gỡ trong mục đã gán trước khi chọn tệp khác.
  </p>;
  return <>
    <button type="button" aria-haspopup="dialog" disabled={disabled || !!locked} onClick={() => setEditing(true)}
      aria-label={single ? undefined : (size ? 'Sửa tệp cho bài ' : useSource ? 'Dùng tệp này cho bài ' : dropLabel + ' cho bài ') + post}
      className={cn('inline-flex items-center justify-center gap-1.5 rounded-lg border border-outline-variant bg-surface-container-lowest font-medium text-on-surface enabled:hover:bg-surface-container-low focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-50',
        single ? 'min-h-10 w-full px-4 py-2.5 text-sm' : 'min-h-11 px-2 text-sm sm:px-3', !single && !initial?.length && 'w-full border-dashed py-2 text-on-surface-variant')}>
      <Icon size={16} className="text-primary" aria-hidden="true" />
      {single ? (size ? 'Sửa tệp đã chọn (' + size + ')' : 'Chọn tệp hoặc tải lên') : size ? 'Sửa tệp' : useSource ? 'Dùng tệp này' : dropLabel}
    </button>
    {editing && !locked && <CampaignMediaPicker title={'Bài ' + post + ' · ' + label}
      initial={initial} chooseSource={source ? undefined : chooseSource} videoOnly={platform === 'TikTok'} imageOnly={platform === 'Zalo'} onClose={() => setEditing(false)}
      onConfirm={files => {
        const next = { ...value };
        if (files.length) next[post] = files;
        else delete next[post];
        change(next);
      }} />}
  </>;
}
