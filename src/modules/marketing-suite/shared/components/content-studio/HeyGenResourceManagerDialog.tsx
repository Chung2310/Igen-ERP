import { useEffect, useRef, useState, type FormEvent } from "react";
import { AlertCircle, ArrowLeft, ArrowLeftRight, ArrowRight, AudioLines, Check, ChevronLeft, ChevronRight, CloudUpload, Copy, ExternalLink, Heart, History, Image, Layers, LayoutGrid, List, LoaderCircle, Mic, Pause, Play, Plus, RectangleHorizontal, RectangleVertical, RefreshCw, Search, ShieldCheck, Shirt, Sparkles, Square, SquarePen, Star, Trash2, Upload, UserPlus, UserRound, Video, Volume2, WandSparkles, X } from "lucide-react";
import { ErpModal } from "../../../../../components/common/ErpModal";
import { ConfirmDialog } from "../../../../../components/common/ConfirmDialog";
import { StyledSelect } from "../../../../../components/common/StyledSelect";
import { cn } from "../../../../student-management/lib/utils";
import { HeyGenConsentQrCode } from "./HeyGenConsentQrCode";
import { localizeHeyGenConsentMessage } from "./heygenConsentMessages";
import {
  heygenApi,
  type HeyGenAssetKind,
  type HeyGenLibraryItem,
  type HeyGenAvatarGroup,
  type HeyGenCompanyAsset,
  type HeyGenVoiceStatus,
} from "../../api/heygen";

type ManagerTab = "avatar" | "voice" | "scene";
type VoiceSubTab = "avatar" | "account" | "public";
const managerTabs: Array<{ value: ManagerTab; label: string; icon: typeof Image }> = [
  { value: "avatar", label: "Diện mạo", icon: Image },
  { value: "voice", label: "Giọng nói", icon: AudioLines },
  { value: "scene", label: "Khung cảnh", icon: Layers },
];
type CreatedConsent = { url: string; expiresAt: string };
type PendingConsentRequest = { groupId: string; avatarName: string; idempotencyKey: string };

const fieldClass = "h-10 w-full rounded-md border border-outline-variant bg-surface-container-lowest px-3 text-sm text-on-surface focus:border-primary focus:outline-none";
const buttonClass = "inline-flex min-h-10 items-center justify-center gap-2 rounded-md border border-outline-variant bg-surface-container-lowest px-3 text-sm font-medium text-on-surface hover:bg-surface-container-low focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-60";
const primaryButtonClass = "inline-flex min-h-10 items-center justify-center gap-2 rounded-md bg-primary px-4 text-sm font-semibold text-on-primary hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60";
const FAVORITE_LOOKS_STORAGE_KEY = "heygen_favorite_look_ids";
const FAVORITE_AVATAR_GROUPS_STORAGE_KEY = "heygen_favorite_avatar_group_ids";
const DEFAULT_LOOKS_STORAGE_KEY = "heygen_default_look_by_group";
const LOOK_STUDIO_HISTORY_STORAGE_KEY = "heygen_look_studio_history_v1";

function loadLookStudioHistoryForGroup(groupId: string): LookStudioVersion[] {
  if (!groupId) return [];
  try {
    const raw = window.localStorage.getItem(LOOK_STUDIO_HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    const list = parsed?.[groupId];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function saveLookStudioHistoryForGroup(groupId: string, versions: LookStudioVersion[]) {
  if (!groupId) return;
  try {
    const raw = window.localStorage.getItem(LOOK_STUDIO_HISTORY_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    const safeMap = parsed && typeof parsed === "object" ? parsed : {};
    const persistable = versions
      .filter((item) => item.status === "ready" && Boolean(item.previewImage))
      .slice(0, 12)
      .map((item) => ({
        ...item,
        // Avoid bloating localStorage with large inline base64 images once saved or if > 200KB
        previewImage:
          item.previewImage.startsWith("data:") && item.previewImage.length > 200_000
            ? ""
            : item.previewImage,
      }))
      .filter((item) => Boolean(item.previewImage));
    safeMap[groupId] = persistable;
    window.localStorage.setItem(LOOK_STUDIO_HISTORY_STORAGE_KEY, JSON.stringify(safeMap));
  } catch {
    // Ignore storage quota or private mode errors
  }
}

function loadFavoriteAvatarGroupIds(): string[] {
  try {
    const raw = window.localStorage.getItem(FAVORITE_AVATAR_GROUPS_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : [];
  } catch {
    return [];
  }
}

function saveFavoriteAvatarGroupIds(ids: string[]) {
  try {
    window.localStorage.setItem(FAVORITE_AVATAR_GROUPS_STORAGE_KEY, JSON.stringify(ids));
  } catch {
    // Ignore storage quota or private mode errors
  }
}

type LookCardItem = { id: string; name: string; previewImage: string; isVideo: boolean; isAiGenerated?: boolean };
type LookStudioVersion = {
  key: string;
  batchId?: string;
  lookId: string;
  prompt: string;
  status: "generating" | "ready" | "error";
  progress: number;
  previewImage: string;
  name: string;
  saved: boolean;
  errorMessage?: string;
};

const LOOK_PHOTO_PRESETS = [
  { id: "original", label: "Gốc", filter: "none" },
  { id: "fresh", label: "Tươi mới", filter: "brightness(1.06) contrast(1.04) saturate(1.16)" },
  { id: "retouch", label: "Chỉnh sửa", filter: "brightness(1.05) contrast(0.96) saturate(1.06)" },
  { id: "studio", label: "Studio", filter: "brightness(1.04) contrast(1.14) saturate(1.08)" },
  { id: "brighten", label: "Làm sáng", filter: "brightness(1.15) contrast(1.02) saturate(1.04)" },
] as const;

function loadFavoriteLookIds(): string[] {
  try {
    const raw = typeof window !== "undefined" ? window.localStorage.getItem(FAVORITE_LOOKS_STORAGE_KEY) : null;
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === "string") : [];
  } catch {
    return [];
  }
}

function loadDefaultLookByGroup(): Record<string, string> {
  try {
    const raw = typeof window !== "undefined" ? window.localStorage.getItem(DEFAULT_LOOKS_STORAGE_KEY) : null;
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, string> : {};
  } catch {
    return {};
  }
}

async function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Không thể đọc tệp ảnh."));
    reader.readAsDataURL(file);
  });
}

async function renderFilteredLookImageFile(sourceBlob: Blob, filter: string, fileName: string): Promise<File> {
  const objectUrl = URL.createObjectURL(sourceBlob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new window.Image();
      element.onload = () => resolve(element);
      element.onerror = () => reject(new Error("Không thể đọc ảnh diện mạo."));
      element.src = objectUrl;
    });
    const canvas = document.createElement("canvas");
    canvas.width = img.naturalWidth || img.width || 1024;
    canvas.height = img.naturalHeight || img.height || 1024;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Trình duyệt không hỗ trợ chỉnh sửa ảnh.");
    ctx.filter = filter;
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const outBlob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.92));
    if (!outBlob) throw new Error("Không thể xuất ảnh sau khi chỉnh sửa.");
    return new File([outBlob], fileName, { type: "image/jpeg" });
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function makeIdempotencyKey() {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `erp-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function formatBytes(bytes: number) {
  if (!bytes) return "";
  return bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function getGroupId(group: any) {
  return String(group?.id || group?.avatar_group_id || group?.group_id || "");
}

function getAvatarId(avatar: any) {
  return String(avatar?.id || avatar?.avatar_id || avatar?.avatarId || "");
}

function normalizeConsentStatus(value: unknown) {
  const status = String(value || "").toLowerCase().replace(/[\s-]+/g, "_");
  if (["approved", "verified", "granted"].includes(status)) return "accepted";
  if (["declined", "denied"].includes(status)) return "rejected";
  return status || "not_submitted";
}

function isConsentUnderReview(group?: HeyGenAvatarGroup) {
  if (!group) return false;
  const consentStatus = normalizeConsentStatus(group.consentStatus);
  if (["accepted", "rejected"].includes(consentStatus)) return false;
  const groupStatus = String(group.status || "").toLowerCase().replace(/[\s-]+/g, "_");
  return ["submitted", "processing", "in_review", "under_review", "reviewing", "verifying", "pending_review"].includes(consentStatus)
    || (consentStatus === "pending" && ["processing", "in_review", "under_review", "reviewing", "verifying"].includes(groupStatus))
    || ["in_review", "under_review", "reviewing", "verifying", "pending_review"].includes(groupStatus);
}

function canCreateAvatarConsent(group?: HeyGenAvatarGroup) {
  if (!group) return false;
  const consentStatus = normalizeConsentStatus(group.consentStatus);
  if (consentStatus === "accepted" || isConsentUnderReview(group)) return false;
  return consentStatus === "pending" || consentStatus === "rejected"
    || String(group.status || "").toLowerCase().replace(/[\s-]+/g, "_") === "pending_consent";
}

function getAvatarConsentFeedback(group?: HeyGenAvatarGroup) {
  if (!group) return "";
  if (isConsentUnderReview(group)) {
    return `HeyGen đã nhận video xác nhận cho avatar “${group.name}” và đang xác minh. ERP sẽ tự cập nhật trạng thái mỗi 30 giây.`;
  }
  const consentStatus = normalizeConsentStatus(group.consentStatus);
  if (consentStatus === "rejected") {
    return "HeyGen chưa chấp nhận video xác nhận. Hãy tạo link mới để người trong video xác thực lại.";
  }
  if (consentStatus === "pending" || String(group.status || "").toLowerCase().replace(/[\s-]+/g, "_") === "pending_consent") {
    return "Avatar này cần người trong video gửi video xác nhận consent qua link hoặc mã QR.";
  }
  return "";
}

function getAvatarConsentErrorMessage(error: unknown) {
  const message = error instanceof Error ? error.message : "Không thể tạo link consent.";
  if (/please follow the consent script and read it clearly|consent validation failed/i.test(message)) {
    return "Video xác nhận chưa được chấp nhận. Vui lòng xác thực lại bằng cách đọc đúng nguyên văn kịch bản, rõ tiếng và giữ khuôn mặt ổn định trong khung hình.";
  }
  if (/avatar group does not contain|does not contain one/i.test(message)) {
    return "Nhóm này chưa có digital twin. Hãy tạo digital twin từ video trong đúng nhóm trước; nếu nhóm chỉ có ảnh hoặc prompt thì bỏ qua consent.";
  }
  return localizeHeyGenConsentMessage(message);
}

function isActiveVoiceState(state: string) {
  return ["active", "ready", "completed", "complete", "success"].includes(state.toLowerCase());
}

function isFailedVoiceState(state: string) {
  return ["failed", "error", "canceled"].includes(state.toLowerCase());
}

function SelectedImagePreviews({ files, label }: { files: File[]; label: string }) {
  const [previews, setPreviews] = useState<Array<{ file: File; url: string }>>([]);

  useEffect(() => {
    const nextPreviews = files.map((file) => ({ file, url: URL.createObjectURL(file) }));
    setPreviews(nextPreviews);
    return () => nextPreviews.forEach(({ url }) => URL.revokeObjectURL(url));
  }, [files]);

  if (files.length === 0) return null;

  return (
    <ul aria-label={label} className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4">
      {previews.map(({ file, url }, index) => (
        <li key={`${file.name}-${file.lastModified}-${index}`} className="min-w-0 rounded-md border border-outline-variant bg-surface-container-lowest p-1.5">
          <img src={url} alt={`Xem trước ${file.name}`} className="aspect-square w-full rounded object-cover" />
          <span className="mt-1 block truncate text-xs text-on-surface-variant" title={file.name}>{file.name}</span>
        </li>
      ))}
    </ul>
  );
}

function HeyGenVoiceWaveformArt({ active = false, muted = false }: { active?: boolean; muted?: boolean }) {
  const bars = [14, 24, 18, 36, 52, 28, 44, 22, 34, 16];
  return (
    <div
      aria-hidden="true"
      className={cn(
        "relative flex size-full items-center justify-center overflow-hidden rounded-3xl",
        muted
          ? "bg-[linear-gradient(135deg,#cbd5e1_0%,#94a3b8_55%,#818cf8_100%)] opacity-85"
          : "bg-[linear-gradient(135deg,#2dd4ff_0%,#4cb8ff_48%,#7b84ff_100%)]",
      )}
    >
      <div className="pointer-events-none absolute -left-6 -top-6 size-28 rounded-full bg-white/25 blur-xl" />
      <div className="pointer-events-none absolute -bottom-8 -right-6 size-32 rounded-full bg-indigo-500/25 blur-xl" />
      <svg viewBox="0 0 120 68" className="relative h-14 w-28 text-white drop-shadow-xs">
        {bars.map((height, index) => {
          const x = 8 + index * 11;
          const y = (68 - height) / 2;
          return (
            <rect
              key={index}
              x={x}
              y={y}
              width="5"
              height={height}
              rx="2.5"
              fill="currentColor"
              className={cn(active && "animate-pulse motion-reduce:animate-none")}
              style={active ? { animationDelay: `${index * 90}ms` } : undefined}
            />
          );
        })}
      </svg>
    </div>
  );
}

function HeyGenSceneBackdropIllustration() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 320 240"
      preserveAspectRatio="xMidYMid slice"
      className="pointer-events-none absolute inset-0 size-full"
    >
      <defs>
        <linearGradient id="heygen-scene-sky" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#38d9ff" stopOpacity="0.28" />
          <stop offset="52%" stopColor="#60a5fa" stopOpacity="0.2" />
          <stop offset="100%" stopColor="#818cf8" stopOpacity="0.28" />
        </linearGradient>
        <linearGradient id="heygen-scene-hill-a" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#0ea5e9" stopOpacity="0.22" />
          <stop offset="100%" stopColor="#6366f1" stopOpacity="0.26" />
        </linearGradient>
        <linearGradient id="heygen-scene-hill-b" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.18" />
          <stop offset="100%" stopColor="#a5b4fc" stopOpacity="0.24" />
        </linearGradient>
      </defs>
      <rect width="320" height="240" fill="url(#heygen-scene-sky)" />
      <circle cx="242" cy="64" r="28" fill="#ffffff" fillOpacity="0.55" />
      <circle cx="242" cy="64" r="16" fill="#38d9ff" fillOpacity="0.32" />
      <path d="M0 176 Q76 118 156 164 T320 150 L320 240 L0 240 Z" fill="url(#heygen-scene-hill-b)" />
      <path d="M0 198 Q112 146 210 186 T320 178 L320 240 L0 240 Z" fill="url(#heygen-scene-hill-a)" />
      <rect x="26" y="24" width="268" height="192" rx="18" fill="none" stroke="#ffffff" strokeOpacity="0.45" strokeWidth="1.5" strokeDasharray="5 5" />
    </svg>
  );
}

function HeyGenMoreDotsIcon({ className }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor" className={className}>
      <circle cx="6.5" cy="12" r="1.5" />
      <circle cx="12" cy="12" r="1.5" />
      <circle cx="17.5" cy="12" r="1.5" />
    </svg>
  );
}

function HeyGenEditPhotoIcon({ className }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <path d="M5 13.2V16h2.8l6.7-8.1a1.2 1.2 0 0 0-.15-1.68l-1.15-.95a1.2 1.2 0 0 0-1.68.15L5 13.2Z" />
      <path d="M16.5 11.5h3" />
      <path d="M13.5 15.5h6" />
      <path d="M5 19.5h14.5" />
    </svg>
  );
}

function HeyGenCreateVideoIcon({ className }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <path d="M8.5 18.6 7.4 19.2C6.45 19.75 5.5 19.06 5.5 17.98V6.02c0-1.08.95-1.77 1.9-1.22l10.2 5.98c.92.54.92 1.9 0 2.44l-1.15.67" />
      <path d="M14.2 14v6" />
      <path d="M11.2 17h6" />
    </svg>
  );
}

function HeyGenVerifiedBadgeIcon({ className }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className={className}>
      <path
        d="M12 2.2 14.3 3.7l2.75-.25 1.15 2.5 2.5 1.15-.25 2.75L22 12l-1.55 2.15.25 2.75-2.5 1.15-1.15 2.5-2.75-.25L12 21.8l-2.3-1.5-2.75.25-1.15-2.5-2.5-1.15.25-2.75L2 12l1.55-2.15-.25-2.75 2.5-1.15 1.15-2.5 2.75.25L12 2.2Z"
        fill="currentColor"
      />
      <path
        d="M8.5 12.2 10.9 14.6 15.8 9.6"
        stroke="#ffffff"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function HeyGenOutfitSparklesIcon({ className }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <path d="M9 5.5 10.6 10.4 15.5 12 10.6 13.6 9 18.5 7.4 13.6 2.5 12 7.4 10.4 9 5.5Z" />
      <path d="M18.5 3.8v4.4" />
      <path d="M16.3 6h4.4" />
      <path d="M17.5 15.8v4.4" />
      <path d="M15.3 18h4.4" />
    </svg>
  );
}

function HeyGenFaceRetouchIcon({ className }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <path d="M4 8V6a2 2 0 0 1 2-2h2" />
      <path d="M16 4h2a2 2 0 0 1 2 2v2" />
      <path d="M20 16v2a2 2 0 0 1-2 2h-2" />
      <path d="M8 20H6a2 2 0 0 1-2-2v-2" />
      <path d="M9.2 10.2h.01" />
      <path d="M14.8 10.2h.01" />
      <path d="M9.5 14.5c.8.9 1.6 1.3 2.5 1.3s1.7-.4 2.5-1.3" />
    </svg>
  );
}

export function HeyGenResourceManagerDialog({
  avatars = [],
  voices = [],
  personalVoices = [],
  embedded = false,
  hideGalleryTitle = false,
  onClose,
  onOpenConsentManager,
  onUseInVideo,
  onScenesChanged,
  onAvatarGroupsChanged,
}: {
  avatars?: HeyGenLibraryItem[];
  voices?: HeyGenLibraryItem[];
  personalVoices?: HeyGenLibraryItem[];
  embedded?: boolean;
  hideGalleryTitle?: boolean;
  onClose: () => void;
  onOpenConsentManager?: () => void;
  onUseInVideo?: (avatarId: string) => void;
  onScenesChanged: (assets: HeyGenCompanyAsset[]) => void;
  onAvatarGroupsChanged?: (groups: HeyGenAvatarGroup[]) => void;
}) {
  const [page, setPage] = useState<"gallery" | "create" | "detail">("gallery");
  const [query, setQuery] = useState("");
  const [list, setList] = useState(false);
  const [looks, setLooks] = useState<HeyGenLibraryItem[] | null>(null);
  const [openLookMenuKey, setOpenLookMenuKey] = useState<string | null>(null);
  const [openGroupMenuId, setOpenGroupMenuId] = useState<string | null>(null);
  const [pendingGroupDelete, setPendingGroupDelete] = useState<HeyGenAvatarGroup | null>(null);
  const [editingGroup, setEditingGroup] = useState<HeyGenAvatarGroup | null>(null);
  const [editingGroupName, setEditingGroupName] = useState("");
  const [editingGroupMainLookId, setEditingGroupMainLookId] = useState("");
  const [editingGroupStep, setEditingGroupStep] = useState<"details" | "pick-look">("details");
  const [newLookModalStep, setNewLookModalStep] = useState<"choose" | "upload">("choose");
  const [newLookUploadPreviews, setNewLookUploadPreviews] = useState<Array<{ file: File; url: string }>>([]);
  const [copyToast, setCopyToast] = useState("");
  const copyToastTimerRef = useRef<number | null>(null);
  const [favoriteLookIds, setFavoriteLookIds] = useState<string[]>(() => loadFavoriteLookIds());
  const [favoriteGroupIds, setFavoriteGroupIds] = useState<string[]>(() => loadFavoriteAvatarGroupIds());
  const [defaultLookByGroup, setDefaultLookByGroup] = useState<Record<string, string>>(() => loadDefaultLookByGroup());
  const [previewLookIndex, setPreviewLookIndex] = useState<number | null>(null);
  const [isEditingPreviewLook, setIsEditingPreviewLook] = useState(false);
  const [selectedEditPresetId, setSelectedEditPresetId] = useState<string>("original");
  const [isPreviewMenuOpen, setIsPreviewMenuOpen] = useState(false);
  const [pendingLookDelete, setPendingLookDelete] = useState<LookCardItem | null>(null);
  const [moveLookTarget, setMoveLookTarget] = useState<LookCardItem | null>(null);
  const [isCreatingMoveGroup, setIsCreatingMoveGroup] = useState(false);
  const [moveNewAvatarName, setMoveNewAvatarName] = useState("");
  const [isLookStudioOpen, setIsLookStudioOpen] = useState(false);
  const [isUseInVideoModalOpen, setIsUseInVideoModalOpen] = useState(false);
  const [lookStudioRefLook, setLookStudioRefLook] = useState<LookCardItem | null>(null);
  const [lookStudioCustomRefFile, setLookStudioCustomRefFile] = useState<File | null>(null);
  const [lookStudioCustomRefUrl, setLookStudioCustomRefUrl] = useState("");
  const [isLookStudioRefPickerOpen, setIsLookStudioRefPickerOpen] = useState(false);
  const [lookStudioPrompt, setLookStudioPrompt] = useState("");
  const [lookStudioOrientation, setLookStudioOrientation] = useState<"landscape" | "portrait">("portrait");
  const [lookStudioUploadPopover, setLookStudioUploadPopover] = useState<"outfit" | "background" | null>(null);
  const [lookStudioOutfitFile, setLookStudioOutfitFile] = useState<File | null>(null);
  const [lookStudioOutfitUrl, setLookStudioOutfitUrl] = useState("");
  const [lookStudioBgFile, setLookStudioBgFile] = useState<File | null>(null);
  const [lookStudioBgUrl, setLookStudioBgUrl] = useState("");
  const [lookStudioView, setLookStudioView] = useState<"form" | "result" | "pick-ref">("form");
  const [lookStudioReturnToResult, setLookStudioReturnToResult] = useState(false);
  const [lookStudioTransitionDir, setLookStudioTransitionDir] = useState<"forward" | "back">("forward");
  const [lookStudioRefFilter, setLookStudioRefFilter] = useState<"all" | "uploaded" | "ai">("all");
  const [pendingRefLook, setPendingRefLook] = useState<LookCardItem | null>(null);
  const [pendingCustomRefFile, setPendingCustomRefFile] = useState<File | null>(null);
  const [pendingCustomRefUrl, setPendingCustomRefUrl] = useState("");
  const [lookStudioVersions, setLookStudioVersions] = useState<LookStudioVersion[]>([]);
  const [savingLookCards, setSavingLookCards] = useState<Array<{ key: string; groupId: string; progress: number }>>([]);
  const [activeLookStudioVersionKey, setActiveLookStudioVersionKey] = useState<string>("");
  const lookStudioUrlsRef = useRef<{ ref: string; outfit: string; bg: string }>({ ref: "", outfit: "", bg: "" });

  const clearLookStudioUrls = () => {
    for (const key of ["ref", "outfit", "bg"] as const) {
      if (lookStudioUrlsRef.current[key]) {
        URL.revokeObjectURL(lookStudioUrlsRef.current[key]);
        lookStudioUrlsRef.current[key] = "";
      }
    }
    setLookStudioCustomRefFile(null);
    setLookStudioCustomRefUrl("");
    setLookStudioOutfitFile(null);
    setLookStudioOutfitUrl("");
    setLookStudioBgFile(null);
    setLookStudioBgUrl("");
  };

  useEffect(() => () => {
    for (const key of ["ref", "outfit", "bg"] as const) {
      if (lookStudioUrlsRef.current[key]) URL.revokeObjectURL(lookStudioUrlsRef.current[key]);
    }
  }, []);

  const setLookStudioFile = (slot: "ref" | "outfit" | "background", file: File | null) => {
    const key = slot === "background" ? "bg" : slot;
    if (lookStudioUrlsRef.current[key]) {
      URL.revokeObjectURL(lookStudioUrlsRef.current[key]);
      lookStudioUrlsRef.current[key] = "";
    }
    const nextUrl = file ? URL.createObjectURL(file) : "";
    lookStudioUrlsRef.current[key] = nextUrl;
    if (slot === "ref") {
      setLookStudioCustomRefFile(file);
      setLookStudioCustomRefUrl(nextUrl);
      setIsLookStudioRefPickerOpen(false);
    } else if (slot === "outfit") {
      setLookStudioOutfitFile(file);
      setLookStudioOutfitUrl(nextUrl);
      setLookStudioUploadPopover(null);
    } else {
      setLookStudioBgFile(file);
      setLookStudioBgUrl(nextUrl);
      setLookStudioUploadPopover(null);
    }
  };

  const showToast = (message: string) => {
    setCopyToast(message);
    if (copyToastTimerRef.current !== null) window.clearTimeout(copyToastTimerRef.current);
    copyToastTimerRef.current = window.setTimeout(() => {
      setCopyToast("");
      copyToastTimerRef.current = null;
    }, 2500);
  };

  useEffect(() => () => {
    if (copyToastTimerRef.current !== null) window.clearTimeout(copyToastTimerRef.current);
  }, []);
  useEffect(() => {
    if (!openLookMenuKey && !isPreviewMenuOpen) return;
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest("[data-heygen-look-menu]")) return;
      setOpenLookMenuKey(null);
      setIsPreviewMenuOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpenLookMenuKey(null);
        setIsPreviewMenuOpen(false);
      }
    };
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [openLookMenuKey, isPreviewMenuOpen]);
  const copyLookId = async (lookId: string) => {
    setOpenLookMenuKey(null);
    setIsPreviewMenuOpen(false);
    if (!lookId) return;
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(lookId);
        showToast("Đã sao chép ID giao diện avatar");
      }
    } catch {
      setError("Không thể sao chép ID giao diện avatar.");
    }
  };
  const handleCopyLookPrompt = async (look: LookCardItem) => {
    setOpenLookMenuKey(null);
    setIsPreviewMenuOpen(false);
    if (!look.id) {
      showToast("Diện mạo này không có lời nhắc hình ảnh gốc");
      return;
    }
    try {
      const prompt = await heygenApi.getAvatarLookPrompt(look.id);
      if (!prompt) {
        showToast("Diện mạo này không có lời nhắc hình ảnh gốc");
        return;
      }
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(prompt);
        showToast("Đã sao chép lời nhắc hình ảnh");
      }
    } catch {
      showToast("Không thể lấy lời nhắc hình ảnh của diện mạo này");
    }
  };
  const handleSetDefaultLook = (look: LookCardItem) => {
    setOpenLookMenuKey(null);
    setIsPreviewMenuOpen(false);
    if (!avatarGroupId || !look.id) return;
    setDefaultLookByGroup((current) => {
      const next = { ...current, [avatarGroupId]: look.id };
      try {
        if (typeof window !== "undefined") {
          window.localStorage.setItem(DEFAULT_LOOKS_STORAGE_KEY, JSON.stringify(next));
        }
      } catch {
        // Ignore storage errors
      }
      return next;
    });
    showToast("Đã đặt làm diện mạo mặc định");
  };
  const handleUseLookInVideo = (look: LookCardItem) => {
    setOpenLookMenuKey(null);
    setIsPreviewMenuOpen(false);
    setPreviewLookIndex(null);
    const resolvedLookId = activeAvatarList.some((item) => item.id === look.id)
      ? look.id
      : (activeAvatarList.find((item) => item.groupId === avatarGroupId)?.id ?? look.id);
    if (onUseInVideo && resolvedLookId) {
      onUseInVideo(resolvedLookId);
    }
  };
  const openLookPreviewModal = (index: number, startInEditMode = false) => {
    setOpenLookMenuKey(null);
    setIsPreviewMenuOpen(false);
    setPreviewLookIndex(index);
    setIsEditingPreviewLook(startInEditMode);
    setSelectedEditPresetId("original");
  };
  const handleChangeOutfitOrBackground = (look: LookCardItem | null, openToResultIfAvailable = false) => {
    setIsPreviewMenuOpen(false);
    setIsEditingPreviewLook(false);
    setLookStudioRefLook(look);
    clearLookStudioUrls();
    setLookStudioPrompt("");
    setLookStudioOrientation("portrait");
    setLookStudioUploadPopover(null);
    setIsLookStudioRefPickerOpen(false);
    setLookStudioReturnToResult(false);
    setLookStudioTransitionDir("forward");

    let resolvedVersions = lookStudioVersions;
    if (openToResultIfAvailable && resolvedVersions.length === 0 && avatarGroupId) {
      const stored = loadLookStudioHistoryForGroup(avatarGroupId);
      if (stored.length > 0) {
        resolvedVersions = stored;
      } else {
        const savedAiLooks = selectedAvatarLookItems.filter((item) => item.isAiGenerated);
        if (savedAiLooks.length > 0) {
          resolvedVersions = savedAiLooks.map((item) => ({
            key: `saved-${item.id}`,
            lookId: item.id,
            prompt: "",
            status: "ready" as const,
            progress: 100,
            previewImage: item.previewImage,
            name: item.name,
            saved: true,
          }));
        }
      }
      if (resolvedVersions.length > 0) {
        setLookStudioVersions(resolvedVersions);
        setActiveLookStudioVersionKey(resolvedVersions[0].key);
      }
    }

    setLookStudioView(openToResultIfAvailable && resolvedVersions.length > 0 ? "result" : "form");
    setError("");
    setIsLookStudioOpen(true);
  };
  const closeLookStudio = (returnToPreview = false) => {
    if (isWorking) return;
    setIsLookStudioOpen(false);
    setLookStudioView("form");
    setLookStudioUploadPopover(null);
    setIsLookStudioRefPickerOpen(false);
    clearLookStudioUrls();
    if (!returnToPreview) {
      setPreviewLookIndex(null);
      setIsEditingPreviewLook(false);
    }
  };
  const openMoveLookModal = (look: LookCardItem) => {
    setOpenLookMenuKey(null);
    setIsPreviewMenuOpen(false);
    setIsCreatingMoveGroup(false);
    setMoveNewAvatarName("");
    setMoveLookTarget(look);
  };
  const toggleFavoriteLook = (lookKey: string) => {
    setFavoriteLookIds((current) => {
      const next = current.includes(lookKey)
        ? current.filter((id) => id !== lookKey)
        : [...current, lookKey];
      try {
        if (typeof window !== "undefined") {
          window.localStorage.setItem(FAVORITE_LOOKS_STORAGE_KEY, JSON.stringify(next));
        }
      } catch {
        // Ignore storage quota or private-mode errors
      }
      return next;
    });
  };
  const [libraryVoices, setLibraryVoices] = useState<HeyGenLibraryItem[] | null>(null);
  const [libraryPersonalVoices, setLibraryPersonalVoices] = useState<HeyGenLibraryItem[] | null>(null);
  const [isAddingLook, setIsAddingLook] = useState(false);
  const [isAddingVoice, setIsAddingVoice] = useState(false);
  const [isVoiceLibraryOpen, setIsVoiceLibraryOpen] = useState(false);
  const [selectedLibraryVoice, setSelectedLibraryVoice] = useState<HeyGenLibraryItem | null>(null);
  const [isAddingScene, setIsAddingScene] = useState(false);
  const [sceneUploadFile, setSceneUploadFile] = useState<File | null>(null);
  const [sceneUploadPreviewUrl, setSceneUploadPreviewUrl] = useState("");
  const [setUploadedSceneAsDefault, setSetUploadedSceneAsDefault] = useState(false);
  const [isSceneDragOver, setIsSceneDragOver] = useState(false);
  const sceneUploadPreviewRef = useRef("");
  const [voiceSubTab, setVoiceSubTab] = useState<VoiceSubTab>("avatar");
  const [voiceQuery, setVoiceQuery] = useState("");
  const [publicVoiceLimit, setPublicVoiceLimit] = useState(24);
  const [playingVoiceId, setPlayingVoiceId] = useState("");
  const voiceSubTabRefs = useRef<Record<VoiceSubTab, HTMLButtonElement | null>>({ avatar: null, account: null, public: null });
  const voicePreviewAudioRef = useRef<HTMLAudioElement | null>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const gallery = page === "gallery";
  const detail = page === "detail";
  const [tab, setTab] = useState<ManagerTab>("avatar");
  const tabRefs = useRef<Record<ManagerTab, HTMLButtonElement | null>>({ avatar: null, voice: null, scene: null });
  const [assets, setAssets] = useState<HeyGenCompanyAsset[]>([]);
  const [groups, setGroups] = useState<HeyGenAvatarGroup[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isWorking, setIsWorking] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [pendingSceneDelete, setPendingSceneDelete] = useState<HeyGenCompanyAsset | null>(null);
  const lastConsentRefreshAtRef = useRef(0);

  const [avatarType, setAvatarType] = useState<"photo" | "digital_twin" | "prompt">("photo");
  const [avatarName, setAvatarName] = useState("");
  const [avatarPrompt, setAvatarPrompt] = useState("");
  const [avatarFiles, setAvatarFiles] = useState<File[]>([]);
  const [avatarReferenceFiles, setAvatarReferenceFiles] = useState<File[]>([]);
  const [avatarGroupId, setAvatarGroupId] = useState("");
  const [consent, setConsent] = useState<CreatedConsent | null>(null);
  const [pendingConsentRequest, setPendingConsentRequest] = useState<PendingConsentRequest | null>(null);
  const [deferredConsentGroupId, setDeferredConsentGroupId] = useState("");
  const [consentConfirmationError, setConsentConfirmationError] = useState("");
  const [createdAvatarId, setCreatedAvatarId] = useState("");

  const [voiceMode, setVoiceMode] = useState<"instant" | "professional">("instant");
  const [voiceName, setVoiceName] = useState("");
  const [voiceLanguage, setVoiceLanguage] = useState("");
  const [voiceFiles, setVoiceFiles] = useState<File[]>([]);
  const [isStartingVoiceRecording, setIsStartingVoiceRecording] = useState(false);
  const [isVoiceRecording, setIsVoiceRecording] = useState(false);
  const [voiceRecordingPreviewUrl, setVoiceRecordingPreviewUrl] = useState("");
  const [voiceId, setVoiceId] = useState("");
  const [voiceStatus, setVoiceStatus] = useState<HeyGenVoiceStatus | null>(null);
  const [pendingVoiceAvatarGroupId, setPendingVoiceAvatarGroupId] = useState("");
  const voiceRecorderRef = useRef<MediaRecorder | null>(null);
  const voiceRecordingStreamRef = useRef<MediaStream | null>(null);
  const voiceRecordingChunksRef = useRef<Blob[]>([]);
  const voiceRecordingPreviewRef = useRef("");
  const voiceRecorderUnmountedRef = useRef(false);

  const sceneAssets = assets.filter((asset) => asset.kind === "scene");

  const pendingVoiceAvatarGroup = groups.find((group) => group.id === pendingVoiceAvatarGroupId);
  const selectedAvatarGroup = groups.find((group) => group.id === avatarGroupId);
  const selectedVoiceAvatarGroup = detail ? selectedAvatarGroup : undefined;
  const favoriteGroupSet = new Set(favoriteGroupIds);
  const visibleGroups = groups
    .filter(group => group.name.toLocaleLowerCase("vi").includes(query.trim().toLocaleLowerCase("vi")))
    .sort((a, b) => {
      const aFav = favoriteGroupSet.has(a.id);
      const bFav = favoriteGroupSet.has(b.id);
      if (aFav !== bFav) return aFav ? -1 : 1;
      if (aFav && bFav) {
        return favoriteGroupIds.indexOf(b.id) - favoriteGroupIds.indexOf(a.id);
      }
      return 0;
    });
  const previews = new Map<string, Set<string>>();
  const activeAvatarList = looks ?? avatars;
  for (const group of groups) {
    const preferredLookId = defaultLookByGroup[group.id];
    const preferredLook = preferredLookId
      ? activeAvatarList.find((look) => look.groupId === group.id && look.id === preferredLookId && look.previewImage)
      : undefined;
    const initial = new Set<string>();
    if (preferredLook?.previewImage) initial.add(preferredLook.previewImage);
    if (group.previewImage) initial.add(group.previewImage);
    previews.set(group.id, initial);
  }
  for (const look of activeAvatarList) {
    if (look.groupId && look.previewImage) previews.get(look.groupId)?.add(look.previewImage);
  }
  const selectedAvatarDisplayName = selectedAvatarGroup?.name ?? avatarName;
  const digitalTwinLookIdSet = new Set(selectedAvatarGroup?.digitalTwinAvatarIds ?? []);
  const selectedAvatarLookItems: LookCardItem[] = [];
  const seenLookImages = new Set<string>();
  for (const look of activeAvatarList) {
    if (look.groupId === avatarGroupId && look.previewImage && !seenLookImages.has(look.previewImage)) {
      seenLookImages.add(look.previewImage);
      const normalizedAvatarType = String(look.avatarType || "").trim().toLowerCase();
      selectedAvatarLookItems.push({
        id: look.id,
        name: look.name || selectedAvatarDisplayName,
        previewImage: look.previewImage,
        isVideo: ["digital_twin", "video", "instant_avatar"].includes(normalizedAvatarType) || digitalTwinLookIdSet.has(look.id),
        isAiGenerated: Boolean(look.isAiGenerated || normalizedAvatarType.includes("prompt")),
      });
    }
  }
  if (selectedAvatarLookItems.length === 0 && selectedAvatarGroup?.previewImage) {
    selectedAvatarLookItems.push({
      id: selectedAvatarGroup.id,
      name: selectedAvatarGroup.name,
      previewImage: selectedAvatarGroup.previewImage,
      isVideo: Boolean(selectedAvatarGroup.hasDigitalTwin),
    });
  }
  const favoriteLookSet = new Set(favoriteLookIds);
  selectedAvatarLookItems.sort((a, b) => {
    const aKey = a.id || a.previewImage;
    const bKey = b.id || b.previewImage;
    const aFav = favoriteLookSet.has(aKey);
    const bFav = favoriteLookSet.has(bKey);
    if (aFav !== bFav) return aFav ? -1 : 1;
    if (aFav && bFav) {
      return favoriteLookIds.indexOf(bKey) - favoriteLookIds.indexOf(aKey);
    }
    return 0;
  });
  const preferredDefaultLookId = avatarGroupId ? defaultLookByGroup[avatarGroupId] : "";
  if (preferredDefaultLookId) {
    const defaultIndex = selectedAvatarLookItems.findIndex((item) => item.id === preferredDefaultLookId);
    if (defaultIndex > 0) {
      const [preferred] = selectedAvatarLookItems.splice(defaultIndex, 1);
      selectedAvatarLookItems.unshift(preferred);
    }
  }
  const activePreviewLook = previewLookIndex !== null ? selectedAvatarLookItems[previewLookIndex] ?? null : null;
  const activeEditPreset = LOOK_PHOTO_PRESETS.find((preset) => preset.id === selectedEditPresetId) ?? LOOK_PHOTO_PRESETS[0];
  const otherAvatarGroups = groups.filter((group) => group.id !== avatarGroupId);
  const selectedAvatarPreview = selectedAvatarLookItems[0]?.previewImage ?? selectedAvatarGroup?.previewImage;
  const selectedAvatarIdForVideo = activeAvatarList.some((item) => item.id === selectedAvatarLookItems[0]?.id)
    ? selectedAvatarLookItems[0].id
    : (activeAvatarList.find((look) => look.groupId === avatarGroupId)?.id ?? "");
  const activePersonalVoices = libraryPersonalVoices ?? personalVoices;
  const activeAllVoices = libraryVoices ?? voices;
  const personalVoiceIds = new Set(activePersonalVoices.map((voice) => voice.id));
  const activePublicVoices = activeAllVoices.filter((voice) => !voice.isCustom && !personalVoiceIds.has(voice.id));
  const allVoicesById = new Map<string, HeyGenLibraryItem>();
  for (const voice of [...activePersonalVoices, ...activeAllVoices]) {
    if (!allVoicesById.has(voice.id)) allVoicesById.set(voice.id, voice);
  }
  const avatarDefaultVoiceItem = selectedVoiceAvatarGroup?.defaultVoiceId
    ? allVoicesById.get(selectedVoiceAvatarGroup.defaultVoiceId) ?? null
    : null;
  const normalizedVoiceQuery = voiceQuery.trim().toLocaleLowerCase("vi");
  const matchesVoiceQuery = (voice: HeyGenLibraryItem) => {
    if (!normalizedVoiceQuery) return true;
    const haystack = [voice.name, voice.language, voice.accent, voice.gender].filter(Boolean).join(" ").toLocaleLowerCase("vi");
    return haystack.includes(normalizedVoiceQuery);
  };
  const filteredAccountVoices = activePersonalVoices.filter(matchesVoiceQuery);
  const filteredPublicVoices = activePublicVoices.filter(matchesVoiceQuery);
  const visiblePublicVoices = filteredPublicVoices.slice(0, publicVoiceLimit);
  const voiceSubTabs: Array<{ value: VoiceSubTab; label: string; count: number }> = detail
    ? [
      { value: "avatar", label: "Voice của avatar", count: selectedVoiceAvatarGroup?.defaultVoiceId ? 1 : 0 },
      { value: "account", label: "Voice tài khoản", count: activePersonalVoices.length },
      { value: "public", label: "Voice công khai", count: activePublicVoices.length },
    ]
    : [
      { value: "account", label: "Voice tài khoản", count: activePersonalVoices.length },
      { value: "public", label: "Voice công khai", count: activePublicVoices.length },
    ];
  const activeVoiceSubTab: VoiceSubTab = detail ? voiceSubTab : (voiceSubTab === "avatar" ? "account" : voiceSubTab);
  const locked = isWorking || isVoiceRecording || isStartingVoiceRecording;

  function stopVoicePreview() {
    const audio = voicePreviewAudioRef.current;
    if (audio) {
      audio.pause();
      audio.currentTime = 0;
      voicePreviewAudioRef.current = null;
    }
    setPlayingVoiceId("");
  }

  function toggleVoicePreview(voice: HeyGenLibraryItem) {
    if (!voice.previewAudioUrl) return;
    if (playingVoiceId === voice.id) {
      stopVoicePreview();
      return;
    }
    stopVoicePreview();
    if (typeof Audio === "undefined") return;
    const audio = new Audio(voice.previewAudioUrl);
    voicePreviewAudioRef.current = audio;
    setPlayingVoiceId(voice.id);
    audio.onended = () => {
      if (voicePreviewAudioRef.current === audio) {
        voicePreviewAudioRef.current = null;
        setPlayingVoiceId("");
      }
    };
    audio.onerror = () => {
      if (voicePreviewAudioRef.current === audio) {
        voicePreviewAudioRef.current = null;
        setPlayingVoiceId("");
      }
    };
    void audio.play().catch(() => {
      if (voicePreviewAudioRef.current === audio) {
        voicePreviewAudioRef.current = null;
        setPlayingVoiceId("");
      }
    });
  }

  function clearSceneUpload() {
    if (sceneUploadPreviewRef.current) URL.revokeObjectURL(sceneUploadPreviewRef.current);
    sceneUploadPreviewRef.current = "";
    setSceneUploadPreviewUrl("");
    setSceneUploadFile(null);
    setIsSceneDragOver(false);
  }

  function selectSceneUploadFile(file: File | undefined) {
    if (!file) return;
    if (sceneUploadPreviewRef.current) URL.revokeObjectURL(sceneUploadPreviewRef.current);
    const nextUrl = URL.createObjectURL(file);
    sceneUploadPreviewRef.current = nextUrl;
    setSceneUploadPreviewUrl(nextUrl);
    setSceneUploadFile(file);
    setError("");
  }

  function handleBackToGallery() {
    stopVoicePreview();
    clearSceneUpload();
    setPage("gallery");
    setIsAddingLook(false);
    setPreviewLookIndex(null);
    setIsAddingVoice(false);
    setIsAddingScene(false);
    setError("");
    setNotice("");
    requestAnimationFrame(() => trigger.current?.focus());
  }

  function openAvatar(button: HTMLButtonElement, group?: HeyGenAvatarGroup) {
    stopVoicePreview();
    clearSceneUpload();
    trigger.current = button;
    setPage(group ? "detail" : "create");
    setIsAddingLook(false);
    setPreviewLookIndex(null);
    setIsAddingVoice(false);
    setIsAddingScene(false);
    setVoiceSubTab(group ? "avatar" : "account");
    setVoiceQuery("");
    setPublicVoiceLimit(24);
    setTab("avatar");
    setAvatarGroupId(group?.id ?? "");
    setAvatarName(group?.name ?? "");
    setAvatarType("photo");
    setAvatarPrompt("");
    setAvatarFiles([]);
    setAvatarReferenceFiles([]);
    setConsent(null);
    setCreatedAvatarId("");
    setDeferredConsentGroupId("");
    setNotice("");
    setError("");
    if (!pendingVoiceAvatarGroupId) {
      setVoiceId("");
      setVoiceStatus(null);
    }
    setVoiceName("");
    setVoiceLanguage("");
    setVoiceFiles([]);
    clearVoiceRecordingPreview();
  }

  const selectedGroupHasAcceptedConsent = normalizeConsentStatus(selectedAvatarGroup?.consentStatus) === "accepted";
  const canRequestConsentForSelectedGroup = canCreateAvatarConsent(selectedAvatarGroup);
  const selectedGroupConsentFeedback = getAvatarConsentFeedback(selectedAvatarGroup);

  async function refreshData(reloadLooks = false) {
    setIsLoading(true);
    setError("");
    try {
      if (reloadLooks) {
        try {
          const refreshedLibrary = await heygenApi.getLibrary({ force: true });
          setLooks(refreshedLibrary.avatars);
          setLibraryVoices(refreshedLibrary.voices || []);
          setLibraryPersonalVoices(refreshedLibrary.personalVoices || []);
        } catch {
          setError("Không thể cập nhật ảnh diện mạo. Hãy thử làm mới lại.");
        }
      }
      const [nextAssets, nextGroups] = await Promise.all([heygenApi.listAssets(), heygenApi.getAvatarGroups()]);
      setAssets(nextAssets);
      onScenesChanged(nextAssets.filter((asset) => asset.kind === "scene"));
      setGroups(nextGroups);
      onAvatarGroupsChanged?.(nextGroups);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Không thể tải dữ liệu HeyGen.");
    } finally {
      setIsLoading(false);
    }
  }

  useEffect(() => {
    if (!openGroupMenuId) return;
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest("[data-avatar-group-menu]")) return;
      setOpenGroupMenuId(null);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpenGroupMenuId(null);
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [openGroupMenuId]);

  function toggleFavoriteGroup(groupId: string) {
    setFavoriteGroupIds((current) => {
      const exists = current.includes(groupId);
      const next = exists ? current.filter((id) => id !== groupId) : [...current, groupId];
      saveFavoriteAvatarGroupIds(next);
      return next;
    });
  }

  useEffect(() => {
    if (!detail || !isAddingLook || avatarFiles.length === 0) {
      setNewLookUploadPreviews([]);
      return;
    }
    const next = avatarFiles.map((file) => ({ file, url: URL.createObjectURL(file) }));
    setNewLookUploadPreviews(next);
    return () => {
      next.forEach((item) => URL.revokeObjectURL(item.url));
    };
  }, [detail, isAddingLook, avatarFiles]);

  useEffect(() => {
    const stored = avatarGroupId ? loadLookStudioHistoryForGroup(avatarGroupId) : [];
    setLookStudioVersions(stored);
    setActiveLookStudioVersionKey(stored[0]?.key || "");
    setLookStudioReturnToResult(false);
  }, [avatarGroupId]);

  useEffect(() => {
    if (!avatarGroupId) return;
    if (lookStudioVersions.some((item) => item.status === "ready")) {
      saveLookStudioHistoryForGroup(avatarGroupId, lookStudioVersions);
    }
  }, [avatarGroupId, lookStudioVersions]);

  function closeNewLookModal() {
    setNewLookModalStep("choose");
    setAvatarFiles([]);
    setIsAddingLook(false);
  }

  function fileToDataUrl(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ""));
      reader.onerror = () => reject(new Error("Không thể đọc tệp ảnh."));
      reader.readAsDataURL(file);
    });
  }

  async function handleUploadNewLooks() {
    if (!selectedAvatarGroup || avatarFiles.length === 0) return;
    setIsWorking(true);
    setError("");
    try {
      const lookName = selectedAvatarDisplayName || selectedAvatarGroup.name || "Diện mạo mới";
      for (const file of avatarFiles) {
        try {
          const uploaded = await heygenApi.uploadAsset(file, "avatar_photo");
          await heygenApi.createAvatar({
            type: "photo",
            name: lookName,
            fileAssetId: uploaded.assetId,
            avatarGroupId: selectedAvatarGroup.id,
            idempotencyKey: makeIdempotencyKey(),
          });
        } catch (heygenErr) {
          const msg = heygenErr instanceof Error ? heygenErr.message : "";
          const isBillingOrCreditErr = /credit|quản trị viên|sự cố không mong muốn|402|insufficient/i.test(msg);
          if (!isBillingOrCreditErr) throw heygenErr;
          const imageDataUrl = await fileToDataUrl(file);
          await heygenApi.saveErpLook({
            groupId: selectedAvatarGroup.id,
            name: lookName,
            imageDataUrl,
          });
        }
      }
      closeNewLookModal();
      await refreshData(true);
      showToast(`Đã thêm ${avatarFiles.length} diện mạo mới`);
    } catch (uploadError) {
      setError(uploadError instanceof Error ? uploadError.message : "Không thể tải ảnh diện mạo lên.");
    } finally {
      setIsWorking(false);
    }
  }

  function openEditGroupModal(group: HeyGenAvatarGroup) {
    const groupLooks = activeAvatarList.filter((look) => look.groupId === group.id && look.previewImage);
    const savedDefault = defaultLookByGroup[group.id];
    const resolvedMainId =
      (savedDefault && groupLooks.some((look) => look.id === savedDefault) ? savedDefault : groupLooks[0]?.id) ||
      group.id;
    setEditingGroup(group);
    setEditingGroupName(group.name || "");
    setEditingGroupMainLookId(resolvedMainId);
    setEditingGroupStep("details");
  }

  async function handleSaveEditGroup() {
    if (!editingGroup) return;
    const trimmedName = editingGroupName.trim();
    if (!trimmedName) {
      setError("Tên avatar không được để trống.");
      return;
    }
    const targetGroup = editingGroup;
    const chosenLookId = editingGroupMainLookId;
    setIsWorking(true);
    setError("");
    try {
      if (trimmedName !== targetGroup.name) {
        await heygenApi.updateAvatarGroup(targetGroup.id, { name: trimmedName });
      }
      if (chosenLookId) {
        setDefaultLookByGroup((current) => {
          const next = { ...current, [targetGroup.id]: chosenLookId };
          try {
            window.localStorage.setItem(DEFAULT_LOOKS_STORAGE_KEY, JSON.stringify(next));
          } catch {
            // ignore storage error
          }
          return next;
        });
      }
      setEditingGroup(null);
      setEditingGroupStep("details");
      if (trimmedName !== targetGroup.name) {
        await refreshData(true);
      }
      showToast("Đã cập nhật chi tiết avatar");
    } catch (updateError) {
      setError(updateError instanceof Error ? updateError.message : "Không thể cập nhật chi tiết avatar.");
    } finally {
      setIsWorking(false);
    }
  }

  async function handleDeleteGroup() {
    if (!pendingGroupDelete) return;
    const groupToDelete = pendingGroupDelete;
    setIsWorking(true);
    setError("");
    try {
      await heygenApi.deleteAvatarGroup(groupToDelete.id);
      setPendingGroupDelete(null);
      setOpenGroupMenuId(null);
      setFavoriteGroupIds((current) => {
        if (!current.includes(groupToDelete.id)) return current;
        const next = current.filter((id) => id !== groupToDelete.id);
        saveFavoriteAvatarGroupIds(next);
        return next;
      });
      await refreshData(true);
      showToast(`Đã xóa avatar “${groupToDelete.name}”`);
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : "Không thể xóa avatar HeyGen.");
    } finally {
      setIsWorking(false);
    }
  }

  async function handleDeleteLook() {
    if (!pendingLookDelete) return;
    const lookToDelete = pendingLookDelete;
    setIsWorking(true);
    setError("");
    try {
      await heygenApi.deleteAvatarLook(lookToDelete.id);
      setPendingLookDelete(null);
      setPreviewLookIndex(null);
      setIsEditingPreviewLook(false);
      await refreshData(true);
      showToast(`Đã xóa diện mạo “${lookToDelete.name}”`);
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : "Không thể xóa diện mạo HeyGen.");
    } finally {
      setIsWorking(false);
    }
  }

  async function handleMoveLookToGroup(options: { targetGroupId?: string; targetGroupName?: string; newAvatarName?: string }) {
    if (!moveLookTarget) return;
    const lookToMove = moveLookTarget;
    const trimmedNewName = String(options.newAvatarName || "").trim();
    if (!options.targetGroupId && !trimmedNewName) {
      setError("Hãy nhập tên cho avatar mới.");
      return;
    }
    setIsWorking(true);
    setError("");
    try {
      const result = await heygenApi.moveAvatarLook(lookToMove.id, {
        targetGroupId: options.targetGroupId || undefined,
        newAvatarName: trimmedNewName || undefined,
        imageUrl: lookToMove.previewImage,
        lookName: lookToMove.name,
        idempotencyKey: makeIdempotencyKey(),
      });
      setMoveLookTarget(null);
      setIsCreatingMoveGroup(false);
      setMoveNewAvatarName("");
      setPreviewLookIndex(null);
      setIsEditingPreviewLook(false);
      await refreshData(true);
      const destLabel = options.targetGroupName || trimmedNewName || "avatar mới";
      showToast(
        result.deletedSourceLook
          ? `Đã chuyển diện mạo sang “${destLabel}”`
          : `Đã sao chép sang “${destLabel}” (chưa xóa được bản cũ)`,
      );
    } catch (moveError) {
      setError(moveError instanceof Error ? moveError.message : "Không thể chuyển diện mạo sang avatar khác.");
    } finally {
      setIsWorking(false);
    }
  }

  async function handleApplyLookEdit() {
    if (!activePreviewLook) return;
    if (activeEditPreset.id === "original") {
      setIsEditingPreviewLook(false);
      return;
    }
    setIsWorking(true);
    setError("");
    try {
      const sourceBlob = await heygenApi.fetchAvatarLookImageBlob(activePreviewLook.id, activePreviewLook.previewImage);
      const editedFile = await renderFilteredLookImageFile(
        sourceBlob,
        activeEditPreset.filter,
        `${activePreviewLook.name.replace(/[^\w\s-]/g, "").trim() || "avatar"}-${activeEditPreset.id}.jpg`,
      );
      const editedDataUrl = await fileToDataUrl(editedFile);
      const savedLook = await heygenApi.saveErpLook({
        groupId: avatarGroupId || activePreviewLook.id,
        name: `${activePreviewLook.name} (${activeEditPreset.label})`,
        imageDataUrl: editedDataUrl,
      });
      setLooks((current) => [savedLook, ...(current ?? avatars)]);
      setIsEditingPreviewLook(false);
      setSelectedEditPresetId("original");
      setPreviewLookIndex(null);
      await refreshData(true);
      showToast(`Đã áp dụng “${activeEditPreset.label}” và lưu diện mạo mới`);
    } catch (editError) {
      setError(editError instanceof Error ? editError.message : "Không thể áp dụng chỉnh sửa ảnh.");
    } finally {
      setIsWorking(false);
    }
  }

  async function handleSubmitLookStudio(event: FormEvent) {
    event.preventDefault();
    const trimmedPrompt = lookStudioPrompt.trim();
    const hasCustomAssets = Boolean(lookStudioOutfitFile || lookStudioBgFile);
    if (!trimmedPrompt && !hasCustomAssets) {
      setError("Hãy nhập mô tả trang phục/phông nền hoặc tải lên ảnh tham chiếu.");
      return;
    }
    const finalPrompt = trimmedPrompt || [
      lookStudioOutfitFile ? "Thay trang phục theo ảnh trang phục tham chiếu" : "",
      lookStudioBgFile ? "đổi phông nền theo ảnh nền tham chiếu" : "",
      "giữ nguyên khuôn mặt và ngoại hình của nhân vật.",
    ].filter(Boolean).join(", ");

    const batchId = `batch-${Date.now()}`;
    const baseName = selectedAvatarDisplayName || lookStudioRefLook?.name || "Diện mạo mới";
    const pendingVariants: LookStudioVersion[] = [0, 1].map((idx) => ({
      key: `${batchId}-v${idx + 1}`,
      batchId,
      lookId: "",
      prompt: finalPrompt,
      status: "generating",
      progress: idx === 0 ? 12 : 16,
      previewImage: "",
      name: baseName,
      saved: false,
    }));

    setIsWorking(true);
    setError("");
    setLookStudioVersions((current) => [...pendingVariants, ...current]);
    setActiveLookStudioVersionKey(pendingVariants[0].key);
    setLookStudioTransitionDir("forward");
    setLookStudioView("result");
    setLookStudioUploadPopover(null);
    setIsLookStudioRefPickerOpen(false);

    try {
      const [refDataUrl, outfitDataUrl, bgDataUrl] = await Promise.all([
        lookStudioCustomRefFile ? fileToDataUrl(lookStudioCustomRefFile) : Promise.resolve(""),
        lookStudioOutfitFile ? fileToDataUrl(lookStudioOutfitFile) : Promise.resolve(""),
        lookStudioBgFile ? fileToDataUrl(lookStudioBgFile) : Promise.resolve(""),
      ]);

      const refUrl = !refDataUrl
        ? (lookStudioRefLook?.previewImage || selectedAvatarPreview || "")
        : "";

      const basePayload = {
        prompt: finalPrompt,
        referenceImageUrl: /^https?:\/\//i.test(refUrl) ? refUrl : undefined,
        referenceImageDataUrl: refDataUrl || (/^data:image\//i.test(refUrl) ? refUrl : undefined),
        outfitImageDataUrl: outfitDataUrl || undefined,
        backgroundImageDataUrl: bgDataUrl || undefined,
        aspectRatio: (lookStudioOrientation === "landscape" ? "16:9" : "9:16") as "16:9" | "9:16",
        avatarName: selectedAvatarDisplayName || lookStudioRefLook?.name || "Avatar",
      };

      const variantHints = [
        "",
        " (subtle natural lighting and slightly relaxed camera framing variation)",
      ];

      await Promise.allSettled(
        pendingVariants.map(async (variant, idx) => {
          try {
            const generated = await heygenApi.generateLookStudioImage({
              ...basePayload,
              prompt: `${finalPrompt}${variantHints[idx]}`,
            });
            setLookStudioVersions((current) =>
              current.map((item) =>
                item.key === variant.key
                  ? { ...item, status: "ready", progress: 100, previewImage: generated.imageUrl }
                  : item,
              ),
            );
          } catch (studioError) {
            const message =
              studioError instanceof Error ? studioError.message : "Không thể tạo diện mạo mới từ Look Studio.";
            setLookStudioVersions((current) =>
              current.map((item) =>
                item.key === variant.key
                  ? { ...item, status: "error", progress: 0, errorMessage: message }
                  : item,
              ),
            );
          }
        }),
      );
    } catch (studioError) {
      const message = studioError instanceof Error ? studioError.message : "Không thể tạo diện mạo mới từ Look Studio.";
      setError(message);
      setLookStudioVersions((current) =>
        current.map((item) =>
          item.batchId === batchId
            ? { ...item, status: "error", progress: 0, errorMessage: message }
            : item,
        ),
      );
    } finally {
      setIsWorking(false);
    }
  }

  async function handleSaveLookStudioVersion(version: LookStudioVersion) {
    if (version.status !== "ready" || !version.previewImage || version.saved) return;
    const targetGroupId = avatarGroupId || lookStudioRefLook?.id || "default";
    setError("");
    setLookStudioVersions((current) =>
      current.map((item) => (item.key === version.key ? { ...item, saved: true } : item)),
    );
    setSavingLookCards((current) => [
      { key: version.key, groupId: targetGroupId, progress: 8 },
      ...current.filter((card) => card.key !== version.key),
    ]);
    const progressTimer = window.setInterval(() => {
      setSavingLookCards((current) =>
        current.map((card) =>
          card.key === version.key
            ? { ...card, progress: Math.min(94, card.progress + (card.progress < 60 ? 14 : 6)) }
            : card,
        ),
      );
    }, 350);
    try {
      const isDataUrl = /^data:image\//i.test(version.previewImage);
      const savedLook = await heygenApi.saveErpLook({
        groupId: targetGroupId,
        name: selectedAvatarDisplayName || version.name || "Diện mạo mới",
        imageDataUrl: isDataUrl ? version.previewImage : undefined,
        imageUrl: !isDataUrl ? version.previewImage : undefined,
        prompt: version.prompt,
      });
      setLooks((current) => {
        const base = current ?? avatars;
        if (base.some((item) => item.id === savedLook.id)) return base;
        return [savedLook, ...base];
      });
      setLookStudioVersions((current) =>
        current.map((item) =>
          item.key === version.key
            ? { ...item, saved: true, lookId: savedLook.id, previewImage: savedLook.previewImage || item.previewImage }
            : item,
        ),
      );
      showToast("Đã lưu diện mạo vào danh sách");
      void refreshData(true);
    } catch (saveError) {
      setLookStudioVersions((current) =>
        current.map((item) => (item.key === version.key ? { ...item, saved: false } : item)),
      );
      setError(saveError instanceof Error ? saveError.message : "Không thể lưu diện mạo vào avatar.");
    } finally {
      window.clearInterval(progressTimer);
      setSavingLookCards((current) => current.filter((card) => card.key !== version.key));
    }
  }

  useEffect(() => {
    const generatingVersions = lookStudioVersions.filter((item) => item.status === "generating");
    if (!isLookStudioOpen || generatingVersions.length === 0) return;

    const progressTimer = window.setInterval(() => {
      setLookStudioVersions((current) =>
        current.map((item) =>
          item.status === "generating"
            ? { ...item, progress: Math.min(92, item.progress + (item.progress < 55 ? 9 : 4)) }
            : item,
        ),
      );
    }, 1500);

    return () => {
      window.clearInterval(progressTimer);
    };
  }, [isLookStudioOpen, lookStudioVersions]);

  useEffect(() => {
    void refreshData();
  }, []);

  useEffect(() => {
    voiceRecorderUnmountedRef.current = false;
    return () => {
      voiceRecorderUnmountedRef.current = true;
      const recorder = voiceRecorderRef.current;
      if (recorder && recorder.state !== "inactive") {
        recorder.ondataavailable = null;
        recorder.onstop = null;
        try {
          recorder.stop();
        } catch {
          // The recorder may have stopped between the state check and stop().
        }
      }
      voiceRecordingStreamRef.current?.getTracks().forEach((track) => track.stop());
      if (voiceRecordingPreviewRef.current) URL.revokeObjectURL(voiceRecordingPreviewRef.current);
      if (voicePreviewAudioRef.current) {
        voicePreviewAudioRef.current.pause();
        voicePreviewAudioRef.current = null;
      }
      if (sceneUploadPreviewRef.current) URL.revokeObjectURL(sceneUploadPreviewRef.current);
    };
  }, []);

  useEffect(() => {
    let isRefreshingConsent = false;
    const refreshConsentStatus = async () => {
      if (document.visibilityState !== "visible" || isRefreshingConsent) return;
      if (Date.now() - lastConsentRefreshAtRef.current < 1000) return;
      lastConsentRefreshAtRef.current = Date.now();
      isRefreshingConsent = true;
      try {
        const nextGroups = await heygenApi.getAvatarGroups();
        setGroups(nextGroups);
        onAvatarGroupsChanged?.(nextGroups);
      } catch {
        // Keep the current statuses; the visible refresh action reports errors.
      } finally {
        isRefreshingConsent = false;
      }
    };

    window.addEventListener("focus", refreshConsentStatus);
    window.addEventListener("pageshow", refreshConsentStatus);
    document.addEventListener("visibilitychange", refreshConsentStatus);
    const refreshInterval = window.setInterval(refreshConsentStatus, 30_000);
    return () => {
      window.removeEventListener("focus", refreshConsentStatus);
      window.removeEventListener("pageshow", refreshConsentStatus);
      document.removeEventListener("visibilitychange", refreshConsentStatus);
      window.clearInterval(refreshInterval);
    };
  }, []);

  async function handleCreateAvatar(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setNotice("");
    setConsent(null);
    setPendingConsentRequest(null);
    setDeferredConsentGroupId("");
    setConsentConfirmationError("");
    setCreatedAvatarId("");
    setIsWorking(true);
    try {
      if (avatarType === "photo") {
        if (avatarFiles.length === 0) throw new Error("Hãy chọn ít nhất một ảnh để tạo avatar.");

        let targetGroupId = avatarGroupId;
        let createdCount = 0;
        let firstAvatarId = "";
        let failureMessage = "";
        let failedFileName = "";

        for (const [index, file] of avatarFiles.entries()) {
          try {
            const uploaded = await heygenApi.uploadAsset(file, "avatar_photo");
            const result = await heygenApi.createAvatar({
              type: "photo",
              name: avatarName.trim(),
              fileAssetId: uploaded.assetId,
              avatarGroupId: targetGroupId || undefined,
              idempotencyKey: makeIdempotencyKey(),
            });
            createdCount += 1;
            firstAvatarId ||= getAvatarId(result.avatar);
            if (!targetGroupId) targetGroupId = getGroupId(result.group);
            if (index < avatarFiles.length - 1 && !targetGroupId) {
              failedFileName = avatarFiles[index + 1].name;
              failureMessage = "HeyGen chưa trả mã nhóm avatar để gộp các ảnh còn lại vào cùng nhóm.";
              break;
            }
          } catch (photoError) {
            failedFileName = file.name;
            failureMessage = photoError instanceof Error ? photoError.message : "Không thể gửi ảnh lên HeyGen.";
            break;
          }
        }

        if (createdCount > 0) {
          setCreatedAvatarId(firstAvatarId || "submitted");
          heygenApi.clearLibraryCache();
          setNotice(`Đã gửi ${createdCount}/${avatarFiles.length} ảnh thành look cho avatar “${avatarName.trim()}”. HeyGen sẽ xử lý từng look.`);
          await refreshData();
          if (failureMessage) {
            setError(`Đã gửi ${createdCount}/${avatarFiles.length} ảnh. Dừng tại “${failedFileName}”: ${failureMessage}`);
          }
          return;
        }

        throw new Error(failureMessage ? `Không thể xử lý “${failedFileName}”: ${failureMessage}` : "Không thể gửi ảnh lên HeyGen.");
      }

      let fileAssetId: string | undefined;
      let referenceImageAssetIds: string[] | undefined;
      if (avatarType !== "prompt") {
        const avatarFile = avatarFiles[0];
        if (!avatarFile) throw new Error("Hãy chọn video training để tạo digital twin.");
        const kind: HeyGenAssetKind = "avatar_footage";
        const uploaded = await heygenApi.uploadAsset(avatarFile, kind);
        fileAssetId = uploaded.assetId;
      } else if (avatarReferenceFiles.length) {
        if (avatarReferenceFiles.length > 3) throw new Error("Chỉ chọn tối đa 3 ảnh tham chiếu cho avatar tạo từ mô tả.");
        const uploadedReferences = await Promise.all(avatarReferenceFiles.map((file) => heygenApi.uploadAsset(file, "avatar_photo")));
        referenceImageAssetIds = uploadedReferences.map((asset) => asset.assetId);
      }
      const result = await heygenApi.createAvatar({
        type: avatarType,
        name: avatarName.trim(),
        fileAssetId,
        prompt: avatarType === "prompt" ? avatarPrompt.trim() : undefined,
        referenceImageAssetIds,
        avatarGroupId: avatarGroupId || undefined,
        idempotencyKey: makeIdempotencyKey(),
      });
      const nextAvatarId = getAvatarId(result.avatar);
      const groupId = getGroupId(result.group) || (avatarType === "digital_twin" ? avatarGroupId : "");
      const groupConsentAccepted = selectedGroupHasAcceptedConsent || String(result.group?.consent_status || "").toLowerCase() === "accepted";
      setCreatedAvatarId(nextAvatarId);
      heygenApi.clearLibraryCache();
      setNotice(nextAvatarId ? `Đã gửi yêu cầu tạo avatar${result.avatar?.name ? ` “${result.avatar.name}”` : ""}. Avatar sẽ xuất hiện trong thư viện sau khi HeyGen xử lý.` : "Đã gửi yêu cầu tạo avatar. Tải lại thư viện sau ít phút để xem kết quả.");
      if (avatarType === "digital_twin" && groupId && !groupConsentAccepted) {
        setAvatarGroupId(groupId);
        setPendingConsentRequest({ groupId, avatarName: avatarName.trim(), idempotencyKey: makeIdempotencyKey() });
        setNotice("Avatar đã được gửi. Xác nhận để ERP tạo link consent cho người trong video.");
      } else if (avatarType === "digital_twin" && groupId && groupConsentAccepted) {
        setNotice("Digital twin đã được thêm vào nhóm có consent được chấp thuận; không cần tạo link mới.");
      } else if (avatarType === "digital_twin") {
        setNotice("Đã gửi yêu cầu digital twin. HeyGen chưa trả mã nhóm avatar; tải lại danh sách avatar nhóm rồi tạo link consent.");
      }
      await refreshData();
    } catch (createError) {
      const message = createError instanceof Error ? createError.message : "Không thể tạo avatar.";
      setError(avatarType === "digital_twin" ? localizeHeyGenConsentMessage(message) : message);
    } finally {
      setIsWorking(false);
    }
  }


  async function handleCreateConsent() {
    if (!avatarGroupId) return;
    if (!canRequestConsentForSelectedGroup) {
      setError("Nhóm này chưa có digital twin cần xác nhận consent.");
      return;
    }
    setError("");
    setIsWorking(true);
    try {
      const link = await heygenApi.createAvatarConsent(avatarGroupId, makeIdempotencyKey());
      setConsent({ url: link.consentUrl, expiresAt: link.expiresAt });
      setDeferredConsentGroupId("");
      setNotice("");
      await refreshData();
    } catch (consentError) {
      setError(getAvatarConsentErrorMessage(consentError));
    } finally {
      setIsWorking(false);
    }
  }


  async function handleConfirmCreatedConsent() {
    if (!pendingConsentRequest) return;
    setConsentConfirmationError("");
    setIsWorking(true);
    try {
      const link = await heygenApi.createAvatarConsent(pendingConsentRequest.groupId, pendingConsentRequest.idempotencyKey);
      setConsent({ url: link.consentUrl, expiresAt: link.expiresAt });
      setNotice(`Đã tạo link consent cho avatar “${pendingConsentRequest.avatarName}”. Quét mã QR để gửi video; ERP tự kiểm tra trạng thái mỗi 30 giây.`);
      setDeferredConsentGroupId("");
      setPendingConsentRequest(null);
      await refreshData();
    } catch (consentError) {
      setConsentConfirmationError(getAvatarConsentErrorMessage(consentError));
    } finally {
      setIsWorking(false);
    }
  }


  async function assignVoiceToAvatar(voiceIdToAssign: string, groupId: string, label?: string) {
    if (!groupId) return;
    const targetGroup = groups.find((group) => group.id === groupId);
    if (!targetGroup) {
      setError("Không tìm thấy avatar cần gắn voice. Hãy tải lại danh sách tài nguyên.");
      return;
    }
    const resolvedVoiceName = (label || voiceName).trim() || "đã chọn";
    try {
      await heygenApi.setAvatarDefaultVoice(groupId, voiceIdToAssign);
      heygenApi.clearLibraryCache();
      setGroups((current) => current.map((group) => group.id === groupId ? { ...group, defaultVoiceId: voiceIdToAssign } : group));
      onAvatarGroupsChanged?.(groups.map((group) => group.id === groupId ? { ...group, defaultVoiceId: voiceIdToAssign } : group));
      setPendingVoiceAvatarGroupId("");
      setNotice(`Voice “${resolvedVoiceName}” đã được gắn làm voice mặc định cho avatar “${targetGroup.name}”${targetGroup.defaultVoiceId ? " (đã thay voice trước đó)" : ""}.`);
    } catch (assignError) {
      const reason = assignError instanceof Error ? ` ${assignError.message}` : "";
      setError(`Voice đã tạo xong nhưng chưa gắn được vào avatar “${targetGroup.name}”.${reason}`);
    }
  }

  async function handleSelectDefaultVoice(voice: HeyGenLibraryItem) {
    if (!detail || !avatarGroupId) return;
    setError("");
    setNotice("");
    setIsWorking(true);
    try {
      await assignVoiceToAvatar(voice.id, avatarGroupId, voice.name);
    } finally {
      setIsWorking(false);
    }
  }


  function clearVoiceRecordingPreview() {
    if (voiceRecordingPreviewRef.current) URL.revokeObjectURL(voiceRecordingPreviewRef.current);
    voiceRecordingPreviewRef.current = "";
    setVoiceRecordingPreviewUrl("");
  }

  async function startVoiceRecording() {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setError("Trình duyệt chưa hỗ trợ thu âm trực tiếp. Hãy dùng HTTPS hoặc tải tệp ghi âm lên.");
      return;
    }
    if (voiceMode === "professional" && voiceFiles.length >= 10) {
      setError("Voice chuyên nghiệp nhận tối đa 10 tệp ghi âm.");
      return;
    }

    setError("");
    setNotice("");
    setIsStartingVoiceRecording(true);
    clearVoiceRecordingPreview();
    const recordingMode = voiceMode;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (voiceRecorderUnmountedRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      voiceRecordingStreamRef.current = stream;
      voiceRecordingChunksRef.current = [];
      const candidates = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4;codecs=mp4a.40.2", "audio/mp4"];
      const mimeType = typeof MediaRecorder.isTypeSupported === "function"
        ? candidates.find((candidate) => MediaRecorder.isTypeSupported(candidate))
        : "";
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      voiceRecorderRef.current = recorder;
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) voiceRecordingChunksRef.current.push(event.data);
      };
      recorder.onerror = () => {
        setError("Đã xảy ra lỗi khi thu âm. Vui lòng thử lại hoặc tải tệp ghi âm lên.");
      };
      recorder.onstop = () => {
        voiceRecordingStreamRef.current?.getTracks().forEach((track) => track.stop());
        voiceRecordingStreamRef.current = null;
        voiceRecorderRef.current = null;
        setIsVoiceRecording(false);
        const chunks = voiceRecordingChunksRef.current;
        voiceRecordingChunksRef.current = [];
        if (!chunks.some((chunk) => chunk.size > 0)) {
          setError("Bản ghi chưa có âm thanh. Hãy thử thu lại.");
          return;
        }

        const recordedMimeType = recorder.mimeType || chunks[0]?.type || "audio/webm";
        const uploadMimeType = recordedMimeType.split(";")[0].trim().toLowerCase() || "audio/webm";
        const extension = uploadMimeType === "audio/mp4" ? "m4a" : "webm";
        const file = new File(chunks, `ghi-am-heygen-${Date.now()}.${extension}`, { type: uploadMimeType });
        if (recordingMode === "professional" && voiceFiles.length >= 10) {
          setError("Voice chuyên nghiệp nhận tối đa 10 tệp ghi âm.");
          return;
        }
        setVoiceFiles((current) => recordingMode === "professional" ? [...current, file] : [file]);
        const previewUrl = URL.createObjectURL(file);
        voiceRecordingPreviewRef.current = previewUrl;
        setVoiceRecordingPreviewUrl(previewUrl);
        setNotice("Đã thu âm xong. Nghe thử rồi chọn Tạo voice để tiếp tục.");
      };
      recorder.start();
      setIsVoiceRecording(true);
    } catch (recordingError) {
      voiceRecordingStreamRef.current?.getTracks().forEach((track) => track.stop());
      voiceRecordingStreamRef.current = null;
      const errorName = recordingError instanceof Error ? recordingError.name : "";
      if (!voiceRecorderUnmountedRef.current) {
        setError(errorName === "NotAllowedError" || errorName === "SecurityError"
          ? "Chưa được cấp quyền micro. Hãy cho phép ERP dùng micro trong trình duyệt rồi thử lại."
          : errorName === "NotFoundError"
            ? "Không tìm thấy micro. Hãy kết nối micro hoặc tải tệp ghi âm lên."
            : "Không thể bắt đầu thu âm. Hãy kiểm tra micro hoặc tải tệp ghi âm lên.");
      }
    } finally {
      if (!voiceRecorderUnmountedRef.current) setIsStartingVoiceRecording(false);
    }
  }

  function stopVoiceRecording() {
    const recorder = voiceRecorderRef.current;
    if (!recorder || recorder.state === "inactive") return;
    try {
      recorder.stop();
    } catch {
      setError("Không thể dừng bản ghi. Vui lòng thử lại.");
    }
  }

  async function refreshVoiceStatus(id = voiceId) {
    if (!id) return;
    setError("");
    setIsWorking(true);
    try {
      const next = await heygenApi.getVoiceStatus(id);
      setVoiceStatus(next);
      if (isActiveVoiceState(next.state)) {
        heygenApi.clearLibraryCache();
        if (pendingVoiceAvatarGroupId) {
          await assignVoiceToAvatar(id, pendingVoiceAvatarGroupId);
        } else {
          setNotice("Voice đã sẵn sàng và được thêm vào thư viện HeyGen.");
        }
      } else if (isFailedVoiceState(next.state)) {
        setPendingVoiceAvatarGroupId("");
        setError(next.errorMessage || "HeyGen không thể hoàn tất voice này.");
      }
    } catch (statusError) {
      setError(statusError instanceof Error ? statusError.message : "Không thể lấy trạng thái voice.");
    } finally {
      setIsWorking(false);
    }
  }


  async function handleCreateVoice(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setNotice("");
    setVoiceStatus(null);
    setVoiceId("");
    const targetGroupId = detail ? avatarGroupId : "";
    setPendingVoiceAvatarGroupId(targetGroupId);
    if (!voiceFiles.length) {
      setError("Hãy chọn tệp ghi âm để tạo voice.");
      return;
    }
    if (voiceMode === "instant" && voiceFiles.length !== 1) {
      setError("Voice tức thì chỉ nhận một tệp ghi âm.");
      return;
    }
    if (voiceMode === "professional" && voiceFiles.length > 10) {
      setError("Voice chuyên nghiệp nhận tối đa 10 tệp ghi âm.");
      return;
    }
    setIsWorking(true);
    try {
      const uploaded = [];
      for (const file of voiceFiles) uploaded.push(await heygenApi.uploadAsset(file, "voice_recording"));
      const created = await heygenApi.createVoice({
        mode: voiceMode,
        name: voiceName.trim(),
        language: voiceLanguage.trim() || undefined,
        audioAssetIds: uploaded.map((asset) => asset.assetId),
        idempotencyKey: makeIdempotencyKey(),
      });
      setVoiceId(created.voiceId);
      setNotice(`Đã gửi yêu cầu tạo voice “${voiceName.trim()}”.`);
      const initialStatus = await heygenApi.getVoiceStatus(created.voiceId);
      setVoiceStatus(initialStatus);
      if (isActiveVoiceState(initialStatus.state)) {
        heygenApi.clearLibraryCache();
        if (targetGroupId) {
          await assignVoiceToAvatar(created.voiceId, targetGroupId);
        } else {
          setNotice("Voice đã sẵn sàng và được thêm vào thư viện HeyGen.");
        }
      } else if (isFailedVoiceState(initialStatus.state)) {
        setPendingVoiceAvatarGroupId("");
        setError(initialStatus.errorMessage || "HeyGen không thể hoàn tất voice này.");
      } else {
        setNotice("HeyGen đang xử lý voice. Dùng “Làm mới trạng thái” để kiểm tra lại.");
      }
    } catch (createError) {
      setError(createError instanceof Error ? createError.message : "Không thể tạo voice.");
    } finally {
      setIsWorking(false);
    }
  }


  async function handleUploadSceneFile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!sceneUploadFile) {
      setError("Hãy chọn ảnh hoặc video làm khung cảnh.");
      return;
    }
    setError("");
    setNotice("");
    setIsWorking(true);
    try {
      const uploaded = await heygenApi.uploadAsset(sceneUploadFile, "scene");
      const shouldSetDefault = detail && avatarGroupId && setUploadedSceneAsDefault && uploaded?.assetId;
      if (shouldSetDefault) {
        await heygenApi.setAvatarDefaultScene(avatarGroupId, uploaded.assetId);
      }
      const targetName = selectedAvatarGroup?.name ?? avatarName;
      clearSceneUpload();
      setIsAddingScene(false);
      setNotice(
        shouldSetDefault
          ? `Đã tải khung cảnh “${uploaded.name || sceneUploadFile.name}” và đặt làm mặc định cho avatar “${targetName}”.`
          : "Đã lưu khung cảnh cho doanh nghiệp.",
      );
      await refreshData();
    } catch (uploadError) {
      setError(uploadError instanceof Error ? uploadError.message : "Không thể tải khung cảnh lên.");
    } finally {
      setIsWorking(false);
    }
  }


  async function saveAvatarDefaultScene(groupId: string, sceneAssetId: string) {
    const group = groups.find((item) => item.id === groupId);
    if (!group) return;
    const scene = sceneAssets.find((asset) => asset.assetId === sceneAssetId);
    setError("");
    setNotice("");
    setIsWorking(true);
    try {
      await heygenApi.setAvatarDefaultScene(groupId, sceneAssetId);
      const nextGroups = groups.map((item) => item.id === groupId ? { ...item, defaultSceneAssetId: sceneAssetId } : item);
      setGroups(nextGroups);
      onAvatarGroupsChanged?.(nextGroups);
      setNotice(scene
        ? `Đã đặt “${scene.name}” làm khung cảnh mặc định cho avatar “${group.name}”.`
        : `Đã bỏ khung cảnh mặc định của avatar “${group.name}”.`);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Không thể lưu khung cảnh mặc định cho avatar.");
    } finally {
      setIsWorking(false);
    }
  }


  async function handleDeleteScene() {
    if (!pendingSceneDelete) return;
    const deletedAssetId = pendingSceneDelete.assetId;
    setError("");
    setIsWorking(true);
    try {
      await heygenApi.deleteSceneAsset(deletedAssetId);
      setPendingSceneDelete(null);
      await refreshData();
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : "Không thể xóa khung cảnh.");
    } finally {
      setIsWorking(false);
    }
  }

  function renderCreateVoiceForm(inModal: boolean) {
    const voiceInputDisabled = isWorking || isVoiceRecording || isStartingVoiceRecording;
    return (
      <form
        id={inModal ? "heygen-new-voice-panel" : undefined}
        onSubmit={handleCreateVoice}
        aria-busy={isWorking}
        className="space-y-4"
      >
        {inModal && selectedVoiceAvatarGroup && (
          <div className="flex items-center gap-3 rounded-xl border border-outline-variant bg-surface-container-low px-3.5 py-2.5">
            <div className="size-9 shrink-0 overflow-hidden rounded-full border border-outline-variant bg-surface-container-lowest">
              {selectedAvatarPreview ? (
                <img src={selectedAvatarPreview} alt="" className="size-full object-cover" />
              ) : (
                <div className="flex size-full items-center justify-center text-on-surface-variant">
                  <UserRound aria-hidden="true" className="size-4" />
                </div>
              )}
            </div>
            <p className="min-w-0 flex-1 text-pretty text-xs text-on-surface-variant">
              Giọng mới sẽ gắn làm mặc định cho avatar <strong className="font-semibold text-on-surface">“{selectedVoiceAvatarGroup.name}”</strong>
              {selectedVoiceAvatarGroup.defaultVoiceId ? " (sẽ thay giọng đang dùng)" : ""}.
            </p>
          </div>
        )}

        {inModal && error && (
          <p role="alert" className="rounded-xl border border-error/40 bg-error/10 p-3 text-sm text-on-surface">
            {error}
          </p>
        )}
        {inModal && notice && (
          <div className="rounded-xl border border-primary/30 bg-primary/5 p-3 text-sm text-on-surface">
            <p role="status">{notice}</p>
          </div>
        )}

        <fieldset className="space-y-2">
          <legend className="text-sm font-medium text-on-surface">Chế độ tạo</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            {([
              {
                value: "instant" as const,
                title: "Voice tức thì",
                description: "Tạo nhanh, chỉ cần 1 tệp ghi âm mẫu.",
                icon: AudioLines,
              },
              {
                value: "professional" as const,
                title: "Voice chuyên nghiệp",
                description: "Tối đa 10 tệp (~20 phút ghi âm sạch).",
                icon: Mic,
              },
            ]).map(({ value, title, description, icon: ModeIcon }) => {
              const selected = voiceMode === value;
              return (
                <button
                  key={value}
                  type="button"
                  aria-pressed={selected}
                  disabled={voiceInputDisabled}
                  onClick={() => {
                    setVoiceMode(value);
                    setVoiceFiles([]);
                    clearVoiceRecordingPreview();
                  }}
                  className={cn(
                    "flex items-start gap-3 rounded-xl border p-3.5 text-left focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60",
                    selected ? "border-primary bg-primary/5" : "border-outline-variant bg-surface-container-lowest hover:border-primary/60",
                  )}
                >
                  <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-full", selected ? "bg-primary text-on-primary" : "bg-surface-container-low text-on-surface-variant")}>
                    <ModeIcon aria-hidden="true" className="size-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold text-on-surface">{title}</span>
                    <span className="mt-0.5 block text-pretty text-xs text-on-surface-variant">{description}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </fieldset>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1.5 text-sm font-medium text-on-surface">
            Tên voice
            <input
              className={fieldClass}
              value={voiceName}
              onChange={(event) => setVoiceName(event.target.value)}
              placeholder="VD: Giọng dẫn chương trình"
              required
              maxLength={120}
            />
          </label>
          <label className="space-y-1.5 text-sm font-medium text-on-surface">
            Ngôn ngữ (mã tùy chọn)
            <input
              className={fieldClass}
              value={voiceLanguage}
              onChange={(event) => setVoiceLanguage(event.target.value)}
              placeholder="vi-VN"
            />
          </label>
        </div>

        <div className="space-y-3 rounded-2xl border border-dashed border-outline-variant bg-surface-container-low p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm font-semibold text-on-surface">Bản ghi âm mẫu</span>
            {voiceFiles.length > 0 && (
              <span role="status" className="rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-medium tabular-nums text-primary">
                Đã sẵn sàng {voiceFiles.length} tệp ghi âm.
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <label className={cn(buttonClass, "cursor-pointer rounded-full focus-within:outline-2 focus-within:outline-primary", voiceInputDisabled && "pointer-events-none opacity-60")}>
              <Upload className="size-4" aria-hidden="true" />
              <span>Tải tệp ghi âm</span>
              <input
                className="sr-only"
                type="file"
                accept="audio/mpeg,audio/wav,audio/mp4,audio/webm,.mp3,.wav,.m4a"
                multiple={voiceMode === "professional"}
                aria-label="Tệp ghi âm"
                disabled={voiceInputDisabled}
                onChange={(event) => {
                  setVoiceFiles(Array.from(event.target.files || []));
                  clearVoiceRecordingPreview();
                }}
                aria-describedby="heygen-voice-recording-help"
              />
            </label>
            <button
              type="button"
              className={cn(isVoiceRecording ? buttonClass : primaryButtonClass, "rounded-full")}
              aria-pressed={isVoiceRecording}
              disabled={isWorking || isLoading || isStartingVoiceRecording || (!isVoiceRecording && voiceMode === "professional" && voiceFiles.length >= 10)}
              onClick={() => isVoiceRecording ? stopVoiceRecording() : void startVoiceRecording()}
            >
              {isVoiceRecording ? <Square className="size-4" aria-hidden="true" /> : <Mic className="size-4" aria-hidden="true" />}
              {isVoiceRecording ? "Dừng thu âm" : isStartingVoiceRecording ? "Đang kết nối micro..." : "Thu âm trực tiếp"}
            </button>
          </div>
          {isVoiceRecording && (
            <p role="status" aria-live="polite" className="text-sm font-medium text-primary">
              Đang thu âm qua micro. Chọn “Dừng thu âm” khi đã xong.
            </p>
          )}
          {voiceFiles.length > 0 && (
            <ul aria-label="Danh sách tệp ghi âm đã chọn" className="space-y-1.5">
              {voiceFiles.map((file, index) => (
                <li
                  key={`${file.name}-${file.lastModified}-${index}`}
                  className="flex items-center justify-between gap-2 rounded-xl border border-outline-variant bg-surface-container-lowest px-3 py-2 text-xs"
                >
                  <span className="min-w-0 flex-1 truncate font-medium text-on-surface" title={file.name}>{file.name}</span>
                  {formatBytes(file.size) && <span className="shrink-0 tabular-nums text-on-surface-variant">{formatBytes(file.size)}</span>}
                  <button
                    type="button"
                    aria-label={`Xóa tệp ${file.name}`}
                    disabled={voiceInputDisabled}
                    onClick={() => {
                      setVoiceFiles((current) => current.filter((_, itemIndex) => itemIndex !== index));
                      if (voiceFiles.length <= 1) clearVoiceRecordingPreview();
                    }}
                    className="flex size-6 shrink-0 items-center justify-center rounded-full text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-50"
                  >
                    <X aria-hidden="true" className="size-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          {voiceRecordingPreviewUrl && (
            <audio className="w-full" controls aria-label="Nghe thử bản ghi voice" src={voiceRecordingPreviewUrl}>
              Trình phát âm thanh không khả dụng.
            </audio>
          )}
          <p id="heygen-voice-recording-help" className="text-pretty text-xs text-on-surface-variant">
            Hỗ trợ MP3, WAV, M4A, WEBM. Tải tệp lên hoặc thu âm trực tiếp bằng micro; quyền dùng phụ thuộc gói HeyGen.
          </p>
        </div>

        {voiceStatus && (
          <div className="space-y-2 rounded-xl border border-outline-variant bg-surface-container-low p-3.5 text-sm">
            <p>Trạng thái: <strong>{voiceStatus.state}</strong></p>
            {pendingVoiceAvatarGroup && (
              <p className="text-pretty text-on-surface-variant">
                Khi sẵn sàng, voice sẽ thành voice mặc định của avatar “{pendingVoiceAvatarGroup.name}”{pendingVoiceAvatarGroup.defaultVoiceId ? " và thay voice hiện tại" : ""}.
              </p>
            )}
            {voiceStatus.previewAudioUrl && (
              <audio className="w-full" controls src={voiceStatus.previewAudioUrl}>
                Trình phát âm thanh không khả dụng.
              </audio>
            )}
            {isActiveVoiceState(voiceStatus.state) && pendingVoiceAvatarGroupId && (
              <button type="button" className={buttonClass} disabled={isWorking} onClick={() => void assignVoiceToAvatar(voiceId, pendingVoiceAvatarGroupId)}>
                Gắn voice vào avatar
              </button>
            )}
          </div>
        )}

        <div className={cn("flex flex-wrap items-center gap-2", inModal && "justify-between border-t border-outline-variant pt-4")}>
          <div className="flex flex-wrap items-center gap-2">
            {voiceId && (
              <button type="button" className={cn(buttonClass, "rounded-full")} disabled={isWorking} onClick={() => void refreshVoiceStatus()}>
                <RefreshCw className="size-4" aria-hidden="true" /> Làm mới trạng thái
              </button>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {inModal && (
              <button
                type="button"
                className={cn(buttonClass, "rounded-full px-4")}
                disabled={locked}
                onClick={() => setIsAddingVoice(false)}
              >
                Hủy
              </button>
            )}
            <button
              type="submit"
              className={cn(primaryButtonClass, "rounded-full px-5")}
              disabled={isWorking || isLoading || isVoiceRecording || isStartingVoiceRecording}
            >
              <Volume2 className="size-4" aria-hidden="true" />
              {isWorking ? "Đang xử lý..." : "Tạo voice"}
            </button>
          </div>
        </div>
      </form>
    );
  }

  const content = (
    <>
      <div hidden={!gallery} className="space-y-5">
        {!hideGalleryTitle && (
          <div className="flex flex-wrap items-center gap-3">
            <h3 className="border-b-4 border-primary px-1 py-2 text-balance text-lg font-bold">Avatar của tôi</h3>
            <button type="button" className={cn(primaryButtonClass, "sm:ml-auto rounded-full bg-on-surface text-surface")} onClick={event => openAvatar(event.currentTarget)}>
              <UserPlus aria-hidden="true" className="size-5" /> Avatar mới
            </button>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <label className="relative min-w-44 flex-1">
            <Search aria-hidden="true" className="absolute left-3 top-3 size-4 text-on-surface-variant" />
            <input type="search" aria-label="Tìm kiếm avatar" placeholder="Tìm kiếm" className={cn(fieldClass, "rounded-xl pl-9 focus:ring-2 focus:ring-primary")} value={query} onChange={event => setQuery(event.target.value)} />
          </label>
          <div className="flex rounded-full border border-outline-variant bg-surface-container-low p-1">
            {(["Lưới", "Danh sách"] as const).map((label, index) => {
              const Icon = index ? List : LayoutGrid;
              const active = list === Boolean(index);
              return <button key={label} type="button" aria-pressed={active} onClick={() => setList(Boolean(index))}
                className={cn(buttonClass, "min-h-8 rounded-full border-transparent bg-transparent text-xs", active && "bg-surface-container-lowest shadow-sm")}>
                <Icon aria-hidden="true" className="size-4" />{label}
              </button>;
            })}
          </div>
          {hideGalleryTitle && (
            <button type="button" className={cn(primaryButtonClass, "rounded-full bg-on-surface text-surface")} onClick={event => openAvatar(event.currentTarget)}>
              <UserPlus aria-hidden="true" className="size-5" /> Avatar mới
            </button>
          )}
        </div>
        {isLoading ? (
          <div role="status" aria-label="Đang tải danh sách avatar">
            {list ? (
              <ul className="divide-y divide-outline-variant/45">
                {[0, 1, 2, 3, 4].map((idx) => (
                  <li key={idx} className="flex items-center gap-5 py-4">
                    <div className="flex w-64 shrink-0 items-center gap-4 sm:w-72">
                      <span
                        className="heygen-skeleton-shimmer size-20 shrink-0 rounded-full"
                        style={{ animationDelay: `${idx * 90}ms` }}
                      />
                      <div className="min-w-0 flex-1 space-y-2">
                        <span
                          className="heygen-skeleton-shimmer block h-4 w-36 rounded-full"
                          style={{ animationDelay: `${idx * 90}ms` }}
                        />
                        <span
                          className="heygen-skeleton-shimmer block h-3 w-16 rounded-full"
                          style={{ animationDelay: `${idx * 90 + 60}ms` }}
                        />
                      </div>
                    </div>
                    <div className="flex items-center gap-2.5">
                      {[0, 1, 2, 3].map((tile) => (
                        <span
                          key={tile}
                          className="heygen-skeleton-shimmer size-20 shrink-0 rounded-2xl"
                          style={{ animationDelay: `${idx * 90 + tile * 50}ms` }}
                        />
                      ))}
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <ul className="grid gap-x-6 gap-y-9 md:grid-cols-2 lg:grid-cols-3">
                {[0, 1, 2, 3, 4, 5].map((idx) => (
                  <li key={idx} className="space-y-3">
                    <div
                      className="heygen-skeleton-shimmer aspect-[16/10] w-full rounded-2xl"
                      style={{ animationDelay: `${idx * 100}ms` }}
                    />
                    <div className="space-y-2 px-0.5">
                      <span
                        className="heygen-skeleton-shimmer block h-4 w-1/2 rounded-full"
                        style={{ animationDelay: `${idx * 100 + 60}ms` }}
                      />
                      <span
                        className="heygen-skeleton-shimmer block h-3 w-1/3 rounded-full"
                        style={{ animationDelay: `${idx * 100 + 120}ms` }}
                      />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : visibleGroups.length ? (
          <ul className={cn("grid", list ? "divide-y divide-outline-variant" : "gap-x-6 gap-y-9 md:grid-cols-2 lg:grid-cols-3")}>
            {visibleGroups.map(group => {
              const images = Array.from(previews.get(group.id) ?? []);
              const groupLooks = activeAvatarList.filter((look) => look.groupId === group.id);
              const lookCount = Math.max(groupLooks.length, images.length);
              const primaryLookId =
                (defaultLookByGroup[group.id] && groupLooks.some((look) => look.id === defaultLookByGroup[group.id])
                  ? defaultLookByGroup[group.id]
                  : groupLooks[0]?.id) || group.id;
              const isFavoriteGroup = favoriteGroupSet.has(group.id);
              const isMenuOpen = openGroupMenuId === group.id;
              return (
                <li
                  key={group.id}
                  className={cn(
                    "group/card relative min-w-0",
                    isMenuOpen ? "z-30" : "z-0 hover:z-20",
                    list && "flex items-center gap-5 py-4 transition-colors hover:bg-surface-container-low/35",
                  )}
                >
                  {list ? (
                    <>
                      {/* Left: circular avatar + bold name + look count */}
                      <button
                        type="button"
                        aria-label={group.name}
                        onClick={event => openAvatar(event.currentTarget, group)}
                        className="group flex w-60 shrink-0 cursor-pointer items-center gap-4 rounded-2xl text-left focus-visible:outline-2 focus-visible:outline-primary sm:w-72"
                      >
                        <span className="relative size-20 shrink-0 overflow-hidden rounded-full bg-surface-container-low ring-1 ring-black/5">
                          {images[0] || group.previewImage ? (
                            <img
                              loading="lazy"
                              src={images[0] || group.previewImage}
                              alt=""
                              className="size-full object-cover object-top transition-transform duration-300 group-hover:scale-105"
                            />
                          ) : (
                            <span className="grid size-full place-items-center text-on-surface-variant">
                              <UserRound aria-hidden="true" className="size-7" />
                            </span>
                          )}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-base font-bold text-on-surface">{group.name}</span>
                          {lookCount > 0 && (
                            <span className="mt-0.5 block text-xs text-on-surface-variant">{lookCount} kiểu</span>
                          )}
                        </span>
                      </button>

                      {/* Middle/Right: "+" add-look square + horizontal strip of look thumbnails */}
                      <div className="flex min-w-0 flex-1 items-center gap-2.5 overflow-x-auto py-0.5">
                        <button
                          type="button"
                          aria-label={`Thêm diện mạo mới cho ${group.name}`}
                          onClick={(event) => {
                            openAvatar(event.currentTarget, group);
                            setAvatarType("photo");
                            setAvatarFiles([]);
                            setNewLookModalStep("choose");
                            setIsAddingLook(true);
                          }}
                          className="inline-flex size-20 shrink-0 cursor-pointer items-center justify-center rounded-2xl border border-outline-variant/65 bg-surface-container-lowest/80 text-on-surface-variant transition-colors hover:border-outline-variant hover:bg-surface-container-low hover:text-on-surface focus-visible:outline-2 focus-visible:outline-primary"
                        >
                          <Plus aria-hidden="true" className="size-5 stroke-[1.75]" />
                        </button>

                        {(images.length > 0 ? images : groupLooks.map((l) => l.previewImage).filter(Boolean)).map((imgUrl, idx) => (
                          <button
                            key={`${group.id}-tile-${idx}`}
                            type="button"
                            aria-label={`Xem diện mạo ${idx + 1} của ${group.name}`}
                            onClick={event => openAvatar(event.currentTarget, group)}
                            className="group/tile relative size-20 shrink-0 cursor-pointer overflow-hidden rounded-2xl bg-surface-container-low ring-1 ring-black/5 focus-visible:outline-2 focus-visible:outline-primary"
                          >
                            <img
                              loading="lazy"
                              src={imgUrl}
                              alt=""
                              className="size-full object-cover object-top transition-transform duration-200 group-hover/tile:scale-105"
                            />
                            {canCreateAvatarConsent(group) && (
                              <span className="absolute inset-0 flex flex-col items-center justify-center gap-1 bg-black/55 text-white">
                                <AlertCircle aria-hidden="true" className="size-5 stroke-[2]" />
                                <span className="text-[11px] font-semibold">Xác minh</span>
                              </span>
                            )}
                          </button>
                        ))}
                      </div>
                    </>
                  ) : (
                    <button
                      type="button"
                      aria-label={group.name}
                      onClick={event => openAvatar(event.currentTarget, group)}
                      className="group block w-full rounded-2xl text-left focus-visible:outline-2 focus-visible:outline-primary"
                    >
                      <span className="grid aspect-4/3 w-full transform-gpu grid-cols-8 grid-rows-2 gap-1 overflow-hidden rounded-2xl will-change-transform transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-[1.05] group-hover:shadow-lg group-focus-visible:scale-[1.05] motion-reduce:transition-none motion-reduce:group-hover:scale-100">
                        {[0, 1, 2].map(index => (
                          <span key={index} className={cn("relative grid place-items-center overflow-hidden bg-surface-container-low text-on-surface-variant", index ? "col-span-3" : "col-span-5 row-span-2")}>
                            {images[index] ? <img loading="lazy" src={images[index]} alt="" className="absolute size-full object-cover object-top" /> : <UserRound aria-hidden="true" className="size-6" />}
                            {index === 0 && canCreateAvatarConsent(group) && (
                              <span className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 bg-black/55 text-white">
                                <AlertCircle aria-hidden="true" className="size-8 stroke-[2]" />
                                <span className="text-sm font-semibold">Xác minh</span>
                              </span>
                            )}
                          </span>
                        ))}
                      </span>
                      <span className="mt-3 block min-w-0 px-1 pr-24">
                        <span className="block truncate text-lg font-bold text-on-surface">{group.name}</span>
                        {lookCount > 0 && (
                          <span className="mt-0.5 block text-xs text-on-surface-variant">{lookCount} kiểu</span>
                        )}
                      </span>
                    </button>
                  )}

                  <div
                    data-avatar-group-menu
                    className={cn(
                      "flex shrink-0 items-center gap-1 transition-opacity duration-100",
                      list ? "relative pr-2" : "absolute bottom-1 right-1",
                      isMenuOpen || isFavoriteGroup
                        ? "opacity-100"
                        : "opacity-0 group-hover/card:opacity-100 group-focus-within/card:opacity-100",
                    )}
                  >
                      {/* 1. 3-dot More menu */}
                      <div className="relative">
                        <button
                          type="button"
                          aria-label="Thêm"
                          aria-haspopup="menu"
                          aria-expanded={isMenuOpen}
                          onClick={(event) => {
                            event.stopPropagation();
                            setOpenGroupMenuId((current) => (current === group.id ? null : group.id));
                          }}
                          className={cn(
                            "group/btn relative inline-flex size-7 cursor-pointer items-center justify-center rounded-full text-on-surface-variant transition-colors hover:bg-surface-container-low hover:text-on-surface focus-visible:outline-2 focus-visible:outline-primary",
                            isMenuOpen && "bg-surface-container-low text-on-surface",
                            !isMenuOpen && isFavoriteGroup && "opacity-0 group-hover/card:opacity-100 group-focus-within/card:opacity-100",
                          )}
                        >
                          <HeyGenMoreDotsIcon className="size-4" />
                          {!isMenuOpen && (
                            <span
                              role="tooltip"
                              className="pointer-events-none absolute bottom-full left-1/2 mb-1.5 -translate-x-1/2 whitespace-nowrap rounded-lg bg-neutral-900 px-2.5 py-1 text-[11px] font-medium text-white opacity-0 shadow-md transition-opacity duration-75 group-hover/btn:opacity-100"
                            >
                              Thêm
                            </span>
                          )}
                        </button>

                        {isMenuOpen && (
                          <div
                            role="menu"
                            aria-label={`Tùy chọn cho ${group.name}`}
                            className="absolute right-0 top-full z-40 mt-2 w-max min-w-56 rounded-2xl border border-outline-variant/60 bg-surface-container-lowest p-1.5 text-[13px] font-normal text-on-surface shadow-[0_12px_32px_-8px_rgba(15,23,42,0.18)]"
                          >
                            <button
                              type="button"
                              role="menuitem"
                              onClick={(event) => {
                                event.stopPropagation();
                                setOpenGroupMenuId(null);
                                openEditGroupModal(group);
                              }}
                              className="flex w-full cursor-pointer items-center gap-2.5 whitespace-nowrap rounded-xl px-3 py-2 text-left text-[13px] font-normal text-on-surface transition-colors hover:bg-surface-container-low"
                            >
                              <SquarePen aria-hidden="true" className="size-4 shrink-0 stroke-[1.75] text-on-surface-variant" />
                              <span>Chỉnh sửa</span>
                            </button>
                            <button
                              type="button"
                              role="menuitem"
                              onClick={(event) => {
                                event.stopPropagation();
                                setOpenGroupMenuId(null);
                                setPendingGroupDelete(group);
                              }}
                              className="flex w-full cursor-pointer items-center gap-2.5 whitespace-nowrap rounded-xl px-3 py-2 text-left text-[13px] font-normal text-on-surface transition-colors hover:bg-error/10 hover:text-error"
                            >
                              <Trash2 aria-hidden="true" className="size-4 shrink-0 stroke-[1.75]" />
                              <span>Xóa</span>
                            </button>
                            <div className="my-1 border-t border-outline-variant/60" />
                            <button
                              type="button"
                              role="menuitem"
                              onClick={async (event) => {
                                event.stopPropagation();
                                setOpenGroupMenuId(null);
                                try {
                                  await navigator.clipboard.writeText(group.id);
                                  showToast("Đã sao chép ID Avatar Identity");
                                } catch {
                                  showToast("Không thể sao chép ID Avatar Identity");
                                }
                              }}
                              className="flex w-full cursor-pointer items-center gap-2.5 whitespace-nowrap rounded-xl px-3 py-2 text-left text-[13px] font-normal text-on-surface transition-colors hover:bg-surface-container-low"
                            >
                              <Copy aria-hidden="true" className="size-4 shrink-0 stroke-[1.75] text-on-surface-variant" />
                              <span>Sao chép ID Avatar Identity</span>
                            </button>
                          </div>
                        )}
                      </div>

                      {/* 2. Tạo video với avatar này */}
                      {onUseInVideo && (
                        <button
                          type="button"
                          aria-label="Tạo video với avatar này"
                          onClick={(event) => {
                            event.stopPropagation();
                            setOpenGroupMenuId(null);
                            onUseInVideo(primaryLookId);
                          }}
                          className={cn(
                            "group/btn relative inline-flex size-7 cursor-pointer items-center justify-center rounded-full text-on-surface-variant transition-colors hover:bg-surface-container-low hover:text-on-surface focus-visible:outline-2 focus-visible:outline-primary",
                            !isMenuOpen && isFavoriteGroup && "opacity-0 group-hover/card:opacity-100 group-focus-within/card:opacity-100",
                          )}
                        >
                          <HeyGenCreateVideoIcon className="size-4" />
                          <span
                            role="tooltip"
                            className="pointer-events-none absolute bottom-full left-1/2 mb-1.5 -translate-x-1/2 whitespace-nowrap rounded-lg bg-neutral-900 px-2.5 py-1 text-[11px] font-medium text-white opacity-0 shadow-md transition-opacity duration-75 group-hover/btn:opacity-100"
                          >
                            Tạo video với avatar này
                          </span>
                        </button>
                      )}

                      {/* 3. Yêu thích (tim) */}
                      <button
                        type="button"
                        aria-label={isFavoriteGroup ? "Bỏ yêu thích" : "Yêu thích"}
                        aria-pressed={isFavoriteGroup}
                        onClick={(event) => {
                          event.stopPropagation();
                          toggleFavoriteGroup(group.id);
                        }}
                        className={cn(
                          "group/btn relative inline-flex size-7 cursor-pointer items-center justify-center rounded-full transition-colors hover:bg-surface-container-low focus-visible:outline-2 focus-visible:outline-primary",
                          isFavoriteGroup ? "text-rose-500" : "text-on-surface-variant hover:text-on-surface",
                        )}
                      >
                        <Heart aria-hidden="true" className={cn("size-4", isFavoriteGroup && "fill-current")} />
                        <span
                          role="tooltip"
                          className="pointer-events-none absolute bottom-full right-0 mb-1.5 whitespace-nowrap rounded-lg bg-neutral-900 px-2.5 py-1 text-[11px] font-medium text-white opacity-0 shadow-md transition-opacity duration-75 group-hover/btn:opacity-100"
                        >
                          {isFavoriteGroup ? "Bỏ yêu thích" : "Yêu thích"}
                        </span>
                      </button>
                  </div>
                </li>
              );
            })}
          </ul>
        ) : !error && <p role="status" className="py-10 text-center text-pretty text-on-surface-variant">{query ? "Không tìm thấy avatar. Hãy thử tên khác." : "Chưa có avatar. Chọn Avatar mới để bắt đầu."}</p>}
      </div>
      {gallery && error && <p id="heygen-resource-error" role="alert" className="rounded-md border border-error/40 bg-error/10 p-3 text-sm text-on-surface">{error}</p>}
      {gallery && notice && (
        <div className="space-y-2 rounded-md border border-primary/30 bg-primary/5 p-3 text-sm text-on-surface">
          <p role="status">{notice}</p>
        </div>
      )}
      {page === "create" && (
        <div className="space-y-7 py-3">
          <div className="flex items-center justify-between gap-3">
            <button
              type="button"
              autoFocus
              aria-label="Quay lại"
              title="Quay lại"
              disabled={locked}
              className="inline-flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-full border border-transparent bg-surface-container-low text-on-surface-variant transition-colors hover:bg-surface-container hover:text-on-surface focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60"
              onClick={handleBackToGallery}
            >
              <ChevronLeft aria-hidden="true" className="size-4" />
            </button>
            <div
              role="tablist"
              aria-label="Các bước tạo avatar mới"
              onKeyDown={(event) => {
                const currentIndex = managerTabs.findIndex((item) => item.value === tab);
                const direction = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
                const targetIndex = event.key === "Home" ? 0 : event.key === "End" ? managerTabs.length - 1 : direction ? (currentIndex + direction + managerTabs.length) % managerTabs.length : -1;
                if (targetIndex < 0) return;
                event.preventDefault();
                const nextTab = managerTabs[targetIndex].value;
                setTab(nextTab);
                tabRefs.current[nextTab]?.focus();
              }}
              className="flex flex-wrap items-start justify-center gap-2 sm:gap-3"
            >
              {([
                { value: "avatar" as const, label: "Diện mạo", icon: UserRound, done: Boolean(createdAvatarId) },
                { value: "voice" as const, label: "Giọng nói", icon: Mic, done: Boolean(voiceId) },
                { value: "scene" as const, label: "Khung cảnh", icon: Layers, done: false },
              ]).map(({ value, label, icon: StepIcon, done }, index) => {
                const active = tab === value;
                return (
                  <div key={value} className="flex items-center gap-2 sm:gap-3">
                    {index > 0 && (
                      <span aria-hidden="true" className="-mt-4 text-xs font-medium text-on-surface-variant/60">+</span>
                    )}
                    <button
                      ref={(element) => { tabRefs.current[value] = element; }}
                      id={`heygen-create-step-${value}`}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      aria-controls={`heygen-create-panel-${value}`}
                      tabIndex={active ? 0 : -1}
                      disabled={locked}
                      onClick={() => setTab(value)}
                      className="group flex cursor-pointer flex-col items-center gap-1.5 rounded-xl px-1 focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      <span
                        className={cn(
                          "relative flex size-10 items-center justify-center rounded-xl border border-dashed transition-colors",
                          active
                            ? "border-primary bg-primary/8 text-primary shadow-2xs"
                            : done
                              ? "border-primary/50 bg-primary/5 text-primary"
                              : "border-outline-variant/80 bg-surface-container-lowest text-on-surface-variant/75 group-hover:border-primary/60 group-hover:text-on-surface",
                        )}
                      >
                        <StepIcon aria-hidden="true" className="size-4" />
                        {done && (
                          <span className="absolute -right-1 -top-1 flex size-4 items-center justify-center rounded-full bg-primary text-on-primary">
                            <Check aria-hidden="true" className="size-2.5 stroke-[3]" />
                          </span>
                        )}
                      </span>
                      <span className={cn("text-[11px]", active ? "font-semibold text-on-surface" : "font-medium text-on-surface-variant/80")}>
                        {label}
                      </span>
                    </button>
                  </div>
                );
              })}
              <div className="flex items-center gap-2 sm:gap-3">
                <span aria-hidden="true" className="-mt-4 text-xs font-medium text-on-surface-variant/60">=</span>
                <div className="flex flex-col items-center gap-1.5 px-1">
                  <span
                    className={cn(
                      "flex size-10 items-center justify-center rounded-xl border border-dashed",
                      createdAvatarId
                        ? "border-primary bg-primary/8 text-primary"
                        : "border-outline-variant/80 bg-surface-container-lowest text-on-surface-variant/75",
                    )}
                  >
                    <Sparkles aria-hidden="true" className="size-4" />
                  </span>
                  <span className="text-[11px] font-medium text-on-surface-variant/80">Avatar</span>
                </div>
              </div>
            </div>
            <div aria-hidden="true" className="hidden size-9 shrink-0 sm:block" />
          </div>

          <div className="mx-auto w-full max-w-xl space-y-5">
            {!isAddingScene && error && (
              <p id="heygen-resource-error" role="alert" className="rounded-xl border border-error/40 bg-error/10 p-3 text-sm text-on-surface">
                {error}
              </p>
            )}
            {!isAddingScene && notice && (
              <div className="space-y-2 rounded-xl border border-primary/30 bg-primary/5 p-3 text-sm text-on-surface">
                <p role="status">{notice}</p>
                {deferredConsentGroupId && onOpenConsentManager && (
                  <button type="button" className={buttonClass} disabled={isWorking || isLoading} onClick={onOpenConsentManager}>
                    <ShieldCheck className="size-4" aria-hidden="true" />
                    Mở quản lý consent
                  </button>
                )}
              </div>
            )}

            <div id="heygen-create-panel-avatar" role="tabpanel" aria-labelledby="heygen-create-step-avatar" hidden={tab !== "avatar"}>
              {tab === "avatar" && (
                <form onSubmit={handleCreateAvatar} aria-busy={isWorking} className="space-y-5">
                  <div className="pt-2 text-center">
                    <h3 className="text-balance text-2xl font-bold text-on-surface sm:text-[28px]">
                      Chọn diện mạo đầu tiên cho avatar
                    </h3>
                  </div>

                  {avatarType === "prompt" ? (
                    <div className="space-y-4 rounded-2xl border border-primary/80 bg-surface-container-lowest p-5 shadow-[0_8px_28px_-12px_rgba(0,173,252,0.28)]">
                      <label className="block space-y-1.5 text-sm font-medium text-on-surface">
                        Mô tả avatar
                        <textarea
                          className="min-h-28 w-full rounded-xl border border-outline-variant bg-surface-container-lowest p-3 text-sm text-on-surface focus:border-primary focus:outline-none"
                          value={avatarPrompt}
                          onChange={(event) => setAvatarPrompt(event.target.value)}
                          placeholder="Mô tả ngoại hình, trang phục, ánh sáng và bối cảnh của avatar..."
                          required
                          maxLength={1000}
                        />
                      </label>
                      <div className="space-y-1.5">
                        <span className="block text-sm font-medium text-on-surface">Ảnh tham chiếu (không bắt buộc)</span>
                        <div className="flex flex-wrap items-center gap-2.5">
                          <label className={cn(buttonClass, "cursor-pointer rounded-full focus-within:outline-2 focus-within:outline-primary")}>
                            <Upload className="size-4" aria-hidden="true" />
                            <span>Tải lên</span>
                            <input
                              className="sr-only"
                              type="file"
                              accept="image/jpeg,image/png"
                              multiple
                              aria-label="Ảnh tham chiếu (không bắt buộc)"
                              aria-describedby="heygen-avatar-reference-help"
                              onChange={(event) => setAvatarReferenceFiles(Array.from(event.target.files || []))}
                            />
                          </label>
                          {avatarReferenceFiles.length > 0 && (
                            <span role="status" className="truncate text-xs text-on-surface-variant">
                              Đã chọn {avatarReferenceFiles.length} ảnh
                            </span>
                          )}
                        </div>
                        <span id="heygen-avatar-reference-help" className="block text-xs text-on-surface-variant">
                          Tối đa 3 ảnh tham chiếu.
                        </span>
                      </div>
                      <SelectedImagePreviews files={avatarReferenceFiles} label="Ảnh tham chiếu đã chọn" />
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <label
                        onDragOver={(event) => event.preventDefault()}
                        onDrop={(event) => {
                          event.preventDefault();
                          const dropped = Array.from(event.dataTransfer.files || []);
                          if (dropped.length > 0) setAvatarFiles(avatarType === "photo" ? dropped : [dropped[0]]);
                        }}
                        className="flex cursor-pointer flex-col items-center justify-center gap-3.5 rounded-2xl border border-primary/80 bg-surface-container-lowest px-6 py-14 text-center shadow-[0_8px_28px_-12px_rgba(0,173,252,0.28)] transition-colors hover:border-primary hover:bg-primary/[0.03] focus-within:outline-2 focus-within:outline-primary"
                      >
                        <span className="flex size-12 items-center justify-center rounded-xl bg-primary/10 text-primary">
                          <Upload aria-hidden="true" className="size-5" />
                        </span>
                        <span className="text-sm font-semibold text-on-surface">
                          {avatarType === "photo" ? "Tải lên ảnh ưa thích của bạn" : "Tải lên video training của bạn"}
                        </span>
                        {avatarFiles.length > 0 && (
                          <span role="status" className="rounded-full bg-primary/10 px-3 py-1 text-xs font-medium text-primary">
                            {avatarType === "photo" ? `Đã chọn ${avatarFiles.length} ảnh` : avatarFiles[0].name}
                          </span>
                        )}
                        <input
                          className="sr-only"
                          type="file"
                          accept={avatarType === "photo" ? "image/jpeg,image/png" : "video/mp4,video/webm"}
                          multiple={avatarType === "photo"}
                          aria-label={avatarType === "photo" ? "Ảnh avatar" : "Video training"}
                          onChange={(event) => setAvatarFiles(Array.from(event.target.files || []))}
                          aria-describedby="heygen-avatar-upload-help"
                        />
                      </label>
                      {avatarType === "photo" && <SelectedImagePreviews files={avatarFiles} label="Ảnh avatar đã chọn" />}
                    </div>
                  )}

                  <div className="flex items-center gap-3 px-6 text-xs text-on-surface-variant/80">
                    <span className="h-px flex-1 bg-outline-variant/70" aria-hidden="true" />
                    <span>Hoặc</span>
                    <span className="h-px flex-1 bg-outline-variant/70" aria-hidden="true" />
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    {([
                      { value: "photo" as const, label: "Tải ảnh chân dung", icon: Image },
                      { value: "digital_twin" as const, label: "Digital twin từ video", icon: Video },
                      { value: "prompt" as const, label: "Tạo từ mô tả AI", icon: Sparkles },
                    ])
                      .filter((option) => option.value !== avatarType)
                      .map(({ value, label, icon: OptionIcon }) => (
                        <button
                          key={value}
                          type="button"
                          disabled={isWorking}
                          onClick={() => {
                            setAvatarType(value);
                            setAvatarFiles([]);
                            setAvatarReferenceFiles([]);
                          }}
                          className="inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-outline-variant bg-surface-container-lowest px-4 text-xs font-medium text-on-surface transition-colors hover:border-primary hover:bg-surface-container-low focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60"
                        >
                          <OptionIcon aria-hidden="true" className="size-4 text-on-surface-variant" />
                          <span>{label}</span>
                        </button>
                      ))}
                  </div>

                  <div className="space-y-3 rounded-2xl border border-outline-variant/70 bg-surface-container-low/40 p-4">
                    <div className="grid gap-3 sm:grid-cols-2">
                      <label className="space-y-1.5 text-xs font-medium text-on-surface">
                        Tên avatar
                        <input
                          className={cn(fieldClass, "rounded-xl")}
                          value={avatarName}
                          onChange={(event) => setAvatarName(event.target.value)}
                          placeholder="VD: Minh — Người dẫn chương trình"
                          required
                          maxLength={120}
                        />
                      </label>
                      <div className="space-y-1.5 text-xs font-medium text-on-surface">
                        <span className="block">Cách tạo avatar</span>
                        <StyledSelect
                          ariaLabel="Cách tạo avatar"
                          className="h-10 rounded-xl"
                          value={avatarType}
                          options={[
                            { value: "photo", label: "Từ ảnh" },
                            { value: "digital_twin", label: "Digital twin từ video" },
                            { value: "prompt", label: "Từ mô tả" },
                          ]}
                          onChange={(nextValue) => {
                            setAvatarType(nextValue as typeof avatarType);
                            setAvatarFiles([]);
                            setAvatarReferenceFiles([]);
                          }}
                        />
                      </div>
                    </div>

                    <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
                      <div className="space-y-1.5 text-xs font-medium text-on-surface">
                        <span className="block">Nhóm avatar (không bắt buộc)</span>
                        <StyledSelect
                          ariaLabel="Nhóm avatar (không bắt buộc)"
                          className="h-10 rounded-xl"
                          value={avatarGroupId}
                          options={[
                            { value: "", label: "Tạo nhóm mới" },
                            ...groups.map((group) => ({ value: group.id, label: group.name })),
                          ]}
                          onChange={setAvatarGroupId}
                        />
                      </div>
                      {canRequestConsentForSelectedGroup && (
                        <button type="button" className={cn(buttonClass, "rounded-full px-4")} disabled={isWorking || isLoading} onClick={() => void handleCreateConsent()}>
                          Tạo link consent
                        </button>
                      )}
                    </div>
                  </div>

                  <p id="heygen-avatar-upload-help" className="text-center text-pretty text-xs text-on-surface-variant">
                    {avatarType === "digital_twin"
                      ? "Digital twin tạo từ video cần consent; ERP sẽ hỏi trước khi gửi link xác nhận. Tối đa 50 MB mỗi tệp."
                      : "Tối đa 50 MB mỗi tệp; ảnh tối đa 32 MB. Với Photo Avatar, mỗi ảnh sẽ tạo một look trong cùng nhóm."}
                  </p>

                  {selectedGroupConsentFeedback && (
                    <div role="status" aria-live="polite" className="rounded-xl border border-primary/30 bg-primary/5 p-3 text-sm text-on-surface">
                      <p className="text-pretty">{selectedGroupConsentFeedback}</p>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-outline-variant pt-4">
                    <div className="flex items-center gap-2">
                      <button type="submit" className={cn(primaryButtonClass, "rounded-full px-5")} disabled={isWorking || isLoading}>
                        <Upload className="size-4" aria-hidden="true" />
                        {isWorking ? "Đang gửi..." : "Tạo avatar"}
                      </button>
                      {createdAvatarId && (
                        <span className="inline-flex items-center gap-1 text-sm text-on-surface-variant">
                          <Check className="size-4 text-primary" aria-hidden="true" />
                          Đã gửi yêu cầu
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      disabled={locked}
                      onClick={() => setTab("voice")}
                      className={cn(buttonClass, "rounded-full px-4")}
                    >
                      <span>Tiếp tục: Giọng nói</span>
                      <ArrowRight aria-hidden="true" className="size-4" />
                    </button>
                  </div>
                </form>
              )}
            </div>

            <div id="heygen-create-panel-voice" role="tabpanel" aria-labelledby="heygen-create-step-voice" hidden={tab !== "voice"}>
              {tab === "voice" && (
                <div className="space-y-5">
                  <div className="space-y-1 text-center">
                    <h3 className="text-balance text-2xl font-bold text-on-surface sm:text-3xl">
                      Thiết lập giọng nói cho avatar
                    </h3>
                    <p className="text-pretty text-sm text-on-surface-variant">
                      Tải bản ghi âm mẫu hoặc thu âm trực tiếp để tạo giọng nói riêng.
                    </p>
                  </div>
                  <div className="rounded-2xl border border-primary/80 bg-surface-container-lowest p-5 shadow-[0_8px_28px_-12px_rgba(0,173,252,0.22)] sm:p-6">
                    {renderCreateVoiceForm(false)}
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-outline-variant pt-4">
                    <button type="button" disabled={locked} onClick={() => setTab("avatar")} className={cn(buttonClass, "rounded-full px-4")}>
                      <ArrowLeft aria-hidden="true" className="size-4" />
                      <span>Quay lại: Diện mạo</span>
                    </button>
                    <button type="button" disabled={locked} onClick={() => setTab("scene")} className={cn(buttonClass, "rounded-full px-4")}>
                      <span>Tiếp tục: Khung cảnh</span>
                      <ArrowRight aria-hidden="true" className="size-4" />
                    </button>
                  </div>
                </div>
              )}
            </div>

            <div id="heygen-create-panel-scene" role="tabpanel" aria-labelledby="heygen-create-step-scene" hidden={tab !== "scene"}>
              {tab === "scene" && (
                <div className="space-y-5">
                  <div className="space-y-1 text-center">
                    <h3 className="text-balance text-2xl font-bold text-on-surface sm:text-3xl">
                      Chọn khung cảnh nền cho avatar
                    </h3>
                    <p className="text-pretty text-sm text-on-surface-variant">
                      Tải lên ảnh hoặc video nền dùng chung cho các video của doanh nghiệp.
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-haspopup="dialog"
                    disabled={isWorking || isLoading}
                    onClick={() => {
                      clearSceneUpload();
                      setError("");
                      setNotice("");
                      setSetUploadedSceneAsDefault(false);
                      setIsAddingScene(true);
                    }}
                    className="flex w-full cursor-pointer flex-col items-center justify-center gap-3.5 rounded-2xl border border-primary/80 bg-surface-container-lowest px-6 py-14 text-center shadow-[0_8px_28px_-12px_rgba(0,173,252,0.28)] transition-colors hover:border-primary hover:bg-primary/[0.03] focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    <span className="flex size-12 items-center justify-center rounded-xl bg-primary/10 text-primary">
                      <Upload aria-hidden="true" className="size-5" />
                    </span>
                    <span className="text-sm font-semibold text-on-surface">Tải lên khung cảnh ưa thích của bạn</span>
                    <span className="text-xs text-on-surface-variant">Hỗ trợ JPG, PNG, MP4, WEBM</span>
                  </button>
                  {sceneAssets.length > 0 && (
                    <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      {sceneAssets.map((asset) => {
                        const isVideoScene = Boolean(asset.url && asset.mimeType.startsWith("video/"));
                        return (
                          <li key={asset.assetId} className="relative z-0 min-w-0 hover:z-20">
                            <div className="group relative aspect-4/3 w-full transform-gpu overflow-hidden rounded-2xl border border-outline-variant bg-surface-container-low will-change-transform transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] hover:scale-[1.05] hover:border-primary/60 hover:shadow-lg motion-reduce:transition-none motion-reduce:hover:scale-100">
                              {asset.url && asset.mimeType.startsWith("image/") ? (
                                <img src={asset.url} alt={`Xem trước khung cảnh ${asset.name}`} loading="lazy" className="size-full object-cover" />
                              ) : isVideoScene ? (
                                <video src={asset.url} controls preload="metadata" aria-label={`Xem trước khung cảnh ${asset.name}`} className="size-full object-cover" />
                              ) : (
                                <div className="flex size-full items-center justify-center text-on-surface-variant">
                                  <Image aria-hidden="true" className="size-8" />
                                </div>
                              )}
                              <button
                                type="button"
                                aria-label={`Xóa khung cảnh ${asset.name}`}
                                title={`Xóa ${asset.name}`}
                                className={cn(buttonClass, "absolute right-2.5 top-2.5 size-9 min-h-9 rounded-full bg-surface-container-lowest/90 p-0 text-error shadow-sm")}
                                disabled={isWorking}
                                onClick={() => setPendingSceneDelete(asset)}
                              >
                                <Trash2 className="size-4" aria-hidden="true" />
                              </button>
                              <div
                                className={cn(
                                  "pointer-events-none absolute flex items-center gap-2 bg-black/55 px-3 py-2 text-white",
                                  isVideoScene ? "left-2.5 top-2.5 max-w-[calc(100%-4rem)] rounded-full" : "inset-x-0 bottom-0",
                                )}
                              >
                                <span className="truncate text-sm font-semibold">{asset.name}</span>
                                {!isVideoScene && formatBytes(asset.sizeBytes) && (
                                  <span className="ml-auto shrink-0 text-xs tabular-nums text-white/80">{formatBytes(asset.sizeBytes)}</span>
                                )}
                              </div>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-outline-variant pt-4">
                    <button type="button" disabled={locked} onClick={() => setTab("voice")} className={cn(buttonClass, "rounded-full px-4")}>
                      <ArrowLeft aria-hidden="true" className="size-4" />
                      <span>Quay lại: Giọng nói</span>
                    </button>
                    <button type="button" disabled={locked} onClick={handleBackToGallery} className={cn(primaryButtonClass, "rounded-full px-5")}>
                      Hoàn tất
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
      {detail && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              autoFocus
              aria-label="Quay lại"
              title="Quay lại"
              disabled={locked}
              className={cn(buttonClass, "size-10 min-h-10 rounded-full p-0")}
              onClick={handleBackToGallery}
            >
              <ArrowLeft aria-hidden="true" className="size-4" />
            </button>
            <nav aria-label="Đường dẫn avatar" className="flex min-w-0 items-center gap-2 text-sm">
              <button
                type="button"
                disabled={locked}
                onClick={handleBackToGallery}
                className="shrink-0 font-medium text-on-surface-variant hover:text-on-surface focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60"
              >
                Avatar của tôi
              </button>
              <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-on-surface-variant" />
              <span className="truncate font-semibold text-on-surface">
                {detail ? selectedAvatarDisplayName : "Avatar mới"}
              </span>
            </nav>
          </div>

          <div className={cn(detail ? "grid gap-7 md:grid-cols-[15.5rem_minmax(0,1fr)] md:items-start" : "space-y-4")}>
            {detail && (
              <aside aria-label="Thông tin avatar" className="flex flex-col items-center gap-4 pt-1">
                <div className="group relative size-44 overflow-hidden rounded-full border border-outline-variant bg-surface-container-low shadow-xs sm:size-48">
                  {selectedAvatarPreview ? (
                    <img src={selectedAvatarPreview} alt="" className="size-full transform-gpu object-cover object-top will-change-transform transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-[1.08] motion-reduce:transition-none motion-reduce:group-hover:scale-100" />
                  ) : (
                    <div className="flex size-full items-center justify-center text-on-surface-variant">
                      <UserRound aria-hidden="true" className="size-16" />
                    </div>
                  )}
                </div>
                <h3 className="w-full truncate text-balance text-center text-2xl font-bold text-on-surface">
                  {selectedAvatarDisplayName}
                </h3>
                {onUseInVideo && selectedAvatarIdForVideo && (
                  <button
                    type="button"
                    disabled={locked}
                    onClick={() => {
                      if (selectedAvatarLookItems.length > 0) {
                        setIsUseInVideoModalOpen(true);
                      } else {
                        onUseInVideo(selectedAvatarIdForVideo);
                      }
                    }}
                    className={cn(primaryButtonClass, "min-h-11 w-full rounded-full bg-on-surface text-surface shadow-xs")}
                  >
                    <HeyGenCreateVideoIcon className="size-4" />
                    Dùng trong video
                  </button>
                )}
                {!canRequestConsentForSelectedGroup && selectedGroupConsentFeedback && (
                  <div role="status" aria-live="polite" className="w-full rounded-xl border border-primary/30 bg-primary/5 p-3 text-xs text-on-surface">
                    <p className="text-pretty">{selectedGroupConsentFeedback}</p>
                  </div>
                )}
                {!selectedGroupHasAcceptedConsent && selectedAvatarGroup && !canRequestConsentForSelectedGroup && !selectedGroupConsentFeedback && (
                  <p className="text-center text-pretty text-xs text-on-surface-variant">Chỉ digital twin tạo từ video mới cần consent.</p>
                )}
              </aside>
            )}

            <div className="min-w-0 space-y-5">
              <div role="tablist" aria-label="Tài nguyên avatar" onKeyDown={(event) => {
                const currentIndex = managerTabs.findIndex((item) => item.value === tab);
                const direction = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
                const targetIndex = event.key === "Home" ? 0 : event.key === "End" ? managerTabs.length - 1 : direction ? (currentIndex + direction + managerTabs.length) % managerTabs.length : -1;
                if (targetIndex < 0) return;
                event.preventDefault();
                const nextTab = managerTabs[targetIndex].value;
                setTab(nextTab);
                tabRefs.current[nextTab]?.focus();
              }} className="flex overflow-x-auto border-b border-outline-variant">
                {managerTabs.map(({ value, label, icon: Icon }) => (
                  <button
                    key={value}
                    ref={(element) => { tabRefs.current[value] = element; }}
                    id={`heygen-resource-tab-${value}`}
                    type="button"
                    role="tab"
                    aria-selected={tab === value}
                    aria-controls={`heygen-resource-panel-${value}`}
                    tabIndex={tab === value ? 0 : -1}
                    disabled={locked}
                    onClick={() => setTab(value)}
                    className={cn(
                      "inline-flex min-h-12 flex-1 shrink-0 cursor-pointer items-center justify-center gap-2 border-b-[3px] border-transparent px-4 text-sm font-semibold text-on-surface-variant transition-colors hover:text-on-surface focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60 sm:px-6",
                      tab === value && "border-primary text-on-surface",
                    )}
                  >
                    <Icon aria-hidden="true" className="size-4" />
                    {label}
                  </button>
                ))}
              </div>
              {!(detail && isAddingVoice) && !isAddingScene && error && <p id="heygen-resource-error" role="alert" className="rounded-md border border-error/40 bg-error/10 p-3 text-sm text-on-surface">{error}</p>}
              {!(detail && isAddingVoice) && !isAddingScene && notice && (
                <div className="space-y-2 rounded-md border border-primary/30 bg-primary/5 p-3 text-sm text-on-surface">
                  <p role="status">{notice}</p>
                  {deferredConsentGroupId && onOpenConsentManager && (
                    <button type="button" className={buttonClass} disabled={isWorking || isLoading} onClick={onOpenConsentManager}>
                      <ShieldCheck className="size-4" aria-hidden="true" />
                      Mở quản lý consent
                    </button>
                  )}
                </div>
              )}

              <div id="heygen-resource-panel-avatar" role="tabpanel" aria-labelledby="heygen-resource-tab-avatar" tabIndex={0} hidden={tab !== "avatar"}>
                {tab === "avatar" && (
                  <div className="space-y-5">
                    {detail && (
                      <section aria-labelledby="heygen-looks-title" className="space-y-4">
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                          <h4 id="heygen-looks-title" className="sr-only">Diện mạo</h4>
                          <p className="text-pretty text-sm text-on-surface-variant">
                            Cách {selectedAvatarDisplayName} xuất hiện trong video. Tạo diện mạo với mọi trang phục và phông nền.
                          </p>
                        </div>
                        {canRequestConsentForSelectedGroup && (
                          <div className="flex flex-wrap items-center justify-between gap-3 rounded-full bg-[#FFF3EC] px-3.5 py-2.5">
                            <div className="flex items-center gap-3 pl-0.5">
                              <span
                                aria-hidden="true"
                                className="flex size-7 shrink-0 items-center justify-center rounded-full bg-[#FF6B1A] text-sm font-bold text-white"
                              >
                                !
                              </span>
                              <span className="text-sm font-semibold text-on-surface">
                                Xác minh danh tính để dùng avatar này
                              </span>
                            </div>
                            <button
                              type="button"
                              disabled={isWorking || isLoading}
                              onClick={() => void handleCreateConsent()}
                              className="landing-rainbow-card inline-flex min-h-9 shrink-0 cursor-pointer items-center justify-center rounded-full bg-surface-container-lowest px-5 text-xs font-semibold text-on-surface shadow-2xs focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60"
                            >
                              Xác minh ngay
                            </button>
                          </div>
                        )}
                        <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
                          <li className="min-w-0">
                            <button
                              type="button"
                              aria-haspopup="dialog"
                              aria-expanded={isAddingLook}
                              disabled={locked}
                              onClick={() => {
                                setAvatarType("photo");
                                setAvatarFiles([]);
                                setNewLookModalStep("choose");
                                setIsAddingLook(true);
                              }}
                              className="heygen-new-look-card group relative flex aspect-[3/4] w-full flex-col items-center justify-center gap-2 overflow-hidden rounded-2xl text-center focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60"
                            >
                              {selectedAvatarPreview && (
                                <img
                                  src={selectedAvatarPreview}
                                  alt=""
                                  aria-hidden="true"
                                  className={cn(
                                    "pointer-events-none absolute inset-0 size-full scale-105 object-cover object-top transition-[opacity,filter] duration-300 ease-out",
                                    isAddingLook
                                      ? "opacity-45 blur-[3px]"
                                      : "opacity-25 blur-[6px] group-hover:opacity-45 group-hover:blur-[3px] group-focus-visible:opacity-45 group-focus-visible:blur-[3px]",
                                  )}
                                />
                              )}
                              <span
                                aria-hidden="true"
                                className={cn(
                                  "pointer-events-none absolute inset-0 transition-colors duration-300 ease-out",
                                  isAddingLook
                                    ? "bg-surface-container-lowest/20"
                                    : "bg-surface-container-lowest/35 group-hover:bg-surface-container-lowest/20 group-focus-visible:bg-surface-container-lowest/20",
                                )}
                              />
                              <span className="relative flex flex-col items-center justify-center gap-2 px-4 text-on-surface">
                                <Plus aria-hidden="true" className="size-6 stroke-[1.75]" />
                                <span className="text-sm font-semibold">Diện mạo mới</span>
                              </span>
                            </button>
                          </li>
                          {savingLookCards
                            .filter((card) => card.groupId === avatarGroupId)
                            .map((card) => (
                              <li key={`saving-${card.key}`} className="min-w-0">
                                <div className="relative flex aspect-[3/4] w-full items-center justify-center overflow-hidden rounded-2xl border border-outline-variant/60 bg-surface-container-lowest shadow-2xs">
                                  <span
                                    aria-hidden="true"
                                    className="heygen-aurora-blob-a pointer-events-none absolute size-44 rounded-full opacity-80 blur-2xl"
                                    style={{
                                      background: "radial-gradient(circle, #38bdf8 0%, #60a5fa 55%, transparent 75%)",
                                    }}
                                  />
                                  <span
                                    aria-hidden="true"
                                    className="heygen-aurora-blob-b pointer-events-none absolute size-40 rounded-full opacity-75 blur-2xl"
                                    style={{
                                      background: "radial-gradient(circle, #a78bfa 0%, #c084fc 52%, transparent 75%)",
                                    }}
                                  />
                                  <span
                                    aria-hidden="true"
                                    className="heygen-aurora-blob-c pointer-events-none absolute size-36 rounded-full opacity-70 blur-2xl"
                                    style={{
                                      background: "radial-gradient(circle, #2dd4bf 0%, #f472b6 58%, transparent 76%)",
                                    }}
                                  />
                                  <span className="relative z-10 text-sm font-semibold tabular-nums text-on-surface">
                                    {card.progress}%
                                  </span>
                                </div>
                              </li>
                            ))}
                          {selectedAvatarLookItems.map((look, index) => {
                            const lookKey = look.id || look.previewImage;
                            const isFavoriteLook = favoriteLookIds.includes(lookKey);
                            const isMenuOpen = openLookMenuKey === lookKey;
                            const actionIconClass = "group/btn relative inline-flex size-8 cursor-pointer items-center justify-center rounded-full bg-surface-container-lowest/95 text-on-surface shadow-sm ring-1 ring-black/5 backdrop-blur-xs transition-[opacity,background-color,color] duration-100 hover:bg-surface-container-lowest focus-visible:outline-2 focus-visible:outline-primary";
                            const tooltipClass = "pointer-events-none absolute bottom-full left-1/2 z-30 mb-2 -translate-x-1/2 whitespace-nowrap rounded-lg bg-on-surface px-2.5 py-1 text-xs font-medium text-surface opacity-0 shadow-md transition-[opacity,transform] duration-100 ease-out scale-95 group-hover/btn:scale-100 group-hover/btn:opacity-100 group-focus-visible/btn:scale-100 group-focus-visible/btn:opacity-100 motion-reduce:transition-none";
                            const menuItemClass = "flex w-full cursor-pointer items-center gap-2.5 whitespace-nowrap rounded-xl px-3 py-2.5 text-left text-[13px] font-normal text-on-surface transition-colors hover:bg-surface-container-low focus-visible:outline-2 focus-visible:outline-primary";
                            return (
                              <li key={`${look.id}-${look.previewImage}`} className={cn("relative min-w-0 hover:z-20 focus-within:z-20", isMenuOpen ? "z-30" : "z-0")}>
                                <div className="group relative aspect-[3/4] w-full transform-gpu rounded-2xl border border-outline-variant bg-surface-container-low will-change-transform transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] hover:scale-[1.06] hover:border-primary/60 hover:shadow-xl motion-reduce:transition-none motion-reduce:hover:scale-100">
                                  <button
                                    type="button"
                                    aria-haspopup="dialog"
                                    aria-label={look.isVideo && canRequestConsentForSelectedGroup ? `Xác minh diện mạo ${look.name}` : `Xem chi tiết diện mạo ${look.name}`}
                                    onClick={() => {
                                      if (look.isVideo && canRequestConsentForSelectedGroup) {
                                        if (!isWorking && !isLoading) void handleCreateConsent();
                                        return;
                                      }
                                      openLookPreviewModal(index, false);
                                    }}
                                    className="relative block size-full cursor-pointer overflow-hidden rounded-[inherit] text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                                  >
                                    <img
                                      src={look.previewImage}
                                      alt={`Diện mạo ${index + 1} của ${selectedAvatarDisplayName}`}
                                      className="size-full object-cover object-top"
                                    />
                                    <div className="pointer-events-none absolute inset-x-0 bottom-0 flex flex-col items-start gap-1.5 bg-gradient-to-t from-black/75 via-black/35 to-transparent px-3.5 pb-3 pt-10 text-white">
                                      {look.isVideo && canRequestConsentForSelectedGroup && (
                                        <span className="inline-flex items-center gap-1.5 rounded-full bg-black/65 px-2.5 py-0.5 text-[11px] font-medium text-white backdrop-blur-xs">
                                          <span aria-hidden="true" className="size-2 rounded-full bg-amber-500" />
                                          <span>Cần xác minh</span>
                                        </span>
                                      )}
                                      <span className="flex w-full items-center gap-2">
                                        {look.isVideo && !canRequestConsentForSelectedGroup && (
                                          <HeyGenVerifiedBadgeIcon className="size-5 shrink-0 text-primary drop-shadow-xs" />
                                        )}
                                        <span className="truncate text-sm font-semibold drop-shadow-xs">{look.name}</span>
                                      </span>
                                    </div>
                                  </button>
                                  <div data-heygen-look-menu className="absolute right-2.5 top-2.5 z-20 flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      aria-haspopup="menu"
                                      aria-expanded={isMenuOpen}
                                      aria-label={`Thêm tùy chọn cho ${look.name}`}
                                      onClick={() => setOpenLookMenuKey((current) => (current === lookKey ? null : lookKey))}
                                      className={cn(
                                        actionIconClass,
                                        isMenuOpen ? "opacity-100" : "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100",
                                      )}
                                    >
                                      <HeyGenMoreDotsIcon className="size-4" />
                                      {!isMenuOpen && <span role="tooltip" className={tooltipClass}>Thêm tùy chọn</span>}
                                    </button>
                                    {!look.isVideo && (
                                      <button
                                        type="button"
                                        aria-label={`Chỉnh sửa ảnh ${look.name}`}
                                        onClick={() => openLookPreviewModal(index, false)}
                                        className={cn(
                                          actionIconClass,
                                          isMenuOpen ? "opacity-100" : "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100",
                                        )}
                                      >
                                        <HeyGenEditPhotoIcon className="size-4" />
                                        <span role="tooltip" className={tooltipClass}>Chỉnh sửa ảnh</span>
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      aria-label={`Tạo video với ${look.name}`}
                                      disabled={!onUseInVideo || !look.id}
                                      onClick={() => handleUseLookInVideo(look)}
                                      className={cn(
                                        actionIconClass,
                                        isMenuOpen ? "opacity-100" : "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100",
                                      )}
                                    >
                                      <HeyGenCreateVideoIcon className="size-4" />
                                      <span role="tooltip" className={tooltipClass}>Tạo video với avatar này</span>
                                    </button>
                                    <button
                                      type="button"
                                      aria-pressed={isFavoriteLook}
                                      aria-label={isFavoriteLook ? `Bỏ yêu thích ${look.name}` : `Yêu thích ${look.name}`}
                                      onClick={() => toggleFavoriteLook(lookKey)}
                                      className={cn(
                                        actionIconClass,
                                        isFavoriteLook
                                          ? "opacity-100 text-primary"
                                          : isMenuOpen
                                            ? "opacity-100 hover:text-primary"
                                            : "opacity-0 hover:text-primary group-hover:opacity-100 group-focus-within:opacity-100",
                                      )}
                                    >
                                      <Heart aria-hidden="true" className={cn("size-4 stroke-[2]", isFavoriteLook && "fill-current")} />
                                      <span role="tooltip" className={cn(tooltipClass, "left-auto right-0 translate-x-0")}>
                                        {isFavoriteLook ? "Bỏ yêu thích" : "Yêu thích"}
                                      </span>
                                    </button>
                                    {isMenuOpen && (
                                      <div
                                        role="menu"
                                        aria-label={`Tùy chọn cho ${look.name}`}
                                        className="absolute right-0 top-full z-40 mt-2 w-max min-w-52 rounded-2xl border border-outline-variant/60 bg-surface-container-lowest p-1.5 shadow-[0_12px_32px_-8px_rgba(15,23,42,0.18)]"
                                      >
                                        {!look.isVideo && (
                                          <>
                                            <button type="button" role="menuitem" onClick={() => void handleCopyLookPrompt(look)} className={menuItemClass}>
                                              <Copy aria-hidden="true" className="size-4 shrink-0 stroke-[1.75] text-on-surface-variant" />
                                              <span>Sao chép lời nhắc hình ảnh</span>
                                            </button>
                                            <button type="button" role="menuitem" onClick={() => openMoveLookModal(look)} className={menuItemClass}>
                                              <ArrowLeftRight aria-hidden="true" className="size-4 shrink-0 stroke-[1.75] text-on-surface-variant" />
                                              <span>Chuyển sang avatar khác</span>
                                            </button>
                                          </>
                                        )}
                                        <button
                                          type="button"
                                          role="menuitem"
                                          onClick={() => {
                                            setOpenLookMenuKey(null);
                                            setPendingLookDelete(look);
                                          }}
                                          className={menuItemClass}
                                        >
                                          <Trash2 aria-hidden="true" className="size-4 shrink-0 stroke-[1.75] text-on-surface-variant" />
                                          <span>Xóa</span>
                                        </button>
                                        <button type="button" role="menuitem" onClick={() => void copyLookId(look.id)} className={menuItemClass}>
                                          <Copy aria-hidden="true" className="size-4 shrink-0 stroke-[1.75] text-on-surface-variant" />
                                          <span>Sao chép ID giao diện avatar</span>
                                        </button>
                                      </div>
                                    )}
                                  </div>
                                </div>
                              </li>
                            );
                          })}
                        </ul>
                        {copyToast && (
                          <div
                            role="status"
                            aria-live="polite"
                            className="pointer-events-none fixed bottom-6 left-1/2 z-50 flex -translate-x-1/2 items-center gap-2 rounded-full bg-on-surface px-4 py-2 text-xs font-medium text-surface shadow-lg"
                          >
                            <Check aria-hidden="true" className="size-3.5 text-primary" />
                            <span>{copyToast}</span>
                          </div>
                        )}
                      </section>
                    )}

                    {!detail && (
                      <form
                        id={detail ? "heygen-new-look-panel" : undefined}
                        onSubmit={handleCreateAvatar}
                        aria-busy={isWorking}
                      >
                        <section aria-labelledby={detail ? "heygen-new-look-title" : "heygen-create-avatar-title"} className={cn("space-y-4", detail && "rounded-2xl border border-outline-variant bg-surface-container-low p-4 sm:p-5")}>
                          <div className="flex items-start justify-between gap-3">
                            <div className="space-y-1">
                              <h4 id={detail ? "heygen-new-look-title" : "heygen-create-avatar-title"} className="text-balance text-base font-semibold text-on-surface">{detail ? "Thêm diện mạo" : "Tạo avatar"}</h4>
                              <p className="text-pretty text-sm text-on-surface-variant">{detail ? "Tải ảnh mới lên để thêm diện mạo vào avatar này." : "Tạo avatar từ ảnh, video hoặc mô tả."}</p>
                            </div>
                            {detail && (
                              <button
                                type="button"
                                aria-label="Đóng biểu mẫu thêm diện mạo"
                                title="Đóng"
                                disabled={isWorking}
                                onClick={() => setIsAddingLook(false)}
                                className={cn(buttonClass, "size-9 min-h-9 rounded-full p-0")}
                              >
                                <X aria-hidden="true" className="size-4" />
                              </button>
                            )}
                          </div>
                          <div className="space-y-4">
                            <div className="grid gap-3 sm:grid-cols-2">
                              <div className="space-y-1.5 text-sm font-medium text-on-surface">
                                <span className="block">Cách tạo avatar</span>
                                <StyledSelect
                                  ariaLabel="Cách tạo avatar"
                                  className="h-10"
                                  value={avatarType}
                                  options={[
                                    { value: "photo", label: "Từ ảnh" },
                                    { value: "digital_twin", label: "Digital twin từ video" },
                                    { value: "prompt", label: "Từ mô tả" },
                                  ]}
                                  onChange={(nextValue) => {
                                    setAvatarType(nextValue as typeof avatarType);
                                    setAvatarFiles([]);
                                    setAvatarReferenceFiles([]);
                                  }}
                                />
                              </div>
                              <label className="space-y-1.5 text-sm font-medium text-on-surface">Tên avatar
                                <input className={fieldClass} value={avatarName} onChange={(event) => setAvatarName(event.target.value)} required maxLength={120} />
                              </label>
                            </div>
                            {avatarType === "prompt" ? (
                              <div className="space-y-3">
                                <label className="block space-y-1.5 text-sm font-medium text-on-surface">Mô tả avatar
                                  <textarea className="min-h-24 w-full rounded-md border border-outline-variant bg-surface-container-lowest p-3 text-sm text-on-surface focus:border-primary focus:outline-none" value={avatarPrompt} onChange={(event) => setAvatarPrompt(event.target.value)} required maxLength={1000} />
                                </label>
                                <div className="space-y-1.5">
                                  <span className="block text-sm font-medium text-on-surface">Ảnh tham chiếu (không bắt buộc)</span>
                                  <div className="flex flex-wrap items-center gap-2.5">
                                    <label className={cn(buttonClass, "cursor-pointer")}>
                                      <Upload className="size-4" aria-hidden="true" />
                                      <span>Tải lên</span>
                                      <input className="sr-only" type="file" accept="image/jpeg,image/png" multiple aria-label="Ảnh tham chiếu (không bắt buộc)" aria-describedby="heygen-avatar-reference-help" onChange={(event) => setAvatarReferenceFiles(Array.from(event.target.files || []))} />
                                    </label>
                                    {avatarReferenceFiles.length > 0 && (
                                      <span role="status" className="truncate text-xs text-on-surface-variant">
                                        Đã chọn {avatarReferenceFiles.length} ảnh
                                      </span>
                                    )}
                                  </div>
                                  <span id="heygen-avatar-reference-help" className="block text-xs font-normal text-on-surface-variant">Tối đa 3 ảnh tham chiếu.</span>
                                </div>
                                <SelectedImagePreviews files={avatarReferenceFiles} label="Ảnh tham chiếu đã chọn" />
                              </div>
                            ) : (
                              <div className="space-y-2">
                                <div className="space-y-1.5">
                                  <span className="block text-sm font-medium text-on-surface">{avatarType === "photo" ? "Ảnh avatar" : "Video training"}</span>
                                  <div className="flex flex-wrap items-center gap-2.5">
                                    <label className={cn(buttonClass, "cursor-pointer")}>
                                      <Upload className="size-4" aria-hidden="true" />
                                      <span>Tải lên</span>
                                      <input className="sr-only" type="file" accept={avatarType === "photo" ? "image/jpeg,image/png" : "video/mp4,video/webm"} multiple={avatarType === "photo"} aria-label={avatarType === "photo" ? "Ảnh avatar" : "Video training"} onChange={(event) => setAvatarFiles(Array.from(event.target.files || []))} aria-describedby="heygen-avatar-upload-help" />
                                    </label>
                                    {avatarFiles.length > 0 && (
                                      <span role="status" className="truncate text-xs text-on-surface-variant">
                                        {avatarType === "photo" ? `Đã chọn ${avatarFiles.length} ảnh` : avatarFiles[0].name}
                                      </span>
                                    )}
                                  </div>
                                  <span id="heygen-avatar-upload-help" className="block text-xs font-normal text-on-surface-variant">Tối đa 50 MB mỗi tệp; ảnh tối đa 32 MB. Với Photo Avatar, mỗi ảnh sẽ tạo một look trong cùng nhóm. Tệp được gửi trực tiếp tới HeyGen bằng key của doanh nghiệp.</span>
                                </div>
                                {avatarType === "photo" && <SelectedImagePreviews files={avatarFiles} label="Ảnh avatar đã chọn" />}
                              </div>
                            )}
                            {!detail && (
                              <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
                                <div className="space-y-1.5 text-sm font-medium text-on-surface">
                                  <span className="block">Nhóm avatar (không bắt buộc)</span>
                                  <StyledSelect
                                    ariaLabel="Nhóm avatar (không bắt buộc)"
                                    className="h-10"
                                    value={avatarGroupId}
                                    options={[
                                      { value: "", label: "Tạo nhóm mới" },
                                      ...groups.map((group) => ({ value: group.id, label: group.name })),
                                    ]}
                                    onChange={setAvatarGroupId}
                                  />
                                </div>
                                {canRequestConsentForSelectedGroup && <button type="button" className={buttonClass} disabled={isWorking || isLoading} onClick={() => void handleCreateConsent()}>Tạo link consent</button>}
                              </div>
                            )}
                            {!detail && (selectedGroupHasAcceptedConsent ? (
                              <p className="text-xs text-on-surface-variant">Nhóm này đã xác thực consent.</p>
                            ) : avatarType === "digital_twin" ? (
                              <p className="text-xs text-on-surface-variant">Digital twin tạo từ video cần consent; ERP sẽ hỏi trước khi gửi link xác nhận.</p>
                            ) : selectedAvatarGroup && !canRequestConsentForSelectedGroup ? (
                              <p className="text-xs text-on-surface-variant">Chỉ digital twin tạo từ video mới cần consent.</p>
                            ) : null)}
                            {detail && avatarType === "digital_twin" && !selectedGroupHasAcceptedConsent && (
                              <p className="text-xs text-on-surface-variant">Digital twin tạo từ video cần consent; ERP sẽ hỏi trước khi gửi link xác nhận.</p>
                            )}
                            {!detail && selectedGroupConsentFeedback && (
                              <div role="status" aria-live="polite" className="rounded-md border border-primary/30 bg-primary/5 p-3 text-sm text-on-surface">
                                <p className="text-pretty">{selectedGroupConsentFeedback}</p>
                              </div>
                            )}
                            <div className="flex flex-wrap items-center gap-2">
                              <button type="submit" className={primaryButtonClass} disabled={isWorking || isLoading}><Upload className="size-4" aria-hidden="true" />{isWorking ? "Đang gửi..." : detail ? "Thêm diện mạo" : "Tạo avatar"}</button>
                              {createdAvatarId && <span className="inline-flex items-center gap-1 text-sm text-on-surface-variant"><Check className="size-4 text-primary" aria-hidden="true" /> Đã gửi yêu cầu</span>}
                            </div>
                          </div>
                        </section>
                      </form>
                    )}
                  </div>
                )}
              </div>

              <div id="heygen-resource-panel-voice" role="tabpanel" aria-labelledby="heygen-resource-tab-voice" tabIndex={0} hidden={tab !== "voice"}>
                {tab === "voice" && (
                  <div className="space-y-5">
                    {detail && (() => {
                      const hasDefaultVoice = Boolean(selectedVoiceAvatarGroup?.defaultVoiceId);
                      const defaultMeta = avatarDefaultVoiceItem
                        ? [avatarDefaultVoiceItem.language, avatarDefaultVoiceItem.accent, avatarDefaultVoiceItem.gender].filter(Boolean).join(" · ")
                        : "";
                      const isPlayingDefault = Boolean(avatarDefaultVoiceItem && playingVoiceId === avatarDefaultVoiceItem.id);
                      return (
                        <section aria-label="Giọng nói của avatar" className="space-y-4">
                          <p className="text-pretty text-sm text-on-surface-variant">
                            Cách {selectedAvatarDisplayName} phát âm trong video. Bạn có thể tạo bản sao giọng mới hoặc chọn từ thư viện.
                          </p>
                          <div className="flex flex-col items-center justify-center rounded-3xl border border-outline-variant/60 bg-surface-container-low/70 px-6 py-10 text-center">
                            <div className="relative size-40 rounded-3xl shadow-md">
                              <HeyGenVoiceWaveformArt active={isPlayingDefault} muted={!hasDefaultVoice} />
                              {avatarDefaultVoiceItem?.previewAudioUrl && (
                                <button
                                  type="button"
                                  aria-label={isPlayingDefault ? `Dừng nghe thử ${avatarDefaultVoiceItem.name}` : `Nghe thử ${avatarDefaultVoiceItem.name}`}
                                  aria-pressed={isPlayingDefault}
                                  onClick={() => toggleVoicePreview(avatarDefaultVoiceItem)}
                                  className="absolute bottom-3 right-3 flex size-10 cursor-pointer items-center justify-center rounded-full bg-surface-container-lowest text-on-surface shadow-md transition-transform hover:scale-105 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                                >
                                  {isPlayingDefault ? <Pause aria-hidden="true" className="size-4 fill-current" /> : <Play aria-hidden="true" className="ml-0.5 size-4 fill-current" />}
                                </button>
                              )}
                            </div>
                            <div className="mt-5 flex flex-wrap items-center justify-center gap-1.5">
                              <p className="text-base font-bold text-on-surface" title={avatarDefaultVoiceItem?.name || (hasDefaultVoice ? "Giọng nói mặc định" : "Chưa có giọng nói mặc định")}>
                                {avatarDefaultVoiceItem?.name || (hasDefaultVoice ? "Giọng nói mặc định" : "Chưa có giọng nói mặc định")}
                              </p>
                              <button
                                type="button"
                                aria-label="Chọn giọng avatar"
                                title="Đổi giọng nói"
                                aria-haspopup="dialog"
                                disabled={locked}
                                onClick={() => {
                                  stopVoicePreview();
                                  setVoiceSubTab(hasDefaultVoice ? "avatar" : "account");
                                  setSelectedLibraryVoice(avatarDefaultVoiceItem || null);
                                  setVoiceQuery("");
                                  setPublicVoiceLimit(24);
                                  setIsVoiceLibraryOpen(true);
                                }}
                                className="inline-flex size-8 cursor-pointer items-center justify-center rounded-lg text-on-surface-variant transition-colors hover:bg-surface-container hover:text-on-surface focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60"
                              >
                                <ArrowLeftRight aria-hidden="true" className="size-4" />
                              </button>
                            </div>
                            <div className="mt-2 flex items-center justify-center gap-2 text-xs text-on-surface-variant">
                              {hasDefaultVoice ? (
                                <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-primary/15 px-2.5 py-0.5 text-[11px] font-semibold text-primary">
                                  Âm thanh gốc
                                </span>
                              ) : (
                                <span>Chưa gắn giọng nói</span>
                              )}
                            </div>
                          </div>
                        </section>
                      );
                    })()}

                    {detail && !isAddingVoice && voiceStatus && (
                      <div className="space-y-3 rounded-2xl border border-outline-variant bg-surface-container-low p-4 text-sm">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p>Trạng thái: <strong>{voiceStatus.state}</strong></p>
                          {voiceId && (
                            <button type="button" className={buttonClass} disabled={isWorking} onClick={() => void refreshVoiceStatus()}>
                              <RefreshCw className="size-4" aria-hidden="true" /> Làm mới trạng thái
                            </button>
                          )}
                        </div>
                        {pendingVoiceAvatarGroup && (
                          <p className="text-pretty text-on-surface-variant">
                            Khi sẵn sàng, voice sẽ thành voice mặc định của avatar “{pendingVoiceAvatarGroup.name}”{pendingVoiceAvatarGroup.defaultVoiceId ? " và thay voice hiện tại" : ""}.
                          </p>
                        )}
                        {voiceStatus.previewAudioUrl && <audio className="w-full" controls src={voiceStatus.previewAudioUrl}>Trình phát âm thanh không khả dụng.</audio>}
                        {isActiveVoiceState(voiceStatus.state) && pendingVoiceAvatarGroupId && (
                          <button type="button" className={buttonClass} disabled={isWorking} onClick={() => void assignVoiceToAvatar(voiceId, pendingVoiceAvatarGroupId)}>
                            Gắn voice vào avatar
                          </button>
                        )}
                      </div>
                    )}

                    {!detail && (
                      <section aria-labelledby="heygen-create-voice-title" className="space-y-4 rounded-2xl border border-outline-variant bg-surface-container-lowest p-4 sm:p-5">
                        <div className="space-y-1">
                          <h4 id="heygen-create-voice-title" className="text-balance text-base font-semibold text-on-surface">Tạo giọng nói mới</h4>
                          <p className="text-pretty text-sm text-on-surface-variant">Tải bản ghi âm lên hoặc thu âm trực tiếp.</p>
                        </div>
                        {renderCreateVoiceForm(false)}
                      </section>
                    )}
                  </div>
                )}
              </div>

              <div id="heygen-resource-panel-scene" role="tabpanel" aria-labelledby="heygen-resource-tab-scene" tabIndex={0} hidden={tab !== "scene"}>
                {tab === "scene" && (
                  <div className="space-y-5" aria-busy={isWorking}>
                    <section aria-labelledby="heygen-scenes-title" className="space-y-4">
                      <h4 id="heygen-scenes-title" className="sr-only">Khung cảnh</h4>
                      <p className="text-pretty text-sm text-on-surface-variant">
                        {detail
                          ? `Khung cảnh nền của ${selectedAvatarDisplayName} trong video. Tải lên hình ảnh hoặc video nền và chọn khung cảnh mặc định.`
                          : "Tải lên và quản lý hình ảnh hoặc video nền cho avatar."}
                      </p>
                      {isLoading ? (
                        <div role="status" className="flex items-center gap-2 py-4 text-sm text-on-surface-variant">
                          <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                          Đang tải tài nguyên...
                        </div>
                      ) : (
                        <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
                          <li className="min-w-0">
                            <button
                              type="button"
                              aria-haspopup="dialog"
                              disabled={isWorking || isLoading}
                              onClick={() => {
                                clearSceneUpload();
                                setError("");
                                setNotice("");
                                setSetUploadedSceneAsDefault(Boolean(detail && selectedAvatarGroup && !selectedAvatarGroup.defaultSceneAssetId));
                                setIsAddingScene(true);
                              }}
                              className="group relative flex aspect-4/3 w-full cursor-pointer flex-col items-center justify-center gap-2 overflow-hidden rounded-2xl border border-outline-variant bg-surface-container-low text-center transition-colors hover:border-primary focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60"
                            >
                              <HeyGenSceneBackdropIllustration />
                              <span aria-hidden="true" className="pointer-events-none absolute inset-0 bg-surface-container-lowest/45 transition-opacity group-hover:bg-surface-container-lowest/30" />
                              <span className="relative flex flex-col items-center justify-center gap-2 px-4 text-on-surface">
                                <span className="flex size-11 items-center justify-center rounded-full bg-surface-container-lowest/90 shadow-xs transition-transform group-hover:scale-105">
                                  <Plus aria-hidden="true" className="size-5 stroke-[2]" />
                                </span>
                                <span className="text-sm font-semibold">Khung cảnh mới</span>
                              </span>
                            </button>
                          </li>
                          {sceneAssets.map((asset) => {
                            const isDefaultScene = Boolean(detail && selectedAvatarGroup?.defaultSceneAssetId === asset.assetId);
                            const isVideoScene = Boolean(asset.url && asset.mimeType.startsWith("video/"));
                            return (
                              <li key={asset.assetId} className="relative z-0 min-w-0 hover:z-20">
                                <div className={cn("group relative aspect-4/3 w-full transform-gpu overflow-hidden rounded-2xl border bg-surface-container-low will-change-transform transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] hover:scale-[1.05] hover:shadow-lg motion-reduce:transition-none motion-reduce:hover:scale-100", isDefaultScene ? "border-primary ring-2 ring-primary/25" : "border-outline-variant hover:border-primary/60")}>
                                  {asset.url && asset.mimeType.startsWith("image/") ? (
                                    <img src={asset.url} alt={`Xem trước khung cảnh ${asset.name}`} loading="lazy" className="size-full object-cover" />
                                  ) : isVideoScene ? (
                                    <video src={asset.url} controls preload="metadata" aria-label={`Xem trước khung cảnh ${asset.name}`} className="size-full object-cover" />
                                  ) : (
                                    <div className="relative flex size-full items-center justify-center text-on-surface-variant">
                                      <HeyGenSceneBackdropIllustration />
                                      <Image aria-hidden="true" className="relative size-8 text-primary" />
                                    </div>
                                  )}
                                  <div className="absolute right-2.5 top-2.5 flex items-center gap-1.5">
                                    {detail && selectedAvatarGroup && (
                                      <button
                                        type="button"
                                        aria-pressed={isDefaultScene}
                                        aria-label={isDefaultScene ? `Bỏ khung cảnh mặc định ${asset.name}` : `Đặt ${asset.name} làm khung cảnh mặc định`}
                                        title={isDefaultScene ? "Bỏ khung cảnh mặc định" : "Đặt làm khung cảnh mặc định"}
                                        className={cn(
                                          buttonClass,
                                          "size-9 min-h-9 cursor-pointer rounded-full p-0 shadow-sm backdrop-blur-xs",
                                          isDefaultScene
                                            ? "border-primary bg-primary text-on-primary hover:opacity-90"
                                            : "bg-surface-container-lowest/85 text-on-surface-variant hover:text-primary",
                                        )}
                                        disabled={isWorking || isLoading}
                                        onClick={() => void saveAvatarDefaultScene(selectedAvatarGroup.id, isDefaultScene ? "" : asset.assetId)}
                                      >
                                        <Star className={cn("size-4", isDefaultScene && "fill-current")} aria-hidden="true" />
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      aria-label={`Xóa khung cảnh ${asset.name}`}
                                      title={`Xóa ${asset.name}`}
                                      className={cn(buttonClass, "size-9 min-h-9 cursor-pointer rounded-full bg-surface-container-lowest/85 p-0 text-error shadow-sm backdrop-blur-xs")}
                                      disabled={isWorking}
                                      onClick={() => setPendingSceneDelete(asset)}
                                    >
                                      <Trash2 className="size-4" aria-hidden="true" />
                                    </button>
                                  </div>
                                  <div
                                    className={cn(
                                      "pointer-events-none absolute flex items-center gap-2 text-white",
                                      isVideoScene
                                        ? "left-2.5 top-2.5 max-w-[calc(100%-6.5rem)] rounded-full bg-black/60 px-3 py-1.5 backdrop-blur-xs"
                                        : "inset-x-0 bottom-0 bg-gradient-to-t from-black/75 via-black/30 to-transparent px-3.5 pb-3 pt-8",
                                    )}
                                  >
                                    {isDefaultScene && (
                                      <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-primary text-on-primary shadow-xs">
                                        <Check aria-hidden="true" className="size-3 stroke-[3]" />
                                      </span>
                                    )}
                                    <span className="truncate text-sm font-semibold drop-shadow-xs">{asset.name}</span>
                                    {!isVideoScene && formatBytes(asset.sizeBytes) && (
                                      <span className="ml-auto shrink-0 text-xs tabular-nums text-white/85">{formatBytes(asset.sizeBytes)}</span>
                                    )}
                                  </div>
                                </div>
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </section>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
      <ErpModal
        isOpen={detail && isVoiceLibraryOpen}
        native
        hideHeader
        ariaLabel="Chọn giọng avatar"
        maxWidth="max-w-4xl"
        className="flex h-[min(78dvh,640px)] flex-col overflow-hidden rounded-3xl p-6 sm:p-7"
        closeDisabled={isWorking}
        onClose={() => {
          if (isWorking) return;
          stopVoicePreview();
          setIsVoiceLibraryOpen(false);
        }}
      >
        <div className="flex min-h-0 flex-1 flex-col gap-5">
          <div className="flex shrink-0 items-center justify-between gap-3">
            <h3 className="text-balance text-[28px]! leading-tight! font-bold! text-on-surface">Chọn giọng avatar</h3>
            <button
              type="button"
              disabled={isWorking}
              aria-label="Đóng"
              title="Đóng"
              onClick={() => {
                if (isWorking) return;
                stopVoicePreview();
                setIsVoiceLibraryOpen(false);
              }}
              className="inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full text-on-surface-variant transition-colors hover:bg-surface-container-low hover:text-on-surface focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60"
            >
              <X aria-hidden="true" className="size-4" />
            </button>
          </div>

          <div className="shrink-0">
            <button
              type="button"
              aria-label="Tạo giọng HeyGen của bạn"
              aria-haspopup="dialog"
              disabled={locked}
              onClick={() => {
                stopVoicePreview();
                setIsVoiceLibraryOpen(false);
                setError("");
                setNotice("");
                setIsAddingVoice(true);
              }}
              className="inline-flex cursor-pointer items-center gap-3 rounded-full border border-outline-variant bg-surface-container-low/70 py-2.5 pl-3 pr-5 text-sm font-medium text-on-surface transition-colors hover:bg-surface-container focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60"
            >
              <span className="flex size-9 items-center justify-center rounded-full bg-surface-container-lowest text-on-surface shadow-2xs">
                <Mic aria-hidden="true" className="size-4 text-primary" />
              </span>
              <span>Tạo giọng HeyGen của bạn</span>
            </button>
          </div>

          <div
            role="tablist"
            aria-label="Thư viện giọng nói"
            onKeyDown={(event) => {
              const libraryTabs: VoiceSubTab[] = ["avatar", "account", "public"];
              const currentIndex = libraryTabs.indexOf(voiceSubTab);
              const direction = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
              const targetIndex = event.key === "Home" ? 0 : event.key === "End" ? libraryTabs.length - 1 : direction ? (currentIndex + direction + libraryTabs.length) % libraryTabs.length : -1;
              if (targetIndex < 0) return;
              event.preventDefault();
              const nextSubTab = libraryTabs[targetIndex];
              stopVoicePreview();
              setVoiceSubTab(nextSubTab);
              voiceSubTabRefs.current[nextSubTab]?.focus();
            }}
            className="flex shrink-0 items-center gap-7"
          >
            {(
              [
                { value: "avatar" as const, label: "Avatar này" },
                { value: "account" as const, label: "Giọng của tôi" },
                { value: "public" as const, label: "Giọng nói công khai" },
              ]
            ).map(({ value, label }) => {
              const active = voiceSubTab === value;
              return (
                <button
                  key={value}
                  ref={(element) => { voiceSubTabRefs.current[value] = element; }}
                  id={`heygen-voice-subtab-${value}`}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  aria-controls={`heygen-voice-subpanel-${value}`}
                  tabIndex={active ? 0 : -1}
                  disabled={locked}
                  onClick={() => {
                    stopVoicePreview();
                    setVoiceSubTab(value);
                  }}
                  className={cn(
                    "cursor-pointer border-b-4 border-transparent px-0.5 pb-1 pt-1 text-sm font-medium text-on-surface-variant transition-colors hover:text-on-surface focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60",
                    active && "border-primary font-semibold text-on-surface",
                  )}
                >
                  {label}
                </button>
              );
            })}
          </div>

          {voiceSubTab !== "avatar" && (
            <label className="relative block">
              <Search aria-hidden="true" className="absolute left-3.5 top-3 size-4 text-on-surface-variant" />
              <input
                type="search"
                aria-label="Tìm kiếm giọng nói"
                placeholder="Tìm kiếm giọng nói..."
                className={cn(fieldClass, "rounded-xl pl-10")}
                value={voiceQuery}
                onChange={(event) => {
                  setVoiceQuery(event.target.value);
                  setPublicVoiceLimit(24);
                }}
              />
            </label>
          )}

          {(() => {
            const currentVoices =
              voiceSubTab === "avatar"
                ? (avatarDefaultVoiceItem ? [avatarDefaultVoiceItem] : [])
                : voiceSubTab === "account"
                  ? filteredAccountVoices
                  : visiblePublicVoices;
            const emptyText =
              voiceSubTab === "avatar"
                ? "Avatar này chưa gắn giọng nói mặc định."
                : voiceSubTab === "account"
                  ? (normalizedVoiceQuery ? "Không tìm thấy giọng nói phù hợp." : "Chưa có giọng nói riêng trong tài khoản.")
                  : (normalizedVoiceQuery ? "Không tìm thấy giọng nói công khai phù hợp." : "Chưa có danh sách giọng nói công khai.");

            return (
              <section
                id={`heygen-voice-subpanel-${voiceSubTab}`}
                role="tabpanel"
                aria-labelledby={`heygen-voice-subtab-${voiceSubTab}`}
                className="flex min-h-0 flex-1 flex-col gap-3"
              >
                {currentVoices.length > 0 ? (
                  <ul className="min-h-0 flex-1 divide-y divide-outline-variant/40 overflow-y-auto">
                    {currentVoices.map((voice) => {
                      const isAssigned = selectedVoiceAvatarGroup?.defaultVoiceId === voice.id;
                      const isPicked = (selectedLibraryVoice?.id || selectedVoiceAvatarGroup?.defaultVoiceId) === voice.id;
                      const isPlaying = playingVoiceId === voice.id;
                      const meta = [voice.language, voice.accent, voice.gender].filter(Boolean).join(" · ");
                      return (
                        <li key={voice.id} className={cn("flex items-center gap-3 px-3.5 py-3 transition-colors", isPicked ? "bg-primary/10" : "bg-surface-container-lowest hover:bg-surface-container-low")}>
                          {voice.previewAudioUrl ? (
                            <button
                              type="button"
                              aria-label={isPlaying ? `Dừng nghe thử ${voice.name}` : `Nghe thử ${voice.name}`}
                              aria-pressed={isPlaying}
                              onClick={() => toggleVoicePreview(voice)}
                              className={cn(
                                "flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
                                isPlaying ? "bg-primary text-on-primary" : "text-on-surface hover:bg-surface-container",
                              )}
                            >
                              {isPlaying ? <Pause aria-hidden="true" className="size-4 fill-current" /> : <Play aria-hidden="true" className="ml-0.5 size-4 fill-current" />}
                            </button>
                          ) : (
                            <span className="flex size-9 shrink-0 items-center justify-center rounded-full text-on-surface-variant">
                              <Play aria-hidden="true" className="ml-0.5 size-4" />
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => setSelectedLibraryVoice(voice)}
                            className="min-w-0 flex-1 cursor-pointer text-left focus-visible:outline-2 focus-visible:outline-primary"
                          >
                            <span className="flex items-center gap-2">
                              <span className="truncate text-sm font-semibold text-on-surface">{voice.name}</span>
                              {isAssigned && (
                                <span className="inline-flex shrink-0 rounded bg-surface-container px-1.5 py-0.5 text-[11px] font-medium text-on-surface-variant">
                                  Mặc định
                                </span>
                              )}
                            </span>
                            {meta && <span className="mt-0.5 block truncate text-xs text-on-surface-variant">{meta}</span>}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <p className="flex flex-1 items-center justify-center rounded-2xl border border-dashed border-outline-variant p-6 text-center text-sm text-on-surface-variant">
                    {emptyText}
                  </p>
                )}

                {voiceSubTab === "public" && filteredPublicVoices.length > visiblePublicVoices.length && (
                  <div className="flex justify-center">
                    <button
                      type="button"
                      className={cn(buttonClass, "cursor-pointer rounded-full px-5")}
                      onClick={() => setPublicVoiceLimit((current) => current + 24)}
                    >
                      Xem thêm ({filteredPublicVoices.length - visiblePublicVoices.length} giọng nói)
                    </button>
                  </div>
                )}
              </section>
            );
          })()}

          <div className="mt-auto flex shrink-0 items-center justify-end gap-2 border-t border-outline-variant pt-3">
            <button
              type="button"
              disabled={isWorking}
              onClick={() => {
                stopVoicePreview();
                setIsVoiceLibraryOpen(false);
              }}
              className={cn(buttonClass, "cursor-pointer rounded-full px-4")}
            >
              Hủy
            </button>
            <button
              type="button"
              disabled={isWorking || !selectedLibraryVoice || selectedLibraryVoice.id === selectedVoiceAvatarGroup?.defaultVoiceId}
              onClick={() => {
                if (!selectedLibraryVoice) return;
                void handleSelectDefaultVoice(selectedLibraryVoice).then(() => setIsVoiceLibraryOpen(false));
              }}
              className={cn(primaryButtonClass, "cursor-pointer rounded-full px-5")}
            >
              Đặt mặc định
            </button>
          </div>
        </div>
      </ErpModal>
      <ErpModal
        isOpen={detail && isAddingVoice}
        native
        hideHeader
        ariaLabel="Tạo giọng nói mới"
        maxWidth="max-w-4xl"
        className="flex h-[min(78dvh,640px)] flex-col overflow-hidden rounded-3xl p-6 sm:p-7"
        closeDisabled={locked}
        onClose={() => {
          stopVoicePreview();
          setIsAddingVoice(false);
        }}
      >
        <div className="flex min-h-0 flex-1 flex-col gap-5">
          <div className="flex shrink-0 items-center justify-between gap-3">
            <h3 className="text-balance text-[28px]! leading-tight! font-bold! text-on-surface">Tạo giọng nói mới</h3>
            <button
              type="button"
              disabled={locked}
              aria-label="Đóng"
              title="Đóng"
              onClick={() => {
                stopVoicePreview();
                setIsAddingVoice(false);
              }}
              className="inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full text-on-surface-variant transition-colors hover:bg-surface-container-low hover:text-on-surface focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60"
            >
              <X aria-hidden="true" className="size-4" />
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto pr-1">
            {renderCreateVoiceForm(true)}
          </div>
        </div>
      </ErpModal>
      <ErpModal
        isOpen={isAddingScene}
        native
        title="Tải khung cảnh mới"
        maxWidth="max-w-xl"
        closeDisabled={isWorking}
        onClose={() => {
          clearSceneUpload();
          setIsAddingScene(false);
        }}
      >
        <form onSubmit={handleUploadSceneFile} aria-busy={isWorking} className="space-y-4">
          {error && (
            <p role="alert" className="rounded-xl border border-error/40 bg-error/10 p-3 text-sm text-on-surface">
              {error}
            </p>
          )}
          {sceneUploadFile ? (
            <div className="space-y-3">
              <div className="relative aspect-video w-full overflow-hidden rounded-2xl border border-outline-variant bg-surface-container-low">
                {sceneUploadPreviewUrl && sceneUploadFile.type.startsWith("image/") ? (
                  <img src={sceneUploadPreviewUrl} alt={`Xem trước ${sceneUploadFile.name}`} className="size-full object-cover" />
                ) : sceneUploadPreviewUrl && sceneUploadFile.type.startsWith("video/") ? (
                  <video src={sceneUploadPreviewUrl} controls preload="metadata" aria-label={`Xem trước ${sceneUploadFile.name}`} className="size-full object-cover" />
                ) : (
                  <div className="flex size-full items-center justify-center text-on-surface-variant">
                    <Image aria-hidden="true" className="size-10" />
                  </div>
                )}
              </div>
              <div className="flex items-center justify-between gap-3 rounded-xl border border-outline-variant bg-surface-container-low px-3.5 py-2.5 text-xs">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold text-on-surface" title={sceneUploadFile.name}>{sceneUploadFile.name}</p>
                  <p className="mt-0.5 truncate tabular-nums text-on-surface-variant">
                    {sceneUploadFile.type || "Tệp khung cảnh"}{formatBytes(sceneUploadFile.size) ? ` · ${formatBytes(sceneUploadFile.size)}` : ""}
                  </p>
                </div>
                <label className={cn(buttonClass, "min-h-8 cursor-pointer rounded-full px-3 text-xs focus-within:outline-2 focus-within:outline-primary", isWorking && "pointer-events-none opacity-60")}>
                  <span>Đổi tệp</span>
                  <input
                    name="sceneFile"
                    className="sr-only"
                    type="file"
                    accept="image/jpeg,image/png,video/mp4,video/webm"
                    aria-label="Ảnh hoặc video khung cảnh"
                    disabled={isWorking}
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      event.target.value = "";
                      selectSceneUploadFile(file);
                    }}
                  />
                </label>
                <button
                  type="button"
                  aria-label={`Bỏ chọn ${sceneUploadFile.name}`}
                  disabled={isWorking}
                  onClick={clearSceneUpload}
                  className="flex size-8 shrink-0 items-center justify-center rounded-full text-on-surface-variant hover:bg-surface-container-lowest hover:text-on-surface focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-50"
                >
                  <X aria-hidden="true" className="size-4" />
                </button>
              </div>
            </div>
          ) : (
            <div
              onDragOver={(event) => {
                event.preventDefault();
                if (!isWorking) setIsSceneDragOver(true);
              }}
              onDragLeave={() => setIsSceneDragOver(false)}
              onDrop={(event) => {
                event.preventDefault();
                setIsSceneDragOver(false);
                if (isWorking) return;
                const file = event.dataTransfer.files?.[0];
                selectSceneUploadFile(file);
              }}
              className={cn(
                "flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed px-6 py-8 text-center",
                isSceneDragOver ? "border-primary bg-primary/5" : "border-outline-variant bg-surface-container-low",
              )}
            >
              <span className="flex size-12 items-center justify-center rounded-full bg-surface-container-lowest text-primary shadow-xs">
                <Upload aria-hidden="true" className="size-5" />
              </span>
              <div className="space-y-1">
                <p className="text-sm font-semibold text-on-surface">Kéo thả ảnh hoặc video khung cảnh vào đây</p>
                <p id="heygen-scene-upload-help" className="text-pretty text-xs text-on-surface-variant">
                  Hỗ trợ JPG, PNG, MP4, WEBM. Tệp được lưu vào thư viện khung cảnh của doanh nghiệp.
                </p>
              </div>
              <label className={cn(buttonClass, "cursor-pointer rounded-full px-4 focus-within:outline-2 focus-within:outline-primary", isWorking && "pointer-events-none opacity-60")}>
                <Upload className="size-4" aria-hidden="true" />
                <span>Chọn ảnh hoặc video</span>
                <input
                  name="sceneFile"
                  className="sr-only"
                  type="file"
                  accept="image/jpeg,image/png,video/mp4,video/webm"
                  aria-label="Ảnh hoặc video khung cảnh"
                  aria-describedby="heygen-scene-upload-help"
                  disabled={isWorking}
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    event.target.value = "";
                    selectSceneUploadFile(file);
                  }}
                />
              </label>
            </div>
          )}

          {detail && selectedAvatarGroup && (
            <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-outline-variant bg-surface-container-low px-3.5 py-2.5 text-sm text-on-surface">
              <input
                type="checkbox"
                checked={setUploadedSceneAsDefault}
                disabled={isWorking}
                onChange={(event) => setSetUploadedSceneAsDefault(event.target.checked)}
                className="size-4 accent-primary"
              />
              <span className="text-pretty text-xs sm:text-sm">
                Đặt làm khung cảnh mặc định cho avatar <strong className="font-semibold">“{selectedAvatarGroup.name}”</strong>
              </span>
            </label>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-outline-variant pt-4">
            <button
              type="button"
              className={cn(buttonClass, "rounded-full px-4")}
              disabled={isWorking}
              onClick={() => {
                clearSceneUpload();
                setIsAddingScene(false);
              }}
            >
              Hủy
            </button>
            <button
              type="submit"
              className={cn(primaryButtonClass, "rounded-full px-5")}
              disabled={isWorking || !sceneUploadFile}
            >
              {isWorking ? <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <Upload className="size-4" aria-hidden="true" />}
              {isWorking ? "Đang tải lên..." : "Tải khung cảnh lên"}
            </button>
          </div>
        </form>
      </ErpModal>
      <ConfirmDialog
        appearance="erp"
        native
        icon="question"
        tone="warning"
        isOpen={Boolean(pendingConsentRequest)}
        title="Tạo link consent cho digital twin?"
        description={`Avatar “${pendingConsentRequest?.avatarName || ""}” đã được gửi lên HeyGen. Xác nhận để tạo link consent cho người trong video. Việc tạo link không thay cho bước người đó tự mở link và đồng ý trên HeyGen.`}
        error={consentConfirmationError}
        cancelLabel="Để sau"
        confirmLabel="Tạo link consent"
        isSubmitting={isWorking}
        onClose={() => {
          if (isWorking) return;
          if (pendingConsentRequest) setDeferredConsentGroupId(pendingConsentRequest.groupId);
          setPendingConsentRequest(null);
          setConsentConfirmationError("");
          setNotice(`Avatar “${pendingConsentRequest?.avatarName || ""}” đã được gửi. Bạn có thể tạo link consent sau.`);
        }}
        onConfirm={handleConfirmCreatedConsent}
      />
      <ConfirmDialog
        appearance="erp"
        native
        isOpen={Boolean(pendingSceneDelete)}
        title="Xóa khung cảnh?"
        description={`Khung cảnh “${pendingSceneDelete?.name || ""}” sẽ bị xóa khỏi HeyGen và không thể dùng cho video mới.`}
        confirmLabel="Xóa khung cảnh"
        isSubmitting={isWorking}
        onClose={() => setPendingSceneDelete(null)}
        onConfirm={handleDeleteScene}
      />
      <ErpModal
        isOpen={Boolean(consent)}
        native
        hideHeader
        ariaLabel="Xác minh danh tính"
        maxWidth="max-w-lg"
        className="rounded-2xl p-6 sm:p-7"
        closeDisabled={isWorking}
        onClose={() => setConsent(null)}
      >
        {consent && (
          <div className="space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <h3 className="text-lg font-bold text-on-surface">Xác minh danh tính</h3>
                <p className="text-xs text-on-surface-variant">
                  Chúng tôi sẽ xác nhận bạn có quyền dùng avatar này trong video.
                </p>
              </div>
              <button
                type="button"
                disabled={isWorking}
                aria-label="Đóng"
                onClick={() => setConsent(null)}
                className="inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full text-on-surface-variant transition-colors hover:bg-surface-container-low hover:text-on-surface focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-50"
              >
                <X aria-hidden="true" className="size-4 stroke-[2]" />
              </button>
            </div>

            <div className="flex flex-col items-center gap-4 rounded-2xl bg-surface-container-low/75 px-5 py-7 text-center">
              <HeyGenConsentQrCode url={consent.url} hideCaption />
              <p className="text-xs text-on-surface-variant">
                Link hết hạn: <strong className="font-semibold text-primary">{new Date(consent.expiresAt).toLocaleString("vi-VN")}</strong>
              </p>
              <a
                className="sr-only"
                href={consent.url}
                target="_blank"
                rel="noreferrer"
              >
                Mở trang xác nhận consent
              </a>
            </div>
          </div>
        )}
      </ErpModal>
      {detail && isAddingLook && (
        <ErpModal
          isOpen
          native
          hideHeader
          ariaLabel={newLookModalStep === "choose" ? "Tạo look mới" : "Tải lên ảnh"}
          maxWidth={newLookModalStep === "upload" && avatarFiles.length > 0 ? "max-w-2xl" : "max-w-lg"}
          className="rounded-3xl p-6 sm:p-7"
          closeDisabled={isWorking}
          onClose={() => {
            if (!isWorking) closeNewLookModal();
          }}
        >
          {newLookModalStep === "choose" ? (
            <div className="space-y-5">
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1.5">
                  <h3 className="text-balance text-[28px]! leading-tight! font-bold! text-on-surface">
                    Tạo look mới
                  </h3>
                  <p className="text-sm text-on-surface-variant">
                    Mỗi kiểu giữ nguyên diện mạo của {selectedAvatarDisplayName}. Bạn có thể thay đổi trang phục, tư thế hoặc bối cảnh
                  </p>
                </div>
                <button
                  type="button"
                  disabled={isWorking}
                  aria-label="Thoát hộp thoại"
                  onClick={() => {
                    if (!isWorking) closeNewLookModal();
                  }}
                  className="inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full text-on-surface-variant transition-colors hover:bg-surface-container-low hover:text-on-surface focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <X aria-hidden="true" className="size-4" />
                </button>
              </div>

              <div className="space-y-3">
                <button
                  type="button"
                  disabled={isWorking}
                  onClick={() => {
                    const fallbackLook = selectedAvatarLookItems[0] ?? (selectedAvatarGroup?.previewImage
                      ? {
                        id: selectedAvatarGroup.id,
                        name: selectedAvatarDisplayName,
                        previewImage: selectedAvatarGroup.previewImage,
                        isVideo: Boolean(selectedAvatarGroup.hasDigitalTwin),
                      }
                      : null);
                    closeNewLookModal();
                    handleChangeOutfitOrBackground(fallbackLook, true);
                  }}
                  className="flex w-full cursor-pointer items-center gap-4 rounded-2xl border border-outline-variant/80 bg-surface-container-lowest p-4 text-left transition-colors hover:border-outline hover:bg-surface-container-low/70 focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-surface-container-low text-on-surface">
                    <WandSparkles aria-hidden="true" className="size-5" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold text-on-surface">Tạo bằng AI</span>
                    <span className="mt-0.5 block text-xs text-on-surface-variant">
                      Mô tả trang phục hoặc bối cảnh, hoặc phối lại bằng mẫu
                    </span>
                  </span>
                </button>

                <button
                  type="button"
                  disabled={isWorking}
                  onClick={() => {
                    setAvatarFiles([]);
                    setError("");
                    setNewLookModalStep("upload");
                  }}
                  className="flex w-full cursor-pointer items-center gap-4 rounded-2xl border border-outline-variant/80 bg-surface-container-lowest p-4 text-left transition-colors hover:border-outline hover:bg-surface-container-low/70 focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-surface-container-low text-on-surface">
                    <CloudUpload aria-hidden="true" className="size-5" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold text-on-surface">Tải ảnh lên</span>
                    <span className="mt-0.5 block text-xs text-on-surface-variant">
                      Tải ảnh mới từ máy tính của bạn
                    </span>
                  </span>
                </button>
              </div>
            </div>
          ) : avatarFiles.length > 0 ? (
            <div className="space-y-6">
              <div className="flex items-center justify-end">
                <button
                  type="button"
                  disabled={isWorking}
                  aria-label="Thoát hộp thoại"
                  onClick={() => {
                    if (!isWorking) closeNewLookModal();
                  }}
                  className="inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full text-on-surface-variant transition-colors hover:bg-surface-container-low hover:text-on-surface focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <X aria-hidden="true" className="size-4" />
                </button>
              </div>

              <div className="grid max-h-[54dvh] grid-cols-2 gap-3.5 overflow-y-auto sm:grid-cols-3">
                {newLookUploadPreviews.map((item, idx) => (
                  <div
                    key={`${item.file.name}-${item.file.lastModified}-${idx}`}
                    className="group relative aspect-[3/4] overflow-hidden rounded-2xl bg-surface-container-low"
                  >
                    <img
                      src={item.url}
                      alt={item.file.name}
                      className="size-full object-cover object-top"
                    />
                    <button
                      type="button"
                      disabled={isWorking}
                      aria-label={`Bỏ ảnh ${item.file.name}`}
                      onClick={() => {
                        setAvatarFiles((current) => current.filter((_, i) => i !== idx));
                      }}
                      className="absolute right-2 top-2 inline-flex size-6 cursor-pointer items-center justify-center rounded-full bg-black/65 text-white transition-colors hover:bg-black/85 focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-50"
                    >
                      <X aria-hidden="true" className="size-3.5" />
                    </button>
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
                <label className="inline-flex h-11 min-w-36 cursor-pointer items-center justify-center rounded-full bg-neutral-900 px-6 text-sm! font-semibold! text-white! transition-colors hover:bg-neutral-800">
                  <span className="text-sm! font-semibold! text-white!">Tải lên thêm</span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    multiple
                    disabled={isWorking}
                    className="sr-only"
                    onChange={(event) => {
                      const picked = Array.from(event.target.files || []);
                      event.target.value = "";
                      if (picked.length) setAvatarFiles((current) => [...current, ...picked]);
                    }}
                  />
                </label>
                <button
                  type="button"
                  disabled={isWorking}
                  onClick={() => void handleUploadNewLooks()}
                  className="inline-flex h-11 min-w-36 cursor-pointer items-center justify-center gap-2 rounded-full border border-outline-variant/80 bg-surface-container-lowest px-6 text-sm font-semibold text-on-surface transition-colors hover:bg-surface-container-low focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {isWorking && <LoaderCircle aria-hidden="true" className="size-4 animate-spin" />}
                  <span>{isWorking ? "Đang tải lên..." : "Tiếp tục"}</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-5">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    aria-label="Quay lại"
                    disabled={isWorking}
                    onClick={() => {
                      setAvatarFiles([]);
                      setNewLookModalStep("choose");
                    }}
                    className="inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full text-on-surface transition-colors hover:bg-surface-container-low focus-visible:outline-2 focus-visible:outline-primary"
                  >
                    <ChevronLeft aria-hidden="true" className="size-5" />
                  </button>
                  <h3 className="text-balance text-[28px]! leading-tight! font-bold! text-on-surface">
                    Tải lên ảnh
                  </h3>
                </div>
                <button
                  type="button"
                  disabled={isWorking}
                  aria-label="Thoát hộp thoại"
                  onClick={() => {
                    if (!isWorking) closeNewLookModal();
                  }}
                  className="inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full text-on-surface-variant transition-colors hover:bg-surface-container-low hover:text-on-surface focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <X aria-hidden="true" className="size-4" />
                </button>
              </div>

              <label
                onDragOver={(event) => event.preventDefault()}
                onDrop={(event) => {
                  event.preventDefault();
                  const dropped = Array.from(event.dataTransfer.files || []).filter((file) => file.type.startsWith("image/"));
                  if (dropped.length) setAvatarFiles((current) => [...current, ...dropped]);
                }}
                className="flex cursor-pointer flex-col items-center justify-center gap-2.5 rounded-2xl border border-primary/50 bg-surface-container-lowest px-6 py-11 text-center transition-colors hover:bg-primary/5"
              >
                <span className="inline-flex size-12 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                  <CloudUpload aria-hidden="true" className="size-6" />
                </span>
                <span className="text-sm font-semibold text-on-surface">Chọn ảnh</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  multiple
                  className="sr-only"
                  onChange={(event) => {
                    const picked = Array.from(event.target.files || []);
                    event.target.value = "";
                    if (picked.length) setAvatarFiles((current) => [...current, ...picked]);
                  }}
                />
              </label>
            </div>
          )}
        </ErpModal>
      )}
      {editingGroup && (() => {
        const editingLooks: LookCardItem[] = [];
        const seenEditImages = new Set<string>();
        for (const look of activeAvatarList) {
          if (look.groupId === editingGroup.id && look.previewImage && !seenEditImages.has(look.previewImage)) {
            seenEditImages.add(look.previewImage);
            const normalizedType = String(look.avatarType || "").trim().toLowerCase();
            editingLooks.push({
              id: look.id,
              name: look.name || editingGroup.name,
              previewImage: look.previewImage,
              isVideo: ["digital_twin", "video", "instant_avatar"].includes(normalizedType),
            });
          }
        }
        if (editingLooks.length === 0 && editingGroup.previewImage) {
          editingLooks.push({
            id: editingGroup.id,
            name: editingGroup.name,
            previewImage: editingGroup.previewImage,
            isVideo: Boolean(editingGroup.hasDigitalTwin),
          });
        }
        const activeMainLook =
          editingLooks.find((look) => look.id === editingGroupMainLookId) ?? editingLooks[0] ?? null;

        return (
          <ErpModal
            isOpen
            native
            hideHeader
            ariaLabel={editingGroupStep === "pick-look" ? "Chọn diện mạo chính" : "Chỉnh sửa chi tiết avatar"}
            maxWidth={editingGroupStep === "pick-look" ? "max-w-3xl" : "max-w-lg"}
            className="rounded-3xl p-6 sm:p-7"
            closeDisabled={isWorking}
            onClose={() => {
              if (isWorking) return;
              setEditingGroup(null);
              setEditingGroupStep("details");
            }}
          >
            {editingGroupStep === "details" ? (
              <form
                className="space-y-6"
                onSubmit={(event) => {
                  event.preventDefault();
                  void handleSaveEditGroup();
                }}
              >
                <div className="flex items-center justify-between gap-3">
                  <h3 className="text-balance text-[28px]! leading-tight! font-bold! text-on-surface">
                    Chỉnh sửa chi tiết avatar
                  </h3>
                  <button
                    type="button"
                    disabled={isWorking}
                    aria-label="Thoát hộp thoại"
                    onClick={() => {
                      if (isWorking) return;
                      setEditingGroup(null);
                      setEditingGroupStep("details");
                    }}
                    className="inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full text-on-surface-variant transition-colors hover:bg-surface-container-low hover:text-on-surface focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    <X aria-hidden="true" className="size-4" />
                  </button>
                </div>

                <div className="flex justify-center">
                  <div className="relative">
                    <div className="size-36 overflow-hidden rounded-full bg-surface-container-low ring-1 ring-outline-variant/60">
                      {activeMainLook?.previewImage ? (
                        <img
                          src={activeMainLook.previewImage}
                          alt={editingGroup.name}
                          className="size-full object-cover object-top"
                        />
                      ) : (
                        <div className="grid size-full place-items-center text-on-surface-variant">
                          <UserRound aria-hidden="true" className="size-12" />
                        </div>
                      )}
                    </div>
                    {editingLooks.length > 0 && (
                      <button
                        type="button"
                        aria-label="Thay đổi diện mạo chính"
                        onClick={() => setEditingGroupStep("pick-look")}
                        className="group/mainlook absolute bottom-1 right-1 inline-flex size-9 cursor-pointer items-center justify-center rounded-full border border-outline-variant/80 bg-surface-container-lowest text-on-surface shadow-sm transition-colors hover:bg-surface-container-low focus-visible:outline-2 focus-visible:outline-primary"
                      >
                        <HeyGenEditPhotoIcon className="size-4" />
                        <span
                          role="tooltip"
                          className="pointer-events-none absolute bottom-full left-1/2 mb-2 -translate-x-1/2 whitespace-nowrap rounded-lg bg-neutral-900 px-3 py-1.5 text-xs font-medium text-white opacity-0 shadow-md transition-opacity duration-75 group-hover/mainlook:opacity-100"
                        >
                          Thay đổi diện mạo chính
                        </span>
                      </button>
                    )}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="heygen-edit-group-name" className="block text-sm! font-medium! text-on-surface!">
                    Tên
                  </label>
                  <input
                    id="heygen-edit-group-name"
                    type="text"
                    value={editingGroupName}
                    onChange={(event) => setEditingGroupName(event.target.value)}
                    placeholder="Nhập tên avatar"
                    maxLength={120}
                    className={cn(fieldClass, "h-11 rounded-xl border-outline-variant/80 px-3.5 text-sm")}
                  />
                </div>

                <div className="grid grid-cols-2 gap-3 pt-1">
                  <button
                    type="button"
                    disabled={isWorking}
                    onClick={() => {
                      if (isWorking) return;
                      setEditingGroup(null);
                      setEditingGroupStep("details");
                    }}
                    className="inline-flex h-11 cursor-pointer items-center justify-center rounded-full border border-outline-variant/80 bg-surface-container-lowest px-5 text-sm font-semibold text-on-surface transition-colors hover:bg-surface-container-low focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    Hủy
                  </button>
                  <button
                    type="submit"
                    disabled={isWorking || !editingGroupName.trim()}
                    className="inline-flex h-11 cursor-pointer items-center justify-center rounded-full bg-neutral-900 px-5 text-sm font-semibold text-white transition-opacity hover:bg-neutral-800 focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {isWorking ? "Đang lưu..." : "Lưu"}
                  </button>
                </div>
              </form>
            ) : (
              <div className="space-y-5">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      aria-label="Quay lại"
                      onClick={() => setEditingGroupStep("details")}
                      className="inline-flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-full border border-outline-variant/80 bg-surface-container-lowest text-on-surface transition-colors hover:bg-surface-container-low focus-visible:outline-2 focus-visible:outline-primary"
                    >
                      <ArrowLeft aria-hidden="true" className="size-4" />
                    </button>
                    <h3 className="text-balance text-[28px]! leading-tight! font-bold! text-on-surface">
                      Chọn diện mạo chính
                    </h3>
                  </div>
                  <button
                    type="button"
                    aria-label="Thoát hộp thoại"
                    onClick={() => {
                      setEditingGroup(null);
                      setEditingGroupStep("details");
                    }}
                    className="inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full text-on-surface-variant transition-colors hover:bg-surface-container-low hover:text-on-surface focus-visible:outline-2 focus-visible:outline-primary"
                  >
                    <X aria-hidden="true" className="size-4" />
                  </button>
                </div>

                <div className="grid max-h-[58dvh] grid-cols-2 gap-4 overflow-y-auto p-1 sm:grid-cols-3">
                  {editingLooks.map((look) => {
                    const isSelectedMain = activeMainLook?.id === look.id;
                    return (
                      <button
                        key={look.id}
                        type="button"
                        onClick={() => {
                          setEditingGroupMainLookId(look.id);
                          setEditingGroupStep("details");
                        }}
                        className={cn(
                          "group/pick relative aspect-[3/4] w-full cursor-pointer overflow-hidden rounded-2xl bg-surface-container-low text-left transition-all focus-visible:outline-2 focus-visible:outline-primary",
                          isSelectedMain
                            ? "ring-2 ring-primary ring-offset-2 ring-offset-surface-container-lowest"
                            : "border border-outline-variant/70 hover:border-primary/60",
                        )}
                      >
                        <img
                          src={look.previewImage}
                          alt={look.name}
                          loading="lazy"
                          className="size-full object-cover object-top transition-transform duration-200 group-hover/pick:scale-[1.03]"
                        />
                        <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/75 via-black/30 to-transparent p-3 pt-10 text-white">
                          <div className="flex items-center gap-1.5">
                            {isSelectedMain && (
                              <HeyGenVerifiedBadgeIcon className="size-4 shrink-0 text-[#00ADFC]" />
                            )}
                            <span className="truncate text-xs font-semibold">{look.name}</span>
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </ErpModal>
        );
      })()}
      <ConfirmDialog
        appearance="erp"
        native
        isOpen={Boolean(pendingGroupDelete)}
        title="Xóa avatar?"
        description={`Avatar “${pendingGroupDelete?.name || ""}” và toàn bộ diện mạo bên trong sẽ bị xóa khỏi hệ thống.`}
        confirmLabel="Xóa avatar"
        isSubmitting={isWorking}
        onClose={() => {
          if (!isWorking) setPendingGroupDelete(null);
        }}
        onConfirm={handleDeleteGroup}
      />
      <ConfirmDialog
        appearance="erp"
        native
        isOpen={Boolean(pendingLookDelete)}
        title="Xóa diện mạo?"
        description={`Bạn có chắc chắn muốn xóa diện mạo “${pendingLookDelete?.name || ""}” không?`}
        confirmLabel="Xóa diện mạo"
        isSubmitting={isWorking}
        onClose={() => {
          if (!isWorking) setPendingLookDelete(null);
        }}
        onConfirm={handleDeleteLook}
      />
      <ErpModal
        isOpen={Boolean(activePreviewLook) && !isLookStudioOpen}
        native
        hideHeader
        ariaLabel={activePreviewLook?.name || "Chi tiết diện mạo"}
        maxWidth="max-w-3xl"
        className="rounded-2xl p-5 sm:p-6"
        closeDisabled={isWorking}
        onClose={() => {
          setIsPreviewMenuOpen(false);
          setIsEditingPreviewLook(false);
          setSelectedEditPresetId("original");
          setPreviewLookIndex(null);
        }}
      >
        {activePreviewLook && (() => {
          const previewLookKey = activePreviewLook.id || activePreviewLook.previewImage;
          const isPreviewFavorite = favoriteLookIds.includes(previewLookKey);
          const previewMenuItemClass = "flex w-full cursor-pointer items-center gap-2.5 whitespace-nowrap rounded-xl px-3 py-2.5 text-left text-[13px] font-normal text-on-surface transition-colors hover:bg-surface-container-low focus-visible:outline-2 focus-visible:outline-primary";
          const canNavigate = selectedAvatarLookItems.length > 1 && !isEditingPreviewLook;
          const closePreviewModal = () => {
            if (isWorking) return;
            setIsPreviewMenuOpen(false);
            setIsEditingPreviewLook(false);
            setSelectedEditPresetId("original");
            setPreviewLookIndex(null);
          };
          return (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-3">
                <h3 className="truncate text-base font-semibold text-on-surface">{activePreviewLook.name}</h3>
                <div data-heygen-look-menu className="relative flex items-center gap-1.5">
                  <button
                    type="button"
                    aria-pressed={isPreviewFavorite}
                    aria-label={isPreviewFavorite ? `Bỏ yêu thích ${activePreviewLook.name}` : `Yêu thích ${activePreviewLook.name}`}
                    onClick={() => toggleFavoriteLook(previewLookKey)}
                    className={cn(
                      "inline-flex size-8 cursor-pointer items-center justify-center rounded-full transition-colors hover:bg-surface-container-low focus-visible:outline-2 focus-visible:outline-primary",
                      isPreviewFavorite ? "text-primary" : "text-on-surface-variant hover:text-primary",
                    )}
                  >
                    <Heart aria-hidden="true" className={cn("size-4 stroke-[2]", isPreviewFavorite && "fill-current")} />
                  </button>
                  <button
                    type="button"
                    aria-haspopup="menu"
                    aria-expanded={isPreviewMenuOpen}
                    aria-label={`Thêm tùy chọn cho ${activePreviewLook.name}`}
                    onClick={() => setIsPreviewMenuOpen((open) => !open)}
                    className="inline-flex size-8 cursor-pointer items-center justify-center rounded-full text-on-surface-variant transition-colors hover:bg-surface-container-low hover:text-on-surface focus-visible:outline-2 focus-visible:outline-primary"
                  >
                    <HeyGenMoreDotsIcon className="size-4" />
                  </button>
                  <button
                    type="button"
                    disabled={isWorking}
                    aria-label="Đóng"
                    onClick={closePreviewModal}
                    className="inline-flex size-8 cursor-pointer items-center justify-center rounded-full text-on-surface-variant transition-colors hover:bg-surface-container-low hover:text-on-surface focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <X aria-hidden="true" className="size-4 stroke-[2]" />
                  </button>
                  {isPreviewMenuOpen && (
                    <div
                      role="menu"
                      aria-label={`Tùy chọn cho ${activePreviewLook.name}`}
                      className="absolute right-0 top-full z-40 mt-2 w-max min-w-52 rounded-2xl border border-outline-variant/60 bg-surface-container-lowest p-1.5 shadow-[0_12px_32px_-8px_rgba(15,23,42,0.18)]"
                    >
                      {!activePreviewLook.isVideo && (
                        <button type="button" role="menuitem" onClick={() => void handleCopyLookPrompt(activePreviewLook)} className={previewMenuItemClass}>
                          <Copy aria-hidden="true" className="size-4 shrink-0 stroke-[1.75] text-on-surface-variant" />
                          <span>Sao chép lời nhắc hình ảnh</span>
                        </button>
                      )}
                      <button type="button" role="menuitem" onClick={() => handleSetDefaultLook(activePreviewLook)} className={previewMenuItemClass}>
                        <Star aria-hidden="true" className="size-4 shrink-0 stroke-[1.75] text-on-surface-variant" />
                        <span>Đặt làm mặc định</span>
                      </button>
                      {!activePreviewLook.isVideo && (
                        <button type="button" role="menuitem" onClick={() => openMoveLookModal(activePreviewLook)} className={previewMenuItemClass}>
                          <ArrowLeftRight aria-hidden="true" className="size-4 shrink-0 stroke-[1.75] text-on-surface-variant" />
                          <span>Chuyển sang avatar khác</span>
                        </button>
                      )}
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setIsPreviewMenuOpen(false);
                          setPendingLookDelete(activePreviewLook);
                        }}
                        className={previewMenuItemClass}
                      >
                        <Trash2 aria-hidden="true" className="size-4 shrink-0 stroke-[1.75] text-on-surface-variant" />
                        <span>Xóa</span>
                      </button>
                      <button type="button" role="menuitem" onClick={() => void copyLookId(activePreviewLook.id)} className={previewMenuItemClass}>
                        <Copy aria-hidden="true" className="size-4 shrink-0 stroke-[1.75] text-on-surface-variant" />
                        <span>Sao chép ID giao diện avatar</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>

              <div className="relative flex items-center justify-center py-1">
                {canNavigate && (
                  <button
                    type="button"
                    aria-label="Diện mạo trước"
                    onClick={() => setPreviewLookIndex((current) => (current === null ? 0 : (current - 1 + selectedAvatarLookItems.length) % selectedAvatarLookItems.length))}
                    className="absolute left-0 z-10 inline-flex size-9 cursor-pointer items-center justify-center rounded-full border border-outline-variant bg-surface-container-lowest text-on-surface shadow-sm transition-colors hover:bg-surface-container-low focus-visible:outline-2 focus-visible:outline-primary"
                  >
                    <ChevronLeft aria-hidden="true" className="size-4" />
                  </button>
                )}
                <div className="relative mx-auto aspect-[2/3] w-full max-w-[240px] overflow-hidden rounded-2xl border border-outline-variant/60 bg-surface-container-low shadow-sm">
                  <img
                    src={activePreviewLook.previewImage}
                    alt={`Xem trước diện mạo ${activePreviewLook.name}`}
                    style={{ filter: isEditingPreviewLook ? activeEditPreset.filter : "none" }}
                    className="size-full object-cover object-top transition-[filter] duration-200"
                  />
                </div>
                {canNavigate && (
                  <button
                    type="button"
                    aria-label="Diện mạo tiếp theo"
                    onClick={() => setPreviewLookIndex((current) => (current === null ? 0 : (current + 1) % selectedAvatarLookItems.length))}
                    className="absolute right-0 z-10 inline-flex size-9 cursor-pointer items-center justify-center rounded-full border border-outline-variant bg-surface-container-lowest text-on-surface shadow-sm transition-colors hover:bg-surface-container-low focus-visible:outline-2 focus-visible:outline-primary"
                  >
                    <ChevronRight aria-hidden="true" className="size-4" />
                  </button>
                )}
              </div>

              {isEditingPreviewLook && !activePreviewLook.isVideo ? (
                <div className="space-y-4 border-t border-outline-variant/70 pt-4">
                  <div className="flex flex-wrap items-center justify-center gap-3">
                    {LOOK_PHOTO_PRESETS.map((preset) => {
                      const active = selectedEditPresetId === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          aria-pressed={active}
                          disabled={isWorking}
                          onClick={() => setSelectedEditPresetId(preset.id)}
                          className="flex cursor-pointer flex-col items-center gap-1.5 focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-60"
                        >
                          <span
                            className={cn(
                              "size-14 overflow-hidden rounded-xl border-2 bg-surface-container-low transition-colors",
                              active ? "border-primary" : "border-transparent hover:border-outline-variant",
                            )}
                          >
                            <img
                              src={activePreviewLook.previewImage}
                              alt=""
                              style={{ filter: preset.filter }}
                              className="size-full object-cover object-top"
                            />
                          </span>
                          <span className={cn("text-xs", active ? "font-semibold text-on-surface" : "text-on-surface-variant")}>
                            {preset.label}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  <div className="flex items-center justify-between gap-3 pt-1">
                    <button
                      type="button"
                      disabled={isWorking}
                      onClick={() => {
                        setIsEditingPreviewLook(false);
                        setSelectedEditPresetId("original");
                      }}
                      className="cursor-pointer rounded-full px-3 py-1.5 text-sm font-medium text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-60"
                    >
                      Hủy
                    </button>
                    <button
                      type="button"
                      disabled={isWorking}
                      onClick={() => void handleApplyLookEdit()}
                      className={cn(
                        "inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-full px-4 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50",
                        selectedEditPresetId === "original"
                          ? "bg-surface-container-low text-on-surface-variant"
                          : "bg-primary text-on-primary hover:opacity-90",
                      )}
                    >
                      {isWorking && <LoaderCircle aria-hidden="true" className="size-4 animate-spin motion-reduce:animate-none" />}
                      <span>{isWorking ? "Đang áp dụng..." : "Áp dụng"}</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-col items-center gap-3 pt-1">
                  {!activePreviewLook.isVideo && (
                    <div className="flex flex-wrap items-center justify-center gap-2.5">
                      <button
                        type="button"
                        disabled={isWorking}
                        onClick={() => {
                          setIsEditingPreviewLook(true);
                          setSelectedEditPresetId("original");
                        }}
                        className={cn(buttonClass, "min-h-9 cursor-pointer rounded-full px-4 text-xs font-medium")}
                      >
                        <HeyGenFaceRetouchIcon className="size-4" />
                        <span>Chỉnh sửa</span>
                      </button>
                      <button
                        type="button"
                        disabled={isWorking}
                        onClick={() => handleChangeOutfitOrBackground(activePreviewLook)}
                        className={cn(buttonClass, "min-h-9 cursor-pointer rounded-full px-4 text-xs font-medium")}
                      >
                        <HeyGenOutfitSparklesIcon className="size-4" />
                        <span>Đổi trang phục hoặc phông nền</span>
                      </button>
                    </div>
                  )}
                  {onUseInVideo && activePreviewLook.id && (
                    <button
                      type="button"
                      disabled={isWorking}
                      onClick={() => handleUseLookInVideo(activePreviewLook)}
                      className="inline-flex min-h-11 w-full max-w-xs cursor-pointer items-center justify-center gap-2 rounded-full bg-on-surface px-6 text-sm font-semibold text-surface shadow-xs transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-60"
                    >
                      <HeyGenCreateVideoIcon className="size-4" />
                      <span>Dùng trong video</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })()}
      </ErpModal>
      <ErpModal
        isOpen={Boolean(moveLookTarget)}
        native
        title="Giao diện này nên áp dụng ở đâu?"
        maxWidth="max-w-3xl"
        closeDisabled={isWorking}
        onClose={() => {
          if (isWorking) return;
          setMoveLookTarget(null);
          setIsCreatingMoveGroup(false);
          setMoveNewAvatarName("");
        }}
      >
        <div className="space-y-4">
          {isCreatingMoveGroup && (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void handleMoveLookToGroup({ newAvatarName: moveNewAvatarName });
              }}
              className="flex flex-wrap items-center gap-2.5 rounded-2xl border border-primary/40 bg-primary/5 p-3.5"
            >
              <input
                type="text"
                aria-label="Tên avatar mới"
                placeholder="Nhập tên avatar mới..."
                value={moveNewAvatarName}
                onChange={(event) => setMoveNewAvatarName(event.target.value)}
                disabled={isWorking}
                required
                maxLength={120}
                className={cn(fieldClass, "min-w-48 flex-1 rounded-xl")}
              />
              <button
                type="button"
                disabled={isWorking}
                onClick={() => {
                  setIsCreatingMoveGroup(false);
                  setMoveNewAvatarName("");
                }}
                className={cn(buttonClass, "rounded-full px-4")}
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={isWorking || !moveNewAvatarName.trim()}
                className={cn(primaryButtonClass, "rounded-full px-4")}
              >
                {isWorking && <LoaderCircle aria-hidden="true" className="size-4 animate-spin motion-reduce:animate-none" />}
                <span>{isWorking ? "Đang chuyển..." : "Tạo & chuyển"}</span>
              </button>
            </form>
          )}
          <ul className="grid max-h-[60vh] grid-cols-1 gap-4 overflow-y-auto p-1 sm:grid-cols-2 md:grid-cols-4">
            <li className="min-w-0">
              <button
                type="button"
                disabled={isWorking}
                onClick={() => {
                  setIsCreatingMoveGroup(true);
                  setMoveNewAvatarName(moveLookTarget?.name || "");
                }}
                className="flex aspect-4/3 w-full cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-outline-variant bg-surface-container-low px-3 text-center transition-colors hover:border-primary hover:bg-surface-container-lowest focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60"
              >
                <Plus aria-hidden="true" className="size-5 text-on-surface" />
                <span className="text-xs font-semibold text-on-surface">Lưu thành avatar mới</span>
              </button>
            </li>
            {otherAvatarGroups.map((group) => {
              const images = Array.from(previews.get(group.id) ?? []);
              const lookCount = activeAvatarList.filter((item) => item.groupId === group.id).length || images.length;
              return (
                <li key={group.id} className="min-w-0">
                  <button
                    type="button"
                    disabled={isWorking}
                    onClick={() => void handleMoveLookToGroup({ targetGroupId: group.id, targetGroupName: group.name })}
                    className="group w-full cursor-pointer rounded-2xl p-1.5 text-left transition-colors hover:bg-surface-container-low focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    <span className="grid aspect-4/3 w-full grid-cols-8 grid-rows-2 gap-1 overflow-hidden rounded-xl border border-outline-variant/60 bg-surface-container-low">
                      {[0, 1, 2].map((cellIndex) => (
                        <span key={cellIndex} className={cn("relative grid place-items-center overflow-hidden bg-surface-container-low text-on-surface-variant", cellIndex ? "col-span-3" : "col-span-5 row-span-2")}>
                          {images[cellIndex] ? (
                            <img loading="lazy" src={images[cellIndex]} alt="" className="absolute size-full object-cover object-top" />
                          ) : (
                            <UserRound aria-hidden="true" className="size-4" />
                          )}
                          {cellIndex === 0 && canCreateAvatarConsent(group) && (
                            <span className="absolute inset-0 flex flex-col items-center justify-center gap-1 bg-black/55 text-white">
                              <AlertCircle aria-hidden="true" className="size-6 stroke-[2]" />
                              <span className="text-xs font-semibold">Xác minh</span>
                            </span>
                          )}
                        </span>
                      ))}
                    </span>
                    <span className="mt-2 block truncate px-0.5 text-sm font-semibold text-on-surface">{group.name}</span>
                    <span className="block px-0.5 text-xs tabular-nums text-on-surface-variant">{lookCount} kiểu</span>
                  </button>
                </li>
              );
            })}
          </ul>
          {isWorking && (
            <p role="status" className="flex items-center gap-2 text-xs text-on-surface-variant">
              <LoaderCircle aria-hidden="true" className="size-3.5 animate-spin motion-reduce:animate-none" />
              <span>Đang chuyển vị trí avatar...</span>
            </p>
          )}
        </div>
      </ErpModal>
      <ErpModal
        isOpen={isLookStudioOpen}
        native
        hideHeader
        ariaLabel="Look Studio"
        maxWidth="max-w-5xl"
        className="overflow-hidden rounded-2xl p-0 sm:p-0"
        closeDisabled={isWorking}
        onClose={() => closeLookStudio(false)}
      >
        {(() => {
          const activeRefPreviewUrl = lookStudioCustomRefUrl || lookStudioRefLook?.previewImage || selectedAvatarPreview || "";
          const canSubmitLookStudio = Boolean(lookStudioPrompt.trim() || lookStudioOutfitFile || lookStudioBgFile);
          const activeVersion = lookStudioVersions.find((item) => item.key === activeLookStudioVersionKey) ?? lookStudioVersions[0] ?? null;
          return (
            <div className="flex flex-col">
              <div className="flex items-center justify-between gap-3 border-b border-outline-variant/60 px-5 py-3.5">
                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    disabled={isWorking}
                    aria-label={lookStudioView === "result" ? "Quay lại tạo diện mạo" : lookStudioView === "pick-ref" ? "Quay lại Look Studio" : "Quay lại xem chi tiết diện mạo"}
                    onClick={() => {
                      setLookStudioTransitionDir("back");
                      if (lookStudioView === "result") {
                        setLookStudioReturnToResult(false);
                        setLookStudioView("form");
                      } else if (lookStudioView === "pick-ref") {
                        if (pendingCustomRefUrl && pendingCustomRefUrl !== lookStudioCustomRefUrl) {
                          URL.revokeObjectURL(pendingCustomRefUrl);
                        }
                        setPendingCustomRefFile(null);
                        setPendingCustomRefUrl("");
                        setPendingRefLook(null);
                        setLookStudioView("form");
                      } else if (lookStudioReturnToResult && lookStudioVersions.length > 0) {
                        setLookStudioReturnToResult(false);
                        setLookStudioView("result");
                      } else {
                        closeLookStudio(true);
                      }
                    }}
                    className="inline-flex size-8 cursor-pointer items-center justify-center rounded-full text-on-surface-variant transition-colors hover:bg-surface-container-low hover:text-on-surface focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-50"
                  >
                    <ArrowLeft aria-hidden="true" className="size-4" />
                  </button>
                  {lookStudioView === "pick-ref" ? (
                    <div className="min-w-0">
                      <h3 className="text-balance text-[20px]! leading-tight! font-bold! text-on-surface">
                        Chọn ảnh tham chiếu
                      </h3>
                      <p className="mt-0.5 text-xs text-on-surface-variant">
                        Kiểu dáng mới sẽ được tạo từ ảnh này. Chọn ảnh có khuôn mặt rõ và đủ sáng.
                      </p>
                    </div>
                  ) : (
                    <h3 className="text-base font-semibold text-on-surface">
                      {lookStudioView === "form" && lookStudioReturnToResult ? "Tinh chỉnh diện mạo" : "Look Studio"}
                    </h3>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  {lookStudioVersions.length > 0 && lookStudioView === "form" && (
                    <button
                      type="button"
                      onClick={() => {
                        setLookStudioTransitionDir("forward");
                        setLookStudioView("result");
                      }}
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-outline-variant bg-surface-container-lowest px-3 py-1.5 text-xs font-medium text-on-surface shadow-2xs transition-colors hover:bg-surface-container-low focus-visible:outline-2 focus-visible:outline-primary"
                    >
                      {lookStudioVersions.some((item) => item.status === "generating") ? (
                        <LoaderCircle aria-hidden="true" className="size-3.5 animate-spin text-primary motion-reduce:animate-none" />
                      ) : (
                        <History aria-hidden="true" className="size-3.5 text-on-surface-variant" />
                      )}
                      <span>
                        {lookStudioVersions.some((item) => item.status === "generating")
                          ? `Đang tạo (${lookStudioVersions.length})`
                          : `Lịch sử (${lookStudioVersions.length})`}
                      </span>
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={isWorking}
                    aria-label="Thoát Look Studio"
                    onClick={() => closeLookStudio(false)}
                    className="inline-flex size-8 cursor-pointer items-center justify-center rounded-full text-on-surface-variant transition-colors hover:bg-surface-container-low hover:text-on-surface focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-50"
                  >
                    <X aria-hidden="true" className="size-4 stroke-[2]" />
                  </button>
                </div>
              </div>

              <div
                key={`${lookStudioView}-${lookStudioReturnToResult ? "refine" : "main"}`}
                className={lookStudioTransitionDir === "back" ? "heygen-step-back" : "heygen-step-forward"}
              >
              {lookStudioView === "result" && activeVersion ? (
                (() => {
                  const displayedVersions = activeVersion.batchId
                    ? lookStudioVersions.filter((item) => item.batchId === activeVersion.batchId)
                    : [activeVersion];
                  const isAnyGenerating = displayedVersions.some((item) => item.status === "generating");
                  const hasAnyReady = displayedVersions.some((item) => item.status === "ready");
                  return (
                <div className="flex flex-col">
                  <div className="flex flex-col items-center justify-center bg-surface-container-low/45 px-6 py-8">
                    <div className="flex w-full flex-wrap items-start justify-center gap-5">
                      {displayedVersions.map((versionItem) => (
                        <div
                          key={versionItem.key}
                          className="w-full max-w-[260px] overflow-hidden rounded-2xl border border-outline-variant/60 bg-surface-container-lowest shadow-sm"
                        >
                          <div className="relative aspect-[3/4] w-full overflow-hidden bg-surface-container-lowest">
                            {versionItem.status === "ready" && versionItem.previewImage ? (
                              <img
                                src={versionItem.previewImage}
                                alt={versionItem.name}
                                className="size-full object-cover object-top"
                              />
                            ) : versionItem.status === "error" ? (
                              <div className="flex size-full flex-col items-center justify-center gap-2 p-5 text-center">
                                <p role="alert" className="text-xs text-error">
                                  {versionItem.errorMessage || "Không thể tạo ảnh diện mạo mới."}
                                </p>
                              </div>
                            ) : (
                              <div className="relative flex size-full items-center justify-center overflow-hidden bg-surface-container-lowest">
                                <span
                                  aria-hidden="true"
                                  className="heygen-aurora-blob-a pointer-events-none absolute size-44 rounded-full opacity-80 blur-2xl"
                                  style={{
                                    background: "radial-gradient(circle, #38bdf8 0%, #60a5fa 55%, transparent 75%)",
                                  }}
                                />
                                <span
                                  aria-hidden="true"
                                  className="heygen-aurora-blob-b pointer-events-none absolute size-40 rounded-full opacity-75 blur-2xl"
                                  style={{
                                    background: "radial-gradient(circle, #a78bfa 0%, #c084fc 52%, transparent 75%)",
                                  }}
                                />
                                <span
                                  aria-hidden="true"
                                  className="heygen-aurora-blob-c pointer-events-none absolute size-36 rounded-full opacity-70 blur-2xl"
                                  style={{
                                    background: "radial-gradient(circle, #2dd4bf 0%, #f472b6 58%, transparent 76%)",
                                  }}
                                />
                                <span className="relative z-10 text-sm font-semibold tabular-nums text-on-surface">
                                  {versionItem.progress}%
                                </span>
                              </div>
                            )}
                          </div>
                          <div className="flex items-center justify-between gap-2 border-t border-outline-variant/60 bg-surface-container-lowest p-2.5">
                            <button
                              type="button"
                              disabled={versionItem.status !== "ready" || !versionItem.previewImage}
                              onClick={() => {
                                setLookStudioRefLook({
                                  id: versionItem.lookId,
                                  name: versionItem.name,
                                  previewImage: versionItem.previewImage,
                                  isVideo: false,
                                });
                                setLookStudioFile("ref", null);
                                setLookStudioPrompt(versionItem.prompt);
                                setLookStudioTransitionDir("forward");
                                setLookStudioReturnToResult(true);
                                setLookStudioView("form");
                              }}
                              className="inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium text-on-surface-variant transition-colors hover:bg-surface-container-low hover:text-on-surface focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-40"
                            >
                              <HeyGenEditPhotoIcon className="size-3.5" />
                              <span>Tinh chỉnh</span>
                            </button>
                            <button
                              type="button"
                              disabled={versionItem.status !== "ready" || versionItem.saved || isWorking}
                              onClick={() => void handleSaveLookStudioVersion(versionItem)}
                              className={cn(
                                "inline-flex min-h-8 cursor-pointer items-center justify-center gap-1.5 rounded-full px-4 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed",
                                versionItem.status === "ready"
                                  ? versionItem.saved
                                    ? "bg-surface-container-low text-on-surface"
                                    : "bg-on-surface text-surface hover:opacity-90"
                                  : "bg-surface-container-low text-on-surface-variant/60",
                              )}
                            >
                              {versionItem.saved && (
                                <Check aria-hidden="true" className="size-3.5 text-emerald-500 stroke-[2.5]" />
                              )}
                              <span>{versionItem.saved ? "Đã lưu" : "Lưu look"}</span>
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>

                    {isAnyGenerating && (
                      <p className="mt-5 text-center text-xs text-on-surface-variant">
                        Đang tạo 2 biến thể ảnh diện mạo mới bằng AI... Bạn có thể chọn tấm giống mặt gốc nhất để lưu.
                      </p>
                    )}
                    {error && hasAnyReady && (
                      <p role="alert" className="mt-3 max-w-md rounded-xl border border-error/40 bg-error/10 px-3 py-2 text-center text-xs text-on-surface">
                        {error}
                      </p>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setLookStudioTransitionDir("forward");
                        setLookStudioReturnToResult(true);
                        setLookStudioView("form");
                      }}
                      className="mt-2.5 inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold text-on-surface transition-colors hover:bg-surface-container-low focus-visible:outline-2 focus-visible:outline-primary"
                    >
                      <span>Tạo look khác</span>
                      <ArrowRight aria-hidden="true" className="size-3.5" />
                    </button>
                  </div>

                  <div className="flex items-center justify-end gap-4 border-t border-outline-variant/60 bg-surface-container-lowest px-5 py-3.5">
                    <button
                      type="button"
                      onClick={() => {
                        void refreshData(true);
                        closeLookStudio(false);
                      }}
                      className="inline-flex min-h-9 shrink-0 cursor-pointer items-center justify-center rounded-full bg-on-surface px-5 text-xs font-semibold text-surface transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-primary"
                    >
                      Xong
                    </button>
                  </div>
                </div>
                  );
                })()
              ) : lookStudioView === "pick-ref" ? (
                (() => {
                  const uploadedLooks = selectedAvatarLookItems.filter((item) => !item.isAiGenerated);
                  const aiLooks = selectedAvatarLookItems.filter((item) => Boolean(item.isAiGenerated));
                  const filteredRefLooks =
                    lookStudioRefFilter === "uploaded"
                      ? uploadedLooks
                      : lookStudioRefFilter === "ai"
                        ? aiLooks
                        : selectedAvatarLookItems;
                  const activePendingCustomUrl = pendingCustomRefUrl || "";
                  const hasCustomSelection = Boolean(activePendingCustomUrl);

                  return (
                    <div className="relative flex min-h-[500px] flex-col justify-between">
                      <div className="space-y-5 p-6">
                        <div className="flex flex-wrap items-center gap-2">
                          {([
                            { id: "all" as const, label: "Tất cả", count: selectedAvatarLookItems.length },
                            { id: "uploaded" as const, label: "Phong cách đã tải lên", count: uploadedLooks.length },
                            { id: "ai" as const, label: "Phong cách do AI tạo", count: aiLooks.length },
                          ]).map((pill) => {
                            const active = lookStudioRefFilter === pill.id;
                            return (
                              <button
                                key={pill.id}
                                type="button"
                                aria-pressed={active}
                                onClick={() => setLookStudioRefFilter(pill.id)}
                                className={cn(
                                  "inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-primary",
                                  active
                                    ? "border-primary bg-primary/10 text-on-surface"
                                    : "border-outline-variant/80 bg-surface-container-lowest text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface",
                                )}
                              >
                                <span>{pill.label}</span>
                                <span className={cn("tabular-nums", active ? "text-primary font-semibold" : "text-on-surface-variant")}>
                                  {pill.count}
                                </span>
                              </button>
                            );
                          })}
                        </div>

                        <div className="grid max-h-[52dvh] grid-cols-2 gap-3.5 overflow-y-auto p-1 sm:grid-cols-4 md:grid-cols-5">
                          <label className="flex aspect-[3/4] cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border border-outline-variant/80 bg-surface-container-lowest text-center transition-colors hover:border-primary/60 hover:bg-surface-container-low/60">
                            <CloudUpload aria-hidden="true" className="size-6 text-on-surface-variant" />
                            <span className="text-xs! font-semibold! text-on-surface!">Tải lên</span>
                            <input
                              type="file"
                              accept="image/jpeg,image/png,image/webp"
                              className="sr-only"
                              onChange={(event) => {
                                const file = event.target.files?.[0] ?? null;
                                event.target.value = "";
                                if (!file) return;
                                if (pendingCustomRefUrl && pendingCustomRefUrl !== lookStudioCustomRefUrl) {
                                  URL.revokeObjectURL(pendingCustomRefUrl);
                                }
                                const nextUrl = URL.createObjectURL(file);
                                setPendingCustomRefFile(file);
                                setPendingCustomRefUrl(nextUrl);
                                setPendingRefLook(null);
                              }}
                            />
                          </label>

                          {filteredRefLooks.map((item) => {
                            const isSelected = !hasCustomSelection && (pendingRefLook?.id ?? lookStudioRefLook?.id) === item.id;
                            return (
                              <button
                                key={`${item.id}-${item.previewImage}`}
                                type="button"
                                onClick={() => {
                                  if (pendingCustomRefUrl && pendingCustomRefUrl !== lookStudioCustomRefUrl) {
                                    URL.revokeObjectURL(pendingCustomRefUrl);
                                  }
                                  setPendingCustomRefFile(null);
                                  setPendingCustomRefUrl("");
                                  setPendingRefLook(item);
                                }}
                                className={cn(
                                  "relative aspect-[3/4] cursor-pointer overflow-hidden rounded-2xl bg-surface-container-low transition-all focus-visible:outline-2 focus-visible:outline-primary",
                                  isSelected
                                    ? "ring-2 ring-primary ring-offset-2 ring-offset-surface-container-lowest"
                                    : "border border-outline-variant/60 hover:border-primary/60",
                                )}
                              >
                                <img
                                  src={item.previewImage}
                                  alt={item.name}
                                  loading="lazy"
                                  className="size-full object-cover object-top"
                                />
                                {isSelected && (
                                  <span className="absolute right-2 top-2 inline-flex size-6 items-center justify-center rounded-full bg-primary text-white shadow-sm">
                                    <Check aria-hidden="true" className="size-3.5 stroke-[2.5]" />
                                  </span>
                                )}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div className="flex items-center justify-end gap-2.5 border-t border-outline-variant/60 bg-surface-container-lowest px-6 py-4">
                        <button
                          type="button"
                          onClick={() => {
                            if (pendingCustomRefUrl && pendingCustomRefUrl !== lookStudioCustomRefUrl) {
                              URL.revokeObjectURL(pendingCustomRefUrl);
                            }
                            setPendingCustomRefFile(null);
                            setPendingCustomRefUrl("");
                            setPendingRefLook(null);
                            setLookStudioView("form");
                          }}
                          className="inline-flex h-10 cursor-pointer items-center justify-center rounded-full border border-outline-variant/80 px-5 text-sm font-semibold text-on-surface transition-colors hover:bg-surface-container-low"
                        >
                          Hủy
                        </button>
                        <button
                          type="button"
                          disabled={!pendingRefLook && !lookStudioRefLook}
                          onClick={() => {
                            if (pendingRefLook) {
                              setLookStudioFile("ref", null);
                              setLookStudioRefLook(pendingRefLook);
                            }
                            setPendingCustomRefFile(null);
                            setPendingCustomRefUrl("");
                            setPendingRefLook(null);
                            setLookStudioView("form");
                          }}
                          className="inline-flex h-10 cursor-pointer items-center justify-center rounded-full bg-neutral-900 px-6 text-sm font-semibold text-white transition-colors hover:bg-neutral-800 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          Xác nhận
                        </button>
                      </div>

                      {hasCustomSelection && pendingCustomRefFile && (
                        <div className="absolute inset-0 z-20 flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-[2px]">
                          <div className="w-full max-w-md rounded-3xl bg-surface-container-lowest p-6 shadow-2xl">
                            <div className="flex justify-end">
                              <button
                                type="button"
                                aria-label="Thoát xem trước ảnh"
                                onClick={() => {
                                  if (pendingCustomRefUrl && pendingCustomRefUrl !== lookStudioCustomRefUrl) {
                                    URL.revokeObjectURL(pendingCustomRefUrl);
                                  }
                                  setPendingCustomRefFile(null);
                                  setPendingCustomRefUrl("");
                                }}
                                className="inline-flex size-8 cursor-pointer items-center justify-center rounded-full text-on-surface-variant transition-colors hover:bg-surface-container-low hover:text-on-surface"
                              >
                                <X aria-hidden="true" className="size-4" />
                              </button>
                            </div>

                            <div className="relative mx-auto mt-1 aspect-[3/4] w-full max-w-[260px] overflow-hidden rounded-2xl bg-surface-container-low">
                              <img
                                src={activePendingCustomUrl}
                                alt="Ảnh tham chiếu đã tải lên"
                                className="size-full object-cover object-top"
                              />
                              <button
                                type="button"
                                aria-label="Bỏ ảnh đã chọn"
                                onClick={() => {
                                  if (pendingCustomRefUrl && pendingCustomRefUrl !== lookStudioCustomRefUrl) {
                                    URL.revokeObjectURL(pendingCustomRefUrl);
                                  }
                                  setPendingCustomRefFile(null);
                                  setPendingCustomRefUrl("");
                                }}
                                className="absolute right-2.5 top-2.5 inline-flex size-6 cursor-pointer items-center justify-center rounded-full bg-black/65 text-white transition-colors hover:bg-black/85"
                              >
                                <X aria-hidden="true" className="size-3.5" />
                              </button>
                            </div>

                            <div className="mt-6 flex items-center justify-center gap-3">
                              <label className="inline-flex h-10 min-w-32 cursor-pointer items-center justify-center rounded-full border border-outline-variant/80 bg-surface-container-lowest px-5 text-sm! font-semibold! text-on-surface! transition-colors hover:bg-surface-container-low">
                                <span className="text-sm! font-semibold! text-on-surface!">Tải lên thêm</span>
                                <input
                                  type="file"
                                  accept="image/jpeg,image/png,image/webp"
                                  className="sr-only"
                                  onChange={(event) => {
                                    const file = event.target.files?.[0] ?? null;
                                    event.target.value = "";
                                    if (!file) return;
                                    if (pendingCustomRefUrl && pendingCustomRefUrl !== lookStudioCustomRefUrl) {
                                      URL.revokeObjectURL(pendingCustomRefUrl);
                                    }
                                    setPendingCustomRefFile(file);
                                    setPendingCustomRefUrl(URL.createObjectURL(file));
                                  }}
                                />
                              </label>
                              <button
                                type="button"
                                onClick={() => {
                                  setLookStudioFile("ref", pendingCustomRefFile);
                                  if (pendingCustomRefUrl && pendingCustomRefUrl !== lookStudioCustomRefUrl) {
                                    URL.revokeObjectURL(pendingCustomRefUrl);
                                  }
                                  setPendingCustomRefFile(null);
                                  setPendingCustomRefUrl("");
                                  setPendingRefLook(null);
                                  setLookStudioView("form");
                                }}
                                className="inline-flex h-10 min-w-32 cursor-pointer items-center justify-center rounded-full bg-neutral-900 px-5 text-sm font-semibold text-white transition-colors hover:bg-neutral-800"
                              >
                                Dùng ảnh này
                              </button>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })()
              ) : (
              <div className="grid grid-cols-1 md:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]">
                {/* Cột trái: GIAO DIỆN THAM CHIẾU */}
                <div className="flex flex-col justify-between bg-surface-container-low/55 p-6">
                  <p className="text-xs font-semibold uppercase tracking-wide text-on-surface-variant">
                    Giao diện tham chiếu
                  </p>
                  <div className="my-6 flex flex-col items-center">
                    <div className="w-full max-w-[300px] overflow-hidden rounded-2xl border border-outline-variant/60 bg-surface-container-lowest shadow-sm">
                      <div className="relative aspect-square w-full overflow-hidden bg-surface-container-low">
                        {activeRefPreviewUrl ? (
                          <>
                            <img
                              src={activeRefPreviewUrl}
                              alt=""
                              aria-hidden="true"
                              className="pointer-events-none absolute inset-0 size-full scale-110 object-cover opacity-55 blur-xl"
                            />
                            <img
                              src={activeRefPreviewUrl}
                              alt={`Ảnh tham chiếu của ${selectedAvatarDisplayName}`}
                              className="relative mx-auto size-full object-contain"
                            />
                          </>
                        ) : (
                          <div className="flex size-full items-center justify-center text-on-surface-variant">
                            <UserRound aria-hidden="true" className="size-16" />
                          </div>
                        )}
                      </div>
                      <div className="border-t border-outline-variant/60 bg-surface-container-lowest p-1.5">
                        <button
                          type="button"
                          disabled={isWorking}
                          onClick={() => {
                            setLookStudioRefFilter("all");
                            setPendingRefLook(lookStudioRefLook);
                            setPendingCustomRefFile(lookStudioCustomRefFile);
                            setPendingCustomRefUrl(lookStudioCustomRefUrl);
                            setLookStudioTransitionDir("forward");
                            setLookStudioView("pick-ref");
                          }}
                          className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl py-2 text-xs font-medium text-on-surface transition-colors hover:bg-surface-container-low focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-50"
                        >
                          <ArrowLeftRight aria-hidden="true" className="size-3.5 text-on-surface-variant" />
                          <span>Đổi ảnh</span>
                        </button>
                      </div>
                    </div>

                    <p className="mt-4 max-w-sm text-center text-xs text-on-surface-variant">
                      Diện mạo mới tham chiếu ngoại hình của {selectedAvatarDisplayName} trong ảnh này.
                    </p>
                  </div>
                  <div aria-hidden="true" />
                </div>

                {/* Cột phải: TẠO DIỆN MẠO MỚI */}
                <form
                  onSubmit={handleSubmitLookStudio}
                  aria-busy={isWorking}
                  className="flex flex-col justify-between gap-4 border-t border-outline-variant/60 bg-surface-container-lowest p-5 md:border-l md:border-t-0"
                >
                  <div className="space-y-3.5">
                    <p className="text-xs font-semibold uppercase tracking-wide text-on-surface-variant">
                      Tạo diện mạo mới
                    </p>
                    <div className="inline-flex items-center gap-1.5 rounded-full border border-outline-variant/70 bg-surface-container-low px-3.5 py-1.5 text-xs font-semibold text-on-surface shadow-2xs">
                      <HeyGenOutfitSparklesIcon className="size-3.5 text-on-surface" />
                      <span>Mô tả</span>
                    </div>

                    {error && (
                      <p role="alert" className="rounded-xl border border-error/40 bg-error/10 p-2.5 text-xs text-on-surface">
                        {error}
                      </p>
                    )}

                    <div className="relative flex min-h-72 flex-col justify-between rounded-2xl border border-outline-variant bg-surface-container-lowest transition-colors focus-within:border-primary">
                      <textarea
                        aria-label="Mô tả trang phục, bối cảnh hoặc tư thế"
                        value={lookStudioPrompt}
                        onChange={(event) => setLookStudioPrompt(event.target.value)}
                        disabled={isWorking}
                        maxLength={1000}
                        placeholder={`Mô tả trang phục, bối cảnh hoặc tư thế cho diện mạo mới của ${selectedAvatarDisplayName}.`}
                        className="min-h-48 w-full flex-1 resize-none bg-transparent p-3.5 text-sm text-on-surface placeholder:text-on-surface-variant/70 focus:outline-none disabled:opacity-60"
                      />

                      {(lookStudioOutfitUrl || lookStudioBgUrl) && (
                        <div className="flex flex-wrap items-center gap-1.5 px-3 pb-2">
                          {lookStudioOutfitUrl && (
                            <div className="inline-flex items-center gap-2 rounded-xl border border-outline-variant/80 bg-surface-container-lowest py-1 pl-1.5 pr-2 text-xs shadow-2xs">
                              <img src={lookStudioOutfitUrl} alt="Ảnh trang phục đã chọn" className="size-6 rounded-md object-cover" />
                              <span className="font-medium text-on-surface">Trang phục 1</span>
                              <button
                                type="button"
                                aria-label="Xóa ảnh trang phục"
                                disabled={isWorking}
                                onClick={() => setLookStudioFile("outfit", null)}
                                className="inline-flex size-4 cursor-pointer items-center justify-center rounded-full text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface"
                              >
                                <X aria-hidden="true" className="size-3" />
                              </button>
                            </div>
                          )}
                          {lookStudioBgUrl && (
                            <div className="inline-flex items-center gap-2 rounded-xl border border-outline-variant/80 bg-surface-container-lowest py-1 pl-1.5 pr-2 text-xs shadow-2xs">
                              <img src={lookStudioBgUrl} alt="Ảnh nền đã chọn" className="size-6 rounded-md object-cover" />
                              <span className="font-medium text-on-surface">Nền 1</span>
                              <button
                                type="button"
                                aria-label="Xóa ảnh nền"
                                disabled={isWorking}
                                onClick={() => setLookStudioFile("background", null)}
                                className="inline-flex size-4 cursor-pointer items-center justify-center rounded-full text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface"
                              >
                                <X aria-hidden="true" className="size-3" />
                              </button>
                            </div>
                          )}
                        </div>
                      )}

                      {lookStudioUploadPopover && (
                        <div className="mx-3 mb-2 rounded-2xl border border-outline-variant/80 bg-surface-container-lowest p-3 shadow-lg">
                          <div className="mb-2 flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-on-surface">
                              {lookStudioUploadPopover === "outfit" ? "Trang phục của bạn" : "Hình nền của bạn"}
                            </span>
                            <button
                              type="button"
                              aria-label="Đóng khung tải ảnh"
                              onClick={() => setLookStudioUploadPopover(null)}
                              className="inline-flex size-6 cursor-pointer items-center justify-center rounded-full text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface"
                            >
                              <X aria-hidden="true" className="size-3.5" />
                            </button>
                          </div>
                          <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-outline-variant bg-surface-container-low px-4 py-6 text-center transition-colors hover:border-primary hover:bg-primary/5">
                            <Upload aria-hidden="true" className="size-5 text-on-surface-variant" />
                            <span className="text-xs font-semibold text-on-surface">
                              {lookStudioUploadPopover === "outfit" ? "Tải lên ảnh trang phục" : "Tải ảnh nền lên"}
                            </span>
                            <input
                              type="file"
                              accept="image/jpeg,image/png"
                              className="sr-only"
                              onChange={(event) => {
                                const file = event.target.files?.[0] ?? null;
                                event.target.value = "";
                                if (file) setLookStudioFile(lookStudioUploadPopover, file);
                              }}
                            />
                          </label>
                        </div>
                      )}

                      <div className="flex flex-wrap items-center gap-1.5 px-3 pb-3 pt-1">
                        <button
                          type="button"
                          disabled={isWorking}
                          aria-pressed={lookStudioUploadPopover === "outfit"}
                          onClick={() => setLookStudioUploadPopover((current) => (current === "outfit" ? null : "outfit"))}
                          className={cn(
                            "inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-50",
                            lookStudioUploadPopover === "outfit" || lookStudioOutfitFile
                              ? "border-primary bg-primary/10 text-primary"
                              : "border-outline-variant/80 bg-surface-container-lowest text-on-surface hover:bg-surface-container-low",
                          )}
                        >
                          <Shirt aria-hidden="true" className="size-3.5" />
                          <span>Trang phục</span>
                        </button>
                        <button
                          type="button"
                          disabled={isWorking}
                          aria-pressed={lookStudioUploadPopover === "background"}
                          onClick={() => setLookStudioUploadPopover((current) => (current === "background" ? null : "background"))}
                          className={cn(
                            "inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-50",
                            lookStudioUploadPopover === "background" || lookStudioBgFile
                              ? "border-primary bg-primary/10 text-primary"
                              : "border-outline-variant/80 bg-surface-container-lowest text-on-surface hover:bg-surface-container-low",
                          )}
                        >
                          <Image aria-hidden="true" className="size-3.5" />
                          <span>Nền</span>
                        </button>
                      </div>
                    </div>
                  </div>

                  <div className="space-y-3">
                    <div className="grid grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        aria-pressed={lookStudioOrientation === "landscape"}
                        disabled={isWorking}
                        onClick={() => setLookStudioOrientation("landscape")}
                        className={cn(
                          "inline-flex min-h-10 cursor-pointer items-center justify-center gap-2 rounded-xl border text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-50",
                          lookStudioOrientation === "landscape"
                            ? "border-primary bg-primary/10 text-on-surface"
                            : "border-outline-variant bg-surface-container-lowest text-on-surface-variant hover:bg-surface-container-low",
                        )}
                      >
                        <RectangleHorizontal aria-hidden="true" className="size-4" />
                        <span>Ngang</span>
                      </button>
                      <button
                        type="button"
                        aria-pressed={lookStudioOrientation === "portrait"}
                        disabled={isWorking}
                        onClick={() => setLookStudioOrientation("portrait")}
                        className={cn(
                          "inline-flex min-h-10 cursor-pointer items-center justify-center gap-2 rounded-xl border text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-50",
                          lookStudioOrientation === "portrait"
                            ? "border-primary bg-primary/10 text-on-surface"
                            : "border-outline-variant bg-surface-container-lowest text-on-surface-variant hover:bg-surface-container-low",
                        )}
                      >
                        <RectangleVertical aria-hidden="true" className="size-4" />
                        <span>Dọc</span>
                      </button>
                    </div>
                    <button
                      type="submit"
                      disabled={isWorking || !canSubmitLookStudio}
                      className={cn(
                        "inline-flex min-h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-full text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed",
                        canSubmitLookStudio && !isWorking
                          ? "bg-on-surface text-surface hover:opacity-90"
                          : "bg-surface-container-low text-on-surface-variant/70",
                      )}
                    >
                      {isWorking && <LoaderCircle aria-hidden="true" className="size-4 animate-spin motion-reduce:animate-none" />}
                      <span>{isWorking ? "Đang tạo..." : "Tạo"}</span>
                    </button>
                  </div>
                </form>
              </div>
              )}
              </div>
            </div>
          );
        })()}
      </ErpModal>

      <ErpModal
        isOpen={isUseInVideoModalOpen}
        native
        onClose={() => setIsUseInVideoModalOpen(false)}
        title="Chọn phong cách để dùng trong video"
        maxWidth="max-w-3xl"
        className="space-y-4"
      >
        <div className="min-h-[340px] py-1">
          <ul className="grid grid-cols-2 gap-3.5 sm:grid-cols-3">
            {selectedAvatarLookItems.map((look) => (
              <li key={`pick-video-${look.id}-${look.previewImage}`}>
                <button
                  type="button"
                  onClick={() => {
                    setIsUseInVideoModalOpen(false);
                    handleUseLookInVideo(look);
                  }}
                  className="group relative block aspect-[3/4] w-full cursor-pointer overflow-hidden rounded-2xl border border-outline-variant/60 bg-surface-container-low text-left transition-all duration-150 hover:border-transparent hover:ring-2 hover:ring-[#22B8CF] hover:shadow-md focus-visible:outline-2 focus-visible:outline-primary"
                >
                  {look.previewImage ? (
                    <img
                      src={look.previewImage}
                      alt={look.name}
                      className="size-full object-cover object-top transition-transform duration-300 group-hover:scale-[1.03]"
                    />
                  ) : (
                    <div className="grid size-full place-items-center text-on-surface-variant">
                      <UserRound aria-hidden="true" className="size-10" />
                    </div>
                  )}

                  {/* Centered hover pill "Chọn kiểu" */}
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/0 transition-colors duration-150 group-hover:bg-black/15">
                    <span className="scale-95 rounded-full bg-white px-4 py-1.5 text-xs font-semibold text-neutral-900 opacity-0 shadow-md transition-all duration-150 group-hover:scale-100 group-hover:opacity-100">
                      Chọn kiểu
                    </span>
                  </div>

                  {/* Bottom gradient & label */}
                  <div className="pointer-events-none absolute inset-x-0 bottom-0 flex flex-col gap-1 bg-gradient-to-t from-black/75 via-black/30 to-transparent px-3 pb-3 pt-10 text-white">
                    <span className="flex w-full items-center gap-1.5">
                      {look.isVideo && !canRequestConsentForSelectedGroup && (
                        <HeyGenVerifiedBadgeIcon className="size-4 shrink-0 text-primary drop-shadow-xs" />
                      )}
                      <span className="truncate text-xs font-semibold drop-shadow-xs">{look.name}</span>
                    </span>
                  </div>
                </button>
              </li>
            ))}
          </ul>
        </div>
      </ErpModal>
    </>
  );

  if (embedded) {
    return <div data-heygen-studio className="space-y-4">{content}</div>;
  }

  return (
    <div data-heygen-studio>
      <ErpModal isOpen native onClose={onClose} title="Quản lý tài nguyên HeyGen" maxWidth="max-w-7xl" className="space-y-4">
        {content}
      </ErpModal>
    </div>
  );
}
