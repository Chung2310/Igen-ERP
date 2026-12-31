import { legalTurnResponse } from "./legal-turn-response";
import { meetingAudioLimit } from "../../src/shared/meeting-audio-limits";
import { hasCompleteFeatures } from "../service/erp-features";
import { Router, type Response } from "express";
import { randomUUID } from "node:crypto";
import { withAssistantResponseCancellation } from "./execution-control";
import { assistantReadV2Body } from "./read-v2-contract";
import { processProductReadV2Turn } from "./read-v2-service";
import Joi from "joi";
import multer from "multer";
import type { AuthenticatedRequest } from "../middleware/auth";
import { requireAuth, requirePermission } from "../middleware/auth";
import { validateRequest } from "../middleware/validation";
import { AssistantError } from "./policy";
import { appendMeeting, beginMeeting, getMeetingAudio, listMeetings, meetingStatus, updateMeeting } from "./meeting-recordings";
import { withAiUsage } from "../modules/marketing-suite/shared/service/ai-subscription.service";
import { assistantPromptTemplateCreateSchema, assistantPromptTemplateFavoriteSchema, createAssistantPromptTemplate, listAssistantPromptTemplates, setAssistantPromptTemplateFavorite } from "./prompt-library";
import { listWorkflows, saveWorkflow } from "./workflows";
import { assistantTurnStatus, clearConversationMemory, conversationMemory, conversationState, deleteConversation, listConversations, processTurn, saveConversationMemory } from "./service";
import { submitAssistantJob, assistantJobStatus, cancelAssistantJob, assertNoActiveAssistantJob, cancelConversationAssistantJob } from "./jobs";

import { interpretWorkflowText } from "./workflow-text";
import { getSettings, saveSettings } from "./settings";
import { listSpeechVoices, synthesizeVietnameseSpeech } from "./speech";
import { assistantSpeechVoices } from "../../src/shared/assistant-speech-voices";
import { assistantImageTiers, maxAssistantImageCount } from "../../src/shared/assistant-image-generation";
import { expensiveApiRateLimiter } from "../middleware/rate-limit";
import { deleteAssistantMemory, listAssistantMemories, saveAssistantMemory, updateAssistantMemory } from "./memory";
import { enhanceStudioImagePrompt, generateStudioImages, studioImageRatios } from "./studio-images";
import { editStudioImage, studioEditModes } from "./studio-image-edit";
import {
  fetchStudioVideoBinary,
  getStudioVideoJobStatus,
  STUDIO_VIDEO_MODEL_ID,
  STUDIO_VIDEO_BACKUP_MODEL_ID,
  maxStudioVideoReferenceImages,
  maxStudioVideoReferenceVideos,
  optimizeStudioVideoPrompt,
  studioVideoAspectRatios,
  studioVideoMaxDuration,
  studioVideoMinDuration,
  studioVideoResolutions,
  submitStudioVideoGeneration,
} from "./studio-videos";
import { mergeStudioVideoJobs } from "./studio-video-merge";
import { getStudioTranscriptStatus, listStudioTranscripts, transcribeStudioAudio } from "./studio-transcription";
import { downloadAssistantFile } from "./documents";
import { extractSpeechDocument } from "./studio-speech-document";
import { createStudioChart, deleteStudioChart, editStudioChart, getStudioChart, listStudioCharts, studioChartEditSchema, studioChartRequestSchema } from "./studio-charts";
import { decodeUploadFileName } from "./studio-chart-files";
import { createStudioSlideDeck, getStudioSlideDeck, listStudioSlideDecks, studioSlideDeckUpdateSchema, studioSlideRequestSchema, updateStudioSlideDeck } from "./studio-slides";
import { createStudioMindmap, studioMindmapRequestSchema } from "./studio-mindmaps";
import { getAssistantProjectFile, listAssistantProjects, saveAssistantProjectCollection, saveAssistantProjectFile } from "./projects";
import { assistantConversationFileFilter, isAssistantConversationFileAllowedForMode } from "./conversation-file";
import { isAssistantConversationImageName, maxAssistantConversationImageBatchBytes, maxAssistantConversationImageCount, maxAssistantConversationImageFileBytes } from "../../src/shared/assistant-conversation-upload";
import { saveGeneratedFileBufferToIgenDrive, saveGeneratedFileUrlToIgenDrive } from "../service/igen-drive-generated.service";
import { saveAssistantAnswerFeedback } from "./feedback";
import { ASSISTANT_CHAT_MODELS, DEFAULT_ASSISTANT_CHAT_MODEL, isAssistantChatModel } from "../../src/shared/assistant-chat-models";

import { visualToolsGuard } from "./visual-tools";
import { personalizationGuard } from "./personalization";

export const assistantRouter = Router();
assistantRouter.use(requireAuth as any, requirePermission("chat:read") as any);
assistantRouter.use((request, _response, next) => {
  const req = request as AuthenticatedRequest;
  if (!req.user?.companyCode) return next();
  return withAiUsage({ companyCode: req.user.companyCode, userId: req.user.id, assistantModel: DEFAULT_ASSISTANT_CHAT_MODEL, creditOnly: true }, next);
});
const withAssistantChatModel = async <T>(req: AuthenticatedRequest, input: { chatModel?: unknown }, action: () => T): Promise<T> => {
  const chatModel = isAssistantChatModel(input.chatModel) ? input.chatModel : (await getSettings(req)).chatModel || DEFAULT_ASSISTANT_CHAT_MODEL;
  return withAiUsage({ companyCode: req.user!.companyCode!, userId: req.user!.id, assistantModel: chatModel, creditOnly: true }, action);
};
const id = Joi.string().guid({ version: ["uuidv4"] }).required();
const wrap = (handler: (req: AuthenticatedRequest, res: Response) => Promise<unknown>) => async (req: any, res: any) => {
  try { const data = await handler(req, res); if (!res.destroyed && !res.writableEnded) return res.json({ success: true, data }); }
  catch (error: any) {
    const knownStatus = error instanceof AssistantError
      ? error.status
      : (error?.code === "AI_SUBSCRIPTION_LIMIT" || error?.code === "AI_USAGE_SETTLEMENT_PENDING") && typeof error?.statusCode === "number"
        ? error.statusCode
        : null;
    if (!knownStatus) console.error("[assistant]", error);
    if (!res.destroyed && !res.writableEnded) return res.status(knownStatus ?? 500).json({ success: false, message: knownStatus ? error.message : "Không thể xử lý trợ lý AI lúc này." });
  }
};
assistantRouter.get("/conversations/:id/files/:fileId", validateRequest({ params: Joi.object({ id, fileId: id }) }), async (req: any, res: any) => {
  try {
    const file = await downloadAssistantFile(req, req.params.id, req.params.fileId);
    res.setHeader("Content-Type", file.mimeType);
    const encodedName = encodeURIComponent(file.fileName).replace(/['()*]/g, character => `%${character.charCodeAt(0).toString(16).toUpperCase()}`);
    res.setHeader("Content-Disposition", `attachment; filename="document"; filename*=UTF-8''${encodedName}`);
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    return res.send(file.bytes);
  } catch (error) {
    if (!(error instanceof AssistantError)) console.error("[assistant file]", error);
    return res.status(error instanceof AssistantError ? error.status : 500).json({ success: false, message: error instanceof AssistantError ? error.message : "Không thể tải tệp lúc này." });
  }
});
assistantRouter.use(personalizationGuard);
assistantRouter.use(visualToolsGuard);

function meetingOwner(req: AuthenticatedRequest) {
  if (!req.user?.companyCode || !req.user.id) throw new AssistantError("Cần chọn doanh nghiệp để ghi âm.", 403);
  return { companyCode: req.user.companyCode, userId: req.user.id };
}
const meetingParams = Joi.object({ id });
const meetingUpload = multer({ storage: multer.memoryStorage(), limits: { files: 1, fields: 2, fieldSize: 64, fileSize: 512 * 1024 } });
assistantRouter.post("/meetings", expensiveApiRateLimiter, wrap(req => beginMeeting(meetingOwner(req))));
assistantRouter.get("/meetings", wrap(req => listMeetings(meetingOwner(req))));
assistantRouter.get("/meetings/:id", validateRequest({ params: meetingParams }), wrap(req => meetingStatus(meetingOwner(req), req.params.id)));
assistantRouter.post("/meetings/:id/chunks", validateRequest({ params: meetingParams }), (req, res, next) => {
  meetingUpload.single("audio")(req, res, error => error
    ? res.status(400).json({ success: false, message: "Đoạn ghi âm không hợp lệ." }) : next());
}, wrap(req => {
  if (!req.file || typeof req.body.segment !== "string") throw new AssistantError("Thiếu đoạn ghi âm.");
  return appendMeeting(meetingOwner(req), req.params.id, req.body.segment, Number(req.body.seq), req.file.buffer, req.query.recover === "1");
}));
assistantRouter.post("/meetings/:id", validateRequest({ params: meetingParams, body: Joi.object({
  action: Joi.string().valid("heartbeat", "resume", "leave", "finish", "retry", "cancel").required(),
  signalAt: Joi.number().integer().positive(),
  title: Joi.string().allow("").max(300).default(""), notes: Joi.string().allow("").max(10000).default(""),
}) }), wrap(req => updateMeeting(meetingOwner(req), req.params.id, req.body.action, req.body.title, req.body.notes, req.body.signalAt)));
assistantRouter.get("/meetings/:id/audio/:segment", validateRequest({ params: meetingParams.append({
  segment: Joi.string().pattern(/^\d{13}\.(webm|ogg|m4a|mp3|wav)$/).required(),
}) }), wrap(async (req, res) => {
  const audio = await getMeetingAudio(meetingOwner(req), req.params.id, req.params.segment);
  res.setHeader("Cache-Control", "private, no-store");
  res.attachment("cuoc-hop-" + req.params.segment).send(audio);
}));
assistantRouter.get("/settings", wrap(getSettings));
const assistantProjectSchema = Joi.object({
  id, name: Joi.string().trim().min(1).max(100).required(),
  icon: Joi.string().max(30).required(), tone: Joi.string().valid("primary", "secondary", "tertiary", "error").required(),
  favorite: Joi.boolean().required(), instructions: Joi.string().max(10000).allow("").required(),
  model: Joi.string().valid("iGenAI").required(), createdAt: Joi.string().isoDate().required(),
  conversations: Joi.array().max(500).items(Joi.object({
    id, title: Joi.string().max(100).allow("").required(), preview: Joi.string().max(6000).allow("").required(),
    createdAt: Joi.string().isoDate().required(), updatedAt: Joi.string().isoDate().optional(), sourceConversationId: id.optional(), sourceMode: Joi.string().valid("work", "qa"),
  })).required(),
  files: Joi.array().max(100).items(Joi.object({ id, name: Joi.string().max(255).required(), size: Joi.number().integer().min(0).max(15 * 1024 * 1024).required(), updatedAt: Joi.string().isoDate().required() })).required(),
});
assistantRouter.get("/projects", wrap(listAssistantProjects));
assistantRouter.put("/projects", validateRequest({ body: Joi.object({ projects: Joi.array().max(100).items(assistantProjectSchema).required() }) }), wrap(req => saveAssistantProjectCollection(req, req.body.projects)));
const assistantProjectFileUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, callback) => /\.(pdf|docx|txt)$/i.test(file.originalname)
    ? callback(null, true)
    : callback(new Error("Unsupported project file")),
});
assistantRouter.post("/projects/:projectId/files", validateRequest({ params: Joi.object({ projectId: id }) }), expensiveApiRateLimiter,
  (req, res, next) => assistantProjectFileUpload.single("file")(req, res, error => error
    ? res.status(error.code === "LIMIT_FILE_SIZE" ? 413 : 400).json({ success: false, message: error.code === "LIMIT_FILE_SIZE" ? "Mỗi tệp dự án không được vượt quá 15 MB." : "Chỉ hỗ trợ tệp PDF, Word (.docx) và văn bản (.txt)." })
    : next()),
  wrap(req => saveAssistantProjectFile(req, req.params.projectId, req.file)));
assistantRouter.get("/projects/:projectId/files/:fileId", validateRequest({ params: Joi.object({ projectId: id, fileId: id }) }), async (req: any, res: any) => {
  try {
    const file = await getAssistantProjectFile(req, req.params.projectId, req.params.fileId);
    const encodedName = encodeURIComponent(file.fileName).replace(/['()*]/g, character => `%${character.charCodeAt(0).toString(16).toUpperCase()}`);
    res.setHeader("Content-Type", file.mimeType);
    res.setHeader("Content-Disposition", `attachment; filename="document"; filename*=UTF-8''${encodedName}`);
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    return res.send(file.bytes);
  } catch (error) {
    if (!(error instanceof AssistantError)) console.error("[assistant project file]", error);
    return res.status(error instanceof AssistantError ? error.status : 500).json({ success: false, message: error instanceof AssistantError ? error.message : "Không thể tải tệp dự án lúc này." });
  }
});
assistantRouter.get("/prompt-templates", wrap(req => {
  if (!req.user?.companyCode || !req.user.id) throw new AssistantError("Cần chọn doanh nghiệp để xem thư viện câu lệnh.", 403);
  return listAssistantPromptTemplates({ companyCode: req.user.companyCode, userId: req.user.id });
}));
assistantRouter.post("/prompt-templates", validateRequest({ body: assistantPromptTemplateCreateSchema }), wrap(req => {
  if (!req.user?.companyCode || !req.user.id) throw new AssistantError("Cần chọn doanh nghiệp để lưu mẫu câu lệnh.", 403);
  return createAssistantPromptTemplate({ companyCode: req.user.companyCode, userId: req.user.id }, req.body);
}));
assistantRouter.patch("/prompt-templates/:templateId/favorite", validateRequest({
  params: Joi.object({ templateId: Joi.string().pattern(/^(?:[a-f\d]{24}|igen-[a-z0-9-]+)$/i).required() }),
  body: assistantPromptTemplateFavoriteSchema,
}), wrap(req => {
  if (!req.user?.companyCode || !req.user.id) throw new AssistantError("Cần chọn doanh nghiệp để cập nhật yêu thích.", 403);
  return setAssistantPromptTemplateFavorite({ companyCode: req.user.companyCode, userId: req.user.id }, req.params.templateId, req.body.favorite);
}));
const studioAudioUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: meetingAudioLimit, files: 1 }, fileFilter: (_req, file, callback) => callback(null, /\.(mp3|wav|m4a|ogg|flac|webm)$/i.test(file.originalname)) });
const studioGeneratedMimeTypes = new Set([
  "image/png", "image/jpeg", "image/webp", "image/svg+xml", "video/mp4", "audio/mpeg", "text/plain", "text/csv",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
]);
const studioGeneratedFileUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 120 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, callback) => studioGeneratedMimeTypes.has(file.mimetype.split(";")[0].trim().toLowerCase())
    ? callback(null, true)
    : callback(new Error("Unsupported AI Studio export type")),
});
const studioChartUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024, files: 1 }, fileFilter: (_req, file, callback) => callback(null, /\.(pdf|xlsx|xls|docx|csv)$/i.test(file.originalname)) });
assistantRouter.post("/studio/files", (req, res, next) => studioGeneratedFileUpload.single("file")(req, res, error => error
  ? res.status(error.code === "LIMIT_FILE_SIZE" ? 413 : 400).json({ success: false, message: error.code === "LIMIT_FILE_SIZE" ? "Tệp xuất AI Studio không được vượt quá 120 MB." : "Định dạng tệp AI Studio không được hỗ trợ." })
  : next()), validateRequest({ body: Joi.object({ sourceKey: Joi.string().trim().min(10).max(100).pattern(/^[A-Za-z0-9-]+$/).required() }) }), wrap(async req => {
  if (!req.user?.companyCode || !req.user.id) throw new AssistantError("Cần chọn doanh nghiệp để lưu tệp vào iGen Drive.", 403);
  if (!req.file) throw new AssistantError("Không nhận được tệp cần lưu.", 400);
  const item = await saveGeneratedFileBufferToIgenDrive({
    companyCode: req.user.companyCode,
    userId: req.user.id,
    userName: req.user.email,
    sourceKey: `assistant-studio-export:${req.body.sourceKey}`,
    sourceModule: "AI Studio",
    name: decodeUploadFileName(req.file.originalname),
    mimeType: req.file.mimetype,
    buffer: req.file.buffer,
  });
  return { id: String((item as any)?._id || "") };
}));
const studioMindmapUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024, files: 1 }, fileFilter: (_req, file, callback) => callback(null, /\.(pdf|docx|pptx|txt)$/i.test(file.originalname)) });
const studioSlideUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024, files: 1 }, fileFilter: (_req, file, callback) => /\.(pdf|docx|pptx|txt)$/i.test(file.originalname) ? callback(null, true) : callback(new Error("Unsupported slide source")) });
const speechDocumentUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024, files: 1 }, fileFilter: (_req, file, callback) => callback(null, /\.(pdf|docx|txt)$/i.test(file.originalname)) });
assistantRouter.get("/studio/slides", wrap(req => {
  if (!req.user?.companyCode || !req.user.id) throw new AssistantError("Cần chọn doanh nghiệp để xem lịch sử slide.", 403);
  return listStudioSlideDecks(req.user.companyCode, req.user.id);
}));
assistantRouter.get("/studio/slides/:deckId", validateRequest({ params: Joi.object({ deckId: Joi.string().hex().length(24).required() }) }), wrap(req => {
  if (!req.user?.companyCode || !req.user.id) throw new AssistantError("Cần chọn doanh nghiệp để xem bộ slide.", 403);
  return getStudioSlideDeck(req.params.deckId, req.user.companyCode, req.user.id);
}));
assistantRouter.patch("/studio/slides/:deckId", validateRequest({ params: Joi.object({ deckId: Joi.string().hex().length(24).required() }), body: studioSlideDeckUpdateSchema }), wrap(req => {
  if (!req.user?.companyCode || !req.user.id) throw new AssistantError("Cần chọn doanh nghiệp để lưu bộ slide.", 403);
  return updateStudioSlideDeck({ deckId: req.params.deckId, companyCode: req.user.companyCode, userId: req.user.id, ...req.body });
}));
assistantRouter.post("/studio/slides", expensiveApiRateLimiter, (req, res, next) => studioSlideUpload.single("document")(req, res, (error) => error ? res.status(error.code === "LIMIT_FILE_SIZE" ? 413 : 400).json({ success: false, message: error.code === "LIMIT_FILE_SIZE" ? "Tài liệu không được vượt quá 20 MB." : "Chỉ hỗ trợ PDF, Word (.docx), PowerPoint (.pptx) và TXT." }) : next()), validateRequest({ body: studioSlideRequestSchema }), wrap(req => {
  if (!req.user?.companyCode || !req.user.id) throw new AssistantError("Cần chọn doanh nghiệp để tạo slide.", 403);
  return createStudioSlideDeck({ ...req.body, file: req.file ? { buffer: req.file.buffer, fileName: decodeUploadFileName(req.file.originalname) } : undefined, companyCode: req.user.companyCode, userId: req.user.id });
}));
assistantRouter.post("/studio/mindmaps", expensiveApiRateLimiter, (req, res, next) => studioMindmapUpload.single("document")(req, res, (error) => error ? res.status(error.code === "LIMIT_FILE_SIZE" ? 413 : 400).json({ success: false, message: error.code === "LIMIT_FILE_SIZE" ? "Tệp tài liệu không được vượt quá 20 MB." : "Chỉ hỗ trợ PDF, Word (.docx), PowerPoint (.pptx) và TXT." }) : next()), validateRequest({ body: studioMindmapRequestSchema }), wrap(req => {
  if (!req.user?.companyCode || !req.user.id) throw new AssistantError("Cần chọn doanh nghiệp để tạo mindmap.", 403);
  return createStudioMindmap({ ...req.body, file: req.file ? { buffer: req.file.buffer, fileName: decodeUploadFileName(req.file.originalname) } : undefined, companyCode: req.user.companyCode, userId: req.user.id });
}));
assistantRouter.post("/speech/document", expensiveApiRateLimiter, (req, res, next) => speechDocumentUpload.single("document")(req, res, (error) => error ? res.status(error.code === "LIMIT_FILE_SIZE" ? 413 : 400).json({ success: false, message: error.code === "LIMIT_FILE_SIZE" ? "Tệp tài liệu không được vượt quá 20 MB." : "Chỉ hỗ trợ tệp PDF, Word (.docx) và văn bản (.txt)." }) : next()), wrap(req => {
  if (!req.file) throw new AssistantError("Tải lên tệp PDF, Word (.docx) hoặc văn bản (.txt).", 400);
  return extractSpeechDocument({ buffer: req.file.buffer, fileName: decodeUploadFileName(req.file.originalname) });
}));
assistantRouter.post("/studio/transcriptions", expensiveApiRateLimiter, (req, res, next) => studioAudioUpload.single("audio")(req, res, (error) => error ? res.status(413).json({ success: false, message: "Tệp âm thanh vượt giới hạn 50 MB hoặc không hợp lệ." }) : next()), wrap(req => {
  if (!req.user?.companyCode || !req.user.id) throw new AssistantError("Cần chọn doanh nghiệp để lưu bản chép lời.", 403);
  if (!req.file) throw new AssistantError("Chọn tệp MP3, WAV, M4A, OGG, FLAC hoặc WEBM.", 400);
  return transcribeStudioAudio({ buffer: req.file.buffer, fileName: decodeUploadFileName(req.file.originalname).slice(0, 255), companyCode: req.user.companyCode, userId: req.user.id, meeting: req.body?.purpose === "meeting" });
}));
assistantRouter.get("/studio/transcriptions", wrap(req => {
  if (!req.user?.companyCode || !req.user.id) throw new AssistantError("Cần chọn doanh nghiệp để xem bản chép lời.", 403);
  return listStudioTranscripts(req.user.companyCode, req.user.id);
}));
assistantRouter.get("/studio/transcriptions/:id", validateRequest({ params: Joi.object({ id: Joi.string().hex().length(24).required() }) }), wrap(req => {
  if (!req.user?.companyCode || !req.user.id) throw new AssistantError("Cần chọn doanh nghiệp để xem bản chép lời.", 403);
  return getStudioTranscriptStatus(req.params.id, req.user.companyCode, req.user.id);
}));
assistantRouter.post("/studio/images/optimize-prompt", expensiveApiRateLimiter, validateRequest({ body: Joi.object({ prompt: Joi.string().trim().min(3).max(2000).required() }) }), wrap(req => enhanceStudioImagePrompt(req.body.prompt)));
assistantRouter.get("/studio/charts", wrap(req => {
  if (!req.user?.companyCode || !req.user.id) throw new AssistantError("Cần chọn doanh nghiệp để xem lịch sử biểu đồ.", 403);
  return listStudioCharts(req.user.companyCode, req.user.id);
}));
assistantRouter.post("/studio/charts", expensiveApiRateLimiter, (req, res, next) => studioChartUpload.single("file")(req, res, (error) => error ? res.status(error.code === "LIMIT_FILE_SIZE" ? 413 : 400).json({ success: false, message: error.code === "LIMIT_FILE_SIZE" ? "Tệp không được vượt quá 20 MB." : "Tệp tải lên không hợp lệ hoặc không đúng định dạng hỗ trợ." }) : next()), validateRequest({ body: studioChartRequestSchema }), wrap(req => {
  if (!req.user?.companyCode || !req.user.id) throw new AssistantError("Cần chọn doanh nghiệp để tạo biểu đồ.", 403);
  if (!req.file) throw new AssistantError("Đính kèm tệp dữ liệu trước khi tạo biểu đồ.", 400);
  return createStudioChart({ buffer: req.file.buffer, fileName: decodeUploadFileName(req.file.originalname), prompt: req.body.prompt, chartType: req.body.chartType, companyCode: req.user.companyCode, userId: req.user.id });
}));
assistantRouter.get("/studio/charts/:chartId", validateRequest({ params: Joi.object({ chartId: Joi.string().hex().length(24).required() }) }), wrap(req => {
  if (!req.user?.companyCode || !req.user.id) throw new AssistantError("Cần chọn doanh nghiệp để xem biểu đồ.", 403);
  return getStudioChart(req.params.chartId, req.user.companyCode, req.user.id);
}));
assistantRouter.post("/studio/charts/:chartId/edit", expensiveApiRateLimiter, validateRequest({ params: Joi.object({ chartId: Joi.string().hex().length(24).required() }), body: studioChartEditSchema }), wrap(req => {
  if (!req.user?.companyCode || !req.user.id) throw new AssistantError("Cần chọn doanh nghiệp để chỉnh sửa biểu đồ.", 403);
  return editStudioChart({ chartId: req.params.chartId, companyCode: req.user.companyCode, userId: req.user.id, ...req.body });
}));
assistantRouter.delete("/studio/charts/:chartId", validateRequest({ params: Joi.object({ chartId: Joi.string().hex().length(24).required() }) }), wrap(req => {
  if (!req.user?.companyCode || !req.user.id) throw new AssistantError("Cần chọn doanh nghiệp để xóa biểu đồ.", 403);
  return deleteStudioChart(req.params.chartId, req.user.companyCode, req.user.id);
}));
assistantRouter.post("/studio/images/edit", expensiveApiRateLimiter, validateRequest({ body: Joi.object({
  sourceImage: Joi.string().max(21_000_000).pattern(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/).required(),
  prompt: Joi.string().trim().min(3).max(2000).required(),
  mode: Joi.string().valid(...studioEditModes).required(),
  region: Joi.object({
    x: Joi.number().min(0).max(1).required(), y: Joi.number().min(0).max(1).required(),
    width: Joi.number().greater(0).max(1).required(), height: Joi.number().greater(0).max(1).required(),
  }).custom((value, helpers) => value.x + value.width <= 1.001 && value.y + value.height <= 1.001 ? value : helpers.error("any.invalid")),
}) }), wrap(async req => {
  const edited = await editStudioImage(req.body);
  if (!req.user?.companyCode || !req.user.id) throw new AssistantError("Cần chọn doanh nghiệp để lưu ảnh vào iGen Drive.", 403);
  const mimeType = /^data:(image\/[a-z0-9.+-]+);base64,/i.exec(edited.image.url)?.[1] || "image/png";
  const saved = await saveGeneratedFileUrlToIgenDrive({
    companyCode: req.user.companyCode,
    userId: req.user.id,
    userName: req.user.email,
    sourceKey: `assistant-studio:image-edit:${randomUUID()}`,
    sourceModule: "AI Studio",
    name: `AI-Studio-chinh-sua-${Date.now()}.${mimeType === "image/jpeg" ? "jpg" : mimeType.split("/")[1] || "png"}`,
    mimeType,
    fileUrl: edited.image.url,
  });
  return { ...edited, image: { ...edited.image, url: (saved as any)?.fileUrl || edited.image.url } };
}));
assistantRouter.post("/studio/images", expensiveApiRateLimiter, validateRequest({ body: Joi.object({
  prompt: Joi.string().trim().min(3).max(2000).required(),
  aspectRatio: Joi.string().valid(...studioImageRatios).required(),
  count: Joi.number().integer().min(1).max(maxAssistantImageCount).required(),
  tier: Joi.string().valid(...assistantImageTiers),
  referenceImage: Joi.string().max(5_600_000).pattern(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/),
}) }), wrap(async req => {
  const generated = await generateStudioImages(req.body);
  if (!req.user?.companyCode || !req.user.id) throw new AssistantError("Cần chọn doanh nghiệp để lưu ảnh vào iGen Drive.", 403);
  const images = await Promise.all(generated.images.map(async (image, index) => {
    const mimeType = /^data:(image\/[a-z0-9.+-]+);base64,/i.exec(image.url)?.[1] || "image/png";
    const saved = await saveGeneratedFileUrlToIgenDrive({
      companyCode: req.user!.companyCode!,
      userId: req.user!.id,
      userName: req.user!.email,
      sourceKey: `assistant-studio:image:${randomUUID()}`,
      sourceModule: "AI Studio",
      name: `AI-Studio-hinh-anh-${Date.now()}-${index + 1}.${mimeType === "image/jpeg" ? "jpg" : mimeType.split("/")[1] || "png"}`,
      mimeType,
      fileUrl: image.url,
    });
    return { ...image, url: (saved as any)?.fileUrl || image.url };
  }));
  return { ...generated, images };
}));
const studioVideoJobIdParam = Joi.string().trim().min(1).max(160).pattern(/^[A-Za-z0-9._:-]+$/).required();
assistantRouter.post("/studio/videos/optimize-prompt", validateRequest({ body: Joi.object({
  prompt: Joi.string().trim().min(3).max(10000).required(),
}) }), wrap(req => optimizeStudioVideoPrompt(req.body.prompt)));
assistantRouter.post("/studio/videos", validateRequest({ body: Joi.object({
  prompt: Joi.string().trim().min(3).max(10000).required(),
  modelId: Joi.string().valid(STUDIO_VIDEO_MODEL_ID, STUDIO_VIDEO_BACKUP_MODEL_ID),
  aspectRatio: Joi.string().valid(...studioVideoAspectRatios).required(),
  resolution: Joi.string().valid(...studioVideoResolutions).required(),
  duration: Joi.number().integer().min(studioVideoMinDuration).max(studioVideoMaxDuration).required(),
  referenceImages: Joi.array().max(maxStudioVideoReferenceImages).items(
    Joi.string().max(5_600_000).pattern(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/),
  ),
  referenceVideos: Joi.array().max(maxStudioVideoReferenceVideos).items(
    Joi.string().max(21_000_000).pattern(/^data:video\/(mp4|webm|quicktime);base64,[A-Za-z0-9+/]+={0,2}$/),
  ),
  firstFrameImage: Joi.string().max(5_600_000).pattern(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/),
}) }), wrap(req => submitStudioVideoGeneration(req.body)));
assistantRouter.post("/studio/videos/merge", expensiveApiRateLimiter, validateRequest({ body: Joi.object({
  jobIds: Joi.array().min(2).max(8).items(studioVideoJobIdParam).required(),
  resolution: Joi.string().valid(...studioVideoResolutions).required(),
  aspectRatio: Joi.string().valid(...studioVideoAspectRatios).required(),
}) }), async (req: any, res: any) => {
  try {
    const video = await mergeStudioVideoJobs(req.body.jobIds, req.body.resolution, req.body.aspectRatio);
    if (!req.user?.companyCode || !req.user.id) throw new AssistantError("Cần chọn doanh nghiệp để lưu video vào iGen Drive.", 403);
    await saveGeneratedFileBufferToIgenDrive({
      companyCode: req.user.companyCode,
      userId: req.user.id,
      userName: req.user.email,
      sourceKey: `assistant-studio:video-merge:${req.body.jobIds.join(":")}`,
      sourceModule: "AI Studio",
      name: `AI-Studio-ghep-video-${Date.now()}.mp4`,
      mimeType: "video/mp4",
      buffer: video,
    });
    res.setHeader("Content-Type", "video/mp4");
    res.setHeader("Content-Disposition", `inline; filename="igen-ai-video-extended.mp4"`);
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    return res.send(video);
  } catch (error) {
    if (!(error instanceof AssistantError)) console.error("[assistant studio video merge]", error);
    return res.status(error instanceof AssistantError ? error.status : 500).json({
      success: false,
      message: error instanceof AssistantError ? error.message : "Không thể ghép video lúc này.",
    });
  }
});
assistantRouter.get("/studio/videos/:jobId", validateRequest({ params: Joi.object({ jobId: studioVideoJobIdParam }) }), wrap(req => getStudioVideoJobStatus(req.params.jobId)));
assistantRouter.get("/studio/videos/:jobId/content", validateRequest({ params: Joi.object({ jobId: studioVideoJobIdParam }), query: Joi.object({ index: Joi.number().integer().min(0).max(5).default(0) }) }), async (req: any, res: any) => {
  try {
    const index = typeof req.query.index === "number" ? req.query.index : Number(req.query.index || 0);
    const media = await fetchStudioVideoBinary(req.params.jobId, Number.isFinite(index) ? index : 0);
    if (!req.user?.companyCode || !req.user.id) throw new AssistantError("Cần chọn doanh nghiệp để lưu video vào iGen Drive.", 403);
    await saveGeneratedFileBufferToIgenDrive({
      companyCode: req.user.companyCode,
      userId: req.user.id,
      userName: req.user.email,
      sourceKey: `assistant-studio:video:${req.params.jobId}:${index}`,
      sourceModule: "AI Studio",
      name: `AI-Studio-video-${req.params.jobId}-${index + 1}.mp4`,
      mimeType: media.contentType || "video/mp4",
      buffer: media.buffer,
    });
    res.setHeader("Content-Type", media.contentType);
    res.setHeader("Content-Disposition", `inline; filename="igen-ai-video.mp4"`);
    res.setHeader("Cache-Control", "private, max-age=3600");
    res.setHeader("X-Content-Type-Options", "nosniff");
    return res.send(media.buffer);
  } catch (error) {
    if (!(error instanceof AssistantError)) console.error("[assistant studio video content]", error);
    return res.status(error instanceof AssistantError ? error.status : 500).json({
      success: false,
      message: error instanceof AssistantError ? error.message : "Không thể tải video lúc này.",
    });
  }
});
assistantRouter.patch("/settings", validateRequest({ body: Joi.object({ version: Joi.number().integer().min(0).required(), windowMode: Joi.string().valid("window", "fullscreen").required(), chatModel: Joi.string().valid(...ASSISTANT_CHAT_MODELS.map(model => model.id)).optional(), enterToSend: Joi.boolean().required(), showSuggestions: Joi.boolean().required(), instructions: Joi.string().max(2000).allow("").required(), responseRules: Joi.string().max(2000).allow(""), alwaysConfirm: Joi.boolean().required(), speakReplies: Joi.boolean().required(), speechVoice: Joi.string().trim().min(2).max(80).pattern(/^[a-z0-9][a-z0-9_-]*$/i), wakeWordEnabled: Joi.boolean().required(), memoryEnabled: Joi.boolean(), autoMemoryEnabled: Joi.boolean() }) }), wrap(req => saveSettings(req, req.body)));
assistantRouter.get("/memory", wrap(listAssistantMemories));
assistantRouter.post("/memory", validateRequest({ body: Joi.object({ content: Joi.string().trim().min(1).max(300).required() }) }), wrap(req => saveAssistantMemory(req, req.body.content, "manual")));
assistantRouter.patch("/memory/:memoryId", validateRequest({ params: Joi.object({ memoryId: Joi.string().hex().length(24).required() }), body: Joi.object({ content: Joi.string().trim().min(1).max(300).required() }) }), wrap(req => updateAssistantMemory(req, req.params.memoryId, req.body.content)));
assistantRouter.delete("/memory/:memoryId", validateRequest({ params: Joi.object({ memoryId: Joi.string().hex().length(24).required() }) }), wrap(req => deleteAssistantMemory(req, req.params.memoryId)));
assistantRouter.get("/workflows", wrap(listWorkflows));
assistantRouter.post("/workflows/:actionId/interpret", validateRequest({ params: Joi.object({ actionId: Joi.string().max(80).required() }), body: Joi.object({ version: Joi.number().integer().min(0).required(), text: Joi.string().trim().min(1).max(12000).required() }) }), wrap(req => interpretWorkflowText(req, req.params.actionId, req.body)));
assistantRouter.patch("/workflows/:actionId", validateRequest({ params: Joi.object({ actionId: Joi.string().max(80).required() }), body: Joi.object({ version: Joi.number().integer().min(0).required(), enabled: Joi.boolean().required(), sourceText: Joi.string().trim().min(1).max(12000), instructions: Joi.string().max(2000).allow("").required(), requireConfirmation: Joi.boolean().required(), fields: Joi.array().max(100).items(Joi.object({ key: Joi.string().max(80).required(), required: Joi.boolean().required(), defaultValue: Joi.alternatives(Joi.string().max(4000), Joi.number(), Joi.boolean()) })).required() }) }), wrap(req => saveWorkflow(req, req.params.actionId, req.body)));
assistantRouter.post("/workflows/:actionId/reset", validateRequest({ params: Joi.object({ actionId: Joi.string().max(80).required() }), body: Joi.object({ version: Joi.number().integer().min(0).required() }) }), wrap(req => saveWorkflow(req, req.params.actionId, req.body, true)));
assistantRouter.get("/conversations", validateRequest({ query: Joi.object({ limit: Joi.number().integer().min(1).max(50).default(30), before: Joi.string().isoDate(), beforeId: Joi.string().hex().length(24), search: Joi.string().trim().max(120).allow("") }).and("before", "beforeId") }), wrap(req => listConversations(req, { limit: Number(req.query.limit || 30), before: req.query.before ? new Date(String(req.query.before)) : undefined, beforeId: req.query.beforeId ? String(req.query.beforeId) : undefined, search: req.query.search ? String(req.query.search) : undefined })));
assistantRouter.get("/conversations/:conversationId/memory", validateRequest({ params: Joi.object({ conversationId: id }) }), wrap(req => conversationMemory(req, req.params.conversationId)));
assistantRouter.patch("/conversations/:conversationId/memory", validateRequest({ params: Joi.object({ conversationId: id }), body: Joi.object({ summary: Joi.string().max(2000).allow("").required(), version: Joi.number().integer().min(0).required() }) }), wrap(req => saveConversationMemory(req, req.params.conversationId, req.body.summary, req.body.version)));
assistantRouter.delete("/conversations/:conversationId/memory", validateRequest({ params: Joi.object({ conversationId: id }) }), wrap(req => clearConversationMemory(req, req.params.conversationId)));
assistantRouter.post("/conversations/:conversationId/feedback", validateRequest({
  params: Joi.object({ conversationId: id }),
  body: Joi.object({
    answerAt: Joi.string().isoDate().required(),
    rating: Joi.number().integer().min(1).max(5).required(),
    comment: Joi.string().trim().min(1).max(1000).required(),
  }).unknown(false),
}), wrap(req => saveAssistantAnswerFeedback(req, { conversationId: req.params.conversationId, ...req.body })));
assistantRouter.delete("/conversations/:conversationId", validateRequest({ params: Joi.object({ conversationId: id }) }), wrap(req => deleteConversation(req, req.params.conversationId)));
assistantRouter.get("/conversations/:conversationId", validateRequest({ params: Joi.object({ conversationId: id }) }), wrap(req => conversationState(req, req.params.conversationId)));
const tableAttachment = Joi.object({
  fileName: Joi.string().trim().min(1).max(200).required(),
  headers: Joi.array().items(Joi.string().trim().min(1).max(120)).min(1).max(40).required(),
  rows: Joi.array().items(Joi.object().pattern(Joi.string().max(120), Joi.string().max(2000).allow("")).max(40)).min(1).max(100).required(),
}).max(3);
const conversationFileUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024, files: 1, fields: 1, fieldSize: 4 * 1024 * 1024 },
  fileFilter: (_req, file, callback) => assistantConversationFileFilter(file.originalname, callback),
});
const parseConversationFileUpload = (req: any, res: any, next: any) => {
  if (!req.is("multipart/form-data")) {
    if (req.body?.conversationFile || req.body?.conversationUpload || req.body?.conversationUploads) return res.status(400).json({ success: false, message: "Tệp trò chuyện không hợp lệ." });
    return next();
  }
  return expensiveApiRateLimiter(req, res, () => conversationFileUpload.single("file")(req, res, async (error: any) => {
    if (error) {
      const tooLarge = error.code === "LIMIT_FILE_SIZE" || error.code === "LIMIT_FIELD_VALUE";
      return res.status(tooLarge ? 413 : 415).json({ success: false, message: tooLarge ? "Tệp đính kèm không được vượt quá 50 MB." : "Định dạng chưa hỗ trợ. Hỗ trợ Excel, CSV, PDF, DOCX, TXT, ảnh JPG/PNG/WebP và video MP4/MOV/WebM." });
    }
    try {
      const payloadText = req.body?.payload;
      const payload = typeof payloadText === "string" ? JSON.parse(payloadText) : null;
      if (!payload || typeof payload !== "object" || Array.isArray(payload)) throw new AssistantError("Nội dung lượt chat không hợp lệ.", 400);
      if (!req.file) throw new AssistantError("Chưa nhận được tệp đính kèm. Hãy chọn lại tệp rồi gửi.", 400);
      if (!isAssistantConversationFileAllowedForMode(req.file.originalname, payload.mode) || payload.attachment) throw new AssistantError("Thao tác hỗ trợ Excel, CSV, PDF, DOCX, TXT và ảnh. Video dùng trong Trò chuyện. Mỗi lần chỉ gửi một tệp.", 400);
      payload.conversationUpload = { buffer: req.file.buffer, fileName: req.file.originalname };
      req.body = payload;
      return next();
    } catch (cause) {
      const status = cause instanceof AssistantError ? cause.status : 400;
      const message = cause instanceof Error ? cause.message : "Không đọc được tệp đính kèm.";
      return res.status(status).json({ success: false, message });
    }
  }));
};
const conversationImagesUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: maxAssistantConversationImageFileBytes, files: maxAssistantConversationImageCount, fields: 1, fieldSize: 4 * 1024 * 1024 },
  fileFilter: (_req, file, callback) => isAssistantConversationImageName(file.originalname)
    ? callback(null, true)
    : callback(new Error("Only JPG, PNG, or WebP images are supported")),
});
const parseConversationImagesUpload = (req: any, res: any, next: any) => {
  if (!req.is("multipart/form-data")) {
    if (req.body?.conversationImages || req.body?.conversationUploads) return res.status(400).json({ success: false, message: "Ảnh trò chuyện không hợp lệ." });
    return next();
  }
  return expensiveApiRateLimiter(req, res, () => conversationImagesUpload.array("images", maxAssistantConversationImageCount)(req, res, (error: any) => {
    if (error) {
      const tooLarge = error.code === "LIMIT_FILE_SIZE" || error.code === "LIMIT_FIELD_VALUE";
      return res.status(tooLarge ? 413 : 415).json({ success: false, message: tooLarge
        ? "Mỗi ảnh không được vượt quá 10 MB; tổng dung lượng không quá 50 MB."
        : `Chỉ hỗ trợ tối đa ${maxAssistantConversationImageCount} ảnh JPG, PNG hoặc WebP.` });
    }
    try {
      const payloadText = req.body?.payload;
      const payload = typeof payloadText === "string" ? JSON.parse(payloadText) : null;
      const files = Array.isArray(req.files) ? req.files : [];
      if (!payload || typeof payload !== "object" || Array.isArray(payload)) throw new AssistantError("Nội dung lượt chat không hợp lệ.", 400);
      if (!files.length) throw new AssistantError("Chưa nhận được ảnh đính kèm. Hãy chọn lại ảnh rồi gửi.", 400);
      if (payload.mode !== "qa" || payload.attachment || payload.conversationUpload || payload.conversationUploads) {
        throw new AssistantError("Gửi nhiều ảnh chỉ hỗ trợ trong chế độ Trò chuyện.", 400);
      }
      const totalBytes = files.reduce((total: number, file: { size: number }) => total + file.size, 0);
      if (totalBytes > maxAssistantConversationImageBatchBytes) throw new AssistantError("Tổng dung lượng ảnh đính kèm không được vượt quá 50 MB.", 413);
      payload.conversationUploads = files.map((file: { buffer: Buffer; originalname: string }) => ({ buffer: file.buffer, fileName: file.originalname }));
      req.body = payload;
      return next();
    } catch (cause) {
      const status = cause instanceof AssistantError ? cause.status : 400;
      const message = cause instanceof Error ? cause.message : "Không đọc được ảnh đính kèm.";
      return res.status(status).json({ success: false, message });
    }
  }));
};
const trainingContent = Joi.object({
  lessons: Joi.array().max(50).items(Joi.object({
    title: Joi.string().trim().min(1).max(300).required(),
    type: Joi.string().valid("youtube", "document", "other", "text", "video").required(),
    url: Joi.string().max(2048).allow(""),
    content: Joi.string().max(10000).allow(""),
    fileName: Joi.string().max(255).allow(""),
    uploadToken: Joi.string().max(4000).allow(""),
  }).max(6)).required(),
  quizzes: Joi.array().max(50).items(Joi.object({
    question: Joi.string().trim().min(1).max(1000).required(),
    options: Joi.array().items(Joi.string().trim().min(1).max(500)).min(2).max(6).required(),
    correctOptionIndex: Joi.number().integer().min(0).max(5).required(),
  }).custom((quiz, helpers) => quiz.correctOptionIndex >= quiz.options.length
    ? helpers.error("any.invalid")
    : quiz)).required(),
});
const estimateRevisionInput = Joi.object({
  previewId: id.required(),
  rows: Joi.array().min(1).max(100).required().items(Joi.object({
    position: Joi.number().integer().min(0).max(99),
    lookup: Joi.string().trim().min(1).max(300),
    externalName: Joi.string().trim().min(1).max(120),
    unit: Joi.string().trim().min(1).max(50),
    quantity: Joi.number().positive().max(1e6).required(),
    unitPrice: Joi.number().min(0).max(1e12),
    note: Joi.string().trim().max(500).allow(""),
  }).xor("position", "lookup", "externalName").unknown(false)),
}).unknown(false);
const acceptanceLinesInput = Joi.object({
  lines: Joi.array().min(1).max(100).items(Joi.object({
    lineIndex: Joi.number().integer().min(0).max(99).required(),
    acceptedQuantity: Joi.number().min(0).max(1_000_000).required(),
    acceptedDetails: Joi.string().max(1000).allow(""),
  }).unknown(false)).required(),
}).unknown(false);
const quotationRevisionInput = Joi.object({
  previewId: id,
  changes: Joi.object().pattern(/^[a-zA-Z][a-zA-Z0-9]*$/, Joi.alternatives().try(
    Joi.number().strict(), Joi.boolean().strict(), Joi.string().max(10000),
  ).allow(null)).min(1).max(40),
  lines: acceptanceLinesInput.extract("lines").optional(),
}).xor("changes", "lines").unknown(false);
const assistantFormSubmission = Joi.object({
  id,
  values: Joi.object().pattern(Joi.string().pattern(/^[A-Za-z0-9_-]+$/).max(160), Joi.alternatives().try(Joi.string().max(12000).allow(""), Joi.number(), Joi.boolean())).max(100).required(),
  referenceSelections: Joi.object().pattern(Joi.string().pattern(/^[A-Za-z0-9_.\[\]-]+$/).max(160), Joi.array().items(Joi.string().trim().min(1).max(300)).min(1).max(100)).max(100),
  skipReferenceKeys: Joi.array().items(Joi.string().pattern(/^[A-Za-z0-9_.\[\]-]+$/).max(160)).max(100),
}).unknown(false);
const assistantAttachmentReference = Joi.object({ id: Joi.string().guid().required(), fileName: Joi.string().trim().min(1).max(255).required() }).unknown(false);
const assistantTurnBody = Joi.object({ regenerate: Joi.object({ answer: Joi.string().min(1).max(100000).required(), occurrence: Joi.number().integer().min(0).max(39).required() }).unknown(false), quotationProducts: Joi.array().min(1).max(100).unique("value").items(Joi.object({ value: Joi.string().trim().max(300).required(), quantity: Joi.number().positive().max(1e6).required(), note: Joi.string().trim().max(500) }).unknown(false)), previewId: id.optional(), conversationId: id, requestId: id, projectId: id.optional(), moduleContext: Joi.string().valid("quotation"), assistantScope: Joi.string().valid("quotation"), mode: Joi.string().valid("work", "qa"), chatModel: Joi.string().valid(...ASSISTANT_CHAT_MODELS.map(model => model.id)), research: Joi.boolean(), deepResearch: Joi.boolean(), legalMode: Joi.boolean(), text: Joi.string().trim().min(1).max(6000), attachment: tableAttachment, conversationUpload: Joi.any(), conversationUploads: Joi.array().min(1).max(maxAssistantConversationImageCount).items(Joi.object({ buffer: Joi.any().required(), fileName: Joi.string().trim().min(1).max(255).required() })), attachmentRefs: Joi.array().max(maxAssistantConversationImageCount).items(assistantAttachmentReference), referenceSelections: Joi.object().pattern(Joi.string().pattern(/^[A-Za-z0-9_.\[\]-]+$/).max(160), Joi.array().items(Joi.string().trim().min(1).max(300)).min(1).max(100)).max(100), skipReferenceKeys: Joi.array().items(Joi.string().pattern(/^[A-Za-z0-9_.\[\]-]+$/).max(160)).max(100), formValues: assistantFormSubmission, workflowSelection: Joi.object({ id, value: id }).unknown(false), trainingContent, quotationRevision: quotationRevisionInput, estimateRevision: estimateRevisionInput, acceptanceLines: acceptanceLinesInput, decision: Joi.object({ id, confirmed: Joi.boolean().required(), password: Joi.string().min(6).max(128) }) }).xor("text", "decision", "referenceSelections", "formValues", "workflowSelection", "trainingContent", "acceptanceLines", "estimateRevision", "quotationRevision").with("regenerate", "text").with("previewId", "text").with("skipReferenceKeys", "referenceSelections").with("attachment", "text").with("conversationUpload", "text").with("conversationUploads", "text").nand("conversationUpload", "conversationUploads").nand("attachment", "conversationUploads");
const validateAssistantTurn = (req: any, res: any, next: any) => validateRequest({ body: Object.prototype.hasOwnProperty.call(req.body || {}, "schemaVersion") ? assistantReadV2Body : assistantTurnBody })(req, res, next);
assistantRouter.get("/turns/:requestId/status", validateRequest({ params: Joi.object({ requestId: id }) }), (req, res, next) => { res.setHeader("Cache-Control", "private, no-store"); next(); }, wrap(req => assistantTurnStatus(req, req.params.requestId)));
assistantRouter.post("/turns/images", parseConversationImagesUpload, validateAssistantTurn, wrap(async (req, res) => {
  if (req.body.mode !== "qa" && process.env.ASSISTANT_BACKGROUND_ENABLED === "true") await assertNoActiveAssistantJob(req, req.body.conversationId);
  return withAssistantChatModel(req, req.body, () => withAssistantResponseCancellation(res, signal => processTurn(req, req.body, { signal })));
}));
assistantRouter.post("/turns", parseConversationFileUpload, validateAssistantTurn, wrap(async (req, res) => {
  if (Object.prototype.hasOwnProperty.call(req.body, "schemaVersion")) {
    await assertNoActiveAssistantJob(req, req.body.conversationId);
    return withAssistantChatModel(req, req.body, () => withAssistantResponseCancellation(res, signal => processProductReadV2Turn(req, req.body, { signal })));
  }
  if (req.body.mode !== "qa" && process.env.ASSISTANT_BACKGROUND_ENABLED === "true" && await hasCompleteFeatures(req.user?.companyCode)) {
    const cancellation = String(req.body.text || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi,"d").toLowerCase().trim();
    if (/^(?:dung|huy)(?:\s+(?:lai|tac vu|yeu cau))?[.!?]*$/.test(cancellation)) {
      const stopped=await cancelConversationAssistantJob(req,req.body.conversationId);
      if (stopped) return stopped;
    }
    if ((req.body.text || req.body.decision) && !req.body.attachment && !req.body.conversationUpload && !req.body.conversationUploads?.length) return submitAssistantJob(req, req.body);
    await assertNoActiveAssistantJob(req, req.body.conversationId);
  }
  return withAssistantChatModel(req, req.body, () => withAssistantResponseCancellation(res, signal => {
    const work = processTurn(req, req.body, { signal });
    return req.body.legalMode === true && req.body.mode === "qa"
      ? legalTurnResponse(work, () => assistantTurnStatus(req, req.body.requestId))
      : work;
  }));
}));
assistantRouter.post("/jobs", (req: any, res: any, next: any) => Object.prototype.hasOwnProperty.call(req.body || {}, "schemaVersion")
  ? res.status(400).json({ success: false, message: "V2 hiện chỉ hỗ trợ đường trực tiếp, chưa hỗ trợ tác vụ nền." }) : next(),
  validateRequest({ body: assistantTurnBody }), wrap(req => submitAssistantJob(req, req.body)));
assistantRouter.get("/jobs/:requestId", validateRequest({ params: Joi.object({requestId:id}) }), wrap(req => assistantJobStatus(req, req.params.requestId)));
assistantRouter.post("/jobs/:requestId/cancel", validateRequest({ params: Joi.object({requestId:id}) }), wrap(req => cancelAssistantJob(req, req.params.requestId)));
assistantRouter.get("/speech/voices", wrap(() => listSpeechVoices()));
assistantRouter.post("/speech", expensiveApiRateLimiter, validateRequest({ body: Joi.object({ provider: Joi.string().valid("vbee"), text: Joi.string().trim().min(1).max(12000).required(), voice: Joi.string().trim().min(2).max(80).pattern(/^[a-z0-9][a-z0-9_-]*$/i), controls: Joi.object({ speed: Joi.number().min(0.5).max(2), pausePeriod: Joi.number().min(0).max(3), pauseComma: Joi.number().min(0).max(3), pauseSemicolon: Joi.number().min(0).max(3), pauseNewline: Joi.number().min(0).max(3) }) }) }), async (req: any, res: any) => {
  const controller = new AbortController();
  const abortOnClose = () => { if (!res.writableEnded) controller.abort(); };
  res.once("close", abortOnClose);
  try {
    const audio = await synthesizeVietnameseSpeech(req.body.text, controller.signal, req.body.voice, req.body.controls, req.body.provider);
    if (controller.signal.aborted) return;
    if (!req.user?.companyCode || !req.user.id) throw new AssistantError("Cần chọn doanh nghiệp để lưu audio vào iGen Drive.", 403);
    await saveGeneratedFileBufferToIgenDrive({
      companyCode: req.user.companyCode,
      userId: req.user.id,
      userName: req.user.email,
      sourceKey: `assistant-studio:speech:${randomUUID()}`,
      sourceModule: "AI Studio",
      name: `AI-Studio-audio-${Date.now()}.mp3`,
      mimeType: "audio/mpeg",
      buffer: audio,
    });
    res.setHeader("Content-Type", "audio/mpeg");
    res.setHeader("Cache-Control", "no-store");
    return res.send(audio);
  } catch (error) {
    if (controller.signal.aborted) return;
    if (!(error instanceof AssistantError)) console.error("[assistant speech]", error);
    return res.status(error instanceof AssistantError ? error.status : 500).json({ success: false, message: error instanceof AssistantError ? error.message : "Không thể tạo giọng nói lúc này." });
  } finally {
    res.off("close", abortOnClose);
  }
});
