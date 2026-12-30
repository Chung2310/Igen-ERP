import type { ClientSession, PipelineStage } from "mongoose";
import { ProductCatalogModel } from "../../../model/product-catalog.model";
import { ProductVariantModel } from "../../../model/product-variant.model";
import { ProductPriceModel } from "../../../model/product-price.model";

export type CatalogScope = { companyCode: string; branchId: string };
export type SellableVariant = {
  productId: string; variantId: string; sku: string; name: string;
  updatedAt?: Date; barcode?: string; unit: string; price: number; description: string;
};

export { requiresInventoryCatalog } from "./catalog-policy";

/** Only public selling fields. The active branch price defines the locally available range. */
export async function sellableVariants({ companyCode, branchId }: CatalogScope,
  options: { variantIds?: string[]; includeProductName?: boolean; skus?: string[]; search?: string; limit?: number; session?: ClientSession } = {}) {
  const search = options.search?.trim().slice(0, 100);
  const pattern = search && new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
  const pipeline: PipelineStage[] = [
    { $match: { companyCode, branchId, status: "active", ...(options.variantIds ? { variantId: { $in: options.variantIds } } : {}), ...(options.skus ? { sku: { $in: options.skus } } : {}) } },
    { $project: { productId: 1, variantId: 1, sku: 1, sellingPrice: 1, updatedAt: 1,
      pid: { $convert: { input: "$productId", to: "objectId", onError: null } },
      vid: { $convert: { input: "$variantId", to: "objectId", onError: null } } } },
    { $lookup: { from: ProductVariantModel.collection.name, localField: "vid", foreignField: "_id", as: "v" } },
    { $unwind: "$v" },
    { $match: { "v.companyCode": companyCode, "v.status": "active",
      $expr: { $and: [{ $eq: ["$v.productId", "$productId"] }, { $eq: ["$v.sku", "$sku"] }] } } },
    { $lookup: { from: ProductCatalogModel.collection.name, localField: "pid", foreignField: "_id", as: "p" } },
    { $unwind: "$p" },
    { $match: { "p.companyCode": companyCode, "p.status": "active", $or: [
      { "p.productType": "physical" },
      { "p.productType": "service", $or: [{ "p.serviceBranchIds.0": { $exists: false } }, { "p.serviceBranchIds": branchId }] },
    ] } },
    { $project: { _id: 0, productId: 1, variantId: 1, sku: 1, unit: "$v.unitCode", barcode: "$v.barcode",
      ...(options.includeProductName ? { updatedAt: { $max: ["$updatedAt", "$p.updatedAt", "$v.updatedAt"] } } : {}),
      price: "$sellingPrice", name: { $cond: [{ $gt: ["$v.displayName", ""] }, "$v.displayName", "$p.name"] },
      productName: "$p.name", description: { $ifNull: ["$p.shortDescription", ""] } } },
  ];
  if (pattern) pipeline.push({ $match: { $or: ["name", "sku", "barcode", "productName"].map(key => ({ [key]: pattern })) } });
  if (options.limit) pipeline.push({ $sort: { sku: 1 } }, { $limit: options.limit });
  if (options.includeProductName) pipeline.push({ $set: { name: {
    $cond: [{ $eq: ["$name", "$productName"] }, "$name", { $concat: ["$productName", " - ", "$name"] }],
  } } });
  pipeline.push({ $project: { productName: 0 } });
  const query = ProductPriceModel.aggregate<SellableVariant>(pipeline);
  if (options.session) query.session(options.session);
  return query.exec();
}
