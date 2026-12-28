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
