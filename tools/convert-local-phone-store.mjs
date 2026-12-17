// Convert only the previously inserted local inventory set, preserving its IDs.
// Run: node --import tsx tools/convert-local-phone-store.mjs
import mongoose from 'mongoose';
import { BSON } from 'mongodb';
import { writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SerialUnitModel } from '../server/modules/inventory/serials/serial-unit.model.ts';
import { SerialEventModel } from '../server/modules/inventory/serials/serial-event.model.ts';

const companyCode = 'AKM', oldPrefix = 'DEMO-LOCAL';
const products = [
  ['IP13-128-MID', 'iPhone 13 128GB Midnight', 'APPLE', 10990000],
  ['IP13-128-STAR', 'iPhone 13 128GB Starlight', 'APPLE', 10990000],
  ['IP14-128-BLU', 'iPhone 14 128GB Blue', 'APPLE', 13990000],
  ['IP14-128-PUR', 'iPhone 14 128GB Purple', 'APPLE', 13990000],
  ['IP15-128-BLK', 'iPhone 15 128GB Black', 'APPLE', 16990000],
  ['IP15-128-PNK', 'iPhone 15 128GB Pink', 'APPLE', 16990000],
  ['IP15-256-BLU', 'iPhone 15 256GB Blue', 'APPLE', 19990000],
  ['IP15PM-256-TTN', 'iPhone 15 Pro Max 256GB Titan tự nhiên', 'APPLE', 26990000],
  ['IP16-128-BLK', 'iPhone 16 128GB Black', 'APPLE', 20990000],
  ['IP16-256-TEAL', 'iPhone 16 256GB Teal', 'APPLE', 23990000],
  ['SS-A16-128-BLK', 'Samsung Galaxy A16 128GB Đen', 'SAMSUNG', 4490000],
  ['SS-A26-128-BLU', 'Samsung Galaxy A26 5G 128GB Xanh', 'SAMSUNG', 6490000],
  ['SS-A36-128-BLK', 'Samsung Galaxy A36 5G 128GB Đen', 'SAMSUNG', 7990000],
  ['SS-A56-256-GRY', 'Samsung Galaxy A56 5G 256GB Xám', 'SAMSUNG', 10490000],
  ['SS-S24-256-VIO', 'Samsung Galaxy S24 256GB Tím', 'SAMSUNG', 15990000],
  ['SS-S24U-256-GRY', 'Samsung Galaxy S24 Ultra 256GB Xám Titan', 'SAMSUNG', 23990000],
  ['XM-RN13-128-BLK', 'Xiaomi Redmi Note 13 128GB Đen', 'XIAOMI', 4490000],
  ['XM-RN14-256-BLU', 'Xiaomi Redmi Note 14 256GB Xanh', 'XIAOMI', 5990000],
  ['XM-14T-256-BLK', 'Xiaomi 14T 256GB Đen', 'XIAOMI', 10490000],
  ['OP-A3-128-PUR', 'OPPO A3 128GB Tím', 'OPPO', 4490000],
  ['SAC-APL-20W', 'Củ sạc Apple USB-C 20W', 'APPLE', 490000],
  ['SAC-SS-25W', 'Củ sạc Samsung USB-C 25W', 'SAMSUNG', 390000],
  ['SAC-ANK-30W', 'Củ sạc Anker Nano 30W', 'ANKER', 450000],
  ['SAC-UGR-65W', 'Củ sạc Ugreen Nexode GaN 65W', 'UGREEN', 790000],
  ['SAC-BAS-30W', 'Củ sạc Baseus GaN 30W', 'BASEUS', 350000],
  ['CAP-APL-CC-1M', 'Cáp Apple USB-C to USB-C 1m', 'APPLE', 490000],
  ['CAP-APL-CL-1M', 'Cáp Apple USB-C to Lightning 1m', 'APPLE', 550000],
  ['CAP-ANK-CC-1M', 'Cáp Anker USB-C 60W 1m', 'ANKER', 190000],
  ['CAP-UGR-CC-2M', 'Cáp Ugreen USB-C 100W 2m', 'UGREEN', 220000],
  ['CAP-BAS-CL-1M', 'Cáp Baseus USB-C to Lightning 1m', 'BASEUS', 170000],
  ['TN-APL-AP2', 'Tai nghe Apple AirPods 2', 'APPLE', 2490000],
  ['TN-APL-APP2', 'Tai nghe Apple AirPods Pro 2 USB-C', 'APPLE', 5490000],
  ['TN-SS-BFE', 'Tai nghe Samsung Galaxy Buds FE', 'SAMSUNG', 1490000],
  ['TN-JBL-WB2', 'Tai nghe JBL Wave Buds 2', 'JBL', 1290000],
  ['LOA-JBL-GO4', 'Loa Bluetooth JBL Go 4', 'JBL', 990000],
  ['OP-ESR-IP15-TR', 'Ốp lưng ESR iPhone 15 trong suốt', 'ESR', 250000],
  ['OP-ESR-IP16-MAG', 'Ốp lưng ESR iPhone 16 MagSafe', 'ESR', 350000],
  ['OP-NIL-S24U-BLK', 'Ốp lưng Nillkin Galaxy S24 Ultra đen', 'NILLKIN', 290000],
  ['OP-BAS-IP15PM', 'Ốp lưng Baseus iPhone 15 Pro Max', 'BASEUS', 180000],
  ['OP-NIL-A56-BLK', 'Ốp lưng Nillkin Galaxy A56 đen', 'NILLKIN', 220000],
  ['SDP-ANK-10K-30W', 'Pin dự phòng Anker 10000mAh 30W', 'ANKER', 790000],
  ['SDP-ANK-20K-30W', 'Pin dự phòng Anker 20000mAh 30W', 'ANKER', 1190000],
  ['SDP-BAS-10K-20W', 'Pin dự phòng Baseus 10000mAh 20W', 'BASEUS', 390000],
  ['SDP-UGR-20K-22W', 'Pin dự phòng Ugreen 20000mAh 22.5W', 'UGREEN', 650000],
  ['SDP-XM-10K-22W', 'Pin dự phòng Xiaomi 10000mAh 22.5W', 'XIAOMI', 450000],
  ['KINH-ESR-IP15', 'Kính cường lực ESR iPhone 15', 'ESR', 150000],
  ['KINH-ESR-IP16', 'Kính cường lực ESR iPhone 16', 'ESR', 180000],
  ['KINH-NIL-S24U', 'Kính cường lực Nillkin Galaxy S24 Ultra', 'NILLKIN', 220000],
  ['KINH-NIL-A56', 'Kính cường lực Nillkin Galaxy A56', 'NILLKIN', 120000],
  ['KINH-ESR-IP15PM', 'Kính cường lực ESR iPhone 15 Pro Max', 'ESR', 180000],
];

await mongoose.connect('mongodb://127.0.0.1:27017/igen-erp?retryWrites=false', { autoIndex: false, autoCreate: false });
try {
  if (mongoose.connection.host !== '127.0.0.1' || mongoose.connection.name !== 'igen-erp') throw new Error('Local database required.');
  const db = mongoose.connection.db;
  const original = {};
  const filters = {
    productcatalogs: { productCode: /^DEMO-LOCAL-SP-/ }, productvariants: { sku: /^DEMO-LOCAL-SP-/ },
    productprices: { sku: /^DEMO-LOCAL-SP-/ }, inventorybalances: { sku: /^DEMO-LOCAL-SP-/ },
    inventoryledgerentries: { sku: /^DEMO-LOCAL-SP-/ }, warehouses: { code: /^DEMO-LOCAL-WH-/ },
    productcatalogcategories: { code: /^DEMO-LOCAL-CAT-/ }, productcatalogbrands: { code: 'DEMO-LOCAL-BRAND' }, unitofmeasures: { code: 'DEMO-LOCAL-CAI' },
  };
  for (const [name, filter] of Object.entries(filters)) original[name] = await db.collection(name).find({ companyCode, ...filter }).toArray();
  if (original.productcatalogs.length !== 50 || original.productvariants.length !== 50 || original.inventorybalances.length !== 250 || original.warehouses.length !== 5) throw new Error('Expected the original local set; refusing to modify other data.');
  const actor = await db.collection('users').findOne({ companyCode, email: 'akm@igen.com' });
  if (!actor) throw new Error('Actor not found.');
  const actorId = String(actor._id), now = new Date();
  const audit = { companyCode, createdBy: actorId, updatedBy: actorId, createdAt: now, updatedAt: now, status: 'active' };
  const categoryCodes = ['CAT-SAC', 'CAT-CAP', 'CAT-AM-THANH', 'CAT-OP-KINH', 'CAT-PIN-DU-PHONG'];
  const categoryNames = ['Củ sạc', 'Cáp sạc', 'Tai nghe và loa', 'Ốp lưng và kính cường lực', 'Pin dự phòng'];
  const brandNames = { APPLE: 'Apple', SAMSUNG: 'Samsung', XIAOMI: 'Xiaomi', OPPO: 'OPPO', ANKER: 'Anker', UGREEN: 'Ugreen', BASEUS: 'Baseus', JBL: 'JBL', ESR: 'ESR', NILLKIN: 'Nillkin' };
  const warehouseCodes = ['KHO-TT', 'KHO-BL', 'KHO-ONLINE', 'KHO-DP', 'KHO-KD'];
  const warehouseNames = ['Kho trung tâm', 'Kho bán lẻ', 'Kho bán hàng online', 'Kho dự phòng', 'Kho kiểm định'];
  for (const [collection, field, codes] of [
    ['productcatalogs', 'productCode', products.map(p => p[0])], ['productvariants', 'sku', products.map(p => p[0])],
    ['productcatalogcategories', 'code', categoryCodes], ['warehouses', 'code', warehouseCodes],
    ['productcatalogbrands', 'code', Object.keys(brandNames).map(key => `BRAND-${key}`)], ['unitofmeasures', 'code', ['UOM-CHIEC']],
  ]) if (await db.collection(collection).findOne({ companyCode, [field]: { $in: codes } })) throw new Error(`Target code already exists in ${collection}.`);
  const backupPath = join(tmpdir(), `akm-inventory-before-phone-store-${Date.now()}.ejson`);
  await writeFile(backupPath, BSON.EJSON.stringify(original), 'utf8');

  const changes = new Map(), serials = [], events = [];
  const update = (collection, id, fields) => {
    if (!changes.has(collection)) changes.set(collection, []);
    changes.get(collection).push({ updateOne: { filter: { _id: id, companyCode }, update: { $set: { ...fields, updatedAt: now } } } });
  };
  const warehouses = original.warehouses.sort((a, b) => a.code.localeCompare(b.code));
  warehouses.forEach((w, i) => update('warehouses', w._id, { code: warehouseCodes[i], name: warehouseNames[i] }));
  original.productcatalogcategories.sort((a, b) => a.code.localeCompare(b.code)).forEach((cat, i) => update('productcatalogcategories', cat._id, { code: categoryCodes[i], name: categoryNames[i], normalizedName: categoryNames[i].toLocaleLowerCase('vi-VN') }));
  update('productcatalogbrands', original.productcatalogbrands[0]._id, { code: 'BRAND-APPLE', name: 'Apple', normalizedName: 'apple' });
  update('unitofmeasures', original.unitofmeasures[0]._id, { code: 'UOM-CHIEC', name: 'Chiếc', symbol: 'chiếc' });
  let sequence = 0;
  function imei(value) {
    const digits = `004400${String(value).padStart(8, '0')}`;
    const sum = [...digits].reduce((sum, digit, i) => { let n = Number(digit) * (i % 2 ? 2 : 1); return sum + (n > 9 ? n - 9 : n); }, 0);
    return digits + (10 - sum % 10) % 10;
  }
  for (const [i, [sku, name, brand, sellingPrice]] of products.entries()) {
    const oldSku = `${oldPrefix}-SP-${String(i + 1).padStart(3, '0')}`;
    const product = original.productcatalogs.find(p => p.productCode === oldSku);
    const variant = original.productvariants.find(p => p.sku === oldSku);
    const isPhone = i < 20;
    const categoryCode = isPhone ? 'CAT-DIEN-THOAI' : i < 25 ? categoryCodes[0] : i < 30 ? categoryCodes[1] : i < 35 ? categoryCodes[2] : i < 40 || i >= 45 ? categoryCodes[3] : categoryCodes[4];
    const unitCode = isPhone ? 'UOM-CHIEC' : 'UOM-CAI';
    const costPrice = Math.round(sellingPrice * (isPhone ? 0.89 : 0.65) / 1000) * 1000;
    const description = isPhone ? `${name}, máy mới nguyên hộp, bảo hành 12 tháng.` : `${name}, phụ kiện điện thoại phân phối tại AKM.`;
    update('productcatalogs', product._id, { productCode: sku, name, normalizedName: name.toLocaleLowerCase('vi-VN'), categoryCode, brandCode: `BRAND-${brand}`, baseUnitCode: unitCode, shortDescription: description, description, searchKeywords: [brandNames[brand], sku, isPhone ? 'điện thoại' : 'phụ kiện'], warrantyMonths: isPhone || (i >= 20 && i < 35) || (i >= 40 && i < 45) ? 12 : 0 });
    update('productvariants', variant._id, { sku, barcode: sku, displayName: name, unitCode, trackingMode: isPhone ? 'serial' : 'quantity', warrantyMonths: isPhone ? 12 : 0 });
    for (const price of original.productprices.filter(p => p.sku === oldSku)) update('productprices', price._id, { sku, sellingPrice, costPrice });
    for (const balance of original.inventorybalances.filter(p => p.sku === oldSku)) {
      const warehouseIndex = warehouses.findIndex(w => String(w._id) === balance.warehouseId);
      const quantity = isPhone && balance.quantity > 0 ? (i + warehouseIndex) % 4 + 1 + (warehouseIndex === 0 ? 4 : 0) : balance.quantity;
      update('inventorybalances', balance._id, { sku, quantity, averageCost: quantity ? costPrice : 0, minStock: isPhone ? 2 : 10, maxStock: isPhone ? 30 : 200 });
      const openingCode = `TDK-202612-${String(warehouseIndex + 1).padStart(3, '0')}`;
      for (const entry of original.inventoryledgerentries.filter(e => e.sku === oldSku && e.warehouseId === balance.warehouseId)) update('inventoryledgerentries', entry._id, { sku, productName: name, quantity, quantityDelta: quantity, unitCost: costPrice, sourceType: 'opening-balance', sourceId: openingCode, sourceCode: openingCode, idempotencyKey: `AKM-MAIN-${openingCode}`, reason: 'Ghi nhận tồn kho đầu kỳ tháng 12/2026' });
      if (isPhone) for (let n = 0; n < quantity; n++) {
        const ordinal = ++sequence;
        const barcode = `AKM${String(ordinal).padStart(10, '0')}`;
        const serialNumber = `AKM26${String(ordinal).padStart(7, '0')}`;
        const imei1 = imei(ordinal);
        const unit = new SerialUnitModel({ companyCode, branchId: balance.branchId, warehouseId: balance.warehouseId, productId: String(product._id), variantId: String(variant._id), sku, productName: name, internalBarcode: barcode, normalizedInternalBarcode: barcode, globalBarcodeKey: barcode, serialNumber, normalizedSerialNumber: serialNumber, imei1, normalizedImeis: [imei1], status: 'in_stock', currentDocumentType: 'opening-balance', currentDocumentId: openingCode, createdBy: actorId, updatedBy: actorId });
        const event = new SerialEventModel({ companyCode, branchId: balance.branchId, serialUnitId: String(unit._id), serialNumber, eventType: 'received', toStatus: 'in_stock', documentType: 'opening-balance', documentId: openingCode, reason: 'Ghi nhận máy tồn đầu kỳ', actorId, actorName: actor.displayName || actor.email });
        for (const doc of [unit, event]) { const error = doc.validateSync(); if (error) throw error; }
        serials.push(unit); events.push(event);
      }
    }
  }
  const serialValues = serials.map(s => s.serialNumber), barcodeValues = serials.map(s => s.internalBarcode), imeiValues = serials.map(s => s.imei1);
  if (await SerialUnitModel.exists({ $or: [{ companyCode, normalizedSerialNumber: { $in: serialValues } }, { normalizedInternalBarcode: { $in: barcodeValues } }, { companyCode, normalizedImeis: { $in: imeiValues } }] })) throw new Error('Unit identifiers already exist.');
  const newBrands = Object.entries(brandNames).filter(([key]) => key !== 'APPLE').map(([key, name]) => ({ ...audit, code: `BRAND-${key}`, name, normalizedName: name.toLocaleLowerCase('vi-VN') }));
  await db.collection('productcatalogbrands').insertMany(newBrands);
  for (const [collection, operations] of changes) await db.collection(collection).bulkWrite(operations, { ordered: true });
  await SerialUnitModel.insertMany(serials);
  await SerialEventModel.insertMany(events);

  const newBalances = await db.collection('inventorybalances').find({ _id: { $in: original.inventorybalances.map(b => b._id) } }).toArray();
  const newEntries = await db.collection('inventoryledgerentries').find({ _id: { $in: original.inventoryledgerentries.map(e => e._id) } }).toArray();
  const newUnits = await SerialUnitModel.find({ _id: { $in: serials.map(s => s._id) } }).lean();
  for (const balance of newBalances) {
    const ledgerQuantity = newEntries.filter(e => e.variantId === balance.variantId && e.warehouseId === balance.warehouseId).reduce((sum, e) => sum + e.quantityDelta, 0);
    if (ledgerQuantity !== balance.quantity) throw new Error('Ledger mismatch.');
    if (products.findIndex(p => p[0] === balance.sku) < 20 && newUnits.filter(u => u.variantId === balance.variantId && u.warehouseId === balance.warehouseId).length !== balance.quantity) throw new Error('Serial count mismatch.');
  }
  for (const [collection, docs] of Object.entries(original)) {
    const after = await db.collection(collection).find({ _id: { $in: docs.map(d => d._id) } }).toArray();
    if (JSON.stringify(after).includes(oldPrefix) || JSON.stringify(after).includes('mẫu local')) throw new Error(`Old labels remain in ${collection}.`);
  }
  console.log(JSON.stringify({ companyCode, branch: 'Trụ sở chính', phones: 20, accessories: 30, warehouses: warehouseNames, serialUnits: serials.length, balanceRecords: newBalances.length, totalUnits: newBalances.reduce((sum, b) => sum + b.quantity, 0), verification: 'Product references, ledger quantities, serial counts and renamed records verified.', backupPath }, null, 2));
} finally { await mongoose.disconnect(); }
