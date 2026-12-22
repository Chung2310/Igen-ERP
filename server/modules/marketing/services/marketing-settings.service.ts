import { hasAdvancedFeatures } from "../../../service/erp-features";
import { requireAdvancedMarketing } from "../plan";
import { MarketingSettingsModel } from "../models/marketing-settings.model";
import { MARKETING_AUTOMATION_TYPES, MARKETING_CHANNELS, type MarketingAutomationType } from "../permissions";
import { DEFAULT_TEMPLATES, renderMarketingTemplate, emptyVariables } from "./marketing-template";

export type MarketingAutomationConfig = { enabled: boolean; channels: string[]; subject: string; html: string };
export type ResolvedMarketingSettings = {
  companyCode: string;
  timeZone: string;
  sendTime: string;
  remarketingInactiveDays: number;
  remarketingCooldownDays: number;
  attachInvoicePdf: boolean;
} & Record<MarketingAutomationType, MarketingAutomationConfig>;

function withDefaults(type: MarketingAutomationType, raw: any): MarketingAutomationConfig {
  const channels = Array.isArray(raw?.channels) ? raw.channels.filter((item: string) => (MARKETING_CHANNELS as readonly string[]).includes(item)) : [];
  return {
    enabled: Boolean(raw?.enabled),
    channels: channels.length ? channels : ["email"],
    subject: String(raw?.subject || "").trim() || DEFAULT_TEMPLATES[type].subject,
    html: String(raw?.html || "").trim() || DEFAULT_TEMPLATES[type].html,
  };
}

export function resolveMarketingSettings(companyCode: string, doc: any): ResolvedMarketingSettings {
  const base: any = {
    companyCode: companyCode.toUpperCase(),
    timeZone: String(doc?.timeZone || "Asia/Ho_Chi_Minh"),
    sendTime: /^\d{2}:\d{2}$/.test(String(doc?.sendTime)) ? String(doc.sendTime) : "08:00",
    remarketingInactiveDays: Number(doc?.remarketingInactiveDays) > 0 ? Number(doc.remarketingInactiveDays) : 90,
    remarketingCooldownDays: Number(doc?.remarketingCooldownDays) > 0 ? Number(doc.remarketingCooldownDays) : 180,
    attachInvoicePdf: Boolean(doc?.attachInvoicePdf),
  };
  for (const type of MARKETING_AUTOMATION_TYPES) base[type] = withDefaults(type, doc?.[type]);
  return base as ResolvedMarketingSettings;
}

// Use the same effective settings for the UI, scheduled scans and purchase events.
export async function getMarketingSettings(companyCode: string) {
  const [doc, advanced] = await Promise.all([
    MarketingSettingsModel.findOne({ companyCode: companyCode.toUpperCase() }).lean(),
    hasAdvancedFeatures(companyCode),
  ]);
  const settings = resolveMarketingSettings(companyCode, doc);
  if (advanced) return { ...settings, advanced };
  const basic = resolveMarketingSettings(companyCode, {
    timeZone: settings.timeZone, sendTime: settings.sendTime, attachInvoicePdf: settings.attachInvoicePdf,
  });
  for (const type of ["thank_you", "birthday"] as const) {
    basic[type].enabled = settings[type].enabled && settings[type].channels.includes("email");
  }
  return { ...basic, advanced };
}

/** Kiểm tra template trước khi lưu để lỗi biến hiện ngay trên màn hình cài đặt. */
export function assertTemplateValid(config: Partial<MarketingAutomationConfig>) {
  const sample = emptyVariables();
  if (config.subject !== undefined) renderMarketingTemplate(config.subject, sample);
  if (config.html !== undefined) renderMarketingTemplate(config.html, sample);
}

export async function saveMarketingSettings(companyCode: string, input: any, actorId: string) {
  const code = companyCode.toUpperCase();
  const advanced = await hasAdvancedFeatures(code);
  if (!advanced) {
    const allowed = ["sendTime", "attachInvoicePdf", "birthday", "thank_you"];
    requireAdvancedMarketing(Object.keys(input ?? {}).every(key => allowed.includes(key)));
  }
  const update: any = { companyCode: code, updatedBy: actorId };
  if (input?.sendTime !== undefined) {
    if (!/^\d{2}:\d{2}$/.test(String(input.sendTime))) throw new Error("MARKETING_INVALID_SEND_TIME");
    update.sendTime = String(input.sendTime);
  }
  if (input?.remarketingInactiveDays !== undefined) update.remarketingInactiveDays = Math.max(7, Number(input.remarketingInactiveDays) || 90);
  if (input?.remarketingCooldownDays !== undefined) update.remarketingCooldownDays = Math.max(7, Number(input.remarketingCooldownDays) || 180);
  if (input?.attachInvoicePdf !== undefined) update.attachInvoicePdf = Boolean(input.attachInvoicePdf);
  for (const type of MARKETING_AUTOMATION_TYPES) {
    const config = input?.[type];
    if (!config) continue;
    if (!advanced) {
      requireAdvancedMarketing(Object.keys(config).every(key => key === "enabled" || key === "channels")
        && (config.channels === undefined || (Array.isArray(config.channels) && config.channels.every((channel: unknown) => channel === "email"))));
      // Preserve custom content when a tenant downgrades.
      if (config.enabled !== undefined) update[`${type}.enabled`] = Boolean(config.enabled);
      if (config.enabled || config.channels !== undefined) update[`${type}.channels`] = ["email"];
      continue;
    }
    assertTemplateValid(config);
    update[type] = withDefaults(type, config);
  }
  await MarketingSettingsModel.updateOne({ companyCode: code }, { $set: update }, { upsert: true });
  return getMarketingSettings(code);
}
