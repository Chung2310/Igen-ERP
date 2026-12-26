export function availableInBranch(product: { productType?: string; serviceBranchIds?: string[] }, branchId: string) {
  return product.productType !== "service" || !product.serviceBranchIds?.length || product.serviceBranchIds.includes(branchId);
}
