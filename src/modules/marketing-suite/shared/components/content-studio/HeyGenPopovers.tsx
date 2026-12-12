/* eslint-disable @typescript-eslint/no-unused-vars, react-hooks/exhaustive-deps */
import React from "react";
import { AudioLines, Check, CreditCard, ExternalLink, LoaderCircle, Play, UserRound, X } from "lucide-react";
import type { HeyGenLibraryItem } from "../../api/heygen";
import { cn } from "../../../../student-management/lib/utils";
import { HEYGEN_THEME } from "./heygenTheme";

export type ElevenLabsAudioRecord = {
  _id: string;
  url: string;
  prompt?: string;
  createdAt?: string;
  metadata?: {
    title?: string;
    voiceName?: string;
    duration?: number;
  };
};

export function ModelSelectionPopover({
  title,
  items,
  selectedValue,
  onClose,
  onSelect,
}: {
  title: string;
  items: Array<{ id: string; description: string; icon: string }>;
  selectedValue: string;
  onClose: () => void;
  onSelect: (value: string) => void;
}) {
  return (
    <div role="dialog" aria-modal="true" aria-label={title} className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs">
      <div className={`w-full max-w-[380px] rounded-2xl border ${HEYGEN_THEME.border} ${HEYGEN_THEME.surface} p-4 shadow-xl`}>
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 className="text-balance text-sm font-semibold text-on-surface">{title}</h2>
          <button type="button" aria-label="Đóng" onClick={onClose} className="flex size-8 items-center justify-center rounded-lg text-on-surface-variant transition-colors hover:bg-surface-container-low hover:text-on-surface cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>
        <div className="space-y-2">
          {items.map((item) => {
            const isSelected = item.id === selectedValue;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelect(item.id)}
                className={`flex w-full items-center gap-3 rounded-xl border px-3 py-3 text-left transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                  isSelected
                    ? `${HEYGEN_THEME.accentBorder} ${HEYGEN_THEME.accentBg} text-on-surface`
                    : `${HEYGEN_THEME.border} ${HEYGEN_THEME.surface} text-on-surface-variant hover:bg-surface-container-low`
                }`}
              >
                <div className={`flex size-9 shrink-0 items-center justify-center rounded-lg text-xs font-semibold ${isSelected ? "bg-primary text-on-primary" : "bg-surface-container text-on-surface"}`}>
                  {item.icon}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-on-surface">{item.id}</p>
                  <p className="text-pretty text-xs leading-5 text-on-surface-variant">{item.description}</p>
                </div>
                {isSelected ? <Check className="size-4 shrink-0 text-primary" aria-hidden="true" /> : null}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export function PickerPopover({
  title,
  items,
  selectedId,
  onClose,
  onSelect,
  emptyLabel,
  onSetupAvatar,
  isSettingUpAvatar = false,
}: {
  title: string;
  items: HeyGenLibraryItem[];
  selectedId: string;
  onClose: () => void;
  onSelect: (item: HeyGenLibraryItem) => void;
  emptyLabel: string;
  onSetupAvatar?: () => void;
  isSettingUpAvatar?: boolean;
}) {
  const PAGE_SIZE = 12;
  const isAvatarMode = title.toLowerCase().includes("avatar");

  const [selectedFolder, setSelectedFolder] = React.useState<string>('');
  const [visibleCount, setVisibleCount] = React.useState(PAGE_SIZE);
  const sentinelRef = React.useRef<HTMLDivElement>(null);
  const gridScrollRef = React.useRef<HTMLDivElement>(null);

  // Group avatars by a pseudo‑folder (using avatar name as folder identifier)
  const avatarsByFolder = React.useMemo(() => {
    const map: Record<string, HeyGenLibraryItem[]> = {};
    const sourceItems = isAvatarMode ? items.filter(item => item.isCustom) : items;
    sourceItems.forEach(item => {
      const folder = item.name || item.id;
      if (!map[folder]) map[folder] = [];
      map[folder].push(item);
    });
    return map;
  }, [items, isAvatarMode]);

  const folderNames = React.useMemo(() => Object.keys(avatarsByFolder), [avatarsByFolder]);

  // Initialize selectedFolder to first folder when data changes
  React.useEffect(() => {
    if (folderNames.length > 0 && !folderNames.includes(selectedFolder)) {
      setSelectedFolder(folderNames[0]);
    }
  }, [folderNames]);

  // Reset visible count & scroll to top when folder changes
  React.useEffect(() => {
    setVisibleCount(PAGE_SIZE);
    if (gridScrollRef.current) gridScrollRef.current.scrollTop = 0;
  }, [selectedFolder]);

  const filteredItems = React.useMemo(() => {
    return selectedFolder ? avatarsByFolder[selectedFolder] || [] : [];
  }, [avatarsByFolder, selectedFolder]);

  const visibleItems = filteredItems.slice(0, visibleCount);
  const hasMore = visibleCount < filteredItems.length;

  // IntersectionObserver – load next batch when sentinel enters viewport
  React.useEffect(() => {
    if (!hasMore) return;
    const sentinel = sentinelRef.current;
    if (!sentinel) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting) {
          setVisibleCount(prev => Math.min(prev + PAGE_SIZE, filteredItems.length));
        }
      },
      { threshold: 0.1 }
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [hasMore, filteredItems.length]);

  // UI render – split into two columns: folder list (left) and avatar grid (right)
  return (
    <div role="dialog" aria-modal="true" aria-label={title} className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs">
      <div
        className={`flex w-full max-w-[min(92vw,840px)] flex-col overflow-hidden rounded-2xl border ${HEYGEN_THEME.border} ${HEYGEN_THEME.surface} shadow-xl`}
        style={{ maxHeight: "min(90vh, 660px)" }}
      >
        {/* ── Header ── */}
        <div className={`flex shrink-0 items-center justify-between gap-3 border-b ${HEYGEN_THEME.border} px-5 py-3.5`}>
          <div className="flex items-center gap-3">
            <div className="flex size-9 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <UserRound className="size-4" aria-hidden="true" />
            </div>
            <div>
              <p className="text-sm font-semibold text-on-surface">{title}</p>
              <div className="mt-0.5 flex items-center gap-1.5">
                <span className={`text-[11px] tabular-nums ${HEYGEN_THEME.textMuted}`}>
                  {isAvatarMode
                    ? `${folderNames.length} nhóm · ${items.filter(i => i.isCustom).length} avatar`
                    : `${items.length} mục`}
                </span>
                {selectedFolder && (
                  <>
                    <span className="text-[11px] text-on-surface-variant/60">›</span>
                    <span className="max-w-[160px] truncate text-[11px] font-medium text-primary">
                      {selectedFolder}
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>
          <button
            type="button"
            aria-label="Đóng"
            onClick={onClose}
            className="flex size-8 items-center justify-center rounded-lg border border-outline-variant bg-surface-container-lowest text-on-surface-variant transition-colors hover:bg-surface-container-low hover:text-on-surface cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>

        {/* ── Body ── */}
        <div className="flex flex-1 overflow-hidden">

          {/* ── Sidebar ── */}
          <div className={`w-52 shrink-0 overflow-y-auto border-r ${HEYGEN_THEME.border} bg-surface-container-low/60 px-2 py-3`}>
            <p className="mb-2 px-2 text-xs font-semibold text-on-surface-variant">
              Nhóm avatar
            </p>
            <ul className="space-y-1">
              {folderNames.map(name => {
                const isActive = name === selectedFolder;
                const folderItems = avatarsByFolder[name] ?? [];
                const count = folderItems.length;
                const thumb = (folderItems[0] as { thumbnail?: string; avatarUrl?: string; previewImage?: string })?.thumbnail || (folderItems[0] as { thumbnail?: string; avatarUrl?: string; previewImage?: string })?.avatarUrl || folderItems[0]?.previewImage || '';
                return (
                  <li key={name}>
                    <button
                      type="button"
                      onClick={() => setSelectedFolder(name)}
                      className={`group relative flex w-full items-center gap-2.5 overflow-hidden rounded-xl px-2 py-2 text-left transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                        isActive
                          ? "bg-surface-container-lowest shadow-xs ring-1 ring-outline-variant"
                          : "hover:bg-surface-container-lowest/70"
                      }`}
                    >
                      {/* Active left accent bar */}
                      {isActive && (
                        <span className="absolute bottom-2 left-0 top-2 w-[3px] rounded-r-full bg-primary" />
                      )}
                      {/* Folder thumbnail */}
                      <div className="ml-1 size-9 shrink-0 overflow-hidden rounded-lg bg-surface-container">
                        {thumb ? (
                          <img src={thumb} alt={name} loading="lazy" decoding="async" className="size-full object-cover" />
                        ) : (
                          <div className="flex size-full items-center justify-center bg-surface-container">
                            <UserRound className="size-4 text-on-surface-variant" aria-hidden="true" />
                          </div>
                        )}
                      </div>
                      {/* Folder info */}
                      <div className="min-w-0 flex-1">
                        <p className={`truncate text-xs font-semibold leading-tight ${isActive ? "text-on-surface" : "text-on-surface-variant group-hover:text-on-surface"}`}>
                          {name}
                        </p>
                        <p className="mt-0.5 text-[10px] tabular-nums text-on-surface-variant">{count} avatar</p>
                      </div>
                      {/* Count pill */}
                      {isActive && (
                        <span className="shrink-0 rounded-full bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-primary">
                          {count}
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>

          {/* ── Avatar grid ── */}
          <div ref={gridScrollRef} className="flex-1 overflow-y-auto p-4">
            {filteredItems.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-outline-variant bg-surface-container-low/60 py-10">
                <div className="flex size-12 items-center justify-center rounded-full bg-surface-container">
                  <UserRound className="size-5 text-on-surface-variant" aria-hidden="true" />
                </div>
                <p className="text-sm text-on-surface-variant">{emptyLabel || "Không có avatar nào trong nhóm này."}</p>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-3 gap-3 sm:grid-cols-4">
                  {visibleItems.map(item => {
                    const isSelected = item.id === selectedId;
                    const consentStatus = String(item.consentStatus || "").toLowerCase();
                    const consentLabel = !item.requiresConsent
                      ? ""
                      : consentStatus === "accepted"
                        ? "Đã xác nhận"
                        : consentStatus === "pending"
                          ? "Chờ xác nhận"
                          : consentStatus === "submitted" || consentStatus === "in_review"
                            ? "Đang xác minh"
                          : "Cần xác nhận";
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => onSelect(item)}
                        className={`group relative overflow-hidden rounded-xl text-left transition-all duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                          isSelected
                            ? "ring-2 ring-primary ring-offset-2 ring-offset-surface shadow-sm"
                            : "ring-1 ring-outline-variant hover:ring-outline hover:shadow-sm"
                        }`}
                      >
                        {/* Thumbnail with gradient name overlay */}
                        <div className="relative aspect-[2/3] w-full overflow-hidden bg-surface-container-low">
                          <img
                            src={(item as { thumbnail?: string; avatarUrl?: string; previewImage?: string }).thumbnail || (item as { thumbnail?: string; avatarUrl?: string; previewImage?: string }).avatarUrl || item.previewImage || ''}
                            alt={item.name}
                            loading="lazy"
                            decoding="async"
                            className="size-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
                          />
                          {/* Bottom scrim + name */}
                          <div className="absolute inset-x-0 bottom-0 bg-black/60 px-2 py-1.5 backdrop-blur-[2px]">
                            <p className="truncate text-[11px] font-medium leading-tight text-white">
                              {item.name}
                            </p>
                          </div>
                          {/* Selected overlay */}
                          {isSelected && (
                            <div className="absolute inset-0 flex items-start justify-end bg-primary/10 p-2">
                              <span className="flex size-6 items-center justify-center rounded-full bg-primary text-on-primary shadow-sm">
                                <Check className="size-3.5" aria-hidden="true" />
                              </span>
                            </div>
                          )}
                          {consentLabel ? (
                            <span className={cn(
                              "absolute left-2 top-2 z-10 rounded-full border px-2 py-1 text-xs font-semibold",
                              consentStatus === "accepted"
                                ? "border-primary/30 bg-primary/90 text-on-primary"
                                : "border-error/30 bg-error-container text-on-error-container",
                            )}>
                              {consentLabel}
                            </span>
                          ) : null}
                        </div>
                      </button>
                    );
                  })}
                </div>

                {/* ── Infinite scroll sentinel + progress ── */}
                {hasMore ? (
                  <div ref={sentinelRef} className="mt-5 flex flex-col items-center gap-2 pb-2">
                    <div className="h-[3px] w-full max-w-[180px] overflow-hidden rounded-full bg-surface-container">
                      <div
                        className="h-full rounded-full bg-primary transition-all duration-300"
                        style={{ width: `${Math.round((visibleCount / filteredItems.length) * 100)}%` }}
                      />
                    </div>
                    <div className="flex items-center gap-1.5">
                      <LoaderCircle className="size-3.5 animate-spin text-on-surface-variant motion-reduce:animate-none" aria-hidden="true" />
                      <span className="text-[11px] tabular-nums text-on-surface-variant">
                        {visibleCount} / {filteredItems.length} avatar
                      </span>
                    </div>
                  </div>
                ) : filteredItems.length > PAGE_SIZE ? (
                  <div className="mt-5 flex items-center justify-center gap-1.5 pb-2">
                    <span className="h-px flex-1 bg-outline-variant" />
                    <p className="px-2 text-[11px] tabular-nums text-on-surface-variant">Đã hiển thị tất cả {filteredItems.length} avatar</p>
                    <span className="h-px flex-1 bg-outline-variant" />
                  </div>
                ) : null}
              </>
            )}
          </div>
        </div>
        {isAvatarMode && onSetupAvatar && (
          <div className="flex flex-col gap-3 border-t border-outline-variant bg-surface-container-lowest p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 items-start gap-2">
              <CreditCard className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
              <div className="min-w-0">
                <p className="text-sm font-semibold text-on-surface">Setup avatar riêng · $60</p>
                <p className="text-xs tabular-nums text-on-surface-variant">1.620.000 ₫ · tỷ giá cố định 27.000 ₫/USD</p>
              </div>
            </div>
            <button
              type="button"
              aria-haspopup="dialog"
              aria-busy={isSettingUpAvatar}
              disabled={isSettingUpAvatar}
              onClick={onSetupAvatar}
              className="inline-flex min-h-10 w-full shrink-0 items-center justify-center gap-2 rounded-full bg-primary px-4 py-2 text-sm font-semibold text-on-primary hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-wait disabled:opacity-60 sm:w-auto"
            >
              {isSettingUpAvatar ? <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <CreditCard className="size-4" aria-hidden="true" />}
              {isSettingUpAvatar ? "Đang tạo đơn…" : "Nạp tiền để setup"}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

export function AudioHistoryPopover({
  title,
  items,
  selectedId,
  isLoading,
  onRefresh,
  onClose,
  onSelect,
}: {
  title: string;
  items: ElevenLabsAudioRecord[];
  selectedId: string;
  isLoading: boolean;
  onRefresh: () => void;
  onClose: () => void;
  onSelect: (item: ElevenLabsAudioRecord) => void;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-sm">
      <div className={`w-full max-w-[min(92vw,760px)] rounded-[28px] border ${HEYGEN_THEME.border} ${HEYGEN_THEME.surface} p-4 shadow-2xl`}>
        <div className="mb-3 flex items-center justify-between gap-3 px-1">
          <div>
            <p className="text-sm font-semibold text-slate-900">{title}</p>
            <p className={`text-xs ${HEYGEN_THEME.textMuted}`}>Nguồn này được lấy từ lịch sử tạo giọng nói của ElevenLabs</p>
          </div>
          <div className="flex items-center gap-2">
            <button hidden type="button" onClick={onRefresh} className={`inline-flex h-8 items-center rounded-full border ${HEYGEN_THEME.border} ${HEYGEN_THEME.surfaceMuted} px-3 text-xs font-semibold text-slate-600 transition hover:text-slate-900`}>Làm mới</button>
            <button type="button" onClick={onClose} className={`flex h-8 w-8 items-center justify-center rounded-full border ${HEYGEN_THEME.border} ${HEYGEN_THEME.surfaceMuted} text-slate-500 transition hover:text-slate-900`}>
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
        {isLoading ? (
          <div className={`flex min-h-[220px] items-center justify-center rounded-2xl border border-dashed ${HEYGEN_THEME.border} ${HEYGEN_THEME.surfaceMuted} text-sm ${HEYGEN_THEME.textMuted}`}>
            <LoaderCircle className="mr-2 h-4 w-4 animate-spin" />
            Đang tải audio...
          </div>
        ) : items.length === 0 ? (
          <div className={`rounded-2xl border border-dashed ${HEYGEN_THEME.border} ${HEYGEN_THEME.surfaceMuted} px-4 py-6 text-center text-sm ${HEYGEN_THEME.textMuted}`}>Chưa có audio ElevenLabs trong lịch sử.</div>
        ) : (
          <div className="grid max-h-[70vh] grid-cols-1 gap-3 overflow-y-auto pr-1">
            {items.map((item) => {
              const isSelected = item._id === selectedId;
              return (
                <button
                  key={item._id}
                  type="button"
                  onClick={() => onSelect(item)}
                  className={`rounded-[18px] border p-3 text-left transition ${
                    isSelected ? `${HEYGEN_THEME.accentBorder} ${HEYGEN_THEME.accentBg}` : `${HEYGEN_THEME.border} ${HEYGEN_THEME.surfaceMuted} hover:bg-slate-50`
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 flex-1 items-center gap-3">
                      <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-cyan-50 text-cyan-600">
                        <AudioLines className="h-4 w-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-slate-900">{item.metadata?.title || item.metadata?.voiceName || "Audio ElevenLabs"}</p>
                        <p className={`line-clamp-2 text-xs ${HEYGEN_THEME.textMuted}`}>{item.prompt || "Không có mô tả"}</p>
                        <p className="mt-2 text-[11px] text-slate-400">{item.createdAt ? new Date(item.createdAt).toLocaleString("vi-VN") : "Mới tạo"}</p>
                      </div>
                    </div>
                    {isSelected ? <span className="flex h-6 w-6 items-center justify-center rounded-full bg-cyan-600 text-white"><Check className="h-3.5 w-3.5" /></span> : null}
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <a href={item.url} target="_blank" rel="noreferrer" onClick={(event) => event.stopPropagation()} className={`inline-flex h-8 items-center gap-1.5 rounded-full border ${HEYGEN_THEME.border} bg-white px-3 text-xs font-semibold text-slate-600 transition hover:text-slate-900`}>
                      <Play className="h-3.5 w-3.5" />
                      Nghe
                    </a>
                    <a href={item.url} target="_blank" rel="noreferrer" onClick={(event) => event.stopPropagation()} className={`inline-flex h-8 items-center gap-1.5 rounded-full border ${HEYGEN_THEME.border} bg-white px-3 text-xs font-semibold text-slate-600 transition hover:text-slate-900`}>
                      <ExternalLink className="h-3.5 w-3.5" />
                      Mở file
                    </a>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
