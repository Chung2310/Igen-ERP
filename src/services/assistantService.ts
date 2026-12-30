import type { AssistantSettings, AssistantReply, AssistantWorkflow, AssistantWorkflowUpdate, AssistantFormSubmission, AssistantQuotationAcceptanceLinesInput, AssistantTableAttachment, AssistantTrainingContentForm } from "../shared/assistant-workflow";
import { ngocHuyenVoice, assistantSpeechVoiceProfiles, registerDynamicSpeechVoices, type AssistantSpeechVoice, type AssistantSpeechVoiceOption } from "../shared/assistant-speech-voices";
import type { AssistantSpeechControls } from "../shared/assistant-speech";
import type { AssistantChatAttachmentReference, AssistantChatMessage, AssistantGeneratedFile } from "../shared/assistant-document";
import type { AssistantChartHistoryItem, AssistantChartResult, AssistantChartType } from "../shared/assistant-chart";
import type { AssistantSlideDeck, AssistantSlideDeckUpdate, AssistantSlideHistoryItem, AssistantSlideStyle } from "../shared/assistant-slide";
import type { AssistantMindmapLocale, AssistantMindmapResult, AssistantMindmapSourceType, AssistantMindmapWriteMode } from "../shared/assistant-mindmap";
import type { AssistantPromptTemplate } from "../components/common/assistant-prompt-library-data";
import type { AssistantProject, AssistantProjectFile } from "../components/common/assistant-project-data";
import { AI_PROVIDER_TEMPORARY_ERROR, isAiProviderBillingError } from "../shared/ai-provider-error";
import { runGlobalUploadTask } from "../utils/globalUploadBridge";
export interface AssistantTurnInput { regenerate?: import("../shared/assistant-regeneration").AssistantRegenerationTarget; conversationId: string; requestId: string; previewId?: string; projectId?: string; moduleContext?: "quotation"; assistantScope?: "quotation"; mode?: "work" | "qa"; chatModel?: AssistantSettings["chatModel"]; research?: boolean; deepResearch?: boolean; legalMode?: boolean; text?: string; attachment?: AssistantTableAttachment; file?: File; files?: File[]; attachmentRefs?: AssistantChatAttachmentReference[]; quotationProducts?: import("../shared/assistant-workflow").QuotationProductInput[]; referenceSelections?: Record<string, string[]>; skipReferenceKeys?: string[]; formValues?: AssistantFormSubmission; workflowSelection?: { id: string; value: string }; trainingContent?: AssistantTrainingContentForm; quotationRevision?: import("../shared/assistant-workflow").QuotationRevision; estimateRevision?: import("../shared/assistant-workflow").EstimateRevision; acceptanceLines?: AssistantQuotationAcceptanceLinesInput; decision?: { id: string; confirmed: boolean; password?: string }; }
export interface AssistantConversationSummary { conversationId: string; mode?: "work" | "qa"; title: string; preview: string; messageCount: number; updatedAt: string; }
export interface AssistantConversationCursor { before: string; beforeId: string; }
export interface AssistantConversationPage { items: AssistantConversationSummary[]; nextCursor: AssistantConversationCursor | null; }
export interface AssistantAnswerFeedback { rating: number; comment: string; submittedAt: string; }
export interface AssistantMemory { id: string; content: string; source?: "explicit" | "manual" | "automatic"; createdAt: string; updatedAt: string; lastUsedAt?: string | null; }
export interface AssistantSessionMemory { summary: string; summaryMessageCount: number; version: number; messageCount: number; busy?: boolean; updatedAt?: string | null; }
export interface AssistantStudioTranscript { id: string; fileName: string; text: string; createdAt: string; }
export interface AssistantStudioMindmapRequest { sourceType: AssistantMindmapSourceType; prompt: string; locale: AssistantMindmapLocale; writeMode: AssistantMindmapWriteMode; file?: File; }
export class AssistantServiceError extends Error {
  constructor(message: string, public readonly status: number) { super(message); this.name = "AssistantServiceError"; }
}
function assistantErrorMessage(value: unknown, fallback: string): string {
  const message = typeof value === "string" ? value : "";
  return isAiProviderBillingError(message) ? AI_PROVIDER_TEMPORARY_ERROR : message || fallback;
}
async function request<T>(path: string, init: RequestInit = {}, branchId?: string, deviceId?: string): Promise<T> {
  const token = localStorage.getItem("accessToken");
  const response = await fetch(`/api/v1/chatbot/assistant${path}`, { ...init, headers: { ...(init.body instanceof FormData ? {} : { "Content-Type": "application/json" }), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(branchId ? { "x-branch-id": branchId } : {}), ...(deviceId ? { "x-device-id": deviceId } : {}), ...init.headers } });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || !result.success) throw new AssistantServiceError(assistantErrorMessage(result.message, "Không thể kết nối trợ lý AI."), response.status);
  return result.data;
}
export const assistantService = {
  legalProgress: async (requestId: string, signal: AbortSignal, branchId?: string) => {
    const turn = await request<AssistantReply>("/turns/" + encodeURIComponent(requestId) + "/status", { signal, cache: "no-store" }, branchId);
    return turn.status === "processing" ? turn.legalStage : undefined;
  },
  saveStudioGeneratedFile: async (file: Blob, fileName: string) => {
    const form = new FormData();
    form.append("file", file, fileName);
    form.append("sourceKey", globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`);
    return request<{ id: string }>("/studio/files", { method: "POST", body: form });
  },
  projects: (branchId?: string) => request<AssistantProject[]>("/projects", {}, branchId),
  saveProjects: (projects: AssistantProject[], branchId?: string) => request<AssistantProject[]>("/projects", { method: "PUT", body: JSON.stringify({ projects }) }, branchId),
  uploadProjectFile: (projectId: string, file: File, branchId?: string) =>
    runGlobalUploadTask(file, (targetFile, signal) => {
      const form = new FormData();
      form.append("file", targetFile);
      return request<AssistantProjectFile>(`/projects/${encodeURIComponent(projectId)}/files`, { method: "POST", body: form, signal }, branchId);
    }),
  downloadProjectFile: async (projectId: string, fileId: string, branchId?: string) => {
    const token = localStorage.getItem("accessToken");
    const response = await fetch(`/api/v1/chatbot/assistant/projects/${encodeURIComponent(projectId)}/files/${encodeURIComponent(fileId)}`, {
      headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(branchId ? { "x-branch-id": branchId } : {}) },
    });
    if (!response.ok) {
      const result = await response.json().catch(() => ({}));
      throw new AssistantServiceError(assistantErrorMessage(result.message, "Không thể tải tệp dự án."), response.status);
    }
    return response.blob();
  },
  promptTemplates: (signal?: AbortSignal) => request<{ templates: AssistantPromptTemplate[]; favoriteIds: string[] }>("/prompt-templates", { signal }),
  createPromptTemplate: (data: Omit<AssistantPromptTemplate, "id" | "owner">) => request<AssistantPromptTemplate>("/prompt-templates", { method: "POST", body: JSON.stringify(data) }),
  setPromptTemplateFavorite: (id: string, favorite: boolean) => request<{ favorite: boolean }>(`/prompt-templates/${encodeURIComponent(id)}/favorite`, { method: "PATCH", body: JSON.stringify({ favorite }) }),
  createStudioSlideDeck: async (data: { prompt: string; pageCount: number; style: AssistantSlideStyle; file?: File }, signal?: AbortSignal): Promise<AssistantSlideDeck> => {
    if (!data.file) return request<AssistantSlideDeck>("/studio/slides", { method: "POST", body: JSON.stringify({ prompt: data.prompt, pageCount: data.pageCount, style: data.style }), signal });
    const form = new FormData();
    form.append("prompt", data.prompt);
    form.append("pageCount", String(data.pageCount));
    form.append("style", data.style);
    form.append("document", data.file);
    const token = localStorage.getItem("accessToken");
    const response = await fetch("/api/v1/chatbot/assistant/studio/slides", {
      method: "POST",
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body: form,
      signal,
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result.success) throw new Error(assistantErrorMessage(result.message, "Không thể tạo slide lúc này."));
    return result.data as AssistantSlideDeck;
  },
  studioSlideDecks: () => request<AssistantSlideHistoryItem[]>("/studio/slides"),
  studioSlideDeck: (id: string) => request<AssistantSlideDeck>(`/studio/slides/${encodeURIComponent(id)}`),
  updateStudioSlideDeck: (id: string, data: AssistantSlideDeckUpdate) => request<AssistantSlideDeck>(`/studio/slides/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(data) }),
  createStudioMindmap: async (data: AssistantStudioMindmapRequest): Promise<AssistantMindmapResult> => {
    const form = new FormData();
    form.append("sourceType", data.sourceType);
    form.append("prompt", data.prompt);
    form.append("locale", data.locale);
    form.append("writeMode", data.writeMode);
    if (data.file) form.append("document", data.file);
    const token = localStorage.getItem("accessToken");
    const response = await fetch("/api/v1/chatbot/assistant/studio/mindmaps", {
      method: "POST",
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body: form,
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result.success) throw new Error(assistantErrorMessage(result.message, "Không thể tạo mindmap lúc này."));
    return result.data as AssistantMindmapResult;
  },
  studioTranscripts: () => request<AssistantStudioTranscript[]>("/studio/transcriptions"),
  studioCharts: () => request<AssistantChartHistoryItem[]>("/studio/charts"),
  studioChart: (id: string) => request<AssistantChartResult>(`/studio/charts/${encodeURIComponent(id)}`),
  createStudioChart: async (file: File, prompt: string, chartType: AssistantChartType): Promise<AssistantChartResult> => {
    const form = new FormData();
    form.append("file", file);
    form.append("prompt", prompt);
    form.append("chartType", chartType);
    const token = localStorage.getItem("accessToken");
    const response = await fetch("/api/v1/chatbot/assistant/studio/charts", {
      method: "POST",
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body: form,
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result.success) throw new Error(assistantErrorMessage(result.message, "Không thể tạo biểu đồ từ tệp dữ liệu."));
    return result.data as AssistantChartResult;
  },
  editStudioChart: async (id: string, data: { request: string; title?: string; chartType?: AssistantChartType; palette?: string[]; highlightColor?: string | null }): Promise<AssistantChartResult> =>
    request<AssistantChartResult>(`/studio/charts/${encodeURIComponent(id)}/edit`, { method: "POST", body: JSON.stringify(data) }),
  deleteStudioChart: (id: string) => request<{ deleted: boolean }>(`/studio/charts/${encodeURIComponent(id)}`, { method: "DELETE" }),
  extractSpeechDocument: async (file: File): Promise<{ fileName: string; text: string }> => {
    const form = new FormData();
    form.append("document", file);
    const token = localStorage.getItem("accessToken");
    const response = await fetch("/api/v1/chatbot/assistant/speech/document", {
      method: "POST",
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body: form,
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result.success) throw new Error(assistantErrorMessage(result.message, "Không thể đọc tệp tài liệu."));
    return result.data as { fileName: string; text: string };
  },
  transcribeStudioAudio: async (file: File, purpose?: "meeting"): Promise<AssistantStudioTranscript> => {
    const form = new FormData();
    if (purpose) form.append("purpose", purpose);
    form.append("audio", file);
    const token = localStorage.getItem("accessToken");
    const response = await fetch("/api/v1/chatbot/assistant/studio/transcriptions", {
      method: "POST",
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body: form,
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result.success) {
      throw new Error(
        response.status >= 500 || response.status === 429
          ? "Hệ thống đang quá tải, vui lòng thử lại sau."
          : assistantErrorMessage(result.message, "Không thể chuyển giọng nói thành văn bản."),
      );
    }
    const initial = result.data as AssistantStudioTranscript & { status?: "processing" | "completed" | "failed"; error?: string };
    if (initial.status !== "processing" || !initial.id) return initial;

    for (let attempt = 0; attempt < 200; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 3000));
      const latestToken = localStorage.getItem("accessToken") || token;
      const pollRes = await fetch(`/api/v1/chatbot/assistant/studio/transcriptions/${encodeURIComponent(initial.id)}`, {
        headers: latestToken ? { Authorization: `Bearer ${latestToken}` } : {},
      }).catch(() => null);
      if (!pollRes || !pollRes.ok) continue;
      const pollJson = await pollRes.json().catch(() => ({}));
      const item = pollJson?.data as (AssistantStudioTranscript & { status?: "processing" | "completed" | "failed"; error?: string }) | undefined;
      if (!item) continue;
      if (item.status === "completed" || (!item.status && item.text)) return item;
      if (item.status === "failed") {
        throw new Error(item.error || "Hệ thống đang quá tải, vui lòng thử lại sau.");
      }
    }
    throw new Error("Hệ thống đang quá tải, vui lòng thử lại sau.");
  },
  settings: (signal?: AbortSignal) => request<AssistantSettings>("/settings", { signal }),
  saveSettings: (data: AssistantSettings) => request<AssistantSettings>("/settings", { method: "PATCH", body: JSON.stringify(data) }),
  memories: (signal?: AbortSignal) => request<AssistantMemory[]>("/memory", { signal }),
  createMemory: (content: string) => request<{ item: AssistantMemory; created: boolean }>("/memory", { method: "POST", body: JSON.stringify({ content }) }),
  updateMemory: (id: string, content: string) => request<AssistantMemory>(`/memory/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({ content }) }),
  deleteMemory: (id: string) => request<{ deleted: boolean }>(`/memory/${encodeURIComponent(id)}`, { method: "DELETE" }),
  workflows: (signal?: AbortSignal) => request<AssistantWorkflow[]>("/workflows", { signal }),
  interpretWorkflow: (id: string, data: { version: number; text: string }, signal?: AbortSignal) => request<AssistantWorkflow>(`/workflows/${encodeURIComponent(id)}/interpret`, { method: "POST", body: JSON.stringify(data), signal }),
  saveWorkflow: (id: string, data: AssistantWorkflowUpdate) => request<AssistantWorkflow>(`/workflows/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(data) }),
  resetWorkflow: (id: string, version: number) => request<AssistantWorkflow>(`/workflows/${encodeURIComponent(id)}/reset`, { method: "POST", body: JSON.stringify({ version }) }),
  conversations: (cursor?: AssistantConversationCursor, signal?: AbortSignal, branchId?: string, search?: string) => {
    const query = new URLSearchParams({ limit: "30", ...(cursor || {}), ...(search?.trim() ? { search: search.trim() } : {}) });
    return request<AssistantConversationPage>(`/conversations?${query.toString()}`, { signal }, branchId);
  },
  sessionMemory: (id: string, signal?: AbortSignal, branchId?: string) => request<AssistantSessionMemory>(`/conversations/${encodeURIComponent(id)}/memory`, { signal }, branchId),
  saveSessionMemory: (id: string, summary: string, version: number, branchId?: string) => request<AssistantSessionMemory>(`/conversations/${encodeURIComponent(id)}/memory`, { method: "PATCH", body: JSON.stringify({ summary, version }) }, branchId),
  clearSessionMemory: (id: string, branchId?: string) => request<AssistantSessionMemory>(`/conversations/${encodeURIComponent(id)}/memory`, { method: "DELETE" }, branchId),
  submitAnswerFeedback: (id: string, answerAt: string, rating: number, comment: string, branchId?: string) => request<AssistantAnswerFeedback>(`/conversations/${encodeURIComponent(id)}/feedback`, { method: "POST", body: JSON.stringify({ answerAt, rating, comment }) }, branchId),
  deleteConversation: (id: string, branchId?: string) => request<{ deleted: boolean }>(`/conversations/${encodeURIComponent(id)}`, { method: "DELETE" }, branchId),
  state: (id: string, signal?: AbortSignal, branchId?: string) => request<{ messages: AssistantChatMessage[]; lastReply: AssistantReply | null; busy: boolean; mode?: "work" | "qa"; requestId?: string }>(`/conversations/${encodeURIComponent(id)}`, { signal }, branchId),
  turn: (data: AssistantTurnInput, signal?: AbortSignal, branchId?: string, deviceId?: string) => {
    if (!data.file && !data.files?.length) return request<AssistantReply>("/turns", { method: "POST", body: JSON.stringify(data), signal }, branchId, deviceId);
    const { file, files, ...payload } = data;
    const form = new FormData();
    form.append("payload", JSON.stringify(payload));
    if (file) form.append("file", file);
    if (files?.length === 1) form.append("file", files[0]);
    if (files && files.length > 1) for (const image of files) form.append("images", image);
    return request<AssistantReply>(files && files.length > 1 ? "/turns/images" : "/turns", { method: "POST", body: form, signal }, branchId, deviceId);
  },
  turnStatus: async (requestId: string, signal?: AbortSignal, branchId?: string): Promise<AssistantReply | null> => {
    try {
      const job = await request<{ result?: AssistantReply | null }>(`/jobs/${encodeURIComponent(requestId)}`, { signal, cache: "no-store" }, branchId);
      return job.result || { status: "processing", reply: "YÃªu cáº§u Ä‘ang Ä‘Æ°á»£c xá»­ lÃ½." };
    } catch (error) {
      if (!(error instanceof AssistantServiceError) || error.status !== 404) throw error;
    }
    try {
      return await request<AssistantReply>(`/turns/${encodeURIComponent(requestId)}/status`, { signal, cache: "no-store" }, branchId);
    } catch (error) {
      if (error instanceof AssistantServiceError && error.status === 404) return null;
      throw error;
    }
  },
  downloadFile: async (file: AssistantGeneratedFile, branchId?: string, signal?: AbortSignal): Promise<Blob> => {
    const token = localStorage.getItem("accessToken");
    const response = await fetch(`/api/v1/chatbot/assistant/conversations/${encodeURIComponent(file.conversationId)}/files/${encodeURIComponent(file.id)}`, {
      signal,
      headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(branchId ? { "x-branch-id": branchId } : {}) },
    });
    if (!response.ok) {
      const result = await response.json().catch(() => ({}));
      throw new Error(assistantErrorMessage(result.message, "Không thể tải tệp. Bạn thử lại nhé."));
    }
    if (response.headers.get("content-type")?.split(";")[0] !== file.mimeType.split(";")[0]) throw new Error("Máy chủ trả về định dạng tệp không hợp lệ.");
    return response.blob();
  },
  speechVoices: async (): Promise<{ provider: "vbee" | "openrouter"; voices: AssistantSpeechVoiceOption[] }> => {
    try {
      const result = await request<{ provider?: "vbee" | "openrouter"; voices?: AssistantSpeechVoiceOption[] }>("/speech/voices");
      if (Array.isArray(result?.voices) && result.voices.length > 0) {
        registerDynamicSpeechVoices(result.voices);
        return { provider: result.provider === "vbee" ? "vbee" : "openrouter", voices: result.voices };
      }
    } catch {
      // Fallback to built-in OpenRouter voices when endpoint is unavailable.
    }
    return { provider: "openrouter", voices: [...assistantSpeechVoiceProfiles] };
  },
  speakReply: (text: string, signal?: AbortSignal): Promise<Blob> =>
    assistantService.speech(text, signal, ngocHuyenVoice.id, undefined, "vbee"),
  speech: async (text: string, signal?: AbortSignal, voice?: AssistantSpeechVoice, controls?: AssistantSpeechControls, provider?: "vbee"): Promise<Blob> => {
    const token = localStorage.getItem("accessToken");
    let response: Response;
    try {
      response = await fetch("/api/v1/chatbot/assistant/speech", {
        method: "POST",
        signal,
        headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({ text, provider, ...(voice ? { voice } : {}), ...(controls ? { controls } : {}) }),
      });
    } catch (error) {
      if (signal?.aborted) throw error;
      throw new Error("Không kết nối được dịch vụ tạo giọng nói. Hãy thử lại sau.");
    }
    if (!response.ok) {
      const result = await response.json().catch(() => ({}));
      throw new Error(assistantErrorMessage(result.message, "Không thể tạo giọng nói lúc này."));
    }
    if (response.headers.get("content-type")?.split(";")[0] !== "audio/mpeg") {
      throw new Error("Máy chủ không trả về tệp âm thanh MP3 hợp lệ.");
    }
    return response.blob();
  },
};
