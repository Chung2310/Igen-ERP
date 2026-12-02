import { getAccessToken } from "../../services/authService";
import type { AssistantImageTier } from "../../shared/assistant-image-generation";

export const studioImageRatios = ["1:1", "16:9", "9:16", "4:3", "3:4", "3:2", "2:3"] as const;

export type StudioImageRequest = {
  prompt: string;
  aspectRatio: (typeof studioImageRatios)[number];
  count: number;
  tier?: AssistantImageTier;
  referenceImage?: string;
};

export type StudioImageResponse = {
  images: { url: string }[];
  model: string;
  aspectRatio: string;
  tier?: AssistantImageTier;
  warning?: string;
};

export type StudioEditMode = "custom" | "erase" | "remove-background" | "change-background" | "enhance";
export type StudioEditRegion = { x: number; y: number; width: number; height: number };
export type StudioImageEditRequest = {
  sourceImage: string;
  prompt: string;
  mode: StudioEditMode;
  region?: StudioEditRegion;
};
export type StudioImageEditResponse = { image: { url: string }; model: string; regionApplied: boolean };

export async function requestStudioImages(input: StudioImageRequest): Promise<StudioImageResponse> {
  const response = await fetch("/api/v1/chatbot/assistant/studio/images", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${getAccessToken() || ""}` },
    body: JSON.stringify(input),
  });
  const payload = await response.json().catch(() => null) as { success?: boolean; data?: StudioImageResponse; message?: string } | null;
  if (!response.ok || !payload?.success || !payload.data) {
    throw new Error(payload?.message || "Không thể tạo ảnh lúc này. Vui lòng thử lại.");
  }
  return payload.data;
}

export async function requestStudioImageEdit(input: StudioImageEditRequest): Promise<StudioImageEditResponse> {
  const response = await fetch("/api/v1/chatbot/assistant/studio/images/edit", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${getAccessToken() || ""}` },
    body: JSON.stringify(input),
  });
  const payload = await response.json().catch(() => null) as { success?: boolean; data?: StudioImageEditResponse; message?: string } | null;
  if (!response.ok || !payload?.success || !payload.data?.image?.url) {
    throw new Error(payload?.message || "Không thể chỉnh sửa ảnh lúc này. Vui lòng thử lại.");
  }
  return payload.data;
}
