import { beforeEach, expect, it, vi } from "vitest";
import { SupplierModel } from "../../../model/supplier.model";
import { RetailPartnerModel } from "../../retail/models/retail-partner.model";
import { createSupplierPartner } from "./receiving.service";

vi.mock("../../../config/database", () => ({ runInTransaction: vi.fn(async (work: (session?: unknown) => Promise<unknown>) => work(undefined)) }));
vi.mock("../../../model/supplier.model", () => ({ SupplierModel: { exists: vi.fn(), create: vi.fn(), deleteOne: vi.fn() } }));
vi.mock("../../retail/models/retail-partner.model", () => ({ RetailPartnerModel: { exists: vi.fn(), create: vi.fn() } }));

beforeEach(() => {
  vi.mocked(SupplierModel.exists).mockReset().mockResolvedValue(null);
  vi.mocked(SupplierModel.create).mockReset().mockResolvedValue([{ _id: "supplier-1", code: "NCC-MOI", name: "Nhà cung cấp mới" }] as any);
  vi.mocked(SupplierModel.deleteOne).mockReset().mockResolvedValue({ deletedCount: 1 } as any);
  vi.mocked(RetailPartnerModel.exists).mockReset().mockResolvedValue(null);
  vi.mocked(RetailPartnerModel.create).mockReset().mockResolvedValue([{ _id: "partner-1" }] as any);
});

it("creates a linked supplier and retail partner for a receipt", async () => {
  const supplier = await createSupplierPartner({ companyCode: "ACME" } as any, { code: "ncc-moi", name: "Nhà cung cấp mới", phone: "0901234567" }, { id: "manager-1" });
  expect(supplier).toMatchObject({ _id: "supplier-1", code: "NCC-MOI" });
  expect(RetailPartnerModel.create).toHaveBeenCalledWith([expect.objectContaining({
    companyCode: "ACME", code: "NCC-MOI", supplierId: "supplier-1", roles: ["supplier"], phone: "0901234567",
  })], { session: undefined });
});

it("removes the supplier if the retail partner cannot be created without a transaction", async () => {
  vi.mocked(RetailPartnerModel.create).mockRejectedValueOnce(new Error("partner write failed"));
  await expect(createSupplierPartner({ companyCode: "ACME" } as any, { code: "NCC-MOI", name: "Nhà cung cấp mới" }, { id: "manager-1" })).rejects.toThrow("partner write failed");
  expect(SupplierModel.deleteOne).toHaveBeenCalledWith({ _id: "supplier-1", companyCode: "ACME" });
});
