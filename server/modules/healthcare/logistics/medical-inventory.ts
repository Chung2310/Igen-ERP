import { type Db, type ClientSession } from "mongodb";
import type { Supply } from "../../../../shared/healthcare-logistics";
import { usesMedicalInventory } from "../../inventory/product-catalog/catalog-policy";
import { conflict, scope, type Actor } from "./store";

async function medicalVariants(db: Db, actor: Actor, sku?: string, session?: ClientSession) {
  const { companyCode } = actor;
  return db.collection("productvariants").aggregate<{ variantId: string; productId: string; sku: string; name: string; unit: string }>([
    { $match: { companyCode, trackingMode: "lot", status: "active", ...(sku ? { sku } : {}) } },
    { $set: { pid: { $convert: { input: "$productId", to: "objectId", onError: null } } } },
    { $lookup: { from: "productcatalogs", localField: "pid", foreignField: "_id", as: "product" } },
    { $unwind: "$product" },
    { $match: { "product.companyCode": companyCode, "product.productType": "physical", "product.status": "active" } },
    { $sort: { sku: 1 } },
    { $project: { _id: 0, variantId: { $toString: "$_id" }, productId: 1, sku: 1, unit: "$unitCode",
      name: { $cond: [{ $gt: ["$displayName", ""] }, "$displayName", "$product.name"] } } },
  ], { session }).toArray();
}

export async function medicalInventoryChoices(db: Db, actor: Actor) {
  if (!usesMedicalInventory(actor)) return undefined;
  return (await medicalVariants(db, actor)).map(({ sku, name, unit }) => ({ sku, name, unit }));
}

export async function resolveSupply(db: Db, actor: Actor, data: Pick<Supply, "code" | "unit" | "name">,
  previous?: Supply, session?: ClientSession) {
  if (!usesMedicalInventory(actor) && !previous?.inventoryVariantId) return;
  const [variant] = await medicalVariants(db, actor, data.code, session);
  if (!variant || variant.sku !== data.code || variant.unit !== data.unit || variant.name !== data.name ||
      (previous && (previous.code !== data.code || previous.inventoryVariantId && previous.inventoryVariantId !== variant.variantId))) {
    return conflict("Chọn đúng mã, tên và đơn vị của hàng hóa theo lô trong Kho.");
  }
  if (!previous?.inventoryVariantId) {
    const balance = await db.collection("inventorybalances").findOne({
      ...scope(actor), variantId: variant.variantId, quantity: { $ne: 0 },
    }, { session });
    if (balance || (previous && await db.collection("healthcare_supply_balances").findOne({
      ...scope(actor), supplyId: previous._id, quantity: { $ne: 0 },
    }, { session }))) return conflict("Cần đối soát tồn theo lô trước khi liên kết vật tư.");
  }
  return variant;
}
