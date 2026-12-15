import { createContext, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { ArrowRight, Check, ChevronDown, ChevronRight, Monitor, Plus, Pause, Play, Film, FolderOpen, Search, Upload, X } from 'lucide-react';
import { ErpModal } from '../../../../../components/common/ErpModal';
import { cn } from '../../../../../modules/student-management/lib/utils';
import { IGENCUT_RENDER_STYLE_LIBRARY } from '../../../../../../shared/marketing-suite/igencut-render-styles';
import { marketingCampaignService as api, type RenderDeviceOption, type RenderSourceMedia, type RenderVideoState } from '../../services/marketingCampaignService';

export type VideoDraft = {
  key: string;
  targets: string;
  file?: File;
  sourceId?: string;
  sourceMedia?: RenderSourceMedia;
  clip?: File;
  clipId?: string;
  machine?: Pick<RenderDeviceOption, 'device' | 'name'>;
  style: string;
  notes: string;
};

export function renderInputs(rows: VideoDraft[], count: number) {
  const used = new Set<number>();
  return rows.map((row, i) => {
    const posts = row.targets.split(',').map(n => Number(n.trim()));
    if (posts.some(n => !Number.isInteger(n) || n < 1 || n > count || used.has(n)) || new Set(posts).size !== posts.length)
      throw new Error(`Video ${i + 1}: kiểm tra lại số thứ tự bài. Mỗi bài chỉ nhận một video.`);
    posts.forEach(n => used.add(n));
    if (row.file && row.file.size > 100 * 1024 * 1024) throw new Error(`Video ${i + 1} vượt quá 100 MB.`);
    if (!row.file && !row.sourceId && !row.sourceMedia)
      throw new Error(`Video ${i + 1}: vui lòng chọn video nguồn.`);
    const style = IGENCUT_RENDER_STYLE_LIBRARY.find(item => item.id === row.style);
    if (style?.requiresClip && !row.clip) throw new Error(`Video ${i + 1}: hãy thêm video bổ sung cho mẫu ${style.name}.`);
    if (row.clip && (!row.clip.size || row.clip.size > 100 * 1024 * 1024)) throw new Error(`Video ${i + 1}: clip bổ sung phải có dung lượng từ 1 byte đến 100 MB.`);
    return { posts, sourceId: row.sourceId || '', clipId: row.clipId, notes: row.notes.trim(), style: row.style, targetDevice: row.machine?.device };
  });
}

function mediaTitle(media: RenderSourceMedia) {
  return media.metadata?.title || media.prompt?.trim().slice(0, 90) || 'Video trong Media của bạn';
}

function sourceButtonClass(selected: boolean) {
  return cn(
    'flex min-h-20 min-w-0 cursor-pointer w-full items-center gap-3 rounded-lg border p-3 text-left focus-within:border-primary focus-within:bg-primary/5 hover:bg-surface-container-low',
    selected ? 'border-primary bg-primary/5' : 'border-outline-variant bg-surface-container-lowest',
  );
}

const previewRoot = '/igencut-style-previews/';
type RenderStyle = (typeof IGENCUT_RENDER_STYLE_LIBRARY)[number];

function stylePoster(style: RenderStyle) {
  return previewRoot + (style.posterFile ?? style.id + '.webp');
}

function StylePreview({ style }: { style: RenderStyle }) {
  const player = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  const [failed, setFailed] = useState(false);
  const paused = useRef(false);

  useEffect(() => {
    const video = player.current;
    if (!video) return;
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    let visible = false;
    function syncPlayback() {
      if (!visible || document.hidden || reducedMotion.matches || paused.current) video.pause();
      else void video.play().catch(() => {});
    }
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting && entry.intersectionRatio >= 0.35;
      syncPlayback();
    }, { threshold: [0, 0.35] });
    observer.observe(video);
    reducedMotion.addEventListener('change', syncPlayback);
    document.addEventListener('visibilitychange', syncPlayback);
    return () => {
      observer.disconnect();
      video.pause();
      reducedMotion.removeEventListener('change', syncPlayback);
      document.removeEventListener('visibilitychange', syncPlayback);
    };
  }, []);

  return <div className="relative aspect-9/16 overflow-hidden rounded-lg bg-surface-container-low">
    <video ref={player} muted loop playsInline preload="none" poster={stylePoster(style)}
      src={previewRoot + (style.previewFile ?? style.id + '.mp4')}
      aria-hidden="true" className="size-full object-cover"
      onPlaying={() => setPlaying(true)} onPause={() => setPlaying(false)} onError={() => setFailed(true)} />
    {failed ? <span role="status" className="absolute inset-x-0 bottom-0 bg-surface p-2 text-xs">Không tải được video mẫu</span>
      : <button type="button" aria-label={(playing ? 'Tạm dừng' : 'Phát') + ' video mẫu ' + style.name}
        className="absolute inset-0 flex items-start justify-end rounded-lg p-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
        onClick={() => {
          const video = player.current;
          if (!video) return;
          paused.current = !video.paused;
          if (paused.current) video.pause();
          else void video.play().catch(() => setFailed(true));
        }}>
        <span className="grid size-8 place-items-center rounded-full bg-surface-container-lowest/90 text-on-surface">
          {playing ? <Pause size={16} aria-hidden="true" /> : <Play size={16} aria-hidden="true" />}
        </span>
      </button>}
  </div>;
}

function normalizeSearch(value: string) {
  return value.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');
}

function parsePostTargets(value: string, count: number): number[] {
  const unique = new Set<number>();
  for (const part of value.split(',')) {
    const num = Number(part.trim());
    if (Number.isInteger(num) && num >= 1 && num <= count) unique.add(num);
  }
  return Array.from(unique).sort((a, b) => a - b);
}

function formatPostTargets(posts: number[]): string {
  return [...new Set(posts)].sort((a, b) => a - b).join(', ');
}

function PostTargetDropdown({
  id,
  count,
  labels,
  value,
  usedByOther,
  disabled,
  onChange,
}: {
  id: string;
  count: number;
  labels: string[];
  value: string;
  usedByOther: ReadonlyMap<number, number>;
  disabled?: boolean;
  onChange: (nextValue: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const selected = parsePostTargets(value, count);
  const selectedSet = new Set(selected);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open]);

  function togglePost(postNumber: number) {
    if (usedByOther.has(postNumber)) return;
    const next = selectedSet.has(postNumber)
      ? selected.filter(num => num !== postNumber)
      : [...selected, postNumber];
    onChange(formatPostTargets(next));
  }

  const summaryText = selected.length === 0
    ? 'Chọn ngày / bài nhận video'
    : selected.length === 1
      ? `Bài ${selected[0]}${labels[selected[0] - 1] ? ` · ${labels[selected[0] - 1]}` : ''}`
      : `Đã chọn ${selected.length} bài: ${selected.map(num => `Bài ${num}`).join(', ')}`;

  return (
    <div ref={containerRef} className="relative space-y-2">
      <button
        id={id}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => setOpen(current => !current)}
        className={cn(
          'flex min-h-10 w-full items-center justify-between gap-2 rounded-md border bg-surface-container-lowest px-3 py-2 text-left text-sm font-normal focus:border-primary focus:outline-none disabled:cursor-not-allowed disabled:opacity-60',
          open ? 'border-primary' : 'border-outline-variant',
          selected.length === 0 ? 'text-on-surface-variant' : 'text-on-surface',
        )}
      >
        <span className="min-w-0 flex-1 truncate">{summaryText}</span>
        <ChevronDown size={16} aria-hidden="true" className={cn('shrink-0 text-on-surface-variant', open && 'rotate-180')} />
      </button>

      {open && (
        <ul
          id={menuId}
          role="listbox"
          aria-multiselectable="true"
          aria-label="Danh sách bài nhận video theo thứ tự ngày"
          className="mt-1.5 max-h-56 w-full overflow-y-auto rounded-lg border border-outline-variant bg-surface-container-lowest p-1 shadow-sm"
        >
          {Array.from({ length: count }, (_, index) => {
            const postNumber = index + 1;
            const postLabel = labels[index] || `Bài ${postNumber}`;
            const isSelected = selectedSet.has(postNumber);
            const assignedVideoIndex = usedByOther.get(postNumber);
            const isTaken = assignedVideoIndex !== undefined;
            return (
              <li key={postNumber} role="option" aria-selected={isSelected}>
                <button
                  type="button"
                  disabled={isTaken}
                  onClick={() => togglePost(postNumber)}
                  className={cn(
                    'flex min-h-9 w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-sm font-normal focus-visible:outline-2 focus-visible:outline-primary',
                    isSelected
                      ? 'bg-primary/10 text-primary'
                      : isTaken
                        ? 'cursor-not-allowed text-on-surface-variant opacity-50'
                        : 'text-on-surface hover:bg-primary/5',
                  )}
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      'flex size-4 shrink-0 items-center justify-center rounded border',
                      isSelected ? 'border-primary bg-primary text-on-primary' : 'border-outline-variant bg-surface-container-lowest',
                    )}
                  >
                    {isSelected && <Check size={12} strokeWidth={3} />}
                  </span>
                  <span className="shrink-0 tabular-nums font-medium">Bài {postNumber}</span>
                  <span className="min-w-0 flex-1 truncate text-xs text-on-surface-variant">{postLabel}</span>
                  {isTaken && (
                    <span className="shrink-0 rounded-full bg-surface-container-low px-2 py-0.5 text-xs text-on-surface-variant">
                      Video {assignedVideoIndex + 1}
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {selected.length > 0 && (
        <ul aria-label="Các bài đã chọn nhận video" className="flex flex-wrap gap-1.5">
          {selected.map(postNumber => {
            const postLabel = labels[postNumber - 1];
            return (
              <li
                key={postNumber}
                className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-primary/30 bg-primary/10 px-2.5 py-1 text-xs text-on-surface"
              >
                <span className="truncate tabular-nums">
                  Bài {postNumber}{postLabel ? ` · ${postLabel}` : ''}
                </span>
                <button
                  type="button"
                  disabled={disabled}
                  aria-label={`Bỏ chọn Bài ${postNumber}`}
                  onClick={() => togglePost(postNumber)}
                  className="flex size-4 shrink-0 items-center justify-center rounded-full text-on-surface-variant hover:bg-surface-container-lowest hover:text-on-surface focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-50"
                >
                  <X size={12} aria-hidden="true" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function RenderMachinePicker({ machine, select }: {
  machine: VideoDraft['machine'];
  select: (machine?: VideoDraft['machine']) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [devices, setDevices] = useState<RenderDeviceOption[] | null>(null);
  const [error, setError] = useState(false);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        const result = await api.renderDevices(AbortSignal.any([controller.signal, AbortSignal.timeout(12000)]));
        if (controller.signal.aborted) return;
        if (!Array.isArray(result)) throw new Error();
        setDevices(result);
        setError(false);
      } catch {
        if (controller.signal.aborted) return;
        setError(true);
      }
      timer = setTimeout(refresh, 10000);
    }
    void refresh();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [open, reload]);

  function choose(item?: RenderDeviceOption) {
    select(item && { device: item.device, name: item.name });
    setOpen(false);
  }
  const matches = devices?.filter(item => normalizeSearch(item.name).includes(normalizeSearch(query.trim()))) ?? [];
  const option = 'flex w-full min-w-0 items-center gap-3 rounded-lg border border-outline-variant p-3 text-left text-sm hover:bg-surface-container-low aria-pressed:border-primary aria-pressed:bg-primary/5 focus-visible:outline-2 focus-visible:outline-primary';
  return <div>
    <span className="mb-1.5 block text-xs text-on-surface-variant">Máy dựng iGenCut</span>
    <button type="button" aria-haspopup="dialog" aria-expanded={open} className={option}
      onClick={() => { setDevices(null); setError(false); setQuery(''); setOpen(true); }}>
      <Monitor size={18} className="shrink-0 text-primary" aria-hidden="true" />
      <span className="min-w-0 flex-1 truncate font-medium">{machine?.name || 'Tự động'}</span>
      <span className="flex shrink-0 items-center gap-1 text-xs font-medium text-primary">
        <Search size={14} aria-hidden="true" />{machine ? 'Đổi máy' : 'Tìm máy'}
      </span>
    </button>
    <ErpModal native isOpen={open} title="Chọn máy dựng iGenCut" maxWidth="max-w-lg" onClose={() => setOpen(false)}>
      <input type="search" aria-label="Tìm tên hoặc mã máy" placeholder="Tìm tên hoặc mã máy" value={query}
        onChange={event => setQuery(event.target.value)}
        className="w-full rounded-lg border border-outline-variant bg-surface-container-lowest px-3 py-2 text-sm focus:border-primary focus:outline-none" />
      <button type="button" className={option} aria-pressed={!machine} onClick={() => choose()}>
        <span className="flex-1 font-medium">Tự động<span className="block text-xs font-normal text-on-surface-variant">Máy rảnh trong tài khoản của bạn sẽ nhận video.</span></span>
        {!machine && <Check size={16} aria-hidden="true" />}
      </button>
      {error ? <div role="alert" className="space-y-2 text-sm">
        <p className="text-pretty">Không tải được danh sách máy iGenCut.</p>
        <button type="button" className="font-medium text-primary" onClick={() => { setDevices(null); setError(false); setReload(n => n + 1); }}>Thử lại</button>
      </div> : !devices ? <p role="status" className="text-pretty text-sm">Đang tìm máy trực tuyến…</p> : <>
        {machine && !devices.some(item => item.device === machine.device) &&
          <p role="status" className="break-words text-pretty text-sm">{machine.name} đang ngoại tuyến. Hãy kết nối lại hoặc chọn máy khác.</p>}
        {matches.length ? <ul className="space-y-2">
          {matches.map(item => <li key={item.device}>
            <button type="button" className={option} aria-pressed={machine?.device === item.device} onClick={() => choose(item)}>
              <Monitor size={18} aria-hidden="true" className="shrink-0" />
              <span className="min-w-0 flex-1 break-all font-medium">{item.name}</span>
              <span className="shrink-0 text-xs text-on-surface-variant">{item.busy ? 'Đang bận' : 'Sẵn sàng'}</span>
              {machine?.device === item.device && <Check size={16} aria-hidden="true" />}
            </button>
          </li>)}
        </ul> : devices.length ? <p role="status" className="text-pretty text-sm">Không tìm thấy máy phù hợp. <button type="button" className="font-medium text-primary" onClick={() => setQuery('')}>Xóa tìm kiếm</button></p>
          : <p role="status" className="text-pretty text-sm">Chưa có máy trực tuyến. Mở ứng dụng iGenCut trên máy tính và đăng nhập cùng tài khoản ERP. Danh sách tự cập nhật sau mỗi 10 giây.</p>}
      </>}
    </ErpModal>
  </div>;
}

export function RenderForm({ rows, change, count, busy, labels }: {
  labels: string[];
  rows: VideoDraft[];
  change: (rows: VideoDraft[]) => void;
  count: number;
  busy: boolean;
}) {
  const [pairing, setPairing] = useState<{ pairingToken: string; expiresAt: number } | null>(null);
  const [pairBusy, setPairBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [pairError, setPairError] = useState('');
  const [stylePickerFor, setStylePickerFor] = useState<string | null>(null);
  const [styleSearch, setStyleSearch] = useState('');
  const [mediaPickerFor, setMediaPickerFor] = useState<string | null>(null);
  const [mediaRows, setMediaRows] = useState<RenderSourceMedia[]>([]);
  const [mediaBusy, setMediaBusy] = useState(false);
  const [mediaError, setMediaError] = useState('');
  const sourceInputs = useRef(new Map<string, HTMLInputElement>());

  useEffect(() => {
    if (!pairing) return;
    const timer = setTimeout(() => setPairing(null), Math.max(0, pairing.expiresAt - Date.now()));
    return () => clearTimeout(timer);
  }, [pairing]);

  async function pair() {
    setPairBusy(true);
    setPairError('');
    setCopied(false);
    try {
      setPairing(await api.pairDevice());
    } catch (error) {
      setPairError(error instanceof Error ? error.message : 'Không tạo được mã ghép máy.');
    } finally {
      setPairBusy(false);
    }
  }

  function patch(key: string, fields: Partial<VideoDraft>) {
    change(rows.map(row => row.key === key ? { ...row, ...fields } : row));
  }

  async function openMediaLibrary(key: string) {
    setMediaPickerFor(key);
    setMediaError('');
    setMediaBusy(true);
    try {
      setMediaRows(await api.renderSourceMediaLibrary());
    } catch {
      setMediaError('Không tải được video trong Media của bạn. Vui lòng thử lại.');
    } finally {
      setMediaBusy(false);
    }
  }

  const field = 'block w-full rounded-lg border border-outline-variant bg-surface-container-lowest p-2 text-on-surface focus:border-primary focus:outline-none';
  const terms = normalizeSearch(styleSearch).trim().split(/\s+/);
  const filteredStyles = IGENCUT_RENDER_STYLE_LIBRARY.filter(style => {
    const text = normalizeSearch([style.id, style.name, style.category, style.description, ...style.tags].join(' '));
    return terms.every(term => text.includes(term));
  });
  const mediaTarget = rows.find(row => row.key === mediaPickerFor);

  return <>
    <fieldset disabled={busy} className="block w-full min-w-0 space-y-4 text-sm text-on-surface">
      <legend className="sr-only">Thiết lập video</legend>
      {rows.map((row, i) => {
        const style = IGENCUT_RENDER_STYLE_LIBRARY.find(item => item.id === row.style);
        const showTargets = count !== 1 || row.targets.trim() !== '1';
        const usedByOther = new Map<number, number>();
        rows.forEach((other, otherIndex) => {
          if (other.key === row.key) return;
          for (const postNumber of parsePostTargets(other.targets, count)) {
            if (!usedByOther.has(postNumber)) usedByOther.set(postNumber, otherIndex);
          }
        });
        return <fieldset key={row.key} className={cn('block w-full min-w-0 space-y-4', (showTargets || rows.length > 1) && 'rounded-xl border border-outline-variant p-3')}>
          <legend className="sr-only">Video {i + 1}</legend>
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-2 font-semibold"><Film size={17} aria-hidden="true" className="text-primary" />
              {showTargets ? 'Video ' + (i + 1) : 'Video nguồn'}
            </span>
            <button type="button" className="rounded-md px-2 py-1 text-xs text-on-surface-variant hover:bg-surface-container-low focus-visible:outline-2 focus-visible:outline-primary"
              aria-label={'Bỏ video ' + (i + 1)} onClick={() => change(rows.filter(item => item.key !== row.key))}>Bỏ video</button>
          </div>
          {showTargets && <div>
            <label htmlFor={row.key + '-posts'} className="mb-1.5 block text-xs text-on-surface-variant">Bài nhận video (chọn theo STT ngày đăng)</label>
            <PostTargetDropdown
              id={row.key + '-posts'}
              count={count}
              labels={labels}
              value={row.targets}
              usedByOther={usedByOther}
              disabled={busy}
              onChange={nextValue => patch(row.key, { targets: nextValue })}
            />
          </div>}
          <div>
            {showTargets && <span className="mb-1.5 block text-xs text-on-surface-variant">Video nguồn</span>}
            <div role="group" aria-label={`Chọn nguồn video cho video ${i + 1}`} className="grid gap-2 sm:grid-cols-2">
              <label className={sourceButtonClass(Boolean(row.file))}>
                <input
                  ref={input => {
                    if (input) sourceInputs.current.set(row.key, input);
                    else sourceInputs.current.delete(row.key);
                    if (!input) return;
                    if (!row.file) {
                      if (input.files?.length) input.value = '';
                      return;
                    }
                    if (input.files?.[0] === row.file) return;
                    const transfer = new DataTransfer();
                    transfer.items.add(row.file);
                    input.files = transfer.files;
                  }}
                  className="sr-only"
                  type="file"
                  accept="video/mp4,video/quicktime,video/webm,.mp4,.mov,.webm"
                  aria-describedby={`render-source-help-${row.key}`}
                  onChange={event => {
                    const file = event.currentTarget.files?.[0];
                    if (file) patch(row.key, { file, sourceId: undefined, sourceMedia: undefined });
                  }}
                />
                <span className="flex size-10 shrink-0 items-center justify-center rounded-md bg-surface-container-low text-primary" aria-hidden="true">
                  <Upload size={18} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium text-on-surface">{row.file ? 'Video đã chọn' : 'Tải video từ thiết bị'}</span>
                  <span id={`render-source-help-${row.key}`} className="block truncate text-xs text-on-surface-variant">
                    {row.file?.name || 'MP4, MOV, WebM · Tối đa 100 MB'}
                  </span>
                </span>
              </label>
              <button
                type="button"
                aria-haspopup="dialog"
                aria-expanded={mediaPickerFor === row.key}
                aria-pressed={Boolean(row.sourceMedia)}
                onClick={() => void openMediaLibrary(row.key)}
                className={sourceButtonClass(Boolean(row.sourceMedia))}
              >
                <span className="flex size-10 shrink-0 items-center justify-center rounded-md bg-surface-container-low text-primary" aria-hidden="true">
                  <FolderOpen size={18} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium text-on-surface">Media của bạn</span>
                  <span className="block truncate text-xs text-on-surface-variant">{row.sourceMedia ? mediaTitle(row.sourceMedia) : 'Chọn video đã lưu'}</span>
                </span>
                <ArrowRight size={16} aria-hidden="true" />
              </button>
            </div>
            {row.sourceMedia && <div className="mt-2 flex min-w-0 items-center justify-between gap-2 rounded-md border border-outline-variant bg-surface-container-lowest p-2">
              <span className="flex min-w-0 items-center gap-2 text-sm text-on-surface">
                <Film size={16} className="shrink-0 text-primary" aria-hidden="true" />
                <span className="truncate">Đã chọn: {mediaTitle(row.sourceMedia)}</span>
              </span>
              <button type="button" className="shrink-0 text-primary focus-visible:outline-2 focus-visible:outline-primary" onClick={() => patch(row.key, { sourceMedia: undefined, sourceId: undefined })}>
                Bỏ chọn
              </button>
            </div>}
          </div>

          <RenderMachinePicker machine={row.machine} select={machine => patch(row.key, { machine })} />
          <div>
            <span className="mb-1.5 block text-xs text-on-surface-variant">Phong cách</span>
            <button
              type="button"
              aria-haspopup="dialog"
              aria-expanded={stylePickerFor === row.key}
              onClick={() => { setStyleSearch(''); setStylePickerFor(row.key); }}
              className="flex w-full min-w-0 items-center gap-3 rounded-lg border border-outline-variant bg-surface-container-lowest p-2 text-left text-on-surface hover:bg-surface-container-low focus-visible:border-primary focus-visible:outline-2 focus-visible:outline-primary"
            >
              {style && <img src={stylePoster(style)} alt="" className="h-14 w-12 shrink-0 rounded-md object-cover" loading="lazy" />}
              <span className="min-w-0 flex-1">
                <span className="block text-xs text-on-surface-variant">{style?.category || 'Thư viện iGenCut'}</span>
                <span className="block text-balance font-medium">{style?.name || row.style}</span>
              </span>
              <span className="shrink-0 text-xs font-medium text-primary">Thư viện <ChevronRight size={14} className="ml-1 inline" aria-hidden="true" /></span>
            </button>
          </div>

          {style?.requiresClip && <label className={sourceButtonClass(Boolean(row.clip))}>
            <Upload size={18} aria-hidden="true" className="shrink-0 text-primary" />
            <span className="min-w-0">
              <span className="block text-sm font-medium text-on-surface">
                {style.id === 'stan-style' ? 'Thêm bản quay màn hình' : style.id === 'pov-montage' ? 'Thêm cảnh quay góc nhìn thứ nhất' : 'Thêm cảnh quay minh họa'}
              </span>
              <span className="block truncate text-xs">{row.clip?.name || 'Bắt buộc · MP4, MOV, WebM · Tối đa 100 MB'}</span>
            </span>
            <input className="sr-only" type="file" accept="video/mp4,video/quicktime,video/webm" required={!row.clip}
              onChange={event => {
                const clip = event.currentTarget.files?.[0];
                if (clip) patch(row.key, { clip, clipId: undefined });
              }} />
          </label>}
          <div>
            <label className="mb-1.5 flex justify-between gap-2" htmlFor={row.key + '-notes'}>Yêu cầu dựng (không bắt buộc)
              <span aria-hidden="true" className="tabular-nums">{row.notes.length}/3000</span>
            </label>
            <textarea id={row.key + '-notes'} rows={3} placeholder="Ví dụ: Cắt khoảng lặng, thêm phụ đề và nhấn mạnh từ khóa."
              className={cn(field, 'resize-y')} maxLength={3000} value={row.notes} onChange={event => patch(row.key, { notes: event.target.value })} />
          </div>
        </fieldset>;
      })}
      {rows.length < count && <button type="button" className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-outline-variant p-3 font-medium hover:border-primary hover:bg-primary/5 focus-visible:outline-2 focus-visible:outline-primary"
        onClick={() => {
          const used = new Set(rows.flatMap(item => parsePostTargets(item.targets, count)));
          let nextPost = '';
          for (let n = 1; n <= count; n += 1) {
            if (!used.has(n)) { nextPost = String(n); break; }
          }
          change([...rows, { key: crypto.randomUUID(), targets: nextPost, notes: '', style: 'amber-talk' }]);
        }}>
        <Plus size={16} aria-hidden="true" /> Thêm video cần dựng
      </button>}
      <details className="rounded-xl bg-surface-container-low p-3">
        <summary className="group flex cursor-pointer items-center gap-2 text-sm font-medium focus-visible:outline-2 focus-visible:outline-primary">
          <Monitor size={16} aria-hidden="true" /> Ghép máy iGenCut
          <ChevronRight size={16} aria-hidden="true" className="ml-auto group-open:rotate-90" />
        </summary>
        <div className="mt-2 space-y-2 text-xs text-on-surface-variant">
          <p className="text-pretty">Đăng nhập iGenCut bằng tài khoản ERP của bạn. Nếu máy ngoại tuyến, video sẽ chờ đến khi máy kết nối.</p>
          <button type="button" className="block text-primary focus-visible:outline-2 focus-visible:outline-primary" disabled={pairBusy} onClick={() => void pair()}>
            {pairBusy ? 'Đang tạo mã ghép máy…' : 'Tạo mã ghép máy'}
          </button>
          {pairing && <label className="block">Mã ghép có hiệu lực 5 phút. Sao chép vào mục Tài khoản trên iGenCut.
            <input className={field} readOnly value={pairing.pairingToken} onFocus={event => event.currentTarget.select()} />
          </label>}
          {pairing && <button type="button" className="text-primary focus-visible:outline-2 focus-visible:outline-primary" onClick={async () => {
            try {
              await navigator.clipboard.writeText(pairing.pairingToken);
              setCopied(true);
              setPairError('');
            } catch {
              setPairError('Chọn mã ở trên và sao chép thủ công.');
            }
          }}>{copied ? 'Đã sao chép mã' : 'Sao chép mã ghép'}</button>}
          {pairError && <p role="alert" className="text-pretty">{pairError}</p>}
        </div>
      </details>
    </fieldset>

    <ErpModal
      isOpen={stylePickerFor !== null}
      native
      title="Thư viện phong cách iGenCut"
      ariaLabel="Chọn phong cách dựng video"
      maxWidth="max-w-5xl"
      className="flex flex-col overflow-hidden rounded-xl [&>div]:shrink-0"
      onClose={() => setStylePickerFor(null)}
    >
      <div className="flex items-center gap-2 rounded-lg border border-outline-variant px-3 focus-within:border-primary">
        <Search size={16} className="shrink-0 text-on-surface-variant" aria-hidden="true" />
        <input type="search" data-erp-inline-input className="min-w-0 flex-1 bg-transparent py-2 text-sm outline-none" aria-label="Tìm phong cách" placeholder="Tìm theo tên hoặc chủ đề" value={styleSearch} onChange={event => setStyleSearch(event.target.value)} />
        <span role="status" className="text-xs tabular-nums text-on-surface-variant">{filteredStyles.length} mẫu</span>
      </div>
      {filteredStyles.length ? <ul className="grid grid-cols-2 gap-3 overflow-y-auto overscroll-contain p-1 sm:grid-cols-3 lg:grid-cols-4">
        {filteredStyles.map(style => {
          const selected = rows.find(row => row.key === stylePickerFor)?.style === style.id;
          return <li key={style.id} className={cn('flex min-w-0 flex-col rounded-xl border p-1.5',
            selected ? 'border-primary bg-primary/5' : 'border-outline-variant')}>
            <div className="flex min-h-12 items-center justify-between gap-1 px-1 pb-1 text-balance text-sm font-semibold">
              {style.name}
              {selected && <Check size={16} className="shrink-0 text-primary" aria-label="Đang chọn" />}
            </div>
            <div className="relative">
            {style.imageOnly
              ? <img className="aspect-9/16 w-full rounded-lg bg-surface-container-low object-contain" src={stylePoster(style)} alt="" loading="lazy" />
              : <StylePreview style={style} />}
            <button type="button" aria-pressed={selected} aria-label={`Dùng mẫu này · ${style.name}`}
              className="sticky bottom-0 mt-2 inline-flex min-h-10 w-full items-center justify-center gap-1 rounded-lg bg-primary px-1 py-2 text-sm font-medium text-on-primary hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              onClick={() => {
                if (stylePickerFor && !selected) patch(stylePickerFor, { style: style.id, clip: undefined, clipId: undefined });
                setStylePickerFor(null);
              }}>
              Dùng mẫu này <ArrowRight size={14} aria-hidden="true" />
            </button>
            </div>
            {style.requiresClip && <span className="px-1 pt-2 text-xs font-medium">Cần video bổ sung</span>}
            <p className="px-1 py-2 text-pretty text-xs text-on-surface-variant">{style.description}</p>
          </li>;
        })}
      </ul> : <div className="rounded-lg border border-outline-variant p-5 text-center">
        <p className="text-pretty text-sm text-on-surface-variant">Không tìm thấy phong cách phù hợp.</p>
        <button type="button" className="text-sm font-medium text-primary focus-visible:outline-2 focus-visible:outline-primary" onClick={() => setStyleSearch('')}>Xóa tìm kiếm</button>
      </div>}
    </ErpModal>

    <ErpModal
      isOpen={mediaPickerFor !== null}
      native
      title="Media của bạn"
      ariaLabel="Chọn video từ Media của bạn"
      maxWidth="max-w-4xl"
      className="max-h-[calc(100dvh-1.5rem)] p-4 sm:p-5"
      onClose={() => setMediaPickerFor(null)}
    >
      <p className="text-pretty text-sm text-on-surface-variant">Chọn video đã tạo và lưu trong tài khoản của bạn.</p>
      {mediaBusy ? <p role="status" aria-live="polite" className="py-8 text-center text-sm text-on-surface-variant">Đang tải thư viện video…</p>
        : mediaError ? <div role="alert" className="space-y-2 rounded-lg border border-outline-variant p-4">
          <p className="text-pretty text-sm">{mediaError}</p>
          <button type="button" className="text-sm font-medium text-primary focus-visible:outline-2 focus-visible:outline-primary" onClick={() => mediaPickerFor && void openMediaLibrary(mediaPickerFor)}>Tải lại</button>
        </div>
          : mediaRows.length ? <ul className="grid max-h-[65dvh] list-none grid-cols-1 gap-3 overflow-y-auto p-0 sm:grid-cols-2 lg:grid-cols-3">
            {mediaRows.slice(0, 30).map(media => <li key={media._id}>
              <button
                type="button"
                onClick={() => {
                  if (mediaPickerFor) patch(mediaPickerFor, { file: undefined, sourceId: undefined, sourceMedia: media });
                  setMediaPickerFor(null);
                }}
                className="flex h-full w-full flex-col overflow-hidden rounded-lg border border-outline-variant bg-surface-container-lowest text-left text-on-surface hover:border-primary focus-visible:outline-2 focus-visible:outline-primary"
              >
                <video src={media.url} poster={media.metadata?.thumbnailUrl} className="aspect-video w-full bg-surface-container-low object-cover" muted playsInline preload="metadata" aria-hidden="true" />
                <span className="flex flex-1 flex-col gap-1 p-3">
                  <span className="line-clamp-2 font-medium">{mediaTitle(media)}</span>
                  {media.createdAt && <time className="text-xs text-on-surface-variant" dateTime={media.createdAt}>{new Intl.DateTimeFormat('vi-VN', { day: '2-digit', month: 'short', year: 'numeric' }).format(new Date(media.createdAt))}</time>}
                  <span className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-primary">Chọn video <ArrowRight size={13} aria-hidden="true" /></span>
                </span>
              </button>
            </li>)}
          </ul> : <div className="space-y-3 rounded-lg border border-outline-variant p-5 text-center">
            <FolderOpen size={24} className="mx-auto text-on-surface-variant" aria-hidden="true" />
            <p className="text-pretty text-sm text-on-surface-variant">Chưa có video trong Media của bạn. Bạn có thể tải video từ thiết bị lên.</p>
            <button type="button" className="inline-flex items-center gap-2 rounded-md bg-primary px-3 py-2 text-sm font-medium text-on-primary focus-visible:outline-2 focus-visible:outline-primary" onClick={() => {
              const targetKey = mediaPickerFor;
              setMediaPickerFor(null);
              if (targetKey) window.setTimeout(() => sourceInputs.current.get(targetKey)?.click(), 0);
            }}><Upload size={15} aria-hidden="true" /> Chọn video từ thiết bị</button>
          </div>}
      {mediaRows.length > 30 && <p className="text-xs text-on-surface-variant">Đang hiển thị 30 video gần nhất.</p>}
      {mediaTarget && <p className="sr-only" aria-live="polite">Đang chọn video nguồn cho Video {rows.findIndex(row => row.key === mediaTarget.key) + 1}.</p>}
    </ErpModal>
  </>;
}

const SlotRenders = createContext<{
  bySlot: ReadonlyMap<string, RenderVideoState>;
  preview: (id: string) => void;
} | null>(null);

function RenderedVideo({ src, posts, expanded = false }: { src: string; posts: number[]; expanded?: boolean }) {
  const [failed, setFailed] = useState(false);
  const label = 'Video đã dựng cho bài ' + posts.join(', ');
  return <div className="space-y-2 text-xs">
    {failed ? <div role="alert" className="flex flex-wrap items-center gap-2 text-pretty">
      <span>Không phát được video đã dựng.</span>
      <button type="button" onClick={() => setFailed(false)} className="font-semibold underline focus-visible:outline-2 focus-visible:outline-primary">Thử lại</button>
    </div> : <video src={src} controls playsInline preload="metadata" aria-label={label}
      onError={() => setFailed(true)}
      className={cn('mx-auto block w-full rounded-lg bg-surface-container-low object-contain', expanded ? 'max-h-[65dvh]' : 'max-h-72')} />}
    <a href={src} target="_blank" rel="noreferrer" aria-label={label + ' (mở trong tab mới)'}
      className="inline-flex items-center gap-1 font-medium text-on-surface-variant underline underline-offset-2 hover:text-on-surface focus-visible:outline-2 focus-visible:outline-primary">
      Mở video trong tab mới
    </a>
  </div>;
}

function renderStatus(row: RenderVideoState) {
  if (row.status === 'waiting') return 'Chờ máy nhận lệnh';
  if (row.status === 'running') return row.delivering ? 'Đang gửi video về ERP' : 'Đang dựng';
  if (row.status === 'done') return 'Hoàn tất';
  if (row.status === 'cancelled') return 'Đã hủy';
  return row.error || 'Dựng thất bại';
}

function machineLabel(row: RenderVideoState) {
  if (row.status === 'waiting') return row.targetDeviceName || 'Tự động chọn máy';
  return row.workerDeviceName || row.targetDeviceName || 'iGenCut';
}

export function SlotRenderProgress({ slotId }: { slotId: string }) {
  const renders = useContext(SlotRenders);
  const row = renders?.bySlot.get(slotId);
  if (!renders || !row) return null;
  if (row.status === 'done') return <button type="button" aria-haspopup="dialog"
    className="mb-1.5 inline-flex items-center gap-1.5 rounded-lg border border-primary/40 bg-primary/10 px-2 py-2 text-left text-xs font-semibold text-on-surface hover:bg-primary/20 focus-visible:outline-2 focus-visible:outline-primary"
    onClick={event => { event.stopPropagation(); renders.preview(row._id); }}>
    <Play size={15} aria-hidden="true" className="shrink-0 text-primary" />Xem video đã dựng
  </button>;
  return <div className="mb-1.5 space-y-1 rounded-lg border border-primary/40 bg-primary/10 px-2 py-1.5 text-xs text-on-surface">
    <div className="flex flex-wrap items-center justify-between gap-1 font-semibold">
      <span>{renderStatus(row)}</span>
      {row.status === 'running' && <span className="tabular-nums">{row.progress}%</span>}
    </div>
    <div className="flex items-center gap-1.5">
      <Monitor size={14} className="shrink-0 text-primary" aria-hidden="true" />
      <span className="min-w-0 break-all">{machineLabel(row)}</span>
    </div>
  </div>;
}

export function RenderProgress({ campaign, children }: { campaign?: string; children: ReactNode }) {
  const [rows, setRows] = useState<RenderVideoState[]>([]);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const previewRow = rows.find(row => row._id === previewId && row.status === 'done');
  const summary = useRef<HTMLElement>(null);
  const [online, setOnline] = useState<number | null>(null);
  const [busy, setBusy] = useState(0);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);

  useEffect(() => {
    if (!campaign) return;
    const id = campaign;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function read() {
      try {
        const result = await api.renderTasks(id);
        if (active) { setRows(result.tasks); setOnline(result.online); setBusy(result.busy || 0); setError(''); }
      } catch {
        if (active) setError('Không tải được tiến độ dựng video.');
      }
      if (active) timer = setTimeout(read, 5000);
    }
    void read();
    return () => { active = false; clearTimeout(timer); };
  }, [campaign, reload]);

  const bySlot = new Map<string, RenderVideoState>();
  for (const row of rows) {
    if (row.status !== 'running' && row.status !== 'waiting' && !(row.status === 'done' && row.result)) continue;
    row.slots?.forEach((id, index) => {
      if (!row.skippedPosts?.includes(row.posts[index])) bySlot.set(id, row);
    });
  }
  function preview(id: string) {
    summary.current?.querySelectorAll('video').forEach(video => { if (!video.paused) video.pause(); });
    setPreviewId(id);
  }
  return <SlotRenders.Provider value={{ bySlot, preview }}>
    {campaign && (online === null || rows.length > 0 || error) && <section ref={summary} aria-label="Tiến độ dựng video" className="mb-5 space-y-3 rounded-xl border border-outline-variant bg-surface-container-lowest p-3 text-xs text-on-surface sm:p-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="flex items-center gap-2 text-balance text-sm font-semibold"><Film size={16} aria-hidden="true" className="text-primary" />Edit video · iGenCut</h3>
      {online !== null && <p className="text-pretty text-on-surface-variant">{online ? `${online} máy trực tuyến · ${busy} máy đang bận` : 'Chưa có máy iGenCut trực tuyến.'}</p>}
    </div>
    {online === null && !error && <p role="status">Đang tải tiến độ dựng video…</p>}
    {error && <p role="alert" className="text-pretty text-error">{error}</p>}
    <div className={cn('grid gap-2', rows.length > 1 && 'md:grid-cols-2')}>
    {rows.map(row => <div key={row._id} className={cn('min-w-0 space-y-2 rounded-lg border p-3', row.status === 'running' ? 'border-primary/50 bg-primary/10' : 'border-outline-variant bg-surface')}>
      <div className="flex flex-wrap items-center justify-between gap-2 font-semibold">
        <span className="break-words">Bài {row.posts.join(', ')}</span>
        <span className="break-words tabular-nums">{renderStatus(row)}{row.status === 'running' && ' · ' + row.progress + '%'}</span>
      </div>
      {row.status === 'running' && <progress max={100} value={row.progress} aria-label={'Tiến độ dựng bài ' + row.posts.join(', ')} className="block h-2 w-full accent-primary" />}
      <div className="flex items-center gap-2 text-on-surface-variant">
        <Monitor size={15} className="shrink-0" aria-hidden="true" />
        <span className="min-w-0 break-all font-medium">{machineLabel(row)}</span>
      </div>
      {row.status === 'done' && row.result && <RenderedVideo key={row.result} src={row.result} posts={row.posts} />}
      {!!row.skippedPosts?.length && <span>Bài {row.skippedPosts.join(', ')} đã thay đổi hoặc bị xóa. Video dựng xong được lưu riêng.</span>}
      {row.status === 'failed' && <button type="button" className="text-primary focus-visible:outline-2 focus-visible:outline-primary" onClick={() => void api.retryRender(campaign, row._id).then(() => setReload(value => value + 1)).catch(() => setError('Không thể thử lại video.'))}>Dựng lại bài {row.posts.join(', ')}</button>}
    </div>)}
    </div>
  </section>}
  {children}
  {previewRow?.result && <ErpModal native isOpen title={'Video đã dựng · Bài ' + previewRow.posts.join(', ')}
    maxWidth="max-w-3xl" onClose={() => setPreviewId(null)}>
    <RenderedVideo key={previewRow.result} src={previewRow.result} posts={previewRow.posts} expanded />
  </ErpModal>}
  </SlotRenders.Provider>;
}
