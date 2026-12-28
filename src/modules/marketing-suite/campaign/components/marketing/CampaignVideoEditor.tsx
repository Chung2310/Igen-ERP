import type { PostLocks } from './campaignMediaAssignments';
import { useRef, useState } from 'react';
import { ArrowLeft, CheckCircle2, ChevronRight, CircleAlert, Clock, Film, Plus, Search } from 'lucide-react';
import { ErpModal } from '../../../../../components/common/ErpModal';
import { ConfirmDialog } from '../../../../../components/common/ConfirmDialog';
import { cn } from '../../../../../modules/student-management/lib/utils';
import { draftStyle, normalizeSearch, parsePostTargets, RenderForm, renderInputs, videoRenderInput, usesVideoSource, hasVideoSource, StyleThumbnailPreview, type VideoDraft } from './CampaignRenderVideos';

const button = 'inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg px-3 text-sm font-medium hover:bg-surface-container-high disabled:opacity-50';
const primary = 'inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg bg-primary px-3 text-sm font-medium text-on-primary hover:bg-primary/90 disabled:opacity-50';

export function campaignVideos(rows: VideoDraft[], count: number, locked?: PostLocks, allowMissingSource = false) {
  const assignments = new Map<number, number>();
  const items = rows.map((row, i) => {
    const style = row.finished ? undefined : draftStyle(row);
    const posts = parsePostTargets(row.targets, count);
    let issue = '';
    for (const post of posts) {
      if (locked?.has(post)) issue = 'Bài ' + post + ' đã có media';
      else if (assignments.has(post)) issue = 'Trùng bài ' + post;
      else assignments.set(post, i);
    }
    if (!posts.length || posts.length !== row.targets.split(',').length) issue = 'Kiểm tra bài nhận';
    if (!issue) {
      try {
        if (allowMissingSource && usesVideoSource(row)) videoRenderInput(row, 0, true);
        else renderInputs([row], count);
      }
      catch (error) { issue = (error as Error).message.replace(/^Video 1:?\s*/, ''); }
    }
    const name = row.file?.name || row.driveVideo?.name || row.sourceMedia?.metadata?.title || '';
    const title = 'Video ' + (i + 1);
    const description = row.finished ? name || 'Video hoàn chỉnh' : style?.name;
    const status = row.finished
      ? 'Hoàn chỉnh'
      : !style?.fromText && !hasVideoSource(row)
        ? 'Chờ video nguồn'
        : style?.fromText && !row.prompt?.trim()
          ? 'Chưa có nội dung'
          : 'Đủ thông tin';
    return { row, i, title, style, posts, issue, name, description, status };
  });
  const free = Array.from({ length: count }, (_, i) => i + 1).filter(n => !assignments.has(n) && !locked?.has(n));
  return { items, assignments, free, invalid: items.filter(item => item.issue) };
}

type EditorProps = {
  initialKey?: string;
  onActiveChange?: (key: string) => void;
  autosave?: string;
  allowMissingSource?: boolean;
  imageForPost?: (post: number) => File | undefined;
  sourceForPost?: (post: number) => File | undefined;
  locked?: PostLocks;
  rows: VideoDraft[];
  labels: string[];
  brief: string;
  busy: boolean;
  change: (rows: VideoDraft[]) => void;
  close: () => void;
  cancel: () => void;
  save: () => void;
};

export function CampaignVideoEditor({ allowMissingSource, sourceForPost, imageForPost, initialKey, onActiveChange, autosave, rows, locked, labels, brief, busy, change, close, cancel, save }: EditorProps) {
  const [active, setActive] = useState(initialKey ?? rows[0]?.key);
  const [overview, setOverview] = useState(!rows.length && !!locked?.size);
  const [list, setList] = useState(false);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const [error, setError] = useState('');
  const [validationAlert, setValidationAlert] = useState<{ title: string; description: string } | null>(null);
  const [targets, setTargets] = useState<string[]>([]);
  const [message, setMessage] = useState('');
  const panel = useRef<HTMLDivElement>(null);
  const count = labels.length;
  const { items, assignments, free, invalid } = campaignVideos(rows, count, locked, allowMissingSource);
  const missingSource = rows.some(row => usesVideoSource(row) && !hasVideoSource(row));
  const assignedCount = count - free.length;
  const current = items.find(item => item.row.key === active) || items[0];
  const finished = items.filter(item => item.row.finished).length;
  const slides = items.filter(item => item.style?.fromText).length;
  const matches = items.filter(item => normalizeSearch([item.title, item.name, item.style?.name, item.row.prompt,
    ...item.posts.map(n => 'Bài ' + n + ' ' + labels[n - 1])].join(' ')).includes(normalizeSearch(query.trim())));
  const compatible = items.filter(item => item !== current && !item.row.finished && !current.row.finished && Boolean(item.style?.fromText) === Boolean(current?.style?.fromText));
  const visiblePosts = labels.map((label, index) => {
    const i = assignments.get(index + 1);
    return { label, post: index + 1, item: i === undefined ? undefined : items[i] };
  }).filter(({ item, post }) => filter === 'all' || (filter === 'free' ? !item && !locked?.has(post) : item?.issue));

  function select(key: string) {
    setActive(key);
    onActiveChange?.(key);
    setOverview(false);
    setList(false);
    setError('');
    setMessage('');
    setTargets([]);
    requestAnimationFrame(() => {
      if (panel.current) {
        panel.current.scrollTop = 0;
        panel.current.focus({ preventScroll: true });
      }
    });
  }
  function update(next: VideoDraft[]) {
    setError('');
    setMessage('');
    if (next.find(item => item.key === current?.row.key)?.style !== current?.row.style || next.find(item => item.key === current?.row.key)?.finished !== current?.row.finished) setTargets([]);
    change(next);
    if (next.length < rows.length) {
      const neighbor = next[Math.min(current.i, next.length - 1)];
      if (neighbor) select(neighbor.key);
      else setList(true);
      setQuery('');
    }
  }
  function add(post = free[0], template?: VideoDraft) {
    if (!post) return;
    const slideImage = imageForPost?.(post);
    const row: VideoDraft = {
      key: crypto.randomUUID(), targets: String(post), slideImage, preferImage:!!slideImage,
      style: slideImage ? 'chalkboard-quiz' : template?.style || 'amber-talk',
      template:template?.template, machine: template?.machine, aspectRatio: template?.aspectRatio, notes: '', file: sourceForPost?.(post),
    };
    update([...rows, row]);
    setQuery('');
    select(row.key);
  }
  function applyStyle() {
    const chosen = new Set(compatible.filter(item => targets.includes(item.row.key)).map(item => item.row.key));
    update(rows.map(row => chosen.has(row.key) ? { ...row, style: current.row.style, template:current.style } : row));
    setMessage('Đã áp dụng mẫu cho ' + chosen.size + ' video.');
    setTargets([]);
  }
  function submit() {
    if (invalid.length) {
      const first = invalid[0];
      select(first.row.key);
      setQuery('');
      setError(first.title + ' · ' + first.issue);
      if (first.row.style === 'dao-ly' && first.row.notes.trim().length < 6) {
        setValidationAlert({
          title: 'Thiếu lời thoại AI',
          description: 'Mẫu Đạo lý cần có lời thoại AI (ít nhất 6 ký tự) trước khi lưu thiết lập. Vui lòng nhập lời thoại rồi thử lại.',
        });
      } else if (first.style?.fromText && first.row.prompt?.trim() && first.row.prompt.trim().length < 4) {
        setValidationAlert({
          title: 'Nội dung slide quá ngắn',
          description: 'Vui lòng nhập ít nhất 4 ký tự cho nội dung slide, hoặc để trống để AI tự soạn kịch bản.',
        });
      }
      return;
    }
    save();
  }

  const single = count === 1;
  const showSidebar = !(single && current) && (rows.length > 1 || !current);

  return <ErpModal native title={single ? 'Dựng video bài đăng' : 'Dựng video chiến dịch'} maxWidth={single ? 'max-w-4xl' : showSidebar ? 'max-w-6xl' : 'max-w-4xl'} onClose={close} closeDisabled={busy}
    className={cn('flex h-full flex-col space-y-0 overflow-hidden rounded-xl p-3 sm:p-5 [&_button:focus-visible]:outline-2 [&_button:focus-visible]:outline-primary', single && 'max-h-176')}>
    {!single && <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-outline-variant pb-3 pt-1 text-sm">
      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            {brief && <p className="hidden max-w-md truncate font-semibold text-on-surface sm:block" title={brief}>{brief}</p>}
            <span className="rounded-full bg-surface-container-low px-2.5 py-0.5 text-xs font-medium tabular-nums text-on-surface-variant">
              Đã gán <strong className="font-semibold text-on-surface">{assignedCount}/{count} bài</strong> · {items.length} video
            </span>
          </div>
          {!showSidebar && current && (
            <button type="button" className="inline-flex min-h-8 cursor-pointer items-center gap-1 rounded-lg border border-outline-variant bg-surface-container-lowest px-2.5 text-xs font-medium text-on-surface transition-colors hover:border-primary/40 hover:bg-primary/5 disabled:opacity-50" disabled={!free.length || busy} onClick={() => add()}>
              <Plus size={14} aria-hidden="true" className="text-primary" />Thêm video
            </button>
          )}
        </div>
        <div role="progressbar" aria-label="Số bài đã gán video" aria-valuemin={0} aria-valuemax={count || 1} aria-valuenow={assignedCount}
          className="h-1.5 w-full overflow-hidden rounded-full bg-surface-container-high">
          <div className="h-full rounded-full bg-primary transition-[width] duration-200" style={{width: (100 * assignedCount / (count || 1)) + '%'}} />
        </div>
      </div>
    </div>}
    {overview ? <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center justify-between gap-2 py-3">
        <h4 className="text-balance text-sm font-semibold">Lịch đăng · {count} bài</h4>
        <select aria-label="Lọc bài đăng" className="min-h-10 rounded-lg border border-outline-variant bg-surface-container-lowest px-2 text-sm focus:border-primary focus:outline-none"
          value={filter} onChange={e => setFilter(e.target.value)}>
          <option value="all">Tất cả bài đăng</option><option value="free">Chưa gán ({free.length})</option><option value="issues">Thiếu thông tin</option>
        </select>
      </div>
      <div className="min-h-0 overflow-y-auto overscroll-contain">
        <div className="sticky top-0 hidden grid-cols-4 gap-3 bg-surface-container-low px-3 py-2 text-xs font-medium text-on-surface-variant md:grid">
          <span>Bài đăng</span><span>Video</span><span>Mẫu hoặc tệp</span><span>Trạng thái</span>
        </div>
        {visiblePosts.map(({ label, post, item }) => locked?.has(post) && !item ?
          <div key={post} className="grid min-h-16 grid-cols-2 items-center gap-2 border-b border-outline-variant bg-surface-container-low px-3 py-2 text-sm md:grid-cols-4 md:gap-3">
            <span className="font-medium tabular-nums">Bài {post}<span className="block text-xs font-normal text-on-surface-variant">{label}</span></span>
            <span className="md:col-span-2">{locked.get(post)}</span>
            <span className="col-span-2 text-xs text-on-surface-variant md:col-span-1">Đã gán ở mục khác</span>
          </div> :
          <button type="button" key={post} onClick={() => item ? select(item.row.key) : add(post)}
            className="grid min-h-16 w-full grid-cols-2 items-center gap-2 border-b border-outline-variant px-3 py-2 text-left text-sm hover:bg-primary/5 focus-visible:-outline-offset-2 md:grid-cols-4 md:gap-3">
            <span className={cn('font-medium tabular-nums', !item && 'row-span-2 md:row-span-1')}>Bài {post}<span className="block text-xs font-normal text-on-surface-variant">{label}</span></span>
            <span>{item ? item.title + (item.row.finished ? ' · Hoàn chỉnh' : item.style?.fromText ? ' · Slide' : ' · Dựng') : 'Chưa gán'}</span>
            <span className={cn('min-w-0 truncate text-xs md:block md:text-sm', !item && 'hidden')}>{item?.description || '—'}</span>
            <span className={cn('flex items-center gap-1 text-xs', item?.issue && 'text-error')}>
              {item ? item.issue ? 'Thiếu thông tin' : item.status : 'Thêm video'}<ChevronRight size={14} aria-hidden="true" />
            </span>
          </button>)}
        {!visiblePosts.length && <div className="py-6 text-center text-sm">Không có bài phù hợp. <button type="button" className={button} onClick={() => setFilter('all')}>Xem tất cả</button></div>}
      </div>
    </div> : <div className="flex min-h-0 flex-1">
      {showSidebar && <aside className={cn('min-h-0 w-full shrink-0 flex-col gap-3 pt-3 md:flex md:w-72 md:border-r md:border-outline-variant md:pr-4', list || !current ? 'flex' : 'hidden')}>
        <div className="flex items-center justify-between gap-1">
          <h4 className="text-balance text-sm font-semibold">Video ({rows.length})</h4>
          <button type="button" className={button} disabled={!free.length || busy} onClick={() => add()}><Plus size={16} aria-hidden="true" />Thêm video</button>
        </div>
        <label className="flex items-center gap-2 rounded-lg border border-outline-variant px-2 focus-within:border-primary">
          <Search size={16} aria-hidden="true" className="shrink-0 text-on-surface-variant" />
          <input type="search" aria-label="Tìm video" value={query} placeholder="Tìm video, mẫu, bài đăng" onChange={e => setQuery(e.target.value)}
            className="min-h-10 min-w-0 flex-1 bg-transparent text-sm outline-none" />
        </label>
        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain p-1">
          {matches.map(item => <button key={item.row.key} type="button" aria-pressed={item === current}
            className={cn('flex w-full items-center gap-3 rounded-xl border p-2 text-left text-sm hover:bg-surface-container-low',
              item === current ? 'border-primary bg-primary/5' : 'border-outline-variant')}
            onClick={() => select(item.row.key)}>
            {item.row.finished && <Film size={22} aria-hidden="true" className="shrink-0 text-primary" />}
            {item.style && <StyleThumbnailPreview style={item.style} />}
            <span className="min-w-0 flex-1">
              <span className="block truncate font-semibold">{item.title} · {item.description}</span>
              <span className="block truncate text-xs tabular-nums text-on-surface-variant">{item.posts.length ? 'Bài ' + item.posts.join(', ') : 'Chưa gán bài'}</span>
              <span className={cn('mt-1 flex items-center gap-1 text-xs', item.issue ? 'text-error' : 'text-on-surface-variant')}>
                {item.issue ? <CircleAlert size={14} aria-hidden="true" className="shrink-0" />
                  : item.status === 'Chờ video nguồn' || item.status === 'Chưa có nội dung' ? <Clock size={14} aria-hidden="true" className="shrink-0" />
                  : <CheckCircle2 size={14} aria-hidden="true" className="shrink-0" />}
                <span className="truncate">{item.issue || item.status}</span>
              </span>
            </span>
          </button>)}
          {!matches.length && <p className="text-pretty py-5 text-center text-sm text-on-surface-variant">{rows.length ? 'Không tìm thấy video.' : free.length ? 'Chọn Thêm video để bắt đầu.' : 'Tất cả bài đã có media. Gỡ tệp ở mục đã gán để thêm video.'}</p>}
        </div>
      </aside>}
      {current ? <div ref={panel} tabIndex={-1} role="region" aria-label={'Thiết lập ' + current.title}
        className={cn('min-w-0 flex-1 overflow-y-auto overscroll-contain px-1 py-3 outline-none md:block', showSidebar && 'md:pl-5', showSidebar && list && 'hidden')}>
        {showSidebar && <button type="button" className={cn(button, 'mb-2 md:hidden')} onClick={() => setList(true)}><ArrowLeft size={16} aria-hidden="true" />Danh sách video ({rows.length})</button>}
        <RenderForm videoSourceOnly={!current.style?.fromText && current.posts.some(post => !!sourceForPost?.(post))} rows={rows} locked={locked} labels={labels} count={count} activeKey={current.row.key} brief={brief} busy={busy} change={update}
          duplicate={free.length && !current.row.finished ? () => add(free[0], current.row) : undefined} />
        {!!compatible.length && <details key={current.row.key} className="mt-4 border-t border-outline-variant pt-2 text-sm">
          <summary className="cursor-pointer py-2 font-medium">Áp dụng mẫu cho video khác</summary>
          <div className="max-h-44 overflow-y-auto">
            {compatible.map(item => <label key={item.row.key} className="flex min-h-10 items-center gap-2">
              <input type="checkbox" className="size-4 accent-primary" checked={targets.includes(item.row.key)}
                onChange={e => setTargets(e.target.checked ? [...targets, item.row.key] : targets.filter(key => key !== item.row.key))} />
              {item.title} · {item.style?.name}
            </label>)}
          </div>
          <button type="button" disabled={!targets.length || busy} className={button} onClick={applyStyle}>Áp dụng ({targets.length})</button>
        </details>}
        {message && <p role="status" className="text-sm">{message}</p>}
      </div> : <div className="hidden flex-1 items-center justify-center md:flex"><Film size={32} aria-hidden="true" /></div>}
    </div>}
    <footer className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-outline-variant pt-3 text-xs">
      {autosave && autosave !== 'Đã lưu bản nháp' && autosave !== 'Đã khôi phục bản nháp' && <span role="status" className="text-pretty text-on-surface-variant">{autosave}</span>}
      {error ? <p role="alert" className="text-pretty text-error">{error}</p> : !single ?
        <span className="text-on-surface-variant">
          {invalid.length
            ? 'Vui lòng nhập đủ thông tin còn thiếu trước khi lưu.'
            : missingSource
              ? 'Bạn có thể bấm Lưu trước, thêm video sau.'
              : 'Đã sẵn sàng để lưu.'}
        </span> : null}
      <div className="ml-auto flex gap-2">
        <button type="button" className={button} onClick={cancel}>Hủy</button>
        <button type="button" disabled={busy || (!rows.length && !free.length)} className={primary} onClick={submit}>{rows.length ? 'Lưu thiết lập' : 'Bỏ thiết lập video'}</button>
      </div>
    </footer>
    <ConfirmDialog
      native
      appearance="erp"
      tone="primary"
      isOpen={Boolean(validationAlert)}
      title={validationAlert?.title || ''}
      description={validationAlert?.description || ''}
      showCancel={false}
      confirmLabel="Đã hiểu"
      onClose={() => setValidationAlert(null)}
      onConfirm={() => setValidationAlert(null)}
    />
  </ErpModal>;
}
