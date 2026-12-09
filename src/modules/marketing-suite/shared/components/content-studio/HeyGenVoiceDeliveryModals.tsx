import { useEffect, useRef, useState } from "react";
import { AudioLines, Check, ChevronDown, ChevronUp, LoaderCircle, Mic, Pause, Play, Square, Upload, X } from "lucide-react";
import { cn } from "../../../../student-management/lib/utils";
import { heygenApi } from "../../api/heygen";
import {
  ELEVENLABS_STABILITY_OPTIONS,
  HEYGEN_THEME,
  HEYGEN_VOICE_DELIVERY_PRESETS,
  HEYGEN_VOICE_ENGINES,
  HEYGEN_VOICE_MODELS,
  type ElevenLabsStabilityPreset,
  type HeyGenVoiceEngineId,
  type HeyGenVoiceSettings,
} from "./heygenTheme";

interface DirectVoiceStyleModalProps {
  isOpen: boolean;
  voiceName: string;
  selectedPreset: string;
  applyToAllScenes: boolean;
  onClose: () => void;
  onApply: (payload: { presetId: string; prompt: string; applyToAllScenes: boolean }) => void;
}

export function DirectVoiceStyleModal({
  isOpen,
  voiceName,
  selectedPreset,
  applyToAllScenes,
  onClose,
  onApply,
}: DirectVoiceStyleModalProps) {
  const [draftPresetId, setDraftPresetId] = useState(selectedPreset || "default");
  const [draftApplyAll, setDraftApplyAll] = useState(applyToAllScenes);

  useEffect(() => {
    if (!isOpen) return;
    setDraftPresetId(selectedPreset || "default");
    setDraftApplyAll(applyToAllScenes);
  }, [isOpen, selectedPreset, applyToAllScenes]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const activePreset =
    HEYGEN_VOICE_DELIVERY_PRESETS.find((item) => item.id === draftPresetId) ??
    HEYGEN_VOICE_DELIVERY_PRESETS[0];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="direct-voice-style-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className={cn(
          "w-full max-w-lg rounded-2xl border bg-surface-container-lowest p-5 shadow-xl",
          HEYGEN_THEME.border,
        )}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="direct-voice-style-title" className="text-balance text-base font-semibold text-on-surface">
              Kiểu truyền đạt
            </h2>
            <p className="mt-1 text-pretty text-xs leading-relaxed text-on-surface-variant">
              Chọn kiểu thể hiện cho giọng nói này. Mỗi cài sẵn định hình cao độ, sắc thái và tốc độ lời nói
            </p>
          </div>
          <button
            type="button"
            aria-label="Đóng"
            onClick={onClose}
            className="flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-on-surface-variant transition-colors hover:bg-surface-container-low hover:text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          {HEYGEN_VOICE_DELIVERY_PRESETS.map((preset) => {
            const isSelected = preset.id === draftPresetId;
            return (
              <button
                key={preset.id}
                type="button"
                aria-pressed={isSelected}
                onClick={() => setDraftPresetId(preset.id)}
                className={cn(
                  "inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                  isSelected
                    ? "border-primary bg-primary/10 text-primary"
                    : `${HEYGEN_THEME.border} bg-surface-container-lowest text-on-surface hover:bg-surface-container-low`,
                )}
              >
                {isSelected ? <Check className="size-3.5" aria-hidden="true" /> : null}
                <span>{preset.label}</span>
              </button>
            );
          })}
        </div>

        <div className={cn("mt-4 rounded-xl border bg-surface-container-low/50 p-3.5", HEYGEN_THEME.border)}>
          <div className="flex flex-wrap items-baseline gap-2">
            <span className="text-sm font-semibold text-on-surface">{activePreset.label}</span>
            <span className="text-xs text-on-surface-variant">{activePreset.subtitle}</span>
          </div>
          <p className="mt-2 text-pretty text-xs leading-relaxed text-on-surface-variant">
            {activePreset.description}
          </p>
        </div>

        <div className="mt-4 flex items-center gap-2.5">
          <button
            type="button"
            role="switch"
            aria-checked={draftApplyAll}
            aria-label={`Áp dụng cho tất cả cảnh dùng ${voiceName}`}
            onClick={() => setDraftApplyAll((prev) => !prev)}
            className={cn(
              "relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
              draftApplyAll ? "bg-primary" : "bg-outline-variant",
            )}
          >
            <span
              className={cn(
                "pointer-events-none inline-block size-4 rounded-full bg-surface-container-lowest shadow-xs transition-transform duration-150 motion-reduce:transition-none",
                draftApplyAll ? "translate-x-4.5" : "translate-x-0.5",
              )}
              aria-hidden="true"
            />
          </button>
          <span className="text-xs text-on-surface">
            Áp dụng cho tất cả cảnh dùng <span className="font-medium">{voiceName}</span>
          </span>
        </div>

        <div className="mt-5 grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className={cn(
              "h-10 cursor-pointer rounded-full border bg-surface-container-lowest text-sm font-medium text-on-surface transition-colors hover:bg-surface-container-low focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
              HEYGEN_THEME.border,
            )}
          >
            Hủy
          </button>
          <button
            type="button"
            onClick={() => {
              onApply({
                presetId: activePreset.id,
                prompt: activePreset.id === "default" ? "" : activePreset.description,
                applyToAllScenes: draftApplyAll,
              });
              onClose();
            }}
            className="h-10 cursor-pointer rounded-full bg-primary text-sm font-medium text-on-primary transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
          >
            Áp dụng
          </button>
        </div>
      </div>
    </div>
  );
}

interface VoiceMirrorModalProps {
  isOpen: boolean;
  script: string;
  voiceId: string;
  voiceName: string;
  mirroredAudioUrl?: string;
  onClose: () => void;
  onMirrorComplete: (audioUrl: string, fileName: string) => void;
}

export function VoiceMirrorModal({
  isOpen,
  script,
  voiceId,
  voiceName,
  mirroredAudioUrl,
  onClose,
  onMirrorComplete,
}: VoiceMirrorModalProps) {
  const [tab, setTab] = useState<"record" | "upload">("record");
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState("");
  const [isRecording, setIsRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [sourceBlob, setSourceBlob] = useState<Blob | null>(null);
  const [sourcePreviewUrl, setSourcePreviewUrl] = useState("");
  const [audioLabel, setAudioLabel] = useState("");
  const [convertedAudioUrl, setConvertedAudioUrl] = useState(mirroredAudioUrl || "");
  const [isConverting, setIsConverting] = useState(false);
  const [removeNoise, setRemoveNoise] = useState(true);
  const [micError, setMicError] = useState("");
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const streamRef = useRef<MediaStream | null>(null);

  useEffect(() => {
    if (isOpen) {
      setConvertedAudioUrl(mirroredAudioUrl || "");
      setMicError("");
    }
  }, [isOpen, mirroredAudioUrl]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!isOpen || !navigator.mediaDevices?.enumerateDevices) return;
    navigator.mediaDevices
      .enumerateDevices()
      .then((list) => {
        const mics = list.filter((item) => item.kind === "audioinput");
        setDevices(mics);
        if (mics[0]?.deviceId) {
          setSelectedDeviceId((prev) => prev || mics[0].deviceId);
        }
      })
      .catch(() => {
        // Ignore until user grants mic permission.
      });
  }, [isOpen]);

  useEffect(() => {
    if (!isRecording) return;
    const timer = window.setInterval(() => setRecordSeconds((prev) => prev + 1), 1000);
    return () => window.clearInterval(timer);
  }, [isRecording]);

  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
      }
    };
  }, []);

  if (!isOpen) return null;

  const stopRecording = () => {
    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      recorderRef.current.stop();
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    setIsRecording(false);
  };

  const toggleRecording = async () => {
    if (isRecording) {
      stopRecording();
      return;
    }
    setMicError("");
    if (!navigator.mediaDevices?.getUserMedia) {
      setMicError("Trình duyệt không hỗ trợ ghi âm micro.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: selectedDeviceId ? { deviceId: { exact: selectedDeviceId } } : true,
      });
      streamRef.current = stream;
      chunksRef.current = [];
      const recorder = new MediaRecorder(stream);
      recorderRef.current = recorder;
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data);
      };
      recorder.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: "audio/webm" });
        const url = URL.createObjectURL(blob);
        setSourceBlob(blob);
        setSourcePreviewUrl(url);
        setAudioLabel("voice-mirror.webm");
        setConvertedAudioUrl("");
      };
      setRecordSeconds(0);
      recorder.start();
      setIsRecording(true);
    } catch {
      setMicError("Không thể truy cập micro. Vui lòng cấp quyền micro trong trình duyệt.");
    }
  };

  const handleConvertSpeechToSpeech = async () => {
    if (!sourceBlob) {
      setMicError("Vui lòng ghi âm hoặc tải lên tệp âm thanh trước.");
      return;
    }
    if (!voiceId) {
      setMicError("Vui lòng chọn giọng đọc nhân vật trước khi phản chiếu.");
      return;
    }
    setIsConverting(true);
    setMicError("");
    try {
      const res = await heygenApi.speechToSpeech(sourceBlob, voiceId, {
        fileName: audioLabel || "voice-mirror.webm",
        removeBackgroundNoise: removeNoise,
      });
      setConvertedAudioUrl(res.audioUrl);
      onMirrorComplete(res.audioUrl, audioLabel || "voice-mirror.wav");
    } catch (error: any) {
      setMicError(error?.message || "Không thể chuyển đổi phản chiếu giọng nói.");
    } finally {
      setIsConverting(false);
    }
  };

  const formatTimer = (sec: number) => {
    const mins = Math.floor(sec / 60);
    const rem = sec % 60;
    return `${String(mins).padStart(2, "0")}:${String(rem).padStart(2, "0")}`;
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="voice-mirror-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
      onClick={() => {
        stopRecording();
        onClose();
      }}
    >
      <div
        className={cn(
          "w-full max-w-md rounded-2xl border bg-surface-container-lowest p-5 shadow-xl",
          HEYGEN_THEME.border,
        )}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="voice-mirror-title" className="text-balance text-base font-semibold text-on-surface">
              Phản chiếu giọng nói của bạn
            </h2>
            <p className="mt-1 text-pretty text-xs leading-relaxed text-on-surface-variant">
              Ghi âm bạn, chúng tôi sẽ khớp cách nói của bạn với giọng đã chọn
            </p>
          </div>
          <button
            type="button"
            aria-label="Đóng"
            onClick={() => {
              stopRecording();
              onClose();
            }}
            className="flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-on-surface-variant transition-colors hover:bg-surface-container-low hover:text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-4 grid grid-cols-2 rounded-full bg-surface-container-low p-1">
          <button
            type="button"
            aria-pressed={tab === "record"}
            onClick={() => setTab("record")}
            className={cn(
              "cursor-pointer rounded-full py-1.5 text-xs font-medium transition-colors",
              tab === "record"
                ? "bg-surface-container-lowest font-semibold text-on-surface shadow-2xs"
                : "text-on-surface-variant hover:text-on-surface",
            )}
          >
            Ghi âm thanh
          </button>
          <button
            type="button"
            aria-pressed={tab === "upload"}
            onClick={() => {
              stopRecording();
              setTab("upload");
            }}
            className={cn(
              "cursor-pointer rounded-full py-1.5 text-xs font-medium transition-colors",
              tab === "upload"
                ? "bg-surface-container-lowest font-semibold text-on-surface shadow-2xs"
                : "text-on-surface-variant hover:text-on-surface",
            )}
          >
            Tải lên âm thanh
          </button>
        </div>

        {tab === "record" ? (
          <div className="mt-4 space-y-4">
            <div
              className={cn(
                "max-h-36 overflow-y-auto rounded-xl border bg-surface-container-low/40 p-3 text-sm leading-relaxed text-on-surface",
                HEYGEN_THEME.border,
              )}
            >
              {script.trim() || "Nhập kịch bản ở khung bên trái để đọc mẫu khi ghi âm…"}
            </div>

            <div className="flex flex-col items-center gap-3">
              <button
                type="button"
                aria-label={isRecording ? "Dừng ghi âm" : "Bắt đầu ghi âm"}
                onClick={() => void toggleRecording()}
                className={cn(
                  "flex size-14 cursor-pointer items-center justify-center rounded-full shadow-sm transition-transform duration-150 hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-surface",
                  isRecording ? "bg-error text-white" : "bg-error/90 text-white",
                )}
              >
                {isRecording ? (
                  <Square className="size-5 fill-current" aria-hidden="true" />
                ) : (
                  <span className="size-5 rounded-full bg-white/25" aria-hidden="true" />
                )}
              </button>

              {isRecording ? (
                <span className="text-xs font-medium tabular-nums text-error">
                  Đang ghi âm · {formatTimer(recordSeconds)}
                </span>
              ) : null}

              <div className="flex items-center gap-1.5">
                <Mic className="size-3.5 text-on-surface-variant" aria-hidden="true" />
                <select
                  aria-label="Chọn thiết bị micro"
                  value={selectedDeviceId}
                  onChange={(e) => setSelectedDeviceId(e.target.value)}
                  className={cn(
                    "h-8 max-w-56 rounded-full border bg-surface-container-lowest px-3 text-xs text-on-surface focus:border-primary focus:outline-none",
                    HEYGEN_THEME.border,
                  )}
                >
                  {devices.length === 0 ? (
                    <option value="">Micro mặc định</option>
                  ) : (
                    devices.map((device, index) => (
                      <option key={device.deviceId || index} value={device.deviceId}>
                        {device.label || `Micro ${index + 1}`}
                      </option>
                    ))
                  )}
                </select>
              </div>
            </div>

            {micError ? (
              <p role="alert" className="text-center text-xs text-error">
                {micError}
              </p>
            ) : null}
          </div>
        ) : (
          <div className="mt-4">
            <label
              className={cn(
                "flex min-h-36 cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-primary/50 bg-primary/5 p-5 text-center transition-colors hover:border-primary hover:bg-primary/10",
              )}
            >
              <Upload className="size-5 text-on-surface" aria-hidden="true" />
              <span className="text-xs text-on-surface">
                <span className="font-semibold text-primary">Tải tệp lên</span> hoặc kéo thả vào đây
              </span>
              <span className="text-[11px] text-on-surface-variant">
                Âm thanh: MP3, WAV tối đa 100MB
              </span>
              <input
                type="file"
                accept="audio/*"
                className="sr-only"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  const url = URL.createObjectURL(file);
                  setSourceBlob(file);
                  setSourcePreviewUrl(url);
                  setAudioLabel(file.name);
                  setConvertedAudioUrl("");
                  setMicError("");
                }}
              />
            </label>
          </div>
        )}

        {sourcePreviewUrl ? (
          <div className={cn("mt-4 space-y-2.5 rounded-xl border bg-surface-container-low/50 p-3", HEYGEN_THEME.border)}>
            <div className="flex items-center justify-between gap-2">
              <p className="truncate text-xs font-medium text-on-surface">Bản gốc: {audioLabel}</p>
              <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-on-surface-variant">
                <input
                  type="checkbox"
                  checked={removeNoise}
                  onChange={(e) => setRemoveNoise(e.target.checked)}
                  className="accent-primary"
                />
                Lọc tạp âm
              </label>
            </div>
            <audio controls src={sourcePreviewUrl} className="h-8 w-full" />
            <button
              type="button"
              disabled={isConverting || !voiceId}
              onClick={() => void handleConvertSpeechToSpeech()}
              className="flex h-9 w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-primary px-4 text-xs font-medium text-on-primary transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              {isConverting ? (
                <>
                  <LoaderCircle className="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                  <span>Đang chuyển sang giọng {voiceName}…</span>
                </>
              ) : (
                <span>Chuyển sang giọng {voiceName}</span>
              )}
            </button>
          </div>
        ) : null}

        {convertedAudioUrl ? (
          <div className="mt-3 space-y-1.5 rounded-xl border border-primary/40 bg-primary/8 p-3">
            <p className="text-xs font-semibold text-primary">
              Đã tạo giọng phản chiếu ({voiceName}) — sẵn sàng tạo video
            </p>
            <audio controls src={convertedAudioUrl} className="h-8 w-full" />
          </div>
        ) : null}
      </div>
    </div>
  );
}

const MODAL_VOICE_LANGUAGES = ["Vietnamese", "English", "Chinese", "Japanese", "Korean"] as const;
const WAVEFORM_BARS = [16, 28, 20, 42, 30, 50, 22, 36, 46, 26, 38, 18] as const;

interface EditVoiceEngineModalProps {
  isOpen: boolean;
  voiceId?: string;
  voiceName: string;
  script?: string;
  previewAudioUrl?: string;
  voiceSettings: HeyGenVoiceSettings;
  onClose: () => void;
  onApplyForVideo: (next: HeyGenVoiceSettings) => void;
  onSaveAsDefault: (next: HeyGenVoiceSettings) => void;
  onOpenRecordAudio: () => void;
}

export function EditVoiceEngineModal({
  isOpen,
  voiceId,
  voiceName,
  script,
  previewAudioUrl,
  voiceSettings,
  onClose,
  onApplyForVideo,
  onSaveAsDefault,
  onOpenRecordAudio,
}: EditVoiceEngineModalProps) {
  const [draft, setDraft] = useState<HeyGenVoiceSettings>(voiceSettings);
  const [isTuningExpanded, setIsTuningExpanded] = useState(false);
  const [playingTrack, setPlayingTrack] = useState<"none" | "engine" | "original">("none");
  const [isSynthesizing, setIsSynthesizing] = useState(false);
  const [previewError, setPreviewError] = useState("");
  const [previewNotice, setPreviewNotice] = useState("");
  const [originalDuration, setOriginalDuration] = useState<number | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const ttsCacheRef = useRef<Map<string, { audioUrl: string; fallbackEngine?: boolean }>>(new Map());

  useEffect(() => {
    if (!isOpen) return;
    setDraft(voiceSettings);
    setIsTuningExpanded(false);
    setPlayingTrack("none");
    setIsSynthesizing(false);
    setPreviewError("");
    setPreviewNotice("");
  }, [isOpen, voiceSettings]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!isOpen || !previewAudioUrl) {
      setOriginalDuration(null);
      return;
    }
    const probe = new Audio(previewAudioUrl);
    const handleMeta = () => {
      if (Number.isFinite(probe.duration) && probe.duration > 0) {
        setOriginalDuration(probe.duration);
      }
    };
    probe.addEventListener("loadedmetadata", handleMeta);
    return () => {
      probe.removeEventListener("loadedmetadata", handleMeta);
    };
  }, [isOpen, previewAudioUrl]);

  useEffect(() => {
    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
    };
  }, []);

  if (!isOpen) return null;

  const stopAudio = () => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
    }
    setPlayingTrack("none");
  };

  const playAudioUrl = (url: string, track: "engine" | "original", playbackRate: number, volume: number) => {
    if (audioRef.current) {
      audioRef.current.pause();
    }
    const audio = new Audio(url);
    audio.playbackRate = playbackRate;
    audio.volume = Math.max(0, Math.min(1, volume));
    audio.onended = () => setPlayingTrack("none");
    audioRef.current = audio;
    setPlayingTrack(track);
    void audio.play().catch(() => {
      setPlayingTrack("none");
      setPreviewError("Không thể phát âm thanh nghe thử trên trình duyệt.");
    });
  };

  const toggleTrack = async (track: "engine" | "original") => {
    if (playingTrack === track) {
      stopAudio();
      return;
    }

    setPreviewError("");
    setPreviewNotice("");

    if (track === "original") {
      if (!previewAudioUrl) return;
      playAudioUrl(previewAudioUrl, "original", 1, 1);
      return;
    }

    if (!voiceId) {
      if (previewAudioUrl) {
        playAudioUrl(previewAudioUrl, "engine", draft.speed, draft.volume / 100);
      }
      return;
    }

    stopAudio();
    const cleanedScript = String(script || "").trim().slice(0, 1500);
    const cacheKey = `${voiceId}|${draft.engine}|${draft.model}|${draft.language}|${draft.speed}|${cleanedScript}`;
    const cached = ttsCacheRef.current.get(cacheKey);
    if (cached) {
      if (cached.fallbackEngine) {
        setPreviewNotice("API nghe thử HeyGen chỉ hỗ trợ HeyGen Voice; khi tạo video sẽ dùng ElevenLabs.");
      }
      playAudioUrl(cached.audioUrl, "engine", 1, draft.volume / 100);
      return;
    }

    setIsSynthesizing(true);
    try {
      const result = await heygenApi.previewVoiceTts({
        voiceId,
        text: cleanedScript,
        engine: draft.engine,
        model: draft.model,
        language: draft.language,
        speed: draft.speed,
      });
      ttsCacheRef.current.set(cacheKey, {
        audioUrl: result.audioUrl,
        fallbackEngine: result.fallbackEngine,
      });
      if (result.fallbackEngine) {
        setPreviewNotice("API nghe thử HeyGen chỉ hỗ trợ HeyGen Voice; khi tạo video sẽ dùng ElevenLabs.");
      }
      playAudioUrl(result.audioUrl, "engine", 1, draft.volume / 100);
    } catch (error: any) {
      setPreviewError(error?.message || "Không thể tạo bản nghe thử giọng nói.");
    } finally {
      setIsSynthesizing(false);
    }
  };

  const handleEngineChange = (engineId: HeyGenVoiceEngineId) => {
    const defaultModel = HEYGEN_VOICE_MODELS[engineId][0].id;
    setDraft((prev) => ({
      ...prev,
      engine: engineId,
      model: defaultModel,
      deliveryMode: engineId === "elevenlabs" && prev.deliveryMode !== "mirror" ? "none" : prev.deliveryMode,
    }));
  };

  const hasChanges =
    draft.engine !== voiceSettings.engine ||
    draft.model !== voiceSettings.model ||
    draft.language !== voiceSettings.language ||
    draft.accent !== voiceSettings.accent ||
    draft.speed !== voiceSettings.speed ||
    draft.volume !== voiceSettings.volume ||
    draft.similarity !== voiceSettings.similarity ||
    draft.tone !== voiceSettings.tone ||
    draft.expressiveness !== voiceSettings.expressiveness ||
    draft.pitch !== voiceSettings.pitch ||
    draft.intonation !== voiceSettings.intonation ||
    draft.stability !== voiceSettings.stability;

  const activeEngineLabel =
    HEYGEN_VOICE_ENGINES.find((item) => item.id === draft.engine)?.label ?? "HeyGen Voice";
  const availableModels = HEYGEN_VOICE_MODELS[draft.engine];

  const formatDuration = (sec: number | null) => {
    if (!sec || !Number.isFinite(sec)) return "0:00";
    const mins = Math.floor(sec / 60);
    const rem = Math.round(sec % 60);
    return `${mins}:${String(rem).padStart(2, "0")}`;
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="edit-voice-engine-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
      onClick={() => {
        stopAudio();
        onClose();
      }}
    >
      <div
        className={cn(
          "w-full max-w-2xl rounded-2xl border bg-surface-container-lowest p-5 shadow-xl sm:p-6",
          HEYGEN_THEME.border,
        )}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 id="edit-voice-engine-title" className="text-balance text-lg font-semibold text-on-surface">
              Thử các bộ máy giọng nói khác
            </h2>
            <p className="mt-1 text-pretty text-xs leading-relaxed text-on-surface-variant">
              Mỗi engine sẽ dựng giọng ghi âm hơi khác nhau. Hãy nghe và giữ lại phiên bản giống bạn nhất.
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <span
              className={cn(
                "hidden items-center gap-1.5 rounded-full border bg-surface-container-lowest px-3 py-1 text-xs font-medium text-on-surface sm:inline-flex",
                HEYGEN_THEME.border,
              )}
            >
              <AudioLines className="size-3.5 text-on-surface-variant" aria-hidden="true" />
              <span className="max-w-36 truncate">{voiceName}</span>
            </span>
            <button
              type="button"
              aria-label="Đóng"
              onClick={() => {
                stopAudio();
                onClose();
              }}
              className="flex size-8 cursor-pointer items-center justify-center rounded-lg text-on-surface-variant transition-colors hover:bg-surface-container-low hover:text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="mt-5 grid max-h-[60vh] gap-5 overflow-y-auto pr-1 sm:grid-cols-[210px_minmax(0,1fr)]">
          <div className="space-y-2.5">
            <div className="relative flex aspect-square w-full flex-col items-center justify-center overflow-hidden rounded-2xl border border-primary/20 bg-primary/12 p-4">
              <span className="absolute top-3 left-3 rounded-full bg-surface-container-lowest/90 px-2.5 py-0.5 text-[11px] font-medium text-on-surface shadow-2xs">
                {activeEngineLabel}
              </span>

              <div className="flex items-center justify-center gap-1" aria-hidden="true">
                {WAVEFORM_BARS.map((height, idx) => (
                  <span
                    key={idx}
                    className={cn(
                      "w-1 rounded-full bg-primary transition-opacity duration-150",
                      playingTrack === "engine" ? "opacity-100" : "opacity-75",
                    )}
                    style={{ height: `${height}px` }}
                  />
                ))}
              </div>

              <button
                type="button"
                aria-label={
                  isSynthesizing
                    ? "Đang tạo bản nghe thử"
                    : playingTrack === "engine"
                      ? "Tạm dừng nghe thử"
                      : "Nghe thử giọng"
                }
                disabled={isSynthesizing || (!voiceId && !previewAudioUrl)}
                onClick={() => void toggleTrack("engine")}
                className="absolute right-3 bottom-3 flex size-11 cursor-pointer items-center justify-center rounded-full bg-surface-container-lowest text-on-surface shadow-sm transition-transform duration-150 hover:scale-105 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                {isSynthesizing ? (
                  <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                ) : playingTrack === "engine" ? (
                  <Pause className="size-4 fill-current" aria-hidden="true" />
                ) : (
                  <Play className="ml-0.5 size-4 fill-current" aria-hidden="true" />
                )}
              </button>
            </div>

            <button
              type="button"
              disabled={!previewAudioUrl || isSynthesizing}
              onClick={() => void toggleTrack("original")}
              className={cn(
                "flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl border bg-surface-container-low/70 px-3 py-2.5 text-left transition-colors duration-150 hover:bg-surface-container-low disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                HEYGEN_THEME.border,
              )}
            >
              <span className="flex items-center gap-2 text-xs font-medium text-on-surface">
                {playingTrack === "original" ? (
                  <Pause className="size-3.5 fill-current" aria-hidden="true" />
                ) : (
                  <Play className="size-3.5 fill-current" aria-hidden="true" />
                )}
                <span>Âm thanh gốc</span>
              </span>
              <span className="text-xs tabular-nums text-on-surface-variant">
                {formatDuration(originalDuration)}
              </span>
            </button>

            {previewError ? (
              <p role="alert" className="text-pretty text-[11px] leading-snug text-error">
                {previewError}
              </p>
            ) : null}

            {previewNotice ? (
              <p className="text-pretty text-[11px] leading-snug text-on-surface-variant">
                {previewNotice}
              </p>
            ) : null}
          </div>

          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2.5">
              <div className="space-y-1">
                <label htmlFor="edit-voice-lang" className="block text-xs font-medium text-on-surface-variant">
                  Ngôn ngữ
                </label>
                <select
                  id="edit-voice-lang"
                  value={draft.language}
                  onChange={(e) => setDraft((prev) => ({ ...prev, language: e.target.value }))}
                  className={cn(
                    "h-9 w-full rounded-xl border bg-surface-container-lowest px-2.5 text-xs text-on-surface focus:border-primary focus:outline-none",
                    HEYGEN_THEME.border,
                  )}
                >
                  {MODAL_VOICE_LANGUAGES.map((lang) => (
                    <option key={lang} value={lang}>
                      {lang}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label htmlFor="edit-voice-accent" className="block text-xs font-medium text-on-surface-variant">
                  Giọng vùng miền
                </label>
                <select
                  id="edit-voice-accent"
                  value={draft.accent}
                  onChange={(e) => setDraft((prev) => ({ ...prev, accent: e.target.value }))}
                  className={cn(
                    "h-9 w-full rounded-xl border bg-surface-container-lowest px-2.5 text-xs text-on-surface focus:border-primary focus:outline-none",
                    HEYGEN_THEME.border,
                  )}
                >
                  <option value="original">Giọng gốc</option>
                </select>
              </div>
            </div>

            <p className="text-pretty text-[11px] text-on-surface-variant">
              Công cụ khả dụng phụ thuộc vào ngôn ngữ và giọng bạn chọn.
            </p>

            <div className={cn("divide-y divide-outline-variant/60 overflow-hidden rounded-xl border bg-surface-container-lowest", HEYGEN_THEME.border)}>
              {HEYGEN_VOICE_ENGINES.map((engine) => {
                const isSelected = draft.engine === engine.id;
                return (
                  <div key={engine.id} className="px-3.5 py-3">
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        role="radio"
                        aria-checked={isSelected}
                        onClick={() => handleEngineChange(engine.id)}
                        className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                      >
                        <span
                          className={cn(
                            "flex size-4 shrink-0 items-center justify-center rounded-full border transition-colors",
                            isSelected
                              ? "border-[5px] border-on-surface bg-surface-container-lowest"
                              : "border-outline bg-surface-container-lowest",
                          )}
                          aria-hidden="true"
                        />
                        <span className={cn("truncate text-sm", isSelected ? "font-semibold text-on-surface" : "text-on-surface")}>
                          {engine.id === "heygen" ? `${engine.label} (Mặc định)` : engine.label}
                        </span>
                      </button>

                      {isSelected ? (
                        <button
                          type="button"
                          aria-expanded={isTuningExpanded}
                          onClick={() => setIsTuningExpanded((prev) => !prev)}
                          className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-on-surface-variant transition-colors hover:bg-surface-container-low hover:text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                        >
                          <span>Tinh chỉnh</span>
                          {isTuningExpanded ? (
                            <ChevronUp className="size-3.5" aria-hidden="true" />
                          ) : (
                            <ChevronDown className="size-3.5" aria-hidden="true" />
                          )}
                        </button>
                      ) : null}
                    </div>

                    {isSelected && isTuningExpanded ? (
                      <div className="mt-3 space-y-3.5 border-t border-outline-variant/50 pt-3">
                        <div className="grid grid-cols-[96px_minmax(0,1fr)] items-center gap-2">
                          <label htmlFor={`voice-model-${engine.id}`} className="text-xs font-medium text-on-surface-variant">
                            Mẫu
                          </label>
                          <select
                            id={`voice-model-${engine.id}`}
                            value={draft.model}
                            onChange={(e) => setDraft((prev) => ({ ...prev, model: e.target.value }))}
                            className={cn(
                              "h-8 w-full rounded-lg border bg-surface-container-lowest px-2.5 text-xs text-on-surface focus:border-primary focus:outline-none",
                              HEYGEN_THEME.border,
                            )}
                          >
                            {availableModels.map((model) => (
                              <option key={model.id} value={model.id}>
                                {model.label}
                              </option>
                            ))}
                          </select>
                        </div>

                        {engine.id === "heygen" ? (
                          <>
                            <div className="grid grid-cols-[96px_minmax(0,1fr)] items-center gap-2">
                              <label htmlFor={`voice-tone-${engine.id}`} className="text-xs font-medium text-on-surface-variant">
                                Giọng điệu
                              </label>
                              <select
                                id={`voice-tone-${engine.id}`}
                                value={draft.tone}
                                onChange={(e) => setDraft((prev) => ({ ...prev, tone: e.target.value }))}
                                className={cn(
                                  "h-8 w-full rounded-lg border bg-surface-container-lowest px-2.5 text-xs text-on-surface focus:border-primary focus:outline-none",
                                  HEYGEN_THEME.border,
                                )}
                              >
                                {HEYGEN_VOICE_DELIVERY_PRESETS.map((preset) => (
                                  <option key={preset.id} value={preset.id}>
                                    {preset.label}
                                  </option>
                                ))}
                              </select>
                            </div>

                            <div className="space-y-1">
                              <span className="block text-xs font-medium text-on-surface-variant">Mức tương đồng</span>
                              <input
                                type="range"
                                aria-label="Mức tương đồng"
                                min="0"
                                max="3"
                                step="1"
                                value={draft.similarity}
                                onChange={(e) => setDraft((prev) => ({ ...prev, similarity: parseInt(e.target.value, 10) }))}
                                className="h-1.5 w-full cursor-pointer appearance-none rounded-lg bg-outline-variant accent-primary"
                              />
                              <div className="flex items-center justify-between text-[11px] text-on-surface-variant">
                                <span>Tự nhiên hơn</span>
                                <span>Gần với bản gốc hơn</span>
                              </div>
                            </div>

                            <div className="space-y-1">
                              <div className="flex items-center justify-between text-xs">
                                <span className="font-medium text-on-surface-variant">Độ biểu cảm</span>
                                <span className="tabular-nums text-on-surface-variant">{draft.expressiveness.toFixed(2)}</span>
                              </div>
                              <input
                                type="range"
                                aria-label="Độ biểu cảm"
                                min="0"
                                max="1"
                                step="0.05"
                                value={draft.expressiveness}
                                onChange={(e) => setDraft((prev) => ({ ...prev, expressiveness: parseFloat(e.target.value) }))}
                                className="h-1.5 w-full cursor-pointer appearance-none rounded-lg bg-outline-variant accent-primary"
                              />
                            </div>

                            <div className="space-y-1">
                              <div className="flex items-center justify-between text-xs">
                                <span className="font-medium text-on-surface-variant">Cao độ</span>
                                <span className="tabular-nums text-on-surface-variant">{draft.pitch.toFixed(1)} st</span>
                              </div>
                              <input
                                type="range"
                                aria-label="Cao độ"
                                min="-12"
                                max="12"
                                step="0.5"
                                value={draft.pitch}
                                onChange={(e) => setDraft((prev) => ({ ...prev, pitch: parseFloat(e.target.value) }))}
                                className="h-1.5 w-full cursor-pointer appearance-none rounded-lg bg-outline-variant accent-primary"
                              />
                              <div className="flex items-center justify-between text-[11px] text-on-surface-variant">
                                <span>Thấp</span>
                                <span>Cao hơn</span>
                              </div>
                            </div>

                            <div className="space-y-1">
                              <div className="flex items-center justify-between text-xs">
                                <span className="font-medium text-on-surface-variant">Ngữ điệu</span>
                                <span className="tabular-nums text-on-surface-variant">{draft.intonation.toFixed(2)}x</span>
                              </div>
                              <input
                                type="range"
                                aria-label="Ngữ điệu"
                                min="0.5"
                                max="1.5"
                                step="0.05"
                                value={draft.intonation}
                                onChange={(e) => setDraft((prev) => ({ ...prev, intonation: parseFloat(e.target.value) }))}
                                className="h-1.5 w-full cursor-pointer appearance-none rounded-lg bg-outline-variant accent-primary"
                              />
                              <div className="flex items-center justify-between text-[11px] text-on-surface-variant">
                                <span>Phẳng hơn</span>
                                <span>Biểu cảm hơn</span>
                              </div>
                            </div>
                          </>
                        ) : (
                          <div className="grid grid-cols-[96px_minmax(0,1fr)] items-center gap-2">
                            <label htmlFor={`voice-stability-${engine.id}`} className="text-xs font-medium text-on-surface-variant">
                              Ổn định
                            </label>
                            <select
                              id={`voice-stability-${engine.id}`}
                              value={draft.stability}
                              onChange={(e) =>
                                setDraft((prev) => ({
                                  ...prev,
                                  stability: e.target.value as ElevenLabsStabilityPreset,
                                }))
                              }
                              className={cn(
                                "h-8 w-full rounded-lg border bg-surface-container-lowest px-2.5 text-xs text-on-surface focus:border-primary focus:outline-none",
                                HEYGEN_THEME.border,
                              )}
                            >
                              {ELEVENLABS_STABILITY_OPTIONS.map((opt) => (
                                <option key={opt.id} value={opt.id}>
                                  {opt.label}
                                </option>
                              ))}
                            </select>
                          </div>
                        )}

                        <div className="space-y-1">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-medium text-on-surface-variant">Tốc độ</span>
                            <span className="tabular-nums text-on-surface-variant">{draft.speed.toFixed(1)}x</span>
                          </div>
                          <input
                            type="range"
                            aria-label="Tốc độ giọng"
                            min="0.5"
                            max="1.5"
                            step="0.05"
                            value={draft.speed}
                            onChange={(e) => setDraft((prev) => ({ ...prev, speed: parseFloat(e.target.value) }))}
                            className="h-1.5 w-full cursor-pointer appearance-none rounded-lg bg-outline-variant accent-primary"
                          />
                        </div>

                        <div className="space-y-1">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-medium text-on-surface-variant">Âm lượng</span>
                            <span className="tabular-nums text-on-surface-variant">{draft.volume}%</span>
                          </div>
                          <input
                            type="range"
                            aria-label="Âm lượng giọng"
                            min="0"
                            max="100"
                            step="1"
                            value={draft.volume}
                            onChange={(e) => setDraft((prev) => ({ ...prev, volume: parseInt(e.target.value, 10) }))}
                            className="h-1.5 w-full cursor-pointer appearance-none rounded-lg bg-outline-variant accent-primary"
                          />
                        </div>
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        <div className="mt-6 flex flex-wrap items-center justify-between gap-2.5 border-t border-outline-variant/60 pt-4">
          <button
            type="button"
            onClick={() => {
              stopAudio();
              onClose();
              onOpenRecordAudio();
            }}
            className={cn(
              "inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-full border bg-surface-container-lowest px-4 text-xs font-medium text-on-surface transition-colors hover:bg-surface-container-low focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
              HEYGEN_THEME.border,
            )}
          >
            <Mic className="size-3.5" aria-hidden="true" />
            <span>Ghi lại âm thanh</span>
          </button>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={!hasChanges}
              onClick={() => {
                stopAudio();
                onSaveAsDefault(draft);
                onClose();
              }}
              className="h-10 cursor-pointer rounded-full bg-surface-container px-4 text-xs font-medium text-on-surface transition-colors hover:bg-surface-container-high disabled:cursor-not-allowed disabled:opacity-45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              Cập nhật cài đặt giọng mặc định
            </button>
            <button
              type="button"
              onClick={() => {
                stopAudio();
                onApplyForVideo(draft);
                onClose();
              }}
              className="h-10 cursor-pointer rounded-full bg-on-surface px-4 text-xs font-medium text-surface transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
            >
              Áp dụng cho video này
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
