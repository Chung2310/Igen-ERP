import type { CatalogScope } from "./company-catalog";

// Explicit tenant/branch rollout only. Missing configuration keeps the existing workflow.
function includesScope(value: string | undefined, { companyCode, branchId }: CatalogScope) {
  return Boolean(companyCode && branchId) && (value || "").split(",")
    .some(pair => pair.trim() === companyCode + ":" + branchId);
}

export function requiresInventoryCatalog(scope: CatalogScope) {
  return includesScope(process.env.INVENTORY_CATALOG_SCOPES, scope)
    || includesScope(process.env.INVENTORY_CATALOG_TRANSITION_SCOPES, scope);
}

// Existing price rows remain selectable during migration. New writes still require a linked SKU.
export function requiresLinkedQuotationSelection(scope: CatalogScope) {
  return includesScope(process.env.INVENTORY_CATALOG_SCOPES, scope);
}

export function usesMedicalInventory(scope: CatalogScope) {
  return includesScope(process.env.INVENTORY_MEDICAL_SCOPES, scope);
}

export function assertLegacyCatalogWritable(companyCode: string, branchId?: string) {
  if (branchId && requiresInventoryCatalog({ companyCode, branchId })) {
    throw Object.assign(new Error("Hãy quản lý sản phẩm trong danh mục Kho của chi nhánh."), { statusCode: 409 });
  }
}
