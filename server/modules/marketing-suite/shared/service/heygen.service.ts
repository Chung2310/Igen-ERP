/* eslint-disable @typescript-eslint/no-unused-vars */
/* eslint-disable @typescript-eslint/no-explicit-any, prefer-const */
import { randomUUID } from "crypto";
import { execFile } from "child_process";
import { promises as fs } from "fs";
import os from "os";
import path from "path";
import { promisify } from "util";
import mongoose from "mongoose";
import sharp from "sharp";

const execFileAsync = promisify(execFile);

const DELIVERY_PRESET_EXPRESSIVENESS: Record<string, number> = {
  calm: 0.3,
  default: 0.5,
  friendly: 0.75,
  warm: 0.75,
  confident: 0.85,
  brisk: 0.85,
  excited: 1.0,
  emphatic: 1.0,
};

async function convertWebmBufferToWav(buffer: Buffer): Promise<Buffer> {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "heygen-sts-"));
  const inputPath = path.join(tempDir, "input.webm");
  const outputPath = path.join(tempDir, "output.wav");
  try {
    await fs.writeFile(inputPath, buffer);
    await execFileAsync("ffmpeg", ["-y", "-i", inputPath, "-ac", "1", "-ar", "24000", outputPath], {
      timeout: 30_000,
    });
    return await fs.readFile(outputPath);
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true }).catch(() => {});
  }
}
import { AIMediaModel } from "../model/ai-media.model";
import { CompanyHeyGenAssetModel, type HeyGenAssetKind } from "../model/company-heygen-asset.model";
import { CompanyHeyGenAvatarPreferenceModel } from "../model/company-heygen-avatar-preference.model";
import { CompanyHeyGenLookModel } from "../model/company-heygen-look.model";
import { cloudinaryService } from "./cloudinary.service";
import { openrouterChat, openrouterGenerateImage } from "./openrouter.service";
import { saveUserGeneratedFileUrlToIgenDrive } from "../../../../service/igen-drive-generated.service";

const ERP_LOOK_PREFIX = "erp_look_";

function isErpLookId(id: string) {
  return String(id || "").startsWith(ERP_LOOK_PREFIX);
}

async function listCompanyErpLooks(companyCode?: string): Promise<HeyGenLibraryItem[]> {
  if (!companyCode) return [];
  try {
    const docs = await CompanyHeyGenLookModel.find({ companyCode: companyCode.toUpperCase() })
      .sort({ createdAt: -1 })
      .lean();
    return (docs || []).map((doc: any) => ({
      id: String(doc.lookId),
      name: String(doc.name || "Diện mạo mới"),
      previewImage: String(doc.imageUrl || ""),
      isCustom: true,
      avatarType: "photo_avatar",
      groupId: String(doc.groupId || ""),
      isAiGenerated: Boolean(String(doc.prompt || "").trim()),
    }));
  } catch {
    return [];
  }
}
import { MarketingContentModel } from "../../campaign/model/marketing-content.model";
import { UserModel } from "../../../../model/user.model";
import { broadcastEvent } from "../socket";
import { heygenLegacyService } from "./heygen-legacy.service";
import { burnHeyGenCaptionVideo, type HeyGenBurnCaptionStyle } from "./heygen-caption-burn.service";
import { fetchHeyGen } from "./heygen-http";
import { editStudioImage } from "../../../../assistant/studio-image-edit";

const AVATAR_CUTOUT_CACHE = new Map<string, string>();
const AVATAR_CUTOUT_IN_FLIGHT = new Map<string, Promise<string>>();
const MAX_AVATAR_CUTOUT_CACHE = 40;

type HeyGenLibraryItem = {
  id: string;
  name: string;
  previewImage?: string;
  previewAudioUrl?: string;
  gender?: string;
  language?: string;
  accent?: string;
  isDefault?: boolean;
  isCustom?: boolean;
  avatarType?: string;
  groupId?: string;
  isAiGenerated?: boolean;
};

type HeyGenAccessContext = {
  avatarIds: string[];
  avatarId: string;
  voiceId: string;
  apiKey: string;
  companyCode: string;
  apiKeySource: "company" | "missing";
  allowFullLibrary: boolean;
  warnings: string[];
};

export type HeyGenUploadFile = {
  buffer: Buffer;
  originalname: string;
  mimetype: string;
  size: number;
};

function serializeCompanyHeyGenAsset(asset: any) {
  return {
    id: String(asset._id || ""),
    assetId: String(asset.assetId || ""),
    kind: String(asset.kind || ""),
    name: String(asset.name || ""),
    url: String(asset.url || ""),
    mimeType: String(asset.mimeType || ""),
    sizeBytes: Number(asset.sizeBytes || 0),
    createdAt: asset.createdAt || null,
  };
}

type HeyGenRemoteVideo = {
  id: string;
  _id: string;
  videoId: string;
  title: string;
  prompt: string;
  url: string;
  thumbnailUrl: string;
  gifUrl: string;
  captionedVideoUrl: string;
  subtitleUrl: string;
  duration: number;
  status: string;
  createdAt: string | null;
  completedAt: string | null;
  videoPageUrl: string;
  outputLanguage: string;
  failureCode: string;
  failureMessage: string;
  model: string;
  avatarId?: string;
  voiceId?: string;
  aspectRatio?: string;
};

export type CreateAvatarVideoInput = {
  avatarId: string;
  voiceId?: string;
  audioUrl?: string;
  audioRecordId?: string;
  motionText?: string;
  expressiveMotion?: boolean;
  voiceSettings?: {
    engine?: "heygen" | "elevenlabs";
    model?: string;
    speed?: number;
    volume?: number;
    language?: string;
    accent?: string;
    similarity?: number;
    tone?: string;
    expressiveness?: number;
    pitch?: number;
    intonation?: number;
    stability?: "creative" | "natural" | "robust";
    deliveryMode?: "none" | "enhance" | "direct" | "mirror";
    deliveryPreset?: string;
    deliveryPrompt?: string;
    applyDeliveryToAllScenes?: boolean;
  };
  aspectRatio?: string;
  resolution?: "720p" | "1080p" | "4k";
  engineType?: "heygen-avatar-6" | "heygen-avatar-6-turbo" | "avatar_v" | "avatar_iv" | "avatar_iii";
  title?: string;
  description?: string;
  enableCaption?: boolean;
  captionStyle?: HeyGenBurnCaptionStyle;
  inputText?: string;
  avatarBackground?: "customize" | "remove" | "color";
  backgroundColor?: string;
  backgroundAssetId?: string;
  avatarLayout?: "original" | "circle";
  usePersonalVoice?: boolean;
  cardId?: string;
};

type HeyGenWebhookPayload = {
  [key: string]: any;
};

export const HEYGEN_API_BASE = "https://api.heygen.com";
const ACTIVE_VIDEO_STATUSES = new Set(["processing", "pending", "queued", "waiting", "in_progress", "rendering"]);

export class HeyGenApiError extends Error {
  statusCode: number;
  details: any;

  constructor(message: string, statusCode: number, details?: any) {
    super(message);
    this.name = "HeyGenApiError";
    this.statusCode = statusCode;
    this.details = details;
  }
}

function normalizeConsentRerouteUrl(value?: string, requestOrigin?: string) {
  const input = String(value || "").trim();
  if (!input) return undefined;

  let rerouteUrl: URL;
  try {
    rerouteUrl = new URL(input);
  } catch {
    throw new HeyGenApiError("Địa chỉ quay lại ERP sau consent không hợp lệ.", 400);
  }

  const isLoopback = (hostname: string) => ["localhost", "127.0.0.1", "[::1]"].includes(hostname);
  const allowedOrigins = [requestOrigin, process.env.VITE_APP_URL, process.env.APP_URL]
    .map((origin) => {
      try {
        return origin ? new URL(origin).origin : "";
      } catch {
        return "";
      }
    })
    .filter(Boolean);
  const originMatches = allowedOrigins.includes(rerouteUrl.origin)
    || (isLoopback(rerouteUrl.hostname) && allowedOrigins.some((origin) => {
      try {
        return isLoopback(new URL(origin).hostname);
      } catch {
        return false;
      }
    }));

  if (rerouteUrl.protocol !== "https:" && !(rerouteUrl.protocol === "http:" && isLoopback(rerouteUrl.hostname))) {
    throw new HeyGenApiError("Địa chỉ quay lại ERP phải dùng HTTPS.", 400);
  }
  if (!originMatches) {
    throw new HeyGenApiError("Địa chỉ quay lại ERP không khớp với tên miền đã cấu hình.", 400);
  }

  // Only preserve the ERP route. Never forward query strings or fragments that may contain tokens.
  rerouteUrl.search = "";
  rerouteUrl.hash = "";
  return rerouteUrl.toString();
}

function getApiKey(overrideApiKey?: string) {
  return overrideApiKey?.trim() || "";
}

function maskApiKey(value?: string) {
  const raw = String(value || "").trim();
  if (!raw) {
    return "(empty)";
  }
  if (raw.length <= 8) {
    return `${raw.slice(0, 2)}***${raw.slice(-2)}`;
  }
  return `${raw.slice(0, 4)}***${raw.slice(-4)}`;
}

function getHeyGenWebhookUrl() {
  const baseUrl = String(process.env.APP_URL || "").trim();
  if (!baseUrl) {
    return "";
  }

  try {
    const webhookUrl = new URL("/api/v1/heygen/webhook", baseUrl);
    const secret = String(process.env.HEYGEN_WEBHOOK_SECRET || "").trim();
    if (!secret) return "";
    webhookUrl.searchParams.set("token", secret);
    return webhookUrl.toString();
  } catch {
    return "";
  }
}

function requireApiKey(overrideApiKey?: string) {
  const apiKey = getApiKey(overrideApiKey);
  if (!apiKey) {
    throw new Error("Chưa cấu hình khóa API HeyGen");
  }
  return apiKey;
}

function sanitizeHeyGenProviderMessage(rawMessage: string, statusCode?: number): string {
  const providerMessage = String(rawMessage || "").trim();
  const isCreditOrBillingError =
    statusCode === 402
    || /insufficient\s+credits?|not\s+enough\s+credits?|out\s+of\s+credits?|requires\s+['"]?api['"]?\s+credits?|credit\s+limit|quota\s+exceeded|payment\s+required/i.test(providerMessage);
  if (isCreditOrBillingError) {
    return "Có sự cố không mong muốn từ hệ thống. Vui lòng liên hệ quản trị viên để được hỗ trợ.";
  }
  if (/does not match any of the expected tags.*avatar_iv/i.test(providerMessage)) {
    return "Diện mạo tạo từ ảnh này chưa hỗ trợ chế độ đang chọn. Vui lòng chuyển Mẫu avatar sang chế độ Tiêu chuẩn hoặc Pro rồi thử lại.";
  }
  return providerMessage;
}

export async function parseHeyGenResponse(response: Response, fallbackMessage: string) {
  const raw = await response.text();
  let parsed: any = null;

  try {
    parsed = raw ? JSON.parse(raw) : null;
  } catch {
    parsed = null;
  }

  if (!response.ok) {
    const details = parsed?.error?.message || parsed?.message || raw || fallbackMessage;
    const message = sanitizeHeyGenProviderMessage(String(details), response.status);
    throw new HeyGenApiError(message, response.status, parsed || raw);
  }

  return parsed ?? {};
}

export async function requestHeyGenJson(path: string, init?: RequestInit, overrideApiKey?: string, timeoutMs = 12_000) {
  const apiKey = requireApiKey(overrideApiKey);
  
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetchHeyGen(`${HEYGEN_API_BASE}${path}`, {
      ...init,
      signal: controller.signal,
      headers: {
        "x-api-key": apiKey,
        ...(init?.headers || {}),
      },
    });
    clearTimeout(timeoutId);
    return await parseHeyGenResponse(response, `Không thể gọi HeyGen API: ${path}`);
  } catch (error: any) {
    clearTimeout(timeoutId);
    if (error.name === "AbortError") {
      throw new Error(`Yêu cầu HeyGen API (${path}) đã hết thời gian phản hồi (timeout).`);
    }
    throw error;
  }
}

function normalizeLibraryItems(payload: any, type: "avatar" | "voice"): HeyGenLibraryItem[] {
  const candidates = [
    payload?.data?.items,
    payload?.data?.looks,
    payload?.data?.avatars,
    payload?.data?.voices,
    payload?.items,
    payload?.looks,
    payload?.avatars,
    payload?.voices,
    payload?.data,
    payload,
  ];

  const list = candidates.find((item) => Array.isArray(item));
  if (!Array.isArray(list)) {
    return [];
  }

  const normalized = list
    .map((item: any) => {
      const id = item?.avatar_id || item?.voice_id || item?.id || item?.template_id || item?.value;
      const name = item?.avatar_name || item?.name || item?.title || item?.label;
      if (!id || !name) {
        return null;
      }

      const rawType = String(item?.avatar_type || item?.type || item?.voice_type || item?.category || "").toLowerCase();
      const rawSource = String(item?.source || item?.origin || item?.provider || item?.library || "").toLowerCase();
      const rawOwnership = String(item?.ownership || item?.scope || item?.visibility || "").toLowerCase();
      const rawCreatedBy = String(item?.created_by || item?.owner_type || item?.owner_source || "").toLowerCase();
      const tagValues = Array.isArray(item?.tags) ? item.tags.map((tag: any) => String(tag || "").toLowerCase()) : [];
      const customSignals = [
        item?.is_custom_avatar,
        item?.is_user_avatar,
        item?.is_owner,
        item?.owned_by_me,
        item?.created_by_user,
        item?.is_custom_voice,
        item?.is_user_voice,
        item?.is_cloned_voice,
        item?.is_mine,
        item?.mine,
      ];

      const customKeywords = [
        "custom",
        "user",
        "private",
        "clone",
        "cloned",
        "voice_clone",
        "instant_voice_clone",
        "professional_voice_clone",
        "import",
        "imported",
        "my_voice",
        "my voice",
        "owned",
      ];

      const matchesCustomKeyword = (...values: string[]) =>
        values.some((value) => value && customKeywords.some((keyword) => value.includes(keyword)));

      return {
        id: String(id),
        name: String(name),
        previewImage: item?.preview_image_url || item?.preview_url || item?.image_url || item?.thumbnail_url,
        previewAudioUrl: item?.preview_audio_url || item?.sample_audio_url || item?.audio_preview_url || item?.demo_audio_url,
        gender: item?.gender,
        language: item?.language || item?.locale,
        accent: item?.accent,
        isDefault: Boolean(item?.is_default || item?.default || false),
        isCustom: Boolean(
          customSignals.some(Boolean) ||
          rawType === "digital_twin" ||
          rawType === "photo_avatar" ||
          rawType === "talking_photo" ||
          matchesCustomKeyword(rawType, rawSource, rawOwnership, rawCreatedBy) ||
          tagValues.some((value) => matchesCustomKeyword(value))
        ),
        avatarType: String(item?.avatar_type || item?.type || ""),
        groupId: String(item?.group_id || item?.avatar_group_id || ""),
      } satisfies HeyGenLibraryItem;
    })
    .filter(Boolean)
    .slice(0, type === "avatar" ? 200 : 300) as HeyGenLibraryItem[];

  const seen = new Set<string>();
  return normalized.filter((item) => {
    if (seen.has(item.id)) {
      return false;
    }
    seen.add(item.id);
    return true;
  });
}

function filterCustomAvatars(items: HeyGenLibraryItem[]) {
  return items.filter((item) => item.isCustom);
}

export async function getCompanyHeyGenLibrary(companyCode: string, apiKey: string) {
  const cacheKey = `${apiKey}_library`;
  libraryCache.delete(cacheKey);

  const avatarResult = await fetchLibraryWithCandidates("avatar", apiKey);
  const voiceResult = await fetchLibraryWithCandidates("voice", apiKey);
  
  const result = {
    avatars: filterCustomAvatars(avatarResult.items),
    voices: voiceResult.items,
    personalVoices: [] as HeyGenLibraryItem[],
    sources: {
      avatars: avatarResult.source,
      voices: voiceResult.source,
      personalVoices: "not_loaded_for_company_sync",
    },
  };

  libraryCache.set(cacheKey, {
    data: result,
    timestamp: Date.now(),
  });

  return result;
}

export async function getHeyGenAccessContext(userId: string): Promise<HeyGenAccessContext> {
  const user = await UserModel.findById(userId)
    .select("role companyCode heygenAccess.avatarId heygenAccess.avatarIds heygenAccess.voiceId")
    .lean();

  if (!user) {
    throw new Error("Không tìm thấy người dùng");
  }

  let rawAvatarIds = Array.isArray(user.heygenAccess?.avatarIds)
    ? user.heygenAccess?.avatarIds.map((item: any) => String(item || "").trim()).filter(Boolean)
    : [];
  let legacyAvatarId = String(user.heygenAccess?.avatarId || "").trim();
  let voiceId = String(user.heygenAccess?.voiceId || "").trim();
  let apiKey = "";
  let apiKeySource: HeyGenAccessContext["apiKeySource"] = "missing";

  // Each tenant must have its own key configured by Super Admin.
  if (user.companyCode && user.companyCode !== "SYSTEM") {
    try {
      const { CompanyModel } = await import("../../../../model/company.model");
      const company = await CompanyModel.findOne({ code: user.companyCode.toUpperCase() })
        .select("+heygenConfig.apiKey") as any;
      if (company?.heygenConfig?.apiKey) {
        apiKey = String(company.heygenConfig.apiKey).trim();
        apiKeySource = "company";
      }
    } catch (err) {
      console.error("[getHeyGenAccessContext] Failed to load company HeyGen config:", err);
    }
  }

  const avatarIds = rawAvatarIds.length > 0
    ? rawAvatarIds
    : (legacyAvatarId ? [legacyAvatarId] : []);
  const avatarId = String(legacyAvatarId || avatarIds[0] || "").trim();
  const finalVoiceId = String(voiceId || "").trim();
  const warnings: string[] = [];
  const allowFullLibrary = true;

  console.log("[getHeyGenAccessContext] Resolved HeyGen access:", {
    userId,
    companyCode: user.companyCode || "SYSTEM",
    apiKeySource,
    apiKeyMasked: maskApiKey(apiKey),
    avatarId: avatarId || "(empty)",
    avatarCount: avatarIds.length,
    configuredVoiceId: finalVoiceId || "(empty)",
  });

  return {
    avatarIds,
    avatarId,
    voiceId: finalVoiceId,
    apiKey,
    companyCode: String(user.companyCode || "").trim().toUpperCase(),
    apiKeySource,
    allowFullLibrary,
    warnings,
  };
}

interface CacheEntry {
  data: any;
  timestamp: number;
}
const libraryCache = new Map<string, CacheEntry>();
const CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour

async function fetchLookDetails(lookId: string, apiKey: string): Promise<HeyGenLibraryItem | null> {
  try {
    const data = await requestHeyGenJson(`/v3/avatars/looks/${encodeURIComponent(lookId)}`, undefined, apiKey);
    const item = data?.data?.look || data?.data?.avatar_look || data?.data || data;
    if (!item?.id) return null;
    return {
      id: String(item.id),
      name: String(item.name || "Technology iGen"),
      previewImage: String(item.preview_image_url || item.thumbnail_url || ""),
      gender: item.gender,
      language: item.language || "Vietnamese",
      accent: item.accent || "",
      isDefault: false,
      isCustom: true,
      avatarType: String(item.avatar_type || item.type || ""),
      groupId: String(item.group_id || item.avatar_group_id || ""),
    };
  } catch (err) {
    console.error(`[fetchLookDetails] Failed to fetch look details for ${lookId}:`, err);
    return null;
  }
}

function filterLibraryByAccess(items: HeyGenLibraryItem[], selectedIds: string[], allowFullLibrary: boolean) {
  if (allowFullLibrary) {
    return items;
  }

  if (!selectedIds.length) {
    return [];
  }

  const allowedIds = new Set(selectedIds.map((item) => String(item)));
  return items.filter((item) => allowedIds.has(String(item.id)));
}

async function fetchLibraryWithCandidates(type: "avatar" | "voice", overrideApiKey?: string) {
  const candidates = type === "avatar"
    ? [
        "/v3/avatars/looks?ownership=private&limit=50",
        "/v3/avatars?ownership=private&limit=50",
        "/v3/avatars/looks?limit=50",
        "/v3/avatars?limit=50"
      ]
    : [
        "/v3/voices?limit=100",
        "/v3/voices?limit=50",
        "/v3/voices"
      ];

  let lastError: Error | null = null;

  for (const path of candidates) {
    try {
      console.log(`[fetchLibraryWithCandidates] Hitting HeyGen ${type} path: ${path}`);
      const payload = await requestHeyGenJson(path, undefined, overrideApiKey);
      let normalized = normalizeLibraryItems(payload, type);
      console.log(`[fetchLibraryWithCandidates] Hitting HeyGen ${type} path ${path} returned ${normalized.length} normalized items.`);
      if (type === "voice") {
        const rawCandidates = [
          payload?.data?.voices,
          payload?.voices,
          payload?.data,
          payload,
        ];
        const rawList = rawCandidates.find((item) => Array.isArray(item)) || [];
        const rawSample = rawList.slice(0, 5).map((item: any) => ({
          id: item?.voice_id || item?.id || item?.value,
          name: item?.name || item?.title || item?.label,
          type: item?.type,
          voice_type: item?.voice_type,
          source: item?.source,
          provider: item?.provider,
          ownership: item?.ownership,
          scope: item?.scope,
          visibility: item?.visibility,
          created_by: item?.created_by,
          owner_type: item?.owner_type,
          owned_by_me: item?.owned_by_me,
          is_owner: item?.is_owner,
          is_custom_voice: item?.is_custom_voice,
          is_user_voice: item?.is_user_voice,
          is_cloned_voice: item?.is_cloned_voice,
          isCustomNormalized: normalized.find((voice) => voice.id === String(item?.voice_id || item?.id || item?.value || ""))?.isCustom || false,
        }));
        console.log(`[fetchLibraryWithCandidates] HeyGen voice raw sample from ${path}:`, JSON.stringify(rawSample));
      }
      if (path.includes("ownership=private")) {
        normalized = normalized.map(item => ({ ...item, isCustom: true }));
      }
      if (normalized.length > 0) {
        return { items: normalized, source: path };
      }
      console.log(`[fetchLibraryWithCandidates] Normalized count is 0 for path ${path}, trying next...`);
    } catch (error: any) {
      console.error(`[fetchLibraryWithCandidates] Error hitting path ${path}:`, error.message);
      lastError = error;
    }
  }

  throw lastError || new Error(`Không lấy được thư viện HeyGen cho ${type}`);
}

async function fetchPersonalVoiceCandidates(overrideApiKey?: string) {
  const candidates = [
    "/v3/voices?type=private&limit=100",
    "/v3/voices?type=private&limit=50",
    "/v3/voices?type=private",
  ];

  let lastError: Error | null = null;

  for (const path of candidates) {
    try {
      console.log(`[fetchPersonalVoiceCandidates] Hitting HeyGen personal voice path: ${path}`);
      let nextPath: string | null = path;
      const aggregated: HeyGenLibraryItem[] = [];
      const seen = new Set<string>();

      while (nextPath) {
        const payload = await requestHeyGenJson(nextPath, undefined, overrideApiKey);
        const normalized = normalizeLibraryItems(payload, "voice").map((item) => ({ ...item, isCustom: true }));
        for (const item of normalized) {
          if (seen.has(item.id)) {
            continue;
          }
          seen.add(item.id);
          aggregated.push(item);
        }

        const hasMore = Boolean(payload?.has_more);
        const nextToken = String(payload?.next_token || "").trim();
        nextPath = hasMore && nextToken ? `/v3/voices?type=private&limit=100&token=${encodeURIComponent(nextToken)}` : null;
      }

      console.log(`[fetchPersonalVoiceCandidates] Path ${path} returned ${aggregated.length} personal voices after pagination.`);
      if (aggregated.length > 0) {
        return { items: aggregated, source: path };
      }
    } catch (error: any) {
      console.error(`[fetchPersonalVoiceCandidates] Error hitting path ${path}:`, error.message);
      lastError = error;
    }
  }

  if (lastError) {
    console.warn("[fetchPersonalVoiceCandidates] Không lấy được My Voice riêng từ HeyGen, sẽ trả về mảng rỗng.");
  }

  return { items: [] as HeyGenLibraryItem[], source: "no_personal_voice_source" };
}

export async function upsertVideoRecord(userId: string, payload: {
  videoId: string;
  script: string;
  motionText?: string;
  expressiveMotion?: boolean;
  voiceSettings?: {
    engine?: "heygen" | "elevenlabs";
    model?: string;
    speed?: number;
    volume?: number;
    language?: string;
    accent?: string;
    similarity?: number;
    tone?: string;
    expressiveness?: number;
    pitch?: number;
    intonation?: number;
    stability?: "creative" | "natural" | "robust";
    deliveryMode?: "none" | "enhance" | "direct" | "mirror";
    deliveryPreset?: string;
    deliveryPrompt?: string;
    applyDeliveryToAllScenes?: boolean;
  };
  avatarId?: string;
  voiceId?: string;
  audioUrl?: string;
  audioRecordId?: string;
  aspectRatio?: string;
  status?: string;
  title?: string;
  description?: string;
  videoUrl?: string;
  captionedVideoUrl?: string;
  burnedCaptionedVideoUrl?: string;
  captionStyle?: HeyGenBurnCaptionStyle;
  subtitleUrl?: string;
  thumbnailUrl?: string;
  cardId?: string;
}) {
  console.log("[heygenService.upsertVideoRecord] Upserting:", {
    userId,
    videoId: payload.videoId,
    status: payload.status,
    hasVideoUrl: Boolean(payload.videoUrl),
    hasCaptionedVideoUrl: Boolean(payload.captionedVideoUrl),
    title: payload.title,
  });
  const existing = await AIMediaModel.findOne({
    userId,
    mediaType: "video",
    "metadata.heygenVideoId": payload.videoId,
  });

  const metadata = {
    aspectRatio: payload.aspectRatio,
    heygenVideoId: payload.videoId,
    heygenAvatarId: payload.avatarId,
    heygenVoiceId: payload.voiceId,
    heygenAudioUrl: payload.audioUrl,
    heygenAudioRecordId: payload.audioRecordId,
    captionedVideoUrl: payload.captionedVideoUrl,
    burnedCaptionedVideoUrl: payload.burnedCaptionedVideoUrl,
    captionStyle: payload.captionStyle,
    subtitleUrl: payload.subtitleUrl,
    thumbnailUrl: payload.thumbnailUrl,
    activeCardId: payload.cardId,
    provider: "heygen",
    status: payload.status || "processing",
    title: payload.title,
    description: payload.motionText
      ? [payload.description, `Motion: ${payload.motionText}`].filter(Boolean).join(" | ")
      : payload.description,
  };
  const definedMetadata = Object.fromEntries(
    Object.entries(metadata).filter(([, value]) => value !== undefined)
  );
  const fallbackUrl = payload.videoUrl || `pending://heygen/${payload.videoId}`;

  if (existing) {
    const updateFields: Record<string, any> = {
      url: payload.videoUrl || existing.url || fallbackUrl,
      prompt: payload.script || existing.prompt,
    };
    for (const [key, value] of Object.entries(definedMetadata)) {
      updateFields[`metadata.${key}`] = value;
    }
    const updated = await AIMediaModel.findByIdAndUpdate(
      existing._id,
      { $set: updateFields },
      { new: true }
    );
    const result = updated ? updated.toObject() : existing.toObject();
    if (payload.videoUrl && payload.videoUrl !== existing.url && isHeyGenVideoDownloadUrl(payload.videoUrl)) {
      await saveUserGeneratedFileUrlToIgenDrive({
        userId,
        sourceKey: `ai-media:${existing._id}`,
        sourceModule: "AI Studio",
        name: `AI-Studio-HeyGen-${existing._id}.mp4`,
        mimeType: "video/mp4",
        fileUrl: payload.videoUrl,
      });
    }
    return result;
  }

  const created = await AIMediaModel.create({
    userId,
    mediaType: "video",
    url: fallbackUrl,
    prompt: payload.script,
    metadata: definedMetadata,
  });
  if (isHeyGenVideoDownloadUrl(payload.videoUrl)) {
    await saveUserGeneratedFileUrlToIgenDrive({
      userId,
      sourceKey: `ai-media:${created._id}`,
      sourceModule: "AI Studio",
      name: `AI-Studio-HeyGen-${created._id}.mp4`,
      mimeType: "video/mp4",
      fileUrl: payload.videoUrl,
    });
  }
  return created;
}

function normalizeStatusPayload(data: any) {
  const root = data?.data || data?.event_data || data;
  const captionedVideoUrl = root?.captioned_video_url || root?.video_url_with_caption || "";
  const subtitleUrl = root?.subtitle_url || "";
  const videoUrl =
    root?.video_url ||
    root?.url ||
    captionedVideoUrl ||
    root?.download_url ||
    root?.video_page_url ||
    "";
  const rawError = root?.failure_message || root?.error?.message || (typeof root?.error === "string" ? root.error : "") || "";
  const error = rawError ? sanitizeHeyGenProviderMessage(String(rawError)) : "";
  return {
    jobStatus: root?.status || root?.video_status || root?.state || (error ? "failed" : videoUrl ? "completed" : "processing"),
    videoUrl,
    captionedVideoUrl,
    subtitleUrl,
    thumbnailUrl: root?.thumbnail_url || root?.cover_url || "",
    error,
    raw: data,
  };
}

function isHeyGenVideoDownloadUrl(value: unknown): value is string {
  if (typeof value !== "string") return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && /\.(?:mp4|m4v|mov|webm)$/i.test(url.pathname);
  } catch {
    return false;
  }
}

function normalizeWebhookPayload(payload: HeyGenWebhookPayload) {
  const root = payload?.data || payload?.video || payload?.event_data || payload;
  const eventType = String(payload?.event_type || payload?.event || payload?.type || "video.updated").trim();
  const videoId = String(
    root?.video_id ||
    root?.id ||
    payload?.video_id ||
    payload?.videoId ||
    payload?.id ||
    ""
  ).trim();
  const normalized = normalizeStatusPayload(payload);
  const eventTypeLower = eventType.toLowerCase();
  const inferredJobStatus =
    (eventTypeLower.includes("fail") || eventTypeLower.includes("error") ? "failed" : "") ||
    (eventTypeLower.includes("complete") || eventTypeLower.includes("success") || eventTypeLower.includes("finish") ? "completed" : "") ||
    normalized.jobStatus ||
    "processing";
  const normalizedJobStatus = String(inferredJobStatus).toLowerCase() === "success" ? "completed" : inferredJobStatus;
  const resolvedVideoUrl =
    normalized.videoUrl ||
    root?.video_page_url ||
    root?.share_url ||
    root?.download_url ||
    root?.captioned_video_url ||
    "";

  return {
    eventType,
    videoId,
    jobStatus: normalizedJobStatus,
    videoUrl: resolvedVideoUrl,
    captionedVideoUrl: normalized.captionedVideoUrl,
    subtitleUrl: normalized.subtitleUrl,
    thumbnailUrl: normalized.thumbnailUrl,
    error: normalized.error,
    title: String(root?.title || payload?.title || "").trim() || undefined,
    duration: Number(root?.duration || payload?.duration || 0) || undefined,
    raw: payload,
  };
}

function toIsoStringFromUnix(value: any) {
  if (typeof value !== "number" || Number.isNaN(value)) {
    return null;
  }
  return new Date(value * 1000).toISOString();
}

function normalizeAvatarConsentStatus(value: unknown) {
  const status = String(value || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (["accepted", "approved", "verified", "granted"].includes(status)) return "accepted";
  if (["rejected", "declined", "denied"].includes(status)) return "rejected";
  return status || "not_submitted";
}

function normalizeHeyGenVideo(video: any, localRecord?: any): HeyGenRemoteVideo {
  const videoId = String(video?.id || localRecord?.metadata?.heygenVideoId || localRecord?._id || "");
  const fallbackPrompt = localRecord?.prompt || video?.title || "HeyGen video";

  return {
    id: videoId,
    _id: String(localRecord?._id || videoId),
    videoId,
    title: String(video?.title || localRecord?.metadata?.title || fallbackPrompt),
    prompt: String(fallbackPrompt),
    url: String(video?.video_url || localRecord?.url || ""),
    thumbnailUrl: String(video?.thumbnail_url || localRecord?.metadata?.thumbnailUrl || ""),
    gifUrl: String(video?.gif_url || ""),
    captionedVideoUrl: String(video?.captioned_video_url || localRecord?.metadata?.captionedVideoUrl || ""),
    subtitleUrl: String(video?.subtitle_url || localRecord?.metadata?.subtitleUrl || ""),
    duration: Number(video?.duration || localRecord?.metadata?.duration || 0),
    status: String(video?.status || localRecord?.metadata?.status || (video?.video_url ? "completed" : "processing")),
    createdAt: toIsoStringFromUnix(video?.created_at) || (localRecord?.createdAt ? new Date(localRecord.createdAt).toISOString() : null),
    completedAt: toIsoStringFromUnix(video?.completed_at),
    videoPageUrl: String(video?.video_page_url || ""),
    outputLanguage: String(video?.output_language || ""),
    failureCode: String(video?.failure_code || ""),
    failureMessage: String(video?.failure_message || ""),
    model: String(localRecord?.metadata?.title || "Avatar 6"),
    avatarId: String(localRecord?.metadata?.heygenAvatarId || "").trim() || undefined,
    voiceId: String(localRecord?.metadata?.heygenVoiceId || "").trim() || undefined,
    aspectRatio: String(localRecord?.metadata?.aspectRatio || "").trim() || undefined,
  };
}

function isActiveLocalVideoStatus(status: any) {
  return ACTIVE_VIDEO_STATUSES.has(String(status || "").toLowerCase());
}

const HEYGEN_SIGNED_URL_MAX_AGE_MS = 6 * 24 * 60 * 60 * 1000;
const HEYGEN_SIGNED_URL_EXPIRY_BUFFER_MS = 60 * 60 * 1000;

function parseAmzDateToMs(value: string): number | null {
  const match = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/i.exec(value.trim());
  if (!match) return null;
  const [, year, month, day, hour, minute, second] = match;
  return Date.UTC(
    Number(year),
    Number(month) - 1,
    Number(day),
    Number(hour),
    Number(minute),
    Number(second)
  );
}

function isHeyGenSignedUrlExpired(url?: string, fallbackTimestamp?: Date | string | number | null): boolean {
  const raw = String(url || "").trim();
  if (!raw || raw.startsWith("pending://")) return false;
  try {
    const parsed = new URL(raw);
    const expiresParam = parsed.searchParams.get("Expires") || parsed.searchParams.get("expires");
    if (expiresParam) {
      const expiresSec = Number(expiresParam);
      if (Number.isFinite(expiresSec) && expiresSec > 0) {
        return expiresSec * 1000 <= Date.now() + HEYGEN_SIGNED_URL_EXPIRY_BUFFER_MS;
      }
    }

    const amzDate = parsed.searchParams.get("X-Amz-Date");
    const amzExpires = parsed.searchParams.get("X-Amz-Expires");
    if (amzDate && amzExpires) {
      const signedAtMs = parseAmzDateToMs(amzDate);
      const ttlSec = Number(amzExpires);
      if (signedAtMs && Number.isFinite(ttlSec) && ttlSec > 0) {
        return signedAtMs + ttlSec * 1000 <= Date.now() + HEYGEN_SIGNED_URL_EXPIRY_BUFFER_MS;
      }
    }

    const host = parsed.hostname.toLowerCase();
    const isHeyGenHost = host.endsWith("heygen.ai") || host.endsWith("heygen.com") || host.includes("heygen");
    if (isHeyGenHost && fallbackTimestamp) {
      const ts = new Date(fallbackTimestamp).getTime();
      if (!Number.isNaN(ts)) {
        return Date.now() - ts >= HEYGEN_SIGNED_URL_MAX_AGE_MS;
      }
    }
  } catch {
    return false;
  }
  return false;
}

async function deleteLocalVideoRecord(userId: string, videoId: string) {
  const filters: any[] = [{ "metadata.heygenVideoId": videoId }];

  if (mongoose.Types.ObjectId.isValid(videoId)) {
    filters.push({ _id: videoId });
  }

  const result = await AIMediaModel.deleteMany({
    userId,
    mediaType: "video",
    $or: filters,
  });

  return result.deletedCount || 0;
}

async function resolveAudioSource(userId: string, input: CreateAvatarVideoInput) {
  const directAudioUrl = String(input.audioUrl || "").trim();
  if (directAudioUrl) {
    return {
      audioUrl: directAudioUrl,
      audioRecordId: String(input.audioRecordId || "").trim() || undefined,
    };
  }

  const audioRecordId = String(input.audioRecordId || "").trim();
  if (!audioRecordId) {
    return {
      audioUrl: "",
      audioRecordId: undefined,
    };
  }

  const record = await AIMediaModel.findOne({
    _id: audioRecordId,
    userId,
    mediaType: "voice",
  }).lean();

  if (!record?.url) {
    throw new HeyGenApiError("Không tìm thấy audio ElevenLabs đã chọn.", 404);
  }

  return {
    audioUrl: String(record.url),
    audioRecordId,
  };
}

function verifyWebhookToken(token?: string) {
  const expectedToken = String(process.env.HEYGEN_WEBHOOK_SECRET || "").trim();
  if (!expectedToken) {
    return false;
  }

  return String(token || "").trim() === expectedToken;
}

async function ensureDigitalTwinConsentIsAccepted(avatarId: string, apiKey: string) {
  const lookPayload = await requestHeyGenJson(`/v3/avatars/looks/${encodeURIComponent(avatarId)}`, undefined, apiKey);
  const look = lookPayload?.data?.look || lookPayload?.data?.avatar_look || lookPayload?.data || lookPayload;
  const avatarType = String(look?.avatar_type || look?.type || "").trim().toLowerCase();
  if (avatarType !== "digital_twin") return;

  const groupId = String(look?.group_id || look?.avatar_group_id || "").trim();
  if (!groupId) {
    throw new HeyGenApiError("Không xác định được nhóm của digital twin để kiểm tra consent. Hãy tải lại thư viện avatar.", 409);
  }

  const groupPayload = await requestHeyGenJson(`/v3/avatars/${encodeURIComponent(groupId)}`, undefined, apiKey);
  const group = groupPayload?.data?.avatar_group || groupPayload?.data || groupPayload;
  if (normalizeAvatarConsentStatus(group?.consent_status) !== "accepted") {
    const avatarName = String(look?.name || look?.avatar_name || "Avatar digital twin").trim();
    throw new HeyGenApiError(
      `Avatar “${avatarName}” chưa xác thực consent. Hãy xác thực trong Quản lý consent trước khi tạo video.`,
      409,
      { avatarId, groupId, consentStatus: normalizeAvatarConsentStatus(group?.consent_status) },
    );
  }
}

export const heygenService = {
  verifyWebhookToken,

  async uploadAsset(userId: string, file: HeyGenUploadFile, kind: HeyGenAssetKind) {
    const accessContext = await getHeyGenAccessContext(userId);
    const apiKey = requireApiKey(accessContext.apiKey);
    if (!accessContext.companyCode) {
      throw new HeyGenApiError("Không xác định được doanh nghiệp để lưu tài nguyên HeyGen.", 403);
    }
    const safeName = String(file.originalname || "tai-nguyen").split(/[\\/]/).pop()?.slice(0, 180) || "tai-nguyen";
    const mimeType = String(file.mimetype || "").toLowerCase();
    const allowedMimeTypes: Record<HeyGenAssetKind, string[]> = {
      scene: ["image/jpeg", "image/png", "video/mp4", "video/webm"],
      avatar_photo: ["image/jpeg", "image/png"],
      avatar_footage: ["video/mp4", "video/webm"],
      consent_video: ["video/mp4", "video/webm"],
      voice_recording: ["audio/mpeg", "audio/mp3", "audio/wav", "audio/x-wav", "audio/mp4", "audio/m4a", "audio/x-m4a", "audio/webm"],
    };
    if (!allowedMimeTypes[kind]?.includes(mimeType)) {
      throw new HeyGenApiError("Định dạng tệp không phù hợp với loại tài nguyên đã chọn.", 400);
    }
    if (file.size > 50 * 1024 * 1024 || (mimeType.startsWith("image/") && file.size > 32 * 1024 * 1024)) {
      throw new HeyGenApiError("Tệp vượt quá giới hạn HeyGen (50 MB; ảnh tối đa 32 MB).", 413);
    }
    const formData = new FormData();
    formData.append("file", new Blob([new Uint8Array(file.buffer)], { type: file.mimetype }), safeName);
    const payload = await requestHeyGenJson(
      "/v3/assets",
      { method: "POST", body: formData },
      apiKey,
      120_000,
    );
    const data = payload?.data || payload;
    const assetId = String(data?.asset_id || data?.id || "").trim();
    if (!assetId) throw new HeyGenApiError("HeyGen không trả về mã tài nguyên sau khi tải lên.", 502, payload);

    const asset = await CompanyHeyGenAssetModel.create({
      companyCode: accessContext.companyCode,
      assetId,
      kind,
      name: safeName,
      url: String(data?.url || ""),
      mimeType: String(data?.mime_type || file.mimetype || ""),
      sizeBytes: Number(data?.size_bytes || file.size || 0),
      createdBy: userId,
    });
    return { status: "success", asset: serializeCompanyHeyGenAsset(asset) };
  },

  async listAssets(userId: string, kind?: HeyGenAssetKind) {
    const accessContext = await getHeyGenAccessContext(userId);
    if (!accessContext.companyCode) throw new HeyGenApiError("Không xác định được doanh nghiệp.", 403);
    const filter: Record<string, unknown> = { companyCode: accessContext.companyCode };
    if (kind) filter.kind = kind;
    const assets = await CompanyHeyGenAssetModel.find(filter).sort({ createdAt: -1 }).lean();
    return { status: "success", assets: assets.map(serializeCompanyHeyGenAsset) };
  },

  async deleteSceneAsset(userId: string, assetId: string) {
    const accessContext = await getHeyGenAccessContext(userId);
    const apiKey = requireApiKey(accessContext.apiKey);
    const asset = await CompanyHeyGenAssetModel.findOne({
      companyCode: accessContext.companyCode,
      assetId,
      kind: { $in: ["scene", "voice_recording"] },
    }).lean();
    if (!asset) throw new HeyGenApiError("Không tìm thấy tài nguyên trong doanh nghiệp này.", 404);
    try {
      await requestHeyGenJson(`/v3/assets/${encodeURIComponent(assetId)}`, { method: "DELETE" }, apiKey);
    } catch (error: any) {
      if (error?.status !== 404) throw error;
    }
    await CompanyHeyGenAssetModel.deleteOne({ _id: asset._id });
    if (asset.kind === "scene") {
      await CompanyHeyGenAvatarPreferenceModel.deleteMany({
        companyCode: accessContext.companyCode,
        defaultSceneAssetId: asset.assetId,
      });
    }
    return { status: "success" };
  },

  async createAvatar(userId: string, input: {
    type: "photo" | "digital_twin" | "prompt";
    name: string;
    fileAssetId?: string;
    prompt?: string;
    avatarGroupId?: string;
    avatarId?: string;
    referenceImageAssetIds?: string[];
    aspectRatio?: "auto" | "16:9" | "9:16" | "1:1" | "4:5" | "5:4";
    idempotencyKey: string;
  }) {
    const accessContext = await getHeyGenAccessContext(userId);
    const apiKey = requireApiKey(accessContext.apiKey);
    if (!accessContext.companyCode) throw new HeyGenApiError("Không xác định được doanh nghiệp.", 403);
    const body: Record<string, unknown> = {
      type: input.type,
      name: input.name.trim(),
    };
    if (input.avatarGroupId) body.avatar_group_id = input.avatarGroupId;
    if (input.avatarId) body.avatar_id = input.avatarId;
    if (input.aspectRatio) body.aspect_ratio = input.aspectRatio;

    if (input.type === "prompt") {
      if (!String(input.prompt || "").trim()) throw new HeyGenApiError("Hãy nhập mô tả avatar.", 400);
      if (String(input.prompt || "").trim().length > 1000) throw new HeyGenApiError("Mô tả avatar không được quá 1.000 ký tự.", 400);
      body.prompt = input.prompt.trim();
      const referenceImageAssetIds = [...new Set(input.referenceImageAssetIds || [])];
      if (referenceImageAssetIds.length > 3) throw new HeyGenApiError("Chỉ dùng tối đa 3 ảnh tham chiếu.", 400);
      if (referenceImageAssetIds.length) {
        const assets = await CompanyHeyGenAssetModel.find({
          companyCode: accessContext.companyCode,
          assetId: { $in: referenceImageAssetIds },
          kind: { $in: ["avatar_photo", "scene"] },
        }).lean();
        if (assets.length !== referenceImageAssetIds.length) throw new HeyGenApiError("Ảnh tham chiếu không thuộc doanh nghiệp này.", 403);
        body.reference_images = referenceImageAssetIds.map((assetId) => ({ type: "asset_id", asset_id: assetId }));
      }
    } else {
      if (!input.fileAssetId) throw new HeyGenApiError("Hãy tải ảnh hoặc video avatar lên trước.", 400);
      const expectedKind = input.type === "photo" ? "avatar_photo" : "avatar_footage";
      const asset = await CompanyHeyGenAssetModel.findOne({
        companyCode: accessContext.companyCode,
        assetId: input.fileAssetId,
        kind: expectedKind,
      }).lean();
      if (!asset) throw new HeyGenApiError("Tệp avatar không thuộc doanh nghiệp này hoặc không đúng loại.", 403);
      body.file = { type: "asset_id", asset_id: input.fileAssetId };
    }

    const payload = await requestHeyGenJson("/v3/avatars", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Idempotency-Key": input.idempotencyKey },
      body: JSON.stringify(body),
    }, apiKey);
    libraryCache.delete(`${apiKey}_library`);
    const data = payload?.data || payload;
    return {
      status: "success",
      avatar: data?.avatar_item || null,
      group: data?.avatar_group
        ? { ...data.avatar_group, consent_status: normalizeAvatarConsentStatus(data.avatar_group.consent_status) }
        : null,
    };
  },

  async getAvatarLookPrompt(userId: string, lookId: string) {
    const accessContext = await getHeyGenAccessContext(userId);
    if (isErpLookId(lookId)) {
      if (!accessContext.companyCode) throw new HeyGenApiError("Không xác định được doanh nghiệp.", 403);
      const doc = await CompanyHeyGenLookModel.findOne({
        companyCode: accessContext.companyCode.toUpperCase(),
        lookId,
      }).lean();
      return { status: "success", prompt: String(doc?.prompt || "").trim() };
    }
    const apiKey = requireApiKey(accessContext.apiKey);
    const payload = await requestHeyGenJson(`/v3/avatars/looks/${encodeURIComponent(lookId)}`, undefined, apiKey);
    const item = payload?.data?.look || payload?.data?.avatar_look || payload?.data || payload;
    const prompt = String(
      item?.prompt
      || item?.image_prompt
      || item?.generation_prompt
      || item?.motion_prompt
      || item?.metadata?.prompt
      || "",
    ).trim();
    return { status: "success", prompt };
  },

  async getAvatarLookImage(userId: string, lookId: string, fallbackUrl?: string) {
    const accessContext = await getHeyGenAccessContext(userId);
    let imageUrl = "";
    if (isErpLookId(lookId)) {
      if (accessContext.companyCode) {
        const doc = await CompanyHeyGenLookModel.findOne({
          companyCode: accessContext.companyCode.toUpperCase(),
          lookId,
        }).lean();
        imageUrl = String(doc?.imageUrl || "").trim();
      }
    } else {
      const apiKey = requireApiKey(accessContext.apiKey);
      try {
        const payload = await requestHeyGenJson(`/v3/avatars/looks/${encodeURIComponent(lookId)}`, undefined, apiKey);
        const item = payload?.data?.look || payload?.data?.avatar_look || payload?.data || payload;
        imageUrl = String(item?.preview_image_url || item?.image_url || item?.preview_image || "").trim();
      } catch {
        imageUrl = "";
      }
    }
    if (!imageUrl && fallbackUrl) imageUrl = String(fallbackUrl).trim();
    if (!/^https?:\/\//i.test(imageUrl)) {
      throw new HeyGenApiError("Không tìm thấy ảnh gốc của diện mạo này.", 404);
    }
    const response = await fetch(imageUrl);
    if (!response.ok) {
      throw new HeyGenApiError("Không thể tải ảnh diện mạo.", 502);
    }
    const contentType = response.headers.get("content-type") || "image/jpeg";
    const buffer = Buffer.from(await response.arrayBuffer());
    return { buffer, contentType };
  },

  async deleteAvatarLook(userId: string, lookId: string) {
    const accessContext = await getHeyGenAccessContext(userId);
    if (isErpLookId(lookId)) {
      if (!accessContext.companyCode) throw new HeyGenApiError("Không xác định được doanh nghiệp.", 403);
      await CompanyHeyGenLookModel.deleteOne({
        companyCode: accessContext.companyCode.toUpperCase(),
        lookId,
      });
      return { status: "success", deletedLookId: lookId };
    }
    const apiKey = requireApiKey(accessContext.apiKey);
    await requestHeyGenJson(
      `/v3/avatars/looks/${encodeURIComponent(lookId)}`,
      { method: "DELETE" },
      apiKey,
    );
    libraryCache.delete(`${apiKey}_library`);
    return { status: "success", deletedLookId: lookId };
  },

  async deleteAvatarGroup(userId: string, groupId: string) {
    const accessContext = await getHeyGenAccessContext(userId);
    const apiKey = requireApiKey(accessContext.apiKey);
    const safeGroupId = String(groupId || "").trim();
    if (!safeGroupId) {
      throw new HeyGenApiError("Thiếu mã avatar cần xóa.", 400);
    }
    try {
      await requestHeyGenJson(
        `/v3/avatars/${encodeURIComponent(safeGroupId)}`,
        { method: "DELETE" },
        apiKey,
      );
    } catch (v3Err) {
      try {
        await requestHeyGenJson(
          `/v2/photo_avatar_group/${encodeURIComponent(safeGroupId)}`,
          { method: "DELETE" },
          apiKey,
        );
      } catch {
        throw v3Err;
      }
    }
    if (accessContext.companyCode) {
      await CompanyHeyGenLookModel.deleteMany({
        companyCode: accessContext.companyCode.toUpperCase(),
        groupId: safeGroupId,
      });
    }
    libraryCache.delete(`${apiKey}_library`);
    return { status: "success", deletedGroupId: safeGroupId };
  },

  async saveErpLook(userId: string, input: {
    groupId: string;
    name: string;
    imageDataUrl?: string;
    imageUrl?: string;
    prompt?: string;
  }) {
    const accessContext = await getHeyGenAccessContext(userId);
    if (!accessContext.companyCode) {
      throw new HeyGenApiError("Không xác định được doanh nghiệp để lưu diện mạo.", 403);
    }
    const groupId = String(input.groupId || "").trim();
    if (!groupId) throw new HeyGenApiError("Thiếu mã nhóm avatar để lưu diện mạo.", 400);
    const source = String(input.imageDataUrl || input.imageUrl || "").trim();
    if (!source) throw new HeyGenApiError("Thiếu dữ liệu ảnh để lưu diện mạo.", 400);

    let finalImageUrl = source;
    if (!/^https:\/\/res\.cloudinary\.com\//i.test(source)) {
      finalImageUrl = await cloudinaryService.uploadMedia(source, "igen_erp/marketing/heygen_looks");
    }
    const lookId = `${ERP_LOOK_PREFIX}${randomUUID()}`;
    const lookName = String(input.name || "Diện mạo mới").trim().slice(0, 120) || "Diện mạo mới";
    await CompanyHeyGenLookModel.create({
      companyCode: accessContext.companyCode.toUpperCase(),
      lookId,
      groupId,
      name: lookName,
      imageUrl: finalImageUrl,
      prompt: String(input.prompt || "").trim().slice(0, 1500),
      createdBy: userId,
    });
    return {
      status: "success",
      look: {
        id: lookId,
        name: lookName,
        previewImage: finalImageUrl,
        isCustom: true,
        avatarType: "photo_avatar",
        groupId,
      } satisfies HeyGenLibraryItem,
    };
  },

  async moveAvatarLook(userId: string, lookId: string, input: {
    targetGroupId?: string;
    newAvatarName?: string;
    imageUrl?: string;
    lookName?: string;
    idempotencyKey: string;
  }) {
    const accessContext = await getHeyGenAccessContext(userId);
    if (!accessContext.companyCode) throw new HeyGenApiError("Không xác định được doanh nghiệp.", 403);
    const targetGroupId = String(input.targetGroupId || "").trim();
    const newAvatarName = String(input.newAvatarName || "").trim();
    if (!targetGroupId && !newAvatarName) {
      throw new HeyGenApiError("Hãy chọn nhóm avatar đích hoặc nhập tên avatar mới.", 400);
    }
    if (isErpLookId(lookId) && targetGroupId) {
      const updated = await CompanyHeyGenLookModel.findOneAndUpdate(
        { companyCode: accessContext.companyCode.toUpperCase(), lookId },
        { $set: { groupId: targetGroupId } },
        { new: true },
      ).lean();
      if (!updated) throw new HeyGenApiError("Không tìm thấy diện mạo trong doanh nghiệp này.", 404);
      return {
        status: "success",
        avatar: { id: updated.lookId, name: updated.name, preview_image_url: updated.imageUrl },
        group: null,
        deletedSourceLook: true,
      };
    }
    const apiKey = requireApiKey(accessContext.apiKey);

    let sourceImageUrl = "";
    let sourceLookName = String(input.lookName || "").trim();
    try {
      const lookPayload = await requestHeyGenJson(`/v3/avatars/looks/${encodeURIComponent(lookId)}`, undefined, apiKey);
      const item = lookPayload?.data?.look || lookPayload?.data?.avatar_look || lookPayload?.data || lookPayload;
      sourceImageUrl = String(item?.preview_image_url || item?.image_url || item?.preview_image || "").trim();
      if (!sourceLookName) sourceLookName = String(item?.name || item?.avatar_name || "").trim();
    } catch {
      sourceImageUrl = "";
    }
    if (!sourceImageUrl && input.imageUrl) sourceImageUrl = String(input.imageUrl).trim();
    if (!/^https?:\/\//i.test(sourceImageUrl)) {
      throw new HeyGenApiError("Không tìm thấy ảnh nguồn của diện mạo để chuyển nhóm.", 400);
    }

    const imageResponse = await fetch(sourceImageUrl);
    if (!imageResponse.ok) {
      throw new HeyGenApiError("Không thể tải ảnh diện mạo từ HeyGen để chuyển nhóm.", 502);
    }
    const rawContentType = String(imageResponse.headers.get("content-type") || "image/jpeg").split(";")[0].trim().toLowerCase();
    const mimeType = rawContentType === "image/png" ? "image/png" : "image/jpeg";
    const ext = mimeType === "image/png" ? "png" : "jpg";
    const imageBuffer = Buffer.from(await imageResponse.arrayBuffer());

    const formData = new FormData();
    formData.append("file", new Blob([new Uint8Array(imageBuffer)], { type: mimeType }), `look-move.${ext}`);
    const uploadPayload = await requestHeyGenJson(
      "/v3/assets",
      { method: "POST", body: formData },
      apiKey,
      120_000,
    );
    const uploadData = uploadPayload?.data || uploadPayload;
    const assetId = String(uploadData?.asset_id || uploadData?.id || "").trim();
    if (!assetId) throw new HeyGenApiError("HeyGen không trả về mã tài nguyên khi chuyển diện mạo.", 502, uploadPayload);

    const createBody: Record<string, unknown> = {
      type: "photo",
      name: newAvatarName || sourceLookName || "Avatar",
      file: { type: "asset_id", asset_id: assetId },
    };
    if (targetGroupId) createBody.avatar_group_id = targetGroupId;

    const createPayload = await requestHeyGenJson("/v3/avatars", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Idempotency-Key": input.idempotencyKey },
      body: JSON.stringify(createBody),
    }, apiKey);

    let deletedSourceLook = false;
    try {
      await requestHeyGenJson(
        `/v3/avatars/looks/${encodeURIComponent(lookId)}`,
        { method: "DELETE" },
        apiKey,
      );
      deletedSourceLook = true;
    } catch (deleteError) {
      console.warn(`[moveAvatarLook] Created look in target group but failed to delete source look ${lookId}:`, deleteError);
    }

    libraryCache.delete(`${apiKey}_library`);
    const createData = createPayload?.data || createPayload;
    return {
      status: "success",
      avatar: createData?.avatar_item || null,
      group: createData?.avatar_group
        ? { ...createData.avatar_group, consent_status: normalizeAvatarConsentStatus(createData.avatar_group.consent_status) }
        : null,
      deletedSourceLook,
    };
  },

  async generateVideoScript(_userId: string, input: {
    topic: string;
    avatarName?: string;
    existingScript?: string;
  }) {
    const topic = String(input.topic || "").trim();
    if (!topic) throw new HeyGenApiError("Hãy nhập chủ đề để AI viết kịch bản.", 400);
    const presenterHint = input.avatarName ? `Người dẫn là ${input.avatarName}.` : "";
    const existingHint = input.existingScript?.trim()
      ? `\nKịch bản hiện có để tham khảo/cải thiện:\n${input.existingScript.trim()}`
      : "";
    const result = await openrouterChat({
      model: "google/gemini-2.5-flash",
      temperature: 0.7,
      maxTokens: 600,
      messages: [
        {
          role: "system",
          content:
            "Bạn là biên tập viên kịch bản video ngắn chuyên nghiệp cho người dẫn AI nói trước ống kính. " +
            "Chỉ trả về đúng lời thoại tiếng Việt tự nhiên, ngắn gọn, dễ đọc thành tiếng (khoảng 35–90 từ, 15–35 giây). " +
            "Tuyệt đối không thêm tiêu đề, không gạch đầu dòng, không ghi chú cảnh quay, không markdown, không dấu ngoặc vuông.",
        },
        {
          role: "user",
          content: `${presenterHint} Viết lời thoại video ngắn về chủ đề: ${topic}${existingHint}`.trim(),
        },
      ],
    });
    const script = String(result?.text || "").trim();
    if (!script) throw new HeyGenApiError("AI chưa tạo được kịch bản. Vui lòng thử lại.", 502);
    return { status: "success", script };
  },

  async generateLookStudioImage(userId: string, input: {
    prompt: string;
    referenceImageUrl?: string;
    referenceImageDataUrl?: string;
    outfitImageDataUrl?: string;
    backgroundImageDataUrl?: string;
    aspectRatio?: "16:9" | "9:16";
    avatarName?: string;
  }) {
    const trimmedPrompt = String(input.prompt || "").trim();
    const referenceImages: string[] = [];
    const referenceImageRoles: Array<"source" | "supporting" | "annotation"> = [];

    const primaryRef = String(input.referenceImageDataUrl || input.referenceImageUrl || "").trim();
    if (!primaryRef) {
      throw new HeyGenApiError("Thiếu ảnh tham chiếu của nhân vật.", 400);
    }
    referenceImages.push(primaryRef);
    referenceImageRoles.push("source");

    const roleNotes: string[] = [
      "REFERENCE IMAGE 1 is the exact person to preserve: keep their exact face, facial features, age, expression style, hairstyle, glasses (if any), and skin tone photorealistic and recognizable.",
    ];
    if (input.outfitImageDataUrl) {
      referenceImages.push(input.outfitImageDataUrl);
      referenceImageRoles.push("supporting");
      roleNotes.push(`REFERENCE IMAGE ${referenceImages.length} is the target outfit/clothing: dress the person from REFERENCE IMAGE 1 in this exact outfit naturally with realistic folds, fit, and lighting.`);
    }
    if (input.backgroundImageDataUrl) {
      referenceImages.push(input.backgroundImageDataUrl);
      referenceImageRoles.push("supporting");
      roleNotes.push(`REFERENCE IMAGE ${referenceImages.length} is the target background/environment: place the person from REFERENCE IMAGE 1 naturally into this setting with matching lighting and depth of field.`);
    }

    const composedPrompt = [
      "GENERATION MODE: IMAGE EDIT",
      ...roleNotes,
      `USER REQUEST: ${trimmedPrompt || "Update the outfit and background naturally according to the reference images while keeping the exact same person."}`,
      "Output a single clean, natural, photorealistic portrait photograph suitable for a video presenter avatar. No text overlays, no watermarks, no collages, no split frames.",
    ].join("\n\n");

    const generated = await openrouterGenerateImage({
      model: "google/gemini-nano-banana-2.1",
      useImagesApi: true,
      prompt: composedPrompt,
      aspectRatio: input.aspectRatio === "16:9" ? "16:9" : "9:16",
      referenceImages,
      referenceImageRoles,
    });
    if (!generated?.url) {
      throw new HeyGenApiError("Không tạo được ảnh diện mạo mới. Vui lòng thử lại.", 502);
    }
    let finalImageUrl = generated.url;
    if (!/^https:\/\/res\.cloudinary\.com\//i.test(finalImageUrl)) {
      try {
        finalImageUrl = await cloudinaryService.uploadMedia(finalImageUrl, "igen_erp/marketing/heygen_looks");
      } catch (uploadErr) {
        console.error("[generateLookStudioImage] Cloudinary upload failed, returning raw URL:", uploadErr);
      }
    }
    return { status: "success", imageUrl: finalImageUrl, userId };
  },

  async createVoice(userId: string, input: {
    mode: "instant" | "professional";
    name: string;
    language?: string;
    audioAssetIds: string[];
    idempotencyKey: string;
  }) {
    const accessContext = await getHeyGenAccessContext(userId);
    const apiKey = requireApiKey(accessContext.apiKey);
    if (!accessContext.companyCode) throw new HeyGenApiError("Không xác định được doanh nghiệp.", 403);
    const audioAssetIds = [...new Set(input.audioAssetIds)];
    if (input.mode === "instant" && audioAssetIds.length !== 1) throw new HeyGenApiError("Voice tức thì cần đúng một tệp ghi âm.", 400);
    if (input.mode === "professional" && (audioAssetIds.length < 1 || audioAssetIds.length > 10)) {
      throw new HeyGenApiError("Voice chuyên nghiệp cần từ 1 đến 10 tệp ghi âm.", 400);
    }
    const assets = await CompanyHeyGenAssetModel.find({
      companyCode: accessContext.companyCode,
      assetId: { $in: audioAssetIds },
      kind: "voice_recording",
    }).lean();
    if (assets.length !== audioAssetIds.length) throw new HeyGenApiError("Tệp ghi âm không thuộc doanh nghiệp này.", 403);

    const body: Record<string, unknown> = {
      mode: input.mode,
      name: input.name.trim(),
      audio: audioAssetIds.map((assetId) => ({ type: "asset_id", asset_id: assetId })),
    };
    if (input.language?.trim()) body.language = input.language.trim();
    const payload = await requestHeyGenJson("/v3/models/audio/voices", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Idempotency-Key": input.idempotencyKey },
      body: JSON.stringify(body),
    }, apiKey);
    const data = payload?.data || payload;
    const voiceId = String(data?.voice_id || data?.id || "").trim();
    if (!voiceId) throw new HeyGenApiError("HeyGen chưa trả về mã voice sau khi nhận yêu cầu.", 502, payload);
    libraryCache.delete(`${apiKey}_library`);
    return { status: "success", voiceId, jobStatus: String(data?.status || "pending") };
  },

  async getVoiceStatus(userId: string, voiceId: string) {
    const accessContext = await getHeyGenAccessContext(userId);
    const apiKey = requireApiKey(accessContext.apiKey);
    const payload = await requestHeyGenJson(`/v3/models/audio/voices/${encodeURIComponent(voiceId)}`, undefined, apiKey);
    const data = payload?.data?.voice || payload?.data || payload;
    return {
      status: "success",
      voice: {
        id: String(data?.voice_id || data?.id || voiceId),
        name: String(data?.name || ""),
        state: String(data?.status || "pending").toLowerCase(),
        previewAudioUrl: String(data?.preview_audio_url || ""),
        language: String(data?.language || ""),
        errorMessage: String(data?.error?.message || ""),
      },
    };
  },

  async getAvatarGroups(userId: string) {
    const accessContext = await getHeyGenAccessContext(userId);
    const apiKey = requireApiKey(accessContext.apiKey);
    const groups: Array<Record<string, any>> = [];
    const digitalTwinGroupIds = new Set<string>();
    const digitalTwinAvatarIdsByGroup = new Map<string, string[]>();
    let token = "";
    let pageCount = 0;

    do {
      const query = new URLSearchParams({ ownership: "private", limit: "50" });
      if (token) query.set("token", token);
      const payload = await requestHeyGenJson(`/v3/avatars?${query.toString()}`, undefined, apiKey);
      const data = payload?.data;
      const page = Array.isArray(data)
        ? data
        : data?.avatar_groups || data?.groups || data?.avatars || data?.items || [];
      if (Array.isArray(page)) groups.push(...page);
      token = Boolean(payload?.has_more || data?.has_more)
        ? String(payload?.next_token || data?.next_token || "").trim()
        : "";
      pageCount += 1;
    } while (token && pageCount < 20);

    token = "";
    pageCount = 0;
    try {
      do {
        const query = new URLSearchParams({ ownership: "private", avatar_type: "digital_twin", limit: "50" });
        if (token) query.set("token", token);
        const payload = await requestHeyGenJson(`/v3/avatars/looks?${query.toString()}`, undefined, apiKey);
        const data = payload?.data;
        const page = Array.isArray(data)
          ? data
          : data?.looks || data?.items || payload?.looks || [];
        if (Array.isArray(page)) {
          for (const look of page) {
            const groupId = String(look?.group_id || look?.avatar_group_id || "").trim();
            const avatarId = String(look?.id || look?.look_id || look?.avatar_id || "").trim();
            if (groupId) {
              digitalTwinGroupIds.add(groupId);
              if (avatarId) {
                const avatarIds = digitalTwinAvatarIdsByGroup.get(groupId) || [];
                avatarIds.push(avatarId);
                digitalTwinAvatarIdsByGroup.set(groupId, avatarIds);
              }
            }
          }
        }
        token = Boolean(payload?.has_more || data?.has_more)
          ? String(payload?.next_token || data?.next_token || "").trim()
          : "";
        pageCount += 1;
      } while (token && pageCount < 20);
    } catch (error) {
      // The group status still identifies twins waiting for consent if look metadata is unavailable.
      console.warn("[getAvatarGroups] Could not resolve digital twin group metadata:", error);
    }

    const consentRelevantGroups = groups.filter((group) => {
      const groupId = String(group?.id || "");
      const consentStatus = String(group?.consent_status || "").trim().toLowerCase();
      const groupStatus = String(group?.status || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
      return digitalTwinGroupIds.has(groupId)
        || ["pending_consent", "in_review", "under_review", "reviewing", "verifying", "pending_review"].includes(groupStatus)
        || ["accepted", "approved", "verified", "granted", "pending", "submitted", "processing", "in_review", "under_review", "reviewing", "verifying", "pending_review", "rejected", "declined", "denied"].includes(consentStatus);
    });
    const latestGroupDetails = await Promise.all(consentRelevantGroups.map(async (group) => {
      const groupId = String(group.id);
      try {
        const payload = await requestHeyGenJson(`/v3/avatars/${encodeURIComponent(groupId)}`, undefined, apiKey);
        const detail = payload?.data?.avatar_group || payload?.data?.group || payload?.data || payload;
        return detail && typeof detail === "object" ? { ...group, ...detail, id: groupId } : group;
      } catch {
        return group;
      }
    }));
    for (const detail of latestGroupDetails) {
      const index = groups.findIndex((group) => String(group.id) === String(detail.id));
      if (index >= 0) groups[index] = detail;
    }

    const avatarPreferences = accessContext.companyCode
      ? await CompanyHeyGenAvatarPreferenceModel.find({ companyCode: accessContext.companyCode }).lean()
      : [];
    const sceneByAvatarGroupId = new Map(
      avatarPreferences.map((preference: any) => [String(preference.avatarGroupId), String(preference.defaultSceneAssetId || "")]),
    );

    return {
      status: "success",
      groups: groups
        .filter((group) => group?.id)
        .map((group) => ({
          id: String(group.id),
          name: String(group.name || "Avatar không tên"),
          previewImage: String(group.preview_image_url || ""),
          defaultVoiceId: String(group.default_voice_id || ""),
          defaultSceneAssetId: sceneByAvatarGroupId.get(String(group.id)) || "",
          consentStatus: normalizeAvatarConsentStatus(group.consent_status),
          status: String(group.status || "unknown"),
          digitalTwinAvatarIds: digitalTwinAvatarIdsByGroup.get(String(group.id)) || [],
          hasDigitalTwin: digitalTwinGroupIds.has(String(group.id)) || ["pending_consent", "in_review", "under_review", "reviewing", "verifying", "pending_review"].includes(String(group.status || "").trim().toLowerCase().replace(/[\s-]+/g, "_")),
          errorMessage: String(group.error?.message || ""),
        })),
    };
  },

  async updateAvatarGroup(userId: string, groupId: string, input: { name?: string }) {
    const accessContext = await getHeyGenAccessContext(userId);
    const apiKey = requireApiKey(accessContext.apiKey);
    const safeGroupId = String(groupId || "").trim();
    const safeName = String(input?.name || "").trim();
    if (!safeGroupId) throw new HeyGenApiError("Thiếu mã avatar cần cập nhật.", 400);
    if (!safeName) throw new HeyGenApiError("Tên avatar không được để trống.", 400);

    const payload = await requestHeyGenJson(`/v3/avatars/${encodeURIComponent(safeGroupId)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: safeName }),
    }, apiKey);
    libraryCache.delete(`${apiKey}_library`);
    const data = payload?.data?.avatar_group || payload?.data || payload;
    return {
      status: "success",
      group: {
        id: String(data?.id || safeGroupId),
        name: String(data?.name || safeName),
      },
    };
  },

  async setAvatarDefaultVoice(userId: string, groupId: string, voiceId: string) {
    const accessContext = await getHeyGenAccessContext(userId);
    const apiKey = requireApiKey(accessContext.apiKey);
    if (!accessContext.companyCode) throw new HeyGenApiError("Không xác định được doanh nghiệp.", 403);
    const safeGroupId = String(groupId || "").trim();
    const safeVoiceId = String(voiceId || "").trim();
    if (!safeGroupId || !safeVoiceId) throw new HeyGenApiError("Cần chọn avatar và voice để gắn với nhau.", 400);

    const payload = await requestHeyGenJson(`/v3/avatars/${encodeURIComponent(safeGroupId)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ default_voice_id: safeVoiceId }),
    }, apiKey);
    libraryCache.delete(`${apiKey}_library`);
    const data = payload?.data?.avatar_group || payload?.data || payload;
    return {
      status: "success",
      group: {
        id: String(data?.id || safeGroupId),
        defaultVoiceId: String(data?.default_voice_id || safeVoiceId),
      },
    };
  },

  async setAvatarDefaultScene(userId: string, groupId: string, sceneAssetId: string) {
    const accessContext = await getHeyGenAccessContext(userId);
    if (!accessContext.companyCode) throw new HeyGenApiError("Không xác định được doanh nghiệp.", 403);
    const safeGroupId = String(groupId || "").trim();
    const safeSceneAssetId = String(sceneAssetId || "").trim();
    if (!safeGroupId) throw new HeyGenApiError("Cần chọn avatar để lưu khung cảnh mặc định.", 400);

    if (!safeSceneAssetId) {
      await CompanyHeyGenAvatarPreferenceModel.deleteOne({
        companyCode: accessContext.companyCode,
        avatarGroupId: safeGroupId,
      });
      return { status: "success", group: { id: safeGroupId, defaultSceneAssetId: "" } };
    }

    const sceneAsset = await CompanyHeyGenAssetModel.findOne({
      companyCode: accessContext.companyCode,
      assetId: safeSceneAssetId,
      kind: "scene",
    }).lean();
    if (!sceneAsset) throw new HeyGenApiError("Không tìm thấy khung cảnh thuộc doanh nghiệp này.", 404);

    await CompanyHeyGenAvatarPreferenceModel.findOneAndUpdate(
      { companyCode: accessContext.companyCode, avatarGroupId: safeGroupId },
      {
        $set: { defaultSceneAssetId: safeSceneAssetId, updatedBy: String(userId) },
        $setOnInsert: { createdBy: String(userId) },
      },
      { upsert: true, new: true },
    );
    return { status: "success", group: { id: safeGroupId, defaultSceneAssetId: safeSceneAssetId } };
  },

  async createAvatarConsent(userId: string, groupId: string, idempotencyKey: string, rerouteUrl?: string, requestOrigin?: string) {
    const accessContext = await getHeyGenAccessContext(userId);
    const apiKey = requireApiKey(accessContext.apiKey);
    const safeRerouteUrl = normalizeConsentRerouteUrl(rerouteUrl, requestOrigin);
    const payload = await requestHeyGenJson(
      `/v3/avatars/${encodeURIComponent(groupId)}/consent`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": idempotencyKey,
        },
        body: JSON.stringify(safeRerouteUrl ? { reroute_url: safeRerouteUrl } : {}),
      },
      apiKey,
    );
    const data = payload?.data || payload;
    const consentUrl = String(data?.url || "").trim();
    if (!consentUrl) {
      throw new HeyGenApiError("HeyGen không trả về link consent cho avatar này.", 502, payload);
    }
    try {
      if (new URL(consentUrl).protocol !== "https:") throw new Error("invalid protocol");
    } catch {
      throw new HeyGenApiError("HeyGen trả về link consent không hợp lệ.", 502, payload);
    }

    return {
      status: "success",
      consentUrl,
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
    };
  },

  async getLibrary(userId: string, force?: boolean) {
    const accessContext = await getHeyGenAccessContext(userId);
    requireApiKey(accessContext.apiKey);
    const apiKey = accessContext.apiKey;

    const selectedAvatarIds = accessContext.avatarIds.length > 0
      ? accessContext.avatarIds
      : (accessContext.avatarId ? [accessContext.avatarId] : []);

    const cacheKey = `${apiKey}_library`;
    if (force) {
      libraryCache.delete(cacheKey);
    }
    const cached = libraryCache.get(cacheKey);
    const erpLooks = await listCompanyErpLooks(accessContext.companyCode);
    if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
      const { avatars, voices, personalVoices, sources } = cached.data;
      const filteredAvatars = filterLibraryByAccess(
        avatars,
        selectedAvatarIds,
        accessContext.allowFullLibrary
      );
      return {
        status: "success",
        avatars: [...erpLooks, ...filteredAvatars],
        voices,
        personalVoices: personalVoices || [],
        sources,
        warnings: accessContext.warnings,
      };
    }

    let avatars: HeyGenLibraryItem[] = [];
    let avatarSource = "direct_look_fetch";

    // Speed Optimization: If user only has access to a list of specific avatars, fetch them directly instead of downloading all 1285+ avatars
    if (!accessContext.allowFullLibrary && selectedAvatarIds.length > 0) {
      try {
        const fetchedLooks = await Promise.all(
          selectedAvatarIds.map(id => fetchLookDetails(id, apiKey))
        );
        avatars = fetchedLooks.filter((item): item is HeyGenLibraryItem => item !== null);
        if (avatars.length > 0) {
          avatarSource = "v3_looks_api";
        }
      } catch (err) {
        console.warn("[getLibrary] Direct look fetch failed, falling back to full library fetch:", err);
      }
    }

    // Fallback/Full fetch
    if (avatars.length === 0) {
      const avatarResult = await fetchLibraryWithCandidates("avatar", apiKey);
      avatars = accessContext.allowFullLibrary
        ? filterCustomAvatars(avatarResult.items)
        : avatarResult.items;
      avatarSource = avatarResult.source;
    }

    // Fetch full voice library for generic HeyGen use cases
    const voiceResult = await fetchLibraryWithCandidates("voice", apiKey);
    const personalVoiceResult = await fetchPersonalVoiceCandidates(apiKey);
    if (voiceResult.items.length > 0 && personalVoiceResult.items.length === 0) {
      console.warn("[heygenService.getLibrary] Public voices found but personal voices are empty.", {
        userId,
        apiKeySource: accessContext.apiKeySource,
        apiKeyMasked: maskApiKey(apiKey),
        publicVoiceCount: voiceResult.items.length,
        personalVoiceCount: personalVoiceResult.items.length,
      });
    }

    // Save to cache for instant sub-sequent loads
    const dataToCache = {
      avatars,
      voices: voiceResult.items,
      personalVoices: personalVoiceResult.items,
      sources: {
        avatars: avatarSource,
        voices: voiceResult.source,
        personalVoices: personalVoiceResult.source,
      },
    };

    libraryCache.set(cacheKey, {
      data: dataToCache,
      timestamp: Date.now(),
    });

    const filteredAvatars = filterLibraryByAccess(
      avatars,
      selectedAvatarIds,
      accessContext.allowFullLibrary
    );
    return {
      status: "success",
      avatars: [...erpLooks, ...filteredAvatars],
      voices: voiceResult.items,
      personalVoices: personalVoiceResult.items,
      sources: dataToCache.sources,
      warnings: accessContext.warnings,
    };
  },

  async removeAvatarBackgroundPreview(avatarId: string, imageUrl: string) {
    const cleanAvatarId = String(avatarId || "").trim();
    const cleanImageUrl = String(imageUrl || "").trim();
    if (!cleanAvatarId || !cleanImageUrl) {
      throw new HeyGenApiError("Thiếu thông tin ảnh avatar để xóa nền.", 400);
    }

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(cleanImageUrl);
    } catch {
      throw new HeyGenApiError("Đường dẫn ảnh avatar không hợp lệ.", 400);
    }
    if (!["http:", "https:"].includes(parsedUrl.protocol)) {
      throw new HeyGenApiError("Đường dẫn ảnh avatar không hợp lệ.", 400);
    }

    const cacheKey = `${cleanAvatarId}::${cleanImageUrl}`;
    const cached = AVATAR_CUTOUT_CACHE.get(cacheKey);
    if (cached) {
      return { imageUrl: cached, cached: true };
    }

    const existingPromise = AVATAR_CUTOUT_IN_FLIGHT.get(cacheKey);
    if (existingPromise) {
      return { imageUrl: await existingPromise, cached: false };
    }

    const job = (async () => {
      const response = await fetchHeyGen(cleanImageUrl);
      if (!response.ok) {
        throw new HeyGenApiError("Không thể tải ảnh avatar gốc để xóa nền.", 502);
      }
      const arrayBuffer = await response.arrayBuffer();
      const normalizedPng = await sharp(Buffer.from(arrayBuffer))
        .rotate()
        .resize({ width: 1024, height: 1024, fit: "inside", withoutEnlargement: true })
        .png()
        .toBuffer();
      const sourceImage = `data:image/png;base64,${normalizedPng.toString("base64")}`;

      const edited = await editStudioImage({
        mode: "remove-background",
        sourceImage,
        prompt: "Tách người dẫn khỏi nền, giữ nguyên khuôn mặt, tóc, trang phục và đường nét tự nhiên, nền trong suốt hoàn toàn.",
      });

      if (AVATAR_CUTOUT_CACHE.size >= MAX_AVATAR_CUTOUT_CACHE) {
        const oldestKey = AVATAR_CUTOUT_CACHE.keys().next().value;
        if (oldestKey) AVATAR_CUTOUT_CACHE.delete(oldestKey);
      }
      AVATAR_CUTOUT_CACHE.set(cacheKey, edited.image.url);
      return edited.image.url;
    })();

    AVATAR_CUTOUT_IN_FLIGHT.set(cacheKey, job);
    try {
      const cutoutUrl = await job;
      return { imageUrl: cutoutUrl, cached: false };
    } finally {
      AVATAR_CUTOUT_IN_FLIGHT.delete(cacheKey);
    }
  },

  async speechToSpeech(
    userId: string,
    input: {
      voiceId: string;
      fileBuffer: Buffer;
      mimeType: string;
      originalName: string;
      removeBackgroundNoise?: boolean;
    },
  ) {
    const accessContext = await getHeyGenAccessContext(userId);
    const apiKey = requireApiKey(accessContext.apiKey);

    const voiceId = String(input.voiceId || "").trim();
    if (!voiceId) {
      throw new HeyGenApiError("Vui lòng chọn giọng đọc để phản chiếu giọng nói.", 400);
    }

    let payloadBuffer = input.fileBuffer;
    let payloadMime = (input.mimeType || "audio/mpeg").split(";")[0].trim().toLowerCase();
    const isWebm = payloadMime.includes("webm") || input.originalName.toLowerCase().endsWith(".webm");
    if (isWebm) {
      try {
        payloadBuffer = await convertWebmBufferToWav(input.fileBuffer);
        payloadMime = "audio/wav";
      } catch (err) {
        console.warn("[heygenService.speechToSpeech] ffmpeg WebM->WAV conversion failed, sending original buffer:", err);
      }
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 150_000);
    try {
      const response = await fetchHeyGen(`${HEYGEN_API_BASE}/v3/models/audio/sts`, {
        method: "POST",
        signal: controller.signal,
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": randomUUID(),
          "x-api-key": apiKey,
        },
        body: JSON.stringify({
          voice_id: voiceId,
          audio: {
            type: "base64",
            data: payloadBuffer.toString("base64"),
            mime_type: payloadMime,
          },
          remove_background_noise: Boolean(input.removeBackgroundNoise),
          model_id: "heygen-voice-sts-0",
        }),
      });
      const data = await parseHeyGenResponse(response, "Không thể xử lý phản chiếu giọng nói (Speech-to-Speech).");
      const audioUrl = data?.data?.audio_url || data?.audio_url || "";
      const duration = Number(data?.data?.duration ?? data?.duration ?? 0);
      if (!audioUrl) {
        throw new HeyGenApiError("HeyGen không trả về đường dẫn âm thanh phản chiếu.", 502, data);
      }
      return { audioUrl, duration };
    } catch (error: any) {
      if (error?.name === "AbortError") {
        throw new HeyGenApiError("Yêu cầu phản chiếu giọng nói quá thời gian chờ.", 504);
      }
      throw error;
    } finally {
      clearTimeout(timeoutId);
    }
  },

  async generateVoiceTtsPreview(
    userId: string,
    input: {
      voiceId: string;
      text: string;
      engine?: "heygen" | "elevenlabs";
      model?: string;
      language?: string;
      speed?: number;
    },
  ): Promise<{ audioUrl: string; fallbackEngine?: boolean }> {
    const accessContext = await getHeyGenAccessContext(userId);
    const apiKey = requireApiKey(accessContext.apiKey);
    const voiceId = String(input.voiceId || "").trim();
    if (!voiceId) {
      throw new HeyGenApiError("Vui lòng chọn giọng đọc trước khi nghe thử.", 400);
    }

    const languageCodeMap: Record<string, string> = {
      Vietnamese: "vi",
      English: "en",
      Chinese: "zh",
      Japanese: "ja",
      Korean: "ko",
    };
    const languageCode = languageCodeMap[String(input.language || "Vietnamese").trim()] || "vi";
    const defaultSampleByLang: Record<string, string> = {
      vi: "Xin chào, đây là bản nghe thử giọng nói của bạn trên hệ thống.",
      en: "Hello, this is a preview of your voice on the studio.",
      zh: "你好，这是您声音的试听示例。",
      ja: "こんにちは、これは音声のプレビューです。",
      ko: "안녕하세요, 음성 미리듣기 샘플입니다.",
    };
    const rawText = String(input.text || "").trim();
    const text = (rawText || defaultSampleByLang[languageCode] || defaultSampleByLang.vi).slice(0, 1500);

    const requestedModel = String(input.model || "").trim();
    const isHeyGenModel = requestedModel === "heygen-voice-1" || requestedModel === "heygen-voice-1-turbo";
    const primaryModel = isHeyGenModel ? requestedModel : (requestedModel || "heygen-voice-1-turbo");
    const validSpeed =
      typeof input.speed === "number" && Number.isFinite(input.speed) && input.speed >= 0.5 && input.speed <= 1.5
        ? Number(input.speed.toFixed(2))
        : undefined;

    const callHeyGenTts = async (payload: Record<string, any>) => {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 60_000);
      try {
        const response = await fetchHeyGen(`${HEYGEN_API_BASE}/v3/models/audio/tts`, {
          method: "POST",
          signal: controller.signal,
          headers: {
            "Content-Type": "application/json",
            "x-api-key": apiKey,
          },
          body: JSON.stringify(payload),
        });
        const data = await parseHeyGenResponse(response, "Không thể tạo bản nghe thử giọng nói (TTS).");
        const audioUrl = String(data?.data?.audio_url || data?.audio_url || "").trim();
        if (!audioUrl) {
          throw new HeyGenApiError("HeyGen không trả về đường dẫn âm thanh nghe thử.", 502, data);
        }
        return audioUrl;
      } catch (error: any) {
        if (error?.name === "AbortError") {
          throw new HeyGenApiError("Yêu cầu nghe thử giọng nói quá thời gian chờ.", 504);
        }
        throw error;
      } finally {
        clearTimeout(timeoutId);
      }
    };

    const primaryPayload: Record<string, any> = {
      voice_id: voiceId,
      text,
      model: input.engine === "elevenlabs" ? "heygen-voice-1-turbo" : primaryModel,
      language: languageCode,
      ...(validSpeed !== undefined && validSpeed !== 1 ? { speed: validSpeed } : {}),
    };

    try {
      const audioUrl = await callHeyGenTts(primaryPayload);
      return {
        audioUrl,
        fallbackEngine: input.engine === "elevenlabs",
      };
    } catch (error: any) {
      if (error instanceof HeyGenApiError && error.statusCode === 400 && primaryPayload.speed !== undefined) {
        const minimalPayload = {
          voice_id: voiceId,
          text,
          model: "heygen-voice-1-turbo",
          language: languageCode,
        };
        const audioUrl = await callHeyGenTts(minimalPayload);
        return {
          audioUrl,
          fallbackEngine: input.engine === "elevenlabs",
        };
      }
      throw error;
    }
  },

  async estimateVideoDurationSeconds(userId: string, input: CreateAvatarVideoInput): Promise<number> {
    const text = String(input.inputText || "").trim();
    if (text) return Math.max(1, Math.ceil(text.length / 13));
    const recordId = String(input.audioRecordId || "").trim();
    if (!recordId) return 1;
    const record = await AIMediaModel.findOne({ _id: recordId, userId, mediaType: "voice" }).select("metadata.duration").lean();
    const duration = Number(record?.metadata?.duration);
    return Number.isFinite(duration) && duration > 0 ? Math.ceil(duration) : 1;
  },

  async createAvatarVideo(userId: string, input: CreateAvatarVideoInput) {
    const normalizedAvatarId = String(input.avatarId || "").trim();
    if (!normalizedAvatarId) {
      throw new HeyGenApiError("Vui lòng chọn avatar HeyGen trước khi tạo video.", 400);
    }

    const accessContext = await getHeyGenAccessContext(userId);
    const apiKey = requireApiKey(accessContext.apiKey);
    const erpLookDoc = isErpLookId(normalizedAvatarId)
      ? await CompanyHeyGenLookModel.findOne({
        companyCode: String(accessContext.companyCode || "").toUpperCase(),
        lookId: normalizedAvatarId,
      }).lean()
      : null;
    if (isErpLookId(normalizedAvatarId) && !erpLookDoc?.imageUrl) {
      throw new HeyGenApiError("Không tìm thấy diện mạo này trong doanh nghiệp.", 404);
    }
    if (!erpLookDoc) {
      await ensureDigitalTwinConsentIsAccepted(normalizedAvatarId, apiKey);
    }

    if (input.engineType === "avatar_iii" && !erpLookDoc) {
      return heygenLegacyService.generateLegacyVideo(userId, input);
    }
    const {
      avatarId,
      voiceId,
      motionText,
      expressiveMotion,
      voiceSettings,
      aspectRatio,
      resolution,
      engineType,
      title,
      description,
      avatarBackground,
      backgroundColor,
      backgroundAssetId,
      avatarLayout,
      inputText,
      cardId,
    } = input;
    const normalizedVoiceId = String(voiceId || "").trim();
    const normalizedInputText = String(inputText || "").trim();
    const explicitAudioUrl = String(input.audioUrl || "").trim();
    const useTextToSpeech = !explicitAudioUrl && Boolean(normalizedVoiceId && normalizedInputText);
    const { audioUrl, audioRecordId } = useTextToSpeech
      ? { audioUrl: "", audioRecordId: undefined }
      : await resolveAudioSource(userId, input);
    const hasAudioSource = Boolean(audioUrl);

    if (!useTextToSpeech && !hasAudioSource) {
      throw new HeyGenApiError("Cần cung cấp audio ElevenLabs để tạo video.", 400);
    }

    const allowedAvatarIds = accessContext.avatarIds.length > 0
      ? accessContext.avatarIds
      : (accessContext.avatarId ? [accessContext.avatarId] : []);

    if (!erpLookDoc && !accessContext.allowFullLibrary && !allowedAvatarIds.includes(avatarId)) {
      throw new HeyGenApiError("Avatar này không được cấp cho tài khoản hiện tại.", 403);
    }

    if (normalizedVoiceId && !accessContext.allowFullLibrary && !input.usePersonalVoice && accessContext.voiceId !== normalizedVoiceId) {
      throw new HeyGenApiError("Giọng đọc này không được cấp cho tài khoản hiện tại.", 403);
    }

    const supportedImageEngines = new Set(["avatar_iv", "heygen-avatar-6", "heygen-avatar-6-turbo"]);
    if (erpLookDoc && engineType && !supportedImageEngines.has(engineType)) {
      throw new HeyGenApiError(
        "Diện mạo tạo từ ảnh này chưa hỗ trợ chế độ đang chọn. Vui lòng chuyển Mẫu avatar sang chế độ Tiêu chuẩn hoặc Pro rồi thử lại.",
        400,
      );
    }
    const effectiveEngineType = engineType;
    const isAvatar6Engine = effectiveEngineType === "heygen-avatar-6" || effectiveEngineType === "heygen-avatar-6-turbo";
    const resolvedResolution = isAvatar6Engine ? "1080p" : (resolution || "720p");

    const requestBody: Record<string, any> = erpLookDoc
      ? {
        type: "image",
        image: { type: "url", url: String(erpLookDoc.imageUrl) },
        aspect_ratio: aspectRatio || "16:9",
        resolution: resolvedResolution,
      }
      : {
        type: "avatar",
        avatar_id: avatarId,
        aspect_ratio: aspectRatio || "16:9",
        resolution: resolvedResolution,
      };

    if (backgroundAssetId) {
      const backgroundAsset = await CompanyHeyGenAssetModel.findOne({
        companyCode: accessContext.companyCode,
        assetId: backgroundAssetId,
        kind: "scene",
      }).lean();
      if (!backgroundAsset) throw new HeyGenApiError("Khung cảnh không thuộc doanh nghiệp này.", 403);
      requestBody.background = { type: "image", asset_id: backgroundAssetId };
    } else if (avatarBackground === "remove") {
      requestBody.output_format = "webm";
    } else if (avatarBackground === "color" && backgroundColor) {
      requestBody.background = {
        type: "color",
        value: backgroundColor,
      };
    }

    const webhookUrl = getHeyGenWebhookUrl();
    if (webhookUrl) {
      requestBody.callback_url = webhookUrl;
    }

    if (input.enableCaption) {
      requestBody.caption = {
        file_format: "srt",
        style: "default",
      };
    }

    if (useTextToSpeech) {
      const shouldPrependDirectPreset =
        voiceSettings?.engine === "heygen" &&
        voiceSettings?.deliveryMode === "direct" &&
        Boolean(voiceSettings?.deliveryPreset) &&
        voiceSettings.deliveryPreset !== "default" &&
        !/^\[[a-z_ -]+\]/i.test(normalizedInputText);
      requestBody.script = shouldPrependDirectPreset
        ? `[${voiceSettings!.deliveryPreset}] ${normalizedInputText}`
        : normalizedInputText;

      if (normalizedVoiceId) {
        requestBody.voice_id = normalizedVoiceId;
      }
      if (voiceSettings) {
        const nextVoiceSettings: Record<string, any> = {};
        if (typeof voiceSettings.speed === "number" && Number.isFinite(voiceSettings.speed)) {
          nextVoiceSettings.speed = voiceSettings.speed;
        }
        if (typeof voiceSettings.pitch === "number" && Number.isFinite(voiceSettings.pitch) && voiceSettings.pitch !== 0) {
          nextVoiceSettings.pitch = Math.round(voiceSettings.pitch);
        }
        if (typeof voiceSettings.volume === "number" && Number.isFinite(voiceSettings.volume)) {
          nextVoiceSettings.volume = Math.max(0, Math.min(1, Number((voiceSettings.volume / 100).toFixed(2))));
        }
        const similarityLevels = [0.25, 0.5, 0.75, 1.0];
        const similarityRatio =
          typeof voiceSettings.similarity === "number"
            ? similarityLevels[Math.max(0, Math.min(3, Math.round(voiceSettings.similarity)))]
            : undefined;

        if (voiceSettings.engine === "elevenlabs") {
          const stabilityMap = { creative: 0.3, natural: 0.5, robust: 0.9 } as const;
          const mappedStability = voiceSettings.stability ? stabilityMap[voiceSettings.stability] : undefined;
          nextVoiceSettings.engine_settings = {
            engine_type: "elevenlabs",
            ...(voiceSettings.model ? { model: voiceSettings.model } : {}),
            ...(mappedStability !== undefined ? { stability: mappedStability } : {}),
            ...(similarityRatio !== undefined ? { similarity_boost: similarityRatio } : {}),
          };
        } else if (voiceSettings.engine === "heygen") {
          const expressivenessBoost =
            typeof voiceSettings.expressiveness === "number" && Number.isFinite(voiceSettings.expressiveness)
              ? Number(Math.max(0, Math.min(1, voiceSettings.expressiveness)).toFixed(2))
              : voiceSettings.deliveryMode === "direct" && voiceSettings.deliveryPreset
                ? (DELIVERY_PRESET_EXPRESSIVENESS[voiceSettings.deliveryPreset] ?? 0.5)
                : undefined;
          nextVoiceSettings.engine_settings = {
            engine_type: "heygen_voice",
            ...(voiceSettings.model ? { model: voiceSettings.model } : {}),
            ...(expressivenessBoost !== undefined ? { expressiveness_boost: expressivenessBoost } : {}),
          };
        }
        if (Object.keys(nextVoiceSettings).length > 0) {
          requestBody.voice_settings = nextVoiceSettings;
        }
      }
    } else {
      requestBody.audio_url = audioUrl;
    }

    if (title?.trim()) {
      requestBody.title = title.trim();
    }

    if (motionText?.trim()) {
      requestBody.motion_prompt = motionText.trim();
    }

    const motionExpressiveness = expressiveMotion === false ? "less" : "default";

    if (effectiveEngineType === "heygen-avatar-6") {
      requestBody.engine = { type: "heygen-avatar-6", motion_expressiveness: motionExpressiveness };
    } else if (effectiveEngineType === "heygen-avatar-6-turbo") {
      requestBody.engine = { type: "heygen-avatar-6-turbo", motion_expressiveness: motionExpressiveness };
    } else if (effectiveEngineType === "avatar_v") {
      requestBody.engine = { type: "avatar_v" };
    } else if (effectiveEngineType === "avatar_iv") {
      requestBody.engine = { type: "avatar_iv" };
    } else if (effectiveEngineType === "avatar_iii") {
      requestBody.engine = { type: "avatar_iii" };
    }

    const response = await fetchHeyGen(`${HEYGEN_API_BASE}/v3/videos`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": randomUUID(),
        "x-api-key": apiKey,
      },
      body: JSON.stringify(requestBody),
    });

    const data = await parseHeyGenResponse(response, "Không thể tạo video ");
    const videoId = data?.data?.video_id || data?.video_id || data?.id;

    if (!videoId) {
      throw new Error("HeyGen không trả về video_id");
    }

    const record = await upsertVideoRecord(userId, {
      videoId,
      script: useTextToSpeech ? normalizedInputText : (title || "HeyGen audio video"),
      motionText,
      avatarId,
      voiceId: normalizedVoiceId || undefined,
      audioUrl: audioUrl || undefined,
      audioRecordId,
      aspectRatio,
      captionStyle: input.enableCaption ? input.captionStyle : undefined,
      status: data?.data?.status || data?.status || "processing",
      title,
      description,
      cardId,
    });

    return {
      status: "success",
      provider: "heygen",
      videoId,
      jobStatus: data?.data?.status || data?.status || "processing",
      requestedAt: new Date().toISOString(),
      audioUrl: audioUrl || undefined,
      audioRecordId,
      record,
    };
  },

  async getVideoStatus(userId: string, videoId: string, context?: Partial<CreateAvatarVideoInput>) {
    const accessContext = await getHeyGenAccessContext(userId);
    let data: any = null;
    try {
      data = await requestHeyGenJson(`/v3/videos/${encodeURIComponent(videoId)}`, undefined, accessContext.apiKey);
    } catch (err) {
      console.log(`[getVideoStatus] v3 endpoint failed, trying v1/video_status.get for video ${videoId}:`, err);
      try {
        data = await heygenLegacyService.getLegacyStatus(videoId, accessContext.apiKey);
      } catch (v1Err) {
        console.error(`[getVideoStatus] Both v3 and v1 status calls failed:`, v1Err);
        throw err;
      }
    }
    const normalized = normalizeStatusPayload(data);
    console.log("[heygenService.getVideoStatus] Normalized status:", {
      userId,
      videoId,
      jobStatus: normalized.jobStatus,
      hasVideoUrl: Boolean(normalized.videoUrl),
      hasThumbnailUrl: Boolean(normalized.thumbnailUrl),
      error: normalized.error || "",
    });

    let record = await upsertVideoRecord(userId, {
      videoId,
      videoUrl: normalized.videoUrl || undefined,
      captionedVideoUrl: normalized.captionedVideoUrl || undefined,
      subtitleUrl: normalized.subtitleUrl || undefined,
      thumbnailUrl: normalized.thumbnailUrl || undefined,
      script: context?.title || "Video người thật",
      motionText: context?.motionText,
      avatarId: context?.avatarId,
      voiceId: context?.voiceId,
      audioUrl: context?.audioUrl,
      audioRecordId: context?.audioRecordId,
      aspectRatio: context?.aspectRatio,
      captionStyle: context?.captionStyle,
      status: normalized.jobStatus,
      title: context?.title,
      description: context?.description,
      cardId: context?.cardId,
    });

    const recordMeta = (record?.metadata ?? {}) as Record<string, any>;
    const effectiveCaptionStyle = context?.captionStyle || recordMeta.captionStyle;
    const existingBurnedUrl = String(recordMeta.burnedCaptionedVideoUrl || "").trim();
    let finalVideoUrl = existingBurnedUrl || normalized.videoUrl;
    const statusLower = String(normalized.jobStatus || "").toLowerCase();
    const isCompleted = statusLower === "completed" || statusLower === "success";

    if (
      isCompleted
      && !existingBurnedUrl
      && effectiveCaptionStyle
      && normalized.subtitleUrl
      && normalized.videoUrl
    ) {
      const burnedUrl = await burnHeyGenCaptionVideo({
        videoId,
        sourceVideoUrl: normalized.videoUrl,
        subtitleUrl: normalized.subtitleUrl,
        captionStyle: effectiveCaptionStyle,
        aspectRatio: context?.aspectRatio || recordMeta.aspectRatio,
      });
      if (burnedUrl) {
        finalVideoUrl = burnedUrl;
        record = await upsertVideoRecord(userId, {
          videoId,
          script: record?.prompt || context?.title || "Video người thật",
          videoUrl: burnedUrl,
          captionedVideoUrl: burnedUrl,
          burnedCaptionedVideoUrl: burnedUrl,
          subtitleUrl: normalized.subtitleUrl || undefined,
          thumbnailUrl: normalized.thumbnailUrl || undefined,
          status: normalized.jobStatus,
        });
      }
    }

    return {
      status: "success",
      videoId,
      jobStatus: normalized.jobStatus,
      videoUrl: finalVideoUrl,
      thumbnailUrl: normalized.thumbnailUrl,
      error: normalized.error,
      record,
      raw: data,
    };
  },

  async getDownloadableVideoUrl(userId: string, videoId: string) {
    const filters: any[] = [{ "metadata.heygenVideoId": videoId }];
    if (mongoose.Types.ObjectId.isValid(videoId)) {
      filters.push({ _id: videoId });
    }
    const record = await AIMediaModel.findOne({
      userId,
      mediaType: "video",
      $or: filters,
    }).lean();

    if (!record) {
      throw new Error("Không tìm thấy video cần tải xuống.");
    }

    let resolvedUrl = String(record.url || record.metadata?.captionedVideoUrl || "").trim();
    const heygenVideoId = String(record.metadata?.heygenVideoId || "").trim();
    const lastUpdated = (record as any).updatedAt || record.createdAt;

    if (
      heygenVideoId &&
      (!resolvedUrl || resolvedUrl.startsWith("pending://") || isHeyGenSignedUrlExpired(resolvedUrl, lastUpdated))
    ) {
      try {
        const refreshed = await this.getVideoStatus(userId, heygenVideoId);
        if (refreshed?.videoUrl) {
          resolvedUrl = String(refreshed.videoUrl).trim();
        }
      } catch (err) {
        console.error(`[getDownloadableVideoUrl] Refresh failed for ${heygenVideoId}:`, err);
      }
    }

    if (!resolvedUrl || resolvedUrl.startsWith("pending://")) {
      throw new Error("Video chưa sẵn sàng để tải xuống.");
    }

    const baseTitle = String(record.metadata?.title || record.prompt || "heygen-video")
      .trim()
      .slice(0, 60)
      .replace(/[\\/:*?"<>|]/g, "")
      .trim();
    const fileName = `${baseTitle || "heygen-video"}.mp4`;
    return { url: resolvedUrl, fileName };
  },

  async getVideoHistory(userId: string) {
    const localRecords = await AIMediaModel.find({
      userId,
      mediaType: "video",
      $or: [
        { "metadata.provider": "heygen" },
        { "metadata.heygenVideoId": { $exists: true, $ne: "" } },
      ],
    })
      .sort({ createdAt: -1 })
      .lean();

    const activeRecords = localRecords.filter((r) =>
      r.metadata?.status && ACTIVE_VIDEO_STATUSES.has(String(r.metadata.status).toLowerCase())
    );

    const expiredCompletedRecords = localRecords.filter((r) => {
      const videoId = String(r.metadata?.heygenVideoId || "").trim();
      if (!videoId) return false;
      const status = String(r.metadata?.status || "").toLowerCase();
      if (ACTIVE_VIDEO_STATUSES.has(status) || status === "failed" || status === "error") {
        return false;
      }
      const lastUpdated = (r as any).updatedAt || r.createdAt;
      const thumbUrl = String(r.metadata?.thumbnailUrl || "").trim();
      const videoUrl = String(r.url || "").trim();
      return (
        !thumbUrl ||
        isHeyGenSignedUrlExpired(thumbUrl, lastUpdated) ||
        isHeyGenSignedUrlExpired(videoUrl, lastUpdated)
      );
    });

    const recordsToRefresh = [...activeRecords, ...expiredCompletedRecords.slice(0, 30)];

    if (recordsToRefresh.length > 0) {
      try {
        const accessContext = await getHeyGenAccessContext(userId);
        const apiKey = accessContext.apiKey;
        if (apiKey) {
          const BATCH_SIZE = 5;
          for (let i = 0; i < recordsToRefresh.length; i += BATCH_SIZE) {
            const batch = recordsToRefresh.slice(i, i + BATCH_SIZE);
            await Promise.allSettled(
              batch.map(async (record) => {
                try {
                  const videoId = record.metadata?.heygenVideoId;
                  if (!videoId) return;
                  let data: any = null;
                  try {
                    data = await requestHeyGenJson(`/v3/videos/${encodeURIComponent(videoId)}`, undefined, apiKey);
                  } catch (v3Err) {
                    try {
                      data = await heygenLegacyService.getLegacyStatus(videoId, apiKey);
                    } catch (v1Err) {
                      console.error(`[getVideoHistory] Status fetch failed for video ${videoId}:`, v1Err);
                      throw v3Err;
                    }
                  }
                  const normalized = normalizeStatusPayload(data);
                  await upsertVideoRecord(userId, {
                    videoId,
                    videoUrl: normalized.videoUrl || undefined,
                    captionedVideoUrl: normalized.captionedVideoUrl || undefined,
                    subtitleUrl: normalized.subtitleUrl || undefined,
                    thumbnailUrl: normalized.thumbnailUrl || undefined,
                    script: record.prompt || "Video người thật",
                    status: normalized.jobStatus || record.metadata?.status,
                    aspectRatio: record.metadata?.aspectRatio,
                    title: record.metadata?.title,
                    description: record.metadata?.description,
                  });
                } catch (e) {
                  console.error(`[getVideoHistory] Error polling live status for video ${record._id}:`, e);
                }
              })
            );
          }

          // Refetch updated list from DB
          const updatedRecords = await AIMediaModel.find({
            userId,
            mediaType: "video",
            $or: [
              { "metadata.provider": "heygen" },
              { "metadata.heygenVideoId": { $exists: true, $ne: "" } },
            ],
          })
            .sort({ createdAt: -1 })
            .lean();
          return updatedRecords.map((record) => normalizeHeyGenVideo(null, record));
        }
      } catch (error) {
        console.error("[getVideoHistory] Live sync error:", error);
      }
    }

    return localRecords.map((record) => normalizeHeyGenVideo(null, record));
  },

  async processWebhook(payload: HeyGenWebhookPayload) {
    const normalized = normalizeWebhookPayload(payload);
    console.log("[heygenService.processWebhook] Normalized payload:", {
      videoId: normalized.videoId,
      eventType: normalized.eventType,
      jobStatus: normalized.jobStatus,
      hasVideoUrl: Boolean(normalized.videoUrl),
      hasCaptionedVideoUrl: Boolean(normalized.captionedVideoUrl),
      hasThumbnailUrl: Boolean(normalized.thumbnailUrl),
      error: normalized.error || "",
    });

    if (!normalized.videoId) {
      throw new HeyGenApiError("Webhook HeyGen không có video_id.", 400, payload);
    }

    let resolvedNormalized = normalized;
    const normalizedStatus = String(normalized.jobStatus || "").toLowerCase();
    const needsStatusRefetch =
      (normalizedStatus === "completed" || normalizedStatus === "success") &&
      !String(normalized.videoUrl || "").trim();

    if (needsStatusRefetch) {
      try {
        const recordForLookup = await AIMediaModel.findOne({
          mediaType: "video",
          "metadata.heygenVideoId": normalized.videoId,
        }).lean();

        const userId = String(recordForLookup?.userId || "").trim();
        if (userId) {
          const accessContext = await getHeyGenAccessContext(userId);
          let data: any = null;
          try {
            data = await requestHeyGenJson(`/v3/videos/${encodeURIComponent(normalized.videoId)}`, undefined, accessContext.apiKey);
          } catch {
            data = await heygenLegacyService.getLegacyStatus(
              normalized.videoId,
              accessContext.apiKey
            );
          }
          const statusNormalized = normalizeStatusPayload(data);
          resolvedNormalized = {
            ...normalized,
            jobStatus: statusNormalized.jobStatus || normalized.jobStatus,
            videoUrl: statusNormalized.videoUrl || normalized.videoUrl,
            captionedVideoUrl: statusNormalized.captionedVideoUrl || normalized.captionedVideoUrl,
            subtitleUrl: statusNormalized.subtitleUrl || normalized.subtitleUrl,
            thumbnailUrl: statusNormalized.thumbnailUrl || normalized.thumbnailUrl,
            error: statusNormalized.error || normalized.error,
          };
        }
      } catch (error) {
        console.error("[heygenService.processWebhook] Fallback status refetch failed:", error);
      }
    }

    const records = await AIMediaModel.find({
      mediaType: "video",
      "metadata.heygenVideoId": resolvedNormalized.videoId,
    });

    if (records.length === 0) {
      return {
        status: "ignored",
        reason: "video_not_found",
        videoId: resolvedNormalized.videoId,
        eventType: resolvedNormalized.eventType,
      };
    }

    const updates = await Promise.all(records.map(async (record) => {
      const webhookMeta: Record<string, any> = {
        status: resolvedNormalized.jobStatus,
        captionedVideoUrl: resolvedNormalized.captionedVideoUrl || record.metadata?.captionedVideoUrl,
        subtitleUrl: resolvedNormalized.subtitleUrl || record.metadata?.subtitleUrl,
        thumbnailUrl: resolvedNormalized.thumbnailUrl || record.metadata?.thumbnailUrl,
        title: resolvedNormalized.title || record.metadata?.title,
        duration: resolvedNormalized.duration || record.metadata?.duration,
        heygenLastWebhookEvent: resolvedNormalized.eventType,
        heygenWebhookUpdatedAt: new Date().toISOString(),
      };
      const updateFields: Record<string, any> = {
        url: resolvedNormalized.videoUrl || record.url || `pending://heygen/${resolvedNormalized.videoId}`,
      };
      for (const [key, value] of Object.entries(webhookMeta)) {
        if (value !== undefined) {
          updateFields[`metadata.${key}`] = value;
        }
      }
      await AIMediaModel.findByIdAndUpdate(record._id, { $set: updateFields });
      if (resolvedNormalized.videoUrl && record.url !== resolvedNormalized.videoUrl && isHeyGenVideoDownloadUrl(resolvedNormalized.videoUrl)) {
        const userId = String(record.userId || "").trim();
        if (userId) {
          await saveUserGeneratedFileUrlToIgenDrive({
            userId,
            sourceKey: `ai-media:${record._id}`,
            sourceModule: "AI Studio",
            name: `AI-Studio-HeyGen-${record._id}.mp4`,
            mimeType: "video/mp4",
            fileUrl: resolvedNormalized.videoUrl,
          });
        }
      }
      if (resolvedNormalized.videoUrl && record.metadata?.activeCardId) {
        await MarketingContentModel.findByIdAndUpdate(record.metadata.activeCardId, {
          $set: {
            videoUrl: resolvedNormalized.videoUrl,
            mediaType: "video",
            videoProvider: "heygen",
          },
        });
      }
      return record.toObject();
    }));

    // Broadcast video status update event to connected socket clients
    broadcastEvent("video_status_updated", {
      videoId: resolvedNormalized.videoId,
      status: resolvedNormalized.jobStatus,
      updates,
    });

    return {
      status: "success",
      videoId: resolvedNormalized.videoId,
      eventType: resolvedNormalized.eventType,
      jobStatus: resolvedNormalized.jobStatus,
      updatedCount: updates.length,
      records: updates,
    };
  },

  async deleteVideoHistory(userId: string, videoId: string) {
    const accessContext = await getHeyGenAccessContext(userId);
    requireApiKey(accessContext.apiKey);

    const localRecord = await AIMediaModel.findOne({
      userId,
      mediaType: "video",
      $or: [
        { "metadata.heygenVideoId": videoId },
        ...(mongoose.Types.ObjectId.isValid(videoId) ? [{ _id: videoId }] : []),
      ],
    }).lean();

    const remoteVideoId = String(localRecord?.metadata?.heygenVideoId || videoId);
    let remoteDeleted = false;

    if (remoteVideoId) {
      try {
        await requestHeyGenJson(`/v3/videos/${encodeURIComponent(remoteVideoId)}`, {
          method: "DELETE",
        }, accessContext.apiKey);
        remoteDeleted = true;
      } catch (error: any) {
        const message = String(error?.message || "");
        const isAlreadyGone = error?.statusCode === 404 || /not found/i.test(message);
        if (!isAlreadyGone) {
          throw error;
        }
      }
    }

    let deletedLocalCount = await deleteLocalVideoRecord(userId, videoId);
    if (remoteVideoId !== videoId) {
      deletedLocalCount += await deleteLocalVideoRecord(userId, remoteVideoId);
    }

    return { status: "success", remoteDeleted, deletedLocalCount };
  },
};
