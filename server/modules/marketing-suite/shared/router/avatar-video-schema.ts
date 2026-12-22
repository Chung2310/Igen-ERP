import Joi from "joi";

export const createAvatarVideoSchema = {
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
