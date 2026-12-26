import { getRateLimitRedisClient } from "../../../infrastructure/rate-limit-redis";
import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import { BranchModel } from "../../../model/branch.model";
import { CompanyModel } from "../../../model/company.model";
import { GoodsReceiptModel } from "../../../model/goods-receipt.model";
import { InventoryBalanceModel } from "../../../model/inventory-balance.model";
import { InventoryLedgerEntryModel } from "../../../model/inventory-ledger-entry.model";
import { ProductCatalogModel } from "../../../model/product-catalog.model";
import { ProductPriceModel } from "../../../model/product-price.model";
import { ProductVariantModel } from "../../../model/product-variant.model";
import { WarehouseModel } from "../../../model/warehouse.model";
import { RetailAfterSaleService } from "./retail-after-sale.service";
import { RetailOrderService } from "./retail-order.service";
import { RetailProductService } from "./retail-product.service";

const id = () => new mongoose.Types.ObjectId().toHexString();

test("POS phân quyền dịch vụ theo chi nhánh và chỉ ghi kho cho hàng hóa", async t => {
  const db = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  t.after(async () => {
    getRateLimitRedisClient().disconnect();
    await mongoose.disconnect();
    await db.stop();
  });
  await mongoose.connect(db.getUri());

  const companyCode = "POSQA";
  const a = { companyCode, branchId: id() }, b = { companyCode, branchId: id() };
  const actor = { id: "qa", displayName: "QA" };
  const audit = { createdBy: "qa", updatedBy: "qa" };
  const warehouseId = id(), service = id(), goods = id();
  await CompanyModel.create({ code: companyCode, name: "QA", ownerEmail: "qa@example.test" });
  for (const scope of [a, b]) {
    const code = scope === a ? "A" : "B";
    await BranchModel.create({ ...scope, _id: scope.branchId, name: code, code, isActive: true });
    await WarehouseModel.create({ ...scope, _id: scope === a ? warehouseId : id(), name: code, code, isDefault: true, isActive: true });
  }
  for (const variantId of [service, goods]) {
    const isService = variantId === service;
    const sku = isService ? "CARE" : "PIN", productId = id();
    const base = { companyCode, status: "active" as const, ...audit };
    await ProductCatalogModel.create({
      ...base, _id: productId, productCode: sku, name: sku, normalizedName: sku.toLowerCase(),
      productType: isService ? "service" : "physical", serviceBranchIds: [a.branchId], baseUnitCode: "PCS", categoryCode: "PART",
    });
    await ProductVariantModel.create({ ...base, _id: variantId, productId, sku, unitCode: "PCS", trackingMode: isService ? "none" : "quantity" });
    for (const scope of [a, b]) {
      await ProductPriceModel.create({ ...scope, ...base, productId, variantId, sku, sellingPrice: 100 });
    }
    if (!isService) await InventoryBalanceModel.create({ ...a, warehouseId, productId, variantId, sku, quantity: 3, reservedQuantity: 0, averageCost: 50, version: 0 });
  }
  assert.equal((await RetailProductService.search(a, { barcode: "CARE" })).items[0].isService, true);
  assert.equal((await RetailProductService.search(b, { barcode: "CARE" })).items.length, 0);
  const serviceLine = { productId: service, quantity: 2 };
  const goodsLine = { productId: goods, quantity: 1, isService: true, trackingMode: "none" };
  await assert.rejects(RetailOrderService.createDraft(b, { idempotencyKey: id(), items: [serviceLine] }, actor), /chi nhánh/);
  await assert.rejects(RetailOrderService.createDraft(a, { idempotencyKey: id(), items: [{ ...goodsLine, quantity: 4 }] }, actor), /không đủ/);

  for (const mixed of [false, true]) {
    for (const cancel of [false, true]) {
      const items = mixed ? [serviceLine, goodsLine] : [serviceLine];
      const draft = await RetailOrderService.createDraft(a, { idempotencyKey: id(), items }, actor);
      const orderId = String(draft._id);
      const payments = [{ method: "card", amount: mixed ? 300 : 200, reference: id() }];
      const { order } = await RetailOrderService.confirm(a, orderId, {
        idempotencyKey: id(), expectedVersion: draft.version, expectedGrandTotal: payments[0].amount, payments,
      }, actor, undefined, true);
      assert.equal(order.stockApplied, mixed);
      assert.equal((await InventoryBalanceModel.findOne(a))?.quantity, mixed ? 2 : 3);
      const input = { orderId, idempotencyKey: id(), expectedVersion: order.version, reason: "QA POS" };
      if (cancel) {
        await RetailOrderService.cancel(a, orderId, { ...input, refunds: payments }, actor, undefined, true);
      } else {
        await RetailAfterSaleService.create(a, {
          ...input, type: "return", paymentMethod: "card", paymentReference: id(),
          items: items.map((item, orderLineIndex) => ({ orderLineIndex, quantity: item.quantity })),
        }, actor);
      }
      assert.equal((await InventoryBalanceModel.findOne(a))?.quantity, 3);
      assert.equal(await GoodsReceiptModel.countDocuments({ ...a, orderId }), mixed ? 1 : 0);
      assert.equal(await InventoryLedgerEntryModel.countDocuments({ ...a, variantId: service }), 0);
    }
  }
});
