import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { Binary, MongoClient } from "mongodb";
import PizZip from "pizzip";
import XLSX from "xlsx";
import { inspectUploadedTemplate, renderTemplate, renderCustomerXlsxTemplate } from "../server/modules/quotation/quote-template.ts";
import { contractTemplateMode, renderContractFile } from "../server/modules/quotation/contract-template.ts";
import { quotationScopeId } from "../server/modules/quotation/context.ts";

// This utility intentionally connects only to the local database.
const uri = "mongodb://127.0.0.1:27017/igen-erp?retryWrites=false";
const companyCode = "AKM";
const output = path.resolve("tmp/quotation-local-samples");
const shouldWrite = process.argv.includes("--write");
const escape = value => String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
function stableZip(bytes) {
  const zip = new PizZip(bytes);
  for (const entry of Object.values(zip.files)) entry.date = new Date("2026-01-01T00:00:00Z");
  return zip.generate({ type: "nodebuffer", compression: "DEFLATE" });
}

function paragraph(text, { bold = false, center = false, size = 22 } = {}) {
  return `<w:p><w:pPr><w:spacing w:after="100"/>${center ? '<w:jc w:val="center"/>' : ""}</w:pPr><w:r><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial"/><w:sz w:val="${size}"/>${bold ? "<w:b/>" : ""}</w:rPr><w:t xml:space="preserve">${escape(text)}</w:t></w:r></w:p>`;
}
function table(rows) {
  return `<w:tbl><w:tblPr><w:tblW w:w="10000" w:type="dxa"/><w:tblBorders>${["top", "left", "bottom", "right", "insideH", "insideV"].map(side => `<w:${side} w:val="single" w:sz="4" w:color="B0B0B0"/>`).join("")}</w:tblBorders></w:tblPr>${rows.map((row, i) => `<w:tr>${row.map(cell => `<w:tc><w:tcPr><w:tcW w:w="1500" w:type="dxa"/>${i === 0 ? '<w:shd w:fill="E8F1F8"/>' : ""}</w:tcPr>${paragraph(cell, { bold: i === 0, size: 19 })}</w:tc>`).join("")}</w:tr>`).join("")}</w:tbl>`;
}
function docx(body) {
  const zip = new PizZip();
  zip.file("[Content_Types].xml", '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
  zip.file("_rels/.rels", '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  zip.file("word/document.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="850" w:right="850" w:bottom="850" w:left="850"/></w:sectPr></w:body></w:document>`);
  return stableZip(zip.generate({ type: "nodebuffer", compression: "DEFLATE" }));
}

const quoteWord = docx([
  paragraph("AKM • BỘ MẪU TEST LOCAL", { bold: true }),
  paragraph("BÁO GIÁ SẢN PHẨM VÀ DỊCH VỤ", { bold: true, center: true, size: 30 }),
  paragraph("Số báo giá: {quoteNumber}                Ngày: {createdAt}"),
  paragraph("Kính gửi: {customerName}"),
  paragraph("Email: {customerEmail}                Điện thoại: {customerPhone}"),
  paragraph("Danh sách sản phẩm và đơn giá theo yêu cầu của khách hàng:"),
  table([
    ["STT", "Mã hàng", "Tên sản phẩm / dịch vụ", "Mô tả", "ĐVT", "Đơn giá ({currency})"],
    ["{#lines}{index}", "{sku}", "{name}", "{details}", "{unit}", "{unitPrice}{/lines}"],
  ]),
  paragraph("Ghi chú: Báo giá đơn giá; số lượng và tổng giá trị được xác định ở bước lập dự toán."),
  paragraph("Thông tin bổ sung: {additionalInformation}"),
  paragraph("ĐẠI DIỆN ĐƠN VỊ BÁO GIÁ", { bold: true }),
  paragraph("TÀI LIỆU MẪU TEST LOCAL — KHÔNG DÙNG KÝ KẾT", { center: true, size: 18 }),
].join(""));

const contractWord = docx([
  paragraph("HỢP ĐỒNG CUNG CẤP VÀ LẮP ĐẶT", { bold: true, center: true, size: 30 }),
  paragraph("Số: {contractNumber}                Báo giá: {quoteNumber}"),
  paragraph("Địa điểm ký: {signingPlace}                Ngày ký: {signedDateDisplay}"),
  paragraph("BÊN A — KHÁCH HÀNG", { bold: true }),
  paragraph("Tên đơn vị: {customerName}"),
  paragraph("Đại diện: {customerRepresentative}                Mã số thuế: {customerTaxId}"),
  paragraph("Địa chỉ: {customerAddress}"),
  paragraph("Điện thoại: {customerPhone}                Email: {customerEmail}"),
  paragraph("BÊN B — ĐƠN VỊ CUNG CẤP", { bold: true }),
  paragraph("Tên đơn vị: {companyName}"),
  paragraph("Đại diện: {companyRepresentative}                Mã số thuế: {companyTaxId}"),
  paragraph("Địa chỉ: {companyAddress}"),
  paragraph("Điện thoại: {companyPhone}                Email: {companyEmail}"),
  paragraph("1. PHẠM VI VÀ NỘI DUNG CÔNG VIỆC", { bold: true }),
  paragraph("Dự án: {projectName}"),
  paragraph("Địa chỉ triển khai: {projectAddress}"),
  paragraph("Phạm vi: {scope}"),
  paragraph("Sản phẩm bàn giao: {deliverables}"),
  table([
    ["STT", "Tên sản phẩm / dịch vụ", "ĐVT", "Số lượng", "Đơn giá", "Thành tiền"],
    ["{#lines}{index}", "{name}", "{unit}", "{quantity}", "{unitPriceFormatted}", "{lineTotalFormatted}{/lines}"],
  ]),
  paragraph("2. GIÁ TRỊ VÀ THANH TOÁN", { bold: true }),
  paragraph("Cộng trước thuế: {subtotalFormatted}"),
  paragraph("Thuế GTGT ({taxRate}): {taxAmountFormatted}"),
  paragraph("Phí vận chuyển: {shippingFeeFormatted}"),
  paragraph("Tổng giá trị: {totalFormatted}", { bold: true }),
  paragraph("Bằng chữ: {totalInWords}"),
  paragraph("Đặt cọc: {depositAmountFormatted}                Còn lại: {balanceFormatted}"),
  paragraph("Điều khoản thanh toán: {paymentTerms}"),
  paragraph("Thông tin thanh toán: {bankDetails}"),
  paragraph("3. GIAO HÀNG VÀ NGHIỆM THU", { bold: true }),
  paragraph("Tiến độ và giao hàng: {deliveryTerms}"),
  paragraph("Các bên kiểm tra số lượng, chất lượng và ghi nhận kết quả trong biên bản nghiệm thu."),
  paragraph("4. THỎA THUẬN KHÁC", { bold: true }),
  paragraph("{otherTerms}"),
  table([["ĐẠI DIỆN BÊN A", "ĐẠI DIỆN BÊN B"], ["{customerRepresentative}", "{companyRepresentative}"]]),
  paragraph("TÀI LIỆU MẪU TEST LOCAL — KHÔNG DÙNG KÝ KẾT", { center: true, size: 18 }),
].join(""));

const excelRows = [
  ["AKM • BÁO GIÁ ĐƠN GIÁ — MẪU TEST LOCAL"],
  ["Số báo giá", "[Số báo giá]", "", "Ngày", "[Ngày lập]"],
  ["Khách hàng", "[Tên khách hàng]"],
  ["Email", "[Email khách hàng]", "", "Điện thoại", "[Số điện thoại]"],
  [],
  ["STT", "Mã hàng", "Tên sản phẩm / dịch vụ", "Mô tả", "ĐVT", "Đơn giá (VND)"],
  ...Array.from({ length: 20 }, (_, i) => [i + 1, "[Mã hàng]", "[Tên sản phẩm]", "[Mô tả]", "[ĐVT]", 0]),
  [],
  ["Ghi chú: Mẫu báo giá đơn giá; không cộng số lượng, thuế hoặc tổng giá trị ở bước này."],
  ["TÀI LIỆU MẪU TEST LOCAL — KHÔNG DÙNG KÝ KẾT"],
];
const workbook = XLSX.utils.book_new();
const sheet = XLSX.utils.aoa_to_sheet(excelRows);
sheet["!cols"] = [{ wch: 6 }, { wch: 18 }, { wch: 35 }, { wch: 45 }, { wch: 12 }, { wch: 20 }];
sheet["!merges"] = [XLSX.utils.decode_range("A1:F1"), XLSX.utils.decode_range("B3:F3"), XLSX.utils.decode_range("A28:F28"), XLSX.utils.decode_range("A29:F29")];
for (let row = 7; row <= 26; row++) sheet[`F${row}`].z = "#,##0";
XLSX.utils.book_append_sheet(workbook, sheet, "Bao gia");
workbook.Props = { Title: "Mẫu báo giá test local", Author: "iGen ERP Local", CreatedDate: new Date("2026-01-01T00:00:00Z") };
const quoteExcel = stableZip(XLSX.write(workbook, { type: "buffer", bookType: "xlsx", cellStyles: true }));

const definitions = [
  { key: "quote-word-v1", category: "quote", name: "[TEST LOCAL] Báo giá đơn giá - Word", filename: "mau-bao-gia-local.docx", bytes: quoteWord },
  { key: "quote-excel-v1", category: "quote", name: "[TEST LOCAL] Báo giá đơn giá - Excel", filename: "mau-bao-gia-local.xlsx", bytes: quoteExcel },
  { key: "contract-word-v1", category: "contract", name: "[TEST LOCAL] Hợp đồng cung cấp và lắp đặt - Word", filename: "mau-hop-dong-local.docx", bytes: contractWord },
];

await mkdir(output, { recursive: true });
const client = await MongoClient.connect(uri);
try {
  const db = client.db();
  const company = await db.collection("companies").findOne({ code: companyCode, enabledModules: "quotation" });
  assert.ok(company, "AKM chưa bật Báo giá trong DB local.");
  const branch = await db.collection("branches").findOne({ companyCode, code: "MAIN" });
  assert.ok(branch, "Không tìm thấy Trụ sở chính AKM.");
  const branchId = String(branch._id);
  const companyId = quotationScopeId(companyCode, branchId);
  const scope = { companyCode, branchId, companyId };
  assert.ok(await db.collection("quotation_settings").findOne({ _id: new (await import("mongodb")).ObjectId(companyId), companyCode, branchId }), "Thiếu cấu hình Báo giá của chi nhánh.");
  const actor = await db.collection("users").findOne({ companyCode, role: "admin" }, { projection: { _id: 1 } });
  assert.ok(actor, "Không tìm thấy tài khoản admin AKM.");
  const now = new Date();
  const lines = [
    { sku: "DEMO-CAMERA", name: "Camera IP 4MP Demo", description: "Thiết bị minh họa để kiểm thử", unit: "Chiếc", quantity: 4, unitPrice: 1250000, lineTotal: 5000000 },
    { sku: "DEMO-WIFI", name: "Bộ phát Wi-Fi Demo", description: "Thiết bị minh họa để kiểm thử", unit: "Bộ", quantity: 2, unitPrice: 1500000, lineTotal: 3000000 },
  ].map(line => ({ ...line, catalogItemId: "demo-only", currency: "VND", attributes: {} }));
  const quote = { kind: "customer", companyId, quoteNumber: "BG-TEST-LOCAL-001", requestId: "preview-only", customerName: "Công ty Khách hàng Demo", customerEmail: "khachhang@example.com", customerPhone: "0900000000", lines, subtotal: 8000000, taxRate: 0.1, taxAmount: 800000, total: 8800000, currency: "VND", informationNeeded: [], createdAt: now, updatedAt: now };
  const contract = { ...quote, quoteId: "preview-only", contractNumber: "HD-TEST-LOCAL-001", status: "draft", companyName: "AKM", companyRepresentative: "Đại diện AKM Demo", companyAddress: "Địa chỉ đơn vị Demo", companyTaxId: "MST-DEMO", companyPhone: "0900000001", companyEmail: "akm@example.com", customerRepresentative: "Đại diện Khách hàng Demo", customerAddress: "Địa chỉ Khách hàng Demo", customerTaxId: "MST-KH-DEMO", projectName: "Lắp đặt camera và Wi-Fi Demo", projectAddress: "Địa điểm triển khai Demo", scope: "Cung cấp, lắp đặt và cấu hình thiết bị theo danh mục.", deliverables: "Thiết bị, tài khoản quản trị và biên bản bàn giao.", shippingFee: 0, depositAmount: 4400000, bankDetails: "Thông tin thanh toán dùng để test", paymentTerms: "Đặt cọc 50%, phần còn lại sau nghiệm thu (dữ liệu test).", deliveryTerms: "Theo lịch triển khai được hai bên thống nhất (dữ liệu test).", otherTerms: "Chỉ dùng kiểm thử phần mềm, không dùng giao dịch thực tế.", signingPlace: "Địa điểm Demo", signedDate: now.toISOString().slice(0, 10), createdBy: String(actor._id) };
  const report = [];
  for (const definition of definitions) {
    const extension = definition.filename.split(".").at(-1);
    await inspectUploadedTemplate(definition.bytes, extension);
    await writeFile(path.join(output, definition.filename), definition.bytes);
    const template = { ...scope, category: definition.category, name: definition.name, originalFilename: definition.filename, extension, bytes: definition.bytes.length, data: new Binary(definition.bytes), createdAt: now, uploadedBy: String(actor._id) };
    let rendered;
    if (definition.category === "contract") {
      assert.equal(contractTemplateMode(template), "docx");
      rendered = (await renderContractFile({}, template, contract, () => { throw new Error("Mẫu hợp đồng test không cần gọi AI."); })).bytes;
    } else if (extension === "docx") rendered = await renderTemplate(template, quote);
    else rendered = await renderCustomerXlsxTemplate(template, quote, {
      cells: [{ key: "quoteNumber", sheet: "Bao gia", cell: "B2" }, { key: "createdAt", sheet: "Bao gia", cell: "E2" }, { key: "customerName", sheet: "Bao gia", cell: "B3" }, { key: "customerEmail", sheet: "Bao gia", cell: "B4" }, { key: "customerPhone", sheet: "Bao gia", cell: "E4" }],
      lineRows: lines.map((_, index) => ({ sheet: "Bao gia", row: index + 7, fields: ["index", "sku", "name", "details", "unit", "unitPrice"].map((key, column) => ({ key, cell: `${String.fromCharCode(65 + column)}${index + 7}` })) })),
    });
    const renderedZip = new PizZip(rendered);
    const renderedText = extension === "docx" ? renderedZip.file("word/document.xml").asText() : XLSX.utils.sheet_to_csv(XLSX.read(rendered, { type: "buffer" }).Sheets["Bao gia"]);
    assert.ok(renderedText.includes("Camera IP 4MP Demo") && renderedText.includes("Bộ phát Wi-Fi Demo"), "Chưa điền đủ các dòng hàng.");
    assert.ok(renderedText.includes("Công ty Khách hàng Demo"), "Chưa điền tên khách.");
    assert.ok(!/\{(?:#?lines|customerName|contractNumber|quoteNumber|totalFormatted)\}/.test(renderedText), "Còn trường dữ liệu chưa điền.");
    await writeFile(path.join(output, `xem-thu-${definition.filename}`), rendered);
    let id = null;
    if (shouldWrite) {
      const result = await db.collection("quotation_quoteTemplates").findOneAndUpdate({ ...scope, localTestSeedKey: definition.key }, { $setOnInsert: { ...template, localTestSeedKey: definition.key, localTestFileSha256: createHash("sha256").update(definition.bytes).digest("hex") } }, { upsert: true, returnDocument: "after" });
      assert.ok(!result.deletedAt, "Mẫu test này đã được xóa trước đó. Hãy dùng khóa seed phiên bản mới.");
      assert.equal(Buffer.compare(Buffer.from(result.data.buffer), definition.bytes), 0, "Mẫu đã tồn tại nhưng khác nội dung; không ghi đè.");
      id = String(result._id);
      if (definition.key === "quote-word-v1") {
        const active = await db.collection("quotation_quoteTemplates").findOne({ ...scope, category: "quote", deletedAt: { $exists: false }, _id: { $ne: result._id } });
        if (!active) await db.collection("quotation_settings").updateOne({ companyCode, branchId, quoteTemplateId: { $exists: false } }, { $set: { quoteTemplateId: id, updatedAt: now } });
      }
    }
    report.push({ name: definition.name, category: definition.category, file: path.join(output, definition.filename), id, verified: true });
  }
  await writeFile(path.join(output, "HUONG-DAN.md"), `# Bộ mẫu Báo giá local\n\nDoanh nghiệp: AKM. Chi nhánh: Trụ sở chính (MAIN).\n\n- Chọn các mẫu có tiền tố [TEST LOCAL] trong Báo giá > Mẫu tài liệu.\n- File mau-* là mẫu gốc có trường dữ liệu để thử tải lên.\n- File xem-thu-* đã điền dữ liệu Demo, chỉ lưu trên máy, không tạo chứng từ trong DB.\n- Mẫu báo giá dùng danh sách sản phẩm và đơn giá. Số lượng, thuế và tổng tiền dùng ở bước dự toán/hợp đồng.\n- Các file hợp đồng chỉ phục vụ kiểm thử, không dùng ký kết.\n`);
  console.log(JSON.stringify({ database: "igen-erp (127.0.0.1)", companyCode, branch: branch.name, written: shouldWrite, templates: report }, null, 2));
} finally { await client.close(); }
