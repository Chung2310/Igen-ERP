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
    id: HEYGEN_LIP_SYNC_MODEL_ID,
    description: "Chỉ đồng bộ khẩu hình. Cử chỉ và biểu cảm không theo kịch bản",
    icon: "lipsync",
    engineType: "avatar_iii" as const,
    resolution: "720p" as const,
  },
] as const;

export function getHeyGenModelIdByEngineType(engineType?: string): string {
  const matched = HEYGEN_MODEL_OPTIONS.find((item) => item.engineType === engineType);
  return matched?.id ?? "Tiêu chuẩn";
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

export const HEYGEN_VOICE_ENGINES: ReadonlyArray<{ id: HeyGenVoiceEngineId; label: string }> = [
  { id: "heygen", label: "HeyGen Voice" },
];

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

export type HeyGenCaptionCategory = "all" | "modern" | "bold" | "minimal" | "classic";

export type HeyGenCaptionStyleDefinition = {
  id: string;
  label: string;
  category: Exclude<HeyGenCaptionCategory, "all">;
  featured?: boolean;
  cardBg: string;
  sample: string;
  accentWord?: string;
  fontFamily: string;
  fontSize: number;
  primaryColor: string;
  secondaryColor: string;
  backgroundColor: string;
  backgroundOpacity: number;
  outlineColor: string;
  outlineWidth: number;
  uppercase: boolean;
  italic: boolean;
  bold: boolean;
  borderStyle: 1 | 3;
};

export type HeyGenCaptionStylePayload = {
  presetId: string;
  fontFamily: string;
  fontSize: number;
  primaryColor: string;
  secondaryColor: string;
  backgroundColor: string;
  backgroundOpacity: number;
  outlineColor: string;
  outlineWidth: number;
  uppercase: boolean;
  italic: boolean;
  bold: boolean;
  borderStyle: 1 | 3;
  positionX: number;
  positionY: number;
};

export const HEYGEN_CAPTION_CATEGORIES: ReadonlyArray<{ id: HeyGenCaptionCategory; label: string }> = [
  { id: "all", label: "Tất cả" },
  { id: "modern", label: "Hiện đại" },
  { id: "bold", label: "Nổi bật" },
  { id: "minimal", label: "Tối giản" },
  { id: "classic", label: "Cổ điển" },
];

export const HEYGEN_CAPTION_STYLES: ReadonlyArray<HeyGenCaptionStyleDefinition> = [
  {
    id: "brand",
    label: "Brand",
    category: "classic",
    featured: true,
    cardBg: "#1F2028",
    sample: "Bring your story to life",
    accentWord: "life",
    fontFamily: 'Georgia, "Times New Roman", serif',
    fontSize: 30,
    primaryColor: "#FFFFFF",
    secondaryColor: "#7C6CF6",
    backgroundColor: "#1F2028",
    backgroundOpacity: 0,
    outlineColor: "#111827",
    outlineWidth: 2,
    uppercase: false,
    italic: false,
    bold: true,
    borderStyle: 1,
  },
  {
    id: "modern-dark",
    label: "Modern Dark",
    category: "modern",
    cardBg: "#FFFFFF",
    sample: "Bring your story to life",
    accentWord: "life",
    fontFamily: '"Be Vietnam Pro", Inter, sans-serif',
    fontSize: 28,
    primaryColor: "#111827",
    secondaryColor: "#00A3C4",
    backgroundColor: "#FFFFFF",
    backgroundOpacity: 0.9,
    outlineColor: "#FFFFFF",
    outlineWidth: 2,
    uppercase: false,
    italic: false,
    bold: true,
    borderStyle: 3,
  },
  {
    id: "wiggle-karaoke",
    label: "Wiggle Karaoke",
    category: "bold",
    cardBg: "#1E222B",
    sample: "BRING YOUR STORY TO LIFE",
    accentWord: "LIFE",
    fontFamily: '"Be Vietnam Pro", Inter, sans-serif',
    fontSize: 30,
    primaryColor: "#FFFFFF",
    secondaryColor: "#4ADE80",
    backgroundColor: "#000000",
    backgroundOpacity: 0,
    outlineColor: "#0F172A",
    outlineWidth: 3,
    uppercase: true,
    italic: false,
    bold: true,
    borderStyle: 1,
  },
  {
    id: "slow-grow",
    label: "Slow Grow Keyword",
    category: "bold",
    cardBg: "#1F232C",
    sample: "BRING YOUR STORY TO LIFE",
    accentWord: "STORY",
    fontFamily: '"Be Vietnam Pro", Inter, sans-serif',
    fontSize: 28,
    primaryColor: "#4ADE80",
    secondaryColor: "#FACC15",
    backgroundColor: "#000000",
    backgroundOpacity: 0,
    outlineColor: "#0F172A",
    outlineWidth: 3,
    uppercase: true,
    italic: false,
    bold: true,
    borderStyle: 1,
  },
  {
    id: "amber-serif-glow",
    label: "Amber Serif Glow",
    category: "classic",
    cardBg: "#E6F4F9",
    sample: "Bring your story to life",
    accentWord: "story",
    fontFamily: 'Georgia, "Times New Roman", serif',
    fontSize: 30,
    primaryColor: "#F59E0B",
    secondaryColor: "#D97706",
    backgroundColor: "#000000",
    backgroundOpacity: 0,
    outlineColor: "#78350F",
    outlineWidth: 2,
    uppercase: false,
    italic: false,
    bold: true,
    borderStyle: 1,
  },
  {
    id: "golden",
    label: "Golden",
    category: "classic",
    cardBg: "#FFFFFF",
    sample: "Bring your story to life",
    accentWord: "life",
    fontFamily: 'Georgia, "Times New Roman", serif',
    fontSize: 30,
    primaryColor: "#FACC15",
    secondaryColor: "#F59E0B",
    backgroundColor: "#000000",
    backgroundOpacity: 0,
    outlineColor: "#451A03",
    outlineWidth: 2,
    uppercase: false,
    italic: true,
    bold: true,
    borderStyle: 1,
  },
  {
    id: "elegant",
    label: "Elegant",
    category: "minimal",
    cardBg: "#FFFFFF",
    sample: "Bring your story to life",
    accentWord: "life",
    fontFamily: 'Georgia, "Times New Roman", serif',
    fontSize: 28,
    primaryColor: "#1F2937",
    secondaryColor: "#9CA3AF",
    backgroundColor: "#FFFFFF",
    backgroundOpacity: 0.85,
    outlineColor: "#FFFFFF",
    outlineWidth: 1,
    uppercase: false,
    italic: false,
    bold: false,
    borderStyle: 3,
  },
  {
    id: "tracking-pinch",
    label: "Tracking Pinch",
    category: "bold",
    cardBg: "#1F232C",
    sample: "BRING YOUR STORY TO LIFE",
    accentWord: "STORY",
    fontFamily: '"Be Vietnam Pro", Inter, sans-serif',
    fontSize: 28,
    primaryColor: "#FFFFFF",
    secondaryColor: "#F43F5E",
    backgroundColor: "#000000",
    backgroundOpacity: 0,
    outlineColor: "#111827",
    outlineWidth: 3,
    uppercase: true,
    italic: false,
    bold: true,
    borderStyle: 1,
  },
  {
    id: "chat-pill",
    label: "Chat Pill",
    category: "modern",
    cardBg: "#FFFFFF",
    sample: "Bring your story to life",
    fontFamily: '"Be Vietnam Pro", Inter, sans-serif',
    fontSize: 26,
    primaryColor: "#FFFFFF",
    secondaryColor: "#E5E7EB",
    backgroundColor: "#6B7280",
    backgroundOpacity: 0.9,
    outlineColor: "#6B7280",
    outlineWidth: 2,
    uppercase: false,
    italic: false,
    bold: true,
    borderStyle: 3,
  },
  {
    id: "script-red",
    label: "Script Red",
    category: "bold",
    cardBg: "#1E222B",
    sample: "Bring your story to life",
    accentWord: "story",
    fontFamily: '"Be Vietnam Pro", Inter, sans-serif',
    fontSize: 28,
    primaryColor: "#FFFFFF",
    secondaryColor: "#EF4444",
    backgroundColor: "#000000",
    backgroundOpacity: 0,
    outlineColor: "#111827",
    outlineWidth: 2,
    uppercase: false,
    italic: true,
    bold: true,
    borderStyle: 1,
  },
  {
    id: "serif-highlighter",
    label: "Serif Highlighter",
    category: "classic",
    cardBg: "#FFFFFF",
    sample: "Bring your story to life",
    accentWord: "life",
    fontFamily: 'Georgia, "Times New Roman", serif',
    fontSize: 28,
    primaryColor: "#111827",
    secondaryColor: "#BEF264",
    backgroundColor: "#ECFCCB",
    backgroundOpacity: 0.92,
    outlineColor: "#ECFCCB",
    outlineWidth: 2,
    uppercase: false,
    italic: false,
    bold: true,
    borderStyle: 3,
  },
  {
    id: "subtle-cyan",
    label: "Subtle Cyan",
    category: "minimal",
    cardBg: "#FFFFFF",
    sample: "Bring your story to life",
    accentWord: "life",
    fontFamily: 'Inter, "Segoe UI", sans-serif',
    fontSize: 26,
    primaryColor: "#1F2937",
    secondaryColor: "#06B6D4",
    backgroundColor: "#FFFFFF",
    backgroundOpacity: 0.88,
    outlineColor: "#FFFFFF",
    outlineWidth: 1,
    uppercase: false,
    italic: false,
    bold: false,
    borderStyle: 3,
  },
  {
    id: "shadow-mint",
    label: "Shadow Mint",
    category: "modern",
    cardBg: "#1E222B",
    sample: "Bring your story to life",
    accentWord: "life",
    fontFamily: 'Inter, "Segoe UI", sans-serif',
    fontSize: 28,
    primaryColor: "#FFFFFF",
    secondaryColor: "#4ADE80",
    backgroundColor: "#000000",
    backgroundOpacity: 0,
    outlineColor: "#064E3B",
    outlineWidth: 2,
    uppercase: false,
    italic: false,
    bold: true,
    borderStyle: 1,
  },
  {
    id: "emoji-pop",
    label: "Emoji Pop",
    category: "bold",
    cardBg: "#1F232C",
    sample: "BRING YOUR STORY TO LIFE",
    accentWord: "BRING",
    fontFamily: '"Be Vietnam Pro", Inter, sans-serif',
    fontSize: 30,
    primaryColor: "#FFFFFF",
    secondaryColor: "#E879F9",
    backgroundColor: "#000000",
    backgroundOpacity: 0,
    outlineColor: "#3B0764",
    outlineWidth: 3,
    uppercase: true,
    italic: false,
    bold: true,
    borderStyle: 1,
  },
  {
    id: "subtle-gray",
    label: "Subtle Gray",
    category: "minimal",
    cardBg: "#FFFFFF",
    sample: "Bring your story to life",
    accentWord: "life",
    fontFamily: 'Inter, "Segoe UI", sans-serif',
    fontSize: 26,
    primaryColor: "#374151",
    secondaryColor: "#9CA3AF",
    backgroundColor: "#FFFFFF",
    backgroundOpacity: 0.85,
    outlineColor: "#FFFFFF",
    outlineWidth: 1,
    uppercase: false,
    italic: false,
    bold: false,
    borderStyle: 3,
  },
  {
    id: "chunky",
    label: "Chunky",
    category: "bold",
    cardBg: "#1F232C",
    sample: "BRING YOUR STORY TO LIFE",
    accentWord: "LIFE",
    fontFamily: '"Be Vietnam Pro", Inter, sans-serif',
    fontSize: 32,
    primaryColor: "#22D3EE",
    secondaryColor: "#FFFFFF",
    backgroundColor: "#000000",
    backgroundOpacity: 0,
    outlineColor: "#0E7490",
    outlineWidth: 4,
    uppercase: true,
    italic: false,
    bold: true,
    borderStyle: 1,
  },
  {
    id: "indent-wheel",
    label: "Indent Wheel",
    category: "minimal",
    cardBg: "#1E222B",
    sample: "Bring your story to life",
    fontFamily: 'Inter, "Segoe UI", sans-serif',
    fontSize: 26,
    primaryColor: "#FFFFFF",
    secondaryColor: "#CBD5E1",
    backgroundColor: "#000000",
    backgroundOpacity: 0,
    outlineColor: "#0F172A",
    outlineWidth: 2,
    uppercase: false,
    italic: false,
    bold: true,
    borderStyle: 1,
  },
  {
    id: "typewriter-blue",
    label: "Typewriter Blue",
    category: "modern",
    cardBg: "#1E222B",
    sample: "Bring your story to life",
    accentWord: "story",
    fontFamily: '"Be Vietnam Pro", Inter, sans-serif',
    fontSize: 28,
    primaryColor: "#FFFFFF",
    secondaryColor: "#38BDF8",
    backgroundColor: "#000000",
    backgroundOpacity: 0,
    outlineColor: "#0C4A6E",
    outlineWidth: 2,
    uppercase: false,
    italic: true,
    bold: true,
    borderStyle: 1,
  },
  {
    id: "block-dark",
    label: "Block Dark",
    category: "bold",
    cardBg: "#FFFFFF",
    sample: "BRING YOUR STORY TO LIFE",
    fontFamily: '"Be Vietnam Pro", Inter, sans-serif',
    fontSize: 28,
    primaryColor: "#FFFFFF",
    secondaryColor: "#FACC15",
    backgroundColor: "#111827",
    backgroundOpacity: 0.96,
    outlineColor: "#111827",
    outlineWidth: 2,
    uppercase: true,
    italic: false,
    bold: true,
    borderStyle: 3,
  },
];

export function getHeyGenCaptionStyleById(id?: string): HeyGenCaptionStyleDefinition {
  return HEYGEN_CAPTION_STYLES.find((item) => item.id === id) ?? HEYGEN_CAPTION_STYLES[0];
}

export const HEYGEN_CAPTION_FONTS = [
  '"Be Vietnam Pro", Inter, sans-serif',
  'Inter, "Segoe UI", sans-serif',
  'Georgia, "Times New Roman", serif',
  '"Times New Roman", Georgia, serif',
];
