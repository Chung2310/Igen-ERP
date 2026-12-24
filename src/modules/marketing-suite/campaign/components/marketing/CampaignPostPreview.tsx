import React, { useId, useLayoutEffect, useRef, useState } from 'react';
import { Globe2, MessageCircle, Music2, Share2, ThumbsUp, Video } from 'lucide-react';
import { cn } from '../../../../student-management/lib/utils';
import type { TimelinePost } from './CampaignWeeks';

function FacebookCaption({ text }: { text: string }) {
  const id = useId();
  const paragraph = useRef<HTMLParagraphElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [overflows, setOverflows] = useState(false);

  useLayoutEffect(() => {
    const node = paragraph.current;
    if (!node) return;
    const measure = () => {
      const lineHeight = parseFloat(getComputedStyle(node).lineHeight);
      setOverflows(node.scrollHeight > Math.ceil(3 * lineHeight));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [text]);

  return (
    <div>
      <p ref={paragraph} id={id} className={cn('whitespace-pre-wrap text-pretty leading-5', !expanded && 'line-clamp-3')}>
        {text}
      </p>
      {overflows && (
        <button type="button" aria-controls={id} aria-expanded={expanded}
          onClick={() => setExpanded(value => !value)}
          className="rounded py-1 font-semibold text-on-surface hover:underline focus-visible:outline-2 focus-visible:outline-primary">
          {expanded ? 'Thu gọn' : 'Xem thêm'}
        </button>
      )}
    </div>
  );
}

const formatCount = new Intl.NumberFormat('vi-VN');

// Keep the simulated numbers stable when navigating back to the same post.
function FacebookEngagement({ postId }: { postId: string }) {
  let seed = 0;
  for (const char of postId) seed = (Math.imul(seed, 31) + char.charCodeAt(0)) >>> 0;
  const sample = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const reactions = 2000 + Math.floor(sample() * 23000);
  const comments = Math.round(reactions * (0.03 + sample() * 0.12));
  const shares = Math.round(reactions * (0.01 + sample() * 0.06));
  const icons = ['👍', '❤️', sample() < 0.5 ? '😆' : '😮', '🥰'];
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 py-2 text-xs tabular-nums text-on-surface-variant">
      <span className="basis-full">Tương tác minh họa</span>
      <span className="flex items-center gap-1.5">
        <span aria-hidden="true" className="flex -space-x-1">
          {icons.map(icon => <span key={icon} className="flex size-5 items-center justify-center rounded-full bg-surface-container-lowest text-base">{icon}</span>)}
        </span>
        {formatCount.format(reactions)}<span className="sr-only"> lượt bày tỏ cảm xúc</span>
      </span>
      <span className="ml-auto flex flex-wrap items-center justify-end gap-x-3 gap-y-1 whitespace-nowrap">
        <span>{formatCount.format(comments)} bình luận</span>
        <span>{formatCount.format(shares)} lượt chia sẻ</span>
      </span>
    </div>
  );
}

export function CampaignPostPreview({ post, caption, title, images = [], video, name, timezone, statusLabel, statusColor }: {
  post: TimelinePost;
  caption?: string;
  title?: string;
  images?: string[];
  video?: string;
  name: string;
  timezone: string;
  statusLabel: string;
  statusColor?: string;
}) {
  const platform = post.platform === 'Zalo' ? 'Zalo OA' : post.platform || 'Facebook';
  const date = new Intl.DateTimeFormat('vi-VN', {
    timeZone: timezone || 'Asia/Ho_Chi_Minh', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
  }).format(new Date(post.scheduledAt));
  const copy = (
    <div className="space-y-2 break-words px-4 py-3 text-sm">
      {title && <h5 className="text-balance font-semibold">{title}</h5>}
      {caption && platform === 'Facebook' ? <FacebookCaption key={post._id} text={caption} />
        : caption ? <p className="whitespace-pre-wrap text-pretty">{caption}</p> : (
        <div className="space-y-1">
          <p className="font-medium text-on-surface-variant">Chưa có nội dung bài viết.</p>
          {post.topicBrief && (
            <div className="text-on-surface-variant">
              <p className="text-xs">Chủ đề dự kiến</p>
              <p className="text-pretty">{post.topicBrief}</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
  const player = video && <video controls preload="metadata" aria-label={'Video ' + platform} src={video}
    className="mx-auto max-h-96 w-full object-contain" />;
  return (
    <article aria-label={'Xem trước ' + platform} className="mx-auto w-full max-w-3xl overflow-hidden rounded-xl border border-outline-variant bg-surface-container-lowest text-on-surface shadow-sm">
      <header className="flex min-w-0 flex-wrap items-center gap-2 border-b border-outline-variant p-3 sm:gap-3 sm:p-4">
        <span aria-hidden="true" className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-sm font-semibold sm:size-10">
          {platform === 'TikTok' ? <Music2 size={18} /> : name.slice(0, 2).toUpperCase()}
        </span>
        <div className="min-w-28 flex-1">
          <p className="truncate text-sm font-semibold">{name}</p>
          <p className="flex items-center gap-1 text-xs tabular-nums text-on-surface-variant">
            {date} {platform === 'Facebook' && <Globe2 size={12} aria-hidden="true" />}
          </p>
        </div>
        <div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-2 text-xs font-medium">
          <span>{platform}</span>
          <span role="status" className={cn(
            'rounded-full border px-2 py-0.5 text-pretty [.dark_&]:text-on-surface motion-reduce:animate-none',
            statusColor || 'bg-surface-container-low text-on-surface',
          )}>
            <span className="sr-only">Trạng thái bài viết </span>
            {statusLabel}
          </span>
        </div>
      </header>
      {platform === 'TikTok' ? (
        <>
          <div className="mx-auto flex aspect-9/16 max-h-96 items-center justify-center bg-surface-container-low">
            {player || <p className="text-pretty text-center text-xs text-on-surface-variant">
              <Video className="mx-auto mb-2 size-6" aria-hidden="true" />Chưa có video TikTok
            </p>}
          </div>
          {copy}
        </>
      ) : (
        <>
          {platform === 'Facebook' && copy}
          {player || images.map((url, index) => <img key={url + index} src={url} loading="lazy"
            alt={platform === 'Zalo OA' && !index ? 'Ảnh bìa Zalo OA' : 'Ảnh bài viết ' + (index + 1)}
            className="max-h-96 w-full object-contain" />)}
          {platform === 'Zalo OA' && copy}
          {platform === 'Facebook' && <FacebookEngagement postId={post._id} />}
          {platform === 'Facebook' && (
            <div aria-hidden="true" className="flex flex-wrap justify-around gap-2 border-t border-outline-variant p-3 text-xs text-on-surface-variant">
              <span className="flex items-center gap-1"><ThumbsUp size={14} />Thích</span>
              <span className="flex items-center gap-1"><MessageCircle size={14} />Bình luận</span>
              <span className="flex items-center gap-1"><Share2 size={14} />Chia sẻ</span>
            </div>
          )}
        </>
      )}
    </article>
  );
}
