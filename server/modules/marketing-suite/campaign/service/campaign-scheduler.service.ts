import { syncCampaignRenderFiles } from "./igencut-drive-sync";
import { checkDueFacebookPages } from "../../shared/service/facebook-page-health";
import { CompanyModel } from "../../../../model/company.model";
import { campaignWorkFilter, canPrepareVideo } from "../campaign-work";
import { includesCompleteFeatures } from "../../../../service/erp-features";
import { MarketingCampaignSlotModel } from "../model/marketing-campaign-slot.model.ts";
import { MarketingCampaignModel } from "../model/marketing-campaign.model.ts";
import { campaignQueueService } from "../queue/campaign-queue";
import { MarketingCampaignSlotStatus } from "../interface/marketing-campaign-slot.interface.ts";
import type { MarketingCampaignPlatform } from "../interface/marketing-campaign.interface.ts";
import { recoverCampaignSlots } from "./campaign-recovery.service";
import { MetricsSyncService } from "../../shared/service/metrics-sync.service";
import {
  formatDateInTimezone,
  resolveMonthlyPrepareAt,
} from "./marketing-campaign-schedule.service.ts";

const COMPANY_CONCURRENCY_LIMIT = 3;
const SCHEDULER_BATCH_LIMIT = 100;
const PUBLISH_SCHEDULER_BATCH_LIMIT = 100;
const STALE_QUEUE_RESERVATION_MS = 15 * 60 * 1000;
const PREPARATION_WORKLOAD_STATUSES: MarketingCampaignSlotStatus[] = [
  "queued",
  "generating",
  "researching",
  "writing",
  "scoring",
  "generating_media",
  "verifying",
];

// Filter before applying the batch limit so unavailable tenants cannot fill the queue.
async function eligibleCampaigns<T extends { companyCode: string }>(campaigns: T[]): Promise<T[]> {
  if (!campaigns.length) return [];
  const codes = [...new Set(campaigns.map(campaign => campaign.companyCode))];
  const companies = await CompanyModel.find({ code: { $in: codes }, enabledModules: "social-marketing" })
    .select("code serviceSubscription").lean();
  const eligible = new Set(companies.filter(company => includesCompleteFeatures(company.serviceSubscription)).map(company => company.code));
  return campaigns.filter(campaign => eligible.has(campaign.companyCode));
}

async function migrateLegacyMonthlyPreparationSchedules(campaignId?: string) {
  const filter: Record<string, unknown> = {
    status: "active",
    preparationScheduleVersion: { $ne: 2 },
  };
  if (campaignId) filter._id = campaignId;

  const campaigns = await MarketingCampaignModel.find(filter)
    .select("_id companyCode startDate timezone createdAt")
    .lean();

  for (const campaign of await eligibleCampaigns(campaigns)) {
    const slots = await MarketingCampaignSlotModel.find({
      campaignId: campaign._id,
      companyCode: campaign.companyCode,
      status: { $in: ["planned", "retrying"] },
    })
      .select("_id scheduledAt status")
      .lean();

    const preparationGroups = new Map<string, {
      prepareAt: Date;
      status: MarketingCampaignSlotStatus;
      slotIds: Array<typeof slots[number]["_id"]>;
    }>();
    for (const slot of slots) {
      const slotDate = formatDateInTimezone(slot.scheduledAt, campaign.timezone);
      const prepareAt = resolveMonthlyPrepareAt({
        campaignStartDate: campaign.startDate,
        slotDate,
        timezone: campaign.timezone,
        campaignCreatedAt: campaign.createdAt,
        leadDays: 10,
      });
      const key = `${slot.status}:${prepareAt.toISOString()}`;
      const group = preparationGroups.get(key) || {
        prepareAt,
        status: slot.status,
        slotIds: [],
      };
      group.slotIds.push(slot._id);
      preparationGroups.set(key, group);
    }

    for (const group of preparationGroups.values()) {
      await MarketingCampaignSlotModel.updateMany(
        {
          _id: { $in: group.slotIds },
          campaignId: campaign._id,
          companyCode: campaign.companyCode,
          status: group.status,
        },
        {
          $set: { prepareAt: group.prepareAt },
          $push: {
            transitions: {
              from: group.status,
              to: group.status,
              reason: "Preparation schedule migrated to monthly batches",
              at: new Date(),
            },
          },
        }
      );
    }

    await MarketingCampaignModel.updateOne(
      {
        _id: campaign._id,
        companyCode: campaign.companyCode,
        preparationScheduleVersion: { $ne: 2 },
      },
      {
        $set: {
          preparationMode: "monthly",
          monthlyPreparationLeadDays: 10,
          preparationScheduleVersion: 2,
        },
      }
    );
  }
}

/**
 * Checks whether a given company can process a new campaign slot based on active slots count.
 */
export async function canCompanyProcessSlot(companyCode: string): Promise<boolean> {
  const { companyModuleEnabled } = await import("../../shared/access");
  if (!await companyModuleEnabled(companyCode, "social-marketing")) return false;
  const activeCount = await MarketingCampaignSlotModel.countDocuments({
    companyCode,
    status: { $in: PREPARATION_WORKLOAD_STATUSES },
  });

  return activeCount < COMPANY_CONCURRENCY_LIMIT;
}

/**
 * Enqueues monthly preparation batches whose persisted prepareAt instant is due.
 * Slot reservation changes the status to queued before touching BullMQ so recurring
 * scans cannot enqueue the same slot and the per-company cap includes queue depth.
 */
export async function scanAndEnqueueDueSlots(options?: {
  immediateCompany?: string;
  slotId?: string;
  campaignId?: string;
  limit?: number;
  platform?: MarketingCampaignPlatform;
}): Promise<{ enqueued: number; deferred: number; slotIds: string[] }> {
  const now = new Date();
  if (!options?.immediateCompany) await migrateLegacyMonthlyPreparationSchedules(options?.campaignId);
  const campaignFilter: Record<string, unknown> = campaignWorkFilter("prepare");
  if (options?.campaignId) campaignFilter._id = options.campaignId;
  if (options?.platform) campaignFilter.platforms = options.platform;

  if (options?.immediateCompany) Object.assign(campaignFilter, {
    companyCode: options.immediateCompany, campaignType: "single", publishWhenReady: true,
  });
  const activeCampaigns = await eligibleCampaigns(await MarketingCampaignModel.find(campaignFilter)
    .select("_id companyCode campaignType publishWhenReady").lean());
  if (activeCampaigns.length === 0) return { enqueued: 0, deferred: 0, slotIds: [] };

  const activeCampaignIds = activeCampaigns.map((c) => c._id);
  const companyByCampaign = new Map<string, string>();
  activeCampaigns.forEach((c) => companyByCampaign.set(String(c._id), c.companyCode));

  await MarketingCampaignSlotModel.updateMany(
    {
      campaignId: { $in: activeCampaignIds },
      status: "queued",
      ...(options?.platform ? { platform: options.platform } : {}),
      updatedAt: { $lte: new Date(now.getTime() - STALE_QUEUE_RESERVATION_MS) },
      $or: [
        { lockExpiresAt: { $exists: false } },
        { lockExpiresAt: null },
        { lockExpiresAt: { $lte: now } },
      ],
    },
    {
      $set: { status: "planned" },
      $push: {
        transitions: {
          from: "queued",
          to: "planned",
          reason: "Recovered stale monthly queue reservation",
          at: now,
        },
      },
    }
  );

  // Apply priority before the query limit so even a long backlog leaves room for immediate posts.
  const limit = Math.max(1, Math.min(options?.limit || SCHEDULER_BATCH_LIMIT, SCHEDULER_BATCH_LIMIT));
  const urgent = activeCampaigns.filter(c => c.campaignType === "single" && c.publishWhenReady).map(c => c._id);
  const regular = activeCampaigns.filter(c => c.campaignType !== "single" || !c.publishWhenReady).map(c => c._id);
  const due = async (ids: typeof activeCampaignIds) => ids.length ? MarketingCampaignSlotModel.find({
    campaignId: { $in: ids },
    ...canPrepareVideo,
    ...(options?.slotId ? { _id: options.slotId } : {}),
    status: { $in: ["planned", "retrying"] },
    prepareAt: { $lte: now },
    ...(options?.platform ? { platform: options.platform } : {}),
  })
    .sort({ prepareAt: 1, scheduledAt: 1 })
    .limit(limit) : [];
  const dueSlots = [...await due(urgent), ...await due(regular)];

  let enqueued = 0;
  let deferred = 0;
  const slotIds: string[] = [];

  for (const slot of dueSlots) {
    if (enqueued >= limit) break;
    const companyCode = slot.companyCode || companyByCampaign.get(String(slot.campaignId)) || "";
    if (companyCode) {
      const canProceed = await canCompanyProcessSlot(companyCode);
      if (!canProceed) {
        deferred++;
        continue;
      }
    }

    const previousStatus = slot.status;
    const reserved = await MarketingCampaignSlotModel.findOneAndUpdate(
      {
        _id: slot._id,
        ...canPrepareVideo,
        status: previousStatus,
        prepareAt: { $lte: now },
        ...(options?.platform ? { platform: options.platform } : {}),
        $or: [
          { lockExpiresAt: { $exists: false } },
          { lockExpiresAt: null },
          { lockExpiresAt: { $lte: now } },
        ],
      },
      {
        $set: { status: "queued" },
        $push: {
          transitions: {
            from: previousStatus,
            to: "queued",
            reason: "Monthly preparation window is due",
            at: now,
          },
        },
      },
      { new: true }
    );
    if (!reserved) continue;

    try {
      await campaignQueueService.addPrepareJob(String(slot._id));
      enqueued++;
      slotIds.push(String(slot._id));
    } catch (err) {
      await MarketingCampaignSlotModel.updateOne(
        { _id: slot._id, status: "queued" },
        {
          $set: { status: previousStatus },
          $push: {
            transitions: {
              from: "queued",
              to: previousStatus,
              reason: "Unable to enqueue monthly preparation job",
              at: new Date(),
            },
          },
        }
      );
      console.error(`[Campaign Scheduler] Error enqueuing slot ${slot._id}:`, err);
    }
  }

  if (enqueued > 0 || deferred > 0) {
    console.log(`[Campaign Scheduler] Monthly prepare scan: ${enqueued} slots enqueued, ${deferred} slots deferred due to company concurrency cap.`);
  }

  return { enqueued, deferred, slotIds };
}

export const scanAndEnqueueUpcomingSlots = scanAndEnqueueDueSlots;

/**
 * Enqueue approved slots when their scheduled instant is due.
 * The status reservation happens before BullMQ so a recurring scan cannot
 * enqueue the same slot twice. The publish worker claims the reserved
 * `publishing` slot with its normal lease/idempotency guard.
 */
export async function scanAndEnqueueDuePublishSlots(options?: {
  campaignId?: string;
  slotId?: string;
  limit?: number;
  platform?: MarketingCampaignPlatform;
}): Promise<{ enqueued: number; slotIds: string[] }> {
  const now = new Date();
  const campaignFilter: Record<string, unknown> = { status: "active" };
  if (options?.campaignId) campaignFilter._id = options.campaignId;
  if (options?.platform) campaignFilter.platforms = options.platform;

  const activeCampaigns = await eligibleCampaigns(await MarketingCampaignModel.find(campaignFilter).select("_id companyCode").lean());
  if (activeCampaigns.length === 0) return { enqueued: 0, slotIds: [] };

  const activeCampaignIds = activeCampaigns.map((campaign) => campaign._id);
  // A post-QC handoff only needs to claim this slot. The periodic scan handles recovery.
  if (!options?.slotId) await MarketingCampaignSlotModel.updateMany(
    {
      campaignId: { $in: activeCampaignIds },
      status: "publishing",
      publishRequestedAt: { $exists: false },
      ...(options?.platform ? { platform: options.platform } : {}),
      updatedAt: { $lte: new Date(now.getTime() - STALE_QUEUE_RESERVATION_MS) },
      $or: [
        { lockExpiresAt: { $exists: false } },
        { lockExpiresAt: null },
        { lockExpiresAt: { $lte: now } },
      ],
    },
    {
      $set: { status: "ready_to_publish" },
      $push: {
        transitions: {
          from: "publishing",
          to: "ready_to_publish",
          reason: "Recovered stale publish queue reservation before provider request",
          at: now,
        },
      },
    }
  );

  const dueSlots = await MarketingCampaignSlotModel.find({
    ...(options?.slotId ? { _id: options.slotId } : {}),
    campaignId: { $in: activeCampaignIds },
    awaitingIgenCut: { $ne:true },
    status: "ready_to_publish",
    scheduledAt: { $lte: now },
    ...(options?.platform ? { platform: options.platform } : {}),
    $or: [
      { lockExpiresAt: { $exists: false } },
      { lockExpiresAt: null },
      { lockExpiresAt: { $lte: now } },
    ],
  })
    .sort({ scheduledAt: 1 })
    .limit(Math.max(1, Math.min(options?.limit || PUBLISH_SCHEDULER_BATCH_LIMIT, PUBLISH_SCHEDULER_BATCH_LIMIT)));

  let enqueued = 0;
  const slotIds: string[] = [];

  for (const slot of dueSlots) {
    const reserved = await MarketingCampaignSlotModel.findOneAndUpdate(
      {
        _id: slot._id,
        awaitingIgenCut: { $ne:true },
        status: "ready_to_publish",
        scheduledAt: { $lte: now },
        ...(options?.platform ? { platform: options.platform } : {}),
        $or: [
          { lockExpiresAt: { $exists: false } },
          { lockExpiresAt: null },
          { lockExpiresAt: { $lte: now } },
        ],
      },
      {
        $set: { status: "publishing" },
        $push: {
          transitions: {
            from: "ready_to_publish",
            to: "publishing",
            reason: "Scheduled publish window is due",
            at: now,
          },
        },
      },
      { new: true }
    );
    if (!reserved) continue;

    try {
      await campaignQueueService.addPublishJob(String(slot._id));
      enqueued++;
      slotIds.push(String(slot._id));
    } catch (err) {
      await MarketingCampaignSlotModel.updateOne(
        { _id: slot._id, status: "publishing", lockId: null, publishRequestedAt: { $exists: false } },
        {
          $set: { status: "ready_to_publish" },
          $push: {
            transitions: {
              from: "publishing",
              to: "ready_to_publish",
              reason: "Unable to enqueue scheduled publish job",
              at: new Date(),
            },
          },
        }
      );
      console.error(`[Campaign Scheduler] Error enqueuing publish slot ${slot._id}:`, err);
    }
  }

  if (enqueued > 0) {
    console.log(`[Campaign Scheduler] Publish scan: ${enqueued} slots enqueued.`);
  }
  return { enqueued, slotIds };
}

let schedulerInterval: NodeJS.Timeout | null = null;
let scanRunning = false;
let metricsSyncRunning = false;
let lastMetricsSyncAt = 0;

/** Metrics must not delay the time-sensitive publication scan. */
export async function syncCampaignMetricsIfDue(now = Date.now()) {
  if (metricsSyncRunning || (lastMetricsSyncAt && now - lastMetricsSyncAt < 15 * 60_000)) return;
  metricsSyncRunning = true;
  lastMetricsSyncAt = now;
  try {
    await MetricsSyncService.syncFacebookMetrics();
  } finally {
    metricsSyncRunning = false;
  }
}

let checkingTikTok = false;
async function reconcileTikTok() {
  if (checkingTikTok) return;
  checkingTikTok = true;
  try {
    const { tiktokService } = await import("../../shared/service/tiktok.service");
    await tiktokService.reconcilePendingPublishes({ limit: 10 });
  } finally {
    checkingTikTok = false;
  }
}

async function runCampaignScan() {
  if (scanRunning) return;
  scanRunning = true;
  try {
    void reconcileTikTok().catch(() => console.warn("[Campaign Scheduler] TikTok status check unavailable"));
    void checkDueFacebookPages().catch(() => console.warn("[Campaign Scheduler] Facebook verification unavailable"));
    void syncCampaignMetricsIfDue().catch(error => console.error("[Campaign Scheduler] Metrics sync error:", error));
    void syncCampaignRenderFiles().catch(error => console.error("[iGenCut] Drive sync failed", error));
    await recoverCampaignSlots();
    await scanAndEnqueueDueSlots();
    await scanAndEnqueueDuePublishSlots();
  } finally {
    scanRunning = false;
  }
}

export function stopCampaignScheduler() {
  if (schedulerInterval) clearInterval(schedulerInterval);
  schedulerInterval = null;
}

export function initCampaignScheduler(intervalMs = 60 * 1000) {
  if (schedulerInterval) return;

  runCampaignScan().catch((err) => console.error("[Campaign Scheduler] Initial scan error:", err));

  schedulerInterval = setInterval(() => {
    runCampaignScan().catch((err) => console.error("[Campaign Scheduler] Recurring scan error:", err));
  }, intervalMs);

  console.log(`[Campaign Scheduler] Initialized auto-prepare and scheduled-publish scheduler (Interval: ${intervalMs / 1000}s).`);
}
