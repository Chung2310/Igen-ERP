/* eslint-disable @typescript-eslint/no-explicit-any */
import { Router } from "express";
import Joi from "joi";
import multer from "multer";
import { heygenController } from "../controller/heygen.controller";
import { requireAuth, requirePermission } from "../middleware/auth";
import { validateRequest } from "../../../../middleware/validation";

export const heygenRouter = Router();

const uploadMirrorAudio = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 100 * 1024 * 1024 },
});

const createAvatarVideoSchema = {
  body: Joi.object({
    avatarId: Joi.string().required(),
    voiceId: Joi.string().allow("").optional(),
    audioUrl: Joi.string().uri().allow("").optional(),
    audioRecordId: Joi.string().allow("").optional(),
    motionText: Joi.string().allow("").optional(),
    expressiveMotion: Joi.boolean().optional(),
    voiceSettings: Joi.object({
      engine: Joi.string().valid("heygen", "elevenlabs").optional(),
      model: Joi.string().allow("").optional(),
      speed: Joi.number().min(0.5).max(1.5).optional(),
      volume: Joi.number().min(0).max(100).optional(),
      language: Joi.string().allow("").optional(),
      accent: Joi.string().allow("").optional(),
      similarity: Joi.number().min(0).max(3).optional(),
      tone: Joi.string().allow("").optional(),
      expressiveness: Joi.number().min(0).max(1).optional(),
      pitch: Joi.number().min(-12).max(12).optional(),
      intonation: Joi.number().min(0.5).max(1.5).optional(),
      stability: Joi.string().valid("creative", "natural", "robust").optional(),
      deliveryMode: Joi.string().valid("none", "enhance", "direct", "mirror").optional(),
      deliveryPreset: Joi.string().allow("").optional(),
      deliveryPrompt: Joi.string().allow("").optional(),
      applyDeliveryToAllScenes: Joi.boolean().optional(),
    }).optional(),
    inputText: Joi.string().allow("").optional(),
    aspectRatio: Joi.string().valid("16:9", "9:16", "1:1").optional(),
    resolution: Joi.string().valid("720p", "1080p", "4k").optional(),
    engineType: Joi.string().valid("heygen-avatar-6", "heygen-avatar-6-turbo", "avatar_v", "avatar_iv", "avatar_iii").optional(),
    title: Joi.string().allow("").optional(),
    description: Joi.string().allow("").optional(),
    enableCaption: Joi.boolean().optional(),
    usePersonalVoice: Joi.boolean().optional(),
    avatarBackground: Joi.string().valid("customize", "remove", "color").optional(),
    backgroundColor: Joi.string().allow("").optional(),
    avatarLayout: Joi.string().valid("original", "circle").optional(),
    cardId: Joi.string().allow("").optional(),
  }).custom((value, helpers) => {
    if (value.engineType === "avatar_iii") {
      if (!String(value.inputText || "").trim()) {
        return helpers.message({ custom: '"inputText" is required for avatar_iii engine' });
      }
      return value;
    }
    const hasTextToVoice = Boolean(String(value.inputText || "").trim()) && Boolean(String(value.voiceId || "").trim());
    if (hasTextToVoice) {
      return value;
    }
    const hasAudio = Boolean(String(value.audioUrl || "").trim()) || Boolean(String(value.audioRecordId || "").trim());
    if (!hasAudio) {
      return helpers.error("any.invalid");
    }

    return value;
  }, "audio validation"),
};

const videoIdParamSchema = {
  params: Joi.object({
    videoId: Joi.string().required(),
  }),
};

const deleteHistorySchema = {
  params: Joi.object({
    id: Joi.string().required(),
  }),
};

const avatarSetupOrderSchema = {
  params: Joi.object({ orderId: Joi.string().hex().length(24).required() }),
};

const removeBackgroundPreviewSchema = {
  body: Joi.object({
    avatarId: Joi.string().required(),
    imageUrl: Joi.string().uri({ scheme: ["http", "https"] }).required(),
  }),
};

const previewVoiceTtsSchema = {
  body: Joi.object({
    voiceId: Joi.string().required(),
    text: Joi.string().allow("").max(4000).optional(),
    engine: Joi.string().valid("heygen", "elevenlabs").optional(),
    model: Joi.string().allow("").optional(),
    language: Joi.string().allow("").optional(),
    speed: Joi.number().min(0.5).max(1.5).optional(),
  }),
};

heygenRouter.get("/library", requireAuth as any, requirePermission("marketing:read") as any, heygenController.getLibrary);
heygenRouter.post("/avatars/remove-background-preview", requireAuth as any, requirePermission("marketing:read") as any, validateRequest(removeBackgroundPreviewSchema), heygenController.removeAvatarBackgroundPreview);
heygenRouter.post("/audio/speech-to-speech", requireAuth as any, requirePermission("marketing:manage") as any, uploadMirrorAudio.single("audio"), heygenController.speechToSpeech);
heygenRouter.post("/audio/tts", requireAuth as any, requirePermission("marketing:manage") as any, validateRequest(previewVoiceTtsSchema), heygenController.previewVoiceTts);
heygenRouter.post("/webhook", heygenController.receiveWebhook);
heygenRouter.post("/videos", requireAuth as any, requirePermission("marketing:manage") as any, validateRequest(createAvatarVideoSchema), heygenController.createAvatarVideo);
heygenRouter.post("/videos/:videoId/status", requireAuth as any, requirePermission("marketing:read") as any, validateRequest(videoIdParamSchema), heygenController.getVideoStatus);
heygenRouter.get("/history", requireAuth as any, requirePermission("marketing:read") as any, heygenController.getVideoHistory);
heygenRouter.delete("/history/:id", requireAuth as any, requirePermission("marketing:manage") as any, validateRequest(deleteHistorySchema), heygenController.deleteVideoHistory);
heygenRouter.post("/avatar-setup/orders", requireAuth as any, requirePermission("marketing:manage") as any, heygenController.createAvatarSetupOrder);
heygenRouter.get("/avatar-setup/orders/:orderId", requireAuth as any, requirePermission("marketing:read") as any, validateRequest(avatarSetupOrderSchema), heygenController.getAvatarSetupOrder);
