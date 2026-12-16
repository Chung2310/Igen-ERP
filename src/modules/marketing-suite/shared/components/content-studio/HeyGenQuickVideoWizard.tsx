/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CloudUpload,
  Download,
  ExternalLink,
  Hand,
  Home,
  Image as ImageIcon,
  LoaderCircle,
  Lock,
  Mic,
  Pause,
  Pencil,
  Play,
  Plus,
  RectangleHorizontal,
  RectangleVertical,
  ScanFace,
  Shirt,
  UserRound,
  X,
} from "lucide-react";
import { cn } from "../../../../student-management/lib/utils";
import {
  heygenApi,
  type HeyGenAvatarGroup,
  type HeyGenLibraryItem,
} from "../../api/heygen";
import {
  HEYGEN_MODEL_OPTIONS,
  HEYGEN_VOICE_ENGINES,
  HEYGEN_VOICE_MODELS,
  type HeyGenVoiceEngineId,
} from "./heygenTheme";
import { toast } from "../../../../../pages/Toast";

type WizardStep = 1 | "edit-look" | 2 | 3 | "generating" | "ready";
type ScriptInputTab = "write" | "upload" | "record";
type DeliverySubView = "main" | "gesture" | "voice" | "speed" | "model";
type EditLookSection = "outfit" | "background" | "appearance" | null;
type GestureIntensity = "subtle" | "strong";
type AvatarModelFamily = "avatar6" | "avatar3";
type Avatar6Tier = "standard" | "pro";
type VideoResolutionOption = "720p" | "1080p";

const OUTFIT_PRESETS = ["Áo thun trắng", "Áo cổ lọ đen", "Áo khoác denim", "Len màu kem"];
const BACKGROUND_PRESETS = ["Văn phòng hiện đại", "Studio ấm", "Quán cà phê", "Bên bờ biển"];
const APPEARANCE_PRESETS = ["Tóc buộc gọn ra sau", "Gợn sóng nhẹ", "Trang điểm tự nhiên", "Thêm kính"];

const GESTURE_STYLES = [
  { id: "none", label: "Không có kiểu", subtitle: "Chỉ dựa trên cảnh quay", prompt: "", deliveryPreset: "" },
  { id: "auto", label: "Tự động", subtitle: "AI tự điều chỉnh cử chỉ theo kịch bản", prompt: "Natural expressive gestures matching the script", deliveryPreset: "natural" },
  { id: "friendly", label: "Thân thiện", subtitle: "Ấm áp, gần gũi và cởi mở", prompt: "Warm, friendly smile with open welcoming hand gestures", deliveryPreset: "friendly" },
  { id: "confident", label: "Tự tin", subtitle: "Dứt khoát, chuyên nghiệp và thuyết phục", prompt: "Confident posture with steady, assertive hand gestures", deliveryPreset: "confident" },
  { id: "excited", label: "Hào hứng", subtitle: "Năng lượng cao, sôi nổi và cuốn hút", prompt: "Energetic, enthusiastic expressions and lively hand movements", deliveryPreset: "excited" },
  { id: "sincere", label: "Chân thành", subtitle: "Nhẹ nhàng, đáng tin cậy và đồng cảm", prompt: "Sincere, empathetic expression with gentle reassuring gestures", deliveryPreset: "calm" },
  { id: "relaxed", label: "Thoải mái", subtitle: "Tự nhiên, thư giãn như trò chuyện", prompt: "Relaxed, casual conversational posture and subtle gestures", deliveryPreset: "calm" },
  { id: "custom", label: "Tùy chỉnh", subtitle: "Tự mô tả cử chỉ và giọng điệu mong muốn", prompt: "", deliveryPreset: "" },
] as const;

const RECORDED_SPEED_OPTIONS = [
  { value: 0.8, label: "Chậm hơn nhiều" },
  { value: 0.9, label: "Chậm hơn một chút" },
  { value: 1.0, label: "Mặc định" },
  { value: 1.1, label: "Nhanh hơn một chút" },
  { value: 1.2, label: "Nhanh hơn nhiều" },
] as const;

const VOICE_WAVEFORM_BARS = [
  6, 10, 14, 9, 18, 12, 8, 16, 22, 14, 10, 20, 15, 9, 24, 18, 12, 16,
  21, 13, 9, 19, 23, 15, 11, 17, 13, 8, 15, 19, 12, 9, 14, 10, 7, 5,
];

function formatAudioClock(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return "0:00";
  const rounded = Math.round(sec);
  const m = Math.floor(rounded / 60);
  const s = rounded % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

function HeyGenAvatar6Orb({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-full bg-[radial-gradient(circle_at_30%_25%,#bae6fd_0%,#38bdf8_38%,#0369a1_78%,#0c4a6e_100%)] font-bold text-white shadow-[inset_0_1px_2px_rgba(255,255,255,0.65),0_2px_6px_rgba(2,132,199,0.28)]",
        className ?? "size-9 text-sm",
      )}
    >
      6
    </span>
  );
}

function HeyGenAvatar3Orb({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-full bg-[radial-gradient(circle_at_30%_25%,#fef9c3_0%,#fde68a_45%,#d4b483_85%,#b89563_100%)] text-white shadow-[inset_0_1px_2px_rgba(255,255,255,0.75)]",
        className ?? "size-9",
      )}
    >
      <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M18.178 8c5.096 0 5.096 8 0 8-5.095 0-7.133-8-12.739-8-4.585 0-4.585 8 0 8 5.606 0 7.644-8 12.74-8z" />
      </svg>
    </span>
  );
}

function HeyGenCyanWaveIcon({ className }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 22" className={className ?? "size-5"} fill="none">
      <rect x="2" y="9" width="2.2" height="4" rx="1.1" fill="#0EA5C6" />
      <rect x="6.5" y="5.5" width="2.2" height="11" rx="1.1" fill="#0EA5C6" />
      <rect x="11" y="3" width="2.2" height="16" rx="1.1" fill="#0EA5C6" />
      <rect x="15.5" y="6.5" width="2.2" height="9" rx="1.1" fill="#0EA5C6" />
      <rect x="20" y="9" width="2.2" height="4" rx="1.1" fill="#0EA5C6" />
    </svg>
  );
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Không thể đọc tệp ảnh."));
    reader.readAsDataURL(file);
  });
}

function encodeAudioBufferToWav(buffer: AudioBuffer): { blob: Blob; peak: number } {
  const numChannels = buffer.numberOfChannels;
  const sampleRate = buffer.sampleRate;
  const length = buffer.length;
  const mono = new Float32Array(length);
  let peak = 0;

  for (let i = 0; i < length; i++) {
    let sum = 0;
    for (let ch = 0; ch < numChannels; ch++) {
      sum += buffer.getChannelData(ch)[i] ?? 0;
    }
    const sample = Math.max(-1, Math.min(1, sum / Math.max(1, numChannels)));
    mono[i] = sample;
    const abs = Math.abs(sample);
    if (abs > peak) peak = abs;
  }

  const dataLength = length * 2;
  const arrayBuffer = new ArrayBuffer(44 + dataLength);
  const view = new DataView(arrayBuffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, "RIFF");
  view.setUint32(4, 36 + dataLength, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, "data");
  view.setUint32(40, dataLength, true);

  let offset = 44;
  const gain = peak >= 0.003 && peak < 0.85 ? Math.min(12, 0.85 / peak) : 1;
  for (let i = 0; i < length; i++) {
    const s = Math.max(-1, Math.min(1, (mono[i] ?? 0) * gain));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    offset += 2;
  }

  return {
    blob: new Blob([arrayBuffer], { type: "audio/wav" }),
    peak,
  };
}

function HeyGenFitFrameIcon({ className }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <rect x="3.5" y="5" width="17" height="14" rx="2.5" />
      <line x1="8.5" y1="5" x2="8.5" y2="19" />
      <line x1="15.5" y1="5" x2="15.5" y2="19" />
    </svg>
  );
}

function HeyGenFillFrameIcon({ className }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <path d="M4 9V6.5A2.5 2.5 0 0 1 6.5 4H9" />
      <path d="M15 4h2.5A2.5 2.5 0 0 1 20 6.5V9" />
      <path d="M20 15v2.5a2.5 2.5 0 0 1-2.5 2.5H15" />
      <path d="M9 20H6.5A2.5 2.5 0 0 1 4 17.5V15" />
    </svg>
  );
}

function HeyGenSparkleIcon({ className }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" fill="currentColor" className={className}>
      <path d="M9.2 3.2C9.5 6.8 10.7 8.0 14.3 8.3C10.7 8.6 9.5 9.8 9.2 13.4C8.9 9.8 7.7 8.6 4.1 8.3C7.7 8.0 8.9 6.8 9.2 3.2Z" />
      <path d="M14.8 11.4C15.0 13.2 15.6 13.8 17.4 14.0C15.6 14.2 15.0 14.8 14.8 16.6C14.6 14.8 14.0 14.2 12.2 14.0C14.0 13.8 14.6 13.2 14.8 11.4Z" />
      <circle cx="5.2" cy="14.6" r="1.15" />
    </svg>
  );
}

function HeyGen3DPrismSpinner() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 120 120"
      className="heygen-3d-prism size-20"
    >
      <defs>
        <linearGradient id="heygen-prism-top" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#c084fc" />
          <stop offset="45%" stopColor="#38bdf8" />
          <stop offset="100%" stopColor="#2dd4bf" />
        </linearGradient>
        <linearGradient id="heygen-prism-bottom" x1="100%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="#38bdf8" />
          <stop offset="50%" stopColor="#818cf8" />
          <stop offset="100%" stopColor="#d8b4fe" />
        </linearGradient>
        <linearGradient id="heygen-prism-edge" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.9" />
          <stop offset="100%" stopColor="#38bdf8" stopOpacity="0.25" />
        </linearGradient>
      </defs>
      {/* Top iridescent rounded triangle */}
      <path
        d="M52 16 C56 10 66 10 70 16 L95 45 C99 51 95 58 88 58 L61 60 C55 60 51 55 53 49 L52 16 Z"
        fill="url(#heygen-prism-top)"
        stroke="url(#heygen-prism-edge)"
        strokeWidth="1.5"
      />
      {/* Bottom iridescent rounded triangle */}
      <path
        d="M68 104 C64 110 54 110 50 104 L25 75 C21 69 25 62 32 62 L59 60 C65 60 69 65 67 71 L68 104 Z"
        fill="url(#heygen-prism-bottom)"
        stroke="url(#heygen-prism-edge)"
        strokeWidth="1.5"
      />
    </svg>
  );
}

export function HeyGenQuickVideoWizard({
  initialAvatarId,
  avatars,
  avatarGroups,
  voices,
  personalVoices,
  initialScript = "",
  initialAspectRatio = "9:16",
  onBackHome,
  onEditAppearance,
  onOpenFullEditor,
  onVideoCreated,
  onDownloadVideo,
}: {
  initialAvatarId: string;
  avatars: HeyGenLibraryItem[];
  avatarGroups: HeyGenAvatarGroup[];
  voices: HeyGenLibraryItem[];
  personalVoices: HeyGenLibraryItem[];
  initialScript?: string;
  initialAspectRatio?: "16:9" | "9:16" | "1:1";
  onBackHome: () => void;
  onEditAppearance: (groupId: string) => void;
  onOpenFullEditor: (state: { avatarId: string; script: string; aspectRatio: "16:9" | "9:16" | "1:1"; voiceId: string; modelId: string }) => void;
  onVideoCreated: () => Promise<void> | void;
  onDownloadVideo: (item: { videoId: string; url: string; title: string }) => Promise<void> | void;
}) {
  const initialLook = useMemo(
    () => avatars.find((a) => a.id === initialAvatarId) ?? avatars.find((a) => a.groupId === initialAvatarId) ?? avatars[0],
    [avatars, initialAvatarId],
  );
  const initialGroupId = initialLook?.groupId || avatarGroups[0]?.id || "";

  const [step, setStep] = useState<WizardStep>(1);
  const [transitionDir, setTransitionDir] = useState<"forward" | "back">("forward");
  const [selectedGroupId, setSelectedGroupId] = useState<string>(initialGroupId);
  const [selectedAvatarId, setSelectedAvatarId] = useState<string>(initialLook?.id || initialAvatarId);
  const [isGroupDropdownOpen, setIsGroupDropdownOpen] = useState(false);
  const [showAllGroupLooks, setShowAllGroupLooks] = useState(false);
  const [aspectRatio, setAspectRatio] = useState<"16:9" | "9:16">("9:16");
  const [frameFit, setFrameFit] = useState<"cover" | "contain">("cover");
  const [createdInlineLooks, setCreatedInlineLooks] = useState<HeyGenLibraryItem[]>([]);

  // Inline Step 1.5: Edit Appearance (Chỉnh sửa diện mạo)
  const [editLookSection, setEditLookSection] = useState<EditLookSection>(null);
  const [editOutfitPrompt, setEditOutfitPrompt] = useState("");
  const [editBgPrompt, setEditBgPrompt] = useState("");
  const [editAppearancePrompt, setEditAppearancePrompt] = useState("");
  const [editOutfitFile, setEditOutfitFile] = useState<File | null>(null);
  const [editBgFile, setEditBgFile] = useState<File | null>(null);
  const [isGeneratingInlineLook, setIsGeneratingInlineLook] = useState(false);
  const [inlineLookProgress, setInlineLookProgress] = useState(0);

  // Step 2: Script / Audio
  const [scriptTab, setScriptTab] = useState<ScriptInputTab>("write");
  const [script, setScript] = useState(initialScript);
  const [isAiWriterOpen, setIsAiWriterOpen] = useState(false);
  const [aiTopic, setAiTopic] = useState("");
  const [isGeneratingScript, setIsGeneratingScript] = useState(false);
  const [uploadedAudioFile, setUploadedAudioFile] = useState<File | null>(null);
  const [uploadedAudioPreviewUrl, setUploadedAudioPreviewUrl] = useState("");
  const [isTranscribingAudio, setIsTranscribingAudio] = useState(false);
  const transcribeSeqRef = useRef(0);
  const [isRecording, setIsRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [micLevel, setMicLevel] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<number | null>(null);
  const recordAudioCtxRef = useRef<AudioContext | null>(null);
  const recordRafRef = useRef<number | null>(null);
  const scriptTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  // Step 3: Delivery (HeyGen 3 sub-views: Cử chỉ và giọng điệu, Giọng nói, Mẫu avatar)
  const [deliverySubView, setDeliverySubView] = useState<DeliverySubView>("main");
  const [deliverySubDir, setDeliverySubDir] = useState<"forward" | "back">("forward");
  const allVoices = useMemo(() => {
    const seen = new Set<string>();
    const combined: HeyGenLibraryItem[] = [];
    for (const v of [...personalVoices, ...voices]) {
      if (!v?.id || seen.has(v.id)) continue;
      seen.add(v.id);
      combined.push(v);
    }
    return combined;
  }, [personalVoices, voices]);

  const activeGroup = useMemo(
    () => avatarGroups.find((g) => g.id === selectedGroupId) ?? avatarGroups[0],
    [avatarGroups, selectedGroupId],
  );

  // Committed Step 3 settings
  const [gestureIntensity, setGestureIntensity] = useState<GestureIntensity>("subtle");
  const [gestureStyleId, setGestureStyleId] = useState<string>("none");
  const [customMotionPrompt, setCustomMotionPrompt] = useState("");
  const [selectedVoiceId, setSelectedVoiceId] = useState<string>(() => {
    const groupDefault = avatarGroups.find((g) => g.id === initialGroupId)?.defaultVoiceId;
    return groupDefault || personalVoices[0]?.id || voices[0]?.id || "";
  });
  const [voiceEngine, setVoiceEngine] = useState<HeyGenVoiceEngineId>("heygen");
  const [voiceModel, setVoiceModel] = useState<string>("heygen-voice-1");
  const [voiceSpeed, setVoiceSpeed] = useState(1.0);
  const [voicePitch, setVoicePitch] = useState(0);
  const [avatarModelFamily, setAvatarModelFamily] = useState<AvatarModelFamily>("avatar6");
  const [avatar6Tier, setAvatar6Tier] = useState<Avatar6Tier>("standard");
  const [videoResolution, setVideoResolution] = useState<VideoResolutionOption>("1080p");

  // Draft state inside Step 3 sub-views (committed on "Áp dụng thay đổi")
  const [draftGestureIntensity, setDraftGestureIntensity] = useState<GestureIntensity>("subtle");
  const [draftGestureStyleId, setDraftGestureStyleId] = useState<string>("none");
  const [draftCustomMotionPrompt, setDraftCustomMotionPrompt] = useState("");
  const [draftVoiceId, setDraftVoiceId] = useState<string>("");
  const [draftVoiceEngine, setDraftVoiceEngine] = useState<HeyGenVoiceEngineId>("heygen");
  const [draftVoiceModel, setDraftVoiceModel] = useState<string>("heygen-voice-1");
  const [draftVoiceSpeed, setDraftVoiceSpeed] = useState(1.0);
  const [draftVoicePitch, setDraftVoicePitch] = useState(0);
  const [isVoiceDropdownOpen, setIsVoiceDropdownOpen] = useState(false);
  const [isVoiceAdvancedOpen, setIsVoiceAdvancedOpen] = useState(false);
  const [draftAvatarModelFamily, setDraftAvatarModelFamily] = useState<AvatarModelFamily>("avatar6");
  const [draftAvatar6Tier, setDraftAvatar6Tier] = useState<Avatar6Tier>("standard");
  const [draftVideoResolution, setDraftVideoResolution] = useState<VideoResolutionOption>("1080p");

  // TTS audio preview in Step 3
  const [ttsPreviewUrl, setTtsPreviewUrl] = useState("");
  const [audioCurrentTime, setAudioCurrentTime] = useState(0);
  const [audioDuration, setAudioDuration] = useState(0);
  const [isGeneratingTtsPreview, setIsGeneratingTtsPreview] = useState(false);
  const [isPlayingPreview, setIsPlayingPreview] = useState(false);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);

  // Step 4 & 5: Video generation
  const [generatingStageIndex, setGeneratingStageIndex] = useState(0);
  const [generationError, setGenerationError] = useState("");
  const [createdVideoId, setCreatedVideoId] = useState("");
  const [createdVideoUrl, setCreatedVideoUrl] = useState("");
  const pollCancelledRef = useRef(false);

  const groupLooks = useMemo(() => {
    const merged = [...createdInlineLooks, ...avatars];
    const seen = new Set<string>();
    const filtered = merged.filter((a) => {
      if (a.groupId !== selectedGroupId || !a.previewImage || seen.has(a.id)) return false;
      seen.add(a.id);
      return true;
    });
    if (filtered.length > 0) return filtered;
    const single = merged.find((a) => a.id === selectedAvatarId);
    return single ? [single] : [];
  }, [avatars, createdInlineLooks, selectedGroupId, selectedAvatarId]);

  const activeLook = useMemo(
    () => groupLooks.find((l) => l.id === selectedAvatarId) ?? groupLooks[0] ?? initialLook,
    [groupLooks, selectedAvatarId, initialLook],
  );

  const selectedVoice = useMemo(
    () => allVoices.find((v) => v.id === selectedVoiceId) ?? allVoices[0],
    [allVoices, selectedVoiceId],
  );

  const draftVoice = useMemo(
    () => allVoices.find((v) => v.id === draftVoiceId) ?? selectedVoice,
    [allVoices, draftVoiceId, selectedVoice],
  );

  const activeGestureStyle = useMemo(
    () => GESTURE_STYLES.find((g) => g.id === gestureStyleId) ?? GESTURE_STYLES[0],
    [gestureStyleId],
  );

  const draftGestureStyle = useMemo(
    () => GESTURE_STYLES.find((g) => g.id === draftGestureStyleId) ?? GESTURE_STYLES[0],
    [draftGestureStyleId],
  );

  const resolvedEngineType = useMemo(() => {
    if (avatarModelFamily === "avatar3") return "avatar_iii" as const;
    return avatar6Tier === "pro" ? ("heygen-avatar-6" as const) : ("heygen-avatar-6-turbo" as const);
  }, [avatarModelFamily, avatar6Tier]);

  const resolvedModelDisplayLabel = useMemo(() => {
    if (avatarModelFamily === "avatar3") return "Avatar III";
    const tierLabel = avatar6Tier === "pro" ? "Pro" : "Tiêu chuẩn";
    return `Avatar 6 · ${tierLabel}`;
  }, [avatarModelFamily, avatar6Tier]);

  const resolvedFullEditorModelId = useMemo(() => {
    const matched = HEYGEN_MODEL_OPTIONS.find((m) => m.engineType === resolvedEngineType);
    return matched?.id ?? "Tiêu chuẩn";
  }, [resolvedEngineType]);

  const openDeliverySubView = (view: Exclude<DeliverySubView, "main">) => {
    setDeliverySubDir("forward");
    if (view === "gesture") {
      setDraftGestureIntensity(gestureIntensity);
      setDraftGestureStyleId(gestureStyleId);
      setDraftCustomMotionPrompt(customMotionPrompt);
    } else if (view === "voice") {
      setDraftVoiceId(selectedVoice?.id || selectedVoiceId);
      setDraftVoiceEngine(voiceEngine);
      setDraftVoiceModel(voiceModel);
      setDraftVoiceSpeed(voiceSpeed);
      setDraftVoicePitch(voicePitch);
      setIsVoiceDropdownOpen(false);
      setIsVoiceAdvancedOpen(false);
    } else if (view === "speed") {
      setDraftVoiceSpeed(voiceSpeed);
    } else if (view === "model") {
      setDraftAvatarModelFamily(avatarModelFamily);
      setDraftAvatar6Tier(avatar6Tier);
      setDraftVideoResolution(videoResolution);
    }
    setDeliverySubView(view);
  };

  const closeDeliverySubView = () => {
    setDeliverySubDir("back");
    setDeliverySubView("main");
  };

  const isGestureDirty =
    draftGestureIntensity !== gestureIntensity ||
    draftGestureStyleId !== gestureStyleId ||
    draftCustomMotionPrompt.trim() !== customMotionPrompt.trim();

  const isVoiceDirty =
    (draftVoiceId || selectedVoiceId) !== selectedVoiceId ||
    draftVoiceEngine !== voiceEngine ||
    draftVoiceModel !== voiceModel ||
    draftVoiceSpeed !== voiceSpeed ||
    draftVoicePitch !== voicePitch;

  const isSpeedDirty = draftVoiceSpeed !== voiceSpeed;

  const isModelDirty =
    draftAvatarModelFamily !== avatarModelFamily ||
    draftAvatar6Tier !== avatar6Tier ||
    draftVideoResolution !== videoResolution;

  useEffect(() => {
    if (activeGroup?.defaultVoiceId && allVoices.some((v) => v.id === activeGroup.defaultVoiceId)) {
      setSelectedVoiceId(activeGroup.defaultVoiceId);
    }
  }, [activeGroup?.id, activeGroup?.defaultVoiceId, allVoices]);

  useEffect(() => {
    return () => {
      if (uploadedAudioPreviewUrl) URL.revokeObjectURL(uploadedAudioPreviewUrl);
    };
  }, [uploadedAudioPreviewUrl]);

  useEffect(() => {
    return () => {
      pollCancelledRef.current = true;
      if (recordTimerRef.current) window.clearInterval(recordTimerRef.current);
      if (recordRafRef.current) window.cancelAnimationFrame(recordRafRef.current);
      if (recordAudioCtxRef.current) {
        void recordAudioCtxRef.current.close().catch(() => { });
      }
      if (previewAudioRef.current) {
        previewAudioRef.current.pause();
      }
    };
  }, []);

  useEffect(() => {
    if (step !== "generating") return;
    setGeneratingStageIndex(0);
    const timer = window.setInterval(() => {
      setGeneratingStageIndex((prev) => (prev + 1) % 3);
    }, 4500);
    return () => window.clearInterval(timer);
  }, [step]);

  const goStep = (next: WizardStep, dir: "forward" | "back") => {
    setTransitionDir(dir);
    setStep(next);
  };

  const handleSelectAudioFile = (file: File, knownDuration?: number) => {
    const nextUrl = URL.createObjectURL(file);
    setUploadedAudioFile(file);
    setUploadedAudioPreviewUrl(nextUrl);
    setTtsPreviewUrl("");
    setAudioCurrentTime(0);
    if (typeof knownDuration === "number" && Number.isFinite(knownDuration) && knownDuration > 0) {
      setAudioDuration(knownDuration);
    } else {
      const probe = new Audio(nextUrl);
      probe.onloadedmetadata = () => {
        if (Number.isFinite(probe.duration) && probe.duration > 0) {
          setAudioDuration(probe.duration);
        }
      };
    }

    // Auto-transcribe spoken audio onto the folded paper (matching HeyGen)
    const seq = ++transcribeSeqRef.current;
    setIsTranscribingAudio(true);
    void heygenApi
      .transcribeAudio(file)
      .then((res) => {
        if (transcribeSeqRef.current !== seq) return;
        if (res.text) {
          setScript(res.text);
        }
      })
      .catch(() => {
        // Keep audio file usable even if STT fails
      })
      .finally(() => {
        if (transcribeSeqRef.current === seq) {
          setIsTranscribingAudio(false);
        }
      });
  };

  const handleClearAudio = () => {
    transcribeSeqRef.current += 1;
    setIsTranscribingAudio(false);
    if (previewAudioRef.current) {
      previewAudioRef.current.pause();
    }
    setIsPlayingPreview(false);
    setUploadedAudioFile(null);
    setUploadedAudioPreviewUrl("");
    setTtsPreviewUrl("");
    setAudioCurrentTime(0);
    setAudioDuration(0);
  };

  const stopRecordingMeter = () => {
    if (recordRafRef.current) {
      window.cancelAnimationFrame(recordRafRef.current);
      recordRafRef.current = null;
    }
    if (recordAudioCtxRef.current) {
      void recordAudioCtxRef.current.close().catch(() => { });
      recordAudioCtxRef.current = null;
    }
    setMicLevel(0);
  };

  const handleToggleRecording = async () => {
    if (isRecording) {
      const recorder = mediaRecorderRef.current;
      if (recorder && recorder.state !== "inactive") {
        recorder.stop();
      }
      setIsRecording(false);
      stopRecordingMeter();
      if (recordTimerRef.current) {
        window.clearInterval(recordTimerRef.current);
        recordTimerRef.current = null;
      }
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      const activeMicLabel = stream.getAudioTracks()[0]?.label || "Micro mặc định";

      const preferredTypes = [
        "audio/webm;codecs=opus",
        "audio/webm",
        "audio/mp4",
        "audio/ogg;codecs=opus",
      ];
      const supportedMimeType =
        typeof MediaRecorder !== "undefined" && typeof MediaRecorder.isTypeSupported === "function"
          ? preferredTypes.find((t) => MediaRecorder.isTypeSupported(t)) || ""
          : "";

      const recorder = supportedMimeType
        ? new MediaRecorder(stream, { mimeType: supportedMimeType })
        : new MediaRecorder(stream);

      recordChunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) recordChunksRef.current.push(e.data);
      };

      // Live microphone volume meter
      try {
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const audioCtx = new AudioCtx();
        recordAudioCtxRef.current = audioCtx;
        const source = audioCtx.createMediaStreamSource(stream);
        const analyser = audioCtx.createAnalyser();
        analyser.fftSize = 256;
        source.connect(analyser);
        const data = new Uint8Array(analyser.frequencyBinCount);
        const tick = () => {
          analyser.getByteTimeDomainData(data);
          let sumSq = 0;
          for (let i = 0; i < data.length; i++) {
            const norm = ((data[i] ?? 128) - 128) / 128;
            sumSq += norm * norm;
          }
          const rms = Math.sqrt(sumSq / data.length);
          setMicLevel(Math.min(1, rms * 5.5));
          recordRafRef.current = window.requestAnimationFrame(tick);
        };
        recordRafRef.current = window.requestAnimationFrame(tick);
      } catch {
        // Ignore meter failure; recording still works
      }

      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        stopRecordingMeter();
        const actualMime = recorder.mimeType || supportedMimeType || "audio/webm";
        const rawBlob = new Blob(recordChunksRef.current, { type: actualMime });
        if (rawBlob.size === 0) {
          toast.error("Không thu được dữ liệu âm thanh. Vui lòng thử ghi lại.");
          return;
        }

        // Convert to standard 16-bit PCM WAV so playback & HeyGen upload work reliably
        void (async () => {
          try {
            const arrayBuf = await rawBlob.arrayBuffer();
            const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
            const decodeCtx = new AudioCtx();
            try {
              const decoded = await decodeCtx.decodeAudioData(arrayBuf.slice(0));
              const { blob: wavBlob, peak } = encodeAudioBufferToWav(decoded);
              const wavFile = new File([wavBlob], `ghi-am-${Date.now()}.wav`, { type: "audio/wav" });
              handleSelectAudioFile(wavFile, decoded.duration);
              if (peak < 0.005) {
                toast.warning(
                  `Micro "${activeMicLabel}" đang không thu được tiếng. Hãy kiểm tra thiết bị micro trong cài đặt trình duyệt hoặc Windows.`,
                );
              }
            } finally {
              await decodeCtx.close().catch(() => { });
            }
          } catch {
            const ext = actualMime.includes("mp4") ? "m4a" : actualMime.includes("ogg") ? "ogg" : "webm";
            const fallbackFile = new File([rawBlob], `ghi-am-${Date.now()}.${ext}`, { type: actualMime });
            handleSelectAudioFile(fallbackFile);
          }
        })();
      };

      mediaRecorderRef.current = recorder;
      recorder.start(250);
      setRecordSeconds(0);
      setIsRecording(true);
      recordTimerRef.current = window.setInterval(() => {
        setRecordSeconds((s) => s + 1);
      }, 1000);
    } catch {
      toast.error("Không thể truy cập micro. Vui lòng cấp quyền micro cho trình duyệt.");
    }
  };

  const handleAiWriteScript = async () => {
    const trimmed = aiTopic.trim();
    if (!trimmed) {
      toast.warning("Hãy nhập chủ đề để AI viết kịch bản.");
      return;
    }
    setIsGeneratingScript(true);
    try {
      const res = await heygenApi.generateVideoScript({
        topic: trimmed,
        avatarName: activeGroup?.name || activeLook?.name || "",
        existingScript: script.trim() || undefined,
      });
      setScript(res.script);
      setIsAiWriterOpen(false);
      setAiTopic("");
      toast.success("Đã tạo kịch bản tự động!");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Không thể tạo kịch bản tự động.");
    } finally {
      setIsGeneratingScript(false);
    }
  };

  const handleToggleTtsPreview = async (overrideVoiceId?: string, overrideSpeed?: number) => {
    const targetVoiceId = overrideVoiceId || selectedVoice?.id || "";
    const targetSpeed = overrideSpeed ?? voiceSpeed;
    const isCustomOverride = Boolean(overrideVoiceId || overrideSpeed !== undefined);
    const existingUrl = !isCustomOverride ? (uploadedAudioPreviewUrl || ttsPreviewUrl) : "";

    if (isPlayingPreview && previewAudioRef.current) {
      previewAudioRef.current.pause();
      setIsPlayingPreview(false);
      return;
    }

    const bindAndPlay = async (url: string) => {
      if (previewAudioRef.current) {
        previewAudioRef.current.pause();
      }
      const audio = new Audio(url);
      audio.playbackRate = targetSpeed;
      previewAudioRef.current = audio;
      audio.onloadedmetadata = () => {
        if (Number.isFinite(audio.duration)) setAudioDuration(audio.duration);
      };
      audio.ontimeupdate = () => {
        setAudioCurrentTime(audio.currentTime);
        if (Number.isFinite(audio.duration) && audio.duration > 0) {
          setAudioDuration(audio.duration);
        }
      };
      audio.onended = () => {
        setIsPlayingPreview(false);
        setAudioCurrentTime(0);
      };
      audio.onerror = () => setIsPlayingPreview(false);
      setIsPlayingPreview(true);
      await audio.play().catch(() => setIsPlayingPreview(false));
    };

    if (existingUrl) {
      await bindAndPlay(existingUrl);
      return;
    }
    const spokenText = script.trim();
    if (!spokenText || !targetVoiceId) return;
    setIsGeneratingTtsPreview(true);
    try {
      const res = await heygenApi.previewVoiceTts({
        voiceId: targetVoiceId,
        text: spokenText,
        speed: targetSpeed,
      });
      if (!overrideVoiceId || overrideVoiceId === selectedVoice?.id) {
        setTtsPreviewUrl(res.audioUrl);
      }
      await bindAndPlay(res.audioUrl);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Không thể nghe thử giọng nói.");
    } finally {
      setIsGeneratingTtsPreview(false);
    }
  };

  const handleGenerateVideo = async () => {
    const avatarIdToUse = activeLook?.id || selectedAvatarId;
    if (!avatarIdToUse) {
      toast.error("Vui lòng chọn diện mạo avatar.");
      return;
    }
    const hasAudio = Boolean(uploadedAudioFile);
    if (!hasAudio && !script.trim()) {
      toast.error("Vui lòng nhập kịch bản hoặc tải tệp âm thanh.");
      return;
    }

    setGenerationError("");
    setCreatedVideoId("");
    setCreatedVideoUrl("");
    pollCancelledRef.current = false;
    setDeliverySubView("main");
    goStep("generating", "forward");

    try {
      let uploadedAudioUrl = "";
      if (uploadedAudioFile) {
        const asset = await heygenApi.uploadAsset(uploadedAudioFile, "voice_recording");
        uploadedAudioUrl = asset.url;
      }

      const finalMotionPrompt =
        gestureStyleId === "custom"
          ? customMotionPrompt.trim()
          : activeGestureStyle.prompt;

      const spokenText = script.trim();
      const payload: any = {
        avatarId: avatarIdToUse,
        enableCaption: false,
        aspectRatio,
        resolution: avatarModelFamily === "avatar3" ? "720p" : videoResolution,
        engineType: resolvedEngineType,
        title: script.trim().slice(0, 60) || "Video người nói",
        description: "Video người dẫn AI",
        avatarBackground: "customize",
        avatarLayout: "original",
        expressiveMotion: gestureIntensity === "strong",
        motionText: finalMotionPrompt || undefined,
        voiceSettings: {
          engine: voiceEngine,
          model: voiceModel,
          speed: voiceSpeed,
          ...(voicePitch !== 0 ? { pitch: voicePitch } : {}),
          ...(activeGestureStyle.deliveryPreset
            ? { deliveryMode: "direct", deliveryPreset: activeGestureStyle.deliveryPreset }
            : {}),
        },
      };

      if (uploadedAudioUrl) {
        payload.audioUrl = uploadedAudioUrl;
        payload.voiceId = selectedVoice?.id || undefined;
        payload.inputText = spokenText || undefined;
      } else {
        payload.voiceId = selectedVoice?.id;
        payload.inputText = spokenText;
        payload.usePersonalVoice = personalVoices.some((v) => v.id === selectedVoice?.id);
      }

      const created = await heygenApi.createAvatarVideo(payload);
      setCreatedVideoId(created.videoId);
      void onVideoCreated();

      // Poll until completed or failed
      for (let attempt = 0; attempt < 120; attempt += 1) {
        if (pollCancelledRef.current) return;
        await new Promise((resolve) => window.setTimeout(resolve, 4000));
        if (pollCancelledRef.current) return;
        const statusRes = await heygenApi.getVideoStatus(created.videoId, payload);
        const st = String(statusRes.jobStatus || "").toLowerCase();
        if (st === "completed" && statusRes.videoUrl) {
          setCreatedVideoUrl(statusRes.videoUrl);
          void onVideoCreated();
          goStep("ready", "forward");
          return;
        }
        if (st === "failed" || st === "error") {
          throw new Error(statusRes.error || "Tạo video không thành công.");
        }
      }
      throw new Error("Video đang mất nhiều thời gian xử lý hơn dự kiến. Bạn có thể kiểm tra lại ở danh sách video.");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Không thể tạo video.";
      setGenerationError(msg);
      toast.error(msg);
    }
  };

  const canGenerateInlineLook = Boolean(
    editOutfitPrompt.trim() || editBgPrompt.trim() || editAppearancePrompt.trim() || editOutfitFile || editBgFile,
  );

  const handleGenerateInlineLook = async () => {
    if (!canGenerateInlineLook || isGeneratingInlineLook) return;
    const parts: string[] = [];
    if (editOutfitPrompt.trim()) parts.push(`Trang phục: ${editOutfitPrompt.trim()}`);
    if (editBgPrompt.trim()) parts.push(`Phông nền: ${editBgPrompt.trim()}`);
    if (editAppearancePrompt.trim()) parts.push(`Giao diện (tóc, trang điểm, kính): ${editAppearancePrompt.trim()}`);
    const composedPrompt =
      parts.join(". ") || "Thay đổi trang phục và phông nền theo ảnh tham chiếu, giữ nguyên khuôn mặt nhân vật.";

    setIsGeneratingInlineLook(true);
    setInlineLookProgress(14);
    const timer = window.setInterval(() => {
      setInlineLookProgress((prev) => Math.min(92, prev + (prev < 55 ? 10 : 4)));
    }, 1200);

    try {
      const [outfitDataUrl, bgDataUrl] = await Promise.all([
        editOutfitFile ? readFileAsDataUrl(editOutfitFile) : Promise.resolve(""),
        editBgFile ? readFileAsDataUrl(editBgFile) : Promise.resolve(""),
      ]);
      const refUrl = activeLook?.previewImage || "";
      const generated = await heygenApi.generateLookStudioImage({
        prompt: composedPrompt,
        referenceImageUrl: /^https?:\/\//i.test(refUrl) ? refUrl : undefined,
        referenceImageDataUrl: /^data:image\//i.test(refUrl) ? refUrl : undefined,
        outfitImageDataUrl: outfitDataUrl || undefined,
        backgroundImageDataUrl: bgDataUrl || undefined,
        aspectRatio,
        avatarName: activeGroup?.name || activeLook?.name || "Avatar",
      });
      const savedLook = await heygenApi.saveErpLook({
        groupId: selectedGroupId || activeLook?.id || "default",
        name: activeGroup?.name || activeLook?.name || "Diện mạo mới",
        imageUrl: /^https?:\/\//i.test(generated.imageUrl) ? generated.imageUrl : undefined,
        imageDataUrl: /^data:image\//i.test(generated.imageUrl) ? generated.imageUrl : undefined,
        prompt: composedPrompt,
      });
      setCreatedInlineLooks((current) => [savedLook, ...current.filter((item) => item.id !== savedLook.id)]);
      setSelectedAvatarId(savedLook.id);
      setEditOutfitPrompt("");
      setEditBgPrompt("");
      setEditAppearancePrompt("");
      setEditOutfitFile(null);
      setEditBgFile(null);
      setEditLookSection(null);
      toast.success("Đã tạo diện mạo mới!");
      goStep(1, "back");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Không thể tạo diện mạo mới.");
    } finally {
      window.clearInterval(timer);
      setIsGeneratingInlineLook(false);
      setInlineLookProgress(0);
    }
  };

  const canProceedFromStep2 = Boolean(script.trim() || uploadedAudioFile);
  const stepIndex = step === 1 ? 1 : step === 2 ? 2 : step === 3 ? 3 : 3;
  const stepLabel =
    step === 1
      ? "1 trên 3: Giao diện"
      : step === 2
        ? "2 trên 3: Kịch bản"
        : "3 trên 3: Giao hàng";

  const generatingMessages = [
    "Canh thời gian kịch bản khớp với giọng nói...",
    "Đang đồng bộ khẩu hình và biểu cảm tự nhiên...",
    "Sắp xong, vui lòng chờ trong giây lát...",
  ];

  const displayedGridLooks = showAllGroupLooks ? groupLooks : groupLooks.slice(0, 6);
  const extraLookCount = Math.max(0, groupLooks.length - 5);

  return (
    <div className="heygen-wizard-canvas relative flex min-h-[calc(100dvh-104px)] w-full flex-col overflow-hidden rounded-3xl border border-outline-variant/60 p-3.5 sm:p-4">
      {/* Top-left floating Home pill (doesn't push the right card down) */}
      <button
        type="button"
        onClick={onBackHome}
        className="absolute left-5 top-5 z-20 inline-flex cursor-pointer items-center gap-2 rounded-full border border-outline-variant/70 bg-surface-container-lowest px-4 py-2 text-sm font-medium text-on-surface shadow-sm transition-colors hover:bg-surface-container-low focus-visible:outline-2 focus-visible:outline-primary"
      >
        <span className="inline-flex size-5 items-center justify-center rounded-full bg-gradient-to-tr from-[#38bdf8] via-[#818cf8] to-[#2dd4bf] text-white">
          <Home aria-hidden="true" className="size-3" />
        </span>
        <span>Trang chủ</span>
      </button>

      {/* Main 2-column full-height canvas */}
      <div className="flex w-full flex-1 flex-col items-center justify-between gap-6 pt-14 lg:flex-row lg:items-stretch lg:gap-6 lg:pt-0">
        {/* LEFT STAGE */}
        <div
          key={`left-${String(step)}`}
          className={cn(
            "flex min-w-0 flex-1 flex-col items-center justify-center lg:py-4",
            transitionDir === "back" ? "heygen-step-back" : "heygen-step-forward",
          )}
        >
          {(step === 1 || step === "edit-look") && (
            <div className="flex flex-col items-center gap-4">
              <div
                className={cn(
                  "relative overflow-hidden rounded-3xl bg-surface-container-low shadow-2xl ring-1 ring-black/5 transition-all duration-300",
                  aspectRatio === "9:16"
                    ? "aspect-[9/16] h-[min(74dvh,640px)]"
                    : "aspect-[16/9] w-[min(100%,680px)]",
                )}
              >
                {activeLook?.previewImage ? (
                  <>
                    {frameFit === "contain" && (
                      <img
                        src={activeLook.previewImage}
                        alt=""
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0 size-full scale-110 object-cover opacity-40 blur-xl"
                      />
                    )}
                    <img
                      src={activeLook.previewImage}
                      alt={activeLook.name}
                      className={cn(
                        "relative size-full object-top transition-all duration-200",
                        frameFit === "cover" ? "object-cover" : "object-contain",
                      )}
                    />
                  </>
                ) : (
                  <div className="grid size-full place-items-center text-on-surface-variant">
                    <UserRound aria-hidden="true" className="size-16" />
                  </div>
                )}

                {step === "edit-look" && !isGeneratingInlineLook && (
                  <span className="pointer-events-none absolute left-3 top-3 inline-flex items-center gap-1.5 rounded-full bg-surface-container-lowest/95 px-3 py-1.5 text-xs font-medium text-on-surface shadow-sm backdrop-blur-xs">
                    <Pencil aria-hidden="true" className="size-3.5 text-on-surface-variant" />
                    <span>Đang chỉnh sửa kiểu này</span>
                  </span>
                )}

                {isGeneratingInlineLook && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center overflow-hidden bg-surface-container-lowest/90">
                    <span
                      aria-hidden="true"
                      className="heygen-aurora-blob-a pointer-events-none absolute size-52 rounded-full opacity-80 blur-2xl"
                      style={{ background: "radial-gradient(circle, #38bdf8 0%, #60a5fa 55%, transparent 75%)" }}
                    />
                    <span
                      aria-hidden="true"
                      className="heygen-aurora-blob-b pointer-events-none absolute size-48 rounded-full opacity-75 blur-2xl"
                      style={{ background: "radial-gradient(circle, #a78bfa 0%, #c084fc 52%, transparent 75%)" }}
                    />
                    <span
                      aria-hidden="true"
                      className="heygen-aurora-blob-c pointer-events-none absolute size-44 rounded-full opacity-70 blur-2xl"
                      style={{ background: "radial-gradient(circle, #2dd4bf 0%, #f472b6 58%, transparent 76%)" }}
                    />
                    <span className="relative z-10 text-base font-semibold tabular-nums text-on-surface">
                      {inlineLookProgress}%
                    </span>
                    <span className="relative z-10 mt-1 text-xs font-medium text-on-surface-variant">
                      Đang tạo diện mạo mới...
                    </span>
                  </div>
                )}
              </div>

              {/* Aspect & Fit floating toolbar */}
              <div className="inline-flex items-center gap-1 rounded-full border border-outline-variant/60 bg-surface-container-lowest p-1.5 shadow-md">
                <button
                  type="button"
                  aria-label="Khung ngang 16:9"
                  aria-pressed={aspectRatio === "16:9"}
                  onClick={() => setAspectRatio("16:9")}
                  className={cn(
                    "group/tip relative inline-flex size-8 cursor-pointer items-center justify-center rounded-full transition-colors",
                    aspectRatio === "16:9"
                      ? "bg-surface-container-low text-on-surface"
                      : "text-on-surface-variant hover:text-on-surface",
                  )}
                >
                  <RectangleHorizontal aria-hidden="true" className="size-4" />
                  <span role="tooltip" className="pointer-events-none absolute bottom-full left-1/2 mb-2 -translate-x-1/2 whitespace-nowrap rounded-lg bg-neutral-900 px-2.5 py-1 text-[11px] font-medium text-white opacity-0 shadow-md transition-opacity duration-75 group-hover/tip:opacity-100">
                    Ngang (16:9)
                  </span>
                </button>
                <button
                  type="button"
                  aria-label="Khung dọc 9:16"
                  aria-pressed={aspectRatio === "9:16"}
                  onClick={() => setAspectRatio("9:16")}
                  className={cn(
                    "group/tip relative inline-flex size-8 cursor-pointer items-center justify-center rounded-full transition-colors",
                    aspectRatio === "9:16"
                      ? "bg-surface-container-low text-on-surface"
                      : "text-on-surface-variant hover:text-on-surface",
                  )}
                >
                  <RectangleVertical aria-hidden="true" className="size-4" />
                  <span role="tooltip" className="pointer-events-none absolute bottom-full left-1/2 mb-2 -translate-x-1/2 whitespace-nowrap rounded-lg bg-neutral-900 px-2.5 py-1 text-[11px] font-medium text-white opacity-0 shadow-md transition-opacity duration-75 group-hover/tip:opacity-100">
                    Dọc (9:16)
                  </span>
                </button>
                <span aria-hidden="true" className="mx-0.5 h-4 w-px bg-outline-variant/70" />
                <button
                  type="button"
                  aria-label="Vừa khung - hiển thị toàn bộ bạn"
                  aria-pressed={frameFit === "contain"}
                  onClick={() => setFrameFit("contain")}
                  className={cn(
                    "group/tip relative inline-flex size-8 cursor-pointer items-center justify-center rounded-full transition-colors",
                    frameFit === "contain"
                      ? "bg-surface-container-low text-on-surface"
                      : "text-on-surface-variant hover:text-on-surface",
                  )}
                >
                  <HeyGenFitFrameIcon className="size-4" />
                  <span role="tooltip" className="pointer-events-none absolute bottom-full left-1/2 mb-2 -translate-x-1/2 whitespace-nowrap rounded-lg bg-neutral-900 px-2.5 py-1 text-[11px] font-medium text-white opacity-0 shadow-md transition-opacity duration-75 group-hover/tip:opacity-100">
                    Vừa khung - hiển thị toàn bộ bạn
                  </span>
                </button>
                <button
                  type="button"
                  aria-label="Fill - cắt theo khung"
                  aria-pressed={frameFit === "cover"}
                  onClick={() => setFrameFit("cover")}
                  className={cn(
                    "group/tip relative inline-flex size-8 cursor-pointer items-center justify-center rounded-full transition-colors",
                    frameFit === "cover"
                      ? "bg-surface-container-low text-on-surface"
                      : "text-on-surface-variant hover:text-on-surface",
                  )}
                >
                  <HeyGenFillFrameIcon className="size-4" />
                  <span role="tooltip" className="pointer-events-none absolute bottom-full left-1/2 mb-2 -translate-x-1/2 whitespace-nowrap rounded-lg bg-neutral-900 px-2.5 py-1 text-[11px] font-medium text-white opacity-0 shadow-md transition-opacity duration-75 group-hover/tip:opacity-100">
                    Fill - cắt theo khung
                  </span>
                </button>
              </div>
            </div>
          )}

          {(step === 2 || step === 3) && (
            <div className="flex w-full max-w-[820px] flex-col items-center gap-4 lg:px-4">
              <div className="heygen-folded-paper flex min-h-[540px] w-full flex-col justify-between p-8 sm:p-10 lg:min-h-[calc(100dvh-220px)]">
                {step === 2 && uploadedAudioPreviewUrl ? (
                  <div className="flex flex-1 flex-col gap-5">
                    {/* HeyGen top audio bar inside folded paper */}
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => void handleToggleTtsPreview()}
                        aria-label={isPlayingPreview ? "Tạm dừng âm thanh" : "Phát âm thanh"}
                        className="inline-flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-full bg-neutral-900 text-white transition-colors hover:bg-neutral-800"
                      >
                        {isPlayingPreview ? (
                          <Pause aria-hidden="true" className="size-4" />
                        ) : (
                          <Play aria-hidden="true" className="ml-0.5 size-4 fill-current" />
                        )}
                      </button>
                      <div className="h-1 flex-1 overflow-hidden rounded-full bg-outline-variant/45">
                        <div
                          className="h-full rounded-full bg-neutral-900 transition-all duration-150"
                          style={{
                            width: `${
                              audioDuration > 0
                                ? Math.min(100, Math.round((audioCurrentTime / audioDuration) * 100))
                                : 0
                            }%`,
                          }}
                        />
                      </div>
                      <span className="shrink-0 text-xs font-medium tabular-nums text-on-surface-variant">
                        {audioDuration > 0 ? formatAudioClock(audioDuration) : formatAudioClock(recordSeconds)}
                      </span>
                      <button
                        type="button"
                        aria-label="Xóa tệp âm thanh"
                        onClick={handleClearAudio}
                        className="inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-full text-on-surface-variant transition-colors hover:bg-surface-container-low hover:text-on-surface"
                      >
                        <X aria-hidden="true" className="size-3.5" />
                      </button>
                    </div>

                    {isTranscribingAudio ? (
                      <div className="flex items-center gap-2.5 pt-1 text-sm text-on-surface-variant">
                        <LoaderCircle aria-hidden="true" className="size-4 animate-spin text-[#0EA5C6]" />
                        <span>Đang chuyển giọng nói thành văn bản...</span>
                      </div>
                    ) : (
                      <textarea
                        ref={scriptTextareaRef}
                        value={script}
                        onChange={(event) => {
                          setScript(event.target.value);
                          setTtsPreviewUrl("");
                        }}
                        placeholder="Bản chép lời sẽ hiển thị tại đây..."
                        className="min-h-[260px] w-full flex-1 resize-none border-0! bg-transparent text-base leading-relaxed text-on-surface shadow-none! outline-none! ring-0! placeholder:text-on-surface-variant/55 focus:border-0! focus:outline-none! focus:ring-0!"
                      />
                    )}
                  </div>
                ) : step === 2 && scriptTab !== "write" && !script.trim() ? (
                  <div className="flex flex-1 flex-col items-center justify-center gap-5 text-center text-on-surface-variant">
                    {/* HeyGen transcript paper + cyan audio waveform + pink sparkle illustration */}
                    <div className="relative flex items-center justify-center px-8 py-2">
                      <div className="flex h-[96px] w-[78px] flex-col justify-center gap-2 rounded-2xl border border-outline-variant/45 bg-surface-container-lowest px-3.5 py-4 shadow-[0_2px_12px_rgba(15,23,42,0.04)]">
                        <span className="h-1.5 w-full rounded-full bg-outline-variant/35" />
                        <span className="h-1.5 w-4/5 rounded-full bg-outline-variant/35" />
                        <span className="h-1.5 w-full rounded-full bg-outline-variant/35" />
                        <span className="h-1.5 w-3/5 rounded-full bg-outline-variant/35" />
                      </div>
                      <svg
                        aria-hidden="true"
                        viewBox="0 0 24 22"
                        className="absolute left-1 top-1/2 h-6 w-7 -translate-y-1/2"
                        fill="none"
                      >
                        <rect x="1" y="9" width="2.2" height="4" rx="1.1" fill="#22B8CF" />
                        <rect x="5.5" y="6" width="2.2" height="10" rx="1.1" fill="#22B8CF" />
                        <rect x="10" y="8" width="2.2" height="6" rx="1.1" fill="#22B8CF" />
                        <rect x="14.5" y="3" width="2.2" height="16" rx="1.1" fill="#22B8CF" />
                        <rect x="19" y="8.5" width="2.2" height="5" rx="1.1" fill="#22B8CF" />
                      </svg>
                      <svg
                        aria-hidden="true"
                        viewBox="0 0 16 16"
                        className="absolute right-2 top-3 size-3.5"
                        fill="none"
                      >
                        <path
                          d="M8 1L9.4 6.6L15 8L9.4 9.4L8 15L6.6 9.4L1 8L6.6 6.6L8 1Z"
                          fill="#F0ABFC"
                        />
                      </svg>
                    </div>
                    <p className="text-[15px] font-normal text-[#6B7280]">
                      Bản chép lời sẽ hiển thị tại đây
                    </p>
                  </div>
                ) : (
                  <textarea
                    ref={scriptTextareaRef}
                    value={script}
                    onChange={(event) => {
                      setScript(event.target.value);
                      setTtsPreviewUrl("");
                    }}
                    placeholder="Bắt đầu nhập hoặc dán kịch bản..."
                    className="min-h-[300px] w-full flex-1 resize-none border-0! bg-transparent text-base leading-relaxed text-on-surface shadow-none! outline-none! ring-0! placeholder:text-on-surface-variant/55 focus:border-0! focus:outline-none! focus:ring-0!"
                  />
                )}
              </div>

              {/* Step 2 floating duration pill (matches HeyGen ~0:17) */}
              {step === 2 && uploadedAudioPreviewUrl && (
                <div className="inline-flex items-center gap-1.5 rounded-full border border-outline-variant/50 bg-surface-container-lowest px-3.5 py-1.5 text-xs font-medium tabular-nums text-on-surface-variant shadow-sm">
                  <svg aria-hidden="true" viewBox="0 0 16 16" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="1.5">
                    <circle cx="8" cy="8" r="6" />
                    <path d="M8 4.8V8l2.2 1.4" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                  <span>~{formatAudioClock(audioDuration || recordSeconds)}</span>
                </div>
              )}

              {/* Step 3 floating audio preview pill */}
              {step === 3 && (
                <div className="inline-flex w-full max-w-[460px] items-center gap-3.5 rounded-full border border-outline-variant/50 bg-surface-container-lowest px-3.5 py-2 shadow-md">
                  <button
                    type="button"
                    disabled={isGeneratingTtsPreview || (!script.trim() && !uploadedAudioPreviewUrl)}
                    onClick={() => void handleToggleTtsPreview()}
                    aria-label={isPlayingPreview ? "Tạm dừng nghe thử" : "Nghe thử giọng đọc"}
                    className="inline-flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-full bg-neutral-900 text-white transition-colors hover:bg-neutral-800 disabled:opacity-50"
                  >
                    {isGeneratingTtsPreview ? (
                      <LoaderCircle aria-hidden="true" className="size-4 animate-spin" />
                    ) : isPlayingPreview ? (
                      <Pause aria-hidden="true" className="size-4" />
                    ) : (
                      <Play aria-hidden="true" className="ml-0.5 size-4 fill-current" />
                    )}
                  </button>
                  <div className="relative flex flex-1 items-center">
                    <div className="h-[3px] w-full rounded-full bg-outline-variant/60">
                      <div
                        className="relative h-full rounded-full bg-neutral-900 transition-all duration-150"
                        style={{
                          width: `${
                            audioDuration > 0
                              ? Math.min(100, Math.round((audioCurrentTime / audioDuration) * 100))
                              : isPlayingPreview
                                ? 45
                                : ttsPreviewUrl || uploadedAudioPreviewUrl
                                  ? 100
                                  : 0
                          }%`,
                        }}
                      >
                        <span className="absolute -right-1.5 top-1/2 size-2.5 -translate-y-1/2 rounded-full bg-neutral-900 shadow-xs" />
                      </div>
                    </div>
                  </div>
                  <span className="shrink-0 text-xs font-medium tabular-nums text-on-surface-variant">
                    {isGeneratingTtsPreview
                      ? "Đang tạo..."
                      : audioDuration > 0
                        ? `${formatAudioClock(audioCurrentTime)} / ${formatAudioClock(audioDuration)}`
                        : "0:00 / 0:00"}
                  </span>
                </div>
              )}
            </div>
          )}

          {step === "generating" && (
            <div
              className={cn(
                "relative overflow-hidden rounded-3xl bg-surface-container-low shadow-2xl ring-1 ring-black/5",
                aspectRatio === "9:16"
                  ? "aspect-[9/16] h-[min(62dvh,500px)]"
                  : "aspect-[16/9] w-[min(100%,560px)]",
              )}
            >
              {activeLook?.previewImage && (
                <img
                  src={activeLook.previewImage}
                  alt=""
                  aria-hidden="true"
                  className="size-full scale-110 object-cover object-top blur-xl brightness-90"
                />
              )}
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-black/20 px-6 text-center">
                <HeyGen3DPrismSpinner />
                <p className="text-sm font-semibold text-white drop-shadow-sm">
                  {generatingStageIndex < 2 ? "Đang ước tính thời gian còn lại" : "Sắp xong, vui lòng chờ"}
                </p>
              </div>
            </div>
          )}

          {step === "ready" && (
            <div className="flex flex-col items-center gap-3">
              <div
                className={cn(
                  "relative overflow-hidden rounded-3xl bg-black shadow-2xl ring-1 ring-black/10",
                  aspectRatio === "9:16"
                    ? "aspect-[9/16] h-[min(64dvh,520px)]"
                    : "aspect-[16/9] w-[min(100%,600px)]",
                )}
              >
                <video
                  src={createdVideoUrl}
                  controls
                  autoPlay
                  playsInline
                  className="size-full object-contain"
                />
                <div className="absolute right-3 top-3 flex items-center gap-1.5">
                  <a
                    href={createdVideoUrl}
                    target="_blank"
                    rel="noreferrer"
                    aria-label="Mở video trong tab mới"
                    className="inline-flex size-8 items-center justify-center rounded-full bg-surface-container-lowest/90 text-on-surface shadow-sm hover:bg-surface-container-lowest"
                  >
                    <ExternalLink aria-hidden="true" className="size-3.5" />
                  </a>
                  <button
                    type="button"
                    aria-label="Tải xuống video"
                    onClick={() =>
                      void onDownloadVideo({
                        videoId: createdVideoId,
                        url: createdVideoUrl,
                        title: script.trim().slice(0, 60) || "Video người nói",
                      })
                    }
                    className="inline-flex size-8 cursor-pointer items-center justify-center rounded-full bg-surface-container-lowest/90 text-on-surface shadow-sm hover:bg-surface-container-lowest"
                  >
                    <Download aria-hidden="true" className="size-3.5" />
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* RIGHT FLOATING CONTROL CARD */}
        <div className="flex w-full shrink-0 flex-col justify-between rounded-3xl border border-outline-variant/60 bg-surface-container-lowest p-7 shadow-xl lg:min-h-[calc(100dvh-136px)] lg:w-[460px]">
          {step === "generating" ? (
            <div className="flex flex-1 flex-col items-center justify-between py-6 text-center">
              <div aria-hidden="true" />
              <div className="flex flex-col items-center gap-3">
                {generationError ? (
                  <>
                    <div className="flex size-12 items-center justify-center rounded-full bg-error/10 text-error font-bold">
                      !
                    </div>
                    <h3 className="text-[22px]! font-bold! text-on-surface">Không thể tạo video</h3>
                    <p className="max-w-xs text-sm text-error">{generationError}</p>
                    <button
                      type="button"
                      onClick={() => goStep(3, "back")}
                      className="mt-2 inline-flex h-10 cursor-pointer items-center justify-center rounded-full bg-neutral-900 px-5 text-sm font-semibold text-white hover:bg-neutral-800"
                    >
                      Quay lại chỉnh sửa
                    </button>
                  </>
                ) : (
                  <>
                    <LoaderCircle aria-hidden="true" className="size-10 animate-spin text-primary" />
                    <h3 className="text-[24px]! font-bold! text-on-surface">Đang tạo video của bạn</h3>
                    <p className="text-sm text-on-surface-variant">{generatingMessages[generatingStageIndex]}</p>
                  </>
                )}
              </div>
              <button
                type="button"
                onClick={onBackHome}
                className="inline-flex h-11 w-full cursor-pointer items-center justify-center rounded-full border border-outline-variant/80 bg-surface-container-lowest text-sm font-semibold text-on-surface transition-colors hover:bg-surface-container-low"
              >
                Về trang chủ
              </button>
            </div>
          ) : step === "ready" ? (
            <div className="flex flex-1 flex-col justify-between gap-6 py-4">
              <div className="space-y-6">
                <div className="flex flex-col items-center text-center">
                  <span className="inline-flex size-12 items-center justify-center rounded-full bg-emerald-500 text-white shadow-sm">
                    <Check aria-hidden="true" className="size-6 stroke-[2.5]" />
                  </span>
                  <h3 className="mt-3 text-[24px]! font-bold! text-on-surface">Video của bạn đã sẵn sàng</h3>
                  <p className="mt-1 text-xs text-on-surface-variant">
                    Thực hiện chỉnh sửa, sau đó tải xuống khi sẵn sàng
                  </p>
                </div>

                <div className="space-y-3">
                  <button
                    type="button"
                    onClick={() => goStep(1, "back")}
                    className="flex w-full cursor-pointer items-center gap-3 rounded-2xl border border-outline-variant/70 bg-surface-container-lowest p-3.5 text-left transition-colors hover:bg-surface-container-low"
                  >
                    <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl bg-surface-container-low text-on-surface">
                      <Pencil aria-hidden="true" className="size-4" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-semibold text-on-surface">Sửa avatar của tôi</span>
                      <span className="block text-xs text-on-surface-variant">Ngoại hình, kịch bản hoặc cách truyền đạt</span>
                    </span>
                    <ChevronRight aria-hidden="true" className="size-4 text-on-surface-variant" />
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      onOpenFullEditor({
                        avatarId: activeLook?.id || selectedAvatarId,
                        script,
                        aspectRatio,
                        voiceId: selectedVoice?.id || "",
                        modelId: resolvedFullEditorModelId,
                      })
                    }
                    className="flex w-full cursor-pointer items-center gap-3 rounded-2xl border border-outline-variant/70 bg-surface-container-lowest p-3.5 text-left transition-colors hover:bg-surface-container-low"
                  >
                    <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                      <HeyGenSparkleIcon className="size-4" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-semibold text-on-surface">Chỉnh sửa nâng cao</span>
                      <span className="block text-xs text-on-surface-variant">Thêm phụ đề, phông nền và bố cục</span>
                    </span>
                    <ChevronRight aria-hidden="true" className="size-4 text-on-surface-variant" />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={onBackHome}
                  className="inline-flex h-11 cursor-pointer items-center justify-center rounded-full border border-outline-variant/80 bg-surface-container-lowest px-4 text-sm font-semibold text-on-surface hover:bg-surface-container-low"
                >
                  Về trang chủ
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void onDownloadVideo({
                      videoId: createdVideoId,
                      url: createdVideoUrl,
                      title: script.trim().slice(0, 60) || "Video người nói",
                    })
                  }
                  className="inline-flex h-11 cursor-pointer items-center justify-center gap-2 rounded-full bg-neutral-900 px-4 text-sm font-semibold text-white hover:bg-neutral-800"
                >
                  <Download aria-hidden="true" className="size-4" />
                  <span>Tải xuống</span>
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="space-y-5">
                {step !== "edit-look" && !(step === 3 && deliverySubView !== "main") && (
                  <div className="flex items-center gap-2.5 text-xs font-medium text-on-surface-variant">
                    <div className="flex items-center gap-1">
                      {[1, 2, 3].map((idx) => (
                        <span
                          key={idx}
                          className={cn(
                            "h-1.5 rounded-full transition-all duration-200",
                            idx === stepIndex ? "w-5 bg-neutral-900" : "w-1.5 bg-outline-variant",
                          )}
                        />
                      ))}
                    </div>
                    <span>{stepLabel}</span>
                  </div>
                )}

                {/* STEP 1.5: CHỈNH SỬA DIỆN MẠO (INLINE HEYGEN STYLE) */}
                {step === "edit-look" && (
                  <div className="space-y-4">
                    <div className="flex items-center gap-2.5">
                      <span className="size-8 shrink-0 overflow-hidden rounded-lg bg-surface-container-low ring-1 ring-outline-variant/60">
                        {activeLook?.previewImage ? (
                          <img src={activeLook.previewImage} alt="" className="size-full object-cover object-top" />
                        ) : (
                          <UserRound aria-hidden="true" className="m-1.5 size-5 text-on-surface-variant" />
                        )}
                      </span>
                      <h3 className="text-[22px]! leading-tight! font-bold! text-on-surface">Chỉnh sửa diện mạo</h3>
                    </div>

                    <div className="divide-y divide-outline-variant/60 overflow-hidden rounded-2xl border border-outline-variant/70 bg-surface-container-lowest">
                      {/* 1. Trang phục */}
                      <div>
                        <button
                          type="button"
                          onClick={() => setEditLookSection((cur) => (cur === "outfit" ? null : "outfit"))}
                          className="flex w-full cursor-pointer items-center gap-3 p-3.5 text-left transition-colors hover:bg-surface-container-low/50"
                        >
                          <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl bg-surface-container-low text-on-surface-variant">
                            <Shirt aria-hidden="true" className="size-4" />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block text-sm font-semibold text-on-surface">Trang phục</span>
                            <span className="block truncate text-xs text-on-surface-variant">
                              {editOutfitPrompt.trim() || editOutfitFile?.name || "Quần áo, phụ kiện"}
                            </span>
                          </span>
                          <ChevronDown aria-hidden="true" className={cn("size-4 text-on-surface-variant transition-transform", editLookSection === "outfit" && "rotate-180")} />
                        </button>
                        {editLookSection === "outfit" && (
                          <div className="space-y-3 px-3.5 pb-4 pt-1">
                            <div className="rounded-2xl border border-primary bg-surface-container-lowest p-3">
                              <textarea
                                rows={2}
                                value={editOutfitPrompt}
                                onChange={(e) => setEditOutfitPrompt(e.target.value)}
                                placeholder="Blazer xanh navy khoác ngoài áo thun trắng"
                                className="w-full resize-none border-0! bg-transparent text-xs leading-relaxed text-on-surface shadow-none! outline-none! ring-0! placeholder:text-on-surface-variant/55 focus:border-0! focus:outline-none! focus:ring-0!"
                              />
                              <div className="mt-2 flex items-center gap-2">
                                <label className="inline-flex size-7 cursor-pointer items-center justify-center rounded-full border border-outline-variant/80 text-on-surface-variant transition-colors hover:bg-surface-container-low hover:text-on-surface" title="Đính kèm ảnh trang phục">
                                  <Plus aria-hidden="true" className="size-3.5" />
                                  <input
                                    type="file"
                                    accept="image/jpeg,image/png,image/webp"
                                    className="sr-only"
                                    onChange={(e) => {
                                      const f = e.target.files?.[0] ?? null;
                                      e.target.value = "";
                                      if (f) setEditOutfitFile(f);
                                    }}
                                  />
                                </label>
                                {editOutfitFile && (
                                  <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2.5 py-0.5 text-[11px] font-medium text-primary">
                                    <span className="max-w-36 truncate">{editOutfitFile.name}</span>
                                    <button type="button" onClick={() => setEditOutfitFile(null)} className="cursor-pointer">
                                      <X className="size-3" />
                                    </button>
                                  </span>
                                )}
                              </div>
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {OUTFIT_PRESETS.map((preset) => {
                                const active = editOutfitPrompt === preset;
                                return (
                                  <button
                                    key={preset}
                                    type="button"
                                    onClick={() => setEditOutfitPrompt(active ? "" : preset)}
                                    className={cn(
                                      "cursor-pointer rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                                      active
                                        ? "border-primary bg-primary/10 text-on-surface"
                                        : "border-outline-variant/70 bg-surface-container-lowest text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface",
                                    )}
                                  >
                                    {preset}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </div>

                      {/* 2. Nền */}
                      <div>
                        <button
                          type="button"
                          onClick={() => setEditLookSection((cur) => (cur === "background" ? null : "background"))}
                          className="flex w-full cursor-pointer items-center gap-3 p-3.5 text-left transition-colors hover:bg-surface-container-low/50"
                        >
                          <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl bg-surface-container-low text-on-surface-variant">
                            <ImageIcon aria-hidden="true" className="size-4" />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block text-sm font-semibold text-on-surface">Nền</span>
                            <span className="block truncate text-xs text-on-surface-variant">
                              {editBgPrompt.trim() || editBgFile?.name || "Nơi bạn được quay"}
                            </span>
                          </span>
                          <ChevronDown aria-hidden="true" className={cn("size-4 text-on-surface-variant transition-transform", editLookSection === "background" && "rotate-180")} />
                        </button>
                        {editLookSection === "background" && (
                          <div className="space-y-3 px-3.5 pb-4 pt-1">
                            <div className="rounded-2xl border border-primary bg-surface-container-lowest p-3">
                              <textarea
                                rows={2}
                                value={editBgPrompt}
                                onChange={(e) => setEditBgPrompt(e.target.value)}
                                placeholder="Văn phòng hiện đại sáng sủa với cây xanh..."
                                className="w-full resize-none border-0! bg-transparent text-xs leading-relaxed text-on-surface shadow-none! outline-none! ring-0! placeholder:text-on-surface-variant/55 focus:border-0! focus:outline-none! focus:ring-0!"
                              />
                              <div className="mt-2 flex items-center gap-2">
                                <label className="inline-flex size-7 cursor-pointer items-center justify-center rounded-full border border-outline-variant/80 text-on-surface-variant transition-colors hover:bg-surface-container-low hover:text-on-surface" title="Đính kèm ảnh phông nền">
                                  <Plus aria-hidden="true" className="size-3.5" />
                                  <input
                                    type="file"
                                    accept="image/jpeg,image/png,image/webp"
                                    className="sr-only"
                                    onChange={(e) => {
                                      const f = e.target.files?.[0] ?? null;
                                      e.target.value = "";
                                      if (f) setEditBgFile(f);
                                    }}
                                  />
                                </label>
                                {editBgFile && (
                                  <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2.5 py-0.5 text-[11px] font-medium text-primary">
                                    <span className="max-w-36 truncate">{editBgFile.name}</span>
                                    <button type="button" onClick={() => setEditBgFile(null)} className="cursor-pointer">
                                      <X className="size-3" />
                                    </button>
                                  </span>
                                )}
                              </div>
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {BACKGROUND_PRESETS.map((preset) => {
                                const active = editBgPrompt === preset;
                                return (
                                  <button
                                    key={preset}
                                    type="button"
                                    onClick={() => setEditBgPrompt(active ? "" : preset)}
                                    className={cn(
                                      "cursor-pointer rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                                      active
                                        ? "border-primary bg-primary/10 text-on-surface"
                                        : "border-outline-variant/70 bg-surface-container-lowest text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface",
                                    )}
                                  >
                                    {preset}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </div>

                      {/* 3. Giao diện */}
                      <div>
                        <button
                          type="button"
                          onClick={() => setEditLookSection((cur) => (cur === "appearance" ? null : "appearance"))}
                          className="flex w-full cursor-pointer items-center gap-3 p-3.5 text-left transition-colors hover:bg-surface-container-low/50"
                        >
                          <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl bg-surface-container-low text-on-surface-variant">
                            <ScanFace aria-hidden="true" className="size-4" />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block text-sm font-semibold text-on-surface">Giao diện</span>
                            <span className="block truncate text-xs text-on-surface-variant">
                              {editAppearancePrompt.trim() || "Tóc, trang điểm, kính"}
                            </span>
                          </span>
                          <ChevronDown aria-hidden="true" className={cn("size-4 text-on-surface-variant transition-transform", editLookSection === "appearance" && "rotate-180")} />
                        </button>
                        {editLookSection === "appearance" && (
                          <div className="space-y-3 px-3.5 pb-4 pt-1">
                            <div className="rounded-2xl border border-primary bg-surface-container-lowest p-3">
                              <textarea
                                rows={2}
                                value={editAppearancePrompt}
                                onChange={(e) => setEditAppearancePrompt(e.target.value)}
                                placeholder="Tóc buộc gọn, trang điểm nhẹ..."
                                className="w-full resize-none border-0! bg-transparent text-xs leading-relaxed text-on-surface shadow-none! outline-none! ring-0! placeholder:text-on-surface-variant/55 focus:border-0! focus:outline-none! focus:ring-0!"
                              />
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {APPEARANCE_PRESETS.map((preset) => {
                                const active = editAppearancePrompt === preset;
                                return (
                                  <button
                                    key={preset}
                                    type="button"
                                    onClick={() => setEditAppearancePrompt(active ? "" : preset)}
                                    className={cn(
                                      "cursor-pointer rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                                      active
                                        ? "border-primary bg-primary/10 text-on-surface"
                                        : "border-outline-variant/70 bg-surface-container-lowest text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface",
                                    )}
                                  >
                                    {preset}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {/* STEP 1 RIGHT PANEL */}
                {step === 1 && (
                  <div className="space-y-4">
                    <div>
                      <h3 className="text-[28px]! leading-tight! font-bold! text-on-surface">Chọn kiểu của bạn</h3>
                      <p className="mt-1.5 text-[13px] text-on-surface-variant">Chọn cách bạn xuất hiện trong video này</p>
                    </div>

                    {/* Avatar group selector */}
                    <div className="relative">
                      <button
                        type="button"
                        onClick={() => setIsGroupDropdownOpen((open) => !open)}
                        className="inline-flex cursor-pointer items-center gap-2 rounded-full py-1 pr-2 text-sm font-semibold text-on-surface hover:bg-surface-container-low"
                      >
                        <span className="size-7 overflow-hidden rounded-full bg-surface-container-low">
                          {activeGroup?.previewImage ? (
                            <img src={activeGroup.previewImage} alt="" className="size-full object-cover object-top" />
                          ) : (
                            <UserRound aria-hidden="true" className="m-1.5 size-4 text-on-surface-variant" />
                          )}
                        </span>
                        <span className="truncate">{activeGroup?.name || activeLook?.name || "Chọn avatar"}</span>
                        <ChevronDown aria-hidden="true" className="size-4 text-on-surface-variant" />
                      </button>

                      {isGroupDropdownOpen && avatarGroups.length > 0 && (
                        <div className="absolute left-0 top-full z-30 mt-1 max-h-60 w-64 overflow-y-auto rounded-2xl border border-outline-variant/70 bg-surface-container-lowest p-1.5 shadow-xl">
                          {avatarGroups.map((group) => (
                            <button
                              key={group.id}
                              type="button"
                              onClick={() => {
                                setSelectedGroupId(group.id);
                                const firstLook = avatars.find((a) => a.groupId === group.id);
                                if (firstLook) setSelectedAvatarId(firstLook.id);
                                setShowAllGroupLooks(false);
                                setIsGroupDropdownOpen(false);
                              }}
                              className={cn(
                                "flex w-full cursor-pointer items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-sm transition-colors hover:bg-surface-container-low",
                                group.id === selectedGroupId && "bg-primary/10 font-semibold text-primary",
                              )}
                            >
                              <span className="size-7 shrink-0 overflow-hidden rounded-full bg-surface-container-low">
                                {group.previewImage ? (
                                  <img src={group.previewImage} alt="" className="size-full object-cover object-top" />
                                ) : (
                                  <UserRound aria-hidden="true" className="m-1.5 size-4" />
                                )}
                              </span>
                              <span className="truncate">{group.name}</span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* 3x2 Looks grid */}
                    <div className="grid max-h-[340px] grid-cols-3 gap-3 overflow-y-auto p-0.5">
                      {displayedGridLooks.map((look, index) => {
                        const isMoreTile = !showAllGroupLooks && index === 5 && extraLookCount > 0;
                        const isSelected = activeLook?.id === look.id;
                        if (isMoreTile) {
                          return (
                            <button
                              key={`more-${look.id}`}
                              type="button"
                              onClick={() => setShowAllGroupLooks(true)}
                              className="relative aspect-square cursor-pointer overflow-hidden rounded-2xl bg-surface-container-low"
                            >
                              <img src={look.previewImage} alt="" className="size-full object-cover object-top brightness-50" />
                              <span className="absolute inset-0 flex items-center justify-center text-base font-bold text-white">
                                +{extraLookCount}
                              </span>
                            </button>
                          );
                        }
                        return (
                          <button
                            key={look.id}
                            type="button"
                            onClick={() => setSelectedAvatarId(look.id)}
                            className={cn(
                              "relative aspect-square cursor-pointer overflow-hidden rounded-2xl bg-surface-container-low transition-all",
                              isSelected
                                ? "ring-2 ring-primary ring-offset-2 ring-offset-surface-container-lowest"
                                : "border border-outline-variant/60 hover:border-primary/60",
                            )}
                          >
                            <img src={look.previewImage} alt={look.name} className="size-full object-cover object-top" />
                            {isSelected && (
                              <span className="absolute right-1.5 top-1.5 inline-flex size-5 items-center justify-center rounded-full bg-primary text-white shadow-sm">
                                <Check aria-hidden="true" className="size-3 stroke-[2.5]" />
                              </span>
                            )}
                          </button>
                        );
                      })}
                      {(showAllGroupLooks || extraLookCount === 0) && (
                        <button
                          type="button"
                          onClick={() => {
                            setEditLookSection(null);
                            goStep("edit-look", "forward");
                          }}
                          className="flex aspect-square cursor-pointer flex-col items-center justify-center gap-1.5 rounded-2xl border border-dashed border-outline-variant/80 bg-surface-container-low/40 p-2 text-center text-on-surface transition-colors hover:border-primary/60 hover:bg-surface-container-low"
                        >
                          <Plus aria-hidden="true" className="size-5 text-on-surface-variant" />
                          <span className="text-xs font-medium text-on-surface">Diện mạo mới</span>
                        </button>
                      )}
                    </div>

                    {/* Edit appearance shortcut */}
                    <button
                      type="button"
                      onClick={() => {
                        setEditLookSection(null);
                        goStep("edit-look", "forward");
                      }}
                      className="flex w-full cursor-pointer items-center gap-3 rounded-2xl border border-outline-variant/70 bg-surface-container-lowest p-3 text-left transition-colors hover:bg-surface-container-low"
                    >
                      <span className="size-9 shrink-0 overflow-hidden rounded-xl bg-surface-container-low">
                        {activeLook?.previewImage ? (
                          <img src={activeLook.previewImage} alt="" className="size-full object-cover object-top" />
                        ) : (
                          <UserRound aria-hidden="true" className="m-2 size-5 text-on-surface-variant" />
                        )}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-semibold text-on-surface">Chỉnh sửa diện mạo</span>
                        <span className="block text-xs text-on-surface-variant">Trang phục, phông nền, diện mạo</span>
                      </span>
                      <ChevronRight aria-hidden="true" className="size-4 text-on-surface-variant" />
                    </button>
                  </div>
                )}

                {/* STEP 2 RIGHT PANEL */}
                {step === 2 && (
                  <div className="space-y-4">
                    <div>
                      <h3 className="text-[28px]! leading-tight! font-bold! text-on-surface">Bạn sẽ nói gì?</h3>
                      <p className="mt-1.5 text-[13px] text-on-surface-variant">Viết, tải lên âm thanh hoặc tự ghi âm.</p>
                    </div>

                    {/* 3-tab segmented control */}
                    <div className="grid grid-cols-3 rounded-full bg-surface-container-low p-1">
                      {([
                        { id: "write" as const, label: "Viết", icon: Pencil },
                        { id: "upload" as const, label: "Tải lên", icon: CloudUpload },
                        { id: "record" as const, label: "Ghi", icon: Mic },
                      ]).map((t) => {
                        const Icon = t.icon;
                        const active = scriptTab === t.id;
                        return (
                          <button
                            key={t.id}
                            type="button"
                            onClick={() => setScriptTab(t.id)}
                            className={cn(
                              "inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-full text-xs font-semibold transition-all",
                              active
                                ? "bg-surface-container-lowest text-on-surface shadow-xs"
                                : "text-on-surface-variant hover:text-on-surface",
                            )}
                          >
                            <Icon aria-hidden="true" className="size-3.5" />
                            <span>{t.label}</span>
                          </button>
                        );
                      })}
                    </div>

                    {scriptTab === "write" && (
                      !isAiWriterOpen ? (
                        <div className="rounded-2xl border border-outline-variant/70 bg-surface-container-lowest p-5 text-center">
                          <div className="space-y-3 py-6">
                            <p className="text-xs text-on-surface-variant">Nhập hoặc dán kịch bản ở bên trái</p>
                            <div className="flex items-center gap-2 text-[11px] text-on-surface-variant/70">
                              <span className="h-px flex-1 bg-outline-variant/60" />
                              <span>hoặc</span>
                              <span className="h-px flex-1 bg-outline-variant/60" />
                            </div>
                            <button
                              type="button"
                              onClick={() => setIsAiWriterOpen(true)}
                              className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-outline-variant/80 bg-surface-container-lowest px-4 py-2 text-xs font-semibold text-on-surface shadow-2xs transition-colors hover:bg-surface-container-low"
                            >
                              <HeyGenSparkleIcon className="size-4 text-on-surface" />
                              <span>Viết giúp tôi</span>
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex min-h-[210px] flex-col justify-between rounded-2xl border border-primary bg-surface-container-lowest p-4 shadow-2xs">
                          <textarea
                            rows={5}
                            autoFocus
                            value={aiTopic}
                            onChange={(e) => setAiTopic(e.target.value)}
                            placeholder="Video của bạn nói về gì"
                            className="w-full flex-1 resize-none border-0! bg-transparent text-sm text-on-surface shadow-none! outline-none! ring-0! placeholder:text-on-surface-variant/55 focus:border-0! focus:outline-none! focus:ring-0!"
                          />
                          <div className="mt-2 flex items-center justify-end gap-3">
                            <button
                              type="button"
                              disabled={isGeneratingScript}
                              onClick={() => setIsAiWriterOpen(false)}
                              className="cursor-pointer px-2 py-1 text-xs font-semibold text-on-surface transition-colors hover:text-on-surface-variant disabled:opacity-50"
                            >
                              Hủy
                            </button>
                            <button
                              type="button"
                              disabled={isGeneratingScript || !aiTopic.trim()}
                              onClick={() => void handleAiWriteScript()}
                              className={cn(
                                "inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full px-4 text-xs font-semibold transition-colors disabled:cursor-not-allowed",
                                aiTopic.trim() && !isGeneratingScript
                                  ? "bg-neutral-900 text-white hover:bg-neutral-800"
                                  : "bg-surface-container-low text-on-surface-variant/60",
                              )}
                            >
                              {isGeneratingScript ? (
                                <LoaderCircle aria-hidden="true" className="size-3.5 animate-spin" />
                              ) : (
                                <HeyGenSparkleIcon className="size-4" />
                              )}
                              <span>{isGeneratingScript ? "Đang viết..." : "Viết kịch bản"}</span>
                            </button>
                          </div>
                        </div>
                      )
                    )}

                    {scriptTab === "upload" && (
                      <label className="flex min-h-[260px] cursor-pointer flex-col items-center justify-center gap-2.5 rounded-2xl border border-dashed border-[#67D5E8] bg-surface-container-lowest px-5 py-12 text-center shadow-[0_1px_4px_rgba(0,155,181,0.06)] transition-colors hover:bg-[#009BB5]/[0.03]">
                        <svg
                          aria-hidden="true"
                          viewBox="0 0 28 24"
                          className="mb-1 h-7 w-8 text-[#009BB5]"
                          fill="none"
                        >
                          <path
                            d="M22.2 10.6C21.6 6.3 17.9 3 13.5 3C9.9 3 6.8 5.2 5.5 8.4C2.4 8.9 0 11.6 0 14.8C0 18.4 2.9 21.3 6.5 21.3H21.2C24.4 21.3 27 18.7 27 15.5C27 12.6 24.9 10.9 22.2 10.6Z"
                            fill="currentColor"
                          />
                          <path
                            d="M13.5 9.5L10.3 12.7M13.5 9.5L16.7 12.7M13.5 9.5V16.8"
                            stroke="white"
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        </svg>
                        <span className="text-[15px]! font-semibold! text-on-surface!">Chọn tệp âm thanh</span>
                        <span className="text-[13px]! font-normal! text-on-surface-variant!">MP3, WAV, M4A hoặc AAC</span>
                        <input
                          type="file"
                          accept="audio/mpeg,audio/wav,audio/mp4,audio/aac,audio/webm,.mp3,.wav,.m4a,.aac"
                          className="sr-only"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            e.target.value = "";
                            if (f) handleSelectAudioFile(f);
                          }}
                        />
                      </label>
                    )}

                    {scriptTab === "record" && (() => {
                      const ringRadius = 48;
                      const ringCircumference = 2 * Math.PI * ringRadius;
                      const ringProgress = Math.min(1, recordSeconds / 30);
                      const ringDashOffset = ringCircumference * (1 - ringProgress);
                      const ringColor = recordSeconds >= 15 ? "#10B981" : "#D92318";
                      return (
                      <div
                        className={cn(
                          "flex min-h-[260px] flex-col items-center justify-center gap-3.5 rounded-2xl border px-5 py-8 text-center transition-colors duration-300",
                          isRecording
                            ? "border-[#F3C6C2] bg-[#FDF2F1]"
                            : "border-outline-variant/65 bg-surface-container-lowest",
                        )}
                      >
                        <div className="flex w-full items-center justify-center gap-3.5">
                          {/* Left dotted red waveform */}
                          <div aria-hidden="true" className="flex h-10 items-center gap-[3.5px]">
                            {[0.12, 0.18, 0.24, 0.32, 0.4, 0.48, 0.56, 0.64, 0.72, 0.82, 0.9, 0.96, 1, 1, 1].map((opacity, idx) => {
                              const baseWave = 10 + ((idx % 4) * 5);
                              const liveHeight = isRecording
                                ? Math.max(8, Math.round((baseWave + micLevel * 20) * Math.max(0.45, opacity)))
                                : 3.5;
                              return (
                                <span
                                  key={`l-${idx}`}
                                  className={cn(
                                    "w-[3px] rounded-full transition-[height,background-color] duration-75",
                                    isRecording ? "heygen-rec-wave-bar bg-[#D92318]" : "bg-[#D96B63]",
                                  )}
                                  style={{
                                    opacity,
                                    height: `${liveHeight}px`,
                                    animationDelay: isRecording ? `${(14 - idx) * 55}ms` : undefined,
                                  }}
                                />
                              );
                            })}
                          </div>

                          {/* Double-ring record / DỪNG button with SVG progress ring */}
                          <button
                            type="button"
                            aria-label={isRecording ? "Dừng ghi âm" : "Chạm để ghi"}
                            onClick={() => void handleToggleRecording()}
                            className={cn(
                              "group relative inline-flex size-[104px] shrink-0 cursor-pointer items-center justify-center rounded-full bg-white shadow-[0_2px_12px_rgba(15,23,42,0.06)] transition-transform active:scale-95",
                              isRecording ? "border-0" : "border-2 border-neutral-200/90",
                            )}
                          >
                            {isRecording && (
                              <svg
                                aria-hidden="true"
                                viewBox="0 0 104 104"
                                className="pointer-events-none absolute inset-0 size-full -rotate-90"
                              >
                                <circle
                                  cx="52"
                                  cy="52"
                                  r={ringRadius}
                                  fill="none"
                                  stroke="#F3D6D4"
                                  strokeWidth="4"
                                />
                                <circle
                                  cx="52"
                                  cy="52"
                                  r={ringRadius}
                                  fill="none"
                                  stroke={ringColor}
                                  strokeWidth="4"
                                  strokeLinecap="round"
                                  strokeDasharray={ringCircumference}
                                  strokeDashoffset={ringDashOffset}
                                  className="transition-[stroke-dashoffset,stroke] duration-500 ease-linear"
                                />
                              </svg>
                            )}
                            <span
                              className={cn(
                                "inline-flex items-center justify-center rounded-full transition-all duration-200 ease-out",
                                isRecording
                                  ? "size-[78px] bg-[#D92318] text-white shadow-[0_2px_10px_rgba(217,35,24,0.3)] group-hover:scale-105 group-hover:bg-[#C41E14]"
                                  : "size-[78px] bg-gradient-to-b from-neutral-50 to-neutral-100/90 shadow-inner",
                              )}
                            >
                              {isRecording ? (
                                <span className="text-[15px] font-bold tracking-wider text-white">DỪNG</span>
                              ) : (
                                <span className="block size-[44px] rounded-full bg-[#D92318] shadow-[0_2px_10px_rgba(217,35,24,0.3)] transition-all duration-200 ease-out group-hover:scale-110 group-hover:bg-[#C41E14]" />
                              )}
                            </span>
                          </button>

                          {/* Right dotted red waveform */}
                          <div aria-hidden="true" className="flex h-10 items-center gap-[3.5px]">
                            {[1, 1, 1, 0.96, 0.9, 0.82, 0.72, 0.64, 0.56, 0.48, 0.4, 0.32, 0.24, 0.18, 0.12].map((opacity, idx) => {
                              const baseWave = 10 + (((14 - idx) % 4) * 5);
                              const liveHeight = isRecording
                                ? Math.max(8, Math.round((baseWave + micLevel * 20) * Math.max(0.45, opacity)))
                                : 3.5;
                              return (
                                <span
                                  key={`r-${idx}`}
                                  className={cn(
                                    "w-[3px] rounded-full transition-[height,background-color] duration-75",
                                    isRecording ? "heygen-rec-wave-bar bg-[#D92318]" : "bg-[#D96B63]",
                                  )}
                                  style={{
                                    opacity,
                                    height: `${liveHeight}px`,
                                    animationDelay: isRecording ? `${idx * 55}ms` : undefined,
                                  }}
                                />
                              );
                            })}
                          </div>
                        </div>

                        {isRecording ? (
                          <div className="mt-0.5 flex flex-col items-center gap-0.5">
                            <p className="text-[22px] font-bold tabular-nums leading-tight text-on-surface">
                              {formatAudioClock(recordSeconds)}
                            </p>
                            <p className="text-xs font-medium text-[#D92318]">Chạm để dừng</p>
                          </div>
                        ) : (
                          <p className="mt-1 text-[15px] font-semibold text-on-surface">
                            {uploadedAudioFile ? "Chạm để ghi lại" : "Chạm để ghi"}
                          </p>
                        )}
                      </div>
                      );
                    })()}
                  </div>
                )}

                {/* STEP 3 RIGHT PANEL */}
                {step === 3 && deliverySubView === "main" && (
                  <div
                    key="step3-main"
                    className={cn("space-y-4", deliverySubDir === "back" ? "heygen-step-back" : "heygen-step-forward")}
                  >
                    <div>
                      <h3 className="text-[28px]! leading-tight! font-bold! text-on-surface">Bạn thể hiện như thế nào</h3>
                      <p className="mt-1.5 text-[13px] text-on-surface-variant">Tinh chỉnh động tác, giọng nói và tốc độ.</p>
                    </div>

                    <div className="space-y-3">
                      {/* 1. Cử chỉ và giọng điệu */}
                      <button
                        type="button"
                        onClick={() => openDeliverySubView("gesture")}
                        className="flex w-full cursor-pointer items-center gap-3.5 rounded-2xl border border-outline-variant/65 bg-surface-container-lowest p-3.5 text-left transition-colors hover:bg-surface-container-low/50"
                      >
                        <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-[#EBF8FB] text-on-surface">
                          <Hand aria-hidden="true" className="size-5" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-sm font-semibold text-on-surface">Cử chỉ và giọng điệu</span>
                          <span className="block truncate text-xs text-on-surface-variant">
                            {activeGestureStyle.label} · {gestureIntensity === "strong" ? "Mạnh" : "Tinh tế"}
                          </span>
                        </span>
                        <ChevronRight aria-hidden="true" className="size-4 text-on-surface-variant" />
                      </button>

                      {/* 2. Giọng nói */}
                      <button
                        type="button"
                        disabled={Boolean(uploadedAudioFile)}
                        onClick={() => openDeliverySubView("voice")}
                        className={cn(
                          "flex w-full items-center gap-3.5 rounded-2xl border border-outline-variant/65 bg-surface-container-lowest p-3.5 text-left transition-colors",
                          uploadedAudioFile
                            ? "cursor-default opacity-80"
                            : "cursor-pointer hover:bg-surface-container-low/50",
                        )}
                      >
                        <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-[#EBF8FB]">
                          <HeyGenCyanWaveIcon className="size-5" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-sm font-semibold text-on-surface">Giọng nói</span>
                          <span className="block truncate text-xs text-on-surface-variant">
                            {uploadedAudioFile ? "Từ bản ghi của bạn" : selectedVoice?.name || "Chọn giọng nói"}
                          </span>
                        </span>
                        {uploadedAudioFile ? (
                          <Lock aria-hidden="true" className="size-4 text-on-surface-variant" />
                        ) : (
                          <ChevronRight aria-hidden="true" className="size-4 text-on-surface-variant" />
                        )}
                      </button>

                      {/* 3. Tốc độ */}
                      <button
                        type="button"
                        onClick={() => openDeliverySubView("speed")}
                        className="flex w-full cursor-pointer items-center gap-3.5 rounded-2xl border border-outline-variant/65 bg-surface-container-lowest p-3.5 text-left transition-colors hover:bg-surface-container-low/50"
                      >
                        <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-[#EBF8FB] text-on-surface">
                          <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M5.6 17.4A9 9 0 1 1 18.4 17.4" />
                            <path d="M12 13l3.2-3.2" />
                            <circle cx="12" cy="13" r="1.2" fill="currentColor" stroke="none" />
                          </svg>
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-sm font-semibold text-on-surface">Tốc độ</span>
                          <span className="block truncate text-xs tabular-nums text-on-surface-variant">
                            {voiceSpeed.toFixed(1)}x
                          </span>
                        </span>
                        <ChevronRight aria-hidden="true" className="size-4 text-on-surface-variant" />
                      </button>

                      {/* 3. Mẫu avatar */}
                      <button
                        type="button"
                        onClick={() => openDeliverySubView("model")}
                        className="flex w-full cursor-pointer items-center gap-3.5 rounded-2xl border border-outline-variant/65 bg-surface-container-lowest p-3.5 text-left transition-colors hover:bg-surface-container-low/50"
                      >
                        {avatarModelFamily === "avatar3" ? (
                          <HeyGenAvatar3Orb className="size-10" />
                        ) : (
                          <HeyGenAvatar6Orb className="size-10 text-base" />
                        )}
                        <span className="min-w-0 flex-1">
                          <span className="block text-sm font-semibold text-on-surface">Mẫu avatar</span>
                          <span className="block truncate text-xs text-on-surface-variant">
                            {resolvedModelDisplayLabel}
                          </span>
                        </span>
                        <ChevronRight aria-hidden="true" className="size-4 text-on-surface-variant" />
                      </button>
                    </div>
                  </div>
                )}

                {/* STEP 3 SUB-VIEW: CỬ CHỈ VÀ GIỌNG ĐIỆU */}
                {step === 3 && deliverySubView === "gesture" && (
                  <div key="step3-gesture" className="heygen-step-forward space-y-5">
                    <h3 className="text-[24px]! leading-tight! font-bold! text-on-surface">Cử chỉ và giọng điệu</h3>

                    <div className="space-y-2.5">
                      <div>
                        <p className="text-sm font-semibold text-on-surface">Mức độ biểu cảm</p>
                        <p className="text-xs text-on-surface-variant">Mức độ người dẫn di chuyển và biểu lộ cảm xúc</p>
                      </div>
                      <div className="grid grid-cols-2 rounded-full bg-surface-container-low p-1">
                        {([
                          { id: "subtle" as const, label: "Tinh tế" },
                          { id: "strong" as const, label: "Mạnh" },
                        ]).map((opt) => {
                          const active = draftGestureIntensity === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => setDraftGestureIntensity(opt.id)}
                              className={cn(
                                "h-9 cursor-pointer rounded-full text-xs font-semibold transition-all",
                                active
                                  ? "bg-surface-container-lowest text-on-surface shadow-xs"
                                  : "text-on-surface-variant hover:text-on-surface",
                              )}
                            >
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Style chips */}
                    <div className="flex flex-wrap gap-2">
                      {GESTURE_STYLES.map((style) => {
                        const active = draftGestureStyleId === style.id;
                        return (
                          <button
                            key={style.id}
                            type="button"
                            onClick={() => setDraftGestureStyleId(style.id)}
                            className={cn(
                              "inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors",
                              active
                                ? "border-[#22B8CF] bg-[#EBF8FB] font-semibold text-on-surface"
                                : "border-outline-variant/75 bg-surface-container-lowest text-on-surface hover:bg-surface-container-low",
                            )}
                          >
                            {active ? (
                              <Check aria-hidden="true" className="size-3.5 text-[#0EA5C6] stroke-[2.5]" />
                            ) : style.id === "auto" ? (
                              <HeyGenSparkleIcon className="size-3.5 text-on-surface-variant" />
                            ) : style.id === "custom" ? (
                              <Pencil aria-hidden="true" className="size-3 text-on-surface-variant" />
                            ) : null}
                            <span>{style.label}</span>
                          </button>
                        );
                      })}
                    </div>

                    {/* Selected style detail / custom prompt card */}
                    <div className="rounded-2xl border border-outline-variant/65 bg-surface-container-lowest p-4">
                      <div className="flex flex-wrap items-baseline gap-2">
                        <span className="text-sm font-semibold text-on-surface">{draftGestureStyle.label}</span>
                        <span className="text-xs text-on-surface-variant">{draftGestureStyle.subtitle}</span>
                      </div>

                      {draftGestureStyleId === "custom" ? (
                        <div className="mt-3 rounded-xl border border-primary bg-surface-container-lowest p-3">
                          <textarea
                            rows={3}
                            value={draftCustomMotionPrompt}
                            onChange={(e) => setDraftCustomMotionPrompt(e.target.value)}
                            placeholder="Mô tả cử chỉ tay, nét mặt hoặc phong thái bạn muốn..."
                            className="w-full resize-none border-0! bg-transparent text-xs leading-relaxed text-on-surface shadow-none! outline-none! ring-0! placeholder:text-on-surface-variant/55 focus:border-0! focus:outline-none! focus:ring-0!"
                          />
                        </div>
                      ) : (
                        <div className="mt-3 flex flex-col items-center justify-center rounded-xl bg-surface-container-low/80 px-4 py-8 text-center">
                          <span className="text-xs font-medium text-on-surface-variant">
                            {draftGestureStyleId === "none"
                              ? "Giữ nguyên cử chỉ tự nhiên theo cảnh quay gốc"
                              : `Áp dụng phong thái "${draftGestureStyle.label}" (${draftGestureIntensity === "strong" ? "biểu cảm mạnh" : "biểu cảm tinh tế"}) khi tạo video`}
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* STEP 3 SUB-VIEW: GIỌNG NÓI */}
                {step === 3 && deliverySubView === "voice" && (
                  <div key="step3-voice" className="heygen-step-forward space-y-4">
                    <h3 className="text-[24px]! leading-tight! font-bold! text-on-surface">Giọng nói</h3>

                    {/* Voice selector dropdown */}
                    <div className="relative">
                      <button
                        type="button"
                        onClick={() => setIsVoiceDropdownOpen((o) => !o)}
                        className="inline-flex cursor-pointer items-center gap-1.5 rounded-full py-1 pr-2 text-sm font-semibold text-on-surface hover:bg-surface-container-low"
                      >
                        <span className="truncate">{draftVoice?.name || "Chọn giọng nói"}</span>
                        <ChevronDown aria-hidden="true" className="size-4 text-on-surface-variant" />
                      </button>

                      {isVoiceDropdownOpen && (
                        <div className="absolute left-0 top-full z-30 mt-1 max-h-56 w-full overflow-y-auto rounded-2xl border border-outline-variant/75 bg-surface-container-lowest p-1.5 shadow-xl">
                          {allVoices.map((v) => (
                            <button
                              key={v.id}
                              type="button"
                              onClick={() => {
                                setDraftVoiceId(v.id);
                                setIsVoiceDropdownOpen(false);
                              }}
                              className={cn(
                                "flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-xs transition-colors hover:bg-surface-container-low",
                                v.id === draftVoice?.id && "bg-primary/10 font-semibold text-primary",
                              )}
                            >
                              <span className="truncate">{v.name}</span>
                              {v.id === draftVoice?.id && <Check aria-hidden="true" className="size-3.5 shrink-0" />}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Cyan waveform audio preview pill */}
                    <div className="flex items-center gap-3 rounded-2xl bg-[#EBF8FB]/85 px-3.5 py-2.5">
                      <button
                        type="button"
                        disabled={isGeneratingTtsPreview || !script.trim() || !draftVoice?.id}
                        onClick={() => void handleToggleTtsPreview(draftVoice?.id, draftVoiceSpeed)}
                        aria-label="Nghe thử giọng nói"
                        className="inline-flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-full bg-neutral-900 text-white transition-colors hover:bg-neutral-800 disabled:opacity-50"
                      >
                        {isGeneratingTtsPreview ? (
                          <LoaderCircle aria-hidden="true" className="size-4 animate-spin" />
                        ) : isPlayingPreview ? (
                          <Pause aria-hidden="true" className="size-4" />
                        ) : (
                          <Play aria-hidden="true" className="ml-0.5 size-4 fill-current" />
                        )}
                      </button>
                      <div aria-hidden="true" className="flex flex-1 items-center justify-between gap-[2px] overflow-hidden">
                        {VOICE_WAVEFORM_BARS.map((h, i) => (
                          <span
                            key={i}
                            className={cn(
                              "w-[2.5px] rounded-full transition-colors",
                              isPlayingPreview ? "bg-[#0EA5C6]/75 animate-pulse" : "bg-neutral-400/55",
                            )}
                            style={{ height: `${h}px` }}
                          />
                        ))}
                      </div>
                      <span className="shrink-0 text-xs font-medium tabular-nums text-on-surface-variant">
                        {audioDuration > 0 ? formatAudioClock(audioDuration) : "0:00"}
                      </span>
                    </div>

                    {/* Voice engine, speed & advanced settings */}
                    <div className="space-y-4 rounded-2xl border border-outline-variant/65 bg-surface-container-lowest p-4">
                      {HEYGEN_VOICE_ENGINES.length > 1 && (
                        <div className="flex items-center justify-between gap-3">
                          <span className="text-sm font-medium text-on-surface">Động cơ</span>
                          <select
                            aria-label="Động cơ giọng nói"
                            value={draftVoiceEngine}
                            onChange={(e) => {
                              const nextEngine = e.target.value as HeyGenVoiceEngineId;
                              setDraftVoiceEngine(nextEngine);
                              setDraftVoiceModel(HEYGEN_VOICE_MODELS[nextEngine][0]?.id || "");
                            }}
                            className="cursor-pointer rounded-lg border-0 bg-transparent text-right text-sm font-medium text-on-surface focus:outline-none"
                          >
                            {HEYGEN_VOICE_ENGINES.map((eng) => (
                              <option key={eng.id} value={eng.id}>
                                {eng.label}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}

                      <div className={cn("space-y-2", HEYGEN_VOICE_ENGINES.length > 1 && "border-t border-outline-variant/45 pt-4")}>
                        <div className="flex items-center justify-between">
                          <span className="text-sm font-medium text-on-surface">Tốc độ</span>
                          <span className="text-sm font-semibold tabular-nums text-on-surface">
                            {draftVoiceSpeed.toFixed(1)}x
                          </span>
                        </div>
                        <input
                          type="range"
                          min={0.5}
                          max={1.5}
                          step={0.1}
                          value={draftVoiceSpeed}
                          onChange={(e) => setDraftVoiceSpeed(Number(e.target.value))}
                          className="w-full accent-neutral-900"
                        />
                      </div>

                      <div className="border-t border-outline-variant/45 pt-3">
                        <button
                          type="button"
                          onClick={() => setIsVoiceAdvancedOpen((o) => !o)}
                          className="inline-flex cursor-pointer items-center gap-1 text-xs font-medium text-on-surface-variant hover:text-on-surface"
                        >
                          <span>Nâng cao</span>
                          <ChevronDown
                            aria-hidden="true"
                            className={cn("size-3.5 transition-transform", isVoiceAdvancedOpen && "rotate-180")}
                          />
                        </button>

                        {isVoiceAdvancedOpen && (
                          <div className="mt-3 space-y-3">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs text-on-surface-variant">Mô hình giọng</span>
                              <select
                                aria-label="Mô hình giọng nói"
                                value={draftVoiceModel}
                                onChange={(e) => setDraftVoiceModel(e.target.value)}
                                className="cursor-pointer rounded-lg border border-outline-variant/70 bg-surface-container-lowest px-2 py-1 text-xs text-on-surface focus:border-primary focus:outline-none"
                              >
                                {HEYGEN_VOICE_MODELS[draftVoiceEngine].map((m) => (
                                  <option key={m.id} value={m.id}>
                                    {m.label}
                                  </option>
                                ))}
                              </select>
                            </div>
                            <div className="space-y-1">
                              <div className="flex items-center justify-between text-xs">
                                <span className="text-on-surface-variant">Cao độ (Pitch)</span>
                                <span className="font-semibold tabular-nums text-on-surface">
                                  {draftVoicePitch > 0 ? `+${draftVoicePitch}` : draftVoicePitch}
                                </span>
                              </div>
                              <input
                                type="range"
                                min={-5}
                                max={5}
                                step={1}
                                value={draftVoicePitch}
                                onChange={(e) => setDraftVoicePitch(Number(e.target.value))}
                                className="w-full accent-neutral-900"
                              />
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {/* STEP 3 SUB-VIEW: TỐC ĐỘ */}
                {step === 3 && deliverySubView === "speed" && (
                  <div key="step3-speed" className="heygen-step-forward space-y-4">
                    <h3 className="text-[24px]! leading-tight! font-bold! text-on-surface">Tốc độ</h3>

                    <div className="overflow-hidden rounded-2xl border border-outline-variant/65 bg-surface-container-lowest divide-y divide-outline-variant/45">
                      {RECORDED_SPEED_OPTIONS.map((opt) => {
                        const active = Math.abs(draftVoiceSpeed - opt.value) < 0.01;
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            onClick={() => {
                              setDraftVoiceSpeed(opt.value);
                              if (previewAudioRef.current) {
                                previewAudioRef.current.pause();
                                setIsPlayingPreview(false);
                              }
                              const previewSrc = uploadedAudioPreviewUrl || ttsPreviewUrl;
                              if (previewSrc) {
                                const audio = new Audio(previewSrc);
                                audio.playbackRate = opt.value;
                                previewAudioRef.current = audio;
                                audio.onloadedmetadata = () => {
                                  if (Number.isFinite(audio.duration)) setAudioDuration(audio.duration);
                                };
                                audio.ontimeupdate = () => {
                                  setAudioCurrentTime(audio.currentTime);
                                  if (Number.isFinite(audio.duration) && audio.duration > 0) {
                                    setAudioDuration(audio.duration);
                                  }
                                };
                                audio.onended = () => {
                                  setIsPlayingPreview(false);
                                  setAudioCurrentTime(0);
                                };
                                audio.onerror = () => setIsPlayingPreview(false);
                                setIsPlayingPreview(true);
                                void audio.play().catch(() => setIsPlayingPreview(false));
                              } else if (script.trim() && selectedVoice?.id) {
                                void handleToggleTtsPreview(selectedVoice.id, opt.value);
                              }
                            }}
                            className={cn(
                              "flex w-full cursor-pointer items-center gap-3 px-4 py-3.5 text-left transition-colors",
                              active ? "bg-surface-container-low/70" : "hover:bg-surface-container-low/40",
                            )}
                          >
                            <span
                              className={cn(
                                "inline-flex size-5 shrink-0 items-center justify-center rounded-full border-2 transition-colors",
                                active ? "border-neutral-900 bg-neutral-900" : "border-outline-variant bg-transparent",
                              )}
                            >
                              {active && (
                                <span aria-hidden="true" className="inline-flex h-2.5 items-center gap-[1.5px]">
                                  <span
                                    className="heygen-rec-wave-bar h-2 w-[1.5px] rounded-full bg-white"
                                    style={{ animationDelay: "0ms" }}
                                  />
                                  <span
                                    className="heygen-rec-wave-bar h-2.5 w-[1.5px] rounded-full bg-white"
                                    style={{ animationDelay: "150ms" }}
                                  />
                                  <span
                                    className="heygen-rec-wave-bar h-2 w-[1.5px] rounded-full bg-white"
                                    style={{ animationDelay: "300ms" }}
                                  />
                                </span>
                              )}
                            </span>
                            <span className={cn("text-sm text-on-surface", active ? "font-semibold" : "font-normal")}>
                              {opt.label}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* STEP 3 SUB-VIEW: MẪU AVATAR (BỎ 2K) */}
                {step === 3 && deliverySubView === "model" && (
                  <div key="step3-model" className="heygen-step-forward space-y-4">
                    <div>
                      <h3 className="text-[24px]! leading-tight! font-bold! text-on-surface">Mẫu avatar</h3>
                      <p className="mt-1 text-xs text-on-surface-variant">
                        Mô hình dùng để tạo chuyển động cho avatar của bạn
                      </p>
                    </div>

                    <div className="overflow-hidden rounded-2xl border border-outline-variant/65 bg-surface-container-lowest divide-y divide-outline-variant/50">
                      {/* Avatar 6 */}
                      <div className="space-y-3.5 p-4">
                        <button
                          type="button"
                          onClick={() => setDraftAvatarModelFamily("avatar6")}
                          className="flex w-full cursor-pointer items-start gap-3 text-left"
                        >
                          <span
                            className={cn(
                              "mt-1 inline-flex size-4 shrink-0 items-center justify-center rounded-full border-2 transition-colors",
                              draftAvatarModelFamily === "avatar6"
                                ? "border-neutral-900 bg-neutral-900"
                                : "border-outline-variant bg-transparent",
                            )}
                          >
                            {draftAvatarModelFamily === "avatar6" && (
                              <span className="size-1.5 rounded-full bg-white" />
                            )}
                          </span>
                          <HeyGenAvatar6Orb className="size-9 text-sm" />
                          <span className="min-w-0 flex-1">
                            <span className="block text-sm font-semibold text-on-surface">Avatar 6</span>
                            <span className="mt-0.5 block text-xs leading-relaxed text-on-surface-variant">
                              Chuyển động và biểu cảm chân thực nhất, điều khiển bằng kịch bản của bạn.
                            </span>
                          </span>
                        </button>

                        {draftAvatarModelFamily === "avatar6" && (
                          <div className="space-y-3 pl-7">
                            {/* Tiêu chuẩn / Pro */}
                            <div className="grid grid-cols-2 rounded-full bg-surface-container-low p-1">
                              <button
                                type="button"
                                onClick={() => setDraftAvatar6Tier("standard")}
                                className={cn(
                                  "h-9 cursor-pointer rounded-full text-xs font-semibold transition-all",
                                  draftAvatar6Tier === "standard"
                                    ? "bg-surface-container-lowest text-on-surface shadow-xs"
                                    : "text-on-surface-variant hover:text-on-surface",
                                )}
                              >
                                Tiêu chuẩn
                              </button>
                              <button
                                type="button"
                                onClick={() => setDraftAvatar6Tier("pro")}
                                className={cn(
                                  "inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-full text-xs font-semibold transition-all",
                                  draftAvatar6Tier === "pro"
                                    ? "bg-surface-container-lowest text-on-surface shadow-xs"
                                    : "text-on-surface-variant hover:text-on-surface",
                                )}
                              >
                                <svg aria-hidden="true" viewBox="0 0 16 16" className="size-3.5 text-amber-500" fill="currentColor">
                                  <path d="M3.2 2.5h9.6l2.4 3.8L8 14.2.8 6.3l2.4-3.8Z" />
                                </svg>
                                <span>Pro</span>
                              </button>
                            </div>

                            {/* Resolution: 720p / 1080p (no 2K) */}
                            <div className="flex items-center gap-2">
                              {(["720p", "1080p"] as const).map((res) => {
                                const active = draftVideoResolution === res;
                                return (
                                  <button
                                    key={res}
                                    type="button"
                                    onClick={() => setDraftVideoResolution(res)}
                                    className={cn(
                                      "inline-flex h-8 cursor-pointer items-center gap-1 rounded-full border px-3 text-xs font-medium transition-colors",
                                      active
                                        ? "border-[#22B8CF] bg-[#EBF8FB] font-semibold text-on-surface"
                                        : "border-outline-variant/75 bg-surface-container-lowest text-on-surface hover:bg-surface-container-low",
                                    )}
                                  >
                                    {active && <Check aria-hidden="true" className="size-3 text-[#0EA5C6] stroke-[2.5]" />}
                                    <span>{res}</span>
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Avatar III */}
                      <div className="p-4">
                        <button
                          type="button"
                          onClick={() => setDraftAvatarModelFamily("avatar3")}
                          className="flex w-full cursor-pointer items-start gap-3 text-left"
                        >
                          <span
                            className={cn(
                              "mt-1 inline-flex size-4 shrink-0 items-center justify-center rounded-full border-2 transition-colors",
                              draftAvatarModelFamily === "avatar3"
                                ? "border-neutral-900 bg-neutral-900"
                                : "border-outline-variant bg-transparent",
                            )}
                          >
                            {draftAvatarModelFamily === "avatar3" && (
                              <span className="size-1.5 rounded-full bg-white" />
                            )}
                          </span>
                          <HeyGenAvatar3Orb className="size-9" />
                          <span className="min-w-0 flex-1">
                            <span className="block text-sm font-semibold text-on-surface">Avatar III</span>
                            <span className="mt-0.5 block text-xs leading-relaxed text-on-surface-variant">
                              Chỉ đồng bộ khẩu hình. Chuyển động và biểu cảm không theo kịch bản
                            </span>
                          </span>
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* BOTTOM NAVIGATION ROW */}
              <div className="mt-6 flex items-center justify-between gap-3 pt-2">
                {step === "edit-look" ? (
                  <>
                    <button
                      type="button"
                      disabled={isGeneratingInlineLook}
                      onClick={() => goStep(1, "back")}
                      className="inline-flex h-11 cursor-pointer items-center gap-1 rounded-full px-3 text-sm font-medium text-on-surface-variant transition-colors hover:bg-surface-container-low hover:text-on-surface disabled:opacity-50"
                    >
                      <ChevronLeft aria-hidden="true" className="size-4" />
                      <span>Quay lại</span>
                    </button>
                    <button
                      type="button"
                      disabled={!canGenerateInlineLook || isGeneratingInlineLook}
                      onClick={() => void handleGenerateInlineLook()}
                      className="inline-flex h-11 flex-1 cursor-pointer items-center justify-center gap-2 rounded-full bg-neutral-900 px-5 text-sm font-semibold text-white transition-colors hover:bg-neutral-800 disabled:cursor-not-allowed disabled:bg-surface-container-low disabled:text-on-surface-variant/60"
                    >
                      {isGeneratingInlineLook ? (
                        <LoaderCircle aria-hidden="true" className="size-4 animate-spin" />
                      ) : (
                        <HeyGenSparkleIcon className="size-4" />
                      )}
                      <span>{isGeneratingInlineLook ? "Đang tạo look..." : "Tạo look"}</span>
                    </button>
                  </>
                ) : step === 1 ? (
                  <button
                    type="button"
                    onClick={() => goStep(2, "forward")}
                    className="inline-flex h-11 w-full cursor-pointer items-center justify-center rounded-full bg-neutral-900 px-6 text-sm font-semibold text-white transition-colors hover:bg-neutral-800"
                  >
                    Tiếp theo: Kịch bản
                  </button>
                ) : step === 2 ? (
                  <>
                    <button
                      type="button"
                      onClick={() => goStep(1, "back")}
                      className="inline-flex h-11 cursor-pointer items-center gap-1 rounded-full px-3 text-sm font-medium text-on-surface-variant transition-colors hover:bg-surface-container-low hover:text-on-surface"
                    >
                      <ChevronLeft aria-hidden="true" className="size-4" />
                      <span>Quay lại</span>
                    </button>
                    <button
                      type="button"
                      disabled={!canProceedFromStep2}
                      onClick={() => goStep(3, "forward")}
                      className="inline-flex h-11 flex-1 cursor-pointer items-center justify-center rounded-full bg-neutral-900 px-5 text-sm font-semibold text-white transition-colors hover:bg-neutral-800 disabled:cursor-not-allowed disabled:bg-surface-container-low disabled:text-on-surface-variant/60"
                    >
                      Tiếp theo: Giao hàng
                    </button>
                  </>
                ) : step === 3 && deliverySubView !== "main" ? (
                  <>
                    <button
                      type="button"
                      onClick={closeDeliverySubView}
                      className="inline-flex h-11 cursor-pointer items-center gap-1 rounded-full px-3 text-sm font-medium text-on-surface-variant transition-colors hover:bg-surface-container-low hover:text-on-surface"
                    >
                      <ChevronLeft aria-hidden="true" className="size-4" />
                      <span>Quay lại</span>
                    </button>
                    <button
                      type="button"
                      disabled={
                        (deliverySubView === "gesture" && !isGestureDirty) ||
                        (deliverySubView === "voice" && !isVoiceDirty) ||
                        (deliverySubView === "speed" && !isSpeedDirty) ||
                        (deliverySubView === "model" && !isModelDirty)
                      }
                      onClick={() => {
                        if (deliverySubView === "gesture") {
                          setGestureIntensity(draftGestureIntensity);
                          setGestureStyleId(draftGestureStyleId);
                          setCustomMotionPrompt(draftCustomMotionPrompt.trim());
                        } else if (deliverySubView === "voice") {
                          if (draftVoiceId) setSelectedVoiceId(draftVoiceId);
                          setVoiceEngine(draftVoiceEngine);
                          setVoiceModel(draftVoiceModel);
                          setVoiceSpeed(draftVoiceSpeed);
                          setVoicePitch(draftVoicePitch);
                          setTtsPreviewUrl("");
                        } else if (deliverySubView === "speed") {
                          setVoiceSpeed(draftVoiceSpeed);
                          setTtsPreviewUrl("");
                        } else if (deliverySubView === "model") {
                          setAvatarModelFamily(draftAvatarModelFamily);
                          setAvatar6Tier(draftAvatar6Tier);
                          setVideoResolution(draftVideoResolution);
                        }
                        closeDeliverySubView();
                      }}
                      className="inline-flex h-11 flex-1 cursor-pointer items-center justify-center rounded-full bg-neutral-900 px-5 text-sm font-semibold text-white transition-colors hover:bg-neutral-800 disabled:cursor-not-allowed disabled:bg-surface-container-low disabled:text-on-surface-variant/60"
                    >
                      Áp dụng thay đổi
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setDeliverySubView("main");
                        goStep(2, "back");
                      }}
                      className="inline-flex h-11 cursor-pointer items-center gap-1 rounded-full px-3 text-sm font-medium text-on-surface-variant transition-colors hover:bg-surface-container-low hover:text-on-surface"
                    >
                      <ChevronLeft aria-hidden="true" className="size-4" />
                      <span>Quay lại</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleGenerateVideo()}
                      className="inline-flex h-11 flex-1 cursor-pointer items-center justify-center gap-2 rounded-full bg-neutral-900 px-5 text-sm font-semibold text-white transition-colors hover:bg-neutral-800"
                    >
                      <HeyGenSparkleIcon className="size-4" />
                      <span>Tạo video</span>
                    </button>
                  </>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
