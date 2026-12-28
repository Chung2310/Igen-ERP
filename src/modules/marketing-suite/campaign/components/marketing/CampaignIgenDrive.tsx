import { useState } from 'react';
import { Images } from 'lucide-react';
import { cn } from '../../../../student-management/lib/utils';
import { UploadMediaIllustration } from './CampaignMediaIllustrations';
import { CampaignMediaPicker } from './CampaignMediaPicker';
import type { PostFiles } from './campaignMediaFiles';

export function CampaignPostFiles({ chooseSource, post, label, platform, value, change, disabled, locked, visualCard }: {
  chooseSource?: () => void;
  post: number; label: string; platform: string; value: PostFiles; change: (files: PostFiles) => void;
  disabled: boolean; locked?: string; visualCard?: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const size = value[post]?.length;
  const initial = value[post];
  const dropLabel = platform === 'Zalo' ? 'Tải ảnh từ thiết bị hoặc iGen Drive' : 'Tải lên từ thiết bị hoặc iGen Drive';
  return <>
    <button type="button" aria-haspopup="dialog" disabled={disabled || !!locked} onClick={() => setEditing(true)}
      aria-label={(size ? 'Sửa tệp cho bài ' : dropLabel + ' cho bài ') + post}
      className={visualCard && !initial?.length
        ? 'flex h-full w-full flex-col overflow-hidden rounded-xl border border-outline-variant bg-surface-container-lowest text-center text-on-surface enabled:hover:border-primary enabled:hover:bg-primary/5 focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-50'
        : cn('inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-outline-variant bg-surface-container-lowest font-medium text-on-surface transition-colors enabled:hover:border-primary/40 enabled:hover:bg-primary/5 focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-50',
          'min-h-9 px-3 text-xs', !initial?.length && 'w-full border-dashed bg-surface-container-low/40 py-1.5 text-on-surface-variant')}>
      {visualCard && !initial?.length ? <>
        <UploadMediaIllustration />
        <span className="flex flex-1 items-center justify-center px-2.5 py-2.5 text-balance text-sm font-semibold text-on-surface">{dropLabel}</span>
      </> : <>
        <Images size={16} className="text-primary" aria-hidden="true" />
        {size ? 'Sửa tệp' : dropLabel}
      </>}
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
