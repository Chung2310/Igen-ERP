import { hasAdvancedFeatures } from "../../../../service/erp-features";
import { formatCampaignPost, POST_FORMAT } from "./campaign-post-format";
import { requireCustomFields } from "../../../../service/erp-custom-fields";
import { ERP_LLM_MODEL } from "../../../../../shared/llm-model";
/* eslint-disable @typescript-eslint/no-explicit-any */
import crypto from "crypto";
import { withCampaignSlotEdit } from "./campaign-slot-edit";
import { completeCampaignAIJob, recoverCampaignAIJobs, runLeasedCampaignAIJob } from "./campaign-ai-job-lease";
import mongoose from "mongoose";
import {
  CampaignSheetAIJobModel,
  CampaignSheetConfigModel,
  CampaignSheetRevisionModel,
  CampaignSheetRowModel,
} from "../model/campaign-content-sheet.model.ts";
import { MarketingCampaignModel } from "../model/marketing-campaign.model.ts";
import { MarketingCampaignSlotModel } from "../model/marketing-campaign-slot.model.ts";
import { MarketingContentModel } from "../model/marketing-content.model.ts";
import { MarketingCandidateModel } from "../model/marketing-candidate.model.ts";
import {
  CampaignSheetAIJobStatus,
  CampaignSheetDataType,
  CampaignSheetFieldPolicy,
  ICampaignSheetColumn,
  ICampaignSheetReference,
  ICampaignSheetStoredField,
} from "../interface/campaign-content-sheet.interface.ts";
import { aiKnowledgeService } from "../../knowledge/service/ai-knowledge.service.ts";
import type { KnowledgeDocumentType } from "../../knowledge/service/ai-knowledge.service.ts";
import { openrouterChat } from "../../shared/service/openrouter.service.ts";
import { walletService } from "../../shared/service/wallet.service.ts";
import { withAiUsage } from "../../shared/service/ai-subscription.service";
import {
  resolveMonthlyPrepareAt,
  zonedLocalTimeToUtc,
} from "./marketing-campaign-schedule.service.ts";

const MAX_CUSTOM_COLUMNS = 30;
const MAX_ROWS = 500;
const MAX_AI_ROWS = 100;
const MAX_BULK_CELLS = 1000;
const BLOCKED_KEYS = new Set(["__proto__", "prototype", "constructor"]);
// Sheet is the planning and review surface for a slot. A slot remains editable
// while it is in the campaign pipeline; only terminal slots are immutable.
// This must match the bulk-AI eligibility query below.
const READ_ONLY_SLOT_STATUSES = new Set(["published", "cancelled"]);
const CONFIGURABLE_SLOT_STATUSES = new Set(["planned", "queued", "awaiting_assets", "retrying", "needs_attention", "failed"]);
const RESCHEDULABLE_SLOT_STATUSES = new Set([...CONFIGURABLE_SLOT_STATUSES, "pending_approval"]);
const EDITABLE_CANONICAL_FIELDS = new Set(["studioImagePrompt", "studioVideoPrompt", "scheduledAt", "pillar", "objective", "topicBrief", "funnelStage", "platform", "mediaType", "mediaSource"]);


const DEFAULT_COLUMNS: ICampaignSheetColumn[] = [
  systemColumn("scheduledAt", "Ngày đăng", "datetime", 0, false, 170),
  systemColumn("platform", "Nền tảng", "short_text", 1, false, 110),
  systemColumn("page", "Page / tài khoản", "short_text", 2, false, 170),
  systemColumn("pillar", "Nhóm nội dung", "short_text", 3, true, 170, "constraint"),
  systemColumn("funnelStage", "Funnel", "select", 4, true, 100, "constraint", ["TOFU", "MOFU", "BOFU"]),
  systemColumn("objective", "Mục tiêu", "short_text", 5, true, 180, "constraint"),
  systemColumn("topicBrief", "Nội dung cần quay/chụp", "long_text", 6, true, 260, "constraint"),
  systemColumn("title", "Tiêu đề bài", "short_text", 7, true, 240, "approved_override"),
  systemColumn("bodyText", "Nội dung", "long_text", 8, true, 360, "approved_override"),
  systemColumn("studioImagePrompt", "Prompt tạo ảnh", "long_text", 17, true, 300),
  systemColumn("studioVideoPrompt", "Prompt tạo video", "long_text", 18, true, 300),
  systemColumn("cta", "CTA", "short_text", 9, true, 180, "constraint"),
  systemColumn("hashtags", "Hashtag", "short_text", 10, true, 180, "constraint"),
  systemColumn("mediaType", "Media", "select", 11, false, 110, "constraint", ["text", "image", "video"]),
  systemColumn("status", "Trạng thái", "short_text", 12, false, 140),
  systemColumn("mediaSource", "Ngu\u1ed3n media", "select", 12, false, 150, "constraint", ["drive", "ai", "upload", "production_order", "none"]),
];

const ORDER_INPUT_COLUMNS: ICampaignSheetColumn[] = [
  orderInputColumn("productionBrief", "Chi tiết yêu cầu", "long_text", 13, 280),
  orderInputColumn("assetFormat", "Định dạng", "select", 14, 150, ["Ảnh", "Video", "Ảnh + Video"]),
  orderInputColumn("proposedQuantity", "SL đề xuất", "short_text", 15, 150),
  orderInputColumn("usageChannels", "Phục vụ", "short_text", 16, 180),
];

function systemColumn(
  key: string,
  label: string,
  dataType: CampaignSheetDataType,
  order: number,
  aiEnabled: boolean,
  width: number,
  fieldPolicy: CampaignSheetFieldPolicy = "note",
  options: string[] = []
): ICampaignSheetColumn {
  return {
    id: `system:${key}`,
    key,
    label,
    kind: "system",
    dataType,
    systemField: key,
    required: false,
    archived: false,
    options,
    fieldPolicy,
    ai: {
      enabled: aiEnabled,
      allowedSources: ["row", "campaign", "knowledge"],
      sensitiveBusinessField: false,
      knowledgeDocumentTypes: [],
    },
    display: { order, width, frozen: order < 2, hidden: false },
  };
}

function orderInputColumn(
  key: string,
  label: string,
  dataType: CampaignSheetDataType,
  order: number,
  width: number,
  options: string[] = []
): ICampaignSheetColumn {
  return {
    id: `order:${key}`,
    key,
    label,
    kind: "custom",
    dataType,
    required: false,
    archived: false,
    options,
    fieldPolicy: "input",
    ai: {
      enabled: false,
      allowedSources: ["row", "campaign"],
      sensitiveBusinessField: false,
      knowledgeDocumentTypes: [],
    },
    display: { order, width, hidden: false, frozen: false },
  };
}

function httpError(message: string, statusCode: number, code?: string) {
  const error = new Error(message) as Error & { statusCode?: number; code?: string };
  error.statusCode = statusCode;
  error.code = code;
  return error;
}

function normalizeKey(input: string) {
  const requested = String(input || "").trim();
  const systemKey = [...DEFAULT_COLUMNS, ...ORDER_INPUT_COLUMNS].find((column) => column.key.toLowerCase() === requested.toLowerCase())?.key;
  if (systemKey) return systemKey;
  const key = requested
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 60);
  if (!key || BLOCKED_KEYS.has(key)) {
    throw httpError("Khóa trường dữ liệu không hợp lệ.", 400, "INVALID_FIELD_KEY");
  }
  return key;
}

function fieldsToMap(fields: ICampaignSheetStoredField[] = []) {
  return new Map(fields.map((field) => [field.key, field]));
}

function normalizeValue(column: ICampaignSheetColumn, value: unknown) {
  if (column.key === "mediaType" && value === "human-video") {
    throw httpError("Chỉ hỗ trợ video khách hàng tải lên.", 400, "VIDEO_UPLOAD_REQUIRED");
  }
  if (value === null || value === undefined || value === "") return "";
  switch (column.dataType) {
    case "number":
    case "currency": {
      const parsed = Number(value);
      if (!Number.isFinite(parsed)) throw httpError(`${column.label} phải là số hợp lệ.`, 400, "INVALID_FIELD_VALUE");
      return parsed;
    }
    case "boolean":
      return Boolean(value);
    case "multi_select": {
      const values = Array.isArray(value) ? value.map(String) : [String(value)];
      if (column.options?.length && values.some((item) => !column.options?.includes(item))) {
        throw httpError(`${column.label} chứa lựa chọn không hợp lệ.`, 400, "INVALID_FIELD_VALUE");
      }
      return values;
    }
    case "select": {
      const text = String(value);
      if (column.options?.length && !column.options.includes(text)) {
        throw httpError(`${column.label} chứa lựa chọn không hợp lệ.`, 400, "INVALID_FIELD_VALUE");
      }
      return text;
    }
    case "url":
    case "media_url": {
      const text = String(value).trim();
      if (text && !/^https?:\/\//i.test(text)) {
        throw httpError(`${column.label} phải là URL HTTP/HTTPS hợp lệ.`, 400, "INVALID_FIELD_VALUE");
      }
      return text;
    }
    case "short_text":
      return String(value).slice(0, 1000);
    case "long_text":
      return String(value).slice(0, column.key === "studioImagePrompt" ? 2000 : 10000);
    default:
      return String(value);
  }
}

function parseCampaignScheduleValue(value: unknown, timezone: string) {
  const match = String(value || "").trim().match(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})(?::\d{2})?$/);
  if (!match) {
    throw httpError("Giờ đăng phải theo định dạng YYYY-MM-DDTHH:mm.", 400, "INVALID_SCHEDULE");
  }
  const [, date, time] = match;
  try {
    return { date, time, scheduledAt: zonedLocalTimeToUtc(date, time, timezone) };
  } catch (error) {
    throw httpError(error instanceof Error ? error.message : "Invalid campaign schedule.", 400, "INVALID_SCHEDULE");
  }
}

function projectSystemValues(slot: any, content: any) {
  return {
    scheduledAt: slot.scheduledAt,
    platform: slot.platform,
    page: slot.integrationId?.displayName || slot.integrationId?.username || "",
    pillar: slot.pillar || "",
    funnelStage: slot.funnelStage || "MOFU",
    objective: slot.objective || "",
    topicBrief: slot.topicBrief || "",
    studioImagePrompt: slot.studioImagePrompt || "",
    studioVideoPrompt: slot.studioVideoPrompt || "",
    mediaPrompt: content?.mediaPrompt || "",
    mediaType: slot.mediaType || "",
    mediaSource: slot.mediaSource || "",
    awaitingIgenCut: Boolean(slot.awaitingIgenCut),
    status: slot.status,
    title: content?.title || "",
    bodyText: content?.bodyText || slot.customBodyText || "",
  };
}

function getKnowledgePageId(integration: unknown) {
  if (!integration || typeof integration !== "object") return undefined;
  const value = integration as { username?: unknown };
  const pageId = String(value.username || "").trim();
  return pageId || undefined;
}

async function assertCampaign(companyCode: string, campaignId: string) {
  if (!mongoose.isValidObjectId(campaignId)) throw httpError("ID chiến dịch không hợp lệ.", 400);
  const campaign = await MarketingCampaignModel.findOne({ _id: campaignId, companyCode }).lean();
  if (!campaign) throw httpError("Không tìm thấy chiến dịch.", 404);
  return campaign;
}


// Built-in order inputs are stored with kind "custom" too.
function isTenantColumn(column: ICampaignSheetColumn) {
  return column.kind === "custom" && !ORDER_INPUT_COLUMNS.some(input => input.key === column.key);
}

async function availableColumns(companyCode: string, columns: ICampaignSheetColumn[]) {
  if (!columns.some(isTenantColumn) || await hasAdvancedFeatures(companyCode)) return columns;
  return columns.filter(column => !isTenantColumn(column));
}

async function getOrCreateConfig(companyCode: string, campaignId: string) {
  const config = await CampaignSheetConfigModel.findOneAndUpdate(
    { companyCode, campaignId },
    {
      $setOnInsert: {
        companyCode,
        campaignId,
        columns: [...DEFAULT_COLUMNS, ...ORDER_INPUT_COLUMNS],
        revision: 1,
      },
    },
    { upsert: true, returnDocument: "after", setDefaultsOnInsert: true }
  );
  const currentKeys = new Set((config.columns || []).map((column) => column.key));
  const missingSystemColumns = [...DEFAULT_COLUMNS, ...ORDER_INPUT_COLUMNS].filter((column) => !currentKeys.has(column.key));
  if (missingSystemColumns.length) {
    config.columns.push(...missingSystemColumns);
    config.revision += 1;
    await config.save();
  }
  return config;
}

async function readConfig(companyCode: string, campaignId: string) {
  const config = await getOrCreateConfig(companyCode, campaignId);
  return { _id: config._id, revision: config.revision, columns: await availableColumns(companyCode, config.columns) };
}

async function getOrCreateRow(companyCode: string, campaignId: string, slotId: string, session?: mongoose.ClientSession) {
  return CampaignSheetRowModel.findOneAndUpdate(
    { companyCode, campaignId, slotId },
    {
      $setOnInsert: {
        companyCode,
        campaignId,
        slotId,
        revision: 0,
        fields: [],
      },
    },
    { upsert: true, returnDocument: "after", setDefaultsOnInsert: true, session }
  );
}

function serializeConfig(config: any) {
  return {
    id: String(config._id),
    revision: config.revision,
    columns: (config.columns || [])
      .filter((column: ICampaignSheetColumn) => !column.archived)
      .sort((a: ICampaignSheetColumn, b: ICampaignSheetColumn) => a.display.order - b.display.order),
  };
}

export const campaignContentSheetService = {
  limits: {
    maxCustomColumns: MAX_CUSTOM_COLUMNS,
    maxRows: MAX_ROWS,
    maxAiRows: MAX_AI_ROWS,
    maxBulkCells: MAX_BULK_CELLS,
  },

  async getAICostEstimate(companyCode: string, campaignId: string) {
    await assertCampaign(companyCode, campaignId);
    return 1;
  },

  async getSheet(companyCode: string, campaignId: string) {
    const campaign = await assertCampaign(companyCode, campaignId);
    const config = await readConfig(companyCode, campaignId);
    const slots = await MarketingCampaignSlotModel.find({ companyCode, campaignId })
      .sort({ scheduledAt: 1 })
      .limit(MAX_ROWS)
      .populate("integrationId", "displayName username")
      .lean();
    const slotIds = slots.map((slot) => slot._id);
    const contentIds = slots
      .map((slot) => slot.marketingContentId)
      .filter(Boolean);
    const candidateIds = slots
      .map((slot) => slot.selectedCandidateId)
      .filter(Boolean);
    const [storedRows, contents, candidates] = await Promise.all([
      CampaignSheetRowModel.find({ companyCode, campaignId, slotId: { $in: slotIds } }).lean(),
      MarketingContentModel.find({
        companyCode,
        $or: [
          { campaignSlotId: { $in: slotIds } },
          ...(contentIds.length ? [{ _id: { $in: contentIds } }] : []),
        ],
      })
        .select("campaignSlotId title bodyText outline mediaPrompt mediaUrls status")
        .lean(),
      MarketingCandidateModel.find({
        companyCode,
        ...(candidateIds.length ? { _id: { $in: candidateIds } } : { _id: { $in: [] } }),
      })
        .select("title bodyText outline mediaPrompt")
        .lean(),
    ]);
    const rowMap = new Map(storedRows.map((row) => [String(row.slotId), row]));
    const contentMap = new Map(contents.map((content) => [String(content.campaignSlotId), content]));
    const contentById = new Map(contents.map((content) => [String(content._id), content]));
    const candidateById = new Map(candidates.map((candidate) => [String(candidate._id), candidate]));

    return {
      campaign: {
        id: String(campaign._id),
        title: campaign.title,
        timezone: campaign.timezone,
        status: campaign.status,
        startDate: campaign.startDate,
        endDate: campaign.endDate,
        platforms: campaign.platforms,
      },
      config: serializeConfig(config),
      limits: this.limits,
      rows: slots.map((slot) => {
        const row = rowMap.get(String(slot._id));
        const content = contentMap.get(String(slot._id)) || contentById.get(String(slot.marketingContentId || ""));
        const candidate = candidateById.get(String(slot.selectedCandidateId || ""));
        const customFields = Object.fromEntries((row?.fields || []).filter(field => config.columns.some(column => column.key === field.key)).map((field) => [field.key, field]));
        return {
          slotId: String(slot._id),
          slotUpdatedAt: slot.updatedAt,
          mediaUrls: slot.realImageDirectUrls || [],
          revision: row?.revision || 0,
          readOnly: READ_ONLY_SLOT_STATUSES.has(slot.status),
          system: projectSystemValues(slot, content || candidate),
          fields: customFields,
          updatedAt: row?.updatedAt || slot.updatedAt,
        };
      }),
    };
  },

  async listAssistantSlots(companyCode: string, campaignId: string) {
    const campaign = await assertCampaign(companyCode, campaignId);
    const slots = await MarketingCampaignSlotModel.find({
      companyCode,
      campaignId,
      status: { $nin: ["published", "cancelled"] },
    })
      .sort({ scheduledAt: 1 })
      .limit(MAX_ROWS)
      .select("_id scheduledAt platform status integrationId")
      .populate("integrationId", "displayName username")
      .lean();

    return slots.map((slot: any, index: number) => {
      const scheduledAt = slot.scheduledAt ? new Date(slot.scheduledAt).toISOString() : "";
      const page = slot.integrationId?.displayName || slot.integrationId?.username || "";
      const timeLabel = scheduledAt ? scheduledAt.slice(0, 16).replace("T", " ") : "Chưa xếp lịch";
      const label = [`Dòng ${index + 1}`, timeLabel, slot.platform, page, slot.status].filter(Boolean).join(" — ");
      return {
        id: String(slot._id),
        name: label,
        scheduledAt,
        platform: String(slot.platform || ""),
        page: String(page),
        status: String(slot.status || ""),
      };
    });
  },

  async listAssistantColumns(companyCode: string, campaignId: string) {
    await assertCampaign(companyCode, campaignId);
    const config = await readConfig(companyCode, campaignId);
    return (config.columns || [])
      .filter((column: ICampaignSheetColumn) => !column.archived)
      .sort((a: ICampaignSheetColumn, b: ICampaignSheetColumn) => a.display.order - b.display.order)
      .map((column: ICampaignSheetColumn) => ({
        id: column.id,
        name: `${column.label} (${column.key})`,
        label: column.label,
        key: column.key,
        kind: column.kind,
        dataType: column.dataType,
        required: column.required,
        fieldPolicy: column.fieldPolicy,
      }));
  },

  async addColumn(companyCode: string, campaignId: string, userId: string, input: any) {
    await requireCustomFields(companyCode);
    await assertCampaign(companyCode, campaignId);
    const config = await getOrCreateConfig(companyCode, campaignId);
    const customColumns = config.columns.filter((column) => column.kind === "custom" && !column.archived);
    if (customColumns.length >= MAX_CUSTOM_COLUMNS) {
      throw httpError(`Mỗi chiến dịch được thêm tối đa ${MAX_CUSTOM_COLUMNS} cột tùy chỉnh.`, 400);
    }
    const key = normalizeKey(input.key || input.label);
    if (config.columns.some((column) => column.key === key && !column.archived)) {
      throw httpError("Tên trường đã tồn tại trong sheet.", 409, "DUPLICATE_FIELD_KEY");
    }
    const nowOrder = Math.max(-1, ...config.columns.map((column) => column.display.order)) + 1;
    config.columns.push({
      id: crypto.randomUUID(),
      key,
      label: String(input.label).trim().slice(0, 100),
      kind: "custom",
      dataType: input.dataType,
      required: Boolean(input.required),
      archived: false,
      options: (input.options || []).map(String).map((item: string) => item.trim()).filter(Boolean).slice(0, 100),
      defaultValue: input.defaultValue,
      fieldPolicy: input.fieldPolicy || "input",
      ai: {
        enabled: input.ai?.enabled !== false,
        instruction: String(input.ai?.instruction || "").slice(0, 2000),
        allowedSources: input.ai?.allowedSources?.length ? input.ai.allowedSources : ["row", "campaign"],
        sensitiveBusinessField: Boolean(input.ai?.sensitiveBusinessField),
        knowledgeDocumentTypes: (input.ai?.knowledgeDocumentTypes || []).map(String).slice(0, 20),
      },
      display: {
        order: nowOrder,
        width: input.display?.width || 180,
        hidden: false,
        frozen: false,
      },
    });
    config.revision += 1;
    await config.save();
    await CampaignSheetRevisionModel.create({
      companyCode,
      campaignId,
      actorType: "user",
      actorId: userId,
      operation: "add_column",
      baseRevision: config.revision - 1,
      changes: [],
    });
    return serializeConfig(config);
  },

  async addRow(companyCode: string, campaignId: string, userId: string, input: {
    date: string;
    time: string;
    platform: "Facebook" | "TikTok" | "Zalo";
    pillar?: string;
    objective: string;
    topicBrief: string;
    funnelStage?: "TOFU" | "MOFU" | "BOFU";
    mediaType: "text" | "image" | "video" | "human-video";
    mediaSource?: "drive" | "ai" | "upload" | "production_order" | "none";
  }) {
    const campaign = await assertCampaign(companyCode, campaignId);
    if (["completed", "cancelled"].includes(campaign.status)) {
      throw httpError("Chiến dịch đã kết thúc nên không thể thêm bài viết.", 409);
    }
    const currentCount = await MarketingCampaignSlotModel.countDocuments({ companyCode, campaignId });
    if (currentCount >= MAX_ROWS) throw httpError(`Mỗi chiến dịch tối đa ${MAX_ROWS} dòng.`, 400);
    if (!campaign.platforms.includes(input.platform)) {
      throw httpError("Nền tảng chưa được cấu hình trong chiến dịch.", 400);
    }
    if (input.date < campaign.startDate || input.date > campaign.endDate) {
      throw httpError("Ngày đăng phải nằm trong thời gian chiến dịch.", 400, "SCHEDULE_OUTSIDE_CAMPAIGN_RANGE");
    }
    const scheduledAt = zonedLocalTimeToUtc(input.date, input.time, campaign.timezone);
    const duplicate = await MarketingCampaignSlotModel.exists({
      companyCode,
      campaignId,
      platform: input.platform,
      scheduledAt,
    });
    if (duplicate) throw httpError("Đã có bài viết cùng nền tảng tại thời điểm này.", 409);
    if (input.mediaType === "human-video") throw httpError("Chỉ hỗ trợ video khách hàng tải lên.", 400, "VIDEO_UPLOAD_REQUIRED");
    if (input.platform === "Zalo" && input.mediaType !== "image") throw httpError("Bài Zalo OA cần ảnh bìa.", 400);
    const resolvedMediaType = input.platform === "TikTok" && input.mediaType === "text" ? "video" : input.mediaType;
    const resolvedMediaSource = resolvedMediaType === "text" ? "none" : input.mediaSource || (resolvedMediaType === "video" ? "upload" : campaign.imageMode === "ai" ? "ai" : "upload");
    if (input.platform === "TikTok" && resolvedMediaType !== "video") {
      throw httpError("TikTok chỉ nhận video.", 400, "TIKTOK_VIDEO_ONLY");
    }
    if (resolvedMediaType !== "text" && resolvedMediaSource === "none") {
      throw httpError("Posts with media must select a valid media source.", 400, "INVALID_MEDIA_SOURCE");
    }
    if ((resolvedMediaType === "video") && resolvedMediaSource === "ai") {
      throw httpError("Vui lòng tải video lên cho bài viết.", 400, "VIDEO_UPLOAD_REQUIRED");
    }
    const slotId = new mongoose.Types.ObjectId();
    const slot = await MarketingCampaignSlotModel.create({
      _id: slotId,
      companyCode,
      campaignId,
      scheduledAt,
      prepareAt: campaign.prepareInDraft ? new Date() : resolveMonthlyPrepareAt({
        campaignStartDate: campaign.startDate,
        slotDate: input.date,
        timezone: campaign.timezone,
        campaignCreatedAt: campaign.createdAt,
        leadDays: campaign.monthlyPreparationLeadDays || 10,
      }),
      verifyAt: new Date(scheduledAt.getTime() - campaign.verificationLeadMinutes * 60_000),
      platform: input.platform,
      integrationId: campaign.integrationIds?.[input.platform],
      pillar: input.pillar || campaign.contentPillars?.[0] || "Nội dung cốt lõi",
      objective: input.objective,
      topicBrief: input.topicBrief,
      funnelStage: input.funnelStage || "MOFU",
      mediaType: resolvedMediaType,
      mediaSource: resolvedMediaSource,
      status: "planned",
      attemptCount: 0,
      publishIdempotencyKey: `${campaignId}:${slotId}:${input.platform}`,
      transitions: [{
        to: "planned",
        reason: `Người dùng ${userId} thêm bài từ Campaign Content Sheet`,
        at: new Date(),
      }],
    });
    await MarketingCampaignModel.updateOne(
      { _id: campaignId, companyCode },
      { $inc: { "statistics.totalSlots": 1 } }
    );
    await getOrCreateRow(companyCode, campaignId, String(slot._id));
    return slot.toObject();
  },

  async updateColumn(companyCode: string, campaignId: string, columnId: string, userId: string, input: any) {
    await assertCampaign(companyCode, campaignId);
    const config = await getOrCreateConfig(companyCode, campaignId);
    const column = config.columns.find((item) => item.id === columnId);
    if (!column) throw httpError("Không tìm thấy cột dữ liệu.", 404);
    if (isTenantColumn(column)) await requireCustomFields(companyCode);
    if (column.kind === "system" && (input.key || input.dataType || input.archived)) {
      throw httpError("Không thể thay đổi định danh hoặc xóa cột hệ thống.", 400);
    }
    if (input.label !== undefined) column.label = String(input.label).trim().slice(0, 100);
    if (input.required !== undefined) column.required = Boolean(input.required);
    if (input.options !== undefined) column.options = input.options.map(String).slice(0, 100);
    if (input.fieldPolicy !== undefined) column.fieldPolicy = input.fieldPolicy;
    if (input.archived !== undefined && column.kind === "custom") column.archived = Boolean(input.archived);
    if (input.ai) column.ai = { ...column.ai, ...input.ai };
    if (input.display) column.display = { ...column.display, ...input.display };
    config.revision += 1;
    await config.save();
    await CampaignSheetRevisionModel.create({
      companyCode,
      campaignId,
      actorType: "user",
      actorId: userId,
      operation: "update_column",
      baseRevision: config.revision - 1,
      changes: [],
    });
    return serializeConfig({ _id: config._id, revision: config.revision, columns: await availableColumns(companyCode, config.columns) });
  },

  async archiveColumn(companyCode: string, campaignId: string, columnId: string, userId: string) {
    return this.updateColumn(companyCode, campaignId, columnId, userId, { archived: true });
  },

  async updateRow(
    companyCode: string,
    campaignId: string,
    slotId: string,
    userId: string,
    input: {
      expectedRevision: number;
      changes: Array<{
        key: string;
        value?: unknown;
        locked?: boolean;
        references?: ICampaignSheetReference[];
      }>;
    },
    actorType: "user" | "ai" = "user",
    generationId?: string,
    context?: { applyLockId?: string; revisionOperation?: string },
  ) {
    const campaign = await assertCampaign(companyCode, campaignId);
    return withCampaignSlotEdit({ companyCode, campaignId, slotId,
      statuses: ["planned", "queued", "generating", "researching", "writing", "scoring", "awaiting_assets", "generating_media", "verifying", "pending_approval", "ready_to_publish", "retrying", "needs_attention", "failed", "skipped"],
    }, async (slot, session) => {
    if (context?.applyLockId) {
      const fenced = await CampaignSheetAIJobModel.updateOne({
        _id: generationId, companyCode, campaignId, status: "applying", lockId: context.applyLockId,
        cancelRequestedAt: null, lockExpiresAt: { $gt: new Date() },
      }, { $set: { lockExpiresAt: new Date(Date.now() + 20 * 60_000) } }, { session });
      if (!fenced.matchedCount) throw httpError("Lượt áp dụng AI đã dừng hoặc chuyển sang tiến trình khác.", 409, "APPLY_LEASE_LOST");
    }
    if (context?.revisionOperation && await CampaignSheetRevisionModel.exists({ companyCode, campaignId, operation: context.revisionOperation }).session(session)) {
      throw httpError("Dòng này đã được hoàn tác.", 409, "ROW_ALREADY_REVERTED");
    }
    const config = await readConfig(companyCode, campaignId);
    const columnMap = new Map(config.columns.filter((column) => !column.archived).map((column) => [column.key, column]));
    // The upsert also touches updatedAt. Outside this transaction it would invalidate its own snapshot.
    const row = await getOrCreateRow(companyCode, campaignId, slotId, session);
    if (row.revision !== input.expectedRevision) {
      throw httpError("Dòng dữ liệu đã được cập nhật ở nơi khác. Hãy tải lại trước khi lưu.", 409, "REVISION_CONFLICT");
    }
    const currentFields = fieldsToMap(row.fields);
    const nextFields = new Map(currentFields);
    const canonicalUpdates: Record<string, unknown> = {};
    const revisionChanges: Array<{ slotId: string; fieldKey: string; before?: unknown; after?: unknown }> = [];
    const now = new Date();

    for (const change of input.changes) {
      const key = normalizeKey(change.key);
      const column = columnMap.get(key);
      if (!column) throw httpError(`Trường ${key} không tồn tại trong sheet.`, 400, "UNKNOWN_FIELD");
      const existing = currentFields.get(key);
      if (existing?.locked && change.locked !== false && change.value !== existing.value) {
        throw httpError(`Trường ${column.label} đang bị khóa.`, 409, "FIELD_LOCKED");
      }
      const value = normalizeValue(column, change.value);
      revisionChanges.push({ slotId, fieldKey: key, before: existing?.value, after: value });

      if (EDITABLE_CANONICAL_FIELDS.has(key)) {
        canonicalUpdates[key] = value;
        nextFields.set(key, {
          key,
          value,
          source: actorType === "ai" ? "ai" : "user",
          locked: change.locked ?? existing?.locked ?? false,
          updatedBy: userId,
          updatedAt: now,
          generationId,
          references: change.references ?? existing?.references ?? [],
        });
      } else if (!["scheduledAt", "platform", "page", "status"].includes(key)) {
        nextFields.set(key, {
          key,
          value,
          source: actorType === "ai" ? "ai" : "user",
          locked: change.locked ?? existing?.locked ?? false,
          updatedBy: userId,
          updatedAt: now,
          generationId,
          references: change.references ?? existing?.references ?? [],
        });
      } else {
        throw httpError(`Cột ${column.label} hiện chỉ được xem.`, 400, "FIELD_READ_ONLY");
      }
    }

    const hasScheduleChange = "scheduledAt" in canonicalUpdates;
    const hasNonScheduleConfigChange = ["platform", "mediaType", "mediaSource"].some((key) => key in canonicalUpdates);
    const hasConfigurationChange = hasScheduleChange || hasNonScheduleConfigChange;
    if (hasConfigurationChange) {
      if (hasNonScheduleConfigChange && !CONFIGURABLE_SLOT_STATUSES.has(slot.status)) {
        throw httpError("Cấu hình bài đăng đã bị khóa sau khi bắt đầu duyệt hoặc đăng.", 409, "SLOT_CONFIGURATION_LOCKED");
      }
      if (hasScheduleChange && !RESCHEDULABLE_SLOT_STATUSES.has(slot.status)
        && !(campaign.prepareInDraft && slot.status === "ready_to_publish")) {
        throw httpError("Không thể đổi giờ đăng sau khi bài đã duyệt hoặc đang đăng.", 409, "SLOT_CONFIGURATION_LOCKED");
      }
      const nextPlatform = String(canonicalUpdates.platform || slot.platform);
      const nextMediaType = String(canonicalUpdates.mediaType || slot.mediaType);
      const nextMediaSource = String(canonicalUpdates.mediaSource || slot.mediaSource || "upload");
      const schedule = hasScheduleChange
        ? parseCampaignScheduleValue(canonicalUpdates.scheduledAt, campaign.timezone)
        : null;
      const nextScheduledAt = schedule?.scheduledAt || slot.scheduledAt;
      if (schedule && (schedule.date < campaign.startDate || schedule.date > campaign.endDate)) {
        throw httpError("Schedule must stay within the campaign date range.", 400, "SCHEDULE_OUTSIDE_CAMPAIGN_RANGE");
      }
      if (nextPlatform !== "Facebook" && nextPlatform !== "TikTok" && nextPlatform !== "Zalo") {
        throw httpError("Invalid platform.", 400, "INVALID_PLATFORM");
      }
      if (!campaign.platforms.includes(nextPlatform as "Facebook" | "TikTok" | "Zalo")) {
        throw httpError("Platform is not enabled for this campaign.", 400, "PLATFORM_NOT_ENABLED");
      }
      if (nextPlatform === "Zalo" && nextMediaType !== "image") throw httpError("Bài Zalo OA cần ảnh bìa.", 400);
      if (nextPlatform === "TikTok" && !["video", "human-video"].includes(nextMediaType)) {
        throw httpError("TikTok chỉ nhận video.", 400, "TIKTOK_VIDEO_ONLY");
      }
      if (["video", "human-video"].includes(nextMediaType) && nextMediaSource === "ai"
          && !(slot.mediaType === "video" && nextMediaType === "video" && slot.mediaSource === "ai" && campaign.imageMode === "ai")) {
        throw httpError("Vui lòng tải video lên cho bài viết.", 400, "VIDEO_UPLOAD_REQUIRED");
      }
      if (nextMediaType === "text" && nextMediaSource !== "none") {
        throw httpError("Text-only posts must use media source none.", 400, "INVALID_MEDIA_SOURCE");
      }
      if (nextMediaType !== "text" && nextMediaSource === "none") {
        throw httpError("Posts with media must select a valid media source.", 400, "INVALID_MEDIA_SOURCE");
      }
      if (hasScheduleChange || nextPlatform !== slot.platform) {
        const duplicate = await MarketingCampaignSlotModel.exists({
          companyCode,
          campaignId,
          _id: { $ne: slot._id },
          platform: nextPlatform,
          scheduledAt: nextScheduledAt,
        });
        if (duplicate) {
          throw httpError("Đã có bài khác trên cùng nền tảng vào giờ này. Hãy chọn giờ khác.", 409, "DUPLICATE_SLOT_SCHEDULE");
        }
      }
      if (schedule) {
        canonicalUpdates.scheduledAt = schedule.scheduledAt;
        canonicalUpdates.prepareAt = campaign.prepareInDraft ? new Date() : resolveMonthlyPrepareAt({
          campaignStartDate: campaign.startDate,
          slotDate: schedule.date,
          timezone: campaign.timezone,
          campaignCreatedAt: campaign.createdAt,
          leadDays: campaign.monthlyPreparationLeadDays || 10,
        });
        canonicalUpdates.verifyAt = new Date(schedule.scheduledAt.getTime() - campaign.verificationLeadMinutes * 60_000);
      }
      if (nextPlatform !== slot.platform) {
        if (slot.marketingContentId) throw httpError("Cannot change platform after final content exists.", 409, "PLATFORM_CHANGE_REQUIRES_RESET");
        canonicalUpdates.integrationId = campaign.integrationIds?.[nextPlatform as "Facebook" | "TikTok" | "Zalo"] || null;
        canonicalUpdates.publishIdempotencyKey = `${campaignId}:${slot._id}:${nextPlatform}`;
        canonicalUpdates.tiktokPublishOptions = null;
        canonicalUpdates.approvedBy = null;
        canonicalUpdates.approvedAt = null;
      }
    }

    const updatedRow = await CampaignSheetRowModel.findOneAndUpdate(
      { _id: row._id, companyCode, campaignId, slotId, revision: input.expectedRevision },
      {
        $set: {
          fields: Array.from(nextFields.values()),
          lastEditedBy: userId,
          lastEditedAt: now,
        },
        $inc: { revision: 1 },
      },
      { returnDocument: "after", session }
    );
    if (!updatedRow) {
      throw httpError("Dòng dữ liệu đã được cập nhật ở nơi khác. Hãy tải lại trước khi lưu.", 409, "REVISION_CONFLICT");
    }
    const finalChanges: Record<string, string> = {};
    for (const change of input.changes) {
      const key = normalizeKey(change.key);
      if (["title", "bodyText"].includes(key)) finalChanges[key] = String(nextFields.get(key)?.value ?? "");
    }
    if (Object.keys(finalChanges).length) {
      const content = await MarketingContentModel.findOne({ companyCode, campaignId,
        ...(slot.marketingContentId ? { _id: slot.marketingContentId, campaignSlotId: slot._id } : { campaignSlotId: slot._id }),
      }).session(session);
      if ("bodyText" in finalChanges && slot.customBodyText) canonicalUpdates.customBodyText = finalChanges.bodyText;
      if (content) {
        if (Object.values(finalChanges).some((value) => !value.trim())) throw httpError("Nội dung và tiêu đề bài đăng không được để trống.", 400);
        if (slot.platform === "TikTok" && (finalChanges.bodyText?.length || 0) > 2200) throw httpError("Caption TikTok không được vượt quá 2.200 ký tự.", 400);
        const synced = await MarketingContentModel.updateOne({ _id: content._id, companyCode, campaignSlotId: slot._id }, { $set: finalChanges }, { session });
        if (!synced.matchedCount) throw httpError("Không tìm thấy nội dung bài viết.", 409);
        canonicalUpdates.marketingContentId = content._id;
        const keepDraftState = campaign.prepareInDraft && (slot.status === "awaiting_assets"
          || (slot.status === "ready_to_publish" && slot.platform !== "TikTok"));
        canonicalUpdates.status = slot.awaitingIgenCut || keepDraftState ? slot.status : "pending_approval";
        canonicalUpdates.approvedBy = null;
        canonicalUpdates.approvedAt = null;
        canonicalUpdates.tiktokPublishOptions = null;
      }
    }
    if (Object.keys(canonicalUpdates).length) {
      const changed = await MarketingCampaignSlotModel.updateOne(
        { _id: slotId, campaignId, companyCode, lockId: slot.lockId, status: slot.status },
        { $set: canonicalUpdates, ...(canonicalUpdates.status ? {
          $push: { transitions: { from: slot.status, to: canonicalUpdates.status, reason: campaign.prepareInDraft
            ? "Đã cập nhật nội dung bản nháp." : "Nội dung Sheet đã thay đổi; cần duyệt lại.", at: now } },
        } : {}) }, { session },
      );
      if (!changed.matchedCount) throw httpError("Slot đã thay đổi. Hãy tải lại trước khi lưu.", 409, "REVISION_CONFLICT");
    }
    await CampaignSheetRevisionModel.create([{
      companyCode,
      campaignId,
      actorType,
      actorId: userId,
      operation: context?.revisionOperation || (actorType === "ai" ? "apply_ai_proposal" : "update_row"),
      baseRevision: input.expectedRevision,
      changes: revisionChanges,
      generationJobId: generationId && mongoose.isValidObjectId(generationId) ? generationId : undefined,
    }], { session });
    return {
      slotId,
      revision: updatedRow.revision,
      system: projectSystemValues({ ...slot.toObject(), ...canonicalUpdates }, null),
      fields: Object.fromEntries(updatedRow.fields.filter(field => columnMap.has(field.key)).map((field) => [field.key, field])),
      campaignStatus: campaign.status,
    };
    });
  },

  async updateCells(
    companyCode: string,
    campaignId: string,
    userId: string,
    input: {
      rows: Array<{
        slotId: string;
        expectedRevision: number;
        changes: Array<{ key: string; value?: unknown; locked?: boolean }>;
      }>;
    }
  ) {
    await assertCampaign(companyCode, campaignId);
    const totalCells = input.rows.reduce((sum, row) => sum + row.changes.length, 0);
    if (!input.rows.length || input.rows.length > MAX_ROWS || totalCells > MAX_BULK_CELLS) {
      throw httpError(
        `Mỗi lần dán được tối đa ${MAX_ROWS} dòng và ${MAX_BULK_CELLS} ô.`,
        400,
        "BULK_CELL_LIMIT"
      );
    }
    const results: Array<Awaited<ReturnType<typeof this.updateRow>>> = [];
    const conflicts: Array<{ slotId: string; code?: string; message: string }> = [];
    let updatedCells = 0;
    const batchSize = 5;
    for (let index = 0; index < input.rows.length; index += batchSize) {
      const batch = input.rows.slice(index, index + batchSize);
      const settled = await Promise.all(batch.map(async (rowInput) => {
        try {
          const result = await this.updateRow(
            companyCode,
            campaignId,
            rowInput.slotId,
            userId,
            {
              expectedRevision: rowInput.expectedRevision,
              changes: rowInput.changes,
            }
          );
          return { result, updatedCells: rowInput.changes.length };
        } catch (error) {
          return {
            conflict: {
              slotId: rowInput.slotId,
              code: (error as { code?: string })?.code,
              message: error instanceof Error ? error.message : "Không thể lưu dữ liệu đã dán.",
            },
          };
        }
      }));
      for (const item of settled) {
        if ("result" in item && item.result) {
          results.push(item.result);
          updatedCells += item.updatedCells || 0;
        }
        if ("conflict" in item && item.conflict) conflicts.push(item.conflict);
      }
    }
    return { results, conflicts, updatedCells };
  },

  async createAIPreview(
    companyCode: string,
    campaignId: string,
    userId: string,
    input: {
      slotId: string;
      targetFieldKeys: string[];
      postDraft?: { title: string; bodyText: string; scheduledAt: string };
      expectedRevision: number;
      overwritePolicy?: "empty_only" | "suggest_only" | "replace_selected";
      instruction?: string;
      idempotencyKey: string;
    },
    usageIds?: string[]
  ) {
    const campaign = await assertCampaign(companyCode, campaignId);
    const slot = await MarketingCampaignSlotModel.findOne({ _id: input.slotId, campaignId, companyCode })
      .populate("integrationId", "username")
      .lean();
    if (!slot) throw httpError("Không tìm thấy bài viết trong chiến dịch.", 404);
    const config = await readConfig(companyCode, campaignId);
    const row = await getOrCreateRow(companyCode, campaignId, input.slotId);
    if (row.revision !== input.expectedRevision) {
      throw httpError("Dòng dữ liệu đã thay đổi. Hãy tải lại trước khi dùng AI.", 409, "REVISION_CONFLICT");
    }
    const fields = fieldsToMap(row.fields);
    const system = projectSystemValues(slot, null);
    // Time suggestions are single-post previews. Never enable scheduling for bulk AI jobs.
    const suggestTime = !!input.postDraft && input.overwritePolicy === "suggest_only" && input.targetFieldKeys.length === 1
      && input.targetFieldKeys[0] === "scheduledAt";
    if (suggestTime && !RESCHEDULABLE_SLOT_STATUSES.has(slot.status)
      && !(campaign.prepareInDraft && slot.status === "ready_to_publish")) {
      throw httpError("Bài viết không còn cho phép đổi lịch.", 409);
    }
    const targetColumns = input.targetFieldKeys.map((rawKey) => {
      const key = normalizeKey(rawKey);
      const column = config.columns.find((item) => item.key === key && !item.archived);
      if (!column || (!column.ai.enabled && !suggestTime)) throw httpError(`AI không được bật cho trường ${key}.`, 400);
      const current = fields.get(key);
      if (current?.locked) throw httpError(`Trường ${column.label} đang bị khóa.`, 409, "FIELD_LOCKED");
      const currentValue = current?.value ?? system[key as keyof typeof system];
      if ((input.overwritePolicy || "empty_only") === "empty_only" && currentValue) {
        throw httpError(`Trường ${column.label} đã có dữ liệu.`, 409, "FIELD_NOT_EMPTY");
      }
      return column;
    });
    const existingJob = await CampaignSheetAIJobModel.findOne({ companyCode, idempotencyKey: input.idempotencyKey }).lean();
    if (existingJob) return existingJob;

    const query = [
      campaign.sourceBrief,
      slot.pillar,
      slot.objective,
      slot.topicBrief,
      ...Array.from(fields.values()).map((field) => `${field.key}: ${String(field.value || "")}`),
    ].filter(Boolean).join("\n");
    const needsKnowledge = targetColumns.some((column) =>
      column.ai.sensitiveBusinessField || column.ai.allowedSources.includes("knowledge")
    );
    const knowledge = needsKnowledge
      ? await aiKnowledgeService.searchRelevantContext({
          companyCode,
          query,
          channel: slot.platform === "TikTok" ? "tiktok" : slot.platform === "Zalo" ? "zalo" : "facebook",
          purpose: "marketing",
          topK: 5,
          pageId: getKnowledgePageId(slot.integrationId),
          documentTypes: Array.from(
            new Set(targetColumns.flatMap((column) => column.ai.knowledgeDocumentTypes || []))
          ) as KnowledgeDocumentType[],
        })
      : { contextText: "", items: [], matches: 0 };

    const warnings: string[] = [];
    const allowedColumns = targetColumns.filter((column) => {
      if (column.ai.sensitiveBusinessField && !knowledge.matches) {
        warnings.push(`${column.label}: chưa có bằng chứng phù hợp trong kho tri thức.`);
        return false;
      }
      return true;
    });
    const rowContext = Object.fromEntries(Array.from(fields.values()).map((field) => [field.key, field.value]));
    if (input.postDraft) Object.assign(rowContext, input.postDraft);
    if (suggestTime) {
      Object.assign(rowContext, {
        startDate: campaign.startDate, endDate: campaign.endDate, timezone: campaign.timezone,
        currentTime: new Date().toISOString(),
      });
    }
    let generatedFields: Record<string, { value: unknown; confidence?: number }> = {};

    if (allowedColumns.length > 0) {
      const model = ERP_LLM_MODEL;
      const result = await withAiUsage({ companyCode, userId, campaignId, slotId: input.slotId, usageIds }, () => openrouterChat({
        model,
        temperature: 0.65,
        jsonMode: true,
        responseSchema: {
          type: "object",
          properties: Object.fromEntries(allowedColumns.map((column) => [
            column.key,
            {
              type: "object",
              properties: {
                value: { type: column.dataType === "number" || column.dataType === "currency" ? "number" : "string" },
                confidence: { type: "number" },
              },
              required: ["value", "confidence"],
            },
          ])),
          required: allowedColumns.map((column) => column.key),
        },
        messages: [
          {
            role: "system",
            content: "Bạn là trợ lý điền dữ liệu Campaign Content Sheet. Chỉ tạo các trường được yêu cầu. Không bịa giá, ưu đãi, chính sách, tồn kho, liên hệ hoặc cam kết. Trả JSON đúng schema."
              + (allowedColumns.some(column => column.key === "bodyText") ? " " + POST_FORMAT : "")
              + (suggestTime ? " Đề xuất một giờ đăng phù hợp với nội dung và nền tảng, ưu tiên ngày đã chọn nếu không có yêu cầu khác. Chỉ chọn thời điểm trong tương lai thuộc khoảng ngày chiến dịch. Trả scheduledAt.value dạng YYYY-MM-DDTHH:mm theo timezone chiến dịch, không có hậu tố múi giờ." : ""),
          },
          {
            role: "user",
            content: `CHIẾN DỊCH:\n${campaign.sourceBrief}\n\nDỮ LIỆU SLOT:\n${JSON.stringify(system)}\n\nDỮ LIỆU NGƯỜI DÙNG:\n${JSON.stringify(rowContext)}\n\nKHO TRI THỨC:\n${knowledge.contextText || "Không có"}\n\nTRƯỜNG CẦN TẠO:\n${allowedColumns.map((column) => `- ${column.key} (${column.label}): ${column.ai.instruction || "Điền phù hợp dữ liệu hiện có"}`).join("\n")}\n\nYÊU CẦU THÊM:\n${input.instruction || "Không có"}`,
          },
        ],
      }));
      try {
        generatedFields = JSON.parse(result.text);
      } catch {
        throw httpError("AI trả về dữ liệu không hợp lệ.", 502, "INVALID_AI_RESPONSE");
      }
    }

    if (suggestTime) {
      const suggestion = parseCampaignScheduleValue(generatedFields?.scheduledAt?.value, campaign.timezone);
      if (suggestion.date < campaign.startDate || suggestion.date > campaign.endDate || suggestion.scheduledAt.getTime() <= Date.now()) {
        throw httpError("Giờ AI đề xuất đã qua hoặc ngoài chiến dịch. Hãy chọn giờ khác.", 422);
      }
      generatedFields.scheduledAt.value = suggestion.date + "T" + suggestion.time;
    }
    const references: ICampaignSheetReference[] = (knowledge.items || []).slice(0, 5).flatMap((item: any) => [
      {
        kind: "knowledge_document" as const,
        id: item.documentId,
        title: item.title,
        version: item.version,
        excerpt: String(item.text || "").slice(0, 300),
      },
      {
        kind: "knowledge_chunk" as const,
        id: item.chunkId,
        title: item.title,
        version: item.version,
        excerpt: String(item.text || "").slice(0, 300),
      },
    ]);
    if (allowedColumns.some(column => column.key === "bodyText") && typeof generatedFields.bodyText?.value === "string") {
      const sheetTags = fields.get("hashtags")?.value;
      const aiTags = !sheetTags && allowedColumns.some(column => column.key === "hashtags") && generatedFields.hashtags?.value;
      const generatedTags = aiTags ? (String(aiTags).match(/[\p{L}\p{M}\p{N}_]+/gu) || []).map(tag => "#" + tag).join(" ") : "";
      generatedFields.bodyText.value = formatCampaignPost(
        [generatedFields.bodyText.value, generatedTags].filter(Boolean).join("\n\n"), slot.topicBrief || campaign.title,
        [...(campaign.rules?.requiredHashtags || []), String(sheetTags || "")], "", campaign.title,
      );
      if (aiTags) generatedFields.hashtags.value = String(generatedFields.bodyText.value).split("\n").pop()?.match(/^(?:#[\p{L}\p{M}\p{N}_]+\s*)+$/u)?.[0] || "";
    }
    const proposalFields = allowedColumns.map((column) => ({
      key: column.key,
      value: normalizeValue(column, generatedFields[column.key]?.value ?? ""),
      confidence: Math.max(0, Math.min(1, Number(generatedFields[column.key]?.confidence || 0))),
      references: column.ai.allowedSources.includes("knowledge") ? references : [],
    }));
    const estimatedCost = 1;
    const job = await CampaignSheetAIJobModel.create({
      companyCode,
      campaignId,
      createdBy: userId,
      operation: targetColumns.length === 1 ? "cell" : "row",
      overwritePolicy: input.overwritePolicy || "empty_only",
      targetSlotIds: [slot._id],
      targetFieldKeys: targetColumns.map((column) => column.key),
      status: "awaiting_review",
      totalItems: targetColumns.length,
      completedItems: proposalFields.length,
      failedItems: targetColumns.length - proposalFields.length,
      conflictedItems: 0,
      progress: 100,
      modelName: campaign.qualityMode || "premium",
      estimatedCost,
      actualCost: allowedColumns.length > 0 ? 1 : 0,
      usageUnit: "ai_calls",
      idempotencyKey: input.idempotencyKey,
      proposals: [{
        slotId: slot._id,
        expectedRevision: row.revision,
        fields: proposalFields,
        warnings,
        status: proposalFields.length > 0 ? "proposed" : "failed",
      }],
      completedAt: new Date(),
    });
    return job.toObject();
  },

  async applyAIProposal(companyCode: string, campaignId: string, jobId: string, userId: string, fieldKeys?: string[]) {
    const lockId = crypto.randomUUID();
    const now = new Date();
    const job = await CampaignSheetAIJobModel.findOneAndUpdate(
      { _id: jobId, companyCode, campaignId, status: { $in: ["awaiting_review", "partial"] },
        $or: [{ lockExpiresAt: null }, { lockExpiresAt: { $lte: now } }] },
      { $set: { status: "applying", lockId, lockedAt: now, lockExpiresAt: new Date(now.getTime() + 20 * 60_000) }, $unset: { cancelRequestedAt: 1, errorMessage: 1 } },
      { returnDocument: "after" },
    );
    if (!job) throw httpError("Đề xuất AI không còn ở trạng thái có thể áp dụng.", 409);
    const scope = { _id: job._id, companyCode, campaignId, lockId, status: "applying" as const };
    const heartbeat = setInterval(() => {
      void CampaignSheetAIJobModel.updateOne(scope, { $set: { lockExpiresAt: new Date(Date.now() + 20 * 60_000) } }).catch(console.error);
    }, 30_000);
    heartbeat.unref();
    let applied = 0;
    let conflicted = 0;
    let failed = 0;
    try {
    for (const proposal of job.proposals) {
      const current = await CampaignSheetAIJobModel.findOne(scope).lean();
      if (!current) throw httpError("Lượt áp dụng AI đã chuyển sang tiến trình khác.", 409, "APPLY_LEASE_LOST");
      if (current.cancelRequestedAt) break;
      // Recover a committed row whose job acknowledgement was interrupted.
      const row = await CampaignSheetRowModel.findOne({ companyCode, campaignId, slotId: proposal.slotId }).lean();
      let recovered = false;
      for (const field of proposal.fields) {
        const stored = row?.fields.find((item) => item.key === field.key);
        if (!field.applied && stored?.generationId === String(job._id) && JSON.stringify(stored.value) === JSON.stringify(field.value)) {
          field.applied = true;
          recovered = true;
        }
      }
      if (recovered && row?.revision === proposal.expectedRevision + 1) proposal.expectedRevision = row.revision;
      const selectedFields = proposal.fields.filter((field) => !field.applied && (!fieldKeys?.length || fieldKeys.includes(field.key)));
      if (!selectedFields.length) {
        proposal.status = proposal.fields.every((field) => field.applied) ? "applied" : "proposed";
        continue;
      }
      try {
        const updated = await this.updateRow(
          companyCode,
          campaignId,
          String(proposal.slotId),
          userId,
          {
            expectedRevision: proposal.expectedRevision,
            changes: selectedFields.map((field) => ({
              key: field.key,
              value: field.value,
              references: field.references,
            })),
          },
          "ai",
          String(job._id),
          { applyLockId: lockId },
        );
        for (const field of selectedFields) field.applied = true;
        proposal.expectedRevision = updated.revision;
        proposal.status = proposal.fields.every((field) => field.applied) ? "applied" : "proposed";
        applied += selectedFields.length;
      } catch (error: any) {
        proposal.status = error?.code === "REVISION_CONFLICT" ? "conflict" : "failed";
        if (proposal.status === "conflict") conflicted += 1;
        else failed += 1;
        proposal.warnings.push(String(error?.message || "Không thể áp dụng đề xuất AI.").slice(0, 500));
      }
      const saved = await CampaignSheetAIJobModel.updateOne(scope, { $set: { proposals: job.proposals } });
      if (!saved.matchedCount) throw httpError("Lượt áp dụng AI đã chuyển sang tiến trình khác.", 409, "APPLY_LEASE_LOST");
    }
    const pending = job.proposals.some((proposal) => proposal.fields.some((field) => !field.applied));
    const finished = await CampaignSheetAIJobModel.findOneAndUpdate(scope, [{ $set: {
      proposals: { $literal: job.toObject().proposals },
      conflictedItems: conflicted, failedItems: failed,
      status: { $cond: [{ $ifNull: ["$cancelRequestedAt", false] }, "cancelled", pending || failed || conflicted ? "partial" : "completed"] },
      completedAt: "$$NOW", lockId: "$$REMOVE", lockedAt: "$$REMOVE", lockExpiresAt: "$$REMOVE",
    } }], { returnDocument: "after", updatePipeline: true });
    if (!finished) throw httpError("Lượt áp dụng AI đã chuyển sang tiến trình khác.", 409, "APPLY_LEASE_LOST");
    return { job: finished.toObject(), applied, conflicted, failed };
    } catch (error) {
      await CampaignSheetAIJobModel.updateOne(scope, { $set: { status: "partial", errorMessage: error instanceof Error ? error.message : "Lượt áp dụng AI bị gián đoạn." },
        $unset: { lockId: 1, lockedAt: 1, lockExpiresAt: 1 } }).catch(console.error);
      throw error;
    } finally {
      clearInterval(heartbeat);
    }
  },

  async createBulkAIJob(
    companyCode: string,
    campaignId: string,
    userId: string,
    input: {
      slotIds: string[];
      targetFieldKeys: string[];
      overwritePolicy?: "empty_only" | "suggest_only" | "replace_selected";
      idempotencyKey: string;
    }
  ) {
    const campaign = await assertCampaign(companyCode, campaignId);
    const slotIds = Array.from(new Set(input.slotIds.map(String)));
    if (slotIds.length === 0 || slotIds.length > MAX_AI_ROWS) {
      throw httpError(`Mỗi lượt AI hàng loạt xử lý từ 1 đến ${MAX_AI_ROWS} dòng.`, 400);
    }
    const config = await readConfig(companyCode, campaignId);
    const targetFieldKeys = Array.from(new Set(input.targetFieldKeys.map(normalizeKey)));
    const availableKeys = new Set(
      config.columns.filter((column) => !column.archived && column.ai.enabled).map((column) => column.key)
    );
    if (!targetFieldKeys.length || targetFieldKeys.some((key) => !availableKeys.has(key))) {
      throw httpError("Có trường không tồn tại hoặc chưa được phép dùng AI.", 400);
    }
    const validSlots = await MarketingCampaignSlotModel.countDocuments({
      _id: { $in: slotIds },
      companyCode,
      campaignId,
      status: { $nin: ["published", "cancelled"] },
    });
    if (validSlots !== slotIds.length) {
      throw httpError("Một số dòng không thuộc chiến dịch hoặc không còn được chỉnh sửa.", 400);
    }
    const existing = await CampaignSheetAIJobModel.findOne({
      companyCode,
      idempotencyKey: input.idempotencyKey,
    }).lean();
    if (existing) return existing;
    const unitCost = 1;
    const job = await CampaignSheetAIJobModel.create({
      companyCode,
      campaignId,
      createdBy: userId,
      operation: targetFieldKeys.length === 1 ? "column" : "selection",
      overwritePolicy: input.overwritePolicy || "empty_only",
      targetSlotIds: slotIds,
      targetFieldKeys,
      status: "queued",
      totalItems: slotIds.length,
      completedItems: 0,
      failedItems: 0,
      conflictedItems: 0,
      progress: 0,
      modelName: campaign.qualityMode || "premium",
      estimatedCost: unitCost * slotIds.length,
      actualCost: 0,
      usageUnit: "ai_calls",
      idempotencyKey: input.idempotencyKey,
      proposals: [],
      attemptCount: 0,
    });
    return job.toObject();
  },

  async processBulkAIJob(jobId: string) {
    const lockId = crypto.randomUUID();
    const now = new Date();
    const lockExpiresAt = new Date(now.getTime() + 20 * 60_000);
    const job = await CampaignSheetAIJobModel.findOneAndUpdate(
      {
        _id: jobId,
        status: "queued",
        attemptCount: { $lt: 3 },
        $or: [
          { lockExpiresAt: { $exists: false } },
          { lockExpiresAt: null },
          { lockExpiresAt: { $lte: now } },
        ],
      },
      {
        $set: { status: "processing", lockId, lockedAt: now, lockExpiresAt, startedAt: now, errorMessage: "" },
        $inc: { attemptCount: 1 },
      },
      { returnDocument: "after" }
    );
    if (!job) return null;

    return runLeasedCampaignAIJob(CampaignSheetAIJobModel, job, lockId, async () => {
    const campaign = await MarketingCampaignModel.findOne({ _id: job.campaignId, companyCode: job.companyCode }).lean();
    if (!campaign) throw httpError("Chiến dịch của AI job không còn tồn tại.", 404);
    const unitCost = 1;
    const existingProposalSlots = new Set(job.proposals.map((proposal) => String(proposal.slotId)));
    const pendingSlotIds = job.targetSlotIds.filter((slotId) => !existingProposalSlots.has(String(slotId)));
    const batchSize = 2;

    for (let index = 0; index < pendingSlotIds.length; index += batchSize) {
      const latest = await CampaignSheetAIJobModel.findOne({ _id: job._id, companyCode: job.companyCode, lockId, status: "processing" }).select("cancelRequestedAt status").lean();
      if (!latest) return null;
      if (latest?.cancelRequestedAt || latest?.status === "cancelled") {
        await CampaignSheetAIJobModel.updateOne(
          { _id: job._id, lockId },
          { $set: { status: "cancelled", completedAt: new Date(), progress: Math.round((job.completedItems / Math.max(job.totalItems, 1)) * 100) }, $unset: { lockId: 1, lockExpiresAt: 1 } }
        );
        return CampaignSheetAIJobModel.findById(job._id).lean();
      }

      const batch = pendingSlotIds.slice(index, index + batchSize);
      const batchResults = await Promise.all(batch.map(async (slotId) => {
        const usageIds: string[] = [];
        try {
          const row = await getOrCreateRow(job.companyCode, String(job.campaignId), String(slotId));
          const parentKey = job.idempotencyKey.length > 174
            ? crypto.createHash("sha256").update(job.idempotencyKey).digest("hex") : job.idempotencyKey;
          const childKey = `${parentKey}:${String(slotId)}`;
          const child = await this.createAIPreview(
            job.companyCode,
            String(job.campaignId),
            job.createdBy,
            {
              slotId: String(slotId),
              targetFieldKeys: job.targetFieldKeys,
              expectedRevision: row.revision,
              overwritePolicy: job.overwritePolicy,
              idempotencyKey: childKey,
            },
            usageIds
          );
          await walletService.deductBalance(
            job.createdBy,
            Number(child.actualCost ?? unitCost),
            "Chi phí AI hàng loạt Campaign Content Sheet",
            `campaign-sheet-ai:${job.companyCode}:${childKey}`
          );
          return {
            proposal: child.proposals?.[0] || {
              slotId,
              expectedRevision: row.revision,
              fields: [],
              warnings: ["AI không trả về đề xuất."],
              status: "failed",
            },
            failed: child.proposals?.[0]?.fields?.length ? 0 : 1,
            cost: Number(child.actualCost ?? unitCost),
          };
        } catch (error) {
          return {
            proposal: {
              slotId,
              expectedRevision: 0,
              fields: [],
              warnings: [error instanceof Error ? error.message : "AI xử lý dòng thất bại."],
              status: "failed" as const,
            },
            failed: 1,
            cost: usageIds.length,
          };
        }
      }));

      const completed = job.completedItems + Math.min(index + batch.length, pendingSlotIds.length);
      const failedDelta = batchResults.reduce((sum, result) => sum + result.failed, 0);
      const costDelta = batchResults.reduce((sum, result) => sum + result.cost, 0);
      await CampaignSheetAIJobModel.updateOne(
        { _id: job._id, lockId },
        {
          $push: { proposals: { $each: batchResults.map((result) => result.proposal) } },
          $set: {
            completedItems: completed,
            progress: Math.round((completed / Math.max(job.totalItems, 1)) * 100),
            lockExpiresAt: new Date(Date.now() + 20 * 60_000),
          },
          $inc: { failedItems: failedDelta, actualCost: costDelta },
        }
      );
    }

    const finalJob = await CampaignSheetAIJobModel.findOne({ _id: job._id, companyCode: job.companyCode, lockId, status: "processing" });
    if (!finalJob) return null;
    const proposedCount = finalJob.proposals.filter((proposal) => proposal.fields.length > 0).length;
    const status = proposedCount === 0 ? "failed" : finalJob.failedItems > 0 ? "partial" : "awaiting_review";
    return completeCampaignAIJob(CampaignSheetAIJobModel, job, lockId, status);
    });
  },

  async failBulkAIJob(jobId: string, error: unknown) {
    const message = error instanceof Error ? error.message : "AI job hàng loạt thất bại.";
    return CampaignSheetAIJobModel.findOneAndUpdate(
      { _id: jobId, status: "queued" },
      {
        $set: { status: "failed", errorMessage: message.slice(0, 1000), completedAt: new Date() },
        $unset: { lockId: 1, lockExpiresAt: 1 },
      },
      { returnDocument: "after" }
    );
  },

  async listAssistantAIJobSummaries(
    companyCode: string,
    campaignId: string,
    options: { status?: CampaignSheetAIJobStatus; limit?: number } = {}
  ) {
    await assertCampaign(companyCode, campaignId);
    const filter: Record<string, unknown> = { companyCode, campaignId };
    if (options.status) filter.status = options.status;
    const limit = Math.max(1, Math.min(100, Math.trunc(options.limit || 20)));
    const jobs = await CampaignSheetAIJobModel.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .limit(limit)
      .select("_id operation status totalItems completedItems failedItems conflictedItems progress startedAt completedAt createdAt updatedAt")
      .lean();
    return jobs.map((job) => ({
      _id: String(job._id),
      operation: job.operation,
      status: job.status,
      totalItems: job.totalItems,
      completedItems: job.completedItems,
      failedItems: job.failedItems,
      conflictedItems: job.conflictedItems,
      progress: job.progress,
      startedAt: job.startedAt,
      completedAt: job.completedAt,
      createdAt: job.createdAt,
      updatedAt: job.updatedAt,
    }));
  },

  async getAIJob(companyCode: string, campaignId: string, jobId: string) {
    await assertCampaign(companyCode, campaignId);
    const job = await CampaignSheetAIJobModel.findOne({ _id: jobId, companyCode, campaignId }).lean();
    if (!job) throw httpError("Không tìm thấy AI job.", 404);
    return job;
  },

  async cancelAIJob(companyCode: string, campaignId: string, jobId: string) {
    await assertCampaign(companyCode, campaignId);
    const job = await CampaignSheetAIJobModel.findOneAndUpdate(
      { _id: jobId, companyCode, campaignId, status: { $in: ["queued", "processing", "applying"] } },
      [
        {
          $set: {
            cancelRequestedAt: "$$NOW",
            status: { $cond: [{ $eq: ["$status", "queued"] }, "cancelled", "$status"] },
            completedAt: { $cond: [{ $eq: ["$status", "queued"] }, "$$NOW", "$completedAt"] },
          },
        },
      ],
      { returnDocument: "after", updatePipeline: true }
    );
    if (!job) throw httpError("AI job không còn ở trạng thái có thể hủy.", 409);
    return job.toObject();
  },

  async retryAIJob(companyCode: string, campaignId: string, jobId: string) {
    await assertCampaign(companyCode, campaignId);
    const job = await CampaignSheetAIJobModel.findOne({
      _id: jobId,
      companyCode,
      campaignId,
      status: { $in: ["failed", "partial", "cancelled"] },
    });
    if (!job) throw httpError("AI job không thể thử lại ở trạng thái hiện tại.", 409);
    job.proposals = job.proposals.filter((proposal) =>
      proposal.status !== "failed" && proposal.fields.length > 0
    ) as typeof job.proposals;
    job.completedItems = job.proposals.length;
    job.failedItems = 0;
    job.conflictedItems = 0;
    job.progress = Math.round((job.completedItems / Math.max(job.totalItems, 1)) * 100);
    job.status = "queued";
    job.attemptCount = 0;
    job.errorMessage = "";
    job.cancelRequestedAt = undefined;
    job.completedAt = undefined;
    job.lockId = undefined;
    job.lockedAt = undefined;
    job.lockExpiresAt = undefined;
    await job.save();
    return job.toObject();
  },

  async recoverStaleAIJobs() {
    await CampaignSheetAIJobModel.updateMany(
      { status: "applying", $or: [{ lockExpiresAt: null }, { lockExpiresAt: { $lte: new Date() } }] },
      [{ $set: { status: { $cond: [{ $ifNull: ["$cancelRequestedAt", false] }, "cancelled", "partial"] },
        errorMessage: "Lượt áp dụng AI bị gián đoạn. Có thể tiếp tục áp dụng phần còn lại.",
        lockId: "$$REMOVE", lockedAt: "$$REMOVE", lockExpiresAt: "$$REMOVE" } }], { updatePipeline: true },
    );
    return recoverCampaignAIJobs(CampaignSheetAIJobModel);
  },

  async getWorkerInput(companyCode: string, campaignId: string, slotId: string) {
    const [config, row] = await Promise.all([
      CampaignSheetConfigModel.findOne({ companyCode, campaignId }).lean(),
      CampaignSheetRowModel.findOne({ companyCode, campaignId, slotId }).lean(),
    ]);
    if (!config || !row) {
      return {
        contextText: "",
        titleOverride: "",
        bodyOverride: "",
        rowRevision: 0,
        configRevision: config?.revision || 0,
      };
    }
    const columns = await availableColumns(companyCode, config.columns);
    const columnMap = new Map(columns.filter((column) => !column.archived).map((column) => [column.key, column]));
    const contextLines: string[] = [];
    let titleOverride = "";
    let bodyOverride = "";

    for (const field of row.fields) {
      if (field.key === "studioImagePrompt" || field.key === "studioVideoPrompt") continue;
      const column = columnMap.get(field.key);
      if (!column || field.value === "" || field.value === null || field.value === undefined) continue;
      const value = Array.isArray(field.value) ? field.value.join(", ") : String(field.value);
      const source = field.references?.length
        ? ` | Nguồn: ${field.references.map((reference) => reference.title || reference.id).filter(Boolean).slice(0, 3).join(", ")}`
        : "";
      contextLines.push(`- ${column.label} [${column.fieldPolicy}${field.locked ? ", đã khóa" : ""}]: ${value}${source}`);
      if ((field.locked || field.source === "user") && column.fieldPolicy === "approved_override") {
        if (field.key === "title") titleOverride = value;
        if (field.key === "bodyText") bodyOverride = value;
      }
    }

    return {
      contextText: contextLines.length
        ? `DỮ LIỆU CONTENT SHEET ĐÃ ĐƯỢC NGƯỜI DÙNG CHẤP NHẬN (phải tôn trọng, không tự thêm dữ kiện trái ngược):\n${contextLines.join("\n")}`
        : "",
      titleOverride,
      bodyOverride,
      rowRevision: row.revision,
      configRevision: config.revision,
    };
  },

  async listRevisions(companyCode: string, campaignId: string, limit = 50) {
    await assertCampaign(companyCode, campaignId);
    return CampaignSheetRevisionModel.find({ companyCode, campaignId })
      .sort({ createdAt: -1 })
      .limit(Math.min(Math.max(limit, 1), 100))
      .lean();
  },

  async revertRevision(companyCode: string, campaignId: string, revisionId: string, userId: string) {
    await assertCampaign(companyCode, campaignId);
    const revision = await CampaignSheetRevisionModel.findOne({ _id: revisionId, companyCode, campaignId }).lean();
    if (!revision) throw httpError("Không tìm thấy phiên bản cần hoàn tác.", 404);
    const alreadyReverted = await CampaignSheetRevisionModel.exists({
      companyCode,
      campaignId,
      operation: `revert:${revisionId}`,
    });
    if (alreadyReverted) throw httpError("Phiên bản này đã được hoàn tác trước đó.", 409);
    const grouped = new Map<string, Array<{ key: string; value: unknown }>>();
    for (const change of revision.changes) {
      const slotId = String(change.slotId);
      const changes = grouped.get(slotId) || [];
      changes.push({ key: change.fieldKey, value: change.before ?? "" });
      grouped.set(slotId, changes);
    }
    let revertedRows = 0;
    const conflicts: string[] = [];
    for (const [slotId, changes] of grouped) {
      const operation = `revert:${revisionId}:row:${slotId}`;
      if (await CampaignSheetRevisionModel.exists({ companyCode, campaignId, operation })) {
        revertedRows += 1;
        continue;
      }
      try {
        const row = await getOrCreateRow(companyCode, campaignId, slotId);
        await this.updateRow(
          companyCode,
          campaignId,
          slotId,
          userId,
          { expectedRevision: row.revision, changes },
          "user", undefined, { revisionOperation: operation },
        );
        revertedRows += 1;
      } catch (error) {
        if ((error as { code?: string }).code === "ROW_ALREADY_REVERTED") revertedRows += 1;
        else conflicts.push(`${slotId}: ${error instanceof Error ? error.message : "Không thể hoàn tác"}`);
      }
    }
    if (!conflicts.length) await CampaignSheetRevisionModel.create({
      companyCode,
      campaignId,
      actorType: "user",
      actorId: userId,
      operation: `revert:${revisionId}`,
      baseRevision: revision.baseRevision,
      changes: [],
    });
    return { revertedRows, conflicts };
  },
};
