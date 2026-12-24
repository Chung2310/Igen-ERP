import { ERP_LLM_MODEL } from "../../shared/llm-model";
import { openrouterChat } from "../service/openrouter.service";
import {
  GEMINI_OMNI_VIDEO_MODEL,
  openrouterFetchVideoContent,
  openrouterPollVideoJob,
  openrouterSubmitVideoGeneration,
  type OpenRouterVideoReference,
} from "../service/openrouter-video-api";
import { AssistantError } from "./policy";
import { STUDIO_IMAGE_SYSTEM_ERROR_MESSAGE, studioImageSystemError } from "./studio-image-errors";
import { billAiCall } from "../modules/marketing-suite/shared/service/ai-subscription.service";
import { AI_PROVIDER_TEMPORARY_ERROR } from "../../src/shared/ai-provider-error";

export const STUDIO_VIDEO_BUSY_MESSAGE = "Hệ thống đang bận, vui lòng thử lại sau.";

export const STUDIO_VIDEO_MODEL_ID = GEMINI_OMNI_VIDEO_MODEL;
export const STUDIO_VIDEO_BACKUP_MODEL_ID = "bytedance/seedance-2.6-flash";
export const STUDIO_VIDEO_MODEL_LABEL = "iGenAI";
export const studioVideoAspectRatios = ["16:9", "9:16"] as const;
export const studioVideoResolutions = ["360p", "720p", "1080p", "4K"] as const;
export const studioVideoMinDuration = 3;
export const studioVideoMaxDuration = 15;
export const maxStudioVideoReferenceImages = 6;
export const maxStudioVideoReferenceVideos = 3;
export const maxStudioVideoReferenceImageBytes = 4 * 1024 * 1024;
export const maxStudioVideoReferenceVideoBytes = 15 * 1024 * 1024;

export type StudioVideoAspectRatio = (typeof studioVideoAspectRatios)[number];
export type StudioVideoResolution = (typeof studioVideoResolutions)[number];

export type StudioVideoSubmitInput = {
  prompt: string;
  modelId?: typeof STUDIO_VIDEO_MODEL_ID | typeof STUDIO_VIDEO_BACKUP_MODEL_ID;
  aspectRatio: StudioVideoAspectRatio;
  resolution: StudioVideoResolution;
  duration: number;
  referenceImages?: string[];
  referenceVideos?: string[];
  firstFrameImage?: string;
};

const videoPromptResponseSchema = {
  type: "object",
  required: ["prompt"],
  properties: { prompt: { type: "string", maxLength: 10000 } },
  additionalProperties: false,
};

const videoPromptSystemPrompt = [
  "Bạn là chuyên viên tối ưu prompt tạo video AI cho mô hình Gemini Omni 1.2 Flash.",
  "Hãy viết lại mô tả của người dùng thành một kịch bản cảnh quay chi tiết, rõ ràng và giàu tính điện ảnh: nêu rõ chủ thể, hành động, chuyển động máy quay (cận cảnh, toàn cảnh, lia máy, zoom chậm), bối cảnh, ánh sáng, biểu cảm và âm thanh/giọng nói phù hợp.",
  "Giữ nguyên tuyệt đối các thẻ tham chiếu mà người dùng đã gắn như @Ảnh 1, @Ảnh 2, @Video 1... cùng đúng vai trò của chúng. Không tự bịa tên thương hiệu hoặc nội dung chữ mới. Nếu người dùng ghi 'Không hiển thị text trong video' thì giữ nguyên yêu cầu đó.",
  "Viết cùng ngôn ngữ với yêu cầu của người dùng. Trả về JSON đúng schema, không kèm giải thích.",
].join("\n\n");

function translateStudioVideoFailureReason(rawMessage: string): string | null {
  const detail = rawMessage.toLowerCase();
  if (/storage is off|storage.{0,40}(disabled|off)|zero.data.retention|\bzdr\b/.test(detail)) {
    return "Nhà cung cấp đang tắt lưu trữ tạm thời cần thiết để tạo video. Hãy bật Storage trong Google AI Studio tại mục Logs hoặc nhờ quản trị viên bật, rồi thử lại.";
  }
  if (/celebrity|public figure|likeness|famous|impersonat/.test(detail)) {
    return "Hình ảnh tham chiếu có vẻ là người nổi tiếng hoặc nhân vật bị hạn chế bản quyền hình ảnh nên AI không thể tạo video. Vui lòng chọn ảnh khác.";
  }
  if (/violen|gore|blood|weapon|gun|kill|harm|danger|self[- ]?harm/.test(detail)) {
    return "Mô tả hoặc hình ảnh có yếu tố bạo lực/nguy hiểm nên AI không thể tạo video. Vui lòng điều chỉnh lại nội dung.";
  }
  if (/sexual|nsfw|nude|nudity|porn|explicit|adult/.test(detail)) {
    return "Mô tả hoặc hình ảnh có yếu tố nhạy cảm (18+) nên AI không thể tạo video. Vui lòng chọn nội dung phù hợp hơn.";
  }
  if (/child|minor|underage/.test(detail)) {
    return "AI không hỗ trợ tạo video từ hình ảnh hoặc nội dung liên quan đến trẻ em. Vui lòng chọn ảnh hoặc mô tả khác.";
  }
  if (/copyright|trademark|intellectual property|recitation/.test(detail)) {
    return "Mô tả hoặc hình ảnh có chứa nội dung bản quyền/thương hiệu bị hạn chế. Vui lòng thay đổi ảnh hoặc mô tả.";
  }
  if (/safety|policy|blocked|prohibited|moderation|filtered|inappropriate|person|face/.test(detail)) {
    return "Hình ảnh hoặc mô tả không vượt qua kiểm duyệt an toàn (có thể do người nổi tiếng, bạo lực, nội dung nhạy cảm hoặc bản quyền). Vui lòng thử ảnh hoặc mô tả khác.";
  }
  if (/unable to process input|decode|unsupported.*(image|video|format)|invalid.*(image|video|media)/.test(detail)) {
    return "Không thể xử lý ảnh hoặc video tham chiếu đã tải lên. Vui lòng thử tệp PNG/JPG/WebP hoặc MP4 khác.";
  }
  return null;
}

function mapStudioVideoUpstreamError(error: unknown, scope: string): AssistantError {
  console.error(`[assistant studio video:${scope}]`, error);
  const status = (error as { status?: number } | null)?.status;
  const rawMessage = error instanceof Error ? error.message : "";
  const translated = translateStudioVideoFailureReason(rawMessage);
  if (translated) {
    return new AssistantError(translated, 400);
  }
  if (status === 402) {
    return new AssistantError(AI_PROVIDER_TEMPORARY_ERROR, 503);
  }
  if (status === 400 || status === 422) {
    return new AssistantError(
      "Yêu cầu tạo video chưa hợp lệ. Vui lòng kiểm tra lại mô tả, thời lượng hoặc tệp tham chiếu rồi thử lại.",
      400,
    );
  }
  return new AssistantError(STUDIO_VIDEO_BUSY_MESSAGE, status === 429 ? 429 : 502);
}

function requireOpenRouterKey(): string {
  const apiKey = process.env.OPENROUTER_API_KEY?.trim();
  if (!apiKey) {
    throw new AssistantError(STUDIO_VIDEO_BUSY_MESSAGE, 503);
  }
  return apiKey;
}

function validateDataUrl(
  value: string,
  pattern: RegExp,
  maxBytes: number,
  errorMessage: string,
): void {
  const match = pattern.exec(value);
  if (!match || Buffer.byteLength(match[2], "base64") > maxBytes) {
    throw new AssistantError(errorMessage, 400);
  }
}

export async function optimizeStudioVideoPrompt(prompt: string): Promise<{ prompt: string }> {
  requireOpenRouterKey();
  const trimmed = prompt.trim();
  if (trimmed.length < 3) {
    throw new AssistantError("Vui lòng nhập mô tả video trước khi tối ưu.", 400);
  }
  try {
    const response = await openrouterChat({
      model: ERP_LLM_MODEL,
      fallbackModel: ERP_LLM_MODEL,
      temperature: 0.35,
      maxRetries: 2,
      jsonMode: true,
      responseSchema: videoPromptResponseSchema,
      messages: [
        { role: "system", content: videoPromptSystemPrompt },
        { role: "user", content: trimmed.slice(0, 10000) },
      ],
    });
    let enhanced = "";
    try {
      const parsed = JSON.parse(response.text) as { prompt?: unknown };
      if (typeof parsed.prompt === "string") enhanced = parsed.prompt.trim();
    } catch { /* Handled below */ }
    if (!enhanced || enhanced.length > 10000) {
      throw new Error("Invalid optimized video prompt");
    }
    return { prompt: enhanced };
  } catch (error) {
    if (error instanceof AssistantError) throw error;
    throw studioImageSystemError(error);
  }
}

export async function submitStudioVideoGeneration(input: StudioVideoSubmitInput) {
  const apiKey = requireOpenRouterKey();
  const prompt = input.prompt.trim();
  if (prompt.length < 3 || prompt.length > 10000) {
    throw new AssistantError("Mô tả video cần từ 3 đến 10.000 ký tự.", 400);
  }
  if (!Number.isInteger(input.duration) || input.duration < studioVideoMinDuration || input.duration > studioVideoMaxDuration) {
    throw new AssistantError(`Thời lượng video phải từ ${studioVideoMinDuration} đến ${studioVideoMaxDuration} giây.`, 400);
  }

  const referenceImages = input.referenceImages ?? [];
  const referenceVideos = input.referenceVideos ?? [];

  if (input.firstFrameImage) {
    validateDataUrl(
      input.firstFrameImage,
      /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/,
      maxStudioVideoReferenceImageBytes,
      "Ảnh khung hình cuối phải là PNG, JPG hoặc WebP và không quá 4 MB.",
    );
    if (referenceImages.length || referenceVideos.length) {
      throw new AssistantError("Không thể dùng đồng thời khung hình đầu và tệp tham chiếu.", 400);
    }
  }

  if (referenceImages.length > maxStudioVideoReferenceImages) {
    throw new AssistantError(`Chỉ hỗ trợ tối đa ${maxStudioVideoReferenceImages} ảnh tham chiếu.`, 400);
  }
  const maxVideosForDuration = input.duration > 10 ? 1 : maxStudioVideoReferenceVideos;
  if (referenceVideos.length > maxVideosForDuration) {
    throw new AssistantError(
      input.duration > 10
        ? "Video dài 11–15 giây chỉ hỗ trợ tối đa 1 video tham chiếu."
        : `Chỉ hỗ trợ tối đa ${maxStudioVideoReferenceVideos} video tham chiếu.`,
      400,
    );
  }

  const inputReferences: OpenRouterVideoReference[] = [];
  for (const image of referenceImages) {
    validateDataUrl(
      image,
      /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/,
      maxStudioVideoReferenceImageBytes,
      "Ảnh tham chiếu phải là PNG, JPG hoặc WebP và không quá 4 MB.",
    );
    inputReferences.push({ type: "image_url", image_url: { url: image } });
  }
  for (const video of referenceVideos) {
    validateDataUrl(
      video,
      /^data:video\/(mp4|webm|quicktime);base64,([A-Za-z0-9+/]+={0,2})$/,
      maxStudioVideoReferenceVideoBytes,
      "Video tham chiếu phải là MP4, WebM hoặc MOV và không quá 15 MB.",
    );
    inputReferences.push({ type: "video_url", video_url: { url: video } });
  }

  try {
    const modelId = input.modelId ?? STUDIO_VIDEO_MODEL_ID;
    const job = await billAiCall("video", modelId, () => openrouterSubmitVideoGeneration(apiKey, {
      model: modelId,
      prompt,
      aspectRatio: input.aspectRatio,
      resolution: input.resolution,
      duration: input.duration,
      generateAudio: true,
      inputReferences: inputReferences.length ? inputReferences : undefined,
      firstFrameImage: input.firstFrameImage,
    }), { durationSeconds: input.duration, resolution: input.resolution });
    return {
      jobId: job.id,
      status: job.status,
      model: STUDIO_VIDEO_MODEL_LABEL,
      modelId: job.modelUsed ?? input.modelId ?? STUDIO_VIDEO_MODEL_ID,
      aspectRatio: input.aspectRatio,
      resolution: job.resolutionUsed ?? input.resolution,
      duration: job.durationUsed ?? input.duration,
    };
  } catch (error) {
    if (error instanceof AssistantError) throw error;
    throw mapStudioVideoUpstreamError(error, "submit");
  }
}

export async function getStudioVideoJobStatus(jobId: string) {
  const apiKey = requireOpenRouterKey();
  try {
    const result = await openrouterPollVideoJob(apiKey, jobId);
    return {
      jobId: result.id,
      status: result.status,
      contentPath: result.status === "completed"
        ? `/api/v1/chatbot/assistant/studio/videos/${encodeURIComponent(result.id)}/content`
        : undefined,
      error: result.error
        ? (translateStudioVideoFailureReason(result.error) ?? STUDIO_VIDEO_BUSY_MESSAGE)
        : result.status === "failed" ? STUDIO_VIDEO_BUSY_MESSAGE : undefined,
    };
  } catch (error) {
    if (error instanceof AssistantError) throw error;
    throw mapStudioVideoUpstreamError(error, "poll");
  }
}

export async function fetchStudioVideoBinary(jobId: string, index = 0) {
  const apiKey = requireOpenRouterKey();
  try {
    return await openrouterFetchVideoContent(apiKey, jobId, index);
  } catch (error) {
    if (error instanceof AssistantError) throw error;
    throw mapStudioVideoUpstreamError(error, "content");
  }
}
