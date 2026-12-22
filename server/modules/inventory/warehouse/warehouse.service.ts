import { CompanyModel } from "../../../model/company.model";
import { warehouseLimit } from "../../../service/erp-features";
import type { ClientSession } from "mongoose";
import { BranchModel } from "../../../model/branch.model";
import { WarehouseModel } from "../../../model/warehouse.model";

function normalizeCompanyCode(value: unknown) {
  return String(value || "").trim().toUpperCase();
}

export async function ensureDefaultWarehouse(companyCode: string, branchId: string, session?: ClientSession) {
  const normalizedCompanyCode = normalizeCompanyCode(companyCode);
  const existingQuery = WarehouseModel.findOne({ companyCode: normalizedCompanyCode, branchId, isDefault: true, isActive: true });
  if (session) existingQuery.session(session);
  const existing = await existingQuery.lean();
  if (existing) return existing;

  if (session?.inTransaction()) return createDefaultWarehouse(normalizedCompanyCode, branchId, session);
  return WarehouseModel.db.transaction(tx => createDefaultWarehouse(normalizedCompanyCode, branchId, tx));
}

async function createDefaultWarehouse(normalizedCompanyCode: string, branchId: string, session: ClientSession) {
  // Serialize branch creations per company before counting slots in this transaction.
  const company = await CompanyModel.findOneAndUpdate(
    { code: normalizedCompanyCode }, { $inc: { warehouseRevision: 1 } },
    { session, strict: false, timestamps: false, returnDocument: "after" },
  ).select("serviceSubscription").lean();
  if (!company) throw Object.assign(new Error("Không tìm thấy doanh nghiệp."), { statusCode: 404 });
  const existing = await WarehouseModel.findOne({ companyCode: normalizedCompanyCode, branchId, isDefault: true, isActive: true }).session(session).lean();
  if (existing) return existing;
  const limit = warehouseLimit(company.serviceSubscription);
  if (Number.isFinite(limit) && await WarehouseModel.countDocuments({
    companyCode: normalizedCompanyCode, kind: { $ne: "transit" }, isActive: true,
  }).session(session) >= limit) {
    throw Object.assign(new Error(`Gói hiện tại cho phép tối đa ${limit} kho hoạt động.`), { statusCode: 409, code: "WAREHOUSE_LIMIT" });
  }

  const branchQuery = BranchModel.findOne({ _id: branchId, companyCode: normalizedCompanyCode, isActive: true });
  if (session) branchQuery.session(session);
  const branch = await branchQuery.lean();
  const branchCode = normalizeCompanyCode(String(branch?.code || branchId).replace(/[^A-Z0-9_-]/gi, "").slice(0, 24)) || "MAIN";
  const createQuery = WarehouseModel.findOneAndUpdate(
    { companyCode: normalizedCompanyCode, branchId, isDefault: true },
    { $setOnInsert: { companyCode: normalizedCompanyCode, branchId, code: `KHO-${branchCode}`, name: `Kho bán hàng - ${branch?.name || branchId}`, kind: "selling", isDefault: true, isActive: true } },
    { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
  );
  if (session) createQuery.session(session);
  const assertActive = (warehouse: any) => {
    if (warehouse && !warehouse.isActive) {
      throw Object.assign(new Error("Kho mặc định đã ngừng hoạt động. Vui lòng chọn hoặc kích hoạt một kho đang hoạt động."), { statusCode: 409, code: "DEFAULT_WAREHOUSE_INACTIVE" });
    }
    return warehouse;
  };
  try {
    return assertActive(await createQuery.lean());
  } catch (error: any) {
    if (error?.code !== 11000) throw error;
    const retryQuery = WarehouseModel.findOne({ companyCode: normalizedCompanyCode, branchId, isDefault: true });
    if (session) retryQuery.session(session);
    return assertActive(await retryQuery.lean());
  }
}

export async function listWarehouses(companyCode: string, branchId?: string) {
  return WarehouseModel.find({ companyCode: normalizeCompanyCode(companyCode), kind: { $ne: "transit" }, ...(branchId ? { branchId } : {}) }).sort({ branchId: 1, isDefault: -1, name: 1 }).lean();
}

export async function getWarehouse(companyCode: string, branchId: string, warehouseId: string) {
  return WarehouseModel.findOne({ _id: warehouseId, companyCode: normalizeCompanyCode(companyCode), branchId, isActive: true, kind: { $ne: "transit" } }).lean();
}
