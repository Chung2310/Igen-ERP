import { useState } from 'react';
import { Images } from 'lucide-react';
import { cn } from '../../../../student-management/lib/utils';
import { CampaignMediaPicker } from './CampaignMediaPicker';
import type { PostFiles } from './campaignMediaFiles';

export function CampaignPostFiles({ chooseSource, post, label, platform, value, change, disabled, locked }: {
  chooseSource?: () => void;
  post: number; label: string; platform: string; value: PostFiles; change: (files: PostFiles) => void;
  disabled: boolean; locked?: string;
}) {
  const [editing, setEditing] = useState(false);
  const size = value[post]?.length;
  const initial = value[post];
  const dropLabel = platform === 'Zalo' ? 'Kéo thả hoặc chọn ảnh' : 'Kéo thả hoặc chọn ảnh, video';
  return <>
    <button type="button" aria-haspopup="dialog" disabled={disabled || !!locked} onClick={() => setEditing(true)}
      aria-label={(size ? 'Sửa tệp cho bài ' : dropLabel + ' cho bài ') + post}
      className={cn('inline-flex items-center justify-center gap-1.5 rounded-lg border border-outline-variant bg-surface-container-lowest font-medium text-on-surface enabled:hover:bg-surface-container-low focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-50',
        'min-h-11 px-2 text-sm sm:px-3', !initial?.length && 'w-full border-dashed py-2 text-on-surface-variant')}>
      <Images size={16} className="text-primary" aria-hidden="true" />
      {size ? 'Sửa tệp' : dropLabel}
    </button>
    {editing && !locked && <CampaignMediaPicker title={'Bài ' + post + ' · ' + label}
      initial={initial} chooseSource={chooseSource} videoOnly={platform === 'TikTok'} imageOnly={platform === 'Zalo'} onClose={() => setEditing(false)}
      onConfirm={files => {
        const next = { ...value };
        if (files.length) next[post] = files;
        else delete next[post];
        change(next);
      }} />}
  </>;
}
