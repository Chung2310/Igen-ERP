import { useStudioBatch } from "../../../../../components/common/StudioPostContext";
/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unused-vars */
import { useEffect, useId, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from "react";
import { ArrowLeft, ArrowLeftRight, AudioLines, Check, ChevronDown, ChevronRight, ChevronUp, Grip, LoaderCircle, Megaphone, Pause, Play, Plus, Search, ShieldCheck, SlidersHorizontal, Sparkles, Trash2, Tv, Volume2, Wand2, X } from "lucide-react";
import { cn } from "../../../../student-management/lib/utils";
import { type HeyGenTab } from "./HeyGenVerticalToolbar";
import {
  HEYGEN_CAPTION_CATEGORIES,
  HEYGEN_CAPTION_FONTS,
  HEYGEN_CAPTION_STYLES,
  HEYGEN_MODEL_OPTIONS,
  HEYGEN_THEME,
  HEYGEN_VOICE_ENGINES,
  HEYGEN_VOICE_ENHANCE_KEYWORDS,
  HEYGEN_VOICE_MODELS,
  isHeyGenLipSyncModel,
  type HeyGenCaptionCategory,
  type HeyGenCaptionStyleDefinition,
  type HeyGenVoiceEngineId,
  type HeyGenVoiceSettings,
} from "./heygenTheme";
import { HeyGenLegacyVoiceOption } from "./HeyGenLegacyVoiceOption";
import { HeyGenAvatarBackgroundPanel } from "./HeyGenAvatarBackgroundPanel";
import type { HeyGenCompanyAsset } from "../../api/heygen";

interface HeyGenOptionsDrawerProps {
  activeTab: HeyGenTab;
  onClose: () => void;
  selectedAvatar?: any;
  onManageConsent: () => void;
  consentBlockMessage: string;
  selectedAudio?: any;
  isLoadingLibrary?: boolean;
  onOpenAvatarPicker: () => void;
  onOpenVoicePicker: () => void;
  onSelectAvatarModel: (modelId: string) => void;
  selectedAvatarModel: string;
  selectedAvatarModelIcon?: string;
  selectedAvatarModelDescription?: string;
  expressiveMotion: boolean;
  onExpressiveMotionChange: (val: boolean) => void;
  motionText: string;
  onMotionTextChange: (val: string) => void;
  voiceSettings: HeyGenVoiceSettings;
  onVoiceSettingsChange: (next: HeyGenVoiceSettings) => void;
  onPrependScriptKeyword: (tag: string) => void;
  onOpenEditVoiceModal: () => void;
  onOpenDirectStyleModal: () => void;
  onOpenVoiceMirrorModal: () => void;
  voiceSubPanelRequest?: { tab: "settings" | "delivery"; seq: number } | null;
  selectedHeyGenVoice?: any;
  usePersonalVoiceMode: boolean;
  avatarBackground: "customize" | "remove" | "color";
  setAvatarBackground: (bg: "customize" | "remove" | "color") => void;
  avatarLayout: "original" | "circle";
  setAvatarLayout: (layout: "original" | "circle") => void;
  backgroundColor: string;
  setBackgroundColor: (color: string) => void;
  sceneAssets: HeyGenCompanyAsset[];
  onSceneAssetAdded?: (asset: HeyGenCompanyAsset) => void;
  backgroundAssetId: string;
  setBackgroundAssetId: (assetId: string) => void;
  enableCaption: boolean;
  setEnableCaption: (val: boolean) => void;
  captionPreset: string;
  setCaptionPreset: (preset: string) => void;
  captionFontFamily: string;
  setCaptionFontFamily: (font: string) => void;
  captionFontSize: number;
  setCaptionFontSize: (size: number) => void;
  captionPrimaryColor: string;
  setCaptionPrimaryColor: (color: string) => void;
  captionSecondaryColor: string;
  setCaptionSecondaryColor: (color: string) => void;
  captionPosition: "top" | "middle" | "bottom";
  setCaptionPosition: (position: "top" | "middle" | "bottom") => void;
  isGenerating: boolean;
  onRender: () => void;
  aspectRatio: "16:9" | "9:16" | "1:1";
  onAspectRatioChange: (ratio: "16:9" | "9:16" | "1:1") => void;
}

export function HeyGenOptionsDrawer(props: HeyGenOptionsDrawerProps) {
  const batch = useStudioBatch();
  const {
    activeTab,
    onClose,
    selectedAvatar,
    onManageConsent,
    consentBlockMessage,
    selectedAudio,
    isLoadingLibrary = false,
    onOpenAvatarPicker,
    onOpenVoicePicker,
    onSelectAvatarModel,
    selectedAvatarModel,
    selectedAvatarModelIcon,
    selectedAvatarModelDescription,
    expressiveMotion,
    onExpressiveMotionChange,
    motionText,
    onMotionTextChange,
    voiceSettings,
    onVoiceSettingsChange,
    onPrependScriptKeyword,
    onOpenEditVoiceModal,
    onOpenDirectStyleModal,
    onOpenVoiceMirrorModal,
    voiceSubPanelRequest,
    selectedHeyGenVoice,
    usePersonalVoiceMode,
    avatarBackground,
    setAvatarBackground,
    avatarLayout,
    setAvatarLayout,
    backgroundColor,
    setBackgroundColor,
    sceneAssets,
    onSceneAssetAdded,
    backgroundAssetId,
    setBackgroundAssetId,
    enableCaption,
    setEnableCaption,
    captionPreset,
    setCaptionPreset,
    captionFontFamily,
    setCaptionFontFamily,
    captionFontSize,
    setCaptionFontSize,
    captionPrimaryColor,
    setCaptionPrimaryColor,
    captionSecondaryColor,
    setCaptionSecondaryColor,
    captionPosition,
    setCaptionPosition,
    isGenerating,
    onRender,
    aspectRatio,
    onAspectRatioChange,
  } = props;

  const [isModelDropdownOpen, setIsModelDropdownOpen] = useState(false);
  const [activeSubPanel, setActiveSubPanel] = useState<"none" | "motion" | "color" | "voice" | "background">("none");
  const [voiceInitialTab, setVoiceInitialTab] = useState<"settings" | "delivery">("settings");
  const [motionPresetTab, setMotionPresetTab] = useState<"expression" | "gesture" | "gaze">("expression");
  const [captionSearch, setCaptionSearch] = useState("");
  const [captionCategory, setCaptionCategory] = useState<HeyGenCaptionCategory>("all");
  const [isCaptionFilterOpen, setIsCaptionFilterOpen] = useState(false);
  const modelDropdownRef = useRef<HTMLDivElement>(null);
  const modelListboxId = useId();
  const isLipSyncSelected = isHeyGenLipSyncModel(selectedAvatarModel);

  useEffect(() => {
    if (!voiceSubPanelRequest) return;
    setVoiceInitialTab(voiceSubPanelRequest.tab);
    setActiveSubPanel("voice");
  }, [voiceSubPanelRequest]);

  useEffect(() => {
    if (activeTab !== "avatar") {
      setActiveSubPanel("none");
      return;
    }
    if (isLipSyncSelected && activeSubPanel === "motion") {
      setActiveSubPanel("none");
    }
  }, [activeTab, isLipSyncSelected, activeSubPanel]);

  useEffect(() => {
    if (!isModelDropdownOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (modelDropdownRef.current && !modelDropdownRef.current.contains(event.target as Node)) {
        setIsModelDropdownOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setIsModelDropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isModelDropdownOpen]);

  const renderModelIcon = (icon?: string) => {
    if (icon === "pro") {
      return <ProStarIcon />;
    }
    if (icon === "standard") {
      return <StandardBoltIcon />;
    }
    if (icon === "lipsync") {
      return <LipSyncOrbIcon />;
    }
    return (
      <span className="flex size-6 items-center justify-center rounded-full bg-primary/12 text-[11px] font-semibold text-primary">
        {icon || selectedAvatarModel.replace("Avatar ", "")}
      </span>
    );
  };

  const MOTION_PRESETS = {
    expression: [
      { label: "Bình tĩnh", prompt: "biểu cảm bình tĩnh" },
      { label: "Tự tin", prompt: "biểu cảm tự tin" },
      { label: "Hào hứng", prompt: "biểu cảm hào hứng" },
      { label: "Nghiêm túc", prompt: "biểu cảm nghiêm túc" },
      { label: "Chân thành", prompt: "biểu cảm chân thành" },
      { label: "Cười", prompt: "mỉm cười tự nhiên" },
      { label: "Ấm áp", prompt: "biểu cảm ấm áp, thân thiện" },
    ],
    gesture: [
      { label: "Gật đầu", prompt: "gật đầu nhẹ khi nhấn mạnh" },
      { label: "Mở tay", prompt: "mở hai tay tự nhiên khi trình bày" },
      { label: "Nhấn mạnh", prompt: "cử chỉ tay nhấn mạnh ý chính" },
      { label: "Chào hỏi", prompt: "vẫy tay chào thân thiện" },
    ],
    gaze: [
      { label: "Nhìn thẳng", prompt: "nhìn thẳng tự nhiên" },
      { label: "Nhìn vào camera", prompt: "giữ giao tiếp bằng mắt trực tiếp với máy quay" },
    ],
  } as const;

  const toggleMotionPreset = (prompt: string) => {
    const parts = motionText
      .split(",")
      .map((part) => part.trim())
      .filter(Boolean);
    const exists = parts.some((part) => part.toLowerCase() === prompt.toLowerCase());
    if (exists) {
      onMotionTextChange(parts.filter((part) => part.toLowerCase() !== prompt.toLowerCase()).join(", "));
      return;
    }
    onMotionTextChange([...parts, prompt].join(", "));
  };

  const isPresetActive = (prompt: string) =>
    motionText
      .split(",")
      .map((part) => part.trim().toLowerCase())
      .includes(prompt.toLowerCase());

  const showMotionSubPanel = activeTab === "avatar" && activeSubPanel === "motion" && !isLipSyncSelected;
  const showColorSubPanel = activeTab === "avatar" && activeSubPanel === "color";
  const showVoiceSubPanel = activeTab === "avatar" && activeSubPanel === "voice";
  const showBackgroundSubPanel = activeTab === "avatar" && activeSubPanel === "background";
  const hasActiveSubPanel = showMotionSubPanel || showColorSubPanel || showVoiceSubPanel || showBackgroundSubPanel;

  return (
    <aside
      aria-label="Tùy chỉnh video người AI"
      className={`flex w-full shrink-0 flex-col overflow-hidden ${HEYGEN_THEME.card} text-on-surface lg:h-full lg:w-[296px] xl:w-[316px]`}
    >
      <div className={`flex items-center justify-between gap-2 border-b ${HEYGEN_THEME.border} px-4 py-3`}>
        <div className="flex min-w-0 items-center gap-2">
          {hasActiveSubPanel ? (
            <button
              type="button"
              aria-label="Quay lại Avatar & Giọng nói"
              onClick={() => setActiveSubPanel("none")}
              className="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-lg text-on-surface-variant transition-colors duration-150 hover:bg-surface-container-low hover:text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <ArrowLeft className="size-4" aria-hidden="true" />
            </button>
          ) : null}
          <h3 className="truncate whitespace-nowrap text-[12.5px] font-semibold text-on-surface">
            {showMotionSubPanel
              ? "Cảnh 1 - Đặt Kiểu Chuyển Động"
              : showColorSubPanel
                ? "Màu Nền"
                : showBackgroundSubPanel
                  ? "Thay Nền Avatar"
                  : showVoiceSubPanel
                    ? "Chỉnh Sửa Giọng Nói"
                    : activeTab === "avatar"
                      ? "Avatar & Giọng nói"
                      : "Phụ Đề"}
          </h3>
        </div>
        <div className="flex items-center gap-1">
          {activeTab === "captions" && !hasActiveSubPanel ? (
            <button
              type="button"
              onClick={() => setEnableCaption(false)}
              className="inline-flex cursor-pointer items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-on-surface-variant transition-colors hover:bg-surface-container-low hover:text-on-surface"
            >
              <Trash2 className="size-3.5" aria-hidden="true" />
              <span>Gỡ bỏ tất cả</span>
            </button>
          ) : null}
          <button
            type="button"
            aria-label="Thu gọn bảng tùy chỉnh"
            onClick={onClose}
            className="rounded-lg p-1.5 text-on-surface-variant transition-colors duration-150 hover:bg-surface-container-low hover:text-on-surface cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="flex-1 space-y-3.5 overflow-y-auto px-4 py-3">
        {showVoiceSubPanel ? (
          <EditVoiceSubPanel
            voiceName={
              isHeyGenLipSyncModel(selectedAvatarModel) || usePersonalVoiceMode
                ? selectedHeyGenVoice?.name || "Chọn giọng đọc"
                : selectedAudio?.metadata?.title || selectedAudio?.metadata?.voiceName || "Đổi giọng nói"
            }
            previewAudioUrl={
              isHeyGenLipSyncModel(selectedAvatarModel) || usePersonalVoiceMode
                ? selectedHeyGenVoice?.previewAudioUrl
                : selectedAudio?.url
            }
            initialTab={voiceInitialTab}
            voiceSettings={voiceSettings}
            onChange={onVoiceSettingsChange}
            onSwitchVoice={onOpenVoicePicker}
            onPrependScriptKeyword={onPrependScriptKeyword}
            onOpenEditVoiceModal={onOpenEditVoiceModal}
            onOpenDirectStyleModal={onOpenDirectStyleModal}
            onOpenVoiceMirrorModal={onOpenVoiceMirrorModal}
          />
        ) : null}

        {showBackgroundSubPanel ? (
          <HeyGenAvatarBackgroundPanel
            sceneAssets={sceneAssets}
            selectedAssetId={backgroundAssetId}
            aspectRatio={aspectRatio}
            onSelectAsset={(assetId) => {
              setBackgroundAssetId(assetId);
              setAvatarBackground("customize");
            }}
            onAssetUploaded={(asset) => {
              onSceneAssetAdded?.(asset);
            }}
          />
        ) : null}

        {showColorSubPanel ? (
          <AvatarBackgroundColorPanel
            color={backgroundColor}
            onChange={(nextColor) => {
              setAvatarBackground("color");
              setBackgroundColor(nextColor);
            }}
          />
        ) : null}

        {showMotionSubPanel ? (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-3">
              <span className="text-sm font-medium text-on-surface">Chuyển động biểu cảm hơn</span>
              <button
                type="button"
                role="switch"
                aria-checked={expressiveMotion}
                aria-label="Chuyển động biểu cảm hơn"
                onClick={() => onExpressiveMotionChange(!expressiveMotion)}
                className={cn(
                  "relative inline-flex h-7 w-14 shrink-0 cursor-pointer items-center rounded-full px-1.5 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-surface",
                  expressiveMotion ? "bg-[#00A3C4] text-white" : "bg-surface-container text-on-surface-variant",
                )}
              >
                <span
                  className={cn(
                    "text-[10px] font-semibold uppercase select-none",
                    expressiveMotion ? "mr-auto pl-0.5" : "ml-auto pr-0.5",
                  )}
                >
                  {expressiveMotion ? "ON" : "OFF"}
                </span>
                <span
                  className={cn(
                    "pointer-events-none absolute top-1 size-5 rounded-full bg-surface-container-lowest shadow-xs transition-transform duration-150 motion-reduce:transition-none",
                    expressiveMotion ? "right-1" : "left-1",
                  )}
                  aria-hidden="true"
                />
              </button>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="heygen-custom-motion-prompt" className="block text-sm font-medium text-on-surface">
                Áp dụng chuyển động tùy chỉnh
              </label>
              <textarea
                id="heygen-custom-motion-prompt"
                rows={4}
                value={motionText}
                onChange={(e) => onMotionTextChange(e.target.value)}
                placeholder="Ví dụ: nghiêng người, nhìn vào camera, giơ ngón cái ở cuối..."
                className="w-full resize-y rounded-xl border border-[#22B8CF] bg-surface-container-lowest p-3 text-sm leading-relaxed text-on-surface placeholder:text-on-surface-variant/60 focus:border-[#00A3C4] focus:outline-none focus:ring-0"
              />
              {motionText.trim() ? (
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => onMotionTextChange("")}
                    className="cursor-pointer rounded-md px-2 py-1 text-xs font-medium text-on-surface-variant transition-colors hover:bg-surface-container-low hover:text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  >
                    Xóa
                  </button>
                </div>
              ) : null}
            </div>

            <div className="space-y-3 pt-1">
              <div role="tablist" aria-label="Nhóm gợi ý chuyển động" className="flex items-center gap-5">
                {(
                  [
                    { id: "expression", label: "Biểu cảm" },
                    { id: "gesture", label: "Cử chỉ" },
                    { id: "gaze", label: "Ánh nhìn" },
                  ] as const
                ).map((tab) => {
                  const active = motionPresetTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setMotionPresetTab(tab.id)}
                      className={cn(
                        "cursor-pointer border-b-2 pb-1.5 text-[13px] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                        active
                          ? "border-[#00A3C4] font-semibold text-on-surface"
                          : "border-transparent font-medium text-on-surface-variant hover:text-on-surface",
                      )}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap gap-2">
                {MOTION_PRESETS[motionPresetTab].map((preset) => {
                  const active = isPresetActive(preset.prompt);
                  return (
                    <button
                      key={preset.label}
                      type="button"
                      aria-pressed={active}
                      onClick={() => toggleMotionPreset(preset.prompt)}
                      className={cn(
                        "cursor-pointer rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                        active
                          ? "border-[#00A3C4] bg-[#EBF8FB] font-semibold text-on-surface"
                          : "border-outline-variant/65 bg-surface-container-lowest text-on-surface hover:bg-surface-container-low",
                      )}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        ) : null}

        {activeTab === "avatar" && !hasActiveSubPanel && (
          <>
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-on-surface-variant">Avatar</p>
              <OptionCard onClick={onOpenAvatarPicker} disabled={isLoadingLibrary} selected>
                <div className="flex min-w-0 items-center gap-3">
                  {isLoadingLibrary ? (
                    <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-surface-container text-on-surface-variant">
                      <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                    </div>
                  ) : selectedAvatar?.previewImage ? (
                    <img src={selectedAvatar.previewImage} alt={selectedAvatar.name || "Avatar"} loading="lazy" decoding="async" className="size-10 shrink-0 rounded-lg object-cover" />
                  ) : (
                    <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-surface-container text-sm font-medium text-on-surface-variant">A</div>
                  )}
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-on-surface">{isLoadingLibrary ? "Đang tải avatar" : selectedAvatar?.name || "Thay avatar"}</p>
                    <p className="truncate text-xs text-on-surface-variant">
                      {isLoadingLibrary
                        ? "Đang đồng bộ thư viện…"
                        : selectedAvatar?.requiresConsent
                          ? String(selectedAvatar.consentStatus || "").toLowerCase() === "accepted" ? "Đã xác nhận consent" : "Cần xác nhận consent"
                          : selectedAvatar?.language || selectedAvatar?.gender || "Thư viện AI"}
                    </p>
                  </div>
                </div>
                <ChevronRight className="size-4 shrink-0 text-on-surface-variant" aria-hidden="true" />
              </OptionCard>
              {consentBlockMessage ? (
                <div role="alert" className="space-y-2 rounded-xl border border-error/30 bg-error-container p-3">
                  <p className="text-pretty text-xs leading-5 text-on-error-container">{consentBlockMessage}</p>
                  <button
                    type="button"
                    onClick={onManageConsent}
                    className="inline-flex min-h-9 items-center gap-2 rounded-full border border-error/30 bg-surface-container-lowest px-3 text-xs font-semibold text-on-surface hover:bg-surface-container-low focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                  >
                    <ShieldCheck className="size-4" aria-hidden="true" />
                    Mở quản lý consent
                  </button>
                </div>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <p className="text-xs font-medium text-on-surface-variant">Giọng nói</p>
              {isHeyGenLipSyncModel(selectedAvatarModel) || usePersonalVoiceMode ? (
                <HeyGenLegacyVoiceOption
                  selectedVoiceName={selectedHeyGenVoice?.name}
                  selectedVoiceLanguage={selectedHeyGenVoice?.language || selectedHeyGenVoice?.accent}
                  onClick={() => setActiveSubPanel("voice")}
                />
              ) : (
                <OptionCard onClick={() => setActiveSubPanel("voice")}>
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-surface-container text-on-surface">
                      <Volume2 className="size-4" aria-hidden="true" />
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-on-surface">{selectedAudio?.metadata?.title || selectedAudio?.metadata?.voiceName || "Đổi giọng nói"}</p>
                      <p className="truncate text-xs text-on-surface-variant">Âm thanh đã tạo</p>
                    </div>
                  </div>
                  <ChevronRight className="size-4 shrink-0 text-on-surface-variant" aria-hidden="true" />
                </OptionCard>
              )}
            </div>

            <div ref={modelDropdownRef} className="relative space-y-1.5">
              <p className="text-xs font-medium text-on-surface-variant">Chế độ</p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  aria-haspopup="listbox"
                  aria-expanded={isModelDropdownOpen}
                  aria-controls={modelListboxId}
                  onClick={() => setIsModelDropdownOpen((prev) => !prev)}
                  disabled={isLoadingLibrary}
                  className={cn(
                    "flex min-w-0 flex-1 cursor-pointer items-center justify-between gap-2.5 rounded-full border bg-surface-container-lowest px-3.5 py-2 text-left transition-colors duration-150 disabled:cursor-wait disabled:opacity-70 focus-visible:border-primary focus-visible:outline-none",
                    isModelDropdownOpen ? "border-primary" : `${HEYGEN_THEME.border} hover:border-primary/60`,
                  )}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className="flex size-6 shrink-0 items-center justify-center">
                      {isLoadingLibrary ? (
                        <LoaderCircle className="size-4 animate-spin text-primary motion-reduce:animate-none" aria-hidden="true" />
                      ) : (
                        renderModelIcon(selectedAvatarModelIcon)
                      )}
                    </span>
                    <span className="truncate text-sm text-on-surface">
                      {isLoadingLibrary ? "Đang tải mô hình…" : selectedAvatarModel}
                    </span>
                  </div>
                  {isModelDropdownOpen ? (
                    <ChevronUp className="size-4 shrink-0 text-on-surface-variant" aria-hidden="true" />
                  ) : (
                    <ChevronDown className="size-4 shrink-0 text-on-surface-variant" aria-hidden="true" />
                  )}
                </button>

                <button
                  type="button"
                  aria-label="Cài đặt nâng cao"
                  title="Cài đặt nâng cao"
                  disabled={isLoadingLibrary || isLipSyncSelected}
                  onClick={() => {
                    setIsModelDropdownOpen(false);
                    setActiveSubPanel("motion");
                  }}
                  className={cn(
                    "flex size-10 shrink-0 items-center justify-center rounded-full border bg-surface-container-lowest text-on-surface-variant transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                    HEYGEN_THEME.border,
                    isLoadingLibrary || isLipSyncSelected
                      ? "cursor-not-allowed opacity-40"
                      : "cursor-pointer hover:border-primary/60 hover:bg-surface-container-low hover:text-on-surface",
                    Boolean(motionText.trim()) && !isLipSyncSelected && "border-primary/60 text-primary",
                  )}
                >
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 24 24"
                    className="size-[18px] text-on-surface"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <line x1="4" y1="8.5" x2="14" y2="8.5" />
                    <circle cx="17.5" cy="8.5" r="2.75" />
                    <circle cx="6.5" cy="15.5" r="2.75" />
                    <line x1="10" y1="15.5" x2="20" y2="15.5" />
                  </svg>
                </button>
              </div>

              {isModelDropdownOpen ? (
                <div
                  id={modelListboxId}
                  role="listbox"
                  aria-label="Chọn chế độ tạo video"
                  className="absolute inset-x-0 top-full z-30 mt-1.5 max-h-96 space-y-1 overflow-y-auto rounded-xl border border-outline-variant bg-surface-container-lowest p-1.5 shadow-lg"
                >
                  {HEYGEN_MODEL_OPTIONS.map((item) => {
                    const isSelected = item.id === selectedAvatarModel;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        onClick={() => {
                          onSelectAvatarModel(item.id);
                          setIsModelDropdownOpen(false);
                        }}
                        className="flex w-full cursor-pointer items-center gap-3 rounded-lg px-2.5 py-2.5 text-left transition-colors duration-150 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary"
                      >
                        <span className="flex size-6 shrink-0 items-center justify-center">
                          {renderModelIcon(item.icon)}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center gap-1.5 text-sm leading-tight text-on-surface">
                            <span className="truncate">{item.id}</span>
                            {item.icon === "pro" ? <ProDiamondIcon /> : null}
                          </span>
                          <span className="mt-0.5 block text-pretty text-xs leading-snug text-on-surface-variant">
                            {item.description}
                          </span>
                        </span>
                        {isSelected ? (
                          <Check className="size-4 shrink-0 text-primary" aria-hidden="true" />
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <p className="text-xs font-medium text-on-surface-variant">Nền avatar</p>
              <div className={cn("grid gap-2 pt-0.5", avatarBackground !== "customize" || backgroundAssetId ? "grid-cols-4" : "grid-cols-3")}>
                {(() => {
                  const selectedScene = sceneAssets.find((asset) => asset.assetId === backgroundAssetId);
                  return (
                    <AvatarBackgroundTile
                      active={avatarBackground === "customize"}
                      onClick={() => {
                        setAvatarBackground("customize");
                        setActiveSubPanel("background");
                      }}
                      label="Tùy chỉnh"
                      variant={selectedScene ? "solid" : "dashed"}
                    >
                      {selectedScene ? (
                        <img
                          src={selectedScene.url}
                          alt={selectedScene.name}
                          className="size-full object-cover"
                        />
                      ) : (
                        <Wand2 className="size-4" aria-hidden="true" />
                      )}
                    </AvatarBackgroundTile>
                  );
                })()}
                <AvatarBackgroundTile
                  active={avatarBackground === "remove"}
                  onClick={() => { setBackgroundAssetId(""); setAvatarBackground("remove"); }}
                  label="Gỡ bỏ"
                >
                  <svg viewBox="0 0 56 56" className="size-full" fill="none" aria-hidden="true">
                    <defs>
                      <pattern id="heygen-bg-checker" width="12" height="12" patternUnits="userSpaceOnUse">
                        <rect width="6" height="6" fill="currentColor" className="text-outline-variant/35" />
                        <rect x="6" y="6" width="6" height="6" fill="currentColor" className="text-outline-variant/35" />
                      </pattern>
                    </defs>
                    <rect width="56" height="56" fill="url(#heygen-bg-checker)" />
                    <circle cx="28" cy="21" r="9.5" fill="currentColor" className="text-on-surface-variant" />
                    <path d="M11 56c0-9.6 7.6-17 17-17s17 7.4 17 17H11Z" fill="currentColor" className="text-on-surface-variant" />
                  </svg>
                </AvatarBackgroundTile>
                <AvatarBackgroundTile
                  active={avatarBackground === "color"}
                  onClick={() => {
                    setBackgroundAssetId("");
                    setAvatarBackground("color");
                    setActiveSubPanel("color");
                  }}
                  label="Màu"
                  tileClassName={avatarBackground === "color" && backgroundColor && backgroundColor.toLowerCase() !== "#ffffff" ? undefined : "bg-primary/15"}
                  tileStyle={avatarBackground === "color" && backgroundColor && backgroundColor.toLowerCase() !== "#ffffff" ? { backgroundColor } : undefined}
                >
                  <svg viewBox="0 0 56 56" className="size-full" fill="none" aria-hidden="true">
                    <circle cx="28" cy="21" r="9.5" fill="#ffffff" />
                    <path d="M11 56c0-9.6 7.6-17 17-17s17 7.4 17 17H11Z" fill="#ffffff" />
                  </svg>
                </AvatarBackgroundTile>
                {avatarBackground !== "customize" || backgroundAssetId ? (
                  <AvatarBackgroundTile
                    active={false}
                    onClick={() => {
                      setBackgroundAssetId("");
                      setAvatarBackground("customize");
                      setActiveSubPanel("none");
                    }}
                    label="Gốc"
                  >
                    {selectedAvatar?.previewImage ? (
                      <img
                        src={selectedAvatar.previewImage}
                        alt="Khôi phục nền gốc"
                        className="size-full object-cover"
                        style={{ objectPosition: "center top" }}
                      />
                    ) : (
                      <span className="text-xs font-medium text-on-surface-variant">Gốc</span>
                    )}
                  </AvatarBackgroundTile>
                ) : null}
              </div>
            </div>

            <div className="space-y-1.5">
              <p className="text-xs font-medium text-on-surface-variant">Bố cục</p>
              <div className="grid grid-cols-2 gap-2">
                <SegmentButton active={avatarLayout === "original"} onClick={() => setAvatarLayout("original")} label="Mặc định" />
                <SegmentButton active={avatarLayout === "circle"} onClick={() => setAvatarLayout("circle")} label="Hình tròn" />
              </div>
            </div>

            <div className="space-y-1.5">
              <p className="text-xs font-medium text-on-surface-variant">Tỷ lệ khung hình</p>
              <div className="grid grid-cols-3 gap-2">
                <SegmentButton active={aspectRatio === "16:9"} onClick={() => onAspectRatioChange("16:9")} label="16:9" />
                <SegmentButton active={aspectRatio === "9:16"} onClick={() => onAspectRatioChange("9:16")} label="9:16" />
                <SegmentButton active={aspectRatio === "1:1"} onClick={() => onAspectRatioChange("1:1")} label="1:1" />
              </div>
            </div>
          </>
        )}

        {activeTab === "captions" && (() => {
          const featuredBrand = HEYGEN_CAPTION_STYLES[0];
          const query = captionSearch.trim().toLowerCase();
          const gridStyles = HEYGEN_CAPTION_STYLES.slice(1).filter((style) => {
            if (captionCategory !== "all" && style.category !== captionCategory) return false;
            if (query && !style.label.toLowerCase().includes(query)) return false;
            return true;
          });

          const handleSelectCaptionStyle = (style: HeyGenCaptionStyleDefinition) => {
            setEnableCaption(true);
            setCaptionPreset(style.id);
            setCaptionFontFamily(style.fontFamily);
            setCaptionFontSize(style.fontSize);
            setCaptionPrimaryColor(style.primaryColor);
            setCaptionSecondaryColor(style.secondaryColor);
          };

          const renderCardSample = (style: HeyGenCaptionStyleDefinition, large = false) => {
            const text = style.uppercase ? style.sample.toUpperCase() : style.sample;
            const words = text.split(/\s+/);
            const accentLower = style.accentWord?.toLowerCase();
            const isBox = style.borderStyle === 3 && style.backgroundOpacity > 0 && style.backgroundColor.toLowerCase() !== style.cardBg.toLowerCase();

            return (
              <span
                className={cn(
                  "inline-block max-w-full leading-tight",
                  large ? "text-[17px]" : "text-[11px]",
                )}
                style={{
                  fontFamily: style.fontFamily,
                  fontWeight: style.bold ? 800 : 500,
                  fontStyle: style.italic ? "italic" : "normal",
                  color: style.primaryColor,
                  backgroundColor: isBox ? style.backgroundColor : undefined,
                  padding: isBox ? (large ? "4px 10px" : "2px 6px") : undefined,
                  borderRadius: isBox ? (style.id === "chat-pill" ? "9999px" : "5px") : undefined,
                  textShadow:
                    style.borderStyle === 1 && style.cardBg !== "#FFFFFF"
                      ? `0 1px 4px ${style.outlineColor}`
                      : undefined,
                }}
              >
                {words.map((word, idx) => {
                  const isAccent = Boolean(accentLower && word.toLowerCase() === accentLower);
                  return (
                    <span
                      key={`${word}-${idx}`}
                      style={isAccent ? { color: style.secondaryColor } : undefined}
                    >
                      {idx > 0 ? " " : ""}
                      {word}
                    </span>
                  );
                })}
              </span>
            );
          };

          return (
            <div className="space-y-3">
              {/* Featured Brand card */}
              <button
                type="button"
                onClick={() => handleSelectCaptionStyle(featuredBrand)}
                className={cn(
                  "relative flex h-24 w-full cursor-pointer items-center justify-center overflow-hidden rounded-2xl px-4 text-center transition-all",
                  enableCaption && captionPreset === featuredBrand.id
                    ? "ring-2 ring-[#00A3C4] ring-offset-2 ring-offset-surface-container-lowest"
                    : "hover:opacity-95",
                )}
                style={{ backgroundColor: featuredBrand.cardBg }}
              >
                <span className="absolute right-2.5 top-2.5 rounded-full bg-white px-2.5 py-0.5 text-[10px] font-semibold text-neutral-900 shadow-xs">
                  {featuredBrand.label}
                </span>
                {renderCardSample(featuredBrand, true)}
              </button>

              {/* Search bar */}
              <div className="relative">
                <Search
                  aria-hidden="true"
                  className="pointer-events-none absolute left-3.5 top-1/2 size-3.5 -translate-y-1/2 text-on-surface-variant"
                />
                <input
                  type="text"
                  value={captionSearch}
                  onChange={(e) => setCaptionSearch(e.target.value)}
                  placeholder="Tìm kiểu"
                  className="h-9 w-full rounded-full border border-outline-variant/75 bg-surface-container-lowest pl-9 pr-3 text-xs text-on-surface placeholder:text-on-surface-variant/60 focus:border-[#00A3C4] focus:outline-none"
                />
              </div>

              {/* Count + Filter row */}
              <div className="relative flex items-center gap-2">
                <span className="inline-flex items-center gap-1 text-xs font-medium text-on-surface">
                  <span>Tất cả</span>
                  <span className="tabular-nums text-on-surface-variant">{gridStyles.length + 1}</span>
                </span>
                <button
                  type="button"
                  onClick={() => setIsCaptionFilterOpen((v) => !v)}
                  className={cn(
                    "inline-flex h-7 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-xs font-medium transition-colors",
                    captionCategory !== "all"
                      ? "border-[#00A3C4] bg-[#EBF8FB] text-on-surface"
                      : "border-outline-variant/75 bg-surface-container-lowest text-on-surface hover:bg-surface-container-low",
                  )}
                >
                  <span>
                    {captionCategory === "all"
                      ? "Bộ lọc"
                      : HEYGEN_CAPTION_CATEGORIES.find((c) => c.id === captionCategory)?.label}
                  </span>
                  <ChevronDown className="size-3 text-on-surface-variant" aria-hidden="true" />
                </button>

                {isCaptionFilterOpen ? (
                  <div className="absolute left-0 top-full z-30 mt-1.5 flex flex-wrap gap-1.5 rounded-2xl border border-outline-variant/80 bg-surface-container-lowest p-2 shadow-lg">
                    {HEYGEN_CAPTION_CATEGORIES.map((cat) => (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => {
                          setCaptionCategory(cat.id);
                          setIsCaptionFilterOpen(false);
                        }}
                        className={cn(
                          "cursor-pointer rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors",
                          captionCategory === cat.id
                            ? "border-[#00A3C4] bg-[#EBF8FB] text-on-surface"
                            : "border-outline-variant/70 bg-surface-container-lowest text-on-surface-variant hover:text-on-surface",
                        )}
                      >
                        {cat.label}
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>

              {/* 2-column HeyGen caption styles grid */}
              <div className="grid grid-cols-2 gap-2.5">
                {gridStyles.map((style) => {
                  const isActive = enableCaption && captionPreset === style.id;
                  return (
                    <button
                      key={style.id}
                      type="button"
                      onClick={() => handleSelectCaptionStyle(style)}
                      className={cn(
                        "group relative flex h-24 cursor-pointer flex-col items-center justify-end overflow-hidden rounded-2xl border px-2 pb-3 pt-8 text-center transition-all",
                        isActive
                          ? "border-[#00A3C4] ring-2 ring-[#00A3C4]"
                          : "border-outline-variant/65 hover:border-[#00A3C4]/60",
                      )}
                      style={{ backgroundColor: style.cardBg }}
                    >
                      <span className="absolute right-1.5 top-1.5 max-w-[calc(100%-12px)] truncate rounded-md bg-white/95 px-2 py-0.5 text-[10px] font-medium text-neutral-900 shadow-2xs">
                        {style.label}
                      </span>
                      <div className="flex flex-1 items-center justify-center">
                        {renderCardSample(style, false)}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })()}
      </div>

      {!hasActiveSubPanel ? (
        <div className={`border-t ${HEYGEN_THEME.border} ${HEYGEN_THEME.surface} p-3.5`}>
          <button
            type="button"
            onClick={onRender}
            disabled={isGenerating || Boolean(consentBlockMessage)}
            className={`flex min-h-10 w-full items-center justify-center gap-2 rounded-full ${HEYGEN_THEME.accentSolid} px-4 py-2 text-sm font-medium text-on-primary shadow-xs transition-colors duration-150 ${HEYGEN_THEME.accentSolidHover} cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-surface`}
          >
            {isGenerating ? <><LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />Đang tạo video…</> : <><SlidersHorizontal className="size-4" aria-hidden="true" />{batch ? "Lưu cấu hình" : "Tạo video"}</>}
          </button>
        </div>
      ) : null}
    </aside>
  );
}

function OptionCard({ children, onClick, disabled = false, selected = false }: { children: ReactNode; onClick: () => void; disabled?: boolean; selected?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`flex w-full items-center justify-between gap-2 rounded-xl border p-2.5 text-left transition-colors duration-150 cursor-pointer disabled:cursor-wait disabled:opacity-70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-surface ${selected
        ? "border-primary/70 bg-surface-container-lowest hover:border-primary hover:bg-primary/5"
        : `${HEYGEN_THEME.border} ${HEYGEN_THEME.surface} hover:border-primary/60 hover:bg-surface-container-low/60`
        }`}
    >
      {children}
    </button>
  );
}

function AvatarBackgroundTile({
  active,
  onClick,
  label,
  variant = "solid",
  tileClassName,
  tileStyle,
  children,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
  variant?: "solid" | "dashed";
  tileClassName?: string;
  tileStyle?: CSSProperties;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className="group flex cursor-pointer flex-col items-center gap-1.5 rounded-xl py-1 text-xs font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
    >
      <span
        style={tileStyle}
        className={cn(
          "relative flex size-14 items-center justify-center overflow-hidden rounded-xl border transition-colors duration-150",
          variant === "dashed" && "border-dashed",
          active
            ? variant === "dashed"
              ? "border-primary bg-primary/8 text-primary"
              : "border-primary ring-1 ring-primary"
            : variant === "dashed"
              ? `${HEYGEN_THEME.border} bg-surface text-on-surface-variant group-hover:border-outline group-hover:text-on-surface`
              : `${HEYGEN_THEME.border} bg-surface-container-lowest group-hover:border-outline`,
          tileClassName,
        )}
      >
        {children}
      </span>
      <span className={active ? "text-primary" : "text-on-surface-variant group-hover:text-on-surface"}>{label}</span>
    </button>
  );
}

function ToggleCard({ active, onClick, label, icon }: { active: boolean; onClick: () => void; label: string; icon: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className="group flex flex-col items-center gap-1.5 rounded-xl py-1 text-xs font-medium transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
    >
      <span
        className={`flex size-11 items-center justify-center rounded-xl border transition-colors duration-150 ${active
          ? "border-primary bg-primary/10 text-primary"
          : `${HEYGEN_THEME.border} ${HEYGEN_THEME.surface} text-on-surface-variant group-hover:border-outline group-hover:text-on-surface`
          }`}
      >
        {icon}
      </span>
      <span className={active ? "text-primary" : "text-on-surface-variant group-hover:text-on-surface"}>{label}</span>
    </button>
  );
}

function SegmentButton({ active, onClick, label }: { active: boolean; onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`rounded-xl border px-3 py-2 text-xs font-medium transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-surface ${active
        ? "border-primary/60 bg-primary/10 text-primary"
        : `${HEYGEN_THEME.border} ${HEYGEN_THEME.surface} text-on-surface hover:bg-surface-container-low`
        }`}
    >
      {label}
    </button>
  );
}

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return <div className={`space-y-2.5 rounded-xl border ${HEYGEN_THEME.border} ${HEYGEN_THEME.surfaceMuted} p-3.5`}><p className="text-sm font-medium text-on-surface">{title}</p>{children}</div>;
}

function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return (
    <div>
      <p className="mb-1.5 text-xs font-medium text-on-surface-variant">{label}</p>
      <input type="color" aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className="size-10 cursor-pointer rounded-md border-0 bg-transparent" />
    </div>
  );
}

function ProStarIcon() {
  return (
    <svg viewBox="0 0 24 24" className="size-5 shrink-0 text-primary" fill="currentColor" aria-hidden="true">
      <path d="M12 2.2c.45 4.95 4.85 9.35 9.8 9.8-4.95.45-9.35 4.85-9.8 9.8-.45-4.95-4.85-9.35-9.8-9.8 4.95-.45 9.35-4.85 9.8-9.8Z" />
    </svg>
  );
}

function ProDiamondIcon() {
  return (
    <svg viewBox="0 0 24 24" className="size-4 shrink-0" fill="none" aria-hidden="true">
      <path d="M5.5 4.5h13l3.5 5-10 11-10-11 3.5-5Z" fill="#38BDF8" />
      <path d="M5.5 4.5h13l3.5 5H2l3.5-5Z" fill="#7DD3FC" />
      <path d="M8.5 4.5h7l1.5 5H7l1.5-5Z" fill="#BAE6FD" />
      <path d="M7 9.5h10l-5 11-5-11Z" fill="#0EA5E9" fillOpacity="0.65" />
    </svg>
  );
}

function StandardBoltIcon() {
  return (
    <svg viewBox="0 0 24 24" className="size-5 shrink-0 text-primary" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M13.2 2.8 5.2 13.4h6.1l-.5 7.8 8-10.6h-6.1l.5-7.8Z" />
    </svg>
  );
}

function LipSyncOrbIcon() {
  const gradId = useId();
  return (
    <svg viewBox="0 0 24 24" className="size-5 shrink-0" fill="none" aria-hidden="true">
      <defs>
        <radialGradient id={gradId} cx="35%" cy="28%" r="72%">
          <stop offset="0%" stopColor="#FAF4DC" />
          <stop offset="55%" stopColor="#E6D5A5" />
          <stop offset="100%" stopColor="#C8AE74" />
        </radialGradient>
      </defs>
      <circle cx="12" cy="12" r="10.5" fill={`url(#${gradId})`} />
      <path
        d="M8.6 10.2c-1 0-1.8.8-1.8 1.8s.8 1.8 1.8 1.8c1.5 0 2.5-3.6 4.8-3.6 1 0 1.8.8 1.8 1.8s-.8 1.8-1.8 1.8c-1.5 0-2.5-3.6-4.8-3.6Z"
        stroke="#FFFFFF"
        strokeOpacity="0.88"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

const ELEVATED_BG_SWATCHES = [
  "#103A4F",
  "#F4F1EA",
  "#C9B28B",
  "#1E3D4F",
  "#E5E5E5",
  "#8A949E",
] as const;

function normalizeHex(input: string): string | null {
  const cleaned = input.trim().replace(/^#/, "");
  if (/^[0-9a-fA-F]{3}$/.test(cleaned)) {
    const expanded = cleaned
      .split("")
      .map((char) => char + char)
      .join("");
    return `#${expanded.toUpperCase()}`;
  }
  if (/^[0-9a-fA-F]{6}$/.test(cleaned)) {
    return `#${cleaned.toUpperCase()}`;
  }
  return null;
}

function hexToHsv(hex: string, fallbackHue = 0): { h: number; s: number; v: number } {
  const normalized = normalizeHex(hex) ?? "#FFFFFF";
  const r = parseInt(normalized.slice(1, 3), 16) / 255;
  const g = parseInt(normalized.slice(3, 5), 16) / 255;
  const b = parseInt(normalized.slice(5, 7), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;

  let h = fallbackHue;
  if (delta > 0) {
    if (max === r) {
      h = 60 * (((g - b) / delta) % 6);
    } else if (max === g) {
      h = 60 * ((b - r) / delta + 2);
    } else {
      h = 60 * ((r - g) / delta + 4);
    }
    if (h < 0) h += 360;
  }

  const s = max === 0 ? 0 : delta / max;
  return { h, s, v: max };
}

function hsvToHex(h: number, s: number, v: number): string {
  const c = v * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = v - c;
  let r = 0;
  let g = 0;
  let b = 0;

  if (h < 60) {
    r = c; g = x; b = 0;
  } else if (h < 120) {
    r = x; g = c; b = 0;
  } else if (h < 180) {
    r = 0; g = c; b = x;
  } else if (h < 240) {
    r = 0; g = x; b = c;
  } else if (h < 300) {
    r = x; g = 0; b = c;
  } else {
    r = c; g = 0; b = x;
  }

  const toHex = (value: number) =>
    Math.round((value + m) * 255)
      .toString(16)
      .padStart(2, "0")
      .toUpperCase();

  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function AvatarBackgroundColorPanel({
  color,
  onChange,
}: {
  color: string;
  onChange: (hex: string) => void;
}) {
  const [hsv, setHsv] = useState(() => hexToHsv(color));
  const [hexInput, setHexInput] = useState(() => normalizeHex(color) ?? "#FFFFFF");
  const svAreaRef = useRef<HTMLDivElement>(null);
  const hueBarRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const normalized = normalizeHex(color);
    if (!normalized) return;
    setHexInput(normalized);
    setHsv((prev) => hexToHsv(normalized, prev.h));
  }, [color]);

  const updateSvFromClient = (clientX: number, clientY: number) => {
    if (!svAreaRef.current) return;
    const rect = svAreaRef.current.getBoundingClientRect();
    const s = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const v = Math.max(0, Math.min(1, 1 - (clientY - rect.top) / rect.height));
    const nextHsv = { h: hsv.h, s, v };
    setHsv(nextHsv);
    const nextHex = hsvToHex(nextHsv.h, nextHsv.s, nextHsv.v);
    setHexInput(nextHex);
    onChange(nextHex);
  };

  const updateHueFromClient = (clientX: number) => {
    if (!hueBarRef.current) return;
    const rect = hueBarRef.current.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const h = ratio * 360;
    const nextHsv = { h, s: hsv.s, v: hsv.v };
    setHsv(nextHsv);
    const nextHex = hsvToHex(nextHsv.h, nextHsv.s, nextHsv.v);
    setHexInput(nextHex);
    onChange(nextHex);
  };

  const handleSvPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    updateSvFromClient(event.clientX, event.clientY);
  };

  const handleSvPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
    updateSvFromClient(event.clientX, event.clientY);
  };

  const handleHuePointerDown = (event: PointerEvent<HTMLDivElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    updateHueFromClient(event.clientX);
  };

  const handleHuePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
    updateHueFromClient(event.clientX);
  };

  const pureHueHex = hsvToHex(hsv.h, 1, 1);
  const currentHex = normalizeHex(color) ?? hexInput;

  return (
    <div className="space-y-4">
      <p className="text-pretty text-xs text-on-surface-variant">
        Chọn màu nền cho avatar của bạn
      </p>

      <div
        ref={svAreaRef}
        onPointerDown={handleSvPointerDown}
        onPointerMove={handleSvPointerMove}
        className="relative h-44 w-full cursor-crosshair touch-none overflow-hidden rounded-xl border border-outline-variant/70 select-none"
        style={{ backgroundColor: pureHueHex }}
      >
        <div
          className="pointer-events-none absolute inset-0"
          style={{ background: "linear-gradient(to right, #ffffff, transparent)" }}
        />
        <div
          className="pointer-events-none absolute inset-0"
          style={{ background: "linear-gradient(to top, #000000, transparent)" }}
        />
        <span
          className="pointer-events-none absolute size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-sm ring-1 ring-black/25"
          style={{
            left: `${hsv.s * 100}%`,
            top: `${(1 - hsv.v) * 100}%`,
            backgroundColor: currentHex,
          }}
          aria-hidden="true"
        />
      </div>

      <div
        ref={hueBarRef}
        onPointerDown={handleHuePointerDown}
        onPointerMove={handleHuePointerMove}
        className="relative h-3.5 w-full cursor-pointer touch-none rounded-full select-none"
        style={{
          background:
            "linear-gradient(to right, #ff0000 0%, #ffff00 17%, #00ff00 33%, #00ffff 50%, #0000ff 67%, #ff00ff 83%, #ff0000 100%)",
        }}
      >
        <span
          className="pointer-events-none absolute top-1/2 size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-sm ring-1 ring-black/25"
          style={{
            left: `${(hsv.h / 360) * 100}%`,
            backgroundColor: pureHueHex,
          }}
          aria-hidden="true"
        />
      </div>

      <input
        type="text"
        aria-label="Mã màu nền HEX"
        value={hexInput}
        onChange={(e) => {
          const raw = e.target.value;
          setHexInput(raw);
          const parsed = normalizeHex(raw);
          if (parsed) {
            setHsv((prev) => hexToHsv(parsed, prev.h));
            onChange(parsed);
          }
        }}
        onBlur={() => {
          const parsed = normalizeHex(hexInput);
          setHexInput(parsed ?? currentHex);
        }}
        className={cn(
          "h-10 w-full rounded-xl border bg-surface-container-lowest px-3 font-mono text-sm text-on-surface focus:border-primary focus:outline-none",
          HEYGEN_THEME.border,
        )}
      />

      <div className="space-y-2">
        <p className="text-xs font-medium text-on-surface-variant">Màu gợi ý</p>
        <div className="flex flex-wrap items-center gap-2.5">
          {ELEVATED_BG_SWATCHES.map((swatch) => {
            const isSelected = currentHex.toUpperCase() === swatch.toUpperCase();
            return (
              <button
                key={swatch}
                type="button"
                aria-label={`Chọn màu nền ${swatch}`}
                aria-pressed={isSelected}
                onClick={() => onChange(swatch)}
                className={cn(
                  "size-7 cursor-pointer rounded-full border transition-transform duration-150 hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-surface",
                  isSelected ? "border-primary ring-2 ring-primary/40" : "border-outline-variant/80",
                )}
                style={{ backgroundColor: swatch }}
              />
            );
          })}
        </div>
      </div>
    </div>
  );
}

const VOICE_LANGUAGE_OPTIONS = [
  "Vietnamese",
  "English",
  "Chinese",
  "Japanese",
  "Korean",
] as const;

function EditVoiceSubPanel({
  voiceName,
  previewAudioUrl,
  initialTab = "settings",
  voiceSettings,
  onChange,
  onSwitchVoice,
  onPrependScriptKeyword,
  onOpenEditVoiceModal,
  onOpenDirectStyleModal,
  onOpenVoiceMirrorModal,
}: {
  voiceName: string;
  previewAudioUrl?: string;
  initialTab?: "settings" | "delivery";
  voiceSettings: HeyGenVoiceSettings;
  onChange: (next: HeyGenVoiceSettings) => void;
  onSwitchVoice: () => void;
  onPrependScriptKeyword: (tag: string) => void;
  onOpenEditVoiceModal: () => void;
  onOpenDirectStyleModal: () => void;
  onOpenVoiceMirrorModal: () => void;
}) {
  const [voiceTab, setVoiceTab] = useState<"settings" | "delivery">(initialTab);
  const [pendingSwitchMode, setPendingSwitchMode] = useState<"none" | "enhance" | "direct">("none");
  const [isPlayingSample, setIsPlayingSample] = useState(false);
  const [openMenu, setOpenMenu] = useState<"none" | "engine" | "model">("none");
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const menuContainerRef = useRef<HTMLDivElement>(null);
  const engineListId = useId();
  const modelListId = useId();
  const isHeyGenVoiceEngine = voiceSettings.engine === "heygen";

  useEffect(() => {
    setVoiceTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (isHeyGenVoiceEngine) {
      setPendingSwitchMode("none");
    }
  }, [isHeyGenVoiceEngine]);

  useEffect(() => {
    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (openMenu === "none") return;
    const handlePointerDown = (event: MouseEvent) => {
      if (menuContainerRef.current && !menuContainerRef.current.contains(event.target as Node)) {
        setOpenMenu("none");
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpenMenu("none");
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [openMenu]);

  const toggleSamplePlayback = () => {
    if (!previewAudioUrl) return;
    if (isPlayingSample && audioRef.current) {
      audioRef.current.pause();
      setIsPlayingSample(false);
      return;
    }
    if (!audioRef.current || audioRef.current.src !== previewAudioUrl) {
      audioRef.current = new Audio(previewAudioUrl);
      audioRef.current.onended = () => setIsPlayingSample(false);
    }
    audioRef.current.playbackRate = voiceSettings.speed;
    audioRef.current.volume = voiceSettings.volume / 100;
    setIsPlayingSample(true);
    void audioRef.current.play().catch(() => setIsPlayingSample(false));
  };

  const activeEngine = HEYGEN_VOICE_ENGINES.find((item) => item.id === voiceSettings.engine) ?? HEYGEN_VOICE_ENGINES[0];
  const availableModels = HEYGEN_VOICE_MODELS[voiceSettings.engine];
  const activeModel = availableModels.find((item) => item.id === voiceSettings.model) ?? availableModels[0];

  const handleEngineSelect = (engineId: HeyGenVoiceEngineId) => {
    const defaultModel = HEYGEN_VOICE_MODELS[engineId][0].id;
    onChange({
      ...voiceSettings,
      engine: engineId,
      model: defaultModel,
    });
    setOpenMenu("none");
  };

  return (
    <div className="space-y-4">
      <div className={cn("rounded-2xl border p-4 text-center", HEYGEN_THEME.border, HEYGEN_THEME.surface)}>
        <button
          type="button"
          aria-label={isPlayingSample ? "Tạm dừng nghe thử giọng" : "Nghe thử giọng"}
          disabled={!previewAudioUrl}
          onClick={toggleSamplePlayback}
          className="mx-auto flex size-10 cursor-pointer items-center justify-center rounded-full bg-surface-container text-on-surface transition-colors duration-150 hover:bg-primary/10 hover:text-primary disabled:cursor-not-allowed disabled:opacity-45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          {isPlayingSample ? (
            <Pause className="size-4 fill-current" aria-hidden="true" />
          ) : (
            <Play className="ml-0.5 size-4 fill-current" aria-hidden="true" />
          )}
        </button>

        <p className="mt-2.5 truncate text-sm font-semibold text-on-surface">{voiceName}</p>

        <div className="mt-3 flex items-center justify-center gap-2">
          <button
            type="button"
            onClick={onOpenEditVoiceModal}
            className={cn(
              "inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border bg-surface-container-lowest px-3 text-xs font-medium text-on-surface transition-colors duration-150 hover:border-primary/60 hover:bg-surface-container-low focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
              HEYGEN_THEME.border,
            )}
          >
            <Wand2 className="size-3.5" aria-hidden="true" />
            <span>Chỉnh sửa giọng</span>
          </button>
          <button
            type="button"
            onClick={onSwitchVoice}
            className={cn(
              "inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border bg-surface-container-lowest px-3 text-xs font-medium text-on-surface transition-colors duration-150 hover:border-primary/60 hover:bg-surface-container-low focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
              HEYGEN_THEME.border,
            )}
          >
            <ArrowLeftRight className="size-3.5" aria-hidden="true" />
            <span>Chuyển</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 rounded-full bg-surface-container-low p-1">
        <button
          type="button"
          aria-pressed={voiceTab === "settings"}
          onClick={() => setVoiceTab("settings")}
          className={cn(
            "cursor-pointer rounded-full py-1.5 text-xs transition-colors",
            voiceTab === "settings"
              ? "bg-surface-container-lowest font-semibold text-on-surface shadow-2xs"
              : "font-medium text-on-surface-variant hover:text-on-surface",
          )}
        >
          Cài đặt
        </button>
        <button
          type="button"
          aria-pressed={voiceTab === "delivery"}
          onClick={() => setVoiceTab("delivery")}
          className={cn(
            "cursor-pointer rounded-full py-1.5 text-xs transition-colors",
            voiceTab === "delivery"
              ? "bg-surface-container-lowest font-semibold text-on-surface shadow-2xs"
              : "font-medium text-on-surface-variant hover:text-on-surface",
          )}
        >
          Giao hàng
        </button>
      </div>

      {voiceTab === "delivery" ? (
        <div className="space-y-3">
          <p className="text-pretty text-xs text-on-surface-variant">
            Tinh chỉnh cách avatar truyền tải kịch bản
          </p>

          <div className="space-y-2.5">
            {pendingSwitchMode === "enhance" && !isHeyGenVoiceEngine ? (
              <div className="space-y-2.5 rounded-xl border border-primary bg-primary/8 p-3">
                <div className="flex items-start gap-2.5">
                  <Sparkles className="mt-0.5 size-4 shrink-0 text-on-surface" aria-hidden="true" />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-on-surface">Tăng cường giọng nói</p>
                    <p className="mt-1 text-pretty text-[11px] leading-relaxed text-on-surface-variant">
                      Yêu cầu công cụ giọng nói HeyGen Voice. Chuyển công cụ giọng nói có thể làm thay đổi âm thanh giọng của bạn
                    </p>
                  </div>
                </div>
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setPendingSwitchMode("none")}
                    className="cursor-pointer rounded-full px-3 py-1.5 text-xs font-medium text-on-surface-variant transition-colors hover:bg-surface-container-low hover:text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  >
                    Hủy
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onChange({
                        ...voiceSettings,
                        engine: "heygen",
                        model: HEYGEN_VOICE_MODELS.heygen[0].id,
                        deliveryMode: "enhance",
                      });
                      setPendingSwitchMode("none");
                    }}
                    className="cursor-pointer rounded-full bg-on-surface px-3 py-1.5 text-xs font-medium text-surface transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  >
                    Chuyển sang HeyGen Voice
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                aria-pressed={isHeyGenVoiceEngine && voiceSettings.deliveryMode === "enhance"}
                onClick={() => {
                  if (!isHeyGenVoiceEngine) {
                    setPendingSwitchMode("enhance");
                    return;
                  }
                  onChange({
                    ...voiceSettings,
                    deliveryMode: voiceSettings.deliveryMode === "enhance" ? "none" : "enhance",
                  });
                }}
                className={cn(
                  "flex w-full cursor-pointer items-start gap-2.5 rounded-xl border p-3 text-left transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                  isHeyGenVoiceEngine && voiceSettings.deliveryMode === "enhance"
                    ? "border-primary bg-primary/8"
                    : `${HEYGEN_THEME.border} bg-surface-container-lowest hover:bg-surface-container-low`,
                )}
              >
                <Sparkles className="mt-0.5 size-4 shrink-0 text-on-surface" aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-on-surface">Tăng cường giọng nói</p>
                  <p className="mt-0.5 text-pretty text-[11px] leading-relaxed text-on-surface-variant">
                    Tự động thêm thẻ để kiểm soát cảm xúc, nhịp độ và hiệu ứng âm thanh
                  </p>
                </div>
                {isHeyGenVoiceEngine && voiceSettings.deliveryMode === "enhance" ? (
                  <Check className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
                ) : null}
              </button>
            )}

            {isHeyGenVoiceEngine && voiceSettings.deliveryMode === "enhance" ? (
              <div className={cn("space-y-2 rounded-xl border bg-surface-container-low/50 p-3", HEYGEN_THEME.border)}>
                <p className="text-[11px] font-medium text-on-surface-variant">
                  Chèn nhanh từ khóa vào đầu lời thoại
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {HEYGEN_VOICE_ENHANCE_KEYWORDS.map((kw) => (
                    <button
                      key={kw.tag}
                      type="button"
                      onClick={() => onPrependScriptKeyword(kw.tag)}
                      className={cn(
                        "cursor-pointer rounded-lg border bg-surface-container-lowest px-2 py-1 text-[11px] font-medium text-on-surface transition-colors hover:border-primary hover:bg-primary/10 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                        HEYGEN_THEME.border,
                      )}
                      title={`Chèn ${kw.tag} vào đầu lời thoại`}
                    >
                      {kw.tag} · {kw.label}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}

            {pendingSwitchMode === "direct" && !isHeyGenVoiceEngine ? (
              <div className="space-y-2.5 rounded-xl border border-primary bg-primary/8 p-3">
                <div className="flex items-start gap-2.5">
                  <Megaphone className="mt-0.5 size-4 shrink-0 text-on-surface" aria-hidden="true" />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-on-surface">Giọng trực tiếp</p>
                    <p className="mt-1 text-pretty text-[11px] leading-relaxed text-on-surface-variant">
                      Yêu cầu công cụ giọng nói HeyGen Voice. Chuyển công cụ giọng nói có thể làm thay đổi âm thanh giọng của bạn
                    </p>
                  </div>
                </div>
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setPendingSwitchMode("none")}
                    className="cursor-pointer rounded-full px-3 py-1.5 text-xs font-medium text-on-surface-variant transition-colors hover:bg-surface-container-low hover:text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  >
                    Hủy
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onChange({
                        ...voiceSettings,
                        engine: "heygen",
                        model: HEYGEN_VOICE_MODELS.heygen[0].id,
                        deliveryMode: "direct",
                      });
                      setPendingSwitchMode("none");
                      onOpenDirectStyleModal();
                    }}
                    className="cursor-pointer rounded-full bg-on-surface px-3 py-1.5 text-xs font-medium text-surface transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  >
                    Chuyển sang HeyGen Voice
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                aria-pressed={isHeyGenVoiceEngine && voiceSettings.deliveryMode === "direct"}
                onClick={() => {
                  if (!isHeyGenVoiceEngine) {
                    setPendingSwitchMode("direct");
                    return;
                  }
                  onChange({ ...voiceSettings, deliveryMode: "direct" });
                  onOpenDirectStyleModal();
                }}
                className={cn(
                  "flex w-full cursor-pointer items-start gap-2.5 rounded-xl border p-3 text-left transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                  isHeyGenVoiceEngine && voiceSettings.deliveryMode === "direct"
                    ? "border-primary bg-primary/8"
                    : `${HEYGEN_THEME.border} bg-surface-container-lowest hover:bg-surface-container-low`,
                )}
              >
                <Megaphone className="mt-0.5 size-4 shrink-0 text-on-surface" aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-on-surface">Giọng trực tiếp</p>
                  <p className="mt-0.5 text-pretty text-[11px] leading-relaxed text-on-surface-variant">
                    Mô tả cảm xúc và phong cách bạn muốn, chúng tôi sẽ điều hướng giọng đọc cho phù hợp
                  </p>
                </div>
                {isHeyGenVoiceEngine && voiceSettings.deliveryMode === "direct" ? (
                  <Check className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
                ) : null}
              </button>
            )}

            <button
              type="button"
              aria-pressed={voiceSettings.deliveryMode === "mirror"}
              onClick={() => {
                setPendingSwitchMode("none");
                onChange({ ...voiceSettings, deliveryMode: "mirror" });
                onOpenVoiceMirrorModal();
              }}
              className={cn(
                "flex w-full cursor-pointer items-start gap-2.5 rounded-xl border p-3 text-left transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                voiceSettings.deliveryMode === "mirror"
                  ? "border-primary bg-primary/8"
                  : `${HEYGEN_THEME.border} bg-surface-container-lowest hover:bg-surface-container-low`,
              )}
            >
              <ArrowLeftRight className="mt-0.5 size-4 shrink-0 text-on-surface" aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold text-on-surface">Phản chiếu giọng nói</p>
                <p className="mt-0.5 text-pretty text-[11px] leading-relaxed text-on-surface-variant">
                  Ghi âm bản thân, chúng tôi sẽ khớp cách thể hiện của bạn với giọng đã chọn
                </p>
              </div>
              {voiceSettings.deliveryMode === "mirror" ? (
                <Check className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
              ) : null}
            </button>
          </div>
        </div>
      ) : (
        <>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="heygen-voice-speed" className="font-medium text-on-surface-variant">Tốc độ</label>
                <span className="tabular-nums text-on-surface">{voiceSettings.speed.toFixed(2)}x</span>
              </div>
              <input
                id="heygen-voice-speed"
                type="range"
                min="0.5"
                max="1.5"
                step="0.05"
                value={voiceSettings.speed}
                onChange={(e) => onChange({ ...voiceSettings, speed: parseFloat(e.target.value) })}
                className="h-1.5 w-full cursor-pointer appearance-none rounded-lg bg-outline-variant accent-primary"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="heygen-voice-volume" className="font-medium text-on-surface-variant">Âm lượng</label>
                <span className="tabular-nums text-on-surface">{voiceSettings.volume}%</span>
              </div>
              <input
                id="heygen-voice-volume"
                type="range"
                min="0"
                max="100"
                step="1"
                value={voiceSettings.volume}
                onChange={(e) => onChange({ ...voiceSettings, volume: parseInt(e.target.value, 10) })}
                className="h-1.5 w-full cursor-pointer appearance-none rounded-lg bg-outline-variant accent-primary"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div className="space-y-1">
              <span className="block text-xs font-medium text-on-surface-variant">
                Ngôn ngữ
              </span>
              <HeyGenCustomSelect
                ariaLabel="Ngôn ngữ"
                value={voiceSettings.language}
                onChange={(val) => onChange({ ...voiceSettings, language: val })}
                options={VOICE_LANGUAGE_OPTIONS.map((lang) => ({ value: lang, label: lang }))}
              />
            </div>

            <div className="space-y-1">
              <span className="block text-xs font-medium text-on-surface-variant">
                Giọng nói
              </span>
              <HeyGenCustomSelect
                ariaLabel="Giọng nói"
                value={voiceSettings.accent}
                onChange={(val) => onChange({ ...voiceSettings, accent: val })}
                options={[{ value: "original", label: "Giọng gốc" }]}
              />
            </div>
          </div>

          <div
            ref={menuContainerRef}
            className={cn("space-y-3 rounded-2xl border p-3", HEYGEN_THEME.border, HEYGEN_THEME.surfaceMuted)}
          >
            {voiceSettings.engine === "heygen" ? (
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-on-surface-variant">Mức tương đồng</p>
                <input
                  type="range"
                  aria-label="Mức tương đồng giọng nói"
                  min="0"
                  max="3"
                  step="1"
                  value={voiceSettings.similarity}
                  onChange={(e) => onChange({ ...voiceSettings, similarity: parseInt(e.target.value, 10) })}
                  className="h-1.5 w-full cursor-pointer appearance-none rounded-lg bg-outline-variant accent-primary"
                />
                <div className="flex items-center justify-between text-[11px] text-on-surface-variant">
                  <span>Tự nhiên hơn</span>
                  <span>Gần với bản gốc hơn</span>
                </div>
              </div>
            ) : null}
          </div>
        </>
      )
      }
    </div >
  );
}

export function HeyGenCustomSelect({
  ariaLabel,
  value,
  onChange,
  options,
  pill = false,
  placement = "bottom",
  className,
  menuClassName,
}: {
  ariaLabel: string;
  value: string;
  onChange: (value: string) => void;
  options: ReadonlyArray<{ value: string; label: string }>;
  pill?: boolean;
  placement?: "bottom" | "top";
  className?: string;
  menuClassName?: string;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const listId = useId();

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  const activeOption = options.find((opt) => opt.value === value) ?? options[0];

  return (
    <div ref={rootRef} className={cn("relative", className)}>
      <button
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen((prev) => !prev)}
        className={cn(
          "flex w-full cursor-pointer items-center justify-between gap-2 border bg-surface-container-lowest px-3 text-left text-xs font-medium text-on-surface transition-colors duration-150 focus-visible:outline-none",
          pill ? "h-8 rounded-full" : "h-9 rounded-xl",
          open ? "border-[#00A3C4] ring-1 ring-[#00A3C4]/25" : "border-outline-variant/80 hover:border-[#00A3C4]/60",
        )}
      >
        <span className="truncate">{activeOption?.label ?? value}</span>
        {open ? (
          <ChevronUp className="size-3.5 shrink-0 text-on-surface-variant" aria-hidden="true" />
        ) : (
          <ChevronDown className="size-3.5 shrink-0 text-on-surface-variant" aria-hidden="true" />
        )}
      </button>

      {open ? (
        <div
          id={listId}
          role="listbox"
          aria-label={ariaLabel}
          className={cn(
            "absolute z-50 max-h-52 space-y-0.5 overflow-y-auto rounded-2xl border border-outline-variant/75 bg-surface-container-lowest p-1.5 shadow-[0_12px_32px_-8px_rgba(15,23,42,0.18)]",
            placement === "top" ? "bottom-full mb-1.5" : "top-full mt-1.5",
            menuClassName ?? "inset-x-0",
          )}
        >
          {options.map((opt) => {
            const selected = opt.value === value;
            return (
              <button
                key={opt.value}
                type="button"
                role="option"
                aria-selected={selected}
                onClick={() => {
                  onChange(opt.value);
                  setOpen(false);
                }}
                className={cn(
                  "flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-xs transition-colors",
                  selected
                    ? "bg-[#EBF8FB] font-semibold text-on-surface"
                    : "font-normal text-on-surface hover:bg-surface-container-low",
                )}
              >
                <span className="truncate">{opt.label}</span>
                {selected ? <Check className="size-3.5 shrink-0 text-[#00A3C4]" aria-hidden="true" /> : null}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

function ElevenLabsMarkIcon() {
  return (
    <svg viewBox="0 0 16 16" className="size-4 shrink-0 text-on-surface" fill="currentColor" aria-hidden="true">
      <rect x="4" y="2.5" width="2.5" height="11" rx="0.75" />
      <rect x="9.5" y="2.5" width="2.5" height="11" rx="0.75" />
    </svg>
  );
}
