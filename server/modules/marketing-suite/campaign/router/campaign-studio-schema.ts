import Joi from "joi";
import { campaignVideoModels, campaignVideoResolutions } from "../../../../../shared/marketing-suite/campaign-studio";
import { assistantImageAspectRatios, assistantImageTiers } from "../../../../../src/shared/assistant-image-generation";
import { createAvatarVideoSchema } from "../../shared/router/avatar-video-schema";
import { createProjectSchema } from "../../../../validation/opusclip.validation";
import { assistantChartTypes } from "../../../../../src/shared/assistant-chart";

const ref = (kind: string) => Joi.object({
  kind: Joi.string().valid(kind).required(), id: Joi.string().hex().length(24),
  name: Joi.string().max(255).required(), mime: Joi.string().max(150).required(),
});
const post = Joi.number().integer().min(1).max(450).required();
const original = Joi.string().valid("original").required();
const prompt = Joi.string().trim().max(10000);

export const studioPlansSchema = Joi.array().min(1).max(450).unique("post").items(Joi.alternatives().try(
  Joi.object({
    post: Joi.number().integer().min(1).max(450).required(),
    tool: Joi.string().valid("image", "infographic").required(),
    refs: Joi.array().max(1).items(ref("image")),
    count: Joi.number().integer().min(1).max(4),
    layout: Joi.string().max(100), instruction: Joi.string().max(10000),
    tier: Joi.string().valid(...assistantImageTiers).required(),
    ratio: Joi.string().valid(...assistantImageAspectRatios).required(),
    prompt: Joi.string().trim().max(2000).optional(),
  }),
  Joi.object({
    post: Joi.number().integer().min(1).max(450).required(),
    tool: Joi.string().valid("video").required(),
    refs: Joi.array().max(9).items(ref("image"), ref("video")),
    model: Joi.string().valid(...campaignVideoModels).required(),
    duration: Joi.number().integer().min(3).max(15).required(),
    resolution: Joi.string().valid(...campaignVideoResolutions).required(),
    ratio: Joi.string().valid("9:16", "16:9").required(),
    prompt: Joi.string().trim().max(10000).optional(),
  }),
  Joi.object({ post, tool: Joi.valid("edit-image").required(), ratio: original, prompt: prompt.min(3).required(),
    mode: Joi.valid("custom", "erase", "remove-background", "change-background", "enhance").required(),
    refs: Joi.array().length(1).items(ref("image")).required() }),
  Joi.object({ post, tool: Joi.valid("chart").required(), ratio: original, prompt,
    chartType: Joi.valid(...assistantChartTypes).required(), refs: Joi.array().length(1).items(ref("data")).required() }),
  Joi.object({ post, tool: Joi.valid("ai-presenter").required(), ratio: Joi.valid("9:16","16:9","1:1").required(),
    avatar: createAvatarVideoSchema.body.keys({ cardId: Joi.forbidden(), aspectRatio: Joi.valid(Joi.ref("...ratio")).required() }).required() }),
  Joi.object({ post, tool: Joi.valid("long-to-short").required(), ratio: Joi.valid("9:16").required(),
    clip: createProjectSchema.body.keys({ videoUrl: Joi.string().uri({ scheme: ["https"] }).required() }).required() }),
  Joi.object({ post, tool: Joi.valid("image-motion").required(), ratio: original, prompt,
    refs: Joi.array().ordered(ref("image").required(), ref("video").required()).length(2).required(),
    motion: Joi.object({ modelName: Joi.valid("kling-v2-6","kling-v3").required(), mode: Joi.valid("std","pro").required(),
      characterOrientation: Joi.valid("image","video").required(), keepOriginalSound: Joi.boolean().required(),
      videoDuration: Joi.number().positive().max(31) }).required() })
));
