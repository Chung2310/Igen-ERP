import { useEffect, useRef, useState, type DragEvent } from "react";
import { AudioLines, Check, ChevronDown, ChevronUp, CloudUpload, LoaderCircle, Mic, Pause, Play, Square, Trash2, X } from "lucide-react";
import { cn } from "../../../../student-management/lib/utils";
import { heygenApi, type HeyGenCompanyAsset } from "../../api/heygen";
import { HeyGenCustomSelect } from "./HeyGenOptionsDrawer";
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
          "w-full max-w-[580px] rounded-3xl border bg-surface-container-lowest p-7 shadow-2xl",
          HEYGEN_THEME.border,
        )}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h2
              id="direct-voice-style-title"
              className="text-balance text-[28px]! font-bold! leading-tight! tracking-tight text-on-surface"
            >
              Kiểu truyền đạt
            </h2>
            <p className="mt-2 text-pretty text-sm leading-relaxed text-on-surface-variant">
              Chọn kiểu thể hiện cho giọng nói này. Mỗi cài sẵn định hình cao độ, sắc thái và tốc độ lời nói
            </p>
          </div>
          <button
            type="button"
            aria-label="Đóng"
            onClick={onClose}
            className="flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-xl text-on-surface-variant transition-colors hover:bg-surface-container-low hover:text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <X className="size-5" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-5 flex flex-wrap gap-2.5">
          {HEYGEN_VOICE_DELIVERY_PRESETS.map((preset) => {
            const isSelected = preset.id === draftPresetId;
            return (
              <button
                key={preset.id}
                type="button"
                aria-pressed={isSelected}
                onClick={() => setDraftPresetId(preset.id)}
                className={cn(
                  "inline-flex cursor-pointer items-center gap-1.5 rounded-[4px] border px-3.5 py-2 text-[13px] font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                  isSelected
                    ? "border-primary bg-primary/10 text-primary"
                    : `${HEYGEN_THEME.border} bg-surface-container-lowest text-on-surface hover:bg-surface-container-low`,
                )}
              >
                {isSelected ? <Check className="size-3.5 shrink-0" aria-hidden="true" /> : null}
                <span>{preset.label}</span>
              </button>
            );
          })}
        </div>

        <div className={cn("mt-5 rounded-xl border bg-surface-container-low/50 p-4", HEYGEN_THEME.border)}>
          <div className="flex flex-wrap items-baseline gap-2">
            <span className="text-sm font-semibold text-on-surface">{activePreset.label}</span>
            <span className="text-xs text-on-surface-variant">{activePreset.subtitle}</span>
          </div>
          <p className="mt-2 text-pretty text-sm leading-relaxed text-on-surface-variant">
            {activePreset.description}
          </p>
        </div>

        <div className="mt-5 flex items-center gap-2.5">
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
          <span className="text-sm text-on-surface">
            Áp dụng cho tất cả cảnh dùng <span className="font-semibold">{voiceName}</span>
          </span>
        </div>

        <div className="mt-6 grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={onClose}
            className={cn(
              "h-11 cursor-pointer rounded-full border bg-surface-container-lowest text-sm font-medium text-on-surface transition-colors hover:bg-surface-container-low focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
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
            className="h-11 cursor-pointer rounded-full bg-primary text-sm font-medium text-on-primary transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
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

function formatVoiceAssetDate(iso?: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");
  const day = date.getDate();
  const month = date.getMonth() + 1;
  const year = date.getFullYear();
  return `lúc ${hh}:${mm} ${day} tháng ${month}, ${year}`;
}

function formatVoiceAssetDuration(seconds?: number): string {
  if (typeof seconds !== "number" || !Number.isFinite(seconds) || seconds <= 0) return "";
  const total = Math.round(seconds);
  const mins = Math.floor(total / 60);
  const rem = total % 60;
  return `${String(mins).padStart(2, "0")}:${String(rem).padStart(2, "0")}`;
}

function getAudioBadgeExt(fileName: string): string {
  const ext = fileName.split(".").pop()?.trim().toUpperCase() || "";
  if (ext === "WAV" || ext === "MP3" || ext === "M4A" || ext === "OGG" || ext === "AAC") return ext;
  return "MP3";
}

function AudioFileBadgeIcon({ label }: { label: string }) {
  return (
    <svg viewBox="0 0 36 42" className="size-9 shrink-0" aria-hidden="true">
      <path
        d="M6 2.5h15.5L31 12v25a2.5 2.5 0 0 1-2.5 2.5H6A2.5 2.5 0 0 1 3.5 37V5A2.5 2.5 0 0 1 6 2.5Z"
        fill="#FFFFFF"
        stroke="#0EA5E9"
        strokeWidth="2.2"
        strokeLinejoin="round"
      />
      <path d="M21 2.5V12h10" fill="none" stroke="#0EA5E9" strokeWidth="2.2" strokeLinejoin="round" />
      <path
        d="M15 21.5v-5.8l6-1.4v5.5"
        fill="none"
        stroke="#0EA5E9"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="13.5" cy="21.8" r="1.8" fill="#0EA5E9" />
      <circle cx="19.5" cy="20.2" r="1.8" fill="#0EA5E9" />
      <rect x="4" y="27.5" width="26.5" height="11" rx="2" fill="#0EA5E9" />
      <text
        x="17.2"
        y="35.6"
        textAnchor="middle"
        fill="#FFFFFF"
        fontSize="7.5"
        fontWeight="700"
        fontFamily="system-ui, sans-serif"
      >
        {label.slice(0, 4)}
      </text>
    </svg>
  );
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
  const [uploadedAssets, setUploadedAssets] = useState<HeyGenCompanyAsset[]>([]);
  const [isLoadingAssets, setIsLoadingAssets] = useState(false);
  const [isUploadingAsset, setIsUploadingAsset] = useState(false);
  const [selectedAssetId, setSelectedAssetId] = useState("");
  const [deletingAssetId, setDeletingAssetId] = useState("");
  const [assetDurations, setAssetDurations] = useState<Record<string, number>>({});
  const [isDragOver, setIsDragOver] = useState(false);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const streamRef = useRef<MediaStream | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setConvertedAudioUrl(mirroredAudioUrl || "");
    setMicError("");
    let cancelled = false;
    setIsLoadingAssets(true);
    heygenApi
      .listAssets("voice_recording")
      .then((assets) => {
        if (!cancelled) setUploadedAssets(assets);
      })
      .catch(() => {
        // Keep modal usable even if asset history fails to load.
      })
      .finally(() => {
        if (!cancelled) setIsLoadingAssets(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, mirroredAudioUrl]);

  useEffect(() => {
    if (!isOpen || uploadedAssets.length === 0) return;
    let cancelled = false;
    const probes: HTMLAudioElement[] = [];
    for (const asset of uploadedAssets) {
      if (!asset.url || assetDurations[asset.assetId] !== undefined) continue;
      const probe = new Audio();
      probe.preload = "metadata";
      probe.src = asset.url;
      probe.onloadedmetadata = () => {
        if (!cancelled && Number.isFinite(probe.duration) && probe.duration > 0) {
          setAssetDurations((prev) => ({ ...prev, [asset.assetId]: probe.duration }));
        }
      };
      probes.push(probe);
    }
    return () => {
      cancelled = true;
      probes.forEach((probe) => {
        probe.src = "";
      });
    };
  }, [isOpen, uploadedAssets, assetDurations]);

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
        const fileName = "voice_recording.webm";
        setSourceBlob(blob);
        setSourcePreviewUrl(url);
        setAudioLabel(fileName);
        setSelectedAssetId("");
        setConvertedAudioUrl("");
        const recordedFile = new File([blob], fileName, { type: "audio/webm" });
        void heygenApi
          .uploadAsset(recordedFile, "voice_recording")
          .then((saved) => {
            setUploadedAssets((prev) => [saved, ...prev.filter((item) => item.assetId !== saved.assetId)]);
            setSelectedAssetId(saved.assetId);
          })
          .catch(() => {
            // Keep local recorded blob usable even if saving history fails.
          });
      };
      setRecordSeconds(0);
      recorder.start();
      setIsRecording(true);
    } catch {
      setMicError("Không thể truy cập micro. Vui lòng cấp quyền micro trong trình duyệt.");
    }
  };

  const handleUploadAudioFile = (file: File) => {
    const url = URL.createObjectURL(file);
    setSourceBlob(file);
    setSourcePreviewUrl(url);
    setAudioLabel(file.name);
    setSelectedAssetId("");
    setConvertedAudioUrl("");
    setMicError("");
    setIsUploadingAsset(true);
    void heygenApi
      .uploadAsset(file, "voice_recording")
      .then((saved) => {
        setUploadedAssets((prev) => [saved, ...prev.filter((item) => item.assetId !== saved.assetId)]);
        setSelectedAssetId(saved.assetId);
      })
      .catch(() => {
        // Keep local file usable for conversion even if asset archive upload fails.
      })
      .finally(() => {
        setIsUploadingAsset(false);
      });
  };

  const handleSelectUploadedAsset = (asset: HeyGenCompanyAsset) => {
    setSelectedAssetId(asset.assetId);
    setAudioLabel(asset.name);
    setSourcePreviewUrl(asset.url);
    setSourceBlob(null);
    setConvertedAudioUrl("");
    setMicError("");
  };

  const handleDeleteUploadedAsset = async (asset: HeyGenCompanyAsset) => {
    if (deletingAssetId) return;
    setDeletingAssetId(asset.assetId);
    setMicError("");
    try {
      await heygenApi.deleteSceneAsset(asset.assetId);
      setUploadedAssets((prev) => prev.filter((item) => item.assetId !== asset.assetId));
      if (selectedAssetId === asset.assetId) {
        setSelectedAssetId("");
        setSourcePreviewUrl("");
        setSourceBlob(null);
        setAudioLabel("");
      }
    } catch (error: any) {
      setMicError(error?.message || "Không thể xóa tệp âm thanh.");
    } finally {
      setDeletingAssetId("");
    }
  };

  const handleDropAudio = (event: DragEvent<HTMLLabelElement>) => {
    event.preventDefault();
    setIsDragOver(false);
    const file = event.dataTransfer.files?.[0];
    if (file) {
      handleUploadAudioFile(file);
    }
  };

  const handleConvertSpeechToSpeech = async () => {
    if (!sourceBlob && !sourcePreviewUrl) {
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
      let audioPayload: Blob | null = sourceBlob;
      if (!audioPayload && sourcePreviewUrl) {
        const fetched = await fetch(sourcePreviewUrl);
        if (!fetched.ok) throw new Error("Không thể tải tệp âm thanh đã chọn để chuyển đổi.");
        audioPayload = await fetched.blob();
      }
      if (!audioPayload) {
        throw new Error("Vui lòng ghi âm hoặc tải lên tệp âm thanh trước.");
      }
      const res = await heygenApi.speechToSpeech(audioPayload, voiceId, {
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
          "w-full max-w-[560px] rounded-3xl border bg-surface-container-lowest p-7 shadow-2xl",
          HEYGEN_THEME.border,
        )}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h2
              id="voice-mirror-title"
              className="text-balance text-[28px]! font-bold! leading-tight! tracking-tight text-on-surface"
            >
              Phản chiếu giọng nói của bạn
            </h2>
            <p className="mt-2 text-pretty text-[15px] leading-relaxed text-on-surface-variant">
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
            className="flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-xl text-on-surface-variant transition-colors hover:bg-surface-container-low hover:text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <X className="size-5" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-5 grid grid-cols-2 rounded-2xl bg-surface-container-low p-1.5">
          <button
            type="button"
            aria-pressed={tab === "record"}
            onClick={() => setTab("record")}
            className={cn(
              "cursor-pointer rounded-xl py-2.5 text-[15px] font-medium transition-colors",
              tab === "record"
                ? "bg-surface-container-lowest font-semibold text-on-surface shadow-xs"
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
              "cursor-pointer rounded-xl py-2.5 text-[15px] font-medium transition-colors",
              tab === "upload"
                ? "bg-surface-container-lowest font-semibold text-on-surface shadow-xs"
                : "text-on-surface-variant hover:text-on-surface",
            )}
          >
            Tải lên âm thanh
          </button>
        </div>

        {tab === "record" ? (
          <div className="mt-6 space-y-5">
            {script.trim() ? (
              <div
                className={cn(
                  "max-h-40 overflow-y-auto rounded-2xl border bg-surface-container-low/40 p-4 text-[15px] leading-relaxed text-on-surface",
                  HEYGEN_THEME.border,
                )}
              >
                {script.trim()}
              </div>
            ) : null}

            <div className="flex flex-col items-center gap-4 py-4">
              <button
                type="button"
                aria-label={isRecording ? "Dừng ghi âm" : "Bắt đầu ghi âm"}
                onClick={() => void toggleRecording()}
                className={cn(
                  "flex size-16 cursor-pointer items-center justify-center rounded-full shadow-sm transition-transform duration-150 hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-surface",
                  isRecording ? "bg-error text-white" : "bg-error/90 text-white",
                )}
              >
                {isRecording ? (
                  <Square className="size-6 fill-current" aria-hidden="true" />
                ) : (
                  <span className="size-6 rounded-full bg-white/25" aria-hidden="true" />
                )}
              </button>

              {isRecording ? (
                <span className="text-sm font-medium tabular-nums text-error">
                  Đang ghi âm · {formatTimer(recordSeconds)}
                </span>
              ) : null}

              <div className="flex items-center gap-2">
                <Mic className="size-4 shrink-0 text-on-surface-variant" aria-hidden="true" />
                <HeyGenCustomSelect
                  ariaLabel="Chọn thiết bị micro"
                  value={selectedDeviceId}
                  onChange={setSelectedDeviceId}
                  pill
                  placement="top"
                  className="w-64"
                  menuClassName="left-1/2 w-80 -translate-x-1/2"
                  options={
                    devices.length === 0
                      ? [{ value: "", label: "Micro mặc định" }]
                      : devices.map((device, index) => ({
                        value: device.deviceId,
                        label: device.label || `Micro ${index + 1}`,
                      }))
                  }
                />
              </div>
            </div>

            {micError ? (
              <p role="alert" className="text-center text-sm text-error">
                {micError}
              </p>
            ) : null}
          </div>
        ) : (
          <div className="mt-5">
            <label
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragOver(true);
              }}
              onDragLeave={() => setIsDragOver(false)}
              onDrop={handleDropAudio}
              className={cn(
                "flex min-h-[168px] cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border border-dashed p-6 text-center transition-colors",
                isDragOver
                  ? "border-primary bg-primary/10"
                  : "border-primary/50 bg-primary/[0.03] hover:border-primary hover:bg-primary/[0.06]",
              )}
            >
              {isUploadingAsset ? (
                <LoaderCircle className="size-7 animate-spin text-primary motion-reduce:animate-none" aria-hidden="true" />
              ) : (
                <CloudUpload className="size-7 text-on-surface" strokeWidth={1.75} aria-hidden="true" />
              )}
              <span className="text-[15px] text-on-surface">
                <span className="font-semibold text-primary">Tải tệp lên</span> hoặc kéo thả vào đây
              </span>
              <span className="text-[13px] text-on-surface-variant">
                Âm thanh: MP3, WAV tối đa 100MB
              </span>
              <input
                type="file"
                accept="audio/*"
                className="sr-only"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  handleUploadAudioFile(file);
                  e.target.value = "";
                }}
              />
            </label>

            {micError ? (
              <p role="alert" className="mt-3 text-center text-sm text-error">
                {micError}
              </p>
            ) : null}

            {isLoadingAssets ? (
              <div className="mt-5 flex items-center justify-center gap-2 py-6 text-sm text-on-surface-variant">
                <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                <span>Đang tải danh sách âm thanh…</span>
              </div>
            ) : uploadedAssets.length > 0 ? (
              <div className="mt-5 max-h-[256px] space-y-2.5 overflow-y-auto pr-1">
                {uploadedAssets.map((asset) => {
                  const isSelected = selectedAssetId === asset.assetId;
                  const durationLabel = formatVoiceAssetDuration(assetDurations[asset.assetId]);
                  const dateLabel = formatVoiceAssetDate(asset.createdAt);
                  const metaLine = [durationLabel, dateLabel].filter(Boolean).join("  ");
                  return (
                    <div
                      key={asset.assetId}
                      role="button"
                      tabIndex={0}
                      onClick={() => handleSelectUploadedAsset(asset)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          handleSelectUploadedAsset(asset);
                        }
                      }}
                      className={cn(
                        "group relative flex cursor-pointer items-center gap-3.5 rounded-2xl px-4 py-3.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                        isSelected
                          ? "bg-primary/15"
                          : "bg-surface-container-low/70 hover:bg-primary/12",
                      )}
                    >
                      <AudioFileBadgeIcon label={getAudioBadgeExt(asset.name)} />
                      <div className="min-w-0 flex-1 pr-9">
                        <p className="truncate text-[15px] font-semibold text-on-surface">
                          {asset.name}
                        </p>
                        {metaLine ? (
                          <p className="mt-0.5 truncate text-[13px] tabular-nums text-on-surface-variant">
                            {metaLine}
                          </p>
                        ) : null}
                      </div>
                      <button
                        type="button"
                        aria-label={`Xóa ${asset.name}`}
                        disabled={deletingAssetId === asset.assetId}
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleDeleteUploadedAsset(asset);
                        }}
                        className={cn(
                          "absolute top-2.5 right-2.5 flex size-8 cursor-pointer items-center justify-center rounded-lg bg-surface-container-lowest text-on-surface-variant shadow-xs transition-opacity hover:text-error focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                          isSelected ? "opacity-100" : "opacity-0 group-hover:opacity-100",
                        )}
                      >
                        {deletingAssetId === asset.assetId ? (
                          <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                        ) : (
                          <Trash2 className="size-4" aria-hidden="true" />
                        )}
                      </button>
                    </div>
                  );
                })}
              </div>
            ) : null}
          </div>
        )}

        {sourcePreviewUrl ? (
          <div className={cn("mt-5 space-y-3 rounded-2xl border bg-surface-container-low/50 p-3.5", HEYGEN_THEME.border)}>
            <div className="flex items-center justify-between gap-2">
              <p className="truncate text-sm font-medium text-on-surface">Bản gốc: {audioLabel}</p>
              <label className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 text-xs text-on-surface-variant">
                <input
                  type="checkbox"
                  checked={removeNoise}
                  onChange={(e) => setRemoveNoise(e.target.checked)}
                  className="accent-primary"
                />
                Lọc tạp âm
              </label>
            </div>
            <audio controls src={sourcePreviewUrl} className="h-9 w-full" />
            <button
              type="button"
              disabled={isConverting || !voiceId}
              onClick={() => void handleConvertSpeechToSpeech()}
              className="flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-primary px-4 text-sm font-medium text-on-primary transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              {isConverting ? (
                <>
                  <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                  <span>Đang chuyển sang giọng {voiceName}…</span>
                </>
              ) : (
                <span>Chuyển sang giọng {voiceName}</span>
              )}
            </button>
          </div>
        ) : null}

        {convertedAudioUrl ? (
          <div className="mt-3 space-y-1.5 rounded-2xl border border-primary/40 bg-primary/8 p-3.5">
            <p className="text-sm font-semibold text-primary">
              Đã tạo giọng phản chiếu ({voiceName}) — sẵn sàng tạo video
            </p>
            <audio controls src={convertedAudioUrl} className="h-9 w-full" />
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
                <span className="block text-xs font-medium text-on-surface-variant">
                  Ngôn ngữ
                </span>
                <HeyGenCustomSelect
                  ariaLabel="Ngôn ngữ"
                  value={draft.language}
                  onChange={(next) => setDraft((prev) => ({ ...prev, language: next }))}
                  options={MODAL_VOICE_LANGUAGES.map((lang) => ({ value: lang, label: lang }))}
                />
              </div>

              <div className="space-y-1">
                <span className="block text-xs font-medium text-on-surface-variant">
                  Giọng vùng miền
                </span>
                <HeyGenCustomSelect
                  ariaLabel="Giọng vùng miền"
                  value={draft.accent}
                  onChange={(next) => setDraft((prev) => ({ ...prev, accent: next }))}
                  options={[{ value: "original", label: "Giọng gốc" }]}
                />
              </div>
            </div>

            <div className={cn("divide-y divide-outline-variant/60 overflow-visible rounded-xl border bg-surface-container-lowest", HEYGEN_THEME.border)}>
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
                          <span className="text-xs font-medium text-on-surface-variant">
                            Mẫu
                          </span>
                          <HeyGenCustomSelect
                            ariaLabel="Mẫu giọng nói"
                            value={draft.model}
                            onChange={(next) => setDraft((prev) => ({ ...prev, model: next }))}
                            options={availableModels.map((model) => ({ value: model.id, label: model.label }))}
                          />
                        </div>

                        {engine.id === "heygen" ? (
                          <>
                            <div className="grid grid-cols-[96px_minmax(0,1fr)] items-center gap-2">
                              <span className="text-xs font-medium text-on-surface-variant">
                                Giọng điệu
                              </span>
                              <HeyGenCustomSelect
                                ariaLabel="Giọng điệu"
                                value={draft.tone}
                                onChange={(next) => setDraft((prev) => ({ ...prev, tone: next }))}
                                options={HEYGEN_VOICE_DELIVERY_PRESETS.map((preset) => ({
                                  value: preset.id,
                                  label: preset.label,
                                }))}
                              />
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
                            <span className="text-xs font-medium text-on-surface-variant">
                              Ổn định
                            </span>
                            <HeyGenCustomSelect
                              ariaLabel="Ổn định"
                              value={draft.stability}
                              onChange={(next) =>
                                setDraft((prev) => ({
                                  ...prev,
                                  stability: next as ElevenLabsStabilityPreset,
                                }))
                              }
                              options={ELEVENLABS_STABILITY_OPTIONS.map((opt) => ({
                                value: opt.id,
                                label: opt.label,
                              }))}
                            />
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
