export const HEYGEN_THEME = {
  workspaceBg: "bg-surface-container-lowest",
  surface: "bg-surface-container-lowest",
  surfaceMuted: "bg-surface-container-low",
  surfaceSoft: "bg-surface-container",
  border: "border-outline-variant",
  accentBorder: "border-primary",
  accentBg: "bg-primary/10",
  accentSolid: "bg-primary",
  accentSolidHover: "hover:bg-primary/90",
  textMuted: "text-on-surface-variant",
  card: "rounded-2xl border border-outline-variant bg-surface-container-lowest shadow-xs",
} as const;

export type HeyGenEngineType =
  | "heygen-avatar-6"
  | "heygen-avatar-6-turbo"
  | "avatar_v"
  | "avatar_iv"
  | "avatar_iii";

export const HEYGEN_LIP_SYNC_MODEL_ID = "Đồng bộ khẩu hình";

export const HEYGEN_MODEL_OPTIONS = [
  {
    id: "Pro",
    description: "Độ chân thực cao nhất, chạy bằng Avatar 6",
    icon: "pro",
    engineType: "heygen-avatar-6" as const,
    resolution: "1080p" as const,
  },
  {
    id: "Tiêu chuẩn",
    description: "Chuyển động sống động, chạy bằng Avatar 6",
    icon: "standard",
    engineType: "heygen-avatar-6-turbo" as const,
    resolution: "1080p" as const,
  },
  {
    id: "Avatar V",
    description: "Chuyển động tự nhiên theo nội dung.",
    icon: "V",
    engineType: "avatar_v" as const,
    resolution: "720p" as const,
  },
  {
    id: "Avatar IV",
    description: "Chuyển động tiêu chuẩn, dễ dùng.",
    icon: "IV",
    engineType: "avatar_iv" as const,
    resolution: "720p" as const,
  },
  {
    id: HEYGEN_LIP_SYNC_MODEL_ID,
    description: "Chỉ đồng bộ khẩu hình. Cử chỉ và biểu cảm không theo kịch bản",
    icon: "lipsync",
    engineType: "avatar_iii" as const,
    resolution: "720p" as const,
  },
] as const;

export function getHeyGenModelIdByEngineType(engineType?: string): string {
  const matched = HEYGEN_MODEL_OPTIONS.find((item) => item.engineType === engineType);
  return matched?.id ?? "Avatar V";
}

export function isHeyGenLipSyncModel(modelId?: string): boolean {
  return modelId === HEYGEN_LIP_SYNC_MODEL_ID || modelId === "Avatar III";
}

export type HeyGenVoiceEngineId = "heygen" | "elevenlabs";
export type HeyGenVoiceDeliveryMode = "none" | "enhance" | "direct" | "mirror";

export type ElevenLabsStabilityPreset = "creative" | "natural" | "robust";

export type HeyGenVoiceSettings = {
  engine: HeyGenVoiceEngineId;
  model: string;
  speed: number;
  volume: number;
  language: string;
  accent: string;
  similarity: number;
  tone: string;
  expressiveness: number;
  pitch: number;
  intonation: number;
  stability: ElevenLabsStabilityPreset;
  deliveryMode: HeyGenVoiceDeliveryMode;
  deliveryPreset: string;
  deliveryPrompt: string;
  applyDeliveryToAllScenes: boolean;
};

export const ELEVENLABS_STABILITY_OPTIONS = [
  { id: "creative" as const, label: "Sáng tạo" },
  { id: "natural" as const, label: "Tự nhiên" },
  { id: "robust" as const, label: "Ổn định" },
] as const;

export const HEYGEN_VOICE_ENGINES = [
  { id: "heygen" as const, label: "HeyGen Voice" },
  { id: "elevenlabs" as const, label: "ElevenLabs" },
] as const;

export const HEYGEN_VOICE_MODELS: Record<HeyGenVoiceEngineId, ReadonlyArray<{ id: string; label: string }>> = {
  heygen: [
    { id: "heygen-voice-1", label: "heygen-voice-1" },
    { id: "heygen-voice-1-turbo", label: "heygen-voice-1-turbo" },
  ],
  elevenlabs: [
    { id: "eleven_v4", label: "ElevenLabs v4" },
    { id: "eleven_turbo_v2_5", label: "Turbo v2.5" },
    { id: "eleven_v3", label: "ElevenLabs v3" },
  ],
};

export const HEYGEN_VOICE_ENHANCE_KEYWORDS = [
  { tag: "[friendly]", label: "Thân thiện" },
  { tag: "[calm]", label: "Bình tĩnh" },
  { tag: "[confident]", label: "Tự tin" },
  { tag: "[excited]", label: "Hào hứng" },
  { tag: "[warm]", label: "Ấm áp" },
  { tag: "[serious]", label: "Nghiêm túc" },
  { tag: "[laughs]", label: "Cười nhẹ" },
  { tag: "[pause]", label: "Ngắt nhịp" },
] as const;

export const HEYGEN_VOICE_DELIVERY_PRESETS = [
  {
    id: "default",
    label: "Mặc định",
    subtitle: "balanced delivery",
    description: "Giữ nhịp điệu, cao độ và sắc thái tự nhiên mặc định của giọng đọc đã chọn.",
  },
  {
    id: "friendly",
    label: "Friendly",
    subtitle: "conversational baseline",
    description:
      "The speaker has a mid-range pitch and a conversational, informal tone. The delivery is relaxed and unhurried, with a natural, even rhythm. There is a natural expressiveness in the voice, with slight variations in pitch that keep the delivery engaging.",
  },
  {
    id: "confident",
    label: "Confident",
    subtitle: "assured and clear",
    description:
      "The speaker delivers lines with steady pacing, crisp articulation, and an authoritative yet approachable tone that conveys expertise and trust.",
  },
  {
    id: "excited",
    label: "Excited",
    subtitle: "upbeat and energetic",
    description:
      "The speaker uses a brighter pitch, faster cadence, and lively inflection to create enthusiasm and momentum.",
  },
  {
    id: "calm",
    label: "Calm",
    subtitle: "gentle and composed",
    description:
      "The speaker maintains a soft, measured pace with smooth transitions and soothing vocal warmth.",
  },
  {
    id: "warm",
    label: "Warm",
    subtitle: "empathetic and welcoming",
    description:
      "The speaker sounds caring, sincere, and personable, with gentle emphasis and welcoming intonation.",
  },
  {
    id: "brisk",
    label: "Brisk",
    subtitle: "crisp and fast-paced",
    description:
      "The speaker speaks concisely with an energetic, forward-moving rhythm ideal for short-form updates.",
  },
  {
    id: "emphatic",
    label: "Emphatic",
    subtitle: "expressive emphasis",
    description:
      "The speaker highlights key phrases with deliberate vocal stress and clear pauses for impact.",
  },
] as const;

export const DEFAULT_HEYGEN_VOICE_SETTINGS: HeyGenVoiceSettings = {
  engine: "heygen",
  model: "heygen-voice-1",
  speed: 1,
  volume: 100,
  language: "Vietnamese",
  accent: "original",
  similarity: 2,
  tone: "default",
  expressiveness: 0.5,
  pitch: 0,
  intonation: 1,
  stability: "natural",
  deliveryMode: "none",
  deliveryPreset: "default",
  deliveryPrompt: "",
  applyDeliveryToAllScenes: true,
};

export const HEYGEN_CAPTION_STYLES = [
  { id: "brand", label: "Brand Kit", sample: "Bring your story to life" },
  { id: "clean", label: "Clean", sample: "Bring your story to life" },
  { id: "outline", label: "Outline", sample: "BRING YOUR STORY TO LIFE" },
  { id: "highlight", label: "Highlight", sample: "Bring your story to life" },
] as const;

export const HEYGEN_CAPTION_FONTS = [
  '"Be Vietnam Pro", Inter, sans-serif',
  'Inter, "Segoe UI", sans-serif',
  'Georgia, "Times New Roman", serif',
  '"Times New Roman", Georgia, serif',
];
