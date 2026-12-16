/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unused-vars, react-hooks/exhaustive-deps, react-refresh/only-export-components */
import { Suspense, lazy, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { X, ChevronLeft, ChevronRight, Play, Download, Trash2, Pencil, LoaderCircle, CheckCircle2 } from "lucide-react";
import { elevenlabsApi } from "../../api/elevenlabs";
import { type HeyGenAvatarGroup, type HeyGenAvatarSetupOrder, type HeyGenCompanyAsset, type HeyGenLibraryItem, heygenApi } from "../../api/heygen";
import type { ElevenLabsAudioRecord } from "./HeyGenPopovers";
import { HeyGenVideoItem } from "./HeyGenVideoItem";
import { HeyGenVideoPreview } from "./HeyGenVideoPreview";
import { HeyGenVerticalToolbar, type HeyGenTab } from "./HeyGenVerticalToolbar";
import { DirectVoiceStyleModal, EditVoiceEngineModal, VoiceMirrorModal } from "./HeyGenVoiceDeliveryModals";
import {
  DEFAULT_HEYGEN_VOICE_SETTINGS,
  getHeyGenModelIdByEngineType,
  HEYGEN_LIP_SYNC_MODEL_ID,
  HEYGEN_MODEL_OPTIONS,
  HEYGEN_THEME,
  HEYGEN_VOICE_ENHANCE_KEYWORDS,
  isHeyGenLipSyncModel,
  type HeyGenVoiceSettings,
} from "./heygenTheme";
import { marketingService } from "../../../campaign/services/marketingService";
import { toast } from "../../../../../pages/Toast";
import { socketService } from "../../../../../services/socketService";
import { ConfirmDialog } from "../../../../../components/common/ConfirmDialog";
import { ErpModal } from "../../../../../components/common/ErpModal";
import { HeyGenConsentDialog } from "./HeyGenConsentDialog";
import { HeyGenResourceManagerDialog } from "./HeyGenResourceManagerDialog";
import { HeyGenVideoHub, type HeyGenHistoryRecord, type HeyGenVideoDraft } from "./HeyGenVideoHub";
import { HeyGenQuickVideoWizard } from "./HeyGenQuickVideoWizard";

const HEYGEN_VIDEO_DRAFTS_STORAGE_KEY = "igen_heygen_video_drafts_v1";

function loadStoredVideoDrafts(): HeyGenVideoDraft[] {
  try {
    const raw = window.localStorage.getItem(HEYGEN_VIDEO_DRAFTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveStoredVideoDrafts(drafts: HeyGenVideoDraft[]) {
  try {
    window.localStorage.setItem(HEYGEN_VIDEO_DRAFTS_STORAGE_KEY, JSON.stringify(drafts.slice(0, 50)));
  } catch {
    // Ignore storage quota / private mode errors
  }
}

const HeyGenOptionsDrawer = lazy(() =>
  import("./HeyGenOptionsDrawer").then((module) => ({ default: module.HeyGenOptionsDrawer }))
);
const PickerPopover = lazy(() =>
  import("./HeyGenPopovers").then((module) => ({ default: module.PickerPopover }))
);
const VoiceSourcePopover = lazy(() =>
  import("./VoiceSourcePopover").then((module) => ({ default: module.VoiceSourcePopover }))
);
const ModelSelectionPopover = lazy(() =>
  import("./HeyGenPopovers").then((module) => ({ default: module.ModelSelectionPopover }))
);

const TERMINAL_JOB_STATES = new Set(["completed", "failed", "error", "canceled"]);
const HISTORY_PAGE_SIZE = 6;
const HEYGEN_FALLBACK_POLL_DELAYS = [8000, 20000] as const;

function isPlayableVideoUrl(url?: string | null) {
  const value = String(url || "").trim();
  return value.startsWith("http://") || value.startsWith("https://");
}

function applyAvatarConsentStatus(avatars: HeyGenLibraryItem[], groups: HeyGenAvatarGroup[]) {
  const groupsById = new Map(groups.map((group) => [group.id, group]));
  const digitalTwinGroupByAvatarId = new Map(
    groups.flatMap((group) => (group.digitalTwinAvatarIds || []).map((avatarId) => [avatarId, group] as const)),
  );
  return avatars.map((avatar) => {
    const digitalTwinGroup = digitalTwinGroupByAvatarId.get(avatar.id);
    const group = digitalTwinGroup || (avatar.groupId ? groupsById.get(avatar.groupId) : undefined);
    const requiresConsent = String(avatar.avatarType || "").toLowerCase() === "digital_twin" || Boolean(digitalTwinGroup);
    return {
      ...avatar,
      requiresConsent,
      consentStatus: requiresConsent ? String(group?.consentStatus || "unknown").toLowerCase() : undefined,
    };
  });
}

function getAvatarConsentMessage(avatar?: HeyGenLibraryItem | null) {
  const name = avatar?.name ? `“${avatar.name}”` : "này";
  switch (String(avatar?.consentStatus || "").toLowerCase()) {
    case "pending":
      return `Avatar ${name} đang chờ người trong video xác nhận consent.`;
    case "submitted":
    case "in_review":
      return `HeyGen đang xác minh consent cho avatar ${name}. Chưa thể tạo video.`;
    case "rejected":
      return `Consent của avatar ${name} cần được xác thực lại trong Quản lý consent.`;
    default:
      return `Avatar digital twin ${name} chưa xác thực consent. Hãy xác thực trong Quản lý consent trước khi tạo video.`;
  }
}

export function translateJobStatus(status: string): string {
  const s = String(status || "").toLowerCase().trim();
  switch (s) {
    case "waiting":
    case "pending":
      return "Đang chờ trong hàng đợi";
    case "processing":
    case "running":
      return "Đang tạo video...";
    case "completed":
      return "Hoàn thành";
    case "failed":
    case "error":
      return "Thất bại";
    case "canceled":
      return "Đã hủy";
    default:
      return status;
  }
}

export function HeyGenWorkspace({
  initialPrompt,
  onEditVideo,
  cardId,
  onMediaSaved,
  autoTrigger,
  engineType,
  usePersonalVoice,
  headerLeading,
}: {
  initialPrompt?: string;
  onEditVideo?: (url: string) => void;
  cardId?: string;
  onMediaSaved?: (cardId: string, mediaUrl: string, type: 'image' | 'video' | 'audio') => void;
  autoTrigger?: boolean;
  engineType?: string;
  usePersonalVoice?: boolean;
  headerLeading?: ReactNode;
}) {
  const [avatars, setAvatars] = useState<HeyGenLibraryItem[]>([]);
  const [isLoadingLibrary, setIsLoadingLibrary] = useState(false);
  const [audioRecords, setAudioRecords] = useState<ElevenLabsAudioRecord[]>([]);
  const [selectedAvatarId, setSelectedAvatarId] = useState("");
  const [selectedAudioRecordId, setSelectedAudioRecordId] = useState("");
  const [selectedAvatarModel, setSelectedAvatarModel] = useState(
    getHeyGenModelIdByEngineType(engineType)
  );
  const [voices, setVoices] = useState<HeyGenLibraryItem[]>([]);
  const [personalVoices, setPersonalVoices] = useState<HeyGenLibraryItem[]>([]);
  const [isRefreshingPersonalVoices, setIsRefreshingPersonalVoices] = useState(false);
  const [personalVoiceRefreshError, setPersonalVoiceRefreshError] = useState("");
  const [selectedHeyGenVoiceId, setSelectedHeyGenVoiceId] = useState("");
  const [usePersonalVoiceMode, setUsePersonalVoiceMode] = useState(
    usePersonalVoice ?? true
  );
  const [voicePickerTab, setVoicePickerTab] = useState<"third-party" | "personal">(
    (usePersonalVoice ?? true) ? "personal" : "third-party"
  );
  const [avatarThreeScript, setAvatarThreeScript] = useState(initialPrompt || "");
  const [history, setHistory] = useState<any[]>([]);
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);
  const [hasLoadedHistory, setHasLoadedHistory] = useState(false);
  const [isLoadingAudioHistory, setIsLoadingAudioHistory] = useState(false);
  const [hasLoadedAudioHistory, setHasLoadedAudioHistory] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [aspectRatio, setAspectRatio] = useState<"16:9" | "9:16" | "1:1">("16:9");
  const [jobStatus, setJobStatus] = useState("");
  const [jobVideoUrl, setJobVideoUrl] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [warnings, setWarnings] = useState<string[]>([]);
  const [isAvatarPickerOpen, setIsAvatarPickerOpen] = useState(false);
  const [avatarSetupOrder, setAvatarSetupOrder] = useState<HeyGenAvatarSetupOrder | null>(null);
  const [isAvatarSetupPaymentOpen, setIsAvatarSetupPaymentOpen] = useState(false);
  const [isAvatarSetupSuccessOpen, setIsAvatarSetupSuccessOpen] = useState(false);
  const [isAvatarConsentOpen, setIsAvatarConsentOpen] = useState(false);
  const [workspaceView, setWorkspaceView] = useState<"avatars" | "create">(cardId || autoTrigger ? "create" : "avatars");
  const [createSubView, setCreateSubView] = useState<"hub" | "editor" | "all">(cardId || autoTrigger ? "editor" : "hub");
  const [quickWizardAvatarId, setQuickWizardAvatarId] = useState<string | null>(null);
  const [videoDrafts, setVideoDrafts] = useState<HeyGenVideoDraft[]>(() => loadStoredVideoDrafts());
  const [activeDraftId, setActiveDraftId] = useState<string | null>(null);
  const [sceneAssets, setSceneAssets] = useState<HeyGenCompanyAsset[]>([]);
  const [backgroundAssetId, setBackgroundAssetId] = useState("");
  const [avatarGroups, setAvatarGroups] = useState<HeyGenAvatarGroup[]>([]);
  const [avatarGroupsLoaded, setAvatarGroupsLoaded] = useState(false);
  const [isCreatingAvatarSetupOrder, setIsCreatingAvatarSetupOrder] = useState(false);
  const [avatarSetupOrderError, setAvatarSetupOrderError] = useState("");
  const [isAudioPickerOpen, setIsAudioPickerOpen] = useState(false);
  const [isModelPickerOpen, setIsModelPickerOpen] = useState(false);
  const [isCardAudioLoaded, setIsCardAudioLoaded] = useState(false);
  const autoTriggeredRef = useRef(false);
  const lastAvatarConsentRefreshAtRef = useRef(0);
  const personalVoiceRefreshInFlightRef = useRef(false);
  const [historyPage, setHistoryPage] = useState(1);
  const [previewItem, setPreviewItem] = useState<any | null>(null);
  const [pendingDeleteVideoId, setPendingDeleteVideoId] = useState<string | null>(null);
  const [isDeletingHistory, setIsDeletingHistory] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);
  const carouselRef = useRef<HTMLDivElement | null>(null);
  const [previewVideoUrl, setPreviewVideoUrl] = useState("");
  const [activeTab, setActiveTab] = useState<HeyGenTab>("avatar");
  const [isDrawerOpen, setIsDrawerOpen] = useState(true);
  const [enableCaption, setEnableCaption] = useState(false);
  const [captionPreset, setCaptionPreset] = useState<"brand" | "clean" | "outline" | "highlight">("brand");
  const [captionFontFamily, setCaptionFontFamily] = useState('"Be Vietnam Pro", Inter, sans-serif');
  const [captionFontSize, setCaptionFontSize] = useState(28);
  const [captionPrimaryColor, setCaptionPrimaryColor] = useState("#9bff4f");
  const [captionSecondaryColor, setCaptionSecondaryColor] = useState("#ffffff");
  const [captionPosition, setCaptionPosition] = useState<"top" | "middle" | "bottom">("bottom");
  const [captionOffset, setCaptionOffset] = useState({ x: 50, y: 86 });
  const [avatarBackground, setAvatarBackground] = useState<"customize" | "remove" | "color">("customize");
  const [avatarLayout, setAvatarLayout] = useState<"original" | "circle">("original");
  const [backgroundColor, setBackgroundColor] = useState("#ffffff");
  const [expressiveMotion, setExpressiveMotion] = useState(true);
  const [motionText, setMotionText] = useState("");
  const [voiceSettings, setVoiceSettings] = useState<HeyGenVoiceSettings>(DEFAULT_HEYGEN_VOICE_SETTINGS);
  const [mirroredAudioUrl, setMirroredAudioUrl] = useState("");
  const [isEditVoiceModalOpen, setIsEditVoiceModalOpen] = useState(false);
  const [isDirectStyleModalOpen, setIsDirectStyleModalOpen] = useState(false);
  const [isVoiceMirrorModalOpen, setIsVoiceMirrorModalOpen] = useState(false);
  const [voiceSubPanelRequest, setVoiceSubPanelRequest] = useState<{ tab: "settings" | "delivery"; seq: number } | null>(null);
  const [cutoutByAvatarKey, setCutoutByAvatarKey] = useState<Record<string, string>>({});
  const [isRemovingAvatarBg, setIsRemovingAvatarBg] = useState(false);
  const historySectionRef = useRef<HTMLDivElement | null>(null);

  const openAvatarSetupPayment = async () => {
    setIsAvatarPickerOpen(false);
    setIsAvatarSetupPaymentOpen(true);
    setAvatarSetupOrder(null);
    setAvatarSetupOrderError("");
    setIsCreatingAvatarSetupOrder(true);
    try {
      const order = await heygenApi.createAvatarSetupOrder();
      setAvatarSetupOrder(order);
    } catch (error) {
      setAvatarSetupOrderError(error instanceof Error ? error.message : "Không thể tạo đơn setup avatar.");
    } finally {
      setIsCreatingAvatarSetupOrder(false);
    }
  };

  useEffect(() => {
    if (!avatarSetupOrder || avatarSetupOrder.status !== "pending") return;
    let active = true;
    let pending = false;
    const checkPayment = async () => {
      if (pending) return;
      pending = true;
      try {
        const updated = await heygenApi.getAvatarSetupOrder(avatarSetupOrder.id);
        if (!active) return;
        setAvatarSetupOrder(updated);
        if (updated.status === "paid") {
          setIsAvatarSetupPaymentOpen(false);
          setIsAvatarSetupSuccessOpen(true);
        }
      } catch {
        // Keep polling so temporary network errors do not lose payment confirmation.
      } finally {
        pending = false;
      }
    };
    const intervalId = window.setInterval(() => void checkPayment(), 4_000);
    void checkPayment();
    return () => {
      active = false;
      window.clearInterval(intervalId);
    };
  }, [avatarSetupOrder?.id, avatarSetupOrder?.status]);

  const activeDraft = useMemo(
    () => (activeDraftId ? videoDrafts.find((d) => d.id === activeDraftId) || null : null),
    [activeDraftId, videoDrafts]
  );
  const selectedAvatar = useMemo(() => {
    const matched = avatars.find((avatar) => avatar.id === selectedAvatarId);
    if (matched) return matched;
    if (!selectedAvatarId && activeDraft?.previewImage) {
      return {
        id: "",
        name: activeDraft.title || "Video đang chỉnh sửa",
        previewImage: activeDraft.previewImage,
      } as any;
    }
    return avatars[0] || null;
  }, [avatars, selectedAvatarId, activeDraft?.previewImage, activeDraft?.title]);
  const selectedAvatarDefaultSceneId = selectedAvatar?.groupId
    ? avatarGroups.find((group) => group.id === selectedAvatar.groupId)?.defaultSceneAssetId || ""
    : "";

  useEffect(() => {
    if (!avatarGroupsLoaded || !selectedAvatar) return;
    setBackgroundAssetId(selectedAvatarDefaultSceneId);
  }, [avatarGroupsLoaded, selectedAvatar?.id, selectedAvatarDefaultSceneId]);

  const isSelectedAvatarConsentBlocked = Boolean(
    selectedAvatar?.requiresConsent && String(selectedAvatar.consentStatus || "").toLowerCase() !== "accepted",
  );
  const selectedAudio = useMemo(() => audioRecords.find((record) => record._id === selectedAudioRecordId) || audioRecords[0] || null, [audioRecords, selectedAudioRecordId]);
  const selectedModel = useMemo(
    () => HEYGEN_MODEL_OPTIONS.find((item) => item.id === selectedAvatarModel) || HEYGEN_MODEL_OPTIONS.find((item) => item.id === "Tiêu chuẩn") || HEYGEN_MODEL_OPTIONS[0],
    [selectedAvatarModel]
  );
  const selectedHeyGenVoice = useMemo(
    () => personalVoices.find((v) => v.id === selectedHeyGenVoiceId) || voices.find((v) => v.id === selectedHeyGenVoiceId) || personalVoices[0] || voices[0] || null,
    [personalVoices, voices, selectedHeyGenVoiceId]
  );
  const personalHeyGenVoices = useMemo(() => personalVoices, [personalVoices]);
  const activeScript = useMemo(() => {
    if (isHeyGenLipSyncModel(selectedAvatarModel) || usePersonalVoiceMode) {
      return avatarThreeScript;
    }
    return selectedAudio?.prompt || selectedAudio?.metadata?.title || "";
  }, [selectedAvatarModel, usePersonalVoiceMode, avatarThreeScript, selectedAudio]);
  const selectedAvatarCutoutKey = selectedAvatar?.id && selectedAvatar?.previewImage
    ? `${selectedAvatar.id}::${selectedAvatar.previewImage}`
    : "";
  const selectedAvatarCutoutUrl = selectedAvatarCutoutKey ? cutoutByAvatarKey[selectedAvatarCutoutKey] || "" : "";

  useEffect(() => {
    const needsCutout = Boolean(backgroundAssetId) || avatarBackground === "remove" || avatarBackground === "color";
    if (!needsCutout || !selectedAvatar?.id || !selectedAvatar?.previewImage || !selectedAvatarCutoutKey) {
      setIsRemovingAvatarBg(false);
      return;
    }
    if (cutoutByAvatarKey[selectedAvatarCutoutKey]) {
      setIsRemovingAvatarBg(false);
      return;
    }

    let cancelled = false;
    setIsRemovingAvatarBg(true);
    heygenApi
      .removeAvatarBackgroundPreview(selectedAvatar.id, selectedAvatar.previewImage)
      .then((res) => {
        if (cancelled) return;
        if (res?.imageUrl) {
          setCutoutByAvatarKey((prev) => ({ ...prev, [selectedAvatarCutoutKey]: res.imageUrl }));
        }
      })
      .catch((error: any) => {
        if (cancelled) return;
        toast.error(error?.message || "Không thể xóa nền ảnh xem trước avatar.");
      })
      .finally(() => {
        if (!cancelled) setIsRemovingAvatarBg(false);
      });

    return () => {
      cancelled = true;
    };
  }, [avatarBackground, backgroundAssetId, selectedAvatar?.id, selectedAvatar?.previewImage, selectedAvatarCutoutKey, cutoutByAvatarKey]);

  const totalHistoryPages = Math.max(1, Math.ceil(history.length / HISTORY_PAGE_SIZE));
  const paginatedHistory = history.slice((historyPage - 1) * HISTORY_PAGE_SIZE, historyPage * HISTORY_PAGE_SIZE);

  useEffect(() => {
    void loadWorkspaceData();
  }, []);

  useEffect(() => {
    const refreshConsentOnReturn = () => {
      if (document.visibilityState === "visible") void refreshAvatarConsentStatus();
    };
    window.addEventListener("focus", refreshConsentOnReturn);
    window.addEventListener("pageshow", refreshConsentOnReturn);
    document.addEventListener("visibilitychange", refreshConsentOnReturn);
    return () => {
      window.removeEventListener("focus", refreshConsentOnReturn);
      window.removeEventListener("pageshow", refreshConsentOnReturn);
      document.removeEventListener("visibilitychange", refreshConsentOnReturn);
    };
  }, []);

  useEffect(() => {
    if (cardId) {
      const loadCardAudio = async () => {
        setIsCardAudioLoaded(false);
        try {
          const card = await marketingService.getCardById(cardId);
          if (card) {
            const cardRatio = (card as any).videoAspectRatio || (card as any).aspectRatio || (card.channel === "TikTok" ? "9:16" : "16:9");
            if (cardRatio === "9:16" || cardRatio === "1:1" || cardRatio === "16:9") {
              setAspectRatio(cardRatio as any);
            }
            if (card.engineType === 'avatar_iii') {
              setSelectedAvatarModel(HEYGEN_LIP_SYNC_MODEL_ID);
              setUsePersonalVoiceMode(true);
              if (card.avatarId) {
                setSelectedAvatarId(card.avatarId);
              }
              if (card.voiceId) {
                setSelectedHeyGenVoiceId(card.voiceId);
              }
              setAvatarThreeScript((current) => card.inputText || card.voiceScript || current || initialPrompt || "");
              toast.info(`Đã nạp kịch bản Đồng bộ khẩu hình cho bài đăng: "${card.title}"`);
            } else {
              const hasPersonalVoiceCardState = card.usePersonalVoice || Boolean(card.voiceId && (card.inputText || card.voiceScript));
              setUsePersonalVoiceMode(hasPersonalVoiceCardState);
              if (hasPersonalVoiceCardState) {
                setVoicePickerTab("personal");
              }
              if (card.engineType) {
                setSelectedAvatarModel(getHeyGenModelIdByEngineType(card.engineType));
              } else {
                setSelectedAvatarModel("Tiêu chuẩn");
              }
              if (card.avatarId) {
                setSelectedAvatarId(card.avatarId);
              }
              if (hasPersonalVoiceCardState) {
                if (card.voiceId) {
                  setSelectedHeyGenVoiceId(card.voiceId);
                }
                setAvatarThreeScript((current) => card.inputText || card.voiceScript || current || initialPrompt || "");
              }
              if (card.audioRecordId) {
                setSelectedAudioRecordId(card.audioRecordId);
              }
              if (card.audioUrl) {
                setAudioRecords((prev) => {
                  const alreadyExists = prev.some(item => item._id === card.audioRecordId);
                  if (alreadyExists) return prev;
                  const newRecord = {
                    _id: card.audioRecordId || `mod_aud_${Date.now()}`,
                    url: card.audioUrl!,
                    title: card.title || "Giọng nói được tạo",
                    description: "Nạp từ kịch bản bài đăng",
                    generatedAt: card.generatedAt || new Date().toISOString()
                  } as any;
                  return [newRecord, ...prev];
                });
                toast.info(`Đã tự động nạp giọng nói cho bài đăng: "${card.title}"`);
              }
            }
          }
        } catch (err) {
          console.error("Lỗi nạp audio từ card trong HeyGen:", err);
        } finally {
          setIsCardAudioLoaded(true);
        }
      };
      void loadCardAudio();
    } else {
      setIsCardAudioLoaded(true);
    }
  }, [cardId]);

  useEffect(() => {
    if (usePersonalVoiceMode) {
      if (!selectedHeyGenVoiceId && personalVoices[0]?.id) {
        setSelectedHeyGenVoiceId(personalVoices[0].id);
        return;
      }
      if (selectedHeyGenVoiceId && !personalVoices.some((voice) => voice.id === selectedHeyGenVoiceId) && personalVoices[0]?.id) {
        setSelectedHeyGenVoiceId(personalVoices[0].id);
      }
      return;
    }

    if (!selectedAudioRecordId && audioRecords[0]?._id) {
      setSelectedAudioRecordId(audioRecords[0]._id);
    }
  }, [usePersonalVoiceMode, personalVoices, selectedHeyGenVoiceId, audioRecords, selectedAudioRecordId]);

  useEffect(() => {
    if (autoTrigger && !isLoadingLibrary && isCardAudioLoaded && !isSelectedAvatarConsentBlocked && !autoTriggeredRef.current) {
      const usesTextToVoice = isHeyGenLipSyncModel(selectedAvatarModel) || usePersonalVoiceMode;
      if (usesTextToVoice) {
        if (selectedAvatarId && selectedHeyGenVoiceId && avatarThreeScript.trim()) {
          autoTriggeredRef.current = true;
          toast.info("Đang tự động khởi tạo video người dẫn AI...");
          void handleGenerate();
        }
      } else {
        if (selectedAvatarId && selectedAudioRecordId) {
          autoTriggeredRef.current = true;
          toast.info("Chế độ AutoTrigger: Tự động khởi chạy kết xuất Video Avatar...");
          void handleGenerate();
        }
      }
    }
  }, [autoTrigger, isLoadingLibrary, isCardAudioLoaded, isSelectedAvatarConsentBlocked, selectedAvatarModel, usePersonalVoiceMode, selectedAvatarId, selectedHeyGenVoiceId, selectedAudioRecordId, avatarThreeScript]);

  useEffect(() => {
    setHistoryPage(1);
  }, [history.length]);

  useEffect(() => {
    if (historyPage > totalHistoryPages) {
      setHistoryPage(totalHistoryPages);
    }
  }, [historyPage, totalHistoryPages]);

  useEffect(() => {
    if (!historySectionRef.current || hasLoadedHistory) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const [entry] = entries;
        if (!entry?.isIntersecting) return;
        void loadHistoryData();
        observer.disconnect();
      },
      { rootMargin: "240px 0px" }
    );

    observer.observe(historySectionRef.current);
    return () => observer.disconnect();
  }, [hasLoadedHistory]);

  useEffect(() => {
    if (workspaceView === "create" && !hasLoadedHistory && !isLoadingHistory) {
      void loadHistoryData();
    }
  }, [workspaceView, hasLoadedHistory, isLoadingHistory]);

  useEffect(() => {
    if (!hasLoadedHistory) return;
    const hasActiveJobs = history.some((item) => !TERMINAL_JOB_STATES.has(String(item.status || "").toLowerCase()));
    if (!hasActiveJobs) return;
    const interval = window.setInterval(async () => {
      try {
        const historyRes = await heygenApi.getVideoHistory();
        setHistory(historyRes.history || []);
      } catch (error) {
        console.error("Failed to poll video history:", error);
      }
    }, 10000);
    return () => window.clearInterval(interval);
  }, [history]);

  useEffect(() => {
    const unsubscribe = socketService.onVideoStatusUpdated((data) => {
      console.log("[HeyGenWorkspace] Real-time video update received:", data);

      // Reload history so user sees the update instantly
      reloadHistoryData().catch((err) => console.error("Error reloading history on socket event:", err));

      // Determine video title and status
      const videoTitle = data.updates?.[0]?.metadata?.title || "Video AI HeyGen";
      const statusText = String(data.status).toLowerCase();

      if (statusText === "completed" || statusText === "success") {
        toast.success(`Video "${videoTitle}" đã tạo thành công!`);
      } else if (statusText === "failed" || statusText === "error") {
        toast.error(`Video "${videoTitle}" tạo thất bại.`);
      } else {
        toast.info(`ℹ️ Video "${videoTitle}" đang: ${translateJobStatus(data.status)}`);
      }
    });

    return () => {
      unsubscribe();
    };
  }, []);

  async function loadWorkspaceData() {
    setIsLoadingLibrary(true);
    setErrorMessage("");
    try {
      const [libraryResult, assetsResult, consentResult] = await Promise.allSettled([
        heygenApi.getLibrary({ force: true }),
        heygenApi.listAssets("scene"),
        heygenApi.getAvatarGroups(),
      ]);
      if (assetsResult.status === "fulfilled") setSceneAssets(assetsResult.value);
      if (consentResult.status === "fulfilled") {
        setAvatarGroups(consentResult.value);
        setAvatarGroupsLoaded(true);
      }
      if (libraryResult.status === "fulfilled") {
        const consentGroups = consentResult.status === "fulfilled" ? consentResult.value : [];
        const nextAvatars = applyAvatarConsentStatus(libraryResult.value.avatars || [], consentGroups);
        const nextVoices = libraryResult.value.voices || [];
        const nextPersonalVoices = libraryResult.value.personalVoices || [];
        setAvatars(nextAvatars);
        setVoices(nextVoices);
        setPersonalVoices(nextPersonalVoices);
        setWarnings(libraryResult.value.warnings || []);
        setSelectedAvatarId((current) => current && nextAvatars.some((avatar) => avatar.id === current) ? current : nextAvatars[0]?.id || "");
        setSelectedHeyGenVoiceId((current) => {
          const personalIds = new Set(nextPersonalVoices.map((voice) => voice.id));
          const allIds = new Set(nextVoices.map((voice) => voice.id));
          if (current && (personalIds.has(current) || allIds.has(current))) {
            return current;
          }
          return nextPersonalVoices[0]?.id || "";
        });
        preloadAvatarImages(nextAvatars);
      } else {
        setErrorMessage(libraryResult.reason?.message || "Không thể tải thư viện khuôn mặt");
      }
    } catch (error: any) {
      setErrorMessage(error.message || "Không thể tải dữ liệu khuôn mặt");
    }
    setIsLoadingLibrary(false);
  }

  async function refreshAvatarConsentStatus() {
    if (Date.now() - lastAvatarConsentRefreshAtRef.current < 1500) return;
    lastAvatarConsentRefreshAtRef.current = Date.now();
    try {
      const groups = await heygenApi.getAvatarGroups();
      setAvatarGroups(groups);
      setAvatarGroupsLoaded(true);
      setAvatars((current) => applyAvatarConsentStatus(current, groups));
    } catch {
      // Keep the current status until the next refresh; unverified digital twins remain blocked.
    }
  }

  function preloadAvatarImages(items: HeyGenLibraryItem[]) {
    items
      .filter((item) => Boolean(item.previewImage))
      .slice(0, 4)
      .forEach((item) => {
        const image = new Image();
        image.src = item.previewImage!;
      });
  }

  async function loadHistoryData() {
    if (isLoadingHistory || hasLoadedHistory) return;
    setIsLoadingHistory(true);
    try {
      const historyResult = await heygenApi.getVideoHistory();
      setHistory(historyResult.history || []);
      setHasLoadedHistory(true);
    } catch (error: any) {
      setErrorMessage((current) => current || error.message || "Không thể tải lịch sử khuôn mặt");
    } finally {
      setIsLoadingHistory(false);
    }
  }

  async function reloadHistoryData() {
    setIsLoadingHistory(true);
    try {
      const historyResult = await heygenApi.getVideoHistory();
      setHistory(historyResult.history || []);
      setHasLoadedHistory(true);
    } catch (error: any) {
      setErrorMessage((current) => current || error.message || "Không thể tải lịch sử khuôn mặt");
    } finally {
      setIsLoadingHistory(false);
    }
  }

  async function ensureAudioHistoryLoaded(options?: { force?: boolean }) {
    setIsLoadingAudioHistory(true);
    setErrorMessage("");
    try {
      const data = await elevenlabsApi.getVoiceHistory({ force: options?.force });
      const records = (data.history || []).filter((item: ElevenLabsAudioRecord) => Boolean(item?._id && item?.url));
      setAudioRecords(records);
      setSelectedAudioRecordId((current) => current && records.some((item) => item._id === current) ? current : records[0]?._id || "");
      setHasLoadedAudioHistory(true);
    } catch (error: any) {
      setErrorMessage(error.message || "Không thể tải lịch sử giọng nói");
    } finally {
      setIsLoadingAudioHistory(false);
    }
  }

  async function refreshPersonalVoiceLibrary() {
    if (personalVoiceRefreshInFlightRef.current) return;
    personalVoiceRefreshInFlightRef.current = true;
    setIsRefreshingPersonalVoices(true);
    setPersonalVoiceRefreshError("");
    try {
      const result = await heygenApi.getLibrary({ force: true });
      const nextVoices = result.voices || [];
      const nextPersonalVoices = result.personalVoices || [];
      setVoices(nextVoices);
      setPersonalVoices(nextPersonalVoices);
      setSelectedHeyGenVoiceId((current) => {
        const availableIds = new Set([...nextPersonalVoices, ...nextVoices].map((voice) => voice.id));
        if (current && availableIds.has(current)) return current;
        return nextPersonalVoices[0]?.id || "";
      });
    } catch {
      setPersonalVoiceRefreshError("Không thể cập nhật danh sách giọng từ HeyGen. Danh sách hiện có vẫn được giữ; hãy thử làm mới lại.");
    } finally {
      personalVoiceRefreshInFlightRef.current = false;
      setIsRefreshingPersonalVoices(false);
    }
  }

  async function handleOpenVoicePicker() {
    const openPersonalByDefault = isHeyGenLipSyncModel(selectedAvatarModel) || usePersonalVoiceMode;
    setVoicePickerTab(openPersonalByDefault ? "personal" : "third-party");
    setIsAudioPickerOpen(true);
    void refreshPersonalVoiceLibrary();
    if (!openPersonalByDefault && !hasLoadedAudioHistory && !isLoadingAudioHistory) {
      await ensureAudioHistoryLoaded();
    }
  }

  async function refreshAudioHistory() {
    await ensureAudioHistoryLoaded({ force: true });
  }

  async function pollVideoStatus(videoId: string, payload: any) {
    for (const delay of HEYGEN_FALLBACK_POLL_DELAYS) {
      await new Promise((resolve) => window.setTimeout(resolve, delay));
      const status = await heygenApi.getVideoStatus(videoId, payload);
      const nextStatus = String(status.jobStatus || "processing").toLowerCase();
      console.log("[HeyGenWorkspace] pollVideoStatus:", {
        videoId,
        delay,
        nextStatus,
        hasVideoUrl: Boolean(status.videoUrl),
        hasThumbnailUrl: Boolean(status.thumbnailUrl),
        error: status.error || "",
      });
      setJobStatus(nextStatus);
      if (status.videoUrl) setJobVideoUrl(status.videoUrl);
      if (TERMINAL_JOB_STATES.has(nextStatus)) {
        if (nextStatus !== "completed" && status.error) setErrorMessage(status.error);
        return status;
      }
    }
    setJobStatus("processing");
    return null;
  }

  async function handleGenerate() {
    if (!selectedAvatarId) {
      setErrorMessage("Vui lòng chọn avatar trước khi tạo video.");
      return;
    }

    if (isSelectedAvatarConsentBlocked) {
      setErrorMessage(getAvatarConsentMessage(selectedAvatar));
      setJobStatus("");
      return;
    }

    const hasMirroredAudio = voiceSettings.deliveryMode === "mirror" && Boolean(mirroredAudioUrl.trim());

    if (selectedModel.engineType === "avatar_iii" || usePersonalVoiceMode) {
      if (!hasMirroredAudio && !avatarThreeScript.trim()) {
        setErrorMessage("Vui lòng nhập nội dung lời thoại trước khi tạo video.");
        return;
      }
      if (!selectedHeyGenVoiceId) {
        setErrorMessage("Vui lòng chọn giọng đọc trước khi tạo video.");
        return;
      }
    } else {
      const hasAudio = hasMirroredAudio || Boolean(selectedAudioRecordId);
      if (!hasAudio) {
        setErrorMessage("Vui lòng chọn giọng nói để tạo video.");
        return;
      }
    }

    setIsGenerating(true);
    setErrorMessage("");
    setJobStatus("processing");
    setJobVideoUrl("");

    try {
      const payload: any = {
        avatarId: selectedAvatarId,
        enableCaption,
        aspectRatio,
        resolution: selectedModel.resolution,
        engineType: selectedModel.engineType,
        title: selectedModel.engineType === "avatar_iii" ? "Video đồng bộ khẩu hình" : "Video người nói",
        description: selectedModel.engineType === "avatar_iii" ? "Tạo từ kịch bản văn bản" : "Video người dẫn AI",
        avatarBackground,
        backgroundColor,
        backgroundAssetId: backgroundAssetId || undefined,
        avatarLayout,
        expressiveMotion,
        motionText: motionText.trim() || undefined,
        voiceSettings,
        cardId,
      };

      if (hasMirroredAudio) {
        payload.audioUrl = mirroredAudioUrl;
        payload.voiceId = selectedHeyGenVoiceId || undefined;
        payload.inputText = avatarThreeScript || undefined;
      } else if (selectedModel.engineType === "avatar_iii" || usePersonalVoiceMode) {
        payload.voiceId = selectedHeyGenVoiceId;
        payload.inputText = avatarThreeScript;
        payload.usePersonalVoice = usePersonalVoiceMode;
      } else {
        payload.audioRecordId = selectedAudioRecordId || undefined;
        payload.audioUrl = selectedAudio?.url || undefined;
      }

      const created = await heygenApi.createAvatarVideo(payload);
      console.log("[HeyGenWorkspace] createAvatarVideo result:", created);
      if (activeDraftId) {
        setVideoDrafts((current) => {
          const next = current.filter((d) => d.id !== activeDraftId);
          saveStoredVideoDrafts(next);
          return next;
        });
        setActiveDraftId(null);
      }
      setJobStatus(String(created.jobStatus || "processing").toLowerCase());
      const finalStatus = await pollVideoStatus(created.videoId, payload);
      console.log("[HeyGenWorkspace] finalStatus after polling:", finalStatus);
      if (!finalStatus?.videoUrl) {
        setWarnings((current) => current.includes("Video đang chờ cập nhật lịch sử. Bạn xem trực tiếp trong lịch sử bên dưới.") ? current : ["Video đang chờ cập nhật lịch sử. Bạn xem trực tiếp trong lịch sử bên dưới.", ...current]);
      }
      const historyRes = await heygenApi.getVideoHistory();
      console.log("[HeyGenWorkspace] history after create:", historyRes.history || []);
      setHistory(historyRes.history || []);
      setHasLoadedHistory(true);

      let finalVideoUrl = finalStatus?.videoUrl || "";
      if (!finalVideoUrl) {
        const matched = (historyRes.history || []).find((item: any) => (item.videoId || item.id || item._id) === created.videoId);
        if (matched?.url) {
          finalVideoUrl = matched.url;
          setJobVideoUrl(matched.url);
        }
      }

      if (finalVideoUrl && cardId && onMediaSaved) {
        toast.info("Đang lưu video vào thư viện...");
        try {
          const filename = `human_video_${Date.now()}.mp4`;
          const cloudinaryUrl = await marketingService.uploadMediaToStorage(finalVideoUrl, filename, 'video');
          onMediaSaved(cardId, cloudinaryUrl, 'video');
          toast.success("Tối ưu lưu trữ và cập nhật trạng thái bài đăng thành công!");
        } catch (cloudinaryErr) {
          console.error("Cloudinary upload failed, using original URL:", cloudinaryErr);
          onMediaSaved(cardId, finalVideoUrl, 'video');
        }
      }
    } catch (error: any) {
      setErrorMessage(error.message || "Không thể tạo video");
      setJobStatus("failed");
    } finally {
      setIsGenerating(false);
    }
  }

  async function handleDeleteHistory(videoId: string) {
    try {
      await heygenApi.deleteVideoHistory(videoId);
      await reloadHistoryData();
    } catch (error: any) {
      setErrorMessage(error.message || "Không thể xóa video");
    }
  }

  function handleEditRecent(item: any) {
    const editUrl = String(item?.url || item?.captionedVideoUrl || item?.videoPageUrl || "").trim();
    if (!isPlayableVideoUrl(editUrl)) {
      setErrorMessage("Video này chưa sẵn sàng để đưa sang chỉnh sửa Video.");
      return;
    }

    if (onEditVideo) {
      onEditVideo(editUrl);
      return;
    }

    setPreviewVideoUrl(editUrl);
  }

  const scrollCarousel = (direction: "left" | "right") => {
    if (carouselRef.current) {
      const { scrollLeft, clientWidth } = carouselRef.current;
      const scrollAmount = clientWidth * 0.75;
      const scrollTo = direction === "left" ? scrollLeft - scrollAmount : scrollLeft + scrollAmount;
      carouselRef.current.scrollTo({ left: scrollTo, behavior: "smooth" });
    }
  };

  const handleDownloadVideo = async (item: any) => {
    const downloadUrl = item.url || item.captionedVideoUrl || item.videoPageUrl || "";
    const targetVideoId = String(item.videoId || item.id || item._id || "").trim();
    if (!isPlayableVideoUrl(downloadUrl) && !targetVideoId) return;
    const rawName = String(item.title || item.prompt || "heygen-video")
      .trim()
      .slice(0, 60)
      .replace(/[\\/:*?"<>|]/g, "")
      .trim();
    const fileName = `${rawName || "heygen-video"}.mp4`;
    toast.info("Đang tải xuống video...");
    try {
      let blob: Blob | null = null;
      if (isPlayableVideoUrl(downloadUrl)) {
        try {
          const response = await fetch(downloadUrl);
          if (response.ok) {
            blob = await response.blob();
          }
        } catch {
          // Direct CDN fetch may be blocked by CORS; fall back to backend proxy below.
        }
      }
      if (!blob && targetVideoId) {
        blob = await heygenApi.downloadVideoBlob(targetVideoId);
      }
      if (!blob) {
        throw new Error("Không thể tải file video.");
      }
      const blobUrl = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = blobUrl;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.URL.revokeObjectURL(blobUrl);
      toast.success("Tải xuống video thành công!");
    } catch (error) {
      console.error("Video download failed:", error);
      toast.error(error instanceof Error ? error.message : "Không thể tải xuống video.");
    }
  };

  const stripLeadingEnhanceTags = (text: string) => {
    const knownTags = new Set<string>(HEYGEN_VOICE_ENHANCE_KEYWORDS.map((item) => item.tag.toLowerCase()));
    let remaining = text.trimStart();
    while (true) {
      const match = /^(\[[a-z]+\])\s*/i.exec(remaining);
      if (!match || !knownTags.has(match[1].toLowerCase())) break;
      remaining = remaining.slice(match[0].length);
    }
    return remaining;
  };

  const handleVoiceSettingsChange = (next: HeyGenVoiceSettings) => {
    if (next.engine === "elevenlabs") {
      setAvatarThreeScript((current) => stripLeadingEnhanceTags(current));
      setVoiceSettings({
        ...next,
        deliveryMode: next.deliveryMode === "mirror" ? "mirror" : "none",
      });
      return;
    }
    setVoiceSettings(next);
  };

  useEffect(() => {
    if (!selectedHeyGenVoiceId) return;
    try {
      const saved = window.localStorage.getItem(`heygen_default_voice_${selectedHeyGenVoiceId}`);
      if (!saved) return;
      const parsed = JSON.parse(saved) as Partial<HeyGenVoiceSettings>;
      if (parsed && (parsed.engine === "heygen" || parsed.engine === "elevenlabs")) {
        setVoiceSettings((prev) => ({
          ...prev,
          engine: parsed.engine!,
          model: parsed.model || prev.model,
          language: parsed.language || prev.language,
          accent: parsed.accent || prev.accent,
          speed: typeof parsed.speed === "number" ? parsed.speed : prev.speed,
          volume: typeof parsed.volume === "number" ? parsed.volume : prev.volume,
          similarity: typeof parsed.similarity === "number" ? parsed.similarity : prev.similarity,
          tone: parsed.tone || prev.tone,
          expressiveness: typeof parsed.expressiveness === "number" ? parsed.expressiveness : prev.expressiveness,
          pitch: typeof parsed.pitch === "number" ? parsed.pitch : prev.pitch,
          intonation: typeof parsed.intonation === "number" ? parsed.intonation : prev.intonation,
          stability: parsed.stability || prev.stability,
        }));
      }
    } catch {
      // Ignore invalid localStorage payload.
    }
  }, [selectedHeyGenVoiceId]);

  const handleSaveDefaultVoiceSettings = (next: HeyGenVoiceSettings) => {
    handleVoiceSettingsChange(next);
    if (selectedHeyGenVoiceId) {
      try {
        window.localStorage.setItem(
          `heygen_default_voice_${selectedHeyGenVoiceId}`,
          JSON.stringify({
            engine: next.engine,
            model: next.model,
            language: next.language,
            accent: next.accent,
            speed: next.speed,
            volume: next.volume,
            similarity: next.similarity,
            tone: next.tone,
            expressiveness: next.expressiveness,
            pitch: next.pitch,
            intonation: next.intonation,
            stability: next.stability,
          }),
        );
      } catch {
        // Ignore storage quota errors.
      }
    }
    toast.success("Đã cập nhật cài đặt giọng mặc định.");
  };

  const handlePrependScriptKeyword = (tag: string) => {
    setAvatarThreeScript((current) => {
      const knownTags = new Set<string>(HEYGEN_VOICE_ENHANCE_KEYWORDS.map((item) => item.tag.toLowerCase()));
      const existingTags: string[] = [];
      let body = current.trimStart();
      while (true) {
        const match = /^(\[[a-z]+\])\s*/i.exec(body);
        if (!match || !knownTags.has(match[1].toLowerCase())) break;
        existingTags.push(match[1].toLowerCase());
        body = body.slice(match[0].length);
      }
      const lowerTag = tag.toLowerCase();
      const nextTags = existingTags.includes(lowerTag)
        ? existingTags.filter((item) => item !== lowerTag)
        : [...existingTags, lowerTag];
      return [...nextTags, body].filter(Boolean).join(" ");
    });
  };

  const handleOpenVoiceDelivery = () => {
    if (voiceSettings.deliveryMode === "direct") {
      setIsDirectStyleModalOpen(true);
      return;
    }
    if (voiceSettings.deliveryMode === "mirror") {
      setIsVoiceMirrorModalOpen(true);
      return;
    }
    setActiveTab("avatar");
    setIsDrawerOpen(true);
    setVoiceSubPanelRequest((prev) => ({ tab: "delivery", seq: (prev?.seq ?? 0) + 1 }));
  };

  const focusRingClass =
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-surface";

  const createDraftAndOpenEditor = (override?: {
    avatarId?: string;
    voiceId?: string;
    script?: string;
    aspectRatio?: "16:9" | "9:16" | "1:1";
    previewImage?: string;
  }) => {
    const now = new Date().toISOString();
    const resolvedAvatarId = override?.avatarId !== undefined ? override.avatarId : selectedAvatarId;
    const resolvedVoiceId = override?.voiceId ?? selectedHeyGenVoiceId;
    const resolvedScript = override?.script ?? "";
    const resolvedRatio = override?.aspectRatio ?? aspectRatio;
    const resolvedPreviewImage =
      override?.previewImage ??
      avatars.find((a) => a.id === resolvedAvatarId)?.previewImage ??
      (resolvedAvatarId ? selectedAvatar?.previewImage : undefined) ??
      "";
    const trimmedScript = resolvedScript.trim();
    const newDraft: HeyGenVideoDraft = {
      id: `draft_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      status: "draft",
      title: trimmedScript ? trimmedScript.slice(0, 60) : "Video không có tiêu đề",
      script: resolvedScript,
      aspectRatio: resolvedRatio,
      avatarId: resolvedAvatarId,
      voiceId: resolvedVoiceId,
      avatarModel: selectedAvatarModel,
      avatarBackground,
      backgroundColor,
      backgroundAssetId,
      avatarLayout,
      enableCaption,
      previewImage: resolvedPreviewImage,
      createdAt: now,
      updatedAt: now,
    };
    setVideoDrafts((current) => {
      const next = [newDraft, ...current];
      saveStoredVideoDrafts(next);
      return next;
    });
    setActiveDraftId(newDraft.id);
    if (override?.avatarId !== undefined) setSelectedAvatarId(override.avatarId);
    if (override?.voiceId) setSelectedHeyGenVoiceId(override.voiceId);
    if (override?.aspectRatio) setAspectRatio(override.aspectRatio);
    setAvatarThreeScript(resolvedScript);
    setPreviewVideoUrl("");
    setJobVideoUrl("");
    setJobStatus("");
    setErrorMessage("");
    setCreateSubView("editor");
  };

  const handleEditExistingVideo = (item: HeyGenHistoryRecord) => {
    const rawScript = String(item.prompt || item.script || "").trim();
    const cleanScript = rawScript === "HeyGen video" || rawScript === "Video người thật" ? "" : rawScript;
    const rawRatio = item.aspectRatio || item.metadata?.aspectRatio;
    const resolvedRatio: "16:9" | "9:16" | "1:1" =
      rawRatio === "9:16" || rawRatio === "1:1" || rawRatio === "16:9" ? rawRatio : aspectRatio;
    const itemAvatarId = String(item.avatarId || item.metadata?.heygenAvatarId || "").trim();
    const matchedAvatar = itemAvatarId
      ? avatars.find((a) => a.id === itemAvatarId) || avatars.find((a) => a.groupId === itemAvatarId)
      : undefined;
    const resolvedAvatarId = matchedAvatar?.id ?? (avatars.length === 0 && itemAvatarId ? itemAvatarId : "");
    const itemVoiceId = item.voiceId || item.metadata?.heygenVoiceId || undefined;
    createDraftAndOpenEditor({
      avatarId: resolvedAvatarId,
      voiceId: itemVoiceId,
      script: cleanScript,
      aspectRatio: resolvedRatio,
      previewImage: item.thumbnailUrl || item.previewImage || undefined,
    });
  };

  const handleOpenDraft = (draft: HeyGenVideoDraft) => {
    setActiveDraftId(draft.id);
    setAvatarThreeScript(draft.script || "");
    if (draft.aspectRatio === "16:9" || draft.aspectRatio === "9:16" || draft.aspectRatio === "1:1") {
      setAspectRatio(draft.aspectRatio);
    }
    if (draft.avatarId) {
      setSelectedAvatarId(draft.avatarId);
    } else if (draft.previewImage) {
      setSelectedAvatarId("");
    }
    if (draft.voiceId) {
      setSelectedHeyGenVoiceId(draft.voiceId);
    }
    if (draft.avatarModel) {
      const validModel = HEYGEN_MODEL_OPTIONS.find((item) => item.id === draft.avatarModel);
      setSelectedAvatarModel(validModel ? validModel.id : "Tiêu chuẩn");
    }
    if (draft.avatarBackground === "customize" || draft.avatarBackground === "remove" || draft.avatarBackground === "color") {
      setAvatarBackground(draft.avatarBackground);
    }
    if (draft.backgroundColor) {
      setBackgroundColor(draft.backgroundColor);
    }
    setBackgroundAssetId(draft.backgroundAssetId || "");
    if (draft.avatarLayout === "original" || draft.avatarLayout === "circle") {
      setAvatarLayout(draft.avatarLayout);
    }
    setEnableCaption(Boolean(draft.enableCaption));
    setPreviewVideoUrl("");
    setJobVideoUrl("");
    setJobStatus("");
    setErrorMessage("");
    setCreateSubView("editor");
  };

  const handleDeleteDraft = (draftId: string) => {
    setVideoDrafts((current) => {
      const next = current.filter((d) => d.id !== draftId);
      saveStoredVideoDrafts(next);
      return next;
    });
    if (activeDraftId === draftId) {
      setActiveDraftId(null);
    }
    toast.success("Đã xóa bản nháp.");
  };

  useEffect(() => {
    if (!activeDraftId || createSubView !== "editor") return;
    const trimmedScript = avatarThreeScript.trim();
    const derivedTitle = trimmedScript ? trimmedScript.slice(0, 60) : "Video không có tiêu đề";
    const resolvedPreview =
      (selectedAvatarId ? avatars.find((avatar) => avatar.id === selectedAvatarId)?.previewImage : "") || "";
    setVideoDrafts((current) => {
      const idx = current.findIndex((d) => d.id === activeDraftId);
      if (idx === -1) return current;
      const existing = current[idx];
      if (
        existing.script === avatarThreeScript &&
        existing.title === derivedTitle &&
        existing.aspectRatio === aspectRatio &&
        existing.avatarId === selectedAvatarId &&
        existing.voiceId === selectedHeyGenVoiceId &&
        existing.avatarModel === selectedAvatarModel &&
        existing.avatarBackground === avatarBackground &&
        existing.backgroundColor === backgroundColor &&
        existing.backgroundAssetId === backgroundAssetId &&
        existing.avatarLayout === avatarLayout &&
        existing.enableCaption === enableCaption &&
        existing.previewImage === (resolvedPreview || existing.previewImage)
      ) {
        return current;
      }
      const updated: HeyGenVideoDraft = {
        ...existing,
        title: derivedTitle,
        script: avatarThreeScript,
        aspectRatio,
        avatarId: selectedAvatarId,
        voiceId: selectedHeyGenVoiceId,
        avatarModel: selectedAvatarModel,
        avatarBackground,
        backgroundColor,
        backgroundAssetId,
        avatarLayout,
        enableCaption,
        previewImage: resolvedPreview || existing.previewImage,
        updatedAt: new Date().toISOString(),
      };
      const next = [...current];
      next[idx] = updated;
      saveStoredVideoDrafts(next);
      return next;
    });
  }, [
    activeDraftId,
    createSubView,
    avatarThreeScript,
    aspectRatio,
    selectedAvatarId,
    selectedHeyGenVoiceId,
    selectedAvatarModel,
    avatarBackground,
    backgroundColor,
    backgroundAssetId,
    avatarLayout,
    enableCaption,
    selectedAvatar?.previewImage,
  ]);

  if (quickWizardAvatarId) {
    return (
      <div data-heygen-studio className="w-full pb-6">
        <HeyGenQuickVideoWizard
          initialAvatarId={quickWizardAvatarId}
          avatars={avatars}
          avatarGroups={avatarGroups}
          voices={voices}
          personalVoices={personalVoices}
          initialAspectRatio={aspectRatio}
          onBackHome={() => {
            setQuickWizardAvatarId(null);
            void loadHistoryData();
          }}
          onEditAppearance={() => {
            setQuickWizardAvatarId(null);
            setWorkspaceView("avatars");
          }}
          onOpenFullEditor={(state) => {
            setQuickWizardAvatarId(null);
            setWorkspaceView("create");
            setSelectedAvatarModel(state.modelId as any);
            createDraftAndOpenEditor({
              avatarId: state.avatarId,
              script: state.script,
              aspectRatio: state.aspectRatio,
              voiceId: state.voiceId || undefined,
            });
          }}
          onVideoCreated={() => {
            void loadHistoryData();
          }}
          onDownloadVideo={(item) => handleDownloadVideo(item)}
        />
      </div>
    );
  }

  return (
    <div data-heygen-studio className="w-full space-y-3 pb-6">
      {headerLeading && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">{headerLeading}</div>
        </div>
      )}

      <div role="tablist" aria-label="Chế độ tạo video người dẫn AI" className="flex items-center gap-6 border-b border-outline-variant">
        {(
          [
            { id: "avatars", label: "Avatar của tôi" },
            { id: "create", label: "Tạo video" },
          ] as const
        ).map((tab) => {
          const active = workspaceView === tab.id;
          return (
            <button
              key={tab.id}
              id={`heygen-tab-${tab.id}`}
              type="button"
              role="tab"
              aria-selected={active}
              aria-controls={`heygen-panel-${tab.id}`}
              onClick={() => {
                setWorkspaceView(tab.id);
                if (tab.id === "create") setCreateSubView("hub");
              }}
              className={`-mb-px cursor-pointer border-b-2 px-1 py-2.5 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${active
                ? "border-primary font-semibold text-on-surface"
                : "border-transparent font-medium text-on-surface-variant hover:text-on-surface"
                }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {workspaceView === "avatars" ? (
        <div id="heygen-panel-avatars" role="tabpanel" aria-labelledby="heygen-tab-avatars">
          <HeyGenResourceManagerDialog
            embedded
            hideGalleryTitle
            avatars={avatars}
            voices={voices}
            personalVoices={personalVoices}
            onClose={() => setWorkspaceView("create")}
            onAvatarGroupsChanged={setAvatarGroups}
            onUseInVideo={(avatarId) => {
              const resolvedAvatarId = avatars.some((avatar) => avatar.id === avatarId)
                ? avatarId
                : (avatars.find((avatar) => avatar.groupId === avatarId)?.id ?? avatarId);
              setSelectedAvatarId(resolvedAvatarId);
              setQuickWizardAvatarId(resolvedAvatarId);
            }}
            onOpenConsentManager={() => setIsAvatarConsentOpen(true)}
            onScenesChanged={(assets) => {
              setSceneAssets(assets);
              setBackgroundAssetId((current) => assets.some((asset) => asset.assetId === current) ? current : "");
            }}
          />
        </div>
      ) : createSubView !== "editor" ? (
        <div id="heygen-panel-create" role="tabpanel" aria-labelledby="heygen-tab-create">
          <HeyGenVideoHub
            mode={createSubView}
            history={history}
            drafts={videoDrafts}
            isLoading={isLoadingHistory || !hasLoadedHistory}
            aspectRatio={aspectRatio}
            onSelectAspectRatio={setAspectRatio}
            onStartNewVideo={() => createDraftAndOpenEditor()}
            onOpenAll={() => setCreateSubView("all")}
            onBackToHub={() => setCreateSubView("hub")}
            onPreview={(item) => setPreviewItem(item)}
            onOpenDraft={handleOpenDraft}
            onEditVideo={handleEditExistingVideo}
            onDownload={handleDownloadVideo}
            onDelete={(videoId) => setPendingDeleteVideoId(videoId)}
            onDeleteDraft={handleDeleteDraft}
          />
        </div>
      ) : (
        <div id="heygen-panel-create" role="tabpanel" aria-labelledby="heygen-tab-create" className="space-y-4">
          <div className="flex items-center">
            <button
              type="button"
              onClick={() => setCreateSubView("hub")}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium text-on-surface-variant transition-colors hover:bg-surface-container-low hover:text-on-surface focus-visible:outline-2 focus-visible:outline-primary"
            >
              <ChevronLeft className="size-3.5" aria-hidden="true" />
              <span>Quay lại danh sách video</span>
            </button>
          </div>
          <div className={`flex w-full flex-col gap-3 rounded-2xl ${HEYGEN_THEME.workspaceBg} lg:h-[calc(100dvh-180px)] lg:min-h-[580px] lg:max-h-[780px] lg:flex-row`}>
            <HeyGenVideoPreview
              selectedAvatar={selectedAvatar}
              script={activeScript}
              onScriptChange={setAvatarThreeScript}
              selectedAvatarModel={selectedModel.id}
              usePersonalVoiceMode={usePersonalVoiceMode}
              enableCaption={enableCaption}
              setEnableCaption={setEnableCaption}
              captionPreset={captionPreset}
              captionFontFamily={captionFontFamily}
              captionFontSize={captionFontSize}
              captionPrimaryColor={captionPrimaryColor}
              captionSecondaryColor={captionSecondaryColor}
              captionPosition={captionPosition}
              captionOffset={captionOffset}
              setCaptionOffset={setCaptionOffset}
              avatarLayout={avatarLayout}
              avatarBackground={avatarBackground}
              backgroundColor={backgroundColor}
              backgroundAssetUrl={sceneAssets.find((asset) => asset.assetId === backgroundAssetId)?.url || ""}
              cutoutAvatarImage={selectedAvatarCutoutUrl}
              isRemovingAvatarBg={isRemovingAvatarBg}
              previewVideoUrl={previewVideoUrl || jobVideoUrl}
              aspectRatio={aspectRatio}
              voiceSettings={voiceSettings}
              onOpenVoiceDelivery={handleOpenVoiceDelivery}
              onPrependScriptKeyword={handlePrependScriptKeyword}
            />

            {isDrawerOpen ? (
              <Suspense fallback={<DrawerFallback />}>
                <HeyGenOptionsDrawer
                  activeTab={activeTab}
                  onClose={() => setIsDrawerOpen(false)}
                  selectedAvatar={selectedAvatar}
                  selectedAudio={selectedAudio}
                  selectedHeyGenVoice={selectedHeyGenVoice}
                  usePersonalVoiceMode={usePersonalVoiceMode}
                  isLoadingLibrary={isLoadingLibrary}
                  onOpenAvatarPicker={() => setIsAvatarPickerOpen(true)}
                  onManageConsent={() => setIsAvatarConsentOpen(true)}
                  consentBlockMessage={isSelectedAvatarConsentBlocked ? getAvatarConsentMessage(selectedAvatar) : ""}
                  onOpenVoicePicker={() => void handleOpenVoicePicker()}
                  onSelectAvatarModel={setSelectedAvatarModel}
                  selectedAvatarModel={selectedModel.id}
                  selectedAvatarModelIcon={selectedModel.icon}
                  selectedAvatarModelDescription={selectedModel.description}
                  expressiveMotion={expressiveMotion}
                  onExpressiveMotionChange={setExpressiveMotion}
                  motionText={motionText}
                  onMotionTextChange={setMotionText}
                  voiceSettings={voiceSettings}
                  onVoiceSettingsChange={handleVoiceSettingsChange}
                  onPrependScriptKeyword={handlePrependScriptKeyword}
                  onOpenEditVoiceModal={() => setIsEditVoiceModalOpen(true)}
                  onOpenDirectStyleModal={() => setIsDirectStyleModalOpen(true)}
                  onOpenVoiceMirrorModal={() => setIsVoiceMirrorModalOpen(true)}
                  voiceSubPanelRequest={voiceSubPanelRequest}
                  avatarBackground={avatarBackground}
                  setAvatarBackground={setAvatarBackground}
                  avatarLayout={avatarLayout}
                  setAvatarLayout={setAvatarLayout}
                  backgroundColor={backgroundColor}
                  setBackgroundColor={setBackgroundColor}
                  sceneAssets={sceneAssets}
                  onSceneAssetAdded={(asset) => {
                    setSceneAssets((current) => [asset, ...current.filter((item) => item.assetId !== asset.assetId)]);
                  }}
                  backgroundAssetId={backgroundAssetId}
                  setBackgroundAssetId={(assetId) => {
                    setBackgroundAssetId(assetId);
                    if (assetId) setAvatarBackground("customize");
                  }}
                  enableCaption={enableCaption}
                  setEnableCaption={setEnableCaption}
                  captionPreset={captionPreset}
                  setCaptionPreset={setCaptionPreset}
                  captionFontFamily={captionFontFamily}
                  setCaptionFontFamily={setCaptionFontFamily}
                  captionFontSize={captionFontSize}
                  setCaptionFontSize={setCaptionFontSize}
                  captionPrimaryColor={captionPrimaryColor}
                  setCaptionPrimaryColor={setCaptionPrimaryColor}
                  captionSecondaryColor={captionSecondaryColor}
                  setCaptionSecondaryColor={setCaptionSecondaryColor}
                  captionPosition={captionPosition}
                  setCaptionPosition={(position) => {
                    setCaptionPosition(position);
                    setCaptionOffset(position === "top" ? { x: 50, y: 16 } : position === "middle" ? { x: 50, y: 50 } : { x: 50, y: 86 });
                  }}
                  isGenerating={isGenerating}
                  onRender={handleGenerate}
                  aspectRatio={aspectRatio}
                  onAspectRatioChange={setAspectRatio}
                />
              </Suspense>
            ) : null}

            <HeyGenVerticalToolbar
              activeTab={activeTab}
              isDrawerOpen={isDrawerOpen}
              onChangeTab={(tab) => {
                if (tab === activeTab) {
                  setIsDrawerOpen((prev) => !prev);
                } else {
                  setActiveTab(tab);
                  setIsDrawerOpen(true);
                }
              }}
            />
          </div>

          {isLoadingLibrary ? (
            <div role="status" className="rounded-xl border border-primary/25 bg-primary/10 p-4 text-sm text-primary">
              <p className="font-semibold">Đang tải thư viện AI…</p>
              <p className="mt-0.5 text-xs text-on-surface-variant">Hệ thống đang đồng bộ avatar và tùy chọn chuyển động từ máy chủ.</p>
            </div>
          ) : null}

          {(errorMessage || warnings.length > 0 || jobStatus) ? (
            <div
              role={errorMessage ? "alert" : "status"}
              className={`rounded-xl border p-4 text-sm font-medium ${errorMessage
                ? "border-error/30 bg-error/10 text-error"
                : "border-primary/25 bg-primary/10 text-primary"
                }`}
            >
              {errorMessage ? <p>{errorMessage}</p> : null}
              {!errorMessage && warnings.length > 0 ? <p>{warnings[0]}</p> : null}
              {!errorMessage && !warnings.length && jobStatus ? <p>Trạng thái tạo video: {translateJobStatus(jobStatus)}</p> : null}
            </div>
          ) : null}

          <section
            ref={historySectionRef}
            aria-label="Lịch sử tạo video"
            className={`${HEYGEN_THEME.card} p-5`}
          >
            <div className="flex items-center justify-between gap-3 border-b border-outline-variant pb-3.5">
              <h2 className="text-balance text-sm font-semibold text-on-surface">Lịch sử tạo video</h2>
              <span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-medium tabular-nums text-primary">
                {history.slice(0, 20).length}/20
              </span>
            </div>

            <div className="mt-4">
              {!hasLoadedHistory ? (
                <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-outline-variant bg-surface-container-low/50 py-8 text-on-surface-variant">
                  <p className="text-sm">Lịch sử sẽ được tải khi bạn cuộn xuống dưới cùng.</p>
                </div>
              ) : isLoadingHistory && history.length === 0 ? (
                <div role="status" className="flex flex-col items-center justify-center gap-2 py-8 text-on-surface-variant">
                  <LoaderCircle className="size-5 animate-spin text-primary motion-reduce:animate-none" aria-hidden="true" />
                  <p className="text-xs">Đang tải lịch sử video…</p>
                </div>
              ) : history.length > 0 ? (
                <div className="relative flex items-center gap-2">
                  <button
                    type="button"
                    aria-label="Cuộn lịch sử sang trái"
                    onClick={() => scrollCarousel("left")}
                    className={`inline-flex size-8 shrink-0 items-center justify-center rounded-full border border-outline-variant bg-surface-container-lowest text-on-surface-variant transition-colors duration-150 hover:bg-surface-container-low hover:text-on-surface cursor-pointer ${focusRingClass}`}
                  >
                    <ChevronLeft className="size-4" aria-hidden="true" />
                  </button>

                  <div
                    ref={carouselRef}
                    className="flex flex-1 gap-4 overflow-x-auto scroll-smooth py-1 scrollbar-none"
                    style={{ scrollbarWidth: "none", msOverflowStyle: "none" }}
                  >
                    {history.slice(0, 20).map((item, index) => {
                      const status = String(item.status || "").toLowerCase();
                      const isCompleted = status === "completed";
                      const isFailed = ["failed", "error", "canceled"].includes(status);
                      const isProcessing = !isCompleted && !isFailed;
                      const renderName = `Video ${history.length - index}`;
                      const itemRatio = item.metadata?.aspectRatio || "16:9";
                      const videoUrl = item.url || item.captionedVideoUrl || item.videoPageUrl || "";
                      const hasVideoUrl = isPlayableVideoUrl(videoUrl);

                      return (
                        <div
                          key={item._id || item.id || index}
                          className={`group/card relative aspect-[16/9] w-56 shrink-0 overflow-hidden rounded-xl border-2 bg-surface-container-low transition-colors duration-150 ${index === 0
                            ? "border-primary"
                            : "border-outline-variant hover:border-outline"
                            }`}
                        >
                          <button
                            type="button"
                            aria-label={`Xem chi tiết ${renderName}`}
                            onClick={() => {
                              if (isProcessing) {
                                toast.info("Video đang trong quá trình xử lý, vui lòng chờ hoàn tất.");
                                return;
                              }
                              setPreviewItem(item);
                            }}
                            title={item.prompt || item.title || renderName}
                            className={`block size-full cursor-pointer text-left ${focusRingClass}`}
                          >
                            {isCompleted ? (
                              <>
                                <HistoryCardThumbnail
                                  thumbnailUrl={item.thumbnailUrl}
                                  videoUrl={hasVideoUrl ? videoUrl : ""}
                                  alt={renderName}
                                />
                                <span className="absolute inset-0 flex items-center justify-center bg-black/20 transition-opacity duration-150 group-hover/card:bg-black/30">
                                  <span className="flex size-10 items-center justify-center rounded-full bg-surface-container-lowest text-on-surface shadow-sm">
                                    <Play className="ml-0.5 size-4 fill-current" aria-hidden="true" />
                                  </span>
                                </span>
                              </>
                            ) : isFailed ? (
                              <div className="absolute inset-0 flex flex-col items-center justify-center bg-error/20 p-3 text-center text-white">
                                <span className="text-xs font-semibold">Thất bại</span>
                              </div>
                            ) : (
                              <div className="absolute inset-0 flex flex-col items-center justify-center bg-surface-container-low p-3 text-center text-primary">
                                <LoaderCircle className="mb-1.5 size-5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                                <span className="text-xs font-medium">Đang xử lý</span>
                              </div>
                            )}
                          </button>

                          {isCompleted ? (
                            <button
                              type="button"
                              aria-label={`Tải ${renderName}`}
                              onClick={async (e) => {
                                e.stopPropagation();
                                await handleDownloadVideo(item);
                              }}
                              className={`absolute right-2 top-2 z-20 inline-flex size-8 items-center justify-center rounded-full bg-black/65 text-white opacity-0 transition-opacity duration-150 hover:bg-primary focus-visible:opacity-100 group-hover/card:opacity-100 cursor-pointer ${focusRingClass}`}
                              title="Tải video trực tiếp"
                            >
                              <Download className="size-4" aria-hidden="true" />
                            </button>
                          ) : null}

                          <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-between bg-black/60 px-2.5 py-1.5 text-xs font-medium tabular-nums text-white">
                            <span className="truncate">{renderName}</span>
                            <span className="rounded bg-white/15 px-1.5 py-0.5 text-[11px]">{itemRatio}</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <button
                    type="button"
                    aria-label="Cuộn lịch sử sang phải"
                    onClick={() => scrollCarousel("right")}
                    className={`inline-flex size-8 shrink-0 items-center justify-center rounded-full border border-outline-variant bg-surface-container-lowest text-on-surface-variant transition-colors duration-150 hover:bg-surface-container-low hover:text-on-surface cursor-pointer ${focusRingClass}`}
                  >
                    <ChevronRight className="size-4" aria-hidden="true" />
                  </button>
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-outline-variant bg-surface-container-low/50 py-10 text-on-surface-variant">
                  <p className="text-sm">Chưa có video người dẫn AI nào được tạo.</p>
                </div>
              )}
            </div>
          </section>
        </div>
      )}

      {/* Detail Preview & Action Modal */}
      {previewItem ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Xem chi tiết video"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
          onClick={() => setPreviewItem(null)}
        >
          <div
            className="relative flex w-full max-w-2xl flex-col gap-5 overflow-hidden rounded-xl border border-outline-variant bg-surface-container-lowest p-5 shadow-xl md:flex-row"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              aria-label="Đóng xem trước"
              onClick={() => setPreviewItem(null)}
              className={`absolute right-4 top-4 z-20 inline-flex size-9 items-center justify-center rounded-lg border border-outline-variant bg-surface-container-lowest text-on-surface-variant transition-colors duration-150 hover:bg-surface-container-low hover:text-on-surface cursor-pointer ${focusRingClass}`}
              title="Đóng"
            >
              <X className="size-4" aria-hidden="true" />
            </button>

            <div className="relative flex w-full flex-1 items-center justify-center overflow-hidden rounded-lg border border-outline-variant bg-black md:h-[420px]">
              {String(previewItem.status || "").toLowerCase() === "completed" && isPlayableVideoUrl(previewItem.url || previewItem.captionedVideoUrl || previewItem.videoPageUrl) ? (
                <video
                  src={previewItem.url || previewItem.captionedVideoUrl || previewItem.videoPageUrl || ""}
                  controls
                  autoPlay
                  playsInline
                  className="max-h-full max-w-full bg-transparent object-contain"
                />
              ) : (
                <div className="flex size-full flex-col items-center justify-center bg-surface-container-low p-6 text-center">
                  <span className="mb-1.5 text-sm font-semibold text-error">Tạo video không thành công</span>
                  <p className="max-w-xs text-pretty text-xs text-on-surface-variant">
                    {previewItem.error || "Không thể phát video này do lỗi hệ thống HeyGen."}
                  </p>
                </div>
              )}
            </div>

            <div className="flex w-full flex-row items-center justify-center gap-3 border-t border-outline-variant pt-4 md:w-16 md:flex-col md:border-l md:border-t-0 md:pl-4 md:pt-0">
              {String(previewItem.status || "").toLowerCase() === "completed" && (
                <>
                  <button
                    type="button"
                    aria-label="Chỉnh sửa video này"
                    onClick={() => {
                      handleEditRecent(previewItem);
                      setPreviewItem(null);
                    }}
                    className={`inline-flex size-11 items-center justify-center rounded-lg border border-primary/25 bg-primary/10 text-primary transition-colors duration-150 hover:bg-primary/15 cursor-pointer ${focusRingClass}`}
                    title="Chỉnh sửa video này"
                  >
                    <Pencil className="size-4" aria-hidden="true" />
                  </button>

                  <button
                    type="button"
                    aria-label="Tải xuống video"
                    onClick={async () => {
                      setIsDownloading(true);
                      await handleDownloadVideo(previewItem);
                      setIsDownloading(false);
                    }}
                    disabled={isDownloading}
                    className={`inline-flex size-11 items-center justify-center rounded-lg border border-outline-variant bg-surface-container-low text-on-surface transition-colors duration-150 hover:bg-surface-container cursor-pointer disabled:opacity-50 ${focusRingClass}`}
                    title="Tải xuống video"
                  >
                    {isDownloading ? (
                      <LoaderCircle className="size-4 animate-spin text-primary motion-reduce:animate-none" aria-hidden="true" />
                    ) : (
                      <Download className="size-4" aria-hidden="true" />
                    )}
                  </button>
                </>
              )}

              <button
                type="button"
                aria-label="Xóa video khỏi lịch sử"
                onClick={() => {
                  setPendingDeleteVideoId(previewItem.videoId || previewItem.id || previewItem._id);
                }}
                className={`inline-flex size-11 items-center justify-center rounded-lg border border-error/25 bg-error/10 text-error transition-colors duration-150 hover:bg-error/15 cursor-pointer ${focusRingClass}`}
                title="Xóa lịch sử video"
              >
                <Trash2 className="size-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <ConfirmDialog
        appearance="erp"
        isOpen={Boolean(pendingDeleteVideoId)}
        isSubmitting={isDeletingHistory}
        title="Xóa video khỏi lịch sử"
        description="Bạn có chắc chắn muốn xóa video này khỏi lịch sử tạo video?"
        confirmLabel="Xóa video"
        cancelLabel="Hủy"
        tone="danger"
        onClose={() => {
          if (!isDeletingHistory) setPendingDeleteVideoId(null);
        }}
        onConfirm={async () => {
          if (!pendingDeleteVideoId) return;
          setIsDeletingHistory(true);
          try {
            await handleDeleteHistory(pendingDeleteVideoId);
            setPendingDeleteVideoId(null);
            setPreviewItem(null);
          } finally {
            setIsDeletingHistory(false);
          }
        }}
      />

      {isAvatarPickerOpen ? (
        <Suspense fallback={<ModalFallback label="Đang tải danh sách avatar..." />}>
          <PickerPopover title="Thay avatar" items={avatars} selectedId={selectedAvatarId} onClose={() => setIsAvatarPickerOpen(false)} onSelect={(item) => { setSelectedAvatarId(item.id); setIsAvatarPickerOpen(false); }} emptyLabel="Chưa có avatar nào được cấp cho tài khoản này." onSetupAvatar={() => void openAvatarSetupPayment()} isSettingUpAvatar={isCreatingAvatarSetupOrder} />
        </Suspense>
      ) : null}
      {isAudioPickerOpen ? (
        <Suspense fallback={<ModalFallback label="Đang tải danh sách giọng nói..." />}>
          <VoiceSourcePopover
            title="Đổi giọng nói"
            activeTab={voicePickerTab}
            onTabChange={(tab) => {
              setVoicePickerTab(tab);
              if (tab === "personal") void refreshPersonalVoiceLibrary();
              if (tab === "third-party" && !hasLoadedAudioHistory && !isLoadingAudioHistory) {
                void ensureAudioHistoryLoaded();
              }
            }}
            thirdPartyItems={audioRecords}
            selectedThirdPartyId={selectedAudioRecordId}
            isLoadingThirdParty={isLoadingAudioHistory}
            onRefreshThirdParty={() => void refreshAudioHistory()}
            onSelectThirdParty={(item) => {
              setSelectedAudioRecordId(item._id);
              setUsePersonalVoiceMode(false);
              setIsAudioPickerOpen(false);
            }}
            personalItems={personalHeyGenVoices}
            selectedPersonalId={selectedHeyGenVoiceId}
            isRefreshingPersonalVoices={isRefreshingPersonalVoices}
            personalVoiceRefreshError={personalVoiceRefreshError}
            onRefreshPersonalVoices={() => void refreshPersonalVoiceLibrary()}
            onSelectPersonal={(item) => {
              setSelectedHeyGenVoiceId(item.id);
              setUsePersonalVoiceMode(true);
              setAvatarThreeScript((current) => current.trim() || selectedAudio?.prompt || initialPrompt || "");
              setIsAudioPickerOpen(false);
              toast.info(`Đã chọn giọng cá nhân "${item.name}".`);
            }}
            onClose={() => setIsAudioPickerOpen(false)}
          />
        </Suspense>
      ) : null}
      <EditVoiceEngineModal
        isOpen={isEditVoiceModalOpen}
        voiceId={selectedHeyGenVoiceId}
        voiceName={selectedHeyGenVoice?.name || selectedAudio?.metadata?.title || "Giọng đã chọn"}
        script={activeScript}
        previewAudioUrl={selectedHeyGenVoice?.previewAudioUrl || selectedAudio?.url}
        voiceSettings={voiceSettings}
        onClose={() => setIsEditVoiceModalOpen(false)}
        onApplyForVideo={(next) => {
          handleVoiceSettingsChange(next);
          toast.success("Đã áp dụng cài đặt giọng nói cho video này.");
        }}
        onSaveAsDefault={handleSaveDefaultVoiceSettings}
        onOpenRecordAudio={() => setIsVoiceMirrorModalOpen(true)}
      />
      <DirectVoiceStyleModal
        isOpen={isDirectStyleModalOpen}
        voiceName={selectedHeyGenVoice?.name || selectedAudio?.metadata?.title || "Giọng đã chọn"}
        selectedPreset={voiceSettings.deliveryPreset}
        applyToAllScenes={voiceSettings.applyDeliveryToAllScenes}
        onClose={() => setIsDirectStyleModalOpen(false)}
        onApply={({ presetId, prompt, applyToAllScenes }) => {
          setVoiceSettings((prev) => ({
            ...prev,
            deliveryMode: "direct",
            deliveryPreset: presetId,
            deliveryPrompt: prompt,
            applyDeliveryToAllScenes: applyToAllScenes,
          }));
        }}
      />
      <VoiceMirrorModal
        isOpen={isVoiceMirrorModalOpen}
        script={activeScript}
        voiceId={selectedHeyGenVoiceId}
        voiceName={selectedHeyGenVoice?.name || "Giọng đã chọn"}
        mirroredAudioUrl={mirroredAudioUrl}
        onClose={() => setIsVoiceMirrorModalOpen(false)}
        onMirrorComplete={(audioUrl) => {
          setMirroredAudioUrl(audioUrl);
          setVoiceSettings((prev) => ({ ...prev, deliveryMode: "mirror" }));
          toast.success("Đã chuyển đổi phản chiếu giọng nói thành công!");
        }}
      />
      <ErpModal
        isOpen={isAvatarSetupPaymentOpen}
        native
        title="Thanh toán setup avatar"
        onClose={() => setIsAvatarSetupPaymentOpen(false)}
        maxWidth="max-w-2xl"
      >
        {isCreatingAvatarSetupOrder && <p role="status" aria-busy="true" className="flex items-center gap-2 text-sm text-on-surface-variant"><LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />Đang tạo mã thanh toán…</p>}
        {avatarSetupOrderError && <div role="alert" className="space-y-3 rounded-lg border border-error/30 bg-error-container p-3 text-sm text-on-error-container"><p>{avatarSetupOrderError}</p><button type="button" onClick={() => void openAvatarSetupPayment()} className="min-h-9 rounded-full border border-outline-variant bg-surface-container-lowest px-3 font-semibold text-on-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">Thử lại</button></div>}
        {avatarSetupOrder && (
          <div className="grid items-start gap-5 sm:grid-cols-[1fr_auto]">
            <div className="space-y-3">
              <p className="text-sm text-on-surface-variant">Chuyển đúng số tiền và giữ nguyên mã thanh toán để xác nhận tự động.</p>
              <dl className="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-[max-content_1fr]">
                <dt className="text-on-surface-variant">Phí setup</dt><dd className="font-semibold tabular-nums text-on-surface">${avatarSetupOrder.amountUsd} USD</dd>
                <dt className="text-on-surface-variant">Tỷ giá cố định</dt><dd className="font-medium tabular-nums text-on-surface">{new Intl.NumberFormat("vi-VN").format(avatarSetupOrder.exchangeRateVndPerUsd)} ₫/USD</dd>
                <dt className="text-on-surface-variant">Số tiền chuyển</dt><dd className="font-semibold tabular-nums text-on-surface">{new Intl.NumberFormat("vi-VN").format(avatarSetupOrder.amountVnd)} ₫</dd>
                <dt className="text-on-surface-variant">Mã thanh toán</dt><dd className="font-semibold tabular-nums text-on-surface">{avatarSetupOrder.paymentCode}</dd>
                <dt className="text-on-surface-variant">Tài khoản nhận</dt><dd className="font-medium text-on-surface">{avatarSetupOrder.accountName} · {avatarSetupOrder.accountNumber}</dd>
              </dl>
              <p role="status" aria-live="polite" className="flex items-center gap-2 text-sm font-medium text-on-surface-variant"><LoaderCircle className="size-4 shrink-0 animate-spin motion-reduce:animate-none" aria-hidden="true" />Đang chờ SePay xác nhận giao dịch…</p>
            </div>
            {avatarSetupOrder.status === "pending" && avatarSetupOrder.qrUrl && <img className="mx-auto size-52 rounded-lg border border-outline-variant object-contain" src={avatarSetupOrder.qrUrl} alt={`Mã QR thanh toán ${new Intl.NumberFormat("vi-VN").format(avatarSetupOrder.amountVnd)} đồng`} />}
          </div>
        )}
      </ErpModal>
      <ErpModal
        isOpen={isAvatarSetupSuccessOpen}
        native
        title="Thanh toán thành công"
        onClose={() => setIsAvatarSetupSuccessOpen(false)}
        maxWidth="max-w-md"
      >
        <div role="status" aria-live="polite" className="space-y-3 py-1 text-center">
          <CheckCircle2 className="mx-auto size-10 text-primary" aria-hidden="true" />
          <p className="text-sm font-semibold text-on-surface">Đã nhận thanh toán ${avatarSetupOrder?.amountUsd ?? 60} USD ({new Intl.NumberFormat("vi-VN").format(avatarSetupOrder?.amountVnd ?? 1_620_000)} ₫).</p>
          <p className="text-sm text-on-surface-variant">Yêu cầu setup avatar đã được ghi nhận.</p>
        </div>
        <div className="flex justify-end">
          <button type="button" onClick={() => setIsAvatarSetupSuccessOpen(false)} className="min-h-10 rounded-full bg-primary px-5 text-sm font-semibold text-on-primary hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">Đóng</button>
        </div>
      </ErpModal>
      {isAvatarConsentOpen ? <HeyGenConsentDialog onClose={() => { setIsAvatarConsentOpen(false); void refreshAvatarConsentStatus(); }} onSetupAvatar={() => { setIsAvatarConsentOpen(false); void openAvatarSetupPayment(); }} /> : null}
    </div>
  );
}

function HistoryCardThumbnail({
  thumbnailUrl,
  videoUrl,
  alt,
}: {
  thumbnailUrl?: string;
  videoUrl?: string;
  alt: string;
}) {
  const [stage, setStage] = useState<"image" | "video" | "fallback">(
    thumbnailUrl ? "image" : videoUrl ? "video" : "fallback"
  );

  useEffect(() => {
    setStage(thumbnailUrl ? "image" : videoUrl ? "video" : "fallback");
  }, [thumbnailUrl, videoUrl]);

  if (stage === "image" && thumbnailUrl) {
    return (
      <img
        src={thumbnailUrl}
        alt={alt}
        loading="lazy"
        onError={() => setStage(videoUrl ? "video" : "fallback")}
        className="absolute inset-0 size-full object-cover"
      />
    );
  }

  if (stage === "video" && videoUrl) {
    return (
      <video
        src={videoUrl}
        preload="metadata"
        muted
        playsInline
        onError={() => setStage("fallback")}
        className="absolute inset-0 size-full object-cover bg-surface-container-low"
      />
    );
  }

  return <div className="absolute inset-0 bg-surface-container-low" aria-hidden="true" />;
}

function PagerButton({ children, disabled, onClick }: { children: ReactNode; disabled: boolean; onClick: () => void }) {
  return <button type="button" onClick={onClick} disabled={disabled} className={`inline-flex h-9 items-center justify-center rounded-full border ${HEYGEN_THEME.border} bg-white px-4 text-xs font-bold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50`}>{children}</button>;
}

function DrawerFallback() {
  return <div className={`h-full w-full shrink-0 lg:w-[320px] xl:w-[340px] ${HEYGEN_THEME.card}`} />;
}

function ModalFallback({ label }: { label: string }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs">
      <div className={`rounded-2xl border ${HEYGEN_THEME.border} ${HEYGEN_THEME.surface} px-6 py-5 text-sm font-medium text-on-surface-variant shadow-xl`}>
        {label}
      </div>
    </div>
  );
}
