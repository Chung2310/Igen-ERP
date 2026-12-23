import { expect, it } from "vitest";
import { MODULE_OPTIONS } from "../../src/config/modules";
import { MODULE_KEYS, sanitizeModuleKeys } from "../config/module-keys";
import { includesCompleteFeatures, includesAdvancedErpConfig } from "./erp-features";
import { includesAssistantPersonalization } from "../assistant/personalization";

const modules = sanitizeModuleKeys(MODULE_OPTIONS.flatMap(option => [...option.moduleKeys]));
const active = { status: "active", modules, expiresAt: new Date(Date.now() + 86_400_000) };

it("recognizes all selectable modules on existing custom grants with or without limits", () => {
  expect(modules).toEqual(sanitizeModuleKeys(MODULE_KEYS));
  expect(includesCompleteFeatures(active)).toBe(true);
  expect(includesAdvancedErpConfig({ ...active, contract: {} })).toBe(true);
  expect(includesAssistantPersonalization(active)).toBe(true);
  const legacy = modules.filter(key => key !== "student-partner" && key !== "labor-partner");
  expect(includesCompleteFeatures({ ...active, modules: [...legacy, "partner"] })).toBe(true);
});

it("requires each actual module and an active term without upgrading lower standard plans", () => {
  for (const key of modules) {
    const partial = { ...active, modules: [...modules.filter(m => m !== key), "invalid", "invalid"] };
    expect(includesCompleteFeatures(partial)).toBe(false);
    expect(includesAssistantPersonalization(partial)).toBe(false);
  }
  for (const plan of ["basic", "advanced"]) {
    expect(includesCompleteFeatures({ ...active, contract: { pricing: { plan } } })).toBe(false);
  }
  expect(includesCompleteFeatures({ ...active, status: "cancelled" })).toBe(false);
  expect(includesCompleteFeatures({ ...active, startsAt: active.expiresAt })).toBe(false);
  expect(includesCompleteFeatures(active, active.expiresAt)).toBe(false);
  expect(includesCompleteFeatures({ ...active, modules: [], contract: { pricing: { plan: "complete" } } })).toBe(true);
});
