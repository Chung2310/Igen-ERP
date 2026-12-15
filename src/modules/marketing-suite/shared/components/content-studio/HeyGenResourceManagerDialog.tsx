import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowLeft, ArrowRight, AudioLines, Check, ChevronLeft, ChevronRight, ExternalLink, Image, Layers, LayoutGrid, List, LoaderCircle, Mic, Pause, Play, Plus, RefreshCw, Search, ShieldCheck, Sparkles, Square, Star, Trash2, Upload, UserPlus, UserRound, Video, Volume2, X } from "lucide-react";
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

export function HeyGenResourceManagerDialog({
  avatars = [],
  voices = [],
  personalVoices = [],
  onClose,
  onOpenConsentManager,
  onUseInVideo,
  onScenesChanged,
  onAvatarGroupsChanged,
}: {
  avatars?: HeyGenLibraryItem[];
  voices?: HeyGenLibraryItem[];
  personalVoices?: HeyGenLibraryItem[];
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
  const [libraryVoices, setLibraryVoices] = useState<HeyGenLibraryItem[] | null>(null);
  const [libraryPersonalVoices, setLibraryPersonalVoices] = useState<HeyGenLibraryItem[] | null>(null);
  const [isAddingLook, setIsAddingLook] = useState(false);
  const [previewLook, setPreviewLook] = useState<{ id: string; name: string; previewImage: string; avatarId?: string } | null>(null);
  const [isAddingVoice, setIsAddingVoice] = useState(false);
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
  const visibleGroups = groups.filter(group => group.name.toLocaleLowerCase("vi").includes(query.trim().toLocaleLowerCase("vi")));
  const previews = new Map<string, Set<string>>();
  for (const group of groups) previews.set(group.id, new Set(group.previewImage ? [group.previewImage] : []));
  const activeAvatarList = looks ?? avatars;
  for (const look of activeAvatarList) {
    if (look.groupId && look.previewImage) previews.get(look.groupId)?.add(look.previewImage);
  }
  const selectedAvatarDisplayName = selectedAvatarGroup?.name ?? avatarName;
  const selectedAvatarIdForVideo = activeAvatarList.find((look) => look.groupId === avatarGroupId)?.id ?? "";
  const selectedAvatarLookItems: Array<{ id: string; name: string; previewImage: string; avatarId?: string }> = [];
  const seenLookImages = new Set<string>();
  for (const look of activeAvatarList) {
    if (look.groupId === avatarGroupId && look.previewImage && !seenLookImages.has(look.previewImage)) {
      seenLookImages.add(look.previewImage);
      selectedAvatarLookItems.push({
        id: look.id,
        name: look.name || selectedAvatarDisplayName,
        previewImage: look.previewImage,
        avatarId: look.id,
      });
    }
  }
  if (selectedAvatarGroup?.previewImage && !seenLookImages.has(selectedAvatarGroup.previewImage)) {
    selectedAvatarLookItems.unshift({
      id: selectedAvatarGroup.id,
      name: selectedAvatarGroup.name,
      previewImage: selectedAvatarGroup.previewImage,
      avatarId: selectedAvatarIdForVideo || undefined,
    });
  }
  const selectedAvatarPreview = selectedAvatarLookItems[0]?.previewImage ?? selectedAvatarGroup?.previewImage;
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
    setPreviewLook(null);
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
    setPreviewLook(null);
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
      setNotice("Đã tạo link consent. Quét mã QR bằng điện thoại; ERP tự kiểm tra trạng thái mỗi 30 giây.");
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

  return (
    <ErpModal isOpen native onClose={onClose} title="Quản lý tài nguyên HeyGen" maxWidth="max-w-7xl" className="space-y-4">
      <div hidden={!gallery} className="space-y-5">
        <div className="flex flex-wrap items-center gap-3">
          <h3 className="border-b-4 border-primary px-1 py-2 text-balance text-lg font-bold">Avatar của tôi</h3>
          <button type="button" className={cn(primaryButtonClass, "sm:ml-auto rounded-full bg-on-surface text-surface")} onClick={event => openAvatar(event.currentTarget)}>
            <UserPlus aria-hidden="true" className="size-5" /> Avatar mới
          </button>
        </div>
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
          <button type="button" aria-label="Làm mới" title="Làm mới" disabled={isLoading} className={buttonClass}
            onClick={() => void refreshData(true)}><RefreshCw aria-hidden="true" className="size-4" /></button>
        </div>
        {isLoading ? <p role="status">Đang tải avatar…</p> : visibleGroups.length ? (
          <ul className={cn("grid", list ? "divide-y divide-outline-variant" : "gap-x-6 gap-y-9 md:grid-cols-2 lg:grid-cols-3")}>
            {visibleGroups.map(group => {
              const images = Array.from(previews.get(group.id) ?? []);
              return <li key={group.id} className="min-w-0">
                <button type="button" onClick={event => openAvatar(event.currentTarget, group)}
                  className={cn("w-full rounded-2xl text-left hover:bg-surface-container-low focus-visible:outline-2 focus-visible:outline-primary", list && "flex items-center gap-4 py-3")}>
                  <span className={cn("grid grid-cols-8 grid-rows-2 gap-1 overflow-hidden rounded-2xl", list ? "w-28 shrink-0 aspect-4/3" : "aspect-4/3 w-full")}>
                    {[0, 1, 2].map(index => (
                      <span key={index} className={cn("relative grid place-items-center bg-surface-container-low text-on-surface-variant", index ? "col-span-3" : "col-span-5 row-span-2")}>
                        {images[index] ? <img loading="lazy" src={images[index]} alt="" className="absolute size-full object-cover" /> : <UserRound aria-hidden="true" className="size-6" />}
                        {index === 0 && canCreateAvatarConsent(group) && <span className="absolute inset-0 grid place-items-center bg-on-surface/70 text-sm font-semibold text-surface">Xác minh</span>}
                      </span>
                    ))}
                  </span>
                  <span className={cn("block truncate px-1 text-lg font-bold", !list && "mt-3")}>{group.name}</span>
                </button>
              </li>;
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
        <div className="space-y-6 py-2">
          <div className="flex items-center justify-between gap-3">
            <button
              type="button"
              autoFocus
              aria-label="Quay lại"
              title="Quay lại"
              disabled={locked}
              className={cn(buttonClass, "size-10 min-h-10 shrink-0 rounded-full p-0")}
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
                      <span aria-hidden="true" className="-mt-5 text-sm font-medium text-on-surface-variant">+</span>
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
                      className="group flex flex-col items-center gap-1.5 rounded-xl px-1 focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      <span
                        className={cn(
                          "relative flex size-11 items-center justify-center rounded-xl border border-dashed",
                          active
                            ? "border-primary bg-primary/10 text-primary"
                            : done
                              ? "border-primary/60 bg-primary/5 text-primary"
                              : "border-outline-variant bg-surface-container-low text-on-surface-variant group-hover:border-primary/60",
                        )}
                      >
                        <StepIcon aria-hidden="true" className="size-5" />
                        {done && (
                          <span className="absolute -right-1 -top-1 flex size-4 items-center justify-center rounded-full bg-primary text-on-primary">
                            <Check aria-hidden="true" className="size-2.5 stroke-[3]" />
                          </span>
                        )}
                      </span>
                      <span className={cn("text-xs", active ? "font-semibold text-on-surface" : "font-medium text-on-surface-variant")}>
                        {label}
                      </span>
                    </button>
                  </div>
                );
              })}
              <div className="flex items-center gap-2 sm:gap-3">
                <span aria-hidden="true" className="-mt-5 text-sm font-medium text-on-surface-variant">=</span>
                <div className="flex flex-col items-center gap-1.5 px-1">
                  <span
                    className={cn(
                      "flex size-11 items-center justify-center rounded-xl border border-dashed",
                      createdAvatarId
                        ? "border-primary bg-primary/10 text-primary"
                        : "border-outline-variant bg-surface-container-low text-on-surface-variant",
                    )}
                  >
                    <Sparkles aria-hidden="true" className="size-5" />
                  </span>
                  <span className="text-xs font-medium text-on-surface-variant">Avatar</span>
                </div>
              </div>
            </div>
            <div aria-hidden="true" className="hidden size-10 shrink-0 sm:block" />
          </div>

          <div className="mx-auto w-full max-w-2xl space-y-5">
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
                  <div className="space-y-1 text-center">
                    <h3 className="text-balance text-2xl font-bold text-on-surface sm:text-3xl">
                      Chọn diện mạo đầu tiên cho avatar
                    </h3>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="space-y-1.5 text-sm font-medium text-on-surface">
                      Tên avatar
                      <input
                        className={fieldClass}
                        value={avatarName}
                        onChange={(event) => setAvatarName(event.target.value)}
                        placeholder="VD: Minh — Người dẫn chương trình"
                        required
                        maxLength={120}
                      />
                    </label>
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
                  </div>

                  {avatarType === "prompt" ? (
                    <div className="space-y-4 rounded-2xl border border-primary/70 bg-surface-container-lowest p-5">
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
                        className="flex cursor-pointer flex-col items-center justify-center gap-3 rounded-2xl border border-primary/70 bg-surface-container-lowest px-6 py-10 text-center hover:bg-primary/5 focus-within:outline-2 focus-within:outline-primary"
                      >
                        <span className="flex size-12 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                          <Upload aria-hidden="true" className="size-6" />
                        </span>
                        <span className="text-base font-semibold text-on-surface">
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

                  <div className="flex items-center gap-3 text-xs text-on-surface-variant">
                    <span className="h-px flex-1 bg-outline-variant" aria-hidden="true" />
                    <span>Hoặc</span>
                    <span className="h-px flex-1 bg-outline-variant" aria-hidden="true" />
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
                          className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-dashed border-outline-variant bg-surface-container-lowest px-4 text-sm font-medium text-on-surface hover:border-primary focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60"
                        >
                          <OptionIcon aria-hidden="true" className="size-4 text-on-surface-variant" />
                          <span>{label}</span>
                        </button>
                      ))}
                  </div>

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
                    {canRequestConsentForSelectedGroup && (
                      <button type="button" className={buttonClass} disabled={isWorking || isLoading} onClick={() => void handleCreateConsent()}>
                        Tạo link consent
                      </button>
                    )}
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

                  {consent && (
                    <div className="flex flex-col gap-3 rounded-xl border border-outline-variant bg-surface-container-low p-3 text-sm sm:flex-row sm:items-center">
                      <HeyGenConsentQrCode url={consent.url} />
                      <div className="min-w-0 space-y-1">
                        <a
                          className="inline-flex items-center gap-1 font-medium text-primary underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                          href={consent.url}
                          target="_blank"
                          rel="noreferrer"
                        >
                          Mở trang xác nhận consent <ExternalLink className="size-3.5" aria-hidden="true" />
                        </a>
                        <p className="break-all text-xs text-on-surface-variant">{consent.url}</p>
                        <p className="text-xs text-on-surface-variant">
                          Link hết hạn: {new Date(consent.expiresAt).toLocaleString("vi-VN")}. Sau khi gửi video, ERP tự cập nhật trạng thái mỗi 30 giây.
                        </p>
                      </div>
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
                  <div className="rounded-2xl border border-primary/50 bg-surface-container-lowest p-5 sm:p-6">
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
                    className="flex w-full flex-col items-center justify-center gap-3 rounded-2xl border border-primary/70 bg-surface-container-lowest px-6 py-10 text-center hover:bg-primary/5 focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    <span className="flex size-12 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                      <Upload aria-hidden="true" className="size-6" />
                    </span>
                    <span className="text-base font-semibold text-on-surface">Tải lên khung cảnh ưa thích của bạn</span>
                    <span className="text-xs text-on-surface-variant">Hỗ trợ JPG, PNG, MP4, WEBM</span>
                  </button>
                  {sceneAssets.length > 0 && (
                    <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      {sceneAssets.map((asset) => {
                        const isVideoScene = Boolean(asset.url && asset.mimeType.startsWith("video/"));
                        return (
                          <li key={asset.assetId} className="min-w-0">
                            <div className="relative aspect-4/3 w-full overflow-hidden rounded-2xl border border-outline-variant bg-surface-container-low">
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

          <div className={cn(detail ? "grid gap-6 md:grid-cols-[15rem_minmax(0,1fr)] md:items-start" : "space-y-4")}>
            {detail && (
              <aside aria-label="Thông tin avatar" className="flex flex-col items-center gap-4">
                <div className="relative size-40 overflow-hidden rounded-full border border-outline-variant bg-surface-container-low sm:size-44">
                  {selectedAvatarPreview ? (
                    <img src={selectedAvatarPreview} alt="" className="size-full object-cover" />
                  ) : (
                    <div className="flex size-full items-center justify-center text-on-surface-variant">
                      <UserRound aria-hidden="true" className="size-16" />
                    </div>
                  )}
                </div>
                <h3 className="w-full truncate text-balance text-center text-xl font-bold text-on-surface">
                  {selectedAvatarDisplayName}
                </h3>
                {onUseInVideo && selectedAvatarIdForVideo && (
                  <button
                    type="button"
                    disabled={locked}
                    onClick={() => onUseInVideo(selectedAvatarIdForVideo)}
                    className={cn(primaryButtonClass, "w-full rounded-full bg-on-surface text-surface")}
                  >
                    <Video aria-hidden="true" className="size-4" />
                    Dùng trong video
                  </button>
                )}
                {canRequestConsentForSelectedGroup && (
                  <button
                    type="button"
                    className={cn(buttonClass, "w-full")}
                    disabled={isWorking || isLoading}
                    onClick={() => void handleCreateConsent()}
                  >
                    Tạo link consent
                  </button>
                )}
                {selectedGroupConsentFeedback && (
                  <div role="status" aria-live="polite" className="w-full rounded-xl border border-primary/30 bg-primary/5 p-3 text-xs text-on-surface">
                    <p className="text-pretty">{selectedGroupConsentFeedback}</p>
                  </div>
                )}
                {selectedGroupHasAcceptedConsent ? (
                  <p className="text-center text-pretty text-xs text-on-surface-variant">Nhóm này đã xác thực consent.</p>
                ) : selectedAvatarGroup && !canRequestConsentForSelectedGroup && !selectedGroupConsentFeedback ? (
                  <p className="text-center text-pretty text-xs text-on-surface-variant">Chỉ digital twin tạo từ video mới cần consent.</p>
                ) : null}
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
                      "inline-flex min-h-12 shrink-0 items-center gap-2 border-b-2 border-transparent px-4 text-sm font-semibold text-on-surface-variant hover:text-on-surface focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60 sm:px-6",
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
                        <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
                          <li className="min-w-0">
                            <button
                              type="button"
                              aria-expanded={isAddingLook}
                              aria-controls="heygen-new-look-panel"
                              disabled={locked}
                              onClick={() => setIsAddingLook((open) => !open)}
                              className={cn(
                                "group relative flex aspect-4/3 w-full flex-col items-center justify-center gap-2 overflow-hidden rounded-2xl border bg-surface-container-low text-center focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60",
                                isAddingLook ? "border-primary" : "border-outline-variant hover:border-primary",
                              )}
                            >
                              {selectedAvatarPreview && (
                                <img
                                  src={selectedAvatarPreview}
                                  alt=""
                                  aria-hidden="true"
                                  className="pointer-events-none absolute inset-0 size-full scale-110 object-cover opacity-25 blur-md"
                                />
                              )}
                              <span aria-hidden="true" className="pointer-events-none absolute inset-0 bg-surface-container-lowest/75" />
                              <span className="relative flex flex-col items-center justify-center gap-2 px-4 text-on-surface">
                                <Plus aria-hidden="true" className="size-6 stroke-[1.75]" />
                                <span className="text-sm font-semibold">Diện mạo mới</span>
                              </span>
                            </button>
                          </li>
                          {selectedAvatarLookItems.map((look, index) => (
                            <li key={`${look.id}-${look.previewImage}`} className="min-w-0">
                              <button
                                type="button"
                                aria-haspopup="dialog"
                                onClick={() => setPreviewLook(look)}
                                className="group relative block aspect-4/3 w-full cursor-pointer overflow-hidden rounded-2xl border border-outline-variant bg-surface-container-low text-left hover:border-primary focus-visible:outline-2 focus-visible:outline-primary"
                              >
                                <img
                                  src={look.previewImage}
                                  alt={`Diện mạo ${index + 1} của ${selectedAvatarDisplayName}`}
                                  className="size-full object-cover"
                                />
                                <span className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center gap-2 bg-black/55 px-3 py-2.5 text-white">
                                  <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-primary text-on-primary">
                                    <Check aria-hidden="true" className="size-3 stroke-[3]" />
                                  </span>
                                  <span className="truncate text-sm font-semibold">{look.name}</span>
                                </span>
                              </button>
                            </li>
                          ))}
                        </ul>
                      </section>
                    )}

                    {consent && (
                      <div className="flex flex-col gap-3 rounded-xl border border-outline-variant bg-surface-container-low p-3 text-sm sm:flex-row sm:items-center">
                        <HeyGenConsentQrCode url={consent.url} />
                        <div className="min-w-0 space-y-1">
                          <a
                            className="inline-flex items-center gap-1 font-medium text-primary underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                            href={consent.url}
                            target="_blank"
                            rel="noreferrer"
                          >
                            Mở trang xác nhận consent <ExternalLink className="size-3.5" aria-hidden="true" />
                          </a>
                          <p className="break-all text-xs text-on-surface-variant">{consent.url}</p>
                          <p className="text-xs text-on-surface-variant">
                            Link hết hạn: {new Date(consent.expiresAt).toLocaleString("vi-VN")}. Sau khi gửi video, ERP tự cập nhật trạng thái mỗi 30 giây.
                          </p>
                        </div>
                      </div>
                    )}

                    {(!detail || isAddingLook) && (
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
                    <div className="space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div
                          role="tablist"
                          aria-label="Phân loại giọng nói"
                          onKeyDown={(event) => {
                            const currentIndex = voiceSubTabs.findIndex((item) => item.value === activeVoiceSubTab);
                            const direction = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
                            const targetIndex = event.key === "Home" ? 0 : event.key === "End" ? voiceSubTabs.length - 1 : direction ? (currentIndex + direction + voiceSubTabs.length) % voiceSubTabs.length : -1;
                            if (targetIndex < 0) return;
                            event.preventDefault();
                            const nextSubTab = voiceSubTabs[targetIndex].value;
                            stopVoicePreview();
                            setVoiceSubTab(nextSubTab);
                            voiceSubTabRefs.current[nextSubTab]?.focus();
                          }}
                          className="inline-flex flex-wrap items-center gap-1 rounded-full border border-outline-variant bg-surface-container-low p-1"
                        >
                          {voiceSubTabs.map(({ value, label, count }) => {
                            const active = activeVoiceSubTab === value;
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
                                  "inline-flex min-h-9 items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold text-on-surface-variant hover:text-on-surface focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60",
                                  active && "bg-surface-container-lowest text-on-surface shadow-sm",
                                )}
                              >
                                <span>{label}</span>
                                <span className="tabular-nums text-on-surface-variant">{count}</span>
                              </button>
                            );
                          })}
                        </div>
                        {activeVoiceSubTab !== "avatar" && (
                          <label className="relative min-w-44 flex-1 sm:max-w-xs">
                            <Search aria-hidden="true" className="absolute left-3 top-3 size-4 text-on-surface-variant" />
                            <input
                              type="search"
                              aria-label={activeVoiceSubTab === "account" ? "Tìm voice tài khoản" : "Tìm voice công khai"}
                              placeholder={activeVoiceSubTab === "account" ? "Tìm voice tài khoản" : "Tìm voice công khai"}
                              className={cn(fieldClass, "rounded-full pl-9")}
                              value={voiceQuery}
                              onChange={(event) => {
                                setVoiceQuery(event.target.value);
                                setPublicVoiceLimit(24);
                              }}
                            />
                          </label>
                        )}
                      </div>

                      {detail && activeVoiceSubTab === "avatar" && (
                        <section
                          id="heygen-voice-subpanel-avatar"
                          role="tabpanel"
                          aria-labelledby="heygen-voice-subtab-avatar"
                          className="space-y-4"
                        >
                          <p className="text-pretty text-sm text-on-surface-variant">
                            Giọng nói mặc định của {selectedAvatarDisplayName} trong video. Tạo bản sao giọng mới hoặc chọn từ tab Voice tài khoản / Voice công khai.
                          </p>
                          <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                            <li className="min-w-0">
                              <button
                                type="button"
                                aria-label="Giọng nói mới"
                                aria-haspopup="dialog"
                                disabled={locked}
                                onClick={() => {
                                  stopVoicePreview();
                                  setError("");
                                  setNotice("");
                                  setIsAddingVoice(true);
                                }}
                                className="flex min-h-20 w-full items-center gap-3.5 rounded-2xl border border-dashed border-outline-variant bg-surface-container-low px-4 py-3 text-left hover:border-primary hover:bg-surface-container-lowest focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60"
                              >
                                <span className="flex size-11 shrink-0 items-center justify-center rounded-full border border-outline-variant bg-surface-container-lowest text-on-surface">
                                  <Plus aria-hidden="true" className="size-5" />
                                </span>
                                <span className="min-w-0 flex-1">
                                  <span className="block truncate text-sm font-semibold text-on-surface">Giọng nói mới</span>
                                  <span className="mt-0.5 block truncate text-xs text-on-surface-variant">Tải bản ghi âm hoặc thu âm trực tiếp</span>
                                </span>
                              </button>
                            </li>
                            {selectedVoiceAvatarGroup?.defaultVoiceId && (() => {
                              const defaultMeta = avatarDefaultVoiceItem
                                ? [avatarDefaultVoiceItem.language, avatarDefaultVoiceItem.accent, avatarDefaultVoiceItem.gender].filter(Boolean).join(" · ")
                                : "";
                              const isPlayingDefault = Boolean(avatarDefaultVoiceItem && playingVoiceId === avatarDefaultVoiceItem.id);
                              return (
                                <li className="min-w-0">
                                  <div className="flex min-h-20 w-full items-center gap-3.5 rounded-2xl border border-primary bg-primary/5 px-4 py-3">
                                    {avatarDefaultVoiceItem?.previewAudioUrl ? (
                                      <button
                                        type="button"
                                        aria-label={isPlayingDefault ? `Dừng nghe thử ${avatarDefaultVoiceItem.name}` : `Nghe thử ${avatarDefaultVoiceItem.name}`}
                                        aria-pressed={isPlayingDefault}
                                        onClick={() => toggleVoicePreview(avatarDefaultVoiceItem)}
                                        className={cn(
                                          "flex size-11 shrink-0 items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
                                          isPlayingDefault ? "bg-primary text-on-primary" : "bg-surface-container-lowest text-primary hover:bg-primary hover:text-on-primary",
                                        )}
                                      >
                                        {isPlayingDefault ? <Pause aria-hidden="true" className="size-5" /> : <Play aria-hidden="true" className="size-5" />}
                                      </button>
                                    ) : (
                                      <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-primary/15 text-primary">
                                        <AudioLines aria-hidden="true" className="size-5" />
                                      </span>
                                    )}
                                    <div className="min-w-0 flex-1">
                                      <p className="truncate text-sm font-semibold text-on-surface" title={avatarDefaultVoiceItem?.name || "Giọng nói mặc định"}>
                                        {avatarDefaultVoiceItem?.name || "Giọng nói mặc định"}
                                      </p>
                                      <p className="mt-0.5 truncate text-xs text-on-surface-variant">
                                        {defaultMeta || selectedAvatarDisplayName}
                                      </p>
                                    </div>
                                    <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-primary/15 px-2.5 py-1 text-xs font-semibold text-primary">
                                      <Check aria-hidden="true" className="size-3.5 stroke-[2.5]" />
                                      Mặc định
                                    </span>
                                  </div>
                                </li>
                              );
                            })()}
                          </ul>
                          {selectedVoiceAvatarGroup && (
                            <p className="text-pretty text-xs text-on-surface-variant">
                              Voice mới sẽ được gắn làm voice mặc định sau khi HeyGen xử lý xong{selectedVoiceAvatarGroup.defaultVoiceId ? " và thay voice hiện tại" : ""}.
                            </p>
                          )}
                        </section>
                      )}

                      {activeVoiceSubTab === "account" && (
                        <section
                          id="heygen-voice-subpanel-account"
                          role="tabpanel"
                          aria-labelledby="heygen-voice-subtab-account"
                          className="space-y-4"
                        >
                          <p className="text-pretty text-sm text-on-surface-variant">
                            Các giọng nói riêng của tài khoản HeyGen, dùng chung cho mọi avatar.
                          </p>
                          <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                            {detail && (
                              <li className="min-w-0">
                                <button
                                  type="button"
                                  aria-label="Giọng nói mới"
                                  aria-haspopup="dialog"
                                  disabled={locked}
                                  onClick={() => {
                                    stopVoicePreview();
                                    setError("");
                                    setNotice("");
                                    setIsAddingVoice(true);
                                  }}
                                  className="flex min-h-20 w-full items-center gap-3.5 rounded-2xl border border-dashed border-outline-variant bg-surface-container-low px-4 py-3 text-left hover:border-primary hover:bg-surface-container-lowest focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60"
                                >
                                  <span className="flex size-11 shrink-0 items-center justify-center rounded-full border border-outline-variant bg-surface-container-lowest text-on-surface">
                                    <Plus aria-hidden="true" className="size-5" />
                                  </span>
                                  <span className="min-w-0 flex-1">
                                    <span className="block truncate text-sm font-semibold text-on-surface">Giọng nói mới</span>
                                    <span className="mt-0.5 block truncate text-xs text-on-surface-variant">Tải bản ghi âm hoặc thu âm trực tiếp</span>
                                  </span>
                                </button>
                              </li>
                            )}
                            {filteredAccountVoices.map((voice) => {
                              const isAssigned = detail && selectedVoiceAvatarGroup?.defaultVoiceId === voice.id;
                              const isPlaying = playingVoiceId === voice.id;
                              const meta = [voice.language, voice.accent, voice.gender].filter(Boolean).join(" · ");
                              return (
                                <li key={voice.id} className="min-w-0">
                                  <div className={cn("flex min-h-20 w-full items-center gap-3.5 rounded-2xl border px-4 py-3", isAssigned ? "border-primary bg-primary/5" : "border-outline-variant bg-surface-container-lowest")}>
                                    {voice.previewAudioUrl ? (
                                      <button
                                        type="button"
                                        aria-label={isPlaying ? `Dừng nghe thử ${voice.name}` : `Nghe thử ${voice.name}`}
                                        aria-pressed={isPlaying}
                                        onClick={() => toggleVoicePreview(voice)}
                                        className={cn(
                                          "flex size-11 shrink-0 items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
                                          isPlaying ? "bg-primary text-on-primary" : "bg-primary/10 text-primary hover:bg-primary hover:text-on-primary",
                                        )}
                                      >
                                        {isPlaying ? <Pause aria-hidden="true" className="size-5" /> : <Play aria-hidden="true" className="size-5" />}
                                      </button>
                                    ) : (
                                      <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                                        <AudioLines aria-hidden="true" className="size-5" />
                                      </span>
                                    )}
                                    <div className="min-w-0 flex-1">
                                      <p className="truncate text-sm font-semibold text-on-surface" title={voice.name}>{voice.name}</p>
                                      {meta && <p className="mt-0.5 truncate text-xs text-on-surface-variant">{meta}</p>}
                                    </div>
                                    {detail && (isAssigned ? (
                                      <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-primary/15 px-2.5 py-1 text-xs font-semibold text-primary">
                                        <Check aria-hidden="true" className="size-3.5 stroke-[2.5]" />
                                        Đang là mặc định
                                      </span>
                                    ) : (
                                      <button
                                        type="button"
                                        disabled={locked}
                                        onClick={() => void handleSelectDefaultVoice(voice)}
                                        className={cn(buttonClass, "min-h-8 shrink-0 rounded-full px-3 text-xs")}
                                      >
                                        Đặt làm mặc định
                                      </button>
                                    ))}
                                  </div>
                                </li>
                              );
                            })}
                          </ul>
                          {filteredAccountVoices.length === 0 && (
                            <p className="rounded-xl border border-dashed border-outline-variant p-5 text-center text-sm text-on-surface-variant">
                              {normalizedVoiceQuery ? "Không tìm thấy giọng nói tài khoản phù hợp." : "Chưa có giọng nói riêng trong tài khoản."}
                            </p>
                          )}
                        </section>
                      )}

                      {activeVoiceSubTab === "public" && (
                        <section
                          id="heygen-voice-subpanel-public"
                          role="tabpanel"
                          aria-labelledby="heygen-voice-subtab-public"
                          className="space-y-4"
                        >
                          <p className="text-pretty text-sm text-on-surface-variant">
                            Thư viện giọng nói công khai của HeyGen. Nghe thử và chọn làm giọng mặc định cho avatar.
                          </p>
                          {visiblePublicVoices.length > 0 ? (
                            <>
                              <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                                {visiblePublicVoices.map((voice) => {
                                  const isAssigned = detail && selectedVoiceAvatarGroup?.defaultVoiceId === voice.id;
                                  const isPlaying = playingVoiceId === voice.id;
                                  const meta = [voice.language, voice.accent, voice.gender].filter(Boolean).join(" · ");
                                  return (
                                    <li key={voice.id} className="min-w-0">
                                      <div className={cn("flex min-h-20 w-full items-center gap-3.5 rounded-2xl border px-4 py-3", isAssigned ? "border-primary bg-primary/5" : "border-outline-variant bg-surface-container-lowest")}>
                                        {voice.previewAudioUrl ? (
                                          <button
                                            type="button"
                                            aria-label={isPlaying ? `Dừng nghe thử ${voice.name}` : `Nghe thử ${voice.name}`}
                                            aria-pressed={isPlaying}
                                            onClick={() => toggleVoicePreview(voice)}
                                            className={cn(
                                              "flex size-11 shrink-0 items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
                                              isPlaying ? "bg-primary text-on-primary" : "bg-surface-container-low text-on-surface hover:bg-primary/10 hover:text-primary",
                                            )}
                                          >
                                            {isPlaying ? <Pause aria-hidden="true" className="size-5" /> : <Play aria-hidden="true" className="size-5" />}
                                          </button>
                                        ) : (
                                          <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-surface-container-low text-on-surface-variant">
                                            <Volume2 aria-hidden="true" className="size-5" />
                                          </span>
                                        )}
                                        <div className="min-w-0 flex-1">
                                          <p className="truncate text-sm font-semibold text-on-surface" title={voice.name}>{voice.name}</p>
                                          {meta && <p className="mt-0.5 truncate text-xs text-on-surface-variant">{meta}</p>}
                                        </div>
                                        {detail && (isAssigned ? (
                                          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-primary/15 px-2.5 py-1 text-xs font-semibold text-primary">
                                            <Check aria-hidden="true" className="size-3.5 stroke-[2.5]" />
                                            Đang là mặc định
                                          </span>
                                        ) : (
                                          <button
                                            type="button"
                                            disabled={locked}
                                            onClick={() => void handleSelectDefaultVoice(voice)}
                                            className={cn(buttonClass, "min-h-8 shrink-0 rounded-full px-3 text-xs")}
                                          >
                                            Đặt làm mặc định
                                          </button>
                                        ))}
                                      </div>
                                    </li>
                                  );
                                })}
                              </ul>
                              {filteredPublicVoices.length > visiblePublicVoices.length && (
                                <div className="flex justify-center">
                                  <button
                                    type="button"
                                    className={cn(buttonClass, "rounded-full px-5")}
                                    onClick={() => setPublicVoiceLimit((current) => current + 24)}
                                  >
                                    Xem thêm ({filteredPublicVoices.length - visiblePublicVoices.length} giọng nói)
                                  </button>
                                </div>
                              )}
                            </>
                          ) : (
                            <p className="rounded-xl border border-dashed border-outline-variant p-5 text-center text-sm text-on-surface-variant">
                              {normalizedVoiceQuery ? "Không tìm thấy giọng nói công khai phù hợp." : "Chưa có danh sách giọng nói công khai."}
                            </p>
                          )}
                        </section>
                      )}
                    </div>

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
                              className="group relative flex aspect-4/3 w-full flex-col items-center justify-center gap-2 overflow-hidden rounded-2xl border border-outline-variant bg-surface-container-low text-center hover:border-primary focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60"
                            >
                              {selectedAvatarPreview && (
                                <img
                                  src={selectedAvatarPreview}
                                  alt=""
                                  aria-hidden="true"
                                  className="pointer-events-none absolute inset-0 size-full scale-110 object-cover opacity-25 blur-md"
                                />
                              )}
                              <span aria-hidden="true" className="pointer-events-none absolute inset-0 bg-surface-container-lowest/75" />
                              <span className="relative flex flex-col items-center justify-center gap-2 px-4 text-on-surface">
                                <Plus aria-hidden="true" className="size-6 stroke-[1.75]" />
                                <span className="text-sm font-semibold">Khung cảnh mới</span>
                              </span>
                            </button>
                          </li>
                          {sceneAssets.map((asset) => {
                            const isDefaultScene = Boolean(detail && selectedAvatarGroup?.defaultSceneAssetId === asset.assetId);
                            const isVideoScene = Boolean(asset.url && asset.mimeType.startsWith("video/"));
                            return (
                              <li key={asset.assetId} className="min-w-0">
                                <div className={cn("relative aspect-4/3 w-full overflow-hidden rounded-2xl border bg-surface-container-low", isDefaultScene ? "border-primary" : "border-outline-variant")}>
                                  {asset.url && asset.mimeType.startsWith("image/") ? (
                                    <img src={asset.url} alt={`Xem trước khung cảnh ${asset.name}`} loading="lazy" className="size-full object-cover" />
                                  ) : isVideoScene ? (
                                    <video src={asset.url} controls preload="metadata" aria-label={`Xem trước khung cảnh ${asset.name}`} className="size-full object-cover" />
                                  ) : (
                                    <div className="flex size-full items-center justify-center text-on-surface-variant">
                                      <Image aria-hidden="true" className="size-8" />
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
                                          "size-9 min-h-9 rounded-full p-0 shadow-sm",
                                          isDefaultScene
                                            ? "border-primary bg-primary text-on-primary hover:opacity-90"
                                            : "bg-surface-container-lowest/90 text-on-surface-variant hover:text-primary",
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
                                      className={cn(buttonClass, "size-9 min-h-9 rounded-full bg-surface-container-lowest/90 p-0 text-error shadow-sm")}
                                      disabled={isWorking}
                                      onClick={() => setPendingSceneDelete(asset)}
                                    >
                                      <Trash2 className="size-4" aria-hidden="true" />
                                    </button>
                                  </div>
                                  <div
                                    className={cn(
                                      "pointer-events-none absolute flex items-center gap-2 bg-black/55 px-3 py-2 text-white",
                                      isVideoScene ? "left-2.5 top-2.5 max-w-[calc(100%-6.5rem)] rounded-full" : "inset-x-0 bottom-0",
                                    )}
                                  >
                                    {isDefaultScene && (
                                      <Star aria-hidden="true" className="size-3.5 shrink-0 fill-current text-primary" />
                                    )}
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
                    </section>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
      <ErpModal
        isOpen={Boolean(detail && previewLook)}
        native
        title={previewLook?.name || selectedAvatarDisplayName}
        maxWidth="max-w-3xl"
        onClose={() => setPreviewLook(null)}
      >
        {previewLook && (
          <div className="space-y-5">
            <div className="overflow-hidden rounded-2xl border border-outline-variant bg-surface-container-low">
              <img
                src={previewLook.previewImage}
                alt={`Xem trước diện mạo ${previewLook.name}`}
                className="mx-auto max-h-[60dvh] w-full object-contain"
              />
            </div>
            {onUseInVideo && (previewLook.avatarId || selectedAvatarIdForVideo) && (
              <div className="flex justify-center">
                <button
                  type="button"
                  disabled={locked}
                  onClick={() => {
                    const targetId = previewLook.avatarId || selectedAvatarIdForVideo;
                    setPreviewLook(null);
                    if (targetId) onUseInVideo(targetId);
                  }}
                  className={cn(primaryButtonClass, "min-h-11 w-full max-w-sm rounded-full bg-on-surface text-surface")}
                >
                  <Video aria-hidden="true" className="size-4" />
                  Dùng trong video
                </button>
              </div>
            )}
          </div>
        )}
      </ErpModal>
      <ErpModal
        isOpen={detail && isAddingVoice}
        native
        title="Tạo giọng nói mới"
        maxWidth="max-w-2xl"
        closeDisabled={locked}
        onClose={() => {
          stopVoicePreview();
          setIsAddingVoice(false);
        }}
      >
        {renderCreateVoiceForm(true)}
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
    </ErpModal>
  );
}
