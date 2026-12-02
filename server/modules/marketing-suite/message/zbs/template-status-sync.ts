import type { ZbsTemplateStatusWebhookPayload } from "../service/messenger-background-jobs";
import { ZbsTemplateModel } from "./model";
import { fetchZbsTemplate } from "./provider";

const POLL_DELAYS_MS = [60_000, 5 * 60_000, 15 * 60_000, 30 * 60_000, 60 * 60_000];
const MAX_POLL_AGE_MS = 24 * 60 * 60_000;
const FINAL_REVIEW_STATUSES = new Set(["ENABLE", "REJECT"]);
const STOP_STATUSES = new Set(["ENABLE", "REJECT", "DELETE", "DISABLE"]);

type PollPayload = ZbsTemplateStatusWebhookPayload & { pollStartedAt?: string; pollCount?: number };

async function saveTemplate(payload: PollPayload, template: Awaited<ReturnType<typeof fetchZbsTemplate>>) {
  const query = { companyCode: payload.companyCode, oaId: payload.oaId, appId: payload.appId, templateId: payload.templateId };
  const previous = await ZbsTemplateModel.findOne(query).select("mapping").lean();
  const { mapping: _mapping, ...details } = template;
  await ZbsTemplateModel.updateOne(query, {
    $set: { ...details, syncedAt: new Date(), detailsError: "" },
    $setOnInsert: { mapping: previous?.mapping || {} },
  }, { upsert: true });
}

async function saveWebhookStatus(payload: PollPayload) {
  const query = { companyCode: payload.companyCode, oaId: payload.oaId, appId: payload.appId, templateId: payload.templateId };
  const stopStatus = payload.newStatus === "DELETE" || payload.newStatus === "DISABLE";
  await ZbsTemplateModel.updateOne(query, {
    $set: {
      status: payload.newStatus, syncedAt: new Date(), detailsError: "",
      ...(stopStatus ? { uidSupported: false, phoneSupported: false } : {}),
    },
    $setOnInsert: { name: payload.templateId, params: [], buttons: [], previewUrl: "", mapping: {}, uidSupported: false, phoneSupported: false },
  }, { upsert: true });
}

function scheduleNextPoll(payload: PollPayload, now: number) {
  const startedAt = Number(payload.pollStartedAt) || now;
  if (now - startedAt >= MAX_POLL_AGE_MS) return null;
  const pollCount = Math.max(0, Math.floor(Number(payload.pollCount) || 0));
  const delay = POLL_DELAYS_MS[Math.min(pollCount, POLL_DELAYS_MS.length - 1)];
  return {
    rescheduleAt: new Date(now + delay),
    payload: { ...payload, pollStartedAt: String(startedAt), pollCount: pollCount + 1 },
  };
}

async function markPollingExpired(payload: PollPayload) {
  await ZbsTemplateModel.updateOne({
    companyCode: payload.companyCode, oaId: payload.oaId, appId: payload.appId, templateId: payload.templateId,
  }, { $set: { detailsError: "Zalo chưa trả trạng thái duyệt cuối cùng. Hệ thống sẽ cập nhật tiếp khi nhận webhook mới." } });
}

/** Refresh one changed template and poll only while Zalo reports PENDING_REVIEW. */
export async function processZbsTemplateStatusWebhook(input: ZbsTemplateStatusWebhookPayload, now = Date.now()) {
  const payload: PollPayload = input;
  if (!Number(payload.pollCount)) await saveWebhookStatus(payload);
  if (payload.newStatus === "DELETE" || payload.newStatus === "DISABLE") {
    return null;
  }

  let template: Awaited<ReturnType<typeof fetchZbsTemplate>>;
  try {
    template = await fetchZbsTemplate(payload.companyCode, payload.oaId, payload.templateId, payload.appId);
  } catch (error) {
    const statusCode = Number((error as { statusCode?: number })?.statusCode || 0);
    if ([403, 409, 422].includes(statusCode)) {
      await ZbsTemplateModel.updateOne({
        companyCode: payload.companyCode, oaId: payload.oaId, appId: payload.appId, templateId: payload.templateId,
      }, { $set: { detailsError: error instanceof Error ? error.message : "Không tải được chi tiết template từ Zalo." } });
      return null;
    }
    const retry = scheduleNextPoll(payload, now);
    if (retry) return retry;
    await markPollingExpired(payload);
    return null;
  }

  await saveTemplate(payload, template);
  const actualStatus = String(template.status || "").toUpperCase();
  if (FINAL_REVIEW_STATUSES.has(actualStatus) || STOP_STATUSES.has(actualStatus)) return null;
  if (actualStatus !== "PENDING_REVIEW") return null;

  const retry = scheduleNextPoll(payload, now);
  if (retry) return retry;
  await markPollingExpired(payload);
  return null;
}
