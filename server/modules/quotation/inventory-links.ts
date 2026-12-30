import { ObjectId } from "mongodb";
import { requiresLinkedQuotationSelection } from "../inventory/product-catalog/catalog-policy";
import mongoose, { type ClientSession } from "mongoose";
import { requiresInventoryCatalog, sellableVariants, type SellableVariant } from "../inventory/product-catalog/company-catalog";
import { assertQuotationPermission, quotationContext } from "./context";
import { quotationCollectionName } from "./db";
import type { CatalogItem } from "./types";

type Identity = Pick<CatalogItem, "sku" | "name" | "unit" | "inventoryProductId" | "inventoryVariantId">;
const normalize = (text: string) => text.trim().normalize("NFC").toLowerCase();
function matches(row: Identity, variant: SellableVariant) {
  return row.sku === variant.sku && normalize(row.unit) === normalize(variant.unit)
    && normalize(row.name) === normalize(variant.name)
    && (!row.inventoryVariantId || row.inventoryVariantId === variant.variantId)
    && (!row.inventoryProductId || row.inventoryProductId === variant.productId);
}
function conflict(sku: string): never {
  throw Object.assign(new Error("SKU " + sku + " chưa khớp mặt hàng đang bán tại chi nhánh. Hãy chọn lại sản phẩm từ Kho."), { statusCode: 409 });
}

export async function inventoryChoices(search: unknown) {
  assertQuotationPermission("quotation-price-book:manage");
  const ctx = quotationContext();
  const items = await sellableVariants(ctx, { search: typeof search === "string" ? search : "", limit: 31 });
  return { required: requiresInventoryCatalog(ctx), items: items.slice(0, 30), more: items.length > 30 };
}

// Resolve keys on the server. Never trust a product ID from the browser or link by name alone.
export async function bindInventory(rows: Identity[], previous: Map<string, CatalogItem>, session?: ClientSession, force = false) {
  const ctx = quotationContext();
  const required = force || requiresInventoryCatalog(ctx);
  const selected = rows.filter(row => required || row.inventoryVariantId || previous.get(row.sku)?.inventoryVariantId);
  if (!selected.length) return;
  const variants = await sellableVariants(ctx, { skus: selected.map(row => row.sku), session });
  const bySku = new Map(variants.map(v => [v.sku, v]));
  for (const row of selected) {
    const v = bySku.get(row.sku);
    const old = previous.get(row.sku);
    if (!v || !matches(row, v) || (old?.inventoryVariantId && old.inventoryVariantId !== v.variantId)) conflict(row.sku);
    if (old && !old.inventoryVariantId && !matches(old, v) && !row.inventoryVariantId) conflict(row.sku);
    row.inventoryProductId = v.productId;
    row.inventoryVariantId = v.variantId;
    row.name = v.name;
    row.unit = v.unit;
  }
}

function scopedItems(linkedOnly = false) {
  const { companyCode, branchId } = quotationContext();
  return mongoose.connection.db!.collection<CatalogItem>(quotationCollectionName("catalogItems"))
    .find({ companyCode, branchId, deletedAt: null, ...(linkedOnly ? { inventoryVariantId: { $exists: true } } : {}) }, { projection: { sku: 1, name: 1, unit: 1, inventoryProductId: 1, inventoryVariantId: 1 } });
}

// Only new selections are filtered. Historical quote snapshots must remain readable.
export async function availableInventoryFilter() {
  const ctx = quotationContext();
  const rows = await scopedItems(true).toArray();
  const alternatives: Record<string, unknown>[] = requiresLinkedQuotationSelection(ctx) ? [] : [{ inventoryVariantId: { $exists: false } }];
  if (rows.length) {
    const variants = await sellableVariants(ctx, { skus: rows.map(row => row.sku) });
    const bySku = new Map(variants.map(v => [v.sku, v]));
    const allowed = rows.filter(row => {
      const v = bySku.get(row.sku);
      return v && matches(row, v);
    });
    alternatives.push({ _id: { $in: allowed.map(row => row._id) } });
  }
  return alternatives.length ? { $or: alternatives } : { inventoryVariantId: { $in: [] } };
}

// A stock SKU is selectable without copying it into a second price book.
// An explicit quotation row reserves its SKU, even when expired or withdrawn.
export async function activeCatalogItems(ids?: readonly ObjectId[], limit?: number): Promise<CatalogItem[]> {
  if (ids && !ids.length) return [];
  const ctx = quotationContext();
  const { companyCode, branchId } = ctx;
  const today = new Date().toISOString().slice(0, 10);
  const collection = mongoose.connection.db!.collection<CatalogItem>(quotationCollectionName("catalogItems"));
  const scope = { companyCode, branchId };
  const [rows, stock] = await Promise.all([
    collection.find({
      ...scope, active: true, deletedAt: null, ...(ids ? { _id: { $in: [...ids] } } : {}),
      $and: [
        await availableInventoryFilter(),
        { $or: [{ effectiveFrom: null }, { effectiveFrom: { $lte: today } }] },
        { $or: [{ effectiveTo: null }, { effectiveTo: { $gte: today } }] },
      ],
    }).toArray(),
    sellableVariants(ctx, { variantIds: ids?.map(String), includeProductName: true }),
  ]);
  if (stock.length) {
    const reserved = new Set(await collection.distinct("sku", { ...scope, sku: { $in: stock.map(v => v.sku) } }));
    for (const v of stock) {
      if (reserved.has(v.sku) || !ObjectId.isValid(v.variantId)) continue;
      const id = new ObjectId(v.variantId);
      rows.push({
        _id: id, companyId: ctx.scopeId, inventoryProductId: v.productId, inventoryVariantId: v.variantId,
        sku: v.sku, name: v.name, unit: v.unit, description: v.description, price: v.price,
        currency: "VND", active: true, createdAt: id.getTimestamp(), updatedAt: v.updatedAt ?? id.getTimestamp(),
      });
    }
  }
  rows.sort((a, b) => a.sku.localeCompare(b.sku, "vi"));
  return limit === undefined ? rows : rows.slice(0, limit);
}

export async function inventoryReview(page: number) {
  assertQuotationPermission("quotation-price-book:manage");
  if (!Number.isSafeInteger(page) || page < 1 || page > 100000) throw Object.assign(new Error("Trang không hợp lệ."), { statusCode: 400 });
  const rows = await scopedItems().sort({ sku: 1 }).skip((page - 1) * 100).limit(101).toArray();
  const variants = await sellableVariants(quotationContext(), { skus: rows.map(row => row.sku) });
  const bySku = new Map(variants.map(v => [v.sku, v]));
  return { page, more: rows.length > 100, items: rows.slice(0, 100).map(row => {
    const v = bySku.get(row.sku);
    const state = !v ? "unavailable" : !matches(row, v) ? "review" : row.inventoryVariantId ? "linked" : "candidate";
    return { ...row, state, inventory: v };
  }) };
}
