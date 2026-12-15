import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  ArrowUpDown,
  Check,
  ChevronRight,
  Download,
  Filter,
  List,
  LoaderCircle,
  Monitor,
  Pencil,
  Play,
  Plus,
  Search,
  Smartphone,
  Trash2,
  Video,
  X,
} from "lucide-react";
import { cn } from "../../../../student-management/lib/utils";

export type HeyGenVideoDraft = {
  id: string;
  status: "draft";
  title: string;
  script: string;
  aspectRatio: "16:9" | "9:16" | "1:1";
  avatarId: string;
  voiceId: string;
  avatarModel: string;
  avatarBackground: string;
  backgroundColor: string;
  backgroundAssetId: string;
  avatarLayout: string;
  enableCaption: boolean;
  previewImage: string;
  createdAt: string;
  updatedAt: string;
};

export type HeyGenHistoryRecord = {
  id: string;
  videoId?: string;
  title?: string;
  script?: string;
  prompt?: string;
  status?: string;
  url?: string;
  captionedVideoUrl?: string;
  videoPageUrl?: string;
  thumbnailUrl?: string;
  previewImage?: string;
  createdAt?: string | number | Date;
  updatedAt?: string | number | Date;
  duration?: number;
  error?: string;
  avatarId?: string;
  voiceId?: string;
  aspectRatio?: string;
  metadata?: {
    aspectRatio?: string;
    heygenAvatarId?: string;
    heygenVoiceId?: string;
  };
  draft?: HeyGenVideoDraft;
};

function formatRelativeVietnameseTime(dateValue?: string | number | Date): string {
  if (!dateValue) return "Gần đây";
  const date = new Date(dateValue);
  if (Number.isNaN(date.getTime())) return "Gần đây";
  const diffMs = Math.max(0, Date.now() - date.getTime());
  const minutes = Math.floor(diffMs / 60_000);
  if (minutes < 1) return "Vừa xong";
  if (minutes < 60) return `${minutes} phút trước`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} giờ trước`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days} ngày trước`;
  return date.toLocaleDateString("vi-VN");
}

function getDateGroupLabel(dateValue?: string | number | Date): string {
  if (!dateValue) return "KHÁC";
  const date = new Date(dateValue);
  if (Number.isNaN(date.getTime())) return "KHÁC";
  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const itemStart = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const diffDays = Math.round((todayStart - itemStart) / 86_400_000);
  if (diffDays === 0) return "HÔM NAY";
  if (diffDays === 1) return "HÔM QUA";
  return `${date.getDate()} THÁNG ${date.getMonth() + 1}, ${date.getFullYear()}`;
}

function formatDurationBadge(seconds?: number): string {
  if (!seconds || !Number.isFinite(seconds) || seconds <= 0) return "";
  const total = Math.round(seconds);
  if (total < 60) return `${total}s`;
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

function HeyGenVideoProjectCard({
  item,
  onPreview,
  onOpenDraft,
  onEditVideo,
  onDownload,
  onDelete,
  onDeleteDraft,
}: {
  item: HeyGenHistoryRecord;
  onPreview: (item: HeyGenHistoryRecord) => void;
  onOpenDraft?: (draft: HeyGenVideoDraft) => void;
  onEditVideo?: (item: HeyGenHistoryRecord) => void;
  onDownload?: (item: HeyGenHistoryRecord) => void;
  onDelete: (videoId: string) => void;
  onDeleteDraft?: (draftId: string) => void;
}) {
  const status = String(item.status || "").toLowerCase();
  const isDraft = status === "draft" && Boolean(item.draft);
  const isCompleted = status === "completed";
  const isFailed = status === "failed" || status === "error";
  const isProcessing = !isCompleted && !isFailed && !isDraft;
  const playableUrl = item.url || item.captionedVideoUrl || item.videoPageUrl || "";
  const thumbUrl = item.thumbnailUrl || item.previewImage || "";
  const [failedThumbUrl, setFailedThumbUrl] = useState("");
  const showThumb = Boolean(thumbUrl && failedThumbUrl !== thumbUrl);
  const title = item.title?.trim() || item.script?.trim().slice(0, 60) || (isDraft ? "Video không có tiêu đề" : "Video người nói");
  const durationText = formatDurationBadge(item.duration);
  const targetId = item.videoId || item.id;

  return (
    <div className="group flex min-w-0 flex-col">
      <div className="relative aspect-[4/3] w-full overflow-hidden rounded-2xl border border-outline-variant/70 bg-surface-container-low transition-[transform,box-shadow,border-color] duration-200 ease-out hover:border-primary/60 hover:shadow-md">
        <button
          type="button"
          onClick={() => {
            if (isDraft && item.draft && onOpenDraft) {
              onOpenDraft(item.draft);
            } else {
              onPreview(item);
            }
          }}
          className="relative block size-full cursor-pointer overflow-hidden text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          {isFailed ? (
            <div className="flex size-full flex-col items-center justify-center gap-2 bg-on-surface/90 px-4 text-center text-surface">
              <span className="flex size-8 items-center justify-center rounded-full border-2 border-surface/80 text-sm font-bold">!</span>
              <p className="line-clamp-2 text-xs font-medium text-surface/90">
                {item.error || "Tạo video không thành công"}
              </p>
            </div>
          ) : showThumb ? (
            <>
              <img
                src={thumbUrl}
                alt=""
                aria-hidden="true"
                onError={() => setFailedThumbUrl(thumbUrl)}
                className="pointer-events-none absolute inset-0 size-full scale-110 object-cover opacity-35 blur-xl"
              />
              <img
                src={thumbUrl}
                alt={title}
                loading="lazy"
                onError={() => setFailedThumbUrl(thumbUrl)}
                className="relative mx-auto size-full object-contain"
              />
            </>
          ) : playableUrl ? (
            <video
              src={playableUrl}
              preload="metadata"
              playsInline
              muted
              className="size-full bg-black/90 object-contain"
            />
          ) : (
            <div className="flex size-full flex-col items-center justify-center gap-2 bg-surface-container-low text-on-surface-variant">
              {isProcessing ? (
                <>
                  <LoaderCircle aria-hidden="true" className="size-6 animate-spin text-primary motion-reduce:animate-none" />
                  <span className="text-xs font-medium">Đang xử lý...</span>
                </>
              ) : (
                <Video aria-hidden="true" className="size-8 opacity-60" />
              )}
            </div>
          )}

          {((isCompleted && playableUrl) || isDraft) && (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/0 transition-colors group-hover:bg-black/20"
            >
              <span className="flex size-10 scale-95 items-center justify-center rounded-full bg-surface-container-lowest/95 text-on-surface opacity-0 shadow-md transition-all group-hover:scale-100 group-hover:opacity-100">
                {isDraft ? (
                  <Pencil className="size-4" />
                ) : (
                  <Play className="ml-0.5 size-4 fill-current" />
                )}
              </span>
            </span>
          )}

          <div className="pointer-events-none absolute inset-x-2.5 bottom-2.5 flex items-center justify-between gap-2">
            <span className="rounded-full bg-black/65 px-2.5 py-0.5 text-[11px] font-medium text-white backdrop-blur-xs">
              Video avatar
            </span>
            {isDraft ? (
              <span className="rounded-full bg-black/65 px-2.5 py-0.5 text-[11px] font-medium text-white backdrop-blur-xs">
                Bản nháp
              </span>
            ) : isProcessing ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-black/65 px-2.5 py-0.5 text-[11px] font-medium text-white backdrop-blur-xs">
                <LoaderCircle aria-hidden="true" className="size-3 animate-spin motion-reduce:animate-none" />
                <span>Đang tạo</span>
              </span>
            ) : isFailed ? (
              <span className="rounded-full bg-error/85 px-2.5 py-0.5 text-[11px] font-medium text-white">
                Thất bại
              </span>
            ) : durationText ? (
              <span className="rounded-full bg-black/65 px-2 py-0.5 text-[11px] font-medium tabular-nums text-white backdrop-blur-xs">
                {durationText}
              </span>
            ) : null}
          </div>
        </button>

        <div className="absolute right-2.5 top-2.5 z-10 flex items-center gap-1.5 opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-within:opacity-100">
          {!isDraft && onEditVideo && (
            <button
              type="button"
              aria-label={`Chỉnh sửa ${title}`}
              title="Chỉnh sửa video này (tạo bản mới)"
              onClick={(event) => {
                event.stopPropagation();
                onEditVideo(item);
              }}
              className="group/edit relative inline-flex size-8 cursor-pointer items-center justify-center rounded-full bg-surface-container-lowest/95 text-on-surface shadow-sm ring-1 ring-black/5 transition-colors hover:bg-surface-container-lowest focus-visible:outline-2 focus-visible:outline-primary"
            >
              <Pencil aria-hidden="true" className="size-3.5" />
              <span
                role="tooltip"
                className="pointer-events-none absolute right-0 top-full mt-1.5 whitespace-nowrap rounded-lg bg-neutral-900 px-2.5 py-1 text-[11px] font-medium text-white opacity-0 shadow-md transition-opacity duration-75 group-hover/edit:opacity-100"
              >
                Chỉnh sửa video này
              </span>
            </button>
          )}
          {isCompleted && playableUrl && (
            <button
              type="button"
              aria-label={`Tải xuống ${title}`}
              title="Tải xuống"
              onClick={(event) => {
                event.stopPropagation();
                onDownload?.(item);
              }}
              className="inline-flex size-8 cursor-pointer items-center justify-center rounded-full bg-surface-container-lowest/95 text-on-surface shadow-sm ring-1 ring-black/5 hover:bg-surface-container-lowest focus-visible:outline-2 focus-visible:outline-primary"
            >
              <Download aria-hidden="true" className="size-3.5" />
            </button>
          )}
          <button
            type="button"
            aria-label={`Xóa ${title}`}
            title={isDraft ? "Xóa bản nháp" : "Xóa video"}
            onClick={(event) => {
              event.stopPropagation();
              if (isDraft && onDeleteDraft) {
                onDeleteDraft(item.id);
              } else {
                onDelete(targetId);
              }
            }}
            className="inline-flex size-8 cursor-pointer items-center justify-center rounded-full bg-surface-container-lowest/95 text-error shadow-sm ring-1 ring-black/5 hover:bg-surface-container-lowest focus-visible:outline-2 focus-visible:outline-primary"
          >
            <Trash2 aria-hidden="true" className="size-3.5" />
          </button>
        </div>
      </div>

      <div className="mt-2.5 min-w-0 px-0.5">
        <p className="truncate text-sm font-semibold text-on-surface" title={title}>
          {title}
        </p>
        <p className="mt-0.5 truncate text-xs text-on-surface-variant">
          {formatRelativeVietnameseTime(item.createdAt)} · AI Studio
        </p>
      </div>
    </div>
  );
}

export function HeyGenVideoHub({
  mode,
  history,
  drafts = [],
  isLoading,
  aspectRatio,
  onSelectAspectRatio,
  onStartNewVideo,
  onOpenAll,
  onBackToHub,
  onPreview,
  onOpenDraft,
  onEditVideo,
  onDownload,
  onDelete,
  onDeleteDraft,
}: {
  mode: "hub" | "all";
  history: HeyGenHistoryRecord[];
  drafts?: HeyGenVideoDraft[];
  isLoading?: boolean;
  aspectRatio: "16:9" | "9:16" | "1:1";
  onSelectAspectRatio: (ratio: "16:9" | "9:16" | "1:1") => void;
  onStartNewVideo: () => void;
  onOpenAll: () => void;
  onBackToHub: () => void;
  onPreview: (item: HeyGenHistoryRecord) => void;
  onOpenDraft?: (draft: HeyGenVideoDraft) => void;
  onEditVideo?: (item: HeyGenHistoryRecord) => void;
  onDownload?: (item: HeyGenHistoryRecord) => void;
  onDelete: (videoId: string) => void;
  onDeleteDraft?: (draftId: string) => void;
}) {
  const [searchQuery, setSearchQuery] = useState("");
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [statusFilter, setStatusFilter] = useState<"all" | "completed" | "draft" | "processing" | "failed">("all");
  const [viewMode, setViewMode] = useState<"grouped" | "grid" | "list">("grouped");
  const [sortBy, setSortBy] = useState<"updatedAt" | "createdAt">("updatedAt");
  const [sortOrder, setSortOrder] = useState<"desc" | "asc">("desc");
  const [openMenu, setOpenMenu] = useState<"filter" | "view" | "sort" | null>(null);
  const toolbarRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const isPortrait = aspectRatio === "9:16";

  useEffect(() => {
    if (!openMenu) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (toolbarRef.current && !toolbarRef.current.contains(event.target as Node)) {
        setOpenMenu(null);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpenMenu(null);
      }
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [openMenu]);

  useEffect(() => {
    if (isSearchOpen) {
      searchInputRef.current?.focus();
    }
  }, [isSearchOpen]);

  const combinedItems = useMemo<HeyGenHistoryRecord[]>(() => {
    const draftItems: HeyGenHistoryRecord[] = drafts.map((draft) => ({
      id: draft.id,
      title: draft.title || "Video không có tiêu đề",
      script: draft.script,
      status: "draft",
      previewImage: draft.previewImage,
      createdAt: draft.createdAt || draft.updatedAt,
      updatedAt: draft.updatedAt || draft.createdAt,
      draft,
    }));
    const merged = [...draftItems, ...history];
    return merged.sort((a, b) => {
      const aVal = sortBy === "createdAt" ? a.createdAt : (a.updatedAt || a.createdAt);
      const bVal = sortBy === "createdAt" ? b.createdAt : (b.updatedAt || b.createdAt);
      const ta = aVal ? new Date(aVal).getTime() : 0;
      const tb = bVal ? new Date(bVal).getTime() : 0;
      return sortOrder === "asc" ? ta - tb : tb - ta;
    });
  }, [drafts, history, sortBy, sortOrder]);

  const filteredHistory = useMemo(() => {
    const q = searchQuery.trim().toLocaleLowerCase("vi");
    return combinedItems.filter((item) => {
      if (statusFilter !== "all") {
        const status = String(item.status || "").toLowerCase();
        const isDraft = status === "draft" || Boolean(item.draft);
        const isCompleted = status === "completed";
        const isFailed = status === "failed" || status === "error";
        const isProcessing = !isDraft && !isCompleted && !isFailed;
        if (statusFilter === "draft" && !isDraft) return false;
        if (statusFilter === "completed" && !isCompleted) return false;
        if (statusFilter === "failed" && !isFailed) return false;
        if (statusFilter === "processing" && !isProcessing) return false;
      }
      if (!q) return true;
      const text = `${item.title || ""} ${item.script || ""}`.toLocaleLowerCase("vi");
      return text.includes(q);
    });
  }, [combinedItems, searchQuery, statusFilter]);

  const groupedByDate = useMemo(() => {
    const groups: Array<{ label: string; items: HeyGenHistoryRecord[] }> = [];
    const byLabel = new Map<string, HeyGenHistoryRecord[]>();
    for (const item of filteredHistory) {
      const dateValue = sortBy === "createdAt" ? item.createdAt : (item.updatedAt || item.createdAt);
      const label = getDateGroupLabel(dateValue);
      const list = byLabel.get(label);
      if (list) {
        list.push(item);
      } else {
        const next = [item];
        byLabel.set(label, next);
        groups.push({ label, items: next });
      }
    }
    return groups;
  }, [filteredHistory, sortBy]);

  if (mode === "all") {
    const filterOptions: Array<{ value: typeof statusFilter; label: string }> = [
      { value: "all", label: "Tất cả" },
      { value: "completed", label: "Hoàn thành" },
      { value: "draft", label: "Bản nháp" },
      { value: "processing", label: "Đang tạo" },
      { value: "failed", label: "Thất bại" },
    ];
    const viewOptions: Array<{ value: typeof viewMode; label: string }> = [
      { value: "grouped", label: "Chế độ xem theo ngày" },
      { value: "grid", label: "Chế độ xem lưới" },
      { value: "list", label: "Chế độ danh sách" },
    ];

    const renderListRow = (item: HeyGenHistoryRecord) => {
      const targetId = String(item.videoId || item.id || "");
      const status = String(item.status || "").toLowerCase();
      const isDraft = status === "draft" || Boolean(item.draft);
      const isCompleted = status === "completed";
      const isFailed = status === "failed" || status === "error";
      const isProcessing = !isDraft && !isCompleted && !isFailed;
      const playableUrl = item.url || item.captionedVideoUrl || item.videoPageUrl || "";
      const thumbUrl = item.thumbnailUrl || item.previewImage || "";
      const title = String(item.title || item.prompt || item.script || "Video người nói").trim();
      const statusLabel = isDraft
        ? "Bản nháp"
        : isProcessing
          ? "Đang tạo"
          : isFailed
            ? "Thất bại"
            : "Hoàn thành";

      return (
        <div
          key={item.id || item.videoId}
          className="flex items-center justify-between gap-3 rounded-xl border border-outline-variant bg-surface-container-lowest p-2.5 transition-colors hover:bg-surface-container-low/60"
        >
          <button
            type="button"
            onClick={() => {
              if (isDraft && item.draft && onOpenDraft) {
                onOpenDraft(item.draft);
              } else {
                onPreview(item);
              }
            }}
            className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 text-left focus-visible:outline-2 focus-visible:outline-primary"
          >
            <div className="relative h-12 w-16 shrink-0 overflow-hidden rounded-lg bg-surface-container-low">
              {thumbUrl ? (
                <img src={thumbUrl} alt={title} className="size-full object-cover" />
              ) : (
                <div className="flex size-full items-center justify-center text-on-surface-variant">
                  {isProcessing ? (
                    <LoaderCircle aria-hidden="true" className="size-4 animate-spin text-primary motion-reduce:animate-none" />
                  ) : (
                    <Video aria-hidden="true" className="size-4 opacity-60" />
                  )}
                </div>
              )}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-on-surface">{title}</p>
              <div className="mt-0.5 flex items-center gap-2 text-xs text-on-surface-variant">
                <span>{formatRelativeVietnameseTime(item.updatedAt || item.createdAt)}</span>
                <span>·</span>
                <span>{statusLabel}</span>
              </div>
            </div>
          </button>

          <div className="flex shrink-0 items-center gap-1.5">
            {!isDraft && onEditVideo && (
              <button
                type="button"
                aria-label={`Chỉnh sửa ${title}`}
                title="Chỉnh sửa video này"
                onClick={() => onEditVideo(item)}
                className="inline-flex size-8 cursor-pointer items-center justify-center rounded-full border border-outline-variant bg-surface-container-lowest text-on-surface transition-colors hover:bg-surface-container-low focus-visible:outline-2 focus-visible:outline-primary"
              >
                <Pencil aria-hidden="true" className="size-3.5" />
              </button>
            )}
            {isCompleted && playableUrl && (
              <button
                type="button"
                aria-label={`Tải xuống ${title}`}
                title="Tải xuống"
                onClick={() => onDownload?.(item)}
                className="inline-flex size-8 cursor-pointer items-center justify-center rounded-full border border-outline-variant bg-surface-container-lowest text-on-surface transition-colors hover:bg-surface-container-low focus-visible:outline-2 focus-visible:outline-primary"
              >
                <Download aria-hidden="true" className="size-3.5" />
              </button>
            )}
            <button
              type="button"
              aria-label={`Xóa ${title}`}
              title={isDraft ? "Xóa bản nháp" : "Xóa video"}
              onClick={() => {
                if (isDraft && onDeleteDraft) {
                  onDeleteDraft(item.id);
                } else {
                  onDelete(targetId);
                }
              }}
              className="inline-flex size-8 cursor-pointer items-center justify-center rounded-full border border-outline-variant bg-surface-container-lowest text-error transition-colors hover:bg-surface-container-low focus-visible:outline-2 focus-visible:outline-primary"
            >
              <Trash2 aria-hidden="true" className="size-3.5" />
            </button>
          </div>
        </div>
      );
    };

    return (
      <div className="space-y-5 py-2">
        <div ref={toolbarRef} className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            aria-label="Quay lại"
            title="Quay lại"
            onClick={onBackToHub}
            className="inline-flex size-9 cursor-pointer items-center justify-center rounded-full border border-outline-variant bg-surface-container-lowest text-on-surface transition-colors hover:bg-surface-container-low focus-visible:outline-2 focus-visible:outline-primary"
          >
            <ArrowLeft aria-hidden="true" className="size-4" />
          </button>

          <div className="flex flex-wrap items-center justify-end gap-2">
            {isSearchOpen && (
              <div className="relative flex items-center">
                <Search aria-hidden="true" className="pointer-events-none absolute left-3 size-4 text-on-surface-variant" />
                <input
                  ref={searchInputRef}
                  type="search"
                  aria-label="Tìm kiếm video"
                  placeholder="Tìm kiếm video..."
                  value={searchQuery}
                  onChange={(event) => setSearchQuery(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Escape") {
                      setSearchQuery("");
                      setIsSearchOpen(false);
                    }
                  }}
                  className="h-9 w-52 rounded-full border border-outline-variant bg-surface-container-lowest pl-9 pr-8 text-xs text-on-surface placeholder:text-on-surface-variant focus:border-primary focus:outline-none"
                />
                <button
                  type="button"
                  aria-label="Đóng tìm kiếm"
                  onClick={() => {
                    setSearchQuery("");
                    setIsSearchOpen(false);
                  }}
                  className="absolute right-2 inline-flex size-5 cursor-pointer items-center justify-center rounded-full text-on-surface-variant hover:text-on-surface focus-visible:outline-2 focus-visible:outline-primary"
                >
                  <X aria-hidden="true" className="size-3.5" />
                </button>
              </div>
            )}

            <button
              type="button"
              aria-label="Tìm kiếm video"
              aria-expanded={isSearchOpen}
              title="Tìm kiếm"
              onClick={() => setIsSearchOpen((prev) => !prev)}
              className={cn(
                "inline-flex size-9 cursor-pointer items-center justify-center rounded-full border transition-colors focus-visible:outline-2 focus-visible:outline-primary",
                isSearchOpen || searchQuery
                  ? "border-primary bg-primary/10 text-primary"
                  : "border-outline-variant bg-surface-container-lowest text-on-surface hover:bg-surface-container-low",
              )}
            >
              <Search aria-hidden="true" className="size-4" />
            </button>

            <div className="relative">
              <button
                type="button"
                aria-label="Lọc video"
                aria-haspopup="menu"
                aria-expanded={openMenu === "filter"}
                title="Bộ lọc"
                onClick={() => setOpenMenu((prev) => (prev === "filter" ? null : "filter"))}
                className={cn(
                  "inline-flex size-9 cursor-pointer items-center justify-center rounded-full border transition-colors focus-visible:outline-2 focus-visible:outline-primary",
                  openMenu === "filter" || statusFilter !== "all"
                    ? "border-primary bg-primary/10 text-primary"
                    : "border-outline-variant bg-surface-container-lowest text-on-surface hover:bg-surface-container-low",
                )}
              >
                <Filter aria-hidden="true" className="size-4" />
              </button>

              {openMenu === "filter" && (
                <div
                  role="menu"
                  aria-label="Bộ lọc trạng thái"
                  className="absolute right-0 top-full z-20 mt-2 w-48 rounded-xl border border-outline-variant bg-surface-container-lowest p-1.5 shadow-lg"
                >
                  {filterOptions.map((opt) => {
                    const active = statusFilter === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        role="menuitemradio"
                        aria-checked={active}
                        onClick={() => {
                          setStatusFilter(opt.value);
                          setOpenMenu(null);
                        }}
                        className={cn(
                          "flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs transition-colors focus-visible:outline-2 focus-visible:outline-primary",
                          active ? "bg-primary/10 text-primary" : "text-on-surface hover:bg-surface-container-low",
                        )}
                      >
                        <span
                          aria-hidden="true"
                          className={cn(
                            "flex size-4 shrink-0 items-center justify-center rounded-full border",
                            active ? "border-primary bg-primary text-on-primary" : "border-outline-variant",
                          )}
                        >
                          {active && <Check className="size-2.5 stroke-[2.5]" />}
                        </span>
                        <span className="truncate">{opt.label}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="relative">
              <button
                type="button"
                aria-label="Chế độ xem"
                aria-haspopup="menu"
                aria-expanded={openMenu === "view"}
                title="Chế độ xem"
                onClick={() => setOpenMenu((prev) => (prev === "view" ? null : "view"))}
                className={cn(
                  "inline-flex size-9 cursor-pointer items-center justify-center rounded-full border transition-colors focus-visible:outline-2 focus-visible:outline-primary",
                  openMenu === "view"
                    ? "border-primary bg-primary/10 text-primary"
                    : "border-outline-variant bg-surface-container-lowest text-on-surface hover:bg-surface-container-low",
                )}
              >
                <List aria-hidden="true" className="size-4" />
              </button>

              {openMenu === "view" && (
                <div
                  role="menu"
                  aria-label="Chọn chế độ xem"
                  className="absolute right-0 top-full z-20 mt-2 w-52 rounded-xl border border-outline-variant bg-surface-container-lowest p-1.5 shadow-lg"
                >
                  {viewOptions.map((opt) => {
                    const active = viewMode === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        role="menuitemradio"
                        aria-checked={active}
                        onClick={() => {
                          setViewMode(opt.value);
                          setOpenMenu(null);
                        }}
                        className={cn(
                          "flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs transition-colors focus-visible:outline-2 focus-visible:outline-primary",
                          active ? "bg-primary/10 text-primary" : "text-on-surface hover:bg-surface-container-low",
                        )}
                      >
                        <span
                          aria-hidden="true"
                          className={cn(
                            "flex size-4 shrink-0 items-center justify-center rounded-full border",
                            active ? "border-primary bg-primary text-on-primary" : "border-outline-variant",
                          )}
                        >
                          {active && <Check className="size-2.5 stroke-[2.5]" />}
                        </span>
                        <span className="truncate">{opt.label}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="relative">
              <button
                type="button"
                aria-label="Sắp xếp"
                aria-haspopup="menu"
                aria-expanded={openMenu === "sort"}
                title="Sắp xếp"
                onClick={() => setOpenMenu((prev) => (prev === "sort" ? null : "sort"))}
                className={cn(
                  "inline-flex size-9 cursor-pointer items-center justify-center rounded-full border transition-colors focus-visible:outline-2 focus-visible:outline-primary",
                  openMenu === "sort"
                    ? "border-primary bg-primary/10 text-primary"
                    : "border-outline-variant bg-surface-container-lowest text-on-surface hover:bg-surface-container-low",
                )}
              >
                <ArrowUpDown aria-hidden="true" className="size-4" />
              </button>

              {openMenu === "sort" && (
                <div
                  role="menu"
                  aria-label="Sắp xếp video"
                  className="absolute right-0 top-full z-20 mt-2 w-56 rounded-xl border border-outline-variant bg-surface-container-lowest p-1.5 shadow-lg"
                >
                  {(
                    [
                      { value: "updatedAt", label: "Theo lần chỉnh sửa gần nhất" },
                      { value: "createdAt", label: "Theo ngày tạo" },
                    ] as const
                  ).map((opt) => {
                    const active = sortBy === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        role="menuitemradio"
                        aria-checked={active}
                        onClick={() => {
                          setSortBy(opt.value);
                          setOpenMenu(null);
                        }}
                        className={cn(
                          "flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs transition-colors focus-visible:outline-2 focus-visible:outline-primary",
                          active ? "bg-primary/10 text-primary" : "text-on-surface hover:bg-surface-container-low",
                        )}
                      >
                        <span
                          aria-hidden="true"
                          className={cn(
                            "flex size-4 shrink-0 items-center justify-center rounded-full border",
                            active ? "border-primary bg-primary text-on-primary" : "border-outline-variant",
                          )}
                        >
                          {active && <Check className="size-2.5 stroke-[2.5]" />}
                        </span>
                        <span className="truncate">{opt.label}</span>
                      </button>
                    );
                  })}

                  <div className="my-1 border-t border-outline-variant" />

                  {(
                    [
                      { value: "desc", label: "Giảm dần", Icon: ArrowDown },
                      { value: "asc", label: "Tăng dần", Icon: ArrowUp },
                    ] as const
                  ).map((opt) => {
                    const active = sortOrder === opt.value;
                    const DirectionIcon = opt.Icon;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        role="menuitemradio"
                        aria-checked={active}
                        onClick={() => {
                          setSortOrder(opt.value);
                          setOpenMenu(null);
                        }}
                        className={cn(
                          "flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition-colors focus-visible:outline-2 focus-visible:outline-primary",
                          active ? "bg-primary/10 text-primary" : "text-on-surface hover:bg-surface-container-low",
                        )}
                      >
                        <span className="flex items-center gap-2.5">
                          <span
                            aria-hidden="true"
                            className={cn(
                              "flex size-4 shrink-0 items-center justify-center rounded-full border",
                              active ? "border-primary bg-primary text-on-primary" : "border-outline-variant",
                            )}
                          >
                            {active && <Check className="size-2.5 stroke-[2.5]" />}
                          </span>
                          <span>{opt.label}</span>
                        </span>
                        <DirectionIcon aria-hidden="true" className="size-3.5 opacity-70" />
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>

        {isLoading && history.length === 0 ? (
          <div className="flex items-center justify-center gap-2 py-16 text-sm text-on-surface-variant">
            <LoaderCircle aria-hidden="true" className="size-4 animate-spin text-primary motion-reduce:animate-none" />
            <span>Đang tải danh sách video...</span>
          </div>
        ) : filteredHistory.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-outline-variant bg-surface-container-low/40 py-16 text-center">
            <Video aria-hidden="true" className="size-8 text-on-surface-variant/60" />
            <p className="text-sm font-medium text-on-surface-variant">
              {searchQuery || statusFilter !== "all" ? "Không tìm thấy video phù hợp." : "Chưa có video nào được tạo."}
            </p>
            <button
              type="button"
              onClick={onStartNewVideo}
              className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-full bg-on-surface px-4 text-xs font-semibold text-surface hover:opacity-90"
            >
              <Plus aria-hidden="true" className="size-4" />
              <span>Tạo video đầu tiên</span>
            </button>
          </div>
        ) : viewMode === "list" ? (
          <div className="space-y-2.5">{filteredHistory.map(renderListRow)}</div>
        ) : viewMode === "grid" ? (
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {filteredHistory.map((item) => (
              <HeyGenVideoProjectCard
                key={item.id || item.videoId}
                item={item}
                onPreview={onPreview}
                onOpenDraft={onOpenDraft}
                onEditVideo={onEditVideo}
                onDownload={onDownload}
                onDelete={onDelete}
                onDeleteDraft={onDeleteDraft}
              />
            ))}
          </div>
        ) : (
          <div className="space-y-7">
            {groupedByDate.map((group) => (
              <section key={group.label} className="space-y-3.5">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-on-surface-variant">
                  {group.label}
                </h3>
                <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
                  {group.items.map((item) => (
                    <HeyGenVideoProjectCard
                      key={item.id || item.videoId}
                      item={item}
                      onPreview={onPreview}
                      onOpenDraft={onOpenDraft}
                      onEditVideo={onEditVideo}
                      onDownload={onDownload}
                      onDelete={onDelete}
                      onDeleteDraft={onDeleteDraft}
                    />
                  ))}
                </div>
              </section>
            ))}
          </div>
        )}
      </div>
    );
  }

  const recentVideos = combinedItems.slice(0, 3);

  return (
    <div className="space-y-4 py-2">
      <div className="flex items-center justify-end">
        <button
          type="button"
          onClick={onOpenAll}
          className="inline-flex cursor-pointer items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold text-on-surface transition-colors hover:bg-surface-container-low focus-visible:outline-2 focus-visible:outline-primary"
        >
          <span>Xem tất cả</span>
          <ChevronRight aria-hidden="true" className="size-3.5" />
        </button>
      </div>

      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
        {/* Card 1: Video mới */}
        <div className="flex min-w-0 flex-col">
          <div className="group relative aspect-[4/3] w-full rounded-2xl border-2 border-dashed border-outline-variant bg-surface-container-low/45 transition-colors hover:border-primary hover:bg-surface-container-low/75">
            <div className="absolute left-3 top-3 z-10 inline-flex items-center gap-0.5 rounded-full border border-outline-variant/80 bg-surface-container-lowest p-0.5 shadow-2xs">
              <button
                type="button"
                aria-label="Bắt đầu ở ngang (16:9)"
                aria-pressed={!isPortrait}
                onClick={(event) => {
                  event.stopPropagation();
                  onSelectAspectRatio("16:9");
                }}
                className={cn(
                  "inline-flex size-7 cursor-pointer items-center justify-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-primary",
                  !isPortrait ? "bg-surface-container-low text-on-surface shadow-2xs" : "text-on-surface-variant hover:text-on-surface",
                )}
              >
                <Monitor aria-hidden="true" className="size-3.5" />
              </button>
              <button
                type="button"
                aria-label="Bắt đầu ở dọc (9:16)"
                aria-pressed={isPortrait}
                onClick={(event) => {
                  event.stopPropagation();
                  onSelectAspectRatio("9:16");
                }}
                className={cn(
                  "inline-flex size-7 cursor-pointer items-center justify-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-primary",
                  isPortrait ? "bg-surface-container-low text-on-surface shadow-2xs" : "text-on-surface-variant hover:text-on-surface",
                )}
              >
                <Smartphone aria-hidden="true" className="size-3.5" />
              </button>
            </div>

            <button
              type="button"
              aria-label="Tạo video mới"
              onClick={onStartNewVideo}
              className="flex size-full cursor-pointer items-center justify-center rounded-[inherit] text-on-surface-variant transition-colors group-hover:text-on-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              <Plus aria-hidden="true" className="size-7 stroke-[1.75]" />
            </button>
          </div>
          <div className="mt-2.5 px-0.5">
            <p className="text-sm font-semibold text-on-surface">Video mới</p>
            <p className="mt-0.5 text-xs text-on-surface-variant">
              {isPortrait ? "Bắt đầu ở dọc" : "Bắt đầu ở ngang"}
            </p>
          </div>
        </div>

        {/* Cards 2..4: 3 most recent videos */}
        {recentVideos.map((item) => (
          <HeyGenVideoProjectCard
            key={item.id || item.videoId}
            item={item}
            onPreview={onPreview}
            onOpenDraft={onOpenDraft}
            onEditVideo={onEditVideo}
            onDownload={onDownload}
            onDelete={onDelete}
            onDeleteDraft={onDeleteDraft}
          />
        ))}
      </div>
    </div>
  );
}
