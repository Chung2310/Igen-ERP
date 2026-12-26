import { MongoClient, type Db, type Document } from "mongodb";
import { basename } from "node:path";

const normalized = (s: unknown) => String(s ?? "").trim().normalize("NFC").toUpperCase();

/** Read-only, one company per run. No customer, order details, cost or credentials in the output. */
export async function* auditCompanyCatalog(db: Db, companyCode: string) {
  if (!companyCode.trim()) throw new Error("Thiếu mã doanh nghiệp.");
  const company = { companyCode };
  const variants = new Map<string, Document>();
  const barcodes = new Map<string, string>();
  for await (const v of db.collection("productvariants").find(company, {
    projection: { sku: 1, barcode: 1, productId: 1, unitCode: 1, status: 1, createdBy: 1 },
  })) {
    const sku = normalized(v.sku);
    if (variants.has(sku)) throw new Error("Có mã trùng trong Kho sau khi chuẩn hóa: " + sku);
    variants.set(sku, v);
    if (v.barcode) barcodes.set(normalized(v.barcode), sku);
    yield { source: "inventory", sku, variantId: String(v._id), state: v.status, chatbot: v.createdBy === "page-chatbot" };
  }
  const legacy = new Map<string, string>();
  for await (const v of db.collection("productcataloglegacymappings").find(company, { projection: { legacyProductId: 1, variantId: 1 } })) {
    legacy.set(String(v.legacyProductId), String(v.variantId));
  }
  const sources: [string, string, Document[]][] = [
    ["legacy", "products", [{ $project: { branchId: 1, sku: 1, barcode: 1, unit: 1 } }]],
    ["quotation", "quotation_catalogItems", [{ $match: { deletedAt: null } }, { $project: { branchId: 1, sku: 1, unit: 1, link: "$inventoryVariantId", product: "$inventoryProductId" } }]],
    ["repair", "repairparts", [{ $project: { branchId: 1, sku: 1, unit: "$unitCode", link: "$variantId", manual: 1 } }]],
    ["healthcare", "healthcare_supplies", [{ $project: { branchId: 1, sku: "$code" } }]],
    ["tiktok", "tiktokshopproducts", [{ $unwind: "$skus" }, { $project: { channel: "$connectionId", external: "$skus.skuId", sku: "$skus.sellerSku", link: "$skus.localVariantId" } }]],
    ["messenger", "messengerorders", [{ $unwind: "$items" }, { $group: { _id: "$items.productCode", occurrences: { $sum: 1 } } }, { $project: { sku: "$_id", occurrences: 1 } }]],
  ];
  for (const [source, collection, pipeline] of sources) {
    for await (const row of db.collection(collection).aggregate([{ $match: company }, ...pipeline])) {
      const sku = normalized(row.sku), v = variants.get(sku);
      const link = source === "legacy" ? legacy.get(String(row._id)) : row.link;
      const barcodeMismatch = row.barcode && (barcodes.get(normalized(row.barcode)) !== sku || normalized(row.barcode) !== normalized(v?.barcode));
      const state = row.manual ? "manual" : !sku ? "review" : !v ? (link || barcodeMismatch ? "review" : "missing")
        : v.status !== "active" || barcodeMismatch || (row.unit && normalized(row.unit) !== normalized(v.unitCode))
          || (row.product && row.product !== v.productId) || (link && String(link) !== String(v._id)) ? "review"
        : link ? "linked" : "candidate";
      yield { source, id: String(row._id), branchId: row.branchId, channel: row.channel, external: row.external,
        occurrences: row.occurrences, sku, state, variantId: v ? String(v._id) : undefined };
    }
  }
}

async function main() {
  const [companyCode, database] = process.argv.slice(2);
  const uri = process.env.INVENTORY_AUDIT_MONGODB_URI;
  if (!uri || !companyCode || !database) throw new Error("Cần INVENTORY_AUDIT_MONGODB_URI và hai tham số COMPANY_CODE DATABASE.");
  const client = new MongoClient(uri);
  const counts: Record<string, number> = {};
  try {
    await client.connect();
    for await (const row of auditCompanyCatalog(client.db(database), companyCode)) {
      const key = row.source + "." + row.state;
      counts[key] = (counts[key] || 0) + 1;
      console.log(JSON.stringify(row));
    }
    console.log(JSON.stringify({ complete: true, counts }));
  } finally { await client.close(); }
}
if (basename(process.argv[1] || "") === "audit-company-catalog.ts") {
  main().catch(() => { console.error("Kiểm kê chưa hoàn tất. Kiểm tra tham số, quyền đọc và dữ liệu SKU."); process.exitCode = 1; });
}
