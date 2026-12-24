import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { afterAll, beforeAll, expect, it } from "vitest";
import { ProductCatalogModel } from "../../../model/product-catalog.model";
import { ProductVariantModel } from "../../../model/product-variant.model";
import { RetailOrderModel } from "../models/retail-order.model";
import { projectServices } from "../../../../shared/inventory/service-forecast";
import { serviceForecastHistory } from "./service-forecast";

let db: MongoMemoryServer;
beforeAll(async () => {
  db = await MongoMemoryServer.create();
  await mongoose.connect(db.getUri());
}, 60000);
afterAll(async () => {
  await mongoose.disconnect();
  await db?.stop();
});

it("isolates service sales by branch and company across both 30-day windows", async () => {
  const scope = { companyCode: "A", branchId: "north" };
  const catalog = mongoose.connection.collection(ProductCatalogModel.collection.name);
  const service = { companyCode: "A", productType: "service", name: "Spa", productCode: "S" };
  const productId = String((await catalog.insertOne({ ...service })).insertedId);
  const other = String((await catalog.insertOne({ ...service, productCode: "B", serviceBranchIds: ["south"] })).insertedId);
  const variant = String((await mongoose.connection.collection(ProductVariantModel.collection.name)
    .insertOne({ companyCode: "A", productId, sku: "SV" })).insertedId);
  const order = { ...scope, businessDate: "2026-03-01", status: "completed", subtotal: 1000,
    orderDiscount: 100, grandTotal: 900, refundedAmount: 90,
    items: [{ productId: variant, quantity: 30, lineTotal: 500 }, { productId: "goods", quantity: 4, lineTotal: 400 },
      { productId: other, quantity: 1, lineTotal: 100 }] };
  await mongoose.connection.collection(RetailOrderModel.collection.name).insertMany([
    {}, { status: "confirmed", businessDate: "2026-01-30", items: [{ productId, quantity: 15, lineTotal: 500 }] },
    { status: "draft" }, { status: "cancelled" }, { isSimulation: true }, { paymentStatus: "refunded" },
    { companyCode: "B" }, { branchId: "west" }, { businessDate: "2026-03-31" }, { businessDate: "2026-01-29" },
  ].map((fields, i) => ({ ...order, ...fields, orderCode: String(i), code: String(i) })));
  const result = await serviceForecastHistory(scope, "2026-03-31");
  expect(result).toEqual({ from: "2026-03-01", to: "2026-03-30",
    rows: [{ code: "S", name: "Spa", units: 30, previousUnits: 15, sales: 405 }] });
  expect(projectServices(result.rows, 7).rows[0]).toMatchObject({ change: 100, expectedUnits: 7, expectedSales: 95 });
  expect(projectServices(result.rows, 90)).toMatchObject({ expectedUnits: 90, expectedSales: 1215 });
  expect((await serviceForecastHistory({ ...scope, companyCode: "C" }, "2026-03-31")).rows).toEqual([]);
});
