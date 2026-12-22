// @vitest-environment node
import { afterEach, expect, it, vi } from "vitest";
import { CompanyModel } from "../model/company.model";
import { CustomFieldWriteService } from "../modules/student-management/services/custom-field-write.service";
import { WorkerService } from "../modules/worker-management/services/worker.service";
import { filterCustomFields } from "../middleware/custom-field-access";
import { requireCustomFields } from "./erp-custom-fields";

afterEach(() => { vi.restoreAllMocks(); });
function plan(name: string) {
  const sub = { status: "active", expiresAt: new Date(Date.now() + 60000), contract: { pricing: { plan: name } } };
  vi.spyOn(CompanyModel, "findOne").mockReturnValue({ select: () => ({ lean: async () => ({ serviceSubscription: sub }) }) } as any);
  return sub.contract.pricing;
}

it("preserves stored fields on downgrade, skips hidden required defaults and restores validation on upgrade", async () => {
  const pricing = plan("basic");
  const context = { tenantId: "ERP", moduleKey: "students" as const };
  const validate = vi.fn(async ({ values }) => values);
  const writer = new CustomFieldWriteService(validate);
  const stored = { customFields: { extra: "saved" } };
  const regular = { fullName: "An", customFields: {} };
  expect(await writer.prepareUpdate(context, stored, regular)).toEqual({ fullName: "An" });
  expect(await writer.prepareCreate(context, regular)).toEqual({ fullName: "An" });
  for (const operation of [requireCustomFields("ERP"), writer.prepareCreate(context, stored),
    writer.prepareUpdate(context, stored, stored), WorkerService.bulkCreate({ companyCode: "ERP" }, [{ ...stored, fullName: "An" }])]) {
    await expect(operation).rejects.toMatchObject({ status: 403 });
  }
  expect(validate).not.toHaveBeenCalled();
  for (const name of ["advanced", "complete"]) {
    pricing.plan = name;
    expect(await writer.prepareUpdate(context, stored, regular)).toMatchObject(stored);
  }
});

it("omits Basic fields from nested JSON responses without changing the stored record", async () => {
  plan("basic");
  const json = vi.fn();
  const res = { json };
  const data = { name: "An", customFields: { value: "old" } };
  await filterCustomFields({ user: { companyCode: "ERP" } } as any, res as any, vi.fn());
  res.json({ data: [data] });
  expect(json).toHaveBeenCalledWith({ data: [{ name: "An" }] });
  expect(data.customFields.value).toBe("old");
});
