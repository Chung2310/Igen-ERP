import { ProductCatalogModel } from "../../../model/product-catalog.model";
import { ProductVariantModel } from "../../../model/product-variant.model";
import type { ServiceHistory, ServiceHistoryReport } from "../../../../shared/inventory/service-forecast";
import type { RetailBranchScope } from "../contracts";
import { RetailOrderModel } from "../models/retail-order.model";
import { parseRetailReportRange } from "./retail-report-range";

// Compare two complete 30-day windows. Exclude the unfinished business day in Vietnam.
export async function serviceForecastHistory(
  scope: RetailBranchScope, today = parseRetailReportRange({}).to,
): Promise<ServiceHistoryReport> {
  const before = (days: number) => new Date(Date.parse(today) - days * 86400000).toISOString().slice(0, 10);
  const from = before(30);
  const to = before(1);
  const { companyCode, branchId } = scope;
  const services = await ProductCatalogModel.find({ companyCode, productType: "service",
    $or: [{ serviceBranchIds: branchId }, { "serviceBranchIds.0": { $exists: false } }],
  }).select("name productCode").lean();
  if (!services.length) return { from, to, rows: [] };

  // Retail stores a variant ID in productId on some orders and a catalog ID on others.
  const catalog = new Map(services.map(item => [String(item._id), item]));
  const variants = await ProductVariantModel.find({ companyCode, productId: { $in: [...catalog.keys()] } })
    .select("productId").lean();
  const parents = new Map(variants.map(v => [String(v._id), String(v.productId)]));
  const ids = [...catalog.keys(), ...parents.keys()];
  const totals = await RetailOrderModel.aggregate<{
    _id: { product: string; variant?: string }; units: number; previousUnits: number; sales: number;
  }>([
    { $match: {
      companyCode, branchId, status: { $in: ["confirmed", "completed"] },
      paymentStatus: { $ne: "refunded" }, isSimulation: { $ne: true },
      businessDate: { $gte: before(60), $lte: to },
    } },
    { $unwind: "$items" },
    { $match: { "items.quantity": { $gt: 0 }, $or: [
      { "items.productId": { $in: ids } }, { "items.variantId": { $in: ids } },
    ] } },
    // Allocate order discounts and partial refunds proportionally, excluding VAT and shipping.
    { $set: {
      current: { $gte: ["$businessDate", from] },
      discountFactor: { $cond: [{ $gt: ["$subtotal", 0] },
        { $subtract: [1, { $divide: [{ $ifNull: ["$orderDiscount", 0] }, "$subtotal"] }] }, 1] },
      refundFactor: { $cond: [{ $gt: ["$grandTotal", 0] },
        { $subtract: [1, { $divide: [{ $ifNull: ["$refundedAmount", 0] }, "$grandTotal"] }] }, 1] },
    } },
    { $group: {
      _id: { product: "$items.productId", variant: "$items.variantId" },
      units: { $sum: { $cond: ["$current", "$items.quantity", 0] } },
      previousUnits: { $sum: { $cond: ["$current", 0, "$items.quantity"] } },
      sales: { $sum: { $cond: ["$current",
        { $max: [0, { $multiply: ["$items.lineTotal", "$discountFactor", "$refundFactor"] }] }, 0] } },
    } },
  ]);
  const rows = new Map<string, ServiceHistory>();
  for (const total of totals) {
    const id = parents.get(total._id.variant || "") || parents.get(total._id.product) || total._id.product;
    const item = catalog.get(id);
    if (!item) continue;
    const row = rows.get(id) || { code: item.productCode, name: item.name, units: 0, previousUnits: 0, sales: 0 };
    row.units += total.units;
    row.previousUnits += total.previousUnits;
    row.sales += total.sales;
    rows.set(id, row);
  }
  return { from, to, rows: [...rows.values()] };
}
