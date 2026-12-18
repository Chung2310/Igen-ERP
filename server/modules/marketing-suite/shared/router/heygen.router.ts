/* eslint-disable @typescript-eslint/no-explicit-any */
import { Router } from "express";
import Joi from "joi";
import multer from "multer";
import { heygenController } from "../controller/heygen.controller";
import { requireAuth, requirePermission } from "../middleware/auth";
import { validateRequest } from "../../../../middleware/validation";
import { HEYGEN_ASSET_KINDS } from "../model/company-heygen-asset.model";

export const heygenRouter = Router();

const heygenAssetUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024, files: 1, fields: 4, fieldSize: 1024 },
}).single("file");

const heygenAssetSchema = {
  body: Joi.object({ kind: Joi.string().valid(...HEYGEN_ASSET_KINDS).required() }),
};

const heygenAssetKindQuerySchema = {
  query: Joi.object({ kind: Joi.string().valid(...HEYGEN_ASSET_KINDS).optional() }),
};

const heygenAssetIdSchema = {
  params: Joi.object({ assetId: Joi.string().trim().min(1).max(255).required() }),
};

const createAvatarSchema = {
  body: Joi.object({
    type: Joi.string().valid("photo", "digital_twin", "prompt").required(),
    name: Joi.string().trim().min(1).max(120).required(),
    fileAssetId: Joi.string().trim().max(255).optional(),
    prompt: Joi.string().trim().max(1000).optional(),
    avatarGroupId: Joi.string().trim().max(255).optional(),
    avatarId: Joi.string().trim().max(255).optional(),
    referenceImageAssetIds: Joi.array().items(Joi.string().trim().max(255)).max(3).optional(),
    aspectRatio: Joi.string().valid("auto", "16:9", "9:16", "1:1", "4:5", "5:4").optional(),
    idempotencyKey: Joi.string().pattern(/^[A-Za-z0-9_:.-]{1,255}$/).required(),
  }).custom((value, helpers) => {
    if (value.type === "prompt" && !String(value.prompt || "").trim()) return helpers.message({ custom: '"prompt" is required for prompt avatar' });
    if (value.type !== "prompt" && !String(value.fileAssetId || "").trim()) return helpers.message({ custom: '"fileAssetId" is required for photo and digital twin avatars' });
    return value;
  }),
};

const createVoiceSchema = {
  body: Joi.object({
    mode: Joi.string().valid("instant", "professional").required(),
    name: Joi.string().trim().min(1).max(120).required(),
    language: Joi.string().trim().max(50).optional(),
    audioAssetIds: Joi.array().items(Joi.string().trim().max(255)).min(1).max(10).required(),
    idempotencyKey: Joi.string().pattern(/^[A-Za-z0-9_:.-]{1,255}$/).required(),
  }).custom((value, helpers) => {
    if (value.mode === "instant" && value.audioAssetIds.length !== 1) return helpers.message({ custom: '"audioAssetIds" must contain exactly one file for instant voice' });
    return value;
  }),
};

const voiceIdParamSchema = {
  params: Joi.object({ voiceId: Joi.string().trim().min(1).max(255).required() }),
};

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
    captionStyle: Joi.object({
      presetId: Joi.string().max(80).optional(),
      fontFamily: Joi.string().max(200).optional(),
      fontSize: Joi.number().min(12).max(96).optional(),
      primaryColor: Joi.string().max(30).optional(),
      secondaryColor: Joi.string().max(30).optional(),
      backgroundColor: Joi.string().max(30).optional(),
      backgroundOpacity: Joi.number().min(0).max(1).optional(),
      outlineColor: Joi.string().max(30).optional(),
      outlineWidth: Joi.number().min(0).max(10).optional(),
      uppercase: Joi.boolean().optional(),
      italic: Joi.boolean().optional(),
      bold: Joi.boolean().optional(),
      borderStyle: Joi.number().valid(1, 3).optional(),
      positionX: Joi.number().min(0).max(100).optional(),
      positionY: Joi.number().min(0).max(100).optional(),
    }).optional(),
    usePersonalVoice: Joi.boolean().optional(),
    avatarBackground: Joi.string().valid("customize", "remove", "color").optional(),
    backgroundColor: Joi.string().allow("").optional(),
    backgroundAssetId: Joi.string().trim().max(255).optional(),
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

const avatarGroupParamSchema = {
  params: Joi.object({ groupId: Joi.string().trim().min(1).max(200).required() }),
};

const updateAvatarGroupSchema = {
  params: Joi.object({ groupId: Joi.string().trim().min(1).max(200).required() }),
  body: Joi.object({
    name: Joi.string().trim().min(1).max(120).optional(),
  }),
};

const createAvatarConsentSchema = {
  params: Joi.object({ groupId: Joi.string().trim().min(1).max(200).required() }),
  body: Joi.object({
    idempotencyKey: Joi.string().pattern(/^[A-Za-z0-9_:.\-]{1,255}$/).required(),
    rerouteUrl: Joi.string().uri({ scheme: ["http", "https"] }).max(2000).optional(),
  }),
};

const avatarGroupDefaultVoiceSchema = {
  params: Joi.object({ groupId: Joi.string().trim().min(1).max(200).required() }),
  body: Joi.object({ voiceId: Joi.string().trim().min(1).max(255).required() }),
};

const avatarGroupDefaultSceneSchema = {
  params: Joi.object({ groupId: Joi.string().trim().min(1).max(200).required() }),
  body: Joi.object({ sceneAssetId: Joi.string().trim().max(255).allow("").required() }),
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

const avatarLookIdParamSchema = {
  params: Joi.object({ lookId: Joi.string().trim().min(1).max(200).required() }),
};

const avatarLookImageSchema = {
  params: Joi.object({ lookId: Joi.string().trim().min(1).max(200).required() }),
  query: Joi.object({ url: Joi.string().uri({ scheme: ["http", "https"] }).max(2000).optional() }),
};

const moveAvatarLookSchema = {
  params: Joi.object({ lookId: Joi.string().trim().min(1).max(200).required() }),
  body: Joi.object({
    targetGroupId: Joi.string().trim().max(200).allow("").optional(),
    newAvatarName: Joi.string().trim().max(120).allow("").optional(),
    imageUrl: Joi.string().uri({ scheme: ["http", "https"] }).max(2000).optional(),
    lookName: Joi.string().trim().max(120).allow("").optional(),
    idempotencyKey: Joi.string().pattern(/^[A-Za-z0-9_:.\-]{1,255}$/).required(),
  }).or("targetGroupId", "newAvatarName"),
};

heygenRouter.get("/library", requireAuth as any, requirePermission("marketing:read") as any, heygenController.getLibrary);
heygenRouter.get("/assets", requireAuth as any, requirePermission("marketing:read") as any, validateRequest(heygenAssetKindQuerySchema), heygenController.listAssets);
heygenRouter.post("/assets", requireAuth as any, requirePermission("marketing:manage") as any, heygenAssetUpload, validateRequest(heygenAssetSchema), heygenController.uploadAsset);
heygenRouter.delete("/assets/:assetId", requireAuth as any, requirePermission("marketing:manage") as any, validateRequest(heygenAssetIdSchema), heygenController.deleteSceneAsset);
heygenRouter.post("/avatars", requireAuth as any, requirePermission("marketing:manage") as any, validateRequest(createAvatarSchema), heygenController.createAvatar);
heygenRouter.get("/avatar-looks/:lookId/prompt", requireAuth as any, requirePermission("marketing:read") as any, validateRequest(avatarLookIdParamSchema), heygenController.getAvatarLookPrompt);
heygenRouter.get("/avatar-looks/:lookId/image", requireAuth as any, requirePermission("marketing:read") as any, validateRequest(avatarLookImageSchema), heygenController.getAvatarLookImage);
const generateVideoScriptSchema = {
  body: Joi.object({
    topic: Joi.string().trim().min(2).max(1000).required(),
    avatarName: Joi.string().trim().max(120).optional().allow(""),
    existingScript: Joi.string().trim().max(3000).optional().allow(""),
  }),
};

const generateLookStudioSchema = {
  body: Joi.object({
    prompt: Joi.string().trim().max(1500).allow("").optional(),
    referenceImageUrl: Joi.string().uri({ scheme: ["http", "https"] }).max(2000).allow("").optional(),
    referenceImageDataUrl: Joi.string().pattern(/^data:image\/(jpeg|jpg|png|webp);base64,/i).max(16_000_000).allow("").optional(),
    outfitImageDataUrl: Joi.string().pattern(/^data:image\/(jpeg|jpg|png|webp);base64,/i).max(16_000_000).allow("").optional(),
    backgroundImageDataUrl: Joi.string().pattern(/^data:image\/(jpeg|jpg|png|webp);base64,/i).max(16_000_000).allow("").optional(),
    aspectRatio: Joi.string().valid("16:9", "9:16").optional(),
    avatarName: Joi.string().trim().max(120).allow("").optional(),
  }),
};

heygenRouter.delete("/avatar-looks/:lookId", requireAuth as any, requirePermission("marketing:manage") as any, validateRequest(avatarLookIdParamSchema), heygenController.deleteAvatarLook);
heygenRouter.post("/avatar-looks/:lookId/move", requireAuth as any, requirePermission("marketing:manage") as any, validateRequest(moveAvatarLookSchema), heygenController.moveAvatarLook);
const saveErpLookSchema = {
  body: Joi.object({
    groupId: Joi.string().trim().min(1).max(200).required(),
    name: Joi.string().trim().min(1).max(120).required(),
    imageDataUrl: Joi.string().pattern(/^data:image\/(jpeg|jpg|png|webp);base64,/i).max(16_000_000).allow("").optional(),
    imageUrl: Joi.string().uri({ scheme: ["http", "https"] }).max(2000).allow("").optional(),
    prompt: Joi.string().trim().max(1500).allow("").optional(),
  }).or("imageDataUrl", "imageUrl"),
};

heygenRouter.post("/scripts/generate", requireAuth as any, requirePermission("marketing:manage") as any, validateRequest(generateVideoScriptSchema), heygenController.generateVideoScript);
heygenRouter.post("/look-studio/generate", requireAuth as any, requirePermission("marketing:manage") as any, validateRequest(generateLookStudioSchema), heygenController.generateLookStudioImage);
heygenRouter.post("/erp-looks", requireAuth as any, requirePermission("marketing:manage") as any, validateRequest(saveErpLookSchema), heygenController.saveErpLook);
heygenRouter.post("/voices", requireAuth as any, requirePermission("marketing:manage") as any, validateRequest(createVoiceSchema), heygenController.createVoice);
heygenRouter.get("/voices/:voiceId/status", requireAuth as any, requirePermission("marketing:read") as any, validateRequest(voiceIdParamSchema), heygenController.getVoiceStatus);
heygenRouter.get("/avatar-groups", requireAuth as any, requirePermission("marketing:read") as any, heygenController.getAvatarGroups);
heygenRouter.patch("/avatar-groups/:groupId", requireAuth as any, requirePermission("marketing:manage") as any, validateRequest(updateAvatarGroupSchema), heygenController.updateAvatarGroup);
heygenRouter.delete("/avatar-groups/:groupId", requireAuth as any, requirePermission("marketing:manage") as any, validateRequest(avatarGroupParamSchema), heygenController.deleteAvatarGroup);
heygenRouter.patch("/avatar-groups/:groupId/default-voice", requireAuth as any, requirePermission("marketing:manage") as any, validateRequest(avatarGroupDefaultVoiceSchema), heygenController.setAvatarDefaultVoice);
heygenRouter.patch("/avatar-groups/:groupId/default-scene", requireAuth as any, requirePermission("marketing:manage") as any, validateRequest(avatarGroupDefaultSceneSchema), heygenController.setAvatarDefaultScene);
heygenRouter.post("/avatar-groups/:groupId/consent", requireAuth as any, requirePermission("marketing:manage") as any, validateRequest(createAvatarConsentSchema), heygenController.createAvatarConsent);
heygenRouter.post("/avatars/remove-background-preview", requireAuth as any, requirePermission("marketing:read") as any, validateRequest(removeBackgroundPreviewSchema), heygenController.removeAvatarBackgroundPreview);
heygenRouter.post("/audio/speech-to-speech", requireAuth as any, requirePermission("marketing:manage") as any, uploadMirrorAudio.single("audio"), heygenController.speechToSpeech);
heygenRouter.post("/audio/transcribe", requireAuth as any, requirePermission("marketing:manage") as any, uploadMirrorAudio.single("audio"), heygenController.transcribeAudio);
heygenRouter.post("/audio/tts", requireAuth as any, requirePermission("marketing:manage") as any, validateRequest(previewVoiceTtsSchema), heygenController.previewVoiceTts);
heygenRouter.post("/webhook", heygenController.receiveWebhook);
heygenRouter.post("/videos", requireAuth as any, requirePermission("marketing:manage") as any, validateRequest(createAvatarVideoSchema), heygenController.createAvatarVideo);
heygenRouter.post("/videos/:videoId/status", requireAuth as any, requirePermission("marketing:read") as any, validateRequest(videoIdParamSchema), heygenController.getVideoStatus);
heygenRouter.get("/videos/:videoId/download", requireAuth as any, requirePermission("marketing:read") as any, validateRequest(videoIdParamSchema), heygenController.downloadVideo);
heygenRouter.get("/history", requireAuth as any, requirePermission("marketing:read") as any, heygenController.getVideoHistory);
heygenRouter.delete("/history/:id", requireAuth as any, requirePermission("marketing:manage") as any, validateRequest(deleteHistorySchema), heygenController.deleteVideoHistory);
heygenRouter.post("/avatar-setup/orders", requireAuth as any, requirePermission("marketing:manage") as any, heygenController.createAvatarSetupOrder);
heygenRouter.get("/avatar-setup/orders/:orderId", requireAuth as any, requirePermission("marketing:read") as any, validateRequest(avatarSetupOrderSchema), heygenController.getAvatarSetupOrder);
