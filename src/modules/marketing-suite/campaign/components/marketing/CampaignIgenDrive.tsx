import type { PostLocks } from './campaignMediaAssignments';
import { useState } from 'react';
import { FolderOpen } from 'lucide-react';
import { StyledSelect } from '../../../../../components/common/StyledSelect';
import { CampaignMediaPicker } from './CampaignMediaPicker';
import type { PostFiles } from './campaignMediaFiles';

export function CampaignPostFiles({ posts, platforms, value, change, disabled, locked }: {
  locked?: PostLocks;
  posts: string[]; platforms: string[]; value: PostFiles; change: (files: PostFiles) => void; disabled: boolean;
}) {
  const [selected, setSelected] = useState(() => Math.max(1, posts.findIndex((_, i) => !locked?.has(i + 1)) + 1));
  const [editing, setEditing] = useState(false);
  const post = Math.min(selected, Math.max(posts.length, 1));
  const videoOnly = platforms[(post - 1) % platforms.length] === 'TikTok';
  const overflow = Object.keys(value).filter(key => Number(key) > posts.length);
  return <div className="space-y-2">
    {posts.length > 1 && <StyledSelect ariaLabel="Chọn bài để gắn tệp" value={String(post)} disabled={disabled}
      options={posts.map((label, index) => ({
        value: String(index + 1),
        label: 'Bài ' + (index + 1) + ' · ' + label + (locked?.has(index + 1) ? ' · ' + locked.get(index + 1) : value[index + 1]?.length ? ' · ' + value[index + 1].length + ' tệp' : ''),
      }))}
      onChange={key => setSelected(Number(key))} searchable={posts.length > 8} />}
    {overflow.map(key => <button key={key} type="button" className="text-sm text-error underline" disabled={disabled}
      onClick={() => { const next = { ...value }; delete next[Number(key)]; change(next); }}>
      Gỡ tệp của bài {key} đã nằm ngoài lịch
    </button>)}
    {locked?.has(post) && <p role="status" className="rounded-lg bg-surface-container-low p-3 text-pretty text-sm">
      Bài {post} · {locked.get(post)}. Gỡ trong mục đã gán trước khi chọn tệp khác.
    </p>}
    {!!posts.length && !locked?.has(post) && <button type="button" aria-haspopup="dialog" disabled={disabled} onClick={() => setEditing(true)}
      className="flex w-full items-center justify-center gap-2 rounded-lg border border-outline-variant bg-surface-container-lowest px-4 py-2.5 text-sm font-medium text-on-surface hover:bg-surface-container-low focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-50">
      <FolderOpen size={18} className="text-primary" aria-hidden="true" />
      {value[post]?.length ? 'Sửa tệp đã chọn (' + value[post].length + ')' : 'Chọn tệp hoặc tải lên'}
    </button>}
    {editing && !locked?.has(post) && <CampaignMediaPicker title={'Bài ' + post + (posts.length > 1 ? ' · ' + posts[post - 1] : ' · ' + platforms[0])}
      initial={value[post]} videoOnly={videoOnly} imageOnly={platforms[(post - 1) % platforms.length] === 'Zalo'} onClose={() => setEditing(false)}
      onConfirm={files => {
        const next = { ...value };
        if (files.length) next[post] = files;
        else delete next[post];
        change(next);
      }} />}
  </div>;
}
