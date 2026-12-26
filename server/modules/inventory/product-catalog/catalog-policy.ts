import type { CatalogScope } from "./company-catalog";

// Explicit tenant/branch rollout only. Missing configuration keeps the existing workflow.
export function requiresInventoryCatalog({ companyCode, branchId }: CatalogScope) {
  return Boolean(companyCode && branchId) && (process.env.INVENTORY_CATALOG_SCOPES || "").split(",")
    .some(pair => pair.trim() === companyCode + ":" + branchId);
}

export function assertLegacyCatalogWritable(companyCode: string, branchId?: string) {
  if (branchId && requiresInventoryCatalog({ companyCode, branchId })) {
    throw Object.assign(new Error("Hãy quản lý sản phẩm trong danh mục Kho của chi nhánh."), { statusCode: 409 });
  }
}
