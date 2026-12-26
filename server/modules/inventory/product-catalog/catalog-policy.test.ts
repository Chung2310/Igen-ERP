import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { assertLegacyCatalogWritable, requiresInventoryCatalog } from "./catalog-policy";
import { TikTokShopService } from "../../../integrations/tiktok-shop/tiktok-shop.service";
import { BranchModel } from "../../../model/branch.model";
import { ProductVariantModel } from "../../../model/product-variant.model";
import { ProductCatalogModel } from "../../../model/product-catalog.model";
import { RetailOrderModel } from "../../retail/models/retail-order.model";
import { saveCakeOrderToRetail } from "../../marketing-suite/message/service/cake-retail-order.service";

vi.mock("../../../middleware/require-module", () => ({
  getModuleStateForCompany: async () => ({ exists: true, modules: ["retail", "customer"] }),
  isServiceSubscriptionBlocked: () => false,
}));

beforeEach(() => { vi.stubEnv("INVENTORY_CATALOG_SCOPES", "ACME:A, OTHER:B"); });
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

it("restricts legacy writes only on configured branches", () => {
  expect(requiresInventoryCatalog({ companyCode: "OTHER", branchId: "B" })).toBe(true);
  expect(() => assertLegacyCatalogWritable("ACME", "A")).toThrow(/Kho/);
  expect(() => assertLegacyCatalogWritable("ACME", "B")).not.toThrow();
  expect(() => assertLegacyCatalogWritable("OTHER", "A")).not.toThrow();
});

it("prevents a TikTok import from overwriting inventory or prices on the pilot branch", async () => {
  const sync = vi.spyOn(TikTokShopService, "syncProducts").mockRejectedValue(new Error("unexpected sync"));
  await expect(TikTokShopService.importProductsToInventory("ACME", "A", "tester")).rejects.toMatchObject({ statusCode: 409 });
  expect(sync).not.toHaveBeenCalled();
});

it("blocks unknown Page SKUs before creating products or prices", async () => {
  const query = (value: unknown) => ({ select() { return this; }, lean: async () => value }) as never;
  vi.spyOn(RetailOrderModel, "findOne").mockReturnValue(query(null));
  vi.spyOn(BranchModel, "find").mockReturnValue(query([{ _id: "A", name: "Main" }]));
  vi.spyOn(ProductVariantModel, "findOne").mockReturnValue(query(null));
  const write = vi.spyOn(ProductCatalogModel, "findOneAndUpdate").mockImplementation(() => { throw new Error("unexpected write"); });
  await expect(saveCakeOrderToRetail({ companyCode: "ACME", items: [{ productCode: "NEW", productName: "Bánh" }] }))
    .rejects.toThrow(/SKU NEW/);
  expect(write).not.toHaveBeenCalled();
});
