import { resolveModuleAccess } from "../middleware/require-module";
import { includesAdvancedFeatures } from "../service/erp-features";
import assert from "node:assert/strict";
import test from "node:test";
import { ModuleSettings } from "../modules/student-management/models/module-settings.model";
import { UserModel } from "../model/user.model";
import { TenantManagementService, type TenantRecord, type TenantRepository } from "./tenant-management.service";

const testHooks = {
  createAdminUser: async () => ({ _id: "admin-test-id" }) as any,
  ensureDefaultPayrollPolicy: async () => undefined,
  invalidateCompanySessions: async () => undefined,
};

function repository(seed: TenantRecord[] = []): TenantRepository {
  const tenants = new Map(seed.map((tenant) => [tenant.code, { ...tenant }]));
  return {
    async create(tenant) { tenants.set(tenant.code, { ...tenant }); return { ...tenant }; },
    async list() { return [...tenants.values()].map((tenant) => ({ ...tenant })); },
    async get(code) { const tenant = tenants.get(code); return tenant ? { ...tenant } : null; },
    async update(code, update) {
      const tenant = tenants.get(code);
      if (!tenant) return null;
      const next = { ...tenant, ...update };
      tenants.set(code, next);
      return { ...next };
    },
  };
}

test("transitions tenants through active, suspended, archived, and scheduled deletion", async () => {
  const service = new TenantManagementService(repository([{ code: "ACME", name: "Acme", ownerEmail: "owner@acme.test", lifecycleStatus: "active", createdAt: new Date("2026-01-01") }]), testHooks);

  assert.equal((await service.transitionLifecycle("ACME", "suspended")).lifecycleStatus, "suspended");
  assert.equal((await service.transitionLifecycle("ACME", "archived")).lifecycleStatus, "archived");
  assert.equal((await service.scheduleDeletion("ACME", "contract ended", new Date("2026-07-17"), { affectedUsers: 1 }, "backup-1")).lifecycleStatus, "scheduled-deletion");
  assert.equal((await service.cancelDeletion("ACME")).lifecycleStatus, "archived");
  assert.equal((await service.transitionLifecycle("ACME", "active")).lifecycleStatus, "active");
});

test("rejects invalid lifecycle transitions and deletion cancellation", async () => {
  const service = new TenantManagementService(repository([{ code: "ACME", name: "Acme", ownerEmail: "owner@acme.test", lifecycleStatus: "active", createdAt: new Date() }]));

  await assert.rejects(() => service.transitionLifecycle("ACME", "scheduled-deletion" as any), /Invalid lifecycle/);
  await assert.rejects(() => service.cancelDeletion("ACME"), /not scheduled/);
  await assert.rejects(() => service.transitionLifecycle("UNKNOWN", "suspended"), /not found/);
});

test("uses allow-listed create and update fields", async () => {
  const originalFindOne = UserModel.findOne;
  (UserModel as any).findOne = async () => null;
  const service = new TenantManagementService(repository(), testHooks);

  try {
    const created = await service.create({ code: " acme ", name: "Acme", ownerEmail: "owner@acme.test", ownerName: "Acme Owner", ownerPassword: "test-password", ignored: "nope" } as any);
    const updated = await service.update("ACME", { name: "Acme 2", ownerEmail: "new@acme.test", code: "OTHER", ignored: "nope" } as any);

    assert.equal(created.code, "ACME");
    assert.equal((created as any).ignored, undefined);
    assert.equal(updated.name, "Acme 2");
    assert.equal(updated.code, "ACME");
    assert.equal((updated as any).ignored, undefined);
  } finally {
    (UserModel as any).findOne = originalFindOne;
  }
});

test("only schedules archived tenants when preview and backup evidence are recorded", async () => {
  const service = new TenantManagementService(repository([{ code: "ACME", name: "Acme", ownerEmail: "owner@acme.test", lifecycleStatus: "active", createdAt: new Date() }]), testHooks);
  await assert.rejects(() => service.scheduleDeletion("ACME", "contract ended", new Date(), { affectedUsers: 1 }, "backup-1"), /archived/);
  await service.transitionLifecycle("ACME", "archived");
  await assert.rejects(() => service.scheduleDeletion("ACME", "contract ended", new Date(), undefined as any, "backup-1"), /impact preview/);
  const scheduled: any = await service.scheduleDeletion("ACME", "contract ended", new Date(), { affectedUsers: 1 }, "backup-1");
  assert.equal(scheduled.deletionJob.status, "queued"); assert.equal(scheduled.deletionJob.backupEvidenceId, "backup-1");
});
test("legacy worker tenants resolve labor business type and preserve selected modules", async () => {
  const originalFindOne = ModuleSettings.findOne;
  (ModuleSettings as any).findOne = () => ({ select: () => ({ lean: async () => ({ entityPreset: "worker" }) }) });
  try {
    const service = new TenantManagementService(repository([{ code: "LEGACY", name: "Legacy", ownerEmail: "owner@legacy.test", lifecycleStatus: "active", createdAt: new Date(), enabledModules: ["student"] }]));
    const updated = await service.updateModules("LEGACY", { enabledModules: ["student", "hr"] });
    assert.equal(updated.businessType, "labor");
    assert.deepEqual(updated.enabledModules, ["hr", "student"]);
  } finally {
    (ModuleSettings as any).findOne = originalFindOne;
  }
});

function subscribedTenant(): TenantRecord {
  const seats = { employees: 10, operators: 2, sales: 1, branches: 1 };
  const term = {
    planId: "plan", planName: "Cơ bản", assignedBy: "admin", priceVnd: 300000,
    startsAt: new Date(Date.now() - 86400000), expiresAt: new Date(Date.now() + 86400000),
    status: "active" as const, modules: ["hr"],
    contract: {
      revision: "v1", monitor: [], limits: { ...seats, storage: 5, chat: 100, creative: 30 },
      pricing: { version: 11 as const, plan: "basic" as const, payment: "month" as const,
        seats, industry: "none" as const, due: 300000, included: [] },
    },
  };
  return { code: "ACME", name: "Acme", ownerEmail: "owner@example.com", createdAt: new Date(),
    lifecycleStatus: "active", enabledModules: ["hr"],
    serviceSubscription: { ...term, next: { ...term, startsAt: term.expiresAt, expiresAt: new Date(Date.now() + 2 * 86400000) } },
  };
}

test("Superadmin can enable and disable modules without assigning an industry or changing purchased terms", async () => {
  const tenant = subscribedTenant();
  const original = structuredClone(tenant.serviceSubscription);
  const service = new TenantManagementService(repository([tenant]));
  const updated = await service.updateModules("ACME", { enabledModules: ["hr", "retail", "retail"] });
  assert.deepEqual(updated.enabledModules, ["hr", "retail"]);
  assert.equal(updated.businessType, undefined);
  assert.equal(resolveModuleAccess({ companyCode: "ACME" }, "retail", updated.enabledModules), true);
  assert.equal(includesAdvancedFeatures(updated.serviceSubscription), false);
  assert.deepEqual(updated.serviceSubscription, original);
  await service.updateModules("ACME", { enabledModules: ["hr"] });
  const saved = await service.get("ACME");
  assert.deepEqual(saved.enabledModules, ["hr"]);
  assert.deepEqual(saved.serviceSubscription, original);
});

test("rejects inactive terms and invalid selections without enabling default modules", async () => {
  for (const state of ["cancelled", "expired", "future", "empty", "invalid"] as const) {
    const tenant = subscribedTenant();
    if (state === "cancelled") tenant.serviceSubscription!.status = "cancelled";
    if (state === "expired") tenant.serviceSubscription!.expiresAt = new Date(0);
    if (state === "future") tenant.serviceSubscription!.startsAt = new Date(Date.now() + 3600000);
    const service = new TenantManagementService(repository([tenant]));
    const enabledModules = state === "empty" ? [] : state === "invalid" ? ["unknown"] : ["retail"];
    await assert.rejects(service.updateModules("ACME", { enabledModules }), /Gói dịch vụ|phân hệ hợp lệ/);
    assert.deepEqual((await service.get("ACME")).enabledModules, ["hr"]);
  }
});
