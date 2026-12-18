/* eslint-disable @typescript-eslint/no-unused-vars */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { CSSProperties, DragEvent, PointerEvent } from "react";
import { ChevronDown, ChevronUp, LoaderCircle, Maximize2, Minus, Pause, Play, Plus, Volume2, VolumeX } from "lucide-react";
import { cn } from "../../../../student-management/lib/utils";
import { getHeyGenCaptionStyleById, HEYGEN_THEME, isHeyGenLipSyncModel, type HeyGenVoiceSettings } from "./heygenTheme";
import { HeyGenLegacyScriptInput } from "./HeyGenLegacyScriptInput";
import { HeyGenCustomSelect } from "./HeyGenOptionsDrawer";

interface HeyGenVideoPreviewProps {
  selectedAvatar?: any;
  script: string;
  onScriptChange?: (val: string) => void;
  selectedAvatarModel?: string;
  usePersonalVoiceMode?: boolean;
  enableCaption: boolean;
  setEnableCaption: (value: boolean) => void;
  captionPreset?: string;
  captionFontFamily?: string;
  captionFontSize?: number;
  captionPrimaryColor?: string;
  captionSecondaryColor?: string;
  captionPosition?: "top" | "middle" | "bottom";
  captionOffset: { x: number; y: number };
  setCaptionOffset: (value: { x: number; y: number }) => void;
  avatarLayout: "original" | "circle";
  avatarBackground: "customize" | "remove" | "color";
  backgroundColor: string;
  backgroundAssetUrl?: string;
  cutoutAvatarImage?: string;
  isRemovingAvatarBg?: boolean;
  previewVideoUrl?: string;
  aspectRatio?: "16:9" | "9:16" | "1:1";
  voiceSettings?: HeyGenVoiceSettings;
  onOpenVoiceDelivery?: () => void;
  onPrependScriptKeyword?: (tag: string) => void;
}

const MOCK_DURATION = 15;
const CAPTION_MAX_WORDS = 5;
const CAPTION_BREAK_PATTERN = /[,.!?;:]\s+/;

function isRenderableVideoUrl(url?: string | null) {
  const value = String(url || "").trim();
  return (
    value.startsWith("http://") ||
    value.startsWith("https://") ||
    value.startsWith("blob:") ||
    value.startsWith("data:video/")
  );
}

export function HeyGenVideoPreview({
  selectedAvatar,
  script,
  onScriptChange,
  selectedAvatarModel,
  usePersonalVoiceMode = false,
  enableCaption,
  setEnableCaption,
  captionPreset = "brand",
  captionFontFamily = "Georgia, serif",
  captionFontSize = 28,
  captionPrimaryColor = "#9bff4f",
  captionSecondaryColor = "#ffffff",
  captionPosition = "bottom",
  captionOffset,
  setCaptionOffset,
  avatarLayout,
  avatarBackground,
  backgroundColor,
  backgroundAssetUrl = "",
  cutoutAvatarImage,
  isRemovingAvatarBg = false,
  previewVideoUrl,
  aspectRatio = "16:9",
  voiceSettings,
  onOpenVoiceDelivery,
  onPrependScriptKeyword,
}: HeyGenVideoPreviewProps) {
  const [isPlaying, setIsPlaying] = useState(false);
  const renderablePreviewVideoUrl = isRenderableVideoUrl(previewVideoUrl) ? previewVideoUrl : "";
  const [currentTime, setCurrentTime] = useState(0);
  const [playbackSpeed, setPlaybackSpeed] = useState(1);
  const [volume, setVolume] = useState(80);
  const [isMuted, setIsMuted] = useState(false);
  const [zoomPercent, setZoomPercent] = useState(100);
  const [isTimelineCollapsed, setIsTimelineCollapsed] = useState(false);
  const timelineStripId = useId();
  const videoRef = useRef<HTMLVideoElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const dragStateRef = useRef<{ pointerId: number; startX: number; startY: number; startOffsetX: number; startOffsetY: number } | null>(null);

  const rawAvatarImage = selectedAvatar?.previewImage;
  const avatarImage =
    (Boolean(backgroundAssetUrl) || avatarBackground === "remove" || avatarBackground === "color") && cutoutAvatarImage
      ? cutoutAvatarImage
      : rawAvatarImage;
  const avatarName = selectedAvatar?.name || "Avatar preview";
  const mediaFitClass = avatarLayout === "circle" ? "object-cover" : "object-contain";

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !previewVideoUrl) return;
    video.volume = isMuted ? 0 : volume / 100;
    video.playbackRate = playbackSpeed;
  }, [previewVideoUrl, volume, isMuted, playbackSpeed]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !previewVideoUrl) return;
    const handleTimeUpdate = () => setCurrentTime(video.currentTime);
    video.addEventListener("timeupdate", handleTimeUpdate);
    return () => video.removeEventListener("timeupdate", handleTimeUpdate);
  }, [previewVideoUrl]);

  useEffect(() => {
    if (previewVideoUrl || !isPlaying) return;
    const interval = window.setInterval(() => {
      setCurrentTime((prev) => {
        const next = prev + 0.1 * playbackSpeed;
        if (next >= MOCK_DURATION) {
          setIsPlaying(false);
          return 0;
        }
        return next;
      });
    }, 100);
    return () => window.clearInterval(interval);
  }, [isPlaying, playbackSpeed, previewVideoUrl]);

  const sentences = useMemo(() => {
    if (!script.trim()) return [];

    return script
      .split(CAPTION_BREAK_PATTERN)
      .flatMap((segment) => {
        const words = segment.trim().split(/\s+/).filter(Boolean);
        if (!words.length) return [];

        const chunks: string[] = [];
        for (let index = 0; index < words.length; index += CAPTION_MAX_WORDS) {
          chunks.push(words.slice(index, index + CAPTION_MAX_WORDS).join(" "));
        }
        return chunks;
      })
      .filter(Boolean);
  }, [script]);

  const currentCaption = useMemo(() => {
    if (!enableCaption || sentences.length === 0) return "";
    const activeIndex = Math.min(sentences.length - 1, Math.floor((currentTime / MOCK_DURATION) * sentences.length));
    return sentences[activeIndex];
  }, [currentTime, enableCaption, sentences]);

  const backgroundClass = avatarBackground === "color" ? "" : "bg-surface-container-lowest";
  function togglePlayback() {
    setIsPlaying((prev) => !prev);
    const video = videoRef.current;
    if (!video || !previewVideoUrl) return;
    if (isPlaying) {
      video.pause();
      return;
    }
    void video.play().catch((error) => console.error("Video playback failed", error));
  }

  function formatTime(time: number) {
    const mins = Math.floor(time / 60);
    const secs = Math.floor(time % 60);
    return `${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`;
  }

  function renderCaption(captionText: string) {
    const def = getHeyGenCaptionStyleById(captionPreset);
    const primary = captionPrimaryColor || def.primaryColor;
    const secondary = captionSecondaryColor || def.secondaryColor;
    const displayText = def.uppercase ? captionText.toUpperCase() : captionText;
    const words = displayText.split(/\s+/).filter(Boolean);
    const hasAccent = secondary.toLowerCase() !== primary.toLowerCase() && words.length >= 2;
    const isBox = def.borderStyle === 3 && def.backgroundOpacity > 0;
    const outlinePx = Math.max(1, Math.min(3, def.outlineWidth));
    const outlineShadow = isBox
      ? "0 2px 10px rgba(0,0,0,0.16)"
      : `-${outlinePx}px -${outlinePx}px 0 ${def.outlineColor}, ${outlinePx}px -${outlinePx}px 0 ${def.outlineColor}, -${outlinePx}px ${outlinePx}px 0 ${def.outlineColor}, ${outlinePx}px ${outlinePx}px 0 ${def.outlineColor}, 0 3px 12px rgba(0,0,0,0.32)`;

    const baseStyle: CSSProperties = {
      fontFamily: captionFontFamily || def.fontFamily,
      fontSize: `${captionFontSize}px`,
      lineHeight: 1.2,
      fontWeight: def.bold ? 800 : 500,
      fontStyle: def.italic ? "italic" : "normal",
      color: primary,
      backgroundColor: isBox ? def.backgroundColor : undefined,
      padding: isBox ? "8px 16px" : "2px 6px",
      borderRadius: isBox ? (def.id === "chat-pill" ? "9999px" : "8px") : undefined,
      textShadow: outlineShadow,
      display: "inline-block",
    };

    if (hasAccent) {
      return (
        <span style={baseStyle}>
          <span style={{ color: primary }}>{words.slice(0, -1).join(" ")}</span>{" "}
          <span style={{ color: secondary }}>{words[words.length - 1]}</span>
        </span>
      );
    }
    return <span style={baseStyle}>{displayText}</span>;
  }

  function handleCaptionPointerDown(event: PointerEvent<HTMLDivElement>) {
    if (!stageRef.current) return;
    dragStateRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      startOffsetX: captionOffset.x,
      startOffsetY: captionOffset.y,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function handleCaptionPointerMove(event: PointerEvent<HTMLDivElement>) {
    if (!stageRef.current || !dragStateRef.current || dragStateRef.current.pointerId !== event.pointerId) return;
    const rect = stageRef.current.getBoundingClientRect();
    const deltaXPercent = ((event.clientX - dragStateRef.current.startX) / rect.width) * 100;
    const deltaYPercent = ((event.clientY - dragStateRef.current.startY) / rect.height) * 100;
    setCaptionOffset({
      x: Math.max(12, Math.min(88, dragStateRef.current.startOffsetX + deltaXPercent)),
      y: Math.max(10, Math.min(92, dragStateRef.current.startOffsetY + deltaYPercent)),
    });
  }

  function handleCaptionPointerUp(event: PointerEvent<HTMLDivElement>) {
    if (dragStateRef.current?.pointerId === event.pointerId) {
      dragStateRef.current = null;
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }

  function handlePreviewDragOver(event: DragEvent<HTMLDivElement>) {
    if (event.dataTransfer.types.includes("application/x-heygen-caption")) {
      event.preventDefault();
      event.dataTransfer.dropEffect = "move";
    }
  }

  function handlePreviewDrop(event: DragEvent<HTMLDivElement>) {
    if (!stageRef.current || !event.dataTransfer.types.includes("application/x-heygen-caption")) return;
    event.preventDefault();
    const rect = stageRef.current.getBoundingClientRect();
    const x = ((event.clientX - rect.left) / rect.width) * 100;
    const y = ((event.clientY - rect.top) / rect.height) * 100;
    setEnableCaption(true);
    setCaptionOffset({
      x: Math.max(12, Math.min(88, x)),
      y: Math.max(10, Math.min(92, y)),
    });
  }

  const stageSizeClass =
    aspectRatio === "9:16"
      ? "aspect-[9/16] h-full max-w-full"
      : aspectRatio === "1:1"
        ? "aspect-square h-full max-w-full"
        : "aspect-video max-h-full w-full max-w-full";

  const showScriptPanel = isHeyGenLipSyncModel(selectedAvatarModel) || usePersonalVoiceMode;

  const scriptInputTitle = "Kịch bản";

  const scriptInputPlaceholder = usePersonalVoiceMode
    ? "Nhập nội dung văn bản để người dẫn đọc trực tiếp..."
    : "Nhập nội dung văn bản để người dẫn phát biểu...";

  const zoomScale = zoomPercent / 100;
  const adjustZoom = (delta: number) => {
    setZoomPercent((prev) => Math.max(40, Math.min(150, prev + delta)));
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 lg:flex-row">
      {showScriptPanel ? (
        <HeyGenLegacyScriptInput
          value={script}
          onChange={onScriptChange || (() => {})}
          title={scriptInputTitle}
          placeholder={scriptInputPlaceholder}
          avatarImage={avatarImage}
          avatarName={avatarName}
          voiceSettings={voiceSettings}
          onOpenDelivery={onOpenVoiceDelivery}
          onPrependKeyword={onPrependScriptKeyword}
        />
      ) : null}

      <div className="order-1 flex min-h-0 min-w-0 flex-1 flex-col gap-3 lg:order-2">
        <div className="relative flex min-h-72 flex-1 items-center justify-center overflow-hidden rounded-2xl bg-[#F4F5F7] p-3 sm:p-5">
          <div
            ref={stageRef}
            onDragOver={handlePreviewDragOver}
            onDrop={handlePreviewDrop}
            style={{ transform: zoomScale !== 1 ? `scale(${zoomScale})` : undefined }}
            className={cn(
              "relative overflow-hidden rounded-lg border border-outline-variant shadow-xs transition-transform duration-150 motion-reduce:transition-none",
              stageSizeClass,
              renderablePreviewVideoUrl ? "bg-black" : "bg-surface-container-lowest",
            )}
          >
            {renderablePreviewVideoUrl ? (
              <video
                ref={videoRef}
                src={renderablePreviewVideoUrl}
                className={cn("size-full bg-transparent", mediaFitClass)}
                style={{ objectPosition: "center top" }}
                onClick={togglePlayback}
                playsInline
                crossOrigin="anonymous"
              />
            ) : (
              <div
                className={cn("absolute inset-0 flex items-center justify-center transition-colors duration-150", backgroundClass)}
                style={{
                  backgroundColor: avatarBackground === "color" ? backgroundColor : undefined,
                  backgroundImage: backgroundAssetUrl ? `url("${backgroundAssetUrl}")` : undefined,
                  backgroundPosition: "center",
                  backgroundSize: "cover",
                }}
              >
                {avatarImage ? (
                  <div
                    className={cn(
                      "relative overflow-hidden",
                      avatarLayout === "circle" ? "size-40 rounded-full border-2 border-primary/60 shadow-sm" : "size-full",
                    )}
                  >
                    <img
                      src={avatarImage}
                      alt={avatarName}
                      loading="eager"
                      decoding="async"
                      className={cn(
                        "size-full bg-transparent transition-opacity duration-150",
                        mediaFitClass,
                        isRemovingAvatarBg && "opacity-45",
                      )}
                      style={{ objectPosition: "center top" }}
                    />
                    {isRemovingAvatarBg ? (
                      <div
                        role="status"
                        aria-label="Đang xóa nền avatar"
                        className="absolute inset-0 flex items-center justify-center bg-surface-container-lowest/40"
                      >
                        <LoaderCircle className="size-6 animate-spin text-primary motion-reduce:animate-none" aria-hidden="true" />
                      </div>
                    ) : null}
                  </div>
                ) : (
                  <div className="rounded-lg border border-outline-variant/70 bg-surface-container-low/90 px-3 py-1.5 text-sm font-medium text-on-surface-variant shadow-xs">
                    Chọn avatar để xem trước
                  </div>
                )}
              </div>
            )}

            {enableCaption && currentCaption ? (
              <div
                role="button"
                tabIndex={0}
                aria-label="Kéo thả vị trí phụ đề"
                onPointerDown={handleCaptionPointerDown}
                onPointerMove={handleCaptionPointerMove}
                onPointerUp={handleCaptionPointerUp}
                onPointerCancel={handleCaptionPointerUp}
                className="absolute z-20 w-[82%] -translate-x-1/2 -translate-y-1/2 cursor-grab touch-none text-center active:cursor-grabbing"
                style={{ left: `${captionOffset.x}%`, top: `${captionOffset.y}%` }}
                title="Kéo thả phụ đề"
              >
                <div className="rounded-lg border border-primary/50 bg-black/30 px-3 py-2 backdrop-blur-[1px]">
                  {renderCaption(currentCaption)}
                </div>
              </div>
            ) : null}
          </div>

          <div
            role="group"
            aria-label="Thu phóng khung xem trước"
            className="absolute right-3 bottom-3 z-10 flex items-center gap-1 rounded-full border border-outline-variant/70 bg-surface-container-lowest/95 px-2 py-1 shadow-xs"
          >
            <button
              type="button"
              aria-label="Thu nhỏ khung xem trước"
              onClick={() => adjustZoom(-10)}
              disabled={zoomPercent <= 40}
              className="flex size-6 cursor-pointer items-center justify-center rounded-full text-on-surface-variant transition-colors duration-150 hover:bg-surface-container-low hover:text-on-surface disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <Minus className="size-3.5" aria-hidden="true" />
            </button>
            <span className="min-w-9 text-center text-xs font-medium tabular-nums text-on-surface">
              {zoomPercent}%
            </span>
            <button
              type="button"
              aria-label="Phóng to khung xem trước"
              onClick={() => adjustZoom(10)}
              disabled={zoomPercent >= 150}
              className="flex size-6 cursor-pointer items-center justify-center rounded-full text-on-surface-variant transition-colors duration-150 hover:bg-surface-container-low hover:text-on-surface disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <Plus className="size-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label="Đặt lại tỷ lệ xem trước 100%"
              onClick={() => setZoomPercent(100)}
              disabled={zoomPercent === 100}
              className="flex size-6 cursor-pointer items-center justify-center rounded-full text-on-surface-variant transition-colors duration-150 hover:bg-surface-container-low hover:text-on-surface disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <Maximize2 className="size-3" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className={cn("shrink-0 overflow-hidden", HEYGEN_THEME.card)}>
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5">
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                aria-label={isPlaying ? "Tạm dừng" : "Phát xem trước"}
                onClick={togglePlayback}
                className="flex size-8 cursor-pointer items-center justify-center rounded-full text-on-surface transition-colors duration-150 hover:bg-surface-container-low focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
              >
                {isPlaying ? (
                  <Pause className="size-4 fill-current" aria-hidden="true" />
                ) : (
                  <Play className="ml-0.5 size-4 fill-current" aria-hidden="true" />
                )}
              </button>

              <span className="font-sans text-xs tabular-nums">
                <span className="font-semibold text-on-surface">{formatTime(currentTime)}</span>
                <span className="text-on-surface-variant"> / {formatTime(MOCK_DURATION)}</span>
              </span>

              <HeyGenCustomSelect
                ariaLabel="Tốc độ phát"
                value={String(playbackSpeed)}
                onChange={(next) => setPlaybackSpeed(parseFloat(next))}
                pill
                placement="top"
                className="w-[70px]"
                menuClassName="w-24"
                options={[
                  { value: "1", label: "1x" },
                  { value: "1.25", label: "1.25x" },
                  { value: "1.5", label: "1.5x" },
                  { value: "2", label: "2x" },
                ]}
              />

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  aria-label={isMuted || volume === 0 ? "Bật âm thanh" : "Tắt âm thanh"}
                  onClick={() => setIsMuted((prev) => !prev)}
                  className="flex size-7 cursor-pointer items-center justify-center rounded-full border border-outline-variant/70 text-on-surface-variant transition-colors duration-150 hover:bg-surface-container-low hover:text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  {isMuted || volume === 0 ? (
                    <VolumeX className="size-3.5" aria-hidden="true" />
                  ) : (
                    <Volume2 className="size-3.5" aria-hidden="true" />
                  )}
                </button>
                <input
                  type="range"
                  aria-label="Âm lượng xem trước"
                  min="0"
                  max="100"
                  value={isMuted ? 0 : volume}
                  onChange={(e) => {
                    const next = parseInt(e.target.value, 10);
                    setVolume(next);
                    if (next > 0 && isMuted) setIsMuted(false);
                  }}
                  className="h-1 w-14 cursor-pointer appearance-none rounded-lg bg-outline-variant accent-primary"
                />
              </div>
            </div>

            <button
              type="button"
              aria-label={isTimelineCollapsed ? "Mở rộng thanh phân cảnh" : "Thu gọn thanh phân cảnh"}
              aria-expanded={!isTimelineCollapsed}
              aria-controls={timelineStripId}
              onClick={() => setIsTimelineCollapsed((prev) => !prev)}
              className="flex size-7 cursor-pointer items-center justify-center rounded-full text-on-surface-variant transition-colors duration-150 hover:bg-surface-container-low hover:text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              {isTimelineCollapsed ? (
                <ChevronUp className="size-4" aria-hidden="true" />
              ) : (
                <ChevronDown className="size-4" aria-hidden="true" />
              )}
            </button>
          </div>

          {!isTimelineCollapsed ? (
            <div id={timelineStripId} className={cn("border-t px-4 py-3", HEYGEN_THEME.border)}>
              <div className="flex items-center gap-2.5 overflow-x-auto py-0.5">
                <div className="relative flex items-center pl-2">
                  <div className="pointer-events-none absolute top-0 bottom-0 left-0 flex flex-col items-center" aria-hidden="true">
                    <span className="size-2 rounded-full bg-on-surface" />
                    <span className="w-0.5 flex-1 bg-on-surface" />
                  </div>

                  <div
                    className={cn(
                      "relative flex h-18 w-32 shrink-0 overflow-hidden rounded-xl border-2 border-on-surface shadow-2xs",
                      HEYGEN_THEME.surface,
                    )}
                  >
                    {avatarImage ? (
                      <img
                        src={avatarImage}
                        alt="Ảnh phân cảnh 1"
                        loading="lazy"
                        decoding="async"
                        className="size-full bg-surface-container-lowest object-contain"
                        style={{ objectPosition: "center top" }}
                      />
                    ) : (
                      <div className="flex size-full items-center justify-center bg-surface-container-lowest px-2 text-center text-[11px] text-on-surface-variant">
                        Chưa chọn avatar
                      </div>
                    )}
                    <span className="absolute bottom-1 left-1 rounded bg-surface-container-lowest/90 px-1 py-0.5 text-[10px] font-semibold tabular-nums text-on-surface shadow-2xs">
                      1
                    </span>
                    {!script.trim() ? (
                      <span className="absolute inset-x-1 bottom-1 ml-4 truncate rounded-full bg-[#FEE2E2]/95 px-1.5 py-0.5 text-center text-[9.5px] font-medium text-[#DC2626] shadow-2xs">
                        Không có kịch bản
                      </span>
                    ) : (
                      <span className="absolute right-1.5 bottom-1.5 rounded bg-surface-container-lowest/90 px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-on-surface shadow-2xs">
                        {MOCK_DURATION}.0s
                      </span>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  disabled
                  aria-label="Thêm cảnh"
                  className={cn(
                    "flex h-18 w-14 shrink-0 cursor-not-allowed items-center justify-center rounded-xl border bg-surface-container-low/80 text-on-surface-variant opacity-45",
                    HEYGEN_THEME.border,
                  )}
                >
                  <Plus className="size-5" aria-hidden="true" />
                </button>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
