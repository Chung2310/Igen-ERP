import type { VideoDraft } from './CampaignRenderVideos';
import { fileType, type PostFiles } from './campaignMediaFiles';

export type PostLocks = ReadonlyMap<number, string>;

export function mediaAssignments(uploads: PostFiles, studio: PostFiles, videos: VideoDraft[], pending: VideoDraft[] | null = null) {
  const files = { ...uploads, ...studio };
  const owners = new Map<number, string>();
  const types = new Map<number, 'image' | 'video'>();
  const conflicts = new Set<number>();
  function add(post: number, owner: string, type: 'image' | 'video') {
    if (owners.has(post)) conflicts.add(post);
    owners.set(post, owner);
    types.set(post, type);
  }
  for (const [source, items] of [['Media của bạn', uploads], ['AI Studio', studio]] as const) {
    for (const [key, list] of Object.entries(items)) {
      if (!list.length) continue;
      const video = fileType(list[0]) === 'video';
      add(Number(key), source + ' · ' + (video ? 'Video' : list.length + ' ảnh'), video ? 'video' : 'image');
    }
  }
  const videoLocks = new Map(owners);
  const uploadLocks = new Map([...owners].filter(([post]) => !uploads[post]?.length));
  const studioLocks = new Map([...owners].filter(([post]) => !studio[post]?.length));
  for (const [index, row] of videos.entries()) {
    const label = 'Dựng video · Video ' + (index + 1);
    for (const post of row.targets.split(',').map(Number)) {
      add(post, label, 'video');
      uploadLocks.set(post, label);
      studioLocks.set(post, label);
    }
  }
  for (const row of pending || []) {
    if (!row.file && !row.driveVideo && !row.sourceMedia && !row.sourceId && !row.prompt?.trim() && !row.notes.trim()) continue;
    for (const post of row.targets.split(',').map(Number)) {
      if (owners.has(post) || !post) continue;
      uploadLocks.set(post, 'Bản nháp video');
      studioLocks.set(post, 'Bản nháp video');
    }
  }
  return { files, types, owners, conflicts, videoLocks, uploadLocks, studioLocks };
}
