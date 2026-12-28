import { plannerDraftRouter } from "./planner-draft.router";
import { MIN_CAMPAIGN_BRIEF_LENGTH } from "../../../../../shared/marketing-suite/campaign-brief";
import { filterCustomFields } from "../../../../middleware/custom-field-access";
import { hasCompleteFeatures } from "../../../../service/erp-features";
import { uploadReference } from "../service/campaign-studio-references";
import type { AuthenticatedRequest } from "../../shared/middleware/auth";
import { raw, Router, type RequestHandler } from "express";
import Joi from "joi";
import { studioPlansSchema } from "./campaign-studio-schema";
import { renderWeb } from "./igencut-render.router";
import { marketingCampaignController } from "../controller/marketing-campaign.controller.ts";
import { requireAuth, requirePermission } from "../../shared/middleware/auth";
import { validateRequest } from "../../../../middleware/validation";

export const marketingCampaignRouter = Router();

const studioAccess: RequestHandler = async (req, res, next) => {
  const tools = new Set(req.body.studioPlans?.map((plan: { tool: string }) => plan.tool));
  try {
    if (tools.has("chart") && !await hasCompleteFeatures((req as AuthenticatedRequest).user?.companyCode)) {
      res.status(403).json({ status: "error", message: "Tài khoản chưa được cấp quyền tạo biểu đồ." });
      return;
    }
    if (["ai-presenter", "long-to-short", "image-motion"].some(tool => tools.has(tool))) {
      requirePermission("marketing:manage")(req as AuthenticatedRequest, res, next);
    } else next();
  } catch (error) { next(error); }
};


const postUrls = Joi.array().items(Joi.string().uri({ scheme: ["https"] }).max(2048)).min(1).max(10).unique().required();

const createSchema = {
  body: Joi.object({
    sourceBrief: Joi.string().trim().min(MIN_CAMPAIGN_BRIEF_LENGTH).max(30000).required(),
    campaignType: Joi.string().valid("single", "campaign").default("campaign"),
    startDate: Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/).required(),
    endDate: Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/).required(),
    postsPerDay: Joi.number().integer().min(1).max(5).required(),
    postingTimes: Joi.array().items(Joi.string().pattern(/^([01]\d|2[0-3]):[0-5]\d$/)).min(1).max(5).required(),
    timezone: Joi.string().max(100).default("Asia/Ho_Chi_Minh"),
    platforms: Joi.array().items(Joi.string().valid("Facebook", "TikTok", "Zalo")).min(1).required(),
    integrationIds: Joi.object({
      Facebook: Joi.alternatives().try(Joi.string().allow(""), Joi.array().items(Joi.string().allow(""))),
      Zalo: Joi.alternatives().try(Joi.string().hex().length(24), Joi.array().items(Joi.string().hex().length(24)).unique().min(1)),
      TikTok: Joi.alternatives().try(Joi.string().allow(""), Joi.array().items(Joi.string().allow(""))),
    }).default({}),
    candidateCount: Joi.number().integer().min(2).max(5).default(3),
    generationLeadMinutes: Joi.number().integer().min(15).max(1440).default(60),
    verificationLeadMinutes: Joi.number().integer().min(5).max(180).default(15),
    latePublishWindowMinutes: Joi.number().integer().min(0).max(1440).default(30),
    minimumScore: Joi.number().integer().min(0).max(100).default(80),
    mediaPolicy: Joi.string().valid("text", "image", "video", "auto").default("auto"),
    captionMode: Joi.string()
      .valid("none", "speech", "context", "combined")
      .default("none"),
    qualityMode: Joi.string().valid("premium", "budget").default("premium"),
    publishMode: Joi.string().valid("auto", "manual").default("manual"),
    studioPlans: studioPlansSchema,
    studioPrompts: Joi.array().max(450).items(Joi.object({
      post: Joi.number().integer().min(1).max(450).required(),
      image: Joi.string().trim().min(3).max(2000),
      video: Joi.string().trim().min(3).max(10000),
    }).or("image", "video")).unique("post"),
    studioFilePosts: Joi.array().items(Joi.number().integer().min(1).max(450)).unique().max(450).optional(),
    aiMediaTypes: Joi.array().items(Joi.string().valid("image", "video")).min(1).max(450).optional(),
    studioImageRatio: Joi.string().valid("1:1", "9:16", "16:9").optional(),
    imageMode: Joi.string().valid("ai", "real", "order").default("ai"),
    publishNow: Joi.boolean().default(false),
    publishOnLaunch: Joi.boolean().default(false),
    renderVideos: Joi.array().max(450).items(Joi.object({
      posts: Joi.array().items(Joi.number().integer().min(1)).unique().min(1).max(450).required(),
      style: Joi.string().max(100).required(), notes: Joi.string().trim().allow("").max(3000).default(""),
      openingImageId: Joi.string().pattern(/^[a-f0-9]{24}$/i),
      sourceId: Joi.string().pattern(/^[a-f0-9]{24}$/i),
      aspectRatio: Joi.string().valid("9:16", "16:9"),
      clipId: Joi.string().pattern(/^[a-f0-9]{24}$/i).optional(),
      targetDevice: Joi.string().guid().optional(),
    })).optional(),
    initialVideoUrl: Joi.string().uri({ scheme: ["https"] }).max(2048).optional(),
    initialMediaUrls: Joi.array().max(450).items(Joi.string().uri({ scheme: ["https"] }).max(2048)).optional(),
    postMedia: Joi.array().max(450).items(Joi.object({
      post: Joi.number().integer().min(1).max(450).required(), urls: postUrls,
    })).unique("post"),
    googleDriveFolderUrl: Joi.string().allow("").optional(),
    customSchedule: Joi.object().optional(),
    images: Joi.array().items(Joi.string()).optional(),
    apifySources: Joi.array().items(Joi.string().valid("google", "facebook", "tiktok")).min(1).max(3).default(["google", "facebook", "tiktok"]),
    rules: Joi.object({
      requiredCta: Joi.string().allow(""),
      requiredHashtags: Joi.array().items(Joi.string()),
      forbiddenTerms: Joi.array().items(Joi.string()),
      allowTextOnlyFallback: Joi.boolean(),
    }).default({}),
  }),
};

const updateContentSchema = {
  body: Joi.object({
    title: Joi.string().trim().max(500).optional(),
    bodyText: Joi.string().trim().max(10000).optional(),
    outline: Joi.string().trim().max(5000).allow("").optional(),
    mediaPrompt: Joi.string().trim().max(5000).allow("").optional(),
  }),
};

const replaceImageSchema = {
  body: Joi.object({
    image: Joi.string().required(),
  }),
};

const objectId = Joi.string().pattern(/^[0-9a-fA-F]{24}$/).required();

const tiktokPublishOptionsSchema = Joi.object({
  caption: Joi.string().allow("").max(2200).required(),
  privacyLevel: Joi.string().valid("PUBLIC_TO_EVERYONE", "MUTUAL_FOLLOW_FRIENDS", "FOLLOWER_OF_CREATOR", "SELF_ONLY").required(),
  allowComment: Joi.boolean().required(),
  allowDuet: Joi.boolean().required(),
  allowStitch: Joi.boolean().required(),
  brandContentToggle: Joi.boolean().required(),
  brandContent: Joi.boolean().required(),
  brandOrganic: Joi.boolean().required(),
  isAigc: Joi.boolean().required(),
  videoDurationSeconds: Joi.number().positive().required(),
  consentAccepted: Joi.boolean().valid(true).required(),
});

const tiktokBatchPublishOptionsSchema = tiktokPublishOptionsSchema.keys({
  caption: Joi.forbidden(),
  videoDurationSeconds: Joi.forbidden(),
});

const slotPublishSchema = {
  params: Joi.object({ id: objectId, slotId: objectId }),
  body: Joi.object({
    tiktokPublishOptions: tiktokPublishOptionsSchema.optional(),
  }),
};

const tiktokBatchApproveSchema = {
  params: Joi.object({ id: objectId }),
  body: Joi.object({
    slotIds: Joi.array().items(objectId).min(1).max(100).unique().required(),
    tiktokPublishOptions: tiktokBatchPublishOptionsSchema.required(),
    videoDurations: Joi.object()
      .pattern(/^[0-9a-fA-F]{24}$/, Joi.number().positive().required())
      .min(1)
      .required(),
  }),
};

const calendarSchema = {
  query: Joi.object({
    startDate: Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/).required(),
    endDate: Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/).required(),
  }),
};

const assistantSummarySchema = {
  query: Joi.object({
    search: Joi.string().trim().max(100).allow(""),
    status: Joi.string().valid("draft", "active", "paused", "completed", "cancelled", "failed").allow(""),
    page: Joi.number().integer().min(1).max(100).default(1),
    limit: Joi.number().integer().min(1).max(100).default(10),
  }),
};

const assistantAnalyticsSchema = {
  query: Joi.object({
    campaignId: objectId,
    startDate: Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/).required(),
    endDate: Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/).required(),
    platform: Joi.string().valid("Facebook", "TikTok", "Zalo").optional(),
  }),
};

const assetOrderAssistantSummarySchema = {
  params: Joi.object({ id: objectId }),
  query: Joi.object({
    search: Joi.string().trim().max(100).allow(""),
    status: Joi.string().valid("draft", "needs_assets", "ready", "bulk_queued", "completed", "cancelled").allow(""),
    limit: Joi.number().integer().min(1).max(100).default(20),
  }),
};

const assetOrderAIJobAssistantSummarySchema = {
  params: Joi.object({ id: objectId }),
  query: Joi.object({
    status: Joi.string().valid("queued", "processing", "completed", "partial", "failed", "cancelled").allow(""),
    limit: Joi.number().integer().min(1).max(100).default(20),
  }),
};

const sheetDataType = Joi.string().valid(
  "short_text", "long_text", "number", "currency", "date", "datetime",
  "select", "multi_select", "url", "media_url", "boolean"
);
const sheetColumnBody = Joi.object({
  key: Joi.string().trim().max(100).optional(),
  label: Joi.string().trim().min(1).max(100).required(),
  dataType: sheetDataType.required(),
  required: Joi.boolean().default(false),
  options: Joi.array().items(Joi.string().trim().max(200)).max(100).default([]),
  defaultValue: Joi.any().optional(),
  fieldPolicy: Joi.string().valid("input", "constraint", "approved_override", "note").default("input"),
  ai: Joi.object({
    enabled: Joi.boolean().default(true),
    instruction: Joi.string().allow("").max(2000),
    allowedSources: Joi.array().items(Joi.string().valid("row", "campaign", "knowledge")).min(1).max(3),
    sensitiveBusinessField: Joi.boolean().default(false),
    knowledgeDocumentTypes: Joi.array().items(Joi.string().max(100)).max(20),
  }).default({}),
  display: Joi.object({ width: Joi.number().integer().min(80).max(800) }).default({}),
});
const updateSheetColumnSchema = {
  params: Joi.object({ id: objectId, columnId: Joi.string().required() }),
  body: Joi.object({
    label: Joi.string().trim().min(1).max(100),
    required: Joi.boolean(),
    options: Joi.array().items(Joi.string().trim().max(200)).max(100),
    fieldPolicy: Joi.string().valid("input", "constraint", "approved_override", "note"),
    ai: Joi.object({
      enabled: Joi.boolean(),
      instruction: Joi.string().allow("").max(2000),
      allowedSources: Joi.array().items(Joi.string().valid("row", "campaign", "knowledge")).min(1).max(3),
      sensitiveBusinessField: Joi.boolean(),
      knowledgeDocumentTypes: Joi.array().items(Joi.string().max(100)).max(20),
    }),
    display: Joi.object({
      order: Joi.number().integer().min(0).max(100),
      width: Joi.number().integer().min(80).max(800),
      hidden: Joi.boolean(),
      frozen: Joi.boolean(),
    }),
  }).min(1),
};
const updateSheetRowSchema = {
  params: Joi.object({ id: objectId, slotId: objectId }),
  body: Joi.object({
    expectedRevision: Joi.number().integer().min(0).required(),
    changes: Joi.array().items(Joi.object({
      key: Joi.string().trim().min(1).max(100).required(),
      value: Joi.any().allow(null),
      locked: Joi.boolean(),
    })).min(1).max(1000).required(),
  }),
};
const updateSheetCellsSchema = {
  params: Joi.object({ id: objectId }),
  body: Joi.object({
    rows: Joi.array().items(Joi.object({
      slotId: objectId,
      expectedRevision: Joi.number().integer().min(0).required(),
      changes: Joi.array().items(Joi.object({
        key: Joi.string().trim().min(1).max(100).required(),
        value: Joi.any().allow(null),
        locked: Joi.boolean(),
      })).min(1).max(1000).required(),
    })).min(1).max(500).required(),
  }),
};
const sheetAIPreviewSchema = {
  params: Joi.object({ id: objectId }),
  body: Joi.object({
    postDraft: Joi.object({
      title: Joi.string().allow("").max(1000).required(),
      bodyText: Joi.string().allow("").max(10000).required(),
      scheduledAt: Joi.string().max(20).required(),
    }),
    slotId: objectId,
    targetFieldKeys: Joi.array().items(Joi.string().trim().min(1).max(100)).min(1).max(30).required(),
    expectedRevision: Joi.number().integer().min(0).required(),
    overwritePolicy: Joi.string().valid("empty_only", "suggest_only", "replace_selected").default("empty_only"),
    instruction: Joi.string().allow("").max(3000),
    idempotencyKey: Joi.string().trim().min(8).max(200).required(),
  }),
};
const sheetAIJobSchema = {
  params: Joi.object({ id: objectId }),
  body: Joi.object({
    slotIds: Joi.array().items(objectId).min(1).max(100).required(),
    targetFieldKeys: Joi.array().items(Joi.string().trim().min(1).max(100)).min(1).max(30).required(),
    overwritePolicy: Joi.string().valid("empty_only", "suggest_only", "replace_selected").default("empty_only"),
    idempotencyKey: Joi.string().trim().min(8).max(200).required(),
  }),
};
const assistantAIJobSummarySchema = {
  params: Joi.object({ id: objectId }),
  query: Joi.object({
    status: Joi.string().valid("queued", "processing", "awaiting_review", "applying", "completed", "partial", "failed", "cancelled").allow(""),
    limit: Joi.number().integer().min(1).max(100).default(20),
  }),
};

const assetOrderAssetSchema = Joi.object({
  role: Joi.string().valid("primary", "secondary", "logo", "video", "other").required(),
  sourceUrl: Joi.string().uri({ scheme: ["http", "https"] }).max(14_000_000).required(),
  originalName: Joi.string().trim().max(500).allow("").optional(),
  source: Joi.string().valid("manual", "sheet", "drive", "upload").required(),
  order: Joi.number().integer().min(0).max(100).required(),
});
const optionalAssetOrderId = Joi.string().pattern(/^[a-f\d]{24}$/i).allow("").optional();
const assetOrderCustomFields = Joi.object()
  .pattern(/^custom_[a-f\d]{12}$/i, Joi.string().trim().max(500).allow(""))
  .max(15);
const assetOrderBody = Joi.object({
  slotId: optionalAssetOrderId,
  title: Joi.string().trim().max(240).allow("").default(""),
  contentGroup: Joi.string().trim().max(240).allow("").default(""),
  shootingContent: Joi.string().trim().max(1000).allow("").default(""),
  productionRequirements: Joi.string().trim().max(2000).allow("").default(""),
  quantitySuggestion: Joi.string().trim().max(120).allow("").default(""),
  usageChannels: Joi.string().valid("Facebook").default("Facebook"),
  source: Joi.string().valid("manual", "sheet", "drive", "upload").default("manual"),
  format: Joi.string().valid("image", "video", "image_video").default("image"),
  aspectRatio: Joi.string().valid("1:1", "4:5", "9:16", "16:9").default("4:5"),
  templateId: optionalAssetOrderId,
  headline: Joi.string().trim().max(120).allow("").default(""),
  subheadline: Joi.string().trim().max(220).allow("").default(""),
  cta: Joi.string().trim().max(80).allow("").default(""),
  visualBrief: Joi.string().trim().max(1000).allow("").default(""),
  videoScript: Joi.string().trim().max(4000).allow("").default(""),
  assets: Joi.array().items(assetOrderAssetSchema).max(20).default([]),
  customFields: assetOrderCustomFields.optional(),
});
const updateAssetOrderBody = {
  body: Joi.object({
    expectedRevision: Joi.number().integer().min(0).required(),
    slotId: optionalAssetOrderId,
    title: Joi.string().trim().max(240).allow(""),
    contentGroup: Joi.string().trim().max(240).allow(""),
    shootingContent: Joi.string().trim().max(1000).allow(""),
    productionRequirements: Joi.string().trim().max(2000).allow(""),
    quantitySuggestion: Joi.string().trim().max(120).allow(""),
    usageChannels: Joi.string().valid("Facebook"),
    source: Joi.string().valid("manual", "sheet", "drive", "upload"),
    format: Joi.string().valid("image", "video", "image_video"),
    aspectRatio: Joi.string().valid("1:1", "4:5", "9:16", "16:9"),
    templateId: optionalAssetOrderId,
    headline: Joi.string().trim().max(120).allow(""),
    subheadline: Joi.string().trim().max(220).allow(""),
    cta: Joi.string().trim().max(80).allow(""),
    visualBrief: Joi.string().trim().max(1000).allow(""),
    videoScript: Joi.string().trim().max(4000).allow(""),
    assets: Joi.array().items(assetOrderAssetSchema).max(20),
    customFields: assetOrderCustomFields,
  }).min(2),
};

marketingCampaignRouter.post("/internal/prepare", marketingCampaignController.prepareWorker as never);
marketingCampaignRouter.post("/internal/media", marketingCampaignController.mediaWorker as never);
marketingCampaignRouter.post("/internal/verify", marketingCampaignController.verifyWorker as never);
marketingCampaignRouter.post("/internal/publish", marketingCampaignController.publishWorker as never);
marketingCampaignRouter.post("/internal/tiktok-status", marketingCampaignController.tiktokStatusWorker as never);
marketingCampaignRouter.post("/internal/sync-metrics", marketingCampaignController.syncMetricsWorker as never);

// Public endpoints (no auth required)
marketingCampaignRouter.get("/public/slots/:token", marketingCampaignController.getPublicSlot as never);
marketingCampaignRouter.post("/public/slots/:token/:action", marketingCampaignController.publicSlotAction as never);
marketingCampaignRouter.get("/public/dates/:token", marketingCampaignController.getPublicDailySlots as never);
marketingCampaignRouter.post("/public/dates/:token/slots/:slotId/:action", marketingCampaignController.publicDailySlotAction as never);
marketingCampaignRouter.patch("/public/dates/:token/slots/:slotId/content", marketingCampaignController.publicDailySlotUpdateContent as never);
marketingCampaignRouter.get("/public/monthly/:token", marketingCampaignController.getPublicMonthlySlots as never);
marketingCampaignRouter.post("/public/monthly/:token/slots/:slotId/:action", marketingCampaignController.publicMonthlySlotAction as never);
marketingCampaignRouter.post("/public/monthly/:token/bulk-action", marketingCampaignController.publicMonthlyBulkAction as never);

marketingCampaignRouter.get("/assistant/summaries", requireAuth as never, requirePermission("marketing:read") as never, validateRequest(assistantSummarySchema), marketingCampaignController.listAssistantSummaries as never);
marketingCampaignRouter.use(requireAuth as never, requirePermission("marketing:post") as never);
marketingCampaignRouter.use("/planner-draft", plannerDraftRouter);
marketingCampaignRouter.use(renderWeb);
marketingCampaignRouter.use("/:id/asset-orders", filterCustomFields);
marketingCampaignRouter.post("/preview-drive", marketingCampaignController.previewDrive as never);
marketingCampaignRouter.get("/assistant/analytics", validateRequest(assistantAnalyticsSchema), marketingCampaignController.getAssistantAnalytics as never);
marketingCampaignRouter.get("/analytics", marketingCampaignController.getAnalytics as never);
marketingCampaignRouter.post("/studio-references", raw({ type: "application/octet-stream", limit: "50mb" }), uploadReference as never);
marketingCampaignRouter.post("/estimate-ai", validateRequest(createSchema), studioAccess, marketingCampaignController.estimateAi as never);
marketingCampaignRouter.post("/creation-jobs", validateRequest(createSchema), studioAccess, (req, res, next) => {
  void marketingCampaignController.startCreation(req, res).catch(next);
});
marketingCampaignRouter.get("/creation-jobs/:jobId", (req, res, next) => {
  void marketingCampaignController.creationStatus(req, res).catch(next);
});
marketingCampaignRouter.get("/calendar", validateRequest(calendarSchema), marketingCampaignController.calendar as never);
marketingCampaignRouter.post("/", validateRequest(createSchema), studioAccess, marketingCampaignController.create as never);
marketingCampaignRouter.get("/", marketingCampaignController.list as never);
marketingCampaignRouter.get("/:id/sheet", marketingCampaignController.getSheet as never);
marketingCampaignRouter.get("/:id/sheet/slots", validateRequest({
  params: Joi.object({ id: objectId }),
}), marketingCampaignController.listAssistantSheetSlots as never);
marketingCampaignRouter.get("/:id/sheet/columns/assistant-summaries", validateRequest({
  params: Joi.object({ id: objectId }),
}), marketingCampaignController.listAssistantSheetColumns as never);
marketingCampaignRouter.get("/:id/asset-orders/assistant-summaries", validateRequest(assetOrderAssistantSummarySchema), marketingCampaignController.listAssetOrderAssistantSummaries as never);
marketingCampaignRouter.get("/:id/asset-orders", validateRequest({ params: Joi.object({ id: objectId } ) }), marketingCampaignController.listAssetOrders as never);
marketingCampaignRouter.post("/:id/asset-orders/drive-import/preview", validateRequest({
  params: Joi.object({ id: objectId }),
  body: Joi.object({
    googleDriveFolderUrl: Joi.string().trim().uri().max(2000).required(),
  }),
}), marketingCampaignController.previewAssetOrderDriveImport as never);
marketingCampaignRouter.post("/:id/asset-orders/drive-import/apply", validateRequest({
  params: Joi.object({ id: objectId }),
  body: Joi.object({
    googleDriveFolderUrl: Joi.string().trim().uri().max(2000).required(),
  }),
}), marketingCampaignController.applyAssetOrderDriveImport as never);
marketingCampaignRouter.post("/:id/asset-orders/custom-fields", validateRequest({
  params: Joi.object({ id: objectId }),
  body: Joi.object({ label: Joi.string().trim().min(1).max(120).required() }),
}), marketingCampaignController.addAssetOrderCustomField as never);
marketingCampaignRouter.delete("/:id/asset-orders/custom-fields/:fieldKey", validateRequest({
  params: Joi.object({ id: objectId, fieldKey: Joi.string().pattern(/^custom_[a-f\d]{12}$/i).required() }),
}), marketingCampaignController.archiveAssetOrderCustomField as never);
marketingCampaignRouter.get("/:id/asset-orders/bulk-import", validateRequest({ params: Joi.object({ id: objectId } ) }), marketingCampaignController.exportAssetOrdersForBulk as never);
marketingCampaignRouter.get("/:id/asset-orders/bulk-import/jobs", validateRequest({
  params: Joi.object({ id: objectId }),
}), marketingCampaignController.listAssetOrderBulkJobs as never);
marketingCampaignRouter.post("/:id/asset-orders/bulk-import/preview", validateRequest({
  params: Joi.object({ id: objectId }),
  body: Joi.object({ jobId: objectId }),
}), marketingCampaignController.previewAssetOrdersFromBulkImport as never);
marketingCampaignRouter.post("/:id/asset-orders/bulk-import/sync", validateRequest({
  params: Joi.object({ id: objectId }),
  body: Joi.object({
    jobId: objectId,
    mode: Joi.string().valid("replace", "append").default("replace"),
  }),
}), marketingCampaignController.syncAssetOrdersFromBulkImport as never);
marketingCampaignRouter.post("/:id/asset-orders", validateRequest({
  params: Joi.object({ id: objectId }),
  body: assetOrderBody,
}), marketingCampaignController.createAssetOrder as never);
marketingCampaignRouter.patch("/:id/asset-orders/:orderId", validateRequest({
  params: Joi.object({ id: objectId, orderId: objectId }),
  ...updateAssetOrderBody,
}), marketingCampaignController.updateAssetOrder as never);
marketingCampaignRouter.delete("/:id/asset-orders/:orderId", validateRequest({
  params: Joi.object({ id: objectId, orderId: objectId }),
}), marketingCampaignController.archiveAssetOrder as never);
marketingCampaignRouter.post("/:id/asset-orders/ai/fill-all", validateRequest({
  params: Joi.object({ id: objectId }),
  body: Joi.object({
    idempotencyKey: Joi.string().trim().min(8).max(200).required(),
    instruction: Joi.string().trim().max(2000).allow("").optional(),
    overwritePolicy: Joi.string().valid("empty_only", "replace_ai").default("empty_only"),
    orderIds: Joi.array().items(objectId).min(1).max(100).unique().optional(),
  }),
}), marketingCampaignController.fillAllAssetOrdersAI as never);
marketingCampaignRouter.get("/:id/asset-orders/ai/jobs/assistant-summaries", validateRequest(assetOrderAIJobAssistantSummarySchema), marketingCampaignController.listFillAllAssetOrdersAIAssistantSummaries as never);
marketingCampaignRouter.get("/:id/asset-orders/ai/jobs/:jobId", validateRequest({
  params: Joi.object({ id: objectId, jobId: objectId }),
}), marketingCampaignController.getFillAllAssetOrdersAIJob as never);
marketingCampaignRouter.post("/:id/asset-orders/ai/jobs/:jobId/cancel", validateRequest({
  params: Joi.object({ id: objectId, jobId: objectId }),
  body: Joi.object({}),
}), marketingCampaignController.cancelFillAllAssetOrdersAIJob as never);
marketingCampaignRouter.post("/:id/asset-orders/:orderId/ai/preview", validateRequest({
  params: Joi.object({ id: objectId, orderId: objectId }),
  body: Joi.object({
    idempotencyKey: Joi.string().trim().min(8).max(200).required(),
    instruction: Joi.string().trim().max(2000).allow("").optional(),
  }),
}), marketingCampaignController.previewAssetOrderAI as never);
marketingCampaignRouter.post("/:id/asset-orders/:orderId/ai/apply", validateRequest({
  params: Joi.object({ id: objectId, orderId: objectId }),
  body: Joi.object({
    expectedRevision: Joi.number().integer().min(0).required(),
    fieldKeys: Joi.array().items(Joi.string().valid(
      "contentGroup",
      "shootingContent",
      "productionRequirements",
      "quantitySuggestion",
      "usageChannels",
      "format",
      "headline",
      "subheadline",
      "cta",
      "visualBrief",
      "videoScript",
      "customFields"
    )).max(12).optional(),
  }),
}), marketingCampaignController.applyAssetOrderAI as never);
marketingCampaignRouter.post("/:id/asset-orders/:orderId/ai/dismiss", validateRequest({
  params: Joi.object({ id: objectId, orderId: objectId }),
  body: Joi.object({}),
}), marketingCampaignController.dismissAssetOrderAI as never);
marketingCampaignRouter.post("/:id/asset-orders/:orderId/bulk/preview", validateRequest({
  params: Joi.object({ id: objectId, orderId: objectId }),
  body: Joi.object({ templateId: objectId }),
}), marketingCampaignController.previewAssetOrderBulk as never);
marketingCampaignRouter.post("/:id/asset-orders/:orderId/bulk", validateRequest({
  params: Joi.object({ id: objectId, orderId: objectId }),
  body: Joi.object({
    templateId: objectId,
    idempotencyKey: Joi.string().trim().min(8).max(200).required(),
  }),
}), marketingCampaignController.createAssetOrderBulk as never);
marketingCampaignRouter.post("/:id/asset-orders/:orderId/bulk/sync", validateRequest({
  params: Joi.object({ id: objectId, orderId: objectId }),
  body: Joi.object({}),
}), marketingCampaignController.syncAssetOrderBulk as never);
marketingCampaignRouter.post("/:id/sheet/columns", validateRequest({
  params: Joi.object({ id: objectId }),
  body: sheetColumnBody,
}), marketingCampaignController.addSheetColumn as never);
marketingCampaignRouter.post("/:id/sheet/rows", validateRequest({
  params: Joi.object({ id: objectId }),
  body: Joi.object({
    date: Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/).required(),
    time: Joi.string().pattern(/^([01]\d|2[0-3]):[0-5]\d$/).required(),
    platform: Joi.string().valid("Facebook", "TikTok", "Zalo").required(),
    pillar: Joi.string().allow("").max(500),
    objective: Joi.string().trim().min(1).max(1000).required(),
    topicBrief: Joi.string().trim().min(1).max(5000).required(),
    funnelStage: Joi.string().valid("TOFU", "MOFU", "BOFU").default("MOFU"),
    mediaType: Joi.string().valid("text", "image", "video").required(),
    mediaSource: Joi.string().valid("drive", "ai", "upload", "production_order", "none").optional(),
  }),
}), marketingCampaignController.addSheetRow as never);
marketingCampaignRouter.patch("/:id/sheet/columns/:columnId", validateRequest(updateSheetColumnSchema), marketingCampaignController.updateSheetColumn as never);
marketingCampaignRouter.delete("/:id/sheet/columns/:columnId", validateRequest({
  params: Joi.object({ id: objectId, columnId: Joi.string().required() }),
}), marketingCampaignController.archiveSheetColumn as never);
marketingCampaignRouter.patch("/:id/sheet/cells", validateRequest(updateSheetCellsSchema), marketingCampaignController.updateSheetCells as never);
marketingCampaignRouter.patch("/:id/sheet/rows/:slotId", validateRequest(updateSheetRowSchema), marketingCampaignController.updateSheetRow as never);
marketingCampaignRouter.post("/:id/sheet/ai/preview", validateRequest(sheetAIPreviewSchema), marketingCampaignController.previewSheetAI as never);
marketingCampaignRouter.post("/:id/sheet/ai/jobs", validateRequest(sheetAIJobSchema), marketingCampaignController.createSheetAIJob as never);
marketingCampaignRouter.get("/:id/sheet/ai/jobs/assistant-summaries", validateRequest(assistantAIJobSummarySchema), marketingCampaignController.listSheetAssistantAIJobSummaries as never);
marketingCampaignRouter.get("/:id/sheet/ai/jobs/:jobId", validateRequest({
  params: Joi.object({ id: objectId, jobId: objectId }),
}), marketingCampaignController.getSheetAIJob as never);
marketingCampaignRouter.post("/:id/sheet/ai/jobs/:jobId/cancel", validateRequest({
  params: Joi.object({ id: objectId, jobId: objectId }),
}), marketingCampaignController.cancelSheetAIJob as never);
marketingCampaignRouter.post("/:id/sheet/ai/jobs/:jobId/retry", validateRequest({
  params: Joi.object({ id: objectId, jobId: objectId }),
}), marketingCampaignController.retrySheetAIJob as never);
marketingCampaignRouter.post("/:id/sheet/ai/jobs/:jobId/apply", validateRequest({
  params: Joi.object({ id: objectId, jobId: objectId }),
  body: Joi.object({ fieldKeys: Joi.array().items(Joi.string().trim().min(1).max(100)).max(30).optional() }),
}), marketingCampaignController.applySheetAI as never);
marketingCampaignRouter.get("/:id/sheet/revisions", marketingCampaignController.listSheetRevisions as never);
marketingCampaignRouter.post("/:id/sheet/revisions/:revisionId/revert", validateRequest({
  params: Joi.object({ id: objectId, revisionId: objectId }),
}), marketingCampaignController.revertSheetRevision as never);
marketingCampaignRouter.delete("/:id", marketingCampaignController.remove as never);
marketingCampaignRouter.get("/:id", marketingCampaignController.detail as never);
marketingCampaignRouter.post("/:id/retry-all", marketingCampaignController.retryAllSlots as never);
marketingCampaignRouter.post("/:id/slots/:slotId/retry", marketingCampaignController.retrySlot as never);
marketingCampaignRouter.post("/:id/tiktok/batch-approve", validateRequest(tiktokBatchApproveSchema), marketingCampaignController.approveTikTokSlots as never);
marketingCampaignRouter.post("/:id/slots/:slotId/approve", validateRequest(slotPublishSchema), marketingCampaignController.approveSlot as never);
marketingCampaignRouter.post("/:id/slots/:slotId/publish-now", validateRequest(slotPublishSchema), marketingCampaignController.publishNowSlot as never);
marketingCampaignRouter.post("/:id/slots/:slotId/reject", marketingCampaignController.rejectSlot as never);
marketingCampaignRouter.get("/:id/slots/:slotId/share-link", marketingCampaignController.getShareLink as never);
marketingCampaignRouter.get("/:id/dates/:date/share-link", marketingCampaignController.getDailyShareLink as never);
marketingCampaignRouter.get("/:id/monthly/:startDate/:endDate/share-link", marketingCampaignController.getMonthlyShareLink as never);
marketingCampaignRouter.post("/:id/batch-prepare", marketingCampaignController.batchPrepare as never);
marketingCampaignRouter.patch("/:id/slots/:slotId/content", validateRequest(updateContentSchema), marketingCampaignController.updateSlotContent as never);
marketingCampaignRouter.post("/:id/slots/:slotId/replace-image", validateRequest(replaceImageSchema), marketingCampaignController.replaceSlotImage as never);
marketingCampaignRouter.put("/:id/slots/:slotId/media", validateRequest({
  body: Joi.object({ urls: postUrls, updatedAt: Joi.string().isoDate().required() }),
}), marketingCampaignController.setPostMedia as never);
marketingCampaignRouter.post("/:id/activate", marketingCampaignController.activate as never);
marketingCampaignRouter.post("/:id/:action", (req, res, next) => {
  if (!["pause", "resume", "cancel"].includes(req.params.action)) {
    return res.status(404).json({ status: "error", message: "Thao tác chiến dịch không hợp lệ." });
  }
  return next();
}, marketingCampaignController.lifecycle as never);
