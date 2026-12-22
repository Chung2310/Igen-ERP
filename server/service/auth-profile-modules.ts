import { type ModuleKey } from "../config/module-keys";
import { filterModulesForBusinessType, resolveBusinessType, type BusinessType } from "../config/business-types";

/** Normalize tenant module data before exposing it in an authenticated profile. */
export function resolveProfileEnabledModules(input: unknown, businessTypeInput?: unknown, legacyPreset?: unknown, allowContentCampaigns = false, allowKnowledge = false): ModuleKey[] {
  const modules = filterModulesForBusinessType(input, resolveBusinessType(businessTypeInput, legacyPreset));
  return modules.filter(key => (allowContentCampaigns || key !== "social-marketing")
    && (allowKnowledge || key !== "company-knowledge"));
}

export function resolveProfileBusinessType(input: unknown, legacyPreset?: unknown): BusinessType {
  return resolveBusinessType(input, legacyPreset);
}
