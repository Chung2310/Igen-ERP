import { documentInfoKeys as documentKeys } from "../../src/shared/quotation-document-info";
import type { AssistantDataShape, AssistantField } from "../../src/shared/assistant-workflow";
import type { AssistantOperation } from "./catalog";
import { quotationRoutePermissions } from "../modules/quotation/permissions";

const text = (key: string, label: string, required = false, max = 250): AssistantField => ({ key, label, type: "text", source: "body", apiKey: key, required, systemRequired: required, max });
const number = (key: string, label: string, required = false, max = 1e12): AssistantField => ({ ...text(key, label, required), type: "number", min: 0, max });
const date = (key: string, label: string, required = false): AssistantField => ({ ...text(key, label, required), type: "date" });
const bool = (key: string, label: string): AssistantField => ({ ...text(key, label), type: "boolean" });
const ref = (key: string, label: string, entity: string, required = true, context?: Record<string, string | boolean>): AssistantField => ({ ...text(key, label, required), type: "reference", reference: `quotation.${entity}.list`, ...(context ? { referenceContext: context } : {}) });
const target = (entity: string, label: string) => ({ ...ref("path_id", label, entity), source: "path" as const, apiKey: "id" });
const query = (f: AssistantField): AssistantField => ({ ...f, source: "query" });
const options = (key: string, label: string, values: string[], required = false): AssistantField => ({ ...text(key, label, required), options: values });
const json = (key: string, label: string, structure: AssistantDataShape, required = false): AssistantField => ({ ...text(key, label, required), type: "json", structure, max: undefined });
const object = (keys?: Record<string, AssistantDataShape>): AssistantDataShape => ({ type: "object", ...(keys ? { keys } : { open: true }) });
const rows = (keys: Record<string, AssistantDataShape>, minItems = 1): AssistantDataShape => ({ type: "array", minItems, maxItems: 100, items: object(keys) });
const string = (label: string, required = false, max = 250): AssistantDataShape => ({ type: "string", label, required, max });
const quantity: AssistantDataShape = { type: "number", label: "Số lượng", required: true, min: 0, exclusiveMin: true, max: 1e6 };
const product = { ...string("Tên hoặc SKU sản phẩm", true), reference: "quotation.catalog.list" };
const items = (required = true) => json("items", "Sản phẩm và số lượng", rows({ catalogItemId: product, quantity, unit: string("Đơn vị tính") }), required);
const optional = (fields: AssistantField[]) => fields.map(f => ({ ...f, required: false, systemRequired: false }));
const contact = [text("customerName", "Tên khách hàng", true), { ...text("customerEmail", "Email khách hàng"), type: "email" as const }, text("customerPhone", "Số điện thoại khách hàng", false, 50)];
const quoteFields = ["quoteNumber", "kind", "customerName", "customerEmail", "customerPhone", "status", "subtotal", "taxRate", "taxAmount", "shippingFee", "total", "currency", "validityDays", "completionDate", "createdAt"];
const quoteDetailFields = [...quoteFields, "informationNeeded", "additionalInformation", "rejectionReason", "lines"];
const catalogFields = [text("sku", "Mã hàng", true, 100), text("name", "Tên sản phẩm", true), text("unit", "Đơn vị tính", true, 50), number("price", "Đơn giá", true), { ...text("currency", "Tiền tệ"), defaultValue: "VND", pattern: "^[A-Z]{3}$" }, text("description", "Mô tả", false, 2000), json("attributes", "Thuộc tính sản phẩm", object()), date("effectiveFrom", "Hiệu lực từ"), date("effectiveTo", "Hiệu lực đến"), bool("active", "Đang áp dụng")];
const catalogOutputs = ["sku", "name", "description", "unit", "price", "currency", "active", "effectiveFrom", "effectiveTo", "attributes"];
const contractFields = [ref("quoteId", "Dự toán đã duyệt", "quote", true, { kind: "estimate", status: "approved" }), ref("templateId", "Mẫu hợp đồng", "template", false, { category: "contract" }), ...contact,
  ...Object.entries({ customerAddress: "Địa chỉ khách hàng", customerRepresentative: "Đại diện khách hàng", companyName: "Tên bên bán", companyAddress: "Địa chỉ bên bán", companyRepresentative: "Đại diện bên bán", scope: "Phạm vi công việc", projectName: "Tên công trình", projectAddress: "Địa chỉ công trình", deliverables: "Hồ sơ bàn giao", paymentTerms: "Điều khoản thanh toán", deliveryTerms: "Tiến độ bàn giao", signingPlace: "Địa điểm ký" }).map(([key, label]) => text(key, label, true, ["scope", "deliverables", "paymentTerms", "deliveryTerms"].includes(key) ? 4000 : 250)),
  text("customerTaxId", "Mã số thuế khách hàng"), text("companyTaxId", "Mã số thuế bên bán"), text("companyPhone", "Điện thoại bên bán"), { ...text("companyEmail", "Email bên bán"), type: "email" as const }, date("signedDate", "Ngày ký", true), { ...number("depositAmount", "Tiền đặt cọc", true), defaultValue: 0 }, text("bankDetails", "Thông tin thanh toán", false, 1000), text("otherTerms", "Điều khoản bổ sung", false, 10000)]
  .map(field => {
    if (field.key === "quoteId" || !(field.required || field.systemRequired)) return field;
    if (["companyName", "companyAddress", "companyRepresentative", "depositAmount"].includes(field.key)) return { ...field, required: false, systemRequired: false };
    return { ...field, required: false, systemRequired: false, requiredWhen: { field: "quoteId", present: true } };
  });
const documentFields = optional(contractFields.filter(field => documentKeys.some(key => key === field.key))).map(({ requiredWhen, ...field }) => field);
const editableContract = new Set([...documentKeys, "scope", "paymentTerms", "deliveryTerms", "projectName", "projectAddress", "deliverables", "signingPlace", "bankDetails", "otherTerms", "signedDate", "depositAmount"]);
const contractOutputs = ["contractNumber", "quoteNumber", "customerName", "customerEmail", "customerPhone", "customerAddress", "customerTaxId", "customerRepresentative", "companyName", "companyAddress", "companyTaxId", "companyPhone", "companyEmail", "companyRepresentative", "status", "projectName", "projectAddress", "scope", "paymentTerms", "deliveryTerms", "deliverables", "depositAmount", "bankDetails", "otherTerms", "signingPlace", "signedDate", "total", "currency"];
const acceptanceAmountFields = [number("settlementAmount", "Giá trị quyết toán", false), number("amountPaid", "Số tiền đã thanh toán", false)];
const acceptanceFields = [ref("contractId", "Hợp đồng đã ký", "contract", true, { status: "signed" }), ref("templateId", "Mẫu nghiệm thu", "template", false, { category: "acceptance" }), date("acceptedDate", "Ngày nghiệm thu", true), text("location", "Địa điểm nghiệm thu", true), text("result", "Kết quả nghiệm thu", true, 2000), text("notes", "Ghi chú nghiệm thu", false, 4000),
  ...["startTime", "endTime"].map(key => ({ ...text(key, key === "startTime" ? "Giờ bắt đầu" : "Giờ kết thúc", true), pattern: "^([01]\\d|2[0-3]):[0-5]\\d$" })), text("handoverDetails", "Hồ sơ bàn giao thực tế", true, 4000), text("qualityAssessment", "Đánh giá chất lượng", true, 2000), { ...number("paymentDueDays", "Hạn thanh toán (ngày)", false, 3650), integer: true },
  json("lines", "Khối lượng nghiệm thu theo thứ tự dòng hợp đồng (từ 0)", rows({ lineIndex: { type: "number", label: "Vị trí dòng", required: true, min: 0, integer: true }, acceptedQuantity: { type: "number", label: "Khối lượng nghiệm thu", required: true, min: 0, max: 1e6 }, acceptedDetails: string("Thông tin nghiệm thu sản phẩm", false, 1000) }), true)];
const acceptanceOutputs = [...documentKeys, "acceptanceNumber", "contractNumber", "status", "acceptedDate", "startTime", "endTime", "location", "result", "notes", "handoverDetails", "qualityAssessment", "settlementAmount", "amountPaid", "paymentDueDays", "lines"];
export const QUOTATION_OPERATIONS: AssistantOperation[] = [];
function add(id: string, title: string, path: string, method: AssistantOperation["method"], fields: AssistantField[] = [], resultFields: string[] = quoteFields, readOnly = method === "GET") {
  const permissions = quotationRoutePermissions(method, path);
  QUOTATION_OPERATIONS.push({ id: `quotation.${id}`, title, description: `${title} trong phân hệ Báo giá, theo doanh nghiệp và chi nhánh được cấp quyền. ${readOnly ? "Chỉ tra cứu dữ liệu." : "Kiểm tra hồ sơ và xác nhận trước khi thực hiện."}`, module: "quotation", permissions, permissionGroups: permissions.map(p => p.endsWith(":read") ? [p, p.replace(/:read$/, ":manage")] : [p]), method, path: `/quotation${path}`, adapter: "quotation", rawResponse: true, readOnly, confirmation: !readOnly, fields: [query({ ...ref("targetBranch", "Chi nhánh Báo giá", "", true), reference: "branch.list", apiKey: "branchId" }), ...fields], resultFields, link: "/bao-gia" });
}
add("overview", "Xem tổng quan Báo giá", "/overview", "GET", [query(date("from", "Từ ngày")), query(date("to", "Đến ngày"))], ["from", "to", "quotes", "contracts", "acceptances"]);
add("usage", "Xem hạn mức sử dụng Báo giá", "/usage", "GET", [], ["quotes", "templates", "ai"]);
add("settings.list", "Xem thông tin bên bán trong Báo giá", "/settings", "GET", [], ["name", "taxId", "address", "phone", "businessEmail", "representativeName"]);
add("settings.update", "Cập nhật thông tin bên bán trong Báo giá", "/settings", "PUT", Object.entries({ name: "Tên bên bán", taxId: "Mã số thuế", address: "Địa chỉ", phone: "Điện thoại", businessEmail: "Email kinh doanh", representativeName: "Người đại diện" }).map(([k, l]) => text(k, l, false, k === "address" ? 500 : 250)), ["name", "taxId", "address", "phone", "businessEmail", "representativeName"]);
add("catalog.list", "Tra cứu sản phẩm trong bảng giá Báo giá", "/catalog", "GET", [query(text("q", "Tên hoặc SKU sản phẩm", false, 100)), query(options("status", "Trạng thái sản phẩm", ["all", "active", "inactive", "deleted", "upcoming", "expired"])), query({ ...number("page", "Trang", false, 100000), min: 1, integer: true })], catalogOutputs);
add("catalog.create", "Thêm sản phẩm vào bảng giá Báo giá", "/catalog", "POST", catalogFields, catalogOutputs);
add("catalog.update", "Cập nhật sản phẩm trong bảng giá Báo giá", "/catalog/:id", "PATCH", [target("catalog", "Sản phẩm cần sửa"), ...optional(catalogFields).map(({ defaultValue: _default, ...f }) => f)], catalogOutputs);
add("catalog.duplicate", "Nhân bản sản phẩm trong bảng giá Báo giá", "/catalog/:id/duplicate", "POST", [target("catalog", "Sản phẩm nguồn"), text("sku", "Mã hàng mới", true, 100), ...optional(catalogFields.filter(f => f.key !== "sku")).map(({ defaultValue: _default, ...f }) => f)], catalogOutputs);
add("catalog.delete", "Xóa sản phẩm trong bảng giá Báo giá", "/catalog/:id", "DELETE", [target("catalog", "Sản phẩm cần xóa")], catalogOutputs);
add("catalog.restore", "Khôi phục sản phẩm đã xóa trong bảng giá Báo giá", "/catalog/:id/restore", "POST", [target("catalog", "Sản phẩm cần khôi phục")], catalogOutputs);
add("catalog.bulk", "Cập nhật hàng loạt sản phẩm trong bảng giá Báo giá", "/catalog/bulk", "POST", [options("action", "Thao tác", ["activate", "deactivate", "delete", "restore", "price"], true), json("selection", "Danh sách tên hoặc SKU sản phẩm", { type: "array", minItems: 1, maxItems: 100, items: { type: "string", label: "Tên hoặc SKU sản phẩm", reference: "quotation.catalog.list" } }, true), json("adjustment", "Mức thay đổi giá", object({ mode: { type: "string", label: "Cách điều chỉnh", required: true, options: ["amount", "percent"] }, value: { type: "number", label: "Mức tăng hoặc giảm", required: true, min: -1e12, max: 1e12 } }))], catalogOutputs);
const importRows = json("rows", "Dữ liệu bảng giá từ Excel/CSV", rows({ sku: string("Mã hàng", true, 100), name: string("Tên sản phẩm", true), unit: string("Đơn vị tính", true, 50), price: { type: "number", label: "Đơn giá", required: true, min: 0, max: 1e12 }, currency: string("Tiền tệ", false, 3), description: string("Mô tả", false, 2000), effectiveFrom: { type: "date", label: "Hiệu lực từ" }, effectiveTo: { type: "date", label: "Hiệu lực đến" } }), true);
add("catalog.import-preview", "Kiểm tra bảng giá Excel/CSV trước khi nhập", "/catalog/import/preview", "POST", [importRows], ["validCount", "invalidCount", "errors"], true);
add("catalog.import", "Nhập bảng giá Excel/CSV đã kiểm tra", "/catalog/import/confirm", "POST", [importRows], ["imported", "inserted", "updated"]);
add("price-list.list", "Tra cứu các tệp bảng giá đã nhập", "/price-list", "GET", [], ["originalFilename", "bytes", "createdAt", "updatedAt"]);
add("template.list", "Tra cứu mẫu báo giá, dự toán, hợp đồng, nghiệm thu", "/quote-templates", "GET", [query(options("category", "Loại mẫu", ["quote", "estimate", "contract", "acceptance", "settlement"]))], ["name", "originalFilename", "category", "extension", "bytes", "createdAt"]);
add("template.update", "Chuyển loại mẫu tài liệu Báo giá", "/quote-template/:id/category", "PATCH", [target("template", "Mẫu cần đổi loại"), options("category", "Loại mẫu mới", ["quote", "estimate", "contract", "acceptance", "settlement"], true)], ["name", "originalFilename", "category"]);
add("template.delete", "Xóa mẫu tài liệu Báo giá", "/quote-template/:id", "DELETE", [target("template", "Mẫu cần xóa")], ["deleted"]);
add("template.download", "Tải mẫu tài liệu Báo giá", "/quote-template/:id/file", "GET", [target("template", "Mẫu cần tải")], ["filename"]);
add("request.list", "Tra cứu yêu cầu lập dự toán", "/quote-requests", "GET", [], ["customerName", "customerEmail", "customerPhone", "requestText", "status", "missingFields", "createdAt"]);
add("request.create", "Tạo yêu cầu lập dự toán", "/quote-requests", "POST", [...optional(contact), ref("templateId", "Mẫu dự toán", "template", true, { category: "estimate" }), ref("priceListId", "Tệp bảng giá", "price-list", false), text("requestText", "Nội dung yêu cầu", true, 10000)], ["customerName", "requestText", "status", "createdAt"]);
add("request.analyze", "Phân tích yêu cầu lập dự toán bằng AI", "/quote-requests/:id/analyze", "POST", [target("request", "Yêu cầu cần phân tích")], ["status", "missingFields", "items", "suggestedProducts"]);
add("customer-quote.suggest", "Đề xuất sản phẩm cho báo giá khách hàng", "/customer-quotes/suggest", "POST", [text("prompt", "Yêu cầu báo giá khách hàng", true, 3000)], ["items", "missingProducts", "questions"], false);
add("quote.list", "Tra cứu báo giá và dự toán", "/quotes", "GET", [query(options("kind", "Loại hồ sơ", ["customer", "estimate"])), query(options("status", "Trạng thái", ["draft", "needs_info", "pending_review", "approved", "rejected"])), query(text("search", "Mã báo giá hoặc tên khách hàng", false, 100)), query({ ...number("page", "Trang", false, 100000), min: 1, integer: true })]);
QUOTATION_OPERATIONS.at(-1)!.fields.push(
  { ...query(date("from", "Ngày lập từ")), requiredWhen: { field: "to", present: true } },
  { ...query(date("to", "Ngày lập đến")), requiredWhen: { field: "from", present: true } },
);
QUOTATION_OPERATIONS.at(-1)!.description += " Lọc ngày lập bằng from/to theo ngày Việt Nam, bao gồm cả ngày cuối. Khi hỏi theo tháng phải có đủ khoảng ngày của tháng, không được bỏ kỳ. Danh sách có phân trang, không dùng một trang để kết luận tổng số hoặc tổng tiền toàn bộ.";
for (const [id, path, kind, label] of [
  ["customer-quote.clone", "/customer-quotes/:id/clone", "customer", "báo giá khách hàng"],
  ["estimate.clone", "/quotes/:id/clone", "estimate", "dự toán"],
] as const) {
  add(id, "Nhân bản " + label + " cho khách hàng mới", path, "POST", [
    { ...target("quote", "Mã hoặc tên khách của " + label + " gốc"), referenceContext: { kind, clonePreview: true } },
    ref("templateId", "Mẫu thay thế", "template", false, { category: kind === "customer" ? "quote" : "estimate" }),
    bool("latestForCustomer", "Dùng chứng từ gần nhất của khách gốc"),
    json("keepProducts", "Chỉ giữ sản phẩm", rows({ product: string("Tên, mã hoặc dòng gốc", true) })),
    json("productEdits", "Chỉnh sản phẩm trên bản sao", rows({
      product: string("Tên, mã hoặc dòng gốc", true),
      ...(kind === "estimate" ? { quantity: { ...quantity, required: false },
        quantityDelta: { type: "number" as const, label: "Tăng giảm số lượng", min: -1e6, max: 1e6 } } : {}),
      unitPrice: { type: "number", label: "Đơn giá mới", min: 0, max: 1e12 },
      discountPercent: { type: "number", label: "Giảm giá riêng (%)", min: 0, max: 100 },
      note: string("Ghi chú mới", false, 500),
    })),
    json("removeProducts", "Sản phẩm bỏ khỏi bản sao", rows({ product: string("Tên, mã hoặc dòng gốc", true) })),
    { ...number("discountPercent", "Giảm đơn giá (%)", false, 100) },
    ...(kind === "estimate" ? [number("quantityMultiplier", "Hệ số nhân số lượng", false, 1e6),
      number("shippingFee", "Phí vận chuyển mới"), bool("keepShippingFee", "Giữ phí vận chuyển cũ")] : []),
    bool("useCurrentPrices", "Dùng đơn giá hiện hành cho sản phẩm khớp bảng giá"),
    bool("copyNotes", "Sao chép ghi chú sản phẩm của khách cũ"),
    ...contact.map(field => ({ ...field, label: field.label + " mới" })),
  ]);
  QUOTATION_OPERATIONS.at(-1)!.completionUpdateId = "quotation.quote.update";
}
add("quote.detail", "Xem chi tiết báo giá hoặc dự toán", "/quotes/:id", "GET", [target("quote", "Báo giá hoặc dự toán")], quoteDetailFields);
add("customer-quote.create", "Lập báo giá khách hàng từ bảng giá", "/customer-quotes", "POST", [...contact, ref("templateId", "Mẫu báo giá khách hàng", "template", true, { category: "quote" }), { ...json("items", "Sản phẩm khách hàng cần báo giá", rows({ catalogItemId: { ...product, required: false }, externalName: string("Sản phẩm chưa có trong bảng giá", false, 120), unitPrice: { type: "number", label: "Đơn giá riêng cho báo giá", min: 0, max: 1e12 }, unit: string("Đơn vị tính"), quantity: { ...quantity, required: false }, note: string("Ghi chú", false, 500) }), true), alternativeField: "sourceRequirements" }, { ...text("sourceRequirements", "Yêu cầu khách hàng (để AI gợi ý sản phẩm)", false, 10000), alternativeField: "items" }]);
QUOTATION_OPERATIONS.at(-1)!.completionUpdateId = "quotation.quote.update";
add("estimate.direct", "Tạo dự toán độc lập từ sản phẩm, gợi ý AI hoặc tệp", "/quotes/direct", "POST", [...contact, ref("templateId", "Mẫu dự toán", "template", true, { category: "estimate" }), { ...json("items", "Sản phẩm dự toán", rows({
  catalogItemId: { ...product, required: false }, externalName: string("Tên hàng ngoài bảng giá", false, 120),
  unitPrice: { type: "number", label: "Đơn giá riêng cho dự toán", min: 0, max: 1e12 },
  unit: string("Đơn vị tính", false, 50), quantity: { ...quantity, required: false }, note: string("Ghi chú", false, 500) }), true), alternativeField: "sourceRequirements" }, { ...text("sourceRequirements", "Yêu cầu khách hàng (để AI gợi ý sản phẩm)", false, 10000), alternativeField: "items" }]);
QUOTATION_OPERATIONS.at(-1)!.completionUpdateId = "quotation.quote.update";
add("estimate.create", "Lập dự toán từ yêu cầu đã phân tích", "/quotes", "POST", [ref("requestId", "Yêu cầu đã phân tích", "request"), items(), ...optional(contact), bool("informationConfirmed", "Xác nhận thông tin yêu cầu")]);
QUOTATION_OPERATIONS.at(-1)!.completionUpdateId = "quotation.quote.update";
add("estimate.from-customer", "Lập dự toán từ báo giá khách hàng", "/quotes/from-customer", "POST", [ref("sourceQuoteId", "Báo giá khách hàng nguồn", "quote", true, { kind: "customer" }), { ...ref("templateId", "Mẫu dự toán", "template", false, { category: "estimate" }), requiredWhen: { field: "sourceQuoteId", present: true } }, { ...text("sourceRequirements", "Yêu cầu cụ thể để tính dự toán", false, 10000), requiredWhen: { field: "sourceQuoteId", present: true } }]);
const productChanges = [
  json("additions", "Thêm từ bảng giá", rows({ catalogItemId: product, unit: string("Đơn vị tính"), quantity: { ...quantity, required: false }, note: string("Ghi chú", false, 500) })),
  json("productEdits", "Sửa sản phẩm trên chứng từ", rows({
    product: string("Tên hiện tại, mã hàng hoặc dòng số mấy", true), name: string("Tên mới"), unit: string("Đơn vị tính", false, 50),
    description: string("Quy cách", false, 2000), note: string("Ghi chú", false, 500),
    quantity: { ...quantity, required: false }, unitPrice: { type: "number", label: "Đơn giá", min: 0, max: 1e12 },
  })),
  json("removeProducts", "Các dòng cần xóa khỏi dự toán", rows({ product: string("Tên, mã hàng hoặc dòng số mấy", true) })),
  text("removeProduct", "Xóa sản phẩm khỏi dự toán (tên, mã hàng hoặc dòng số mấy)"),
];
const quoteUpdates = [...optional(contact), ...productChanges, items(false), json("supplementalProducts", "Sản phẩm bổ sung và đơn giá", rows({ name: string("Tên sản phẩm", true), unit: string("Đơn vị tính", true, 50), quantity, unitPrice: { type: "number", label: "Đơn giá", required: true, min: 0, max: 1e12 }, description: string("Mô tả", false, 2000), informationField: string("Mục thông tin còn thiếu", false, 2000) })), json("additionalInformation", "Thông tin bổ sung cho các mục còn thiếu", object()), number("taxRate", "Thuế suất VAT (tỷ lệ từ 0 đến 1)", false, 1), bool("taxRateConfirmed", "Xác nhận thuế suất"), number("shippingFee", "Phí vận chuyển"), bool("shippingFeeConfirmed", "Xác nhận phí vận chuyển"), bool("informationConfirmed", "Xác nhận thông tin"), number("validityDays", "Hiệu lực báo giá (ngày)", false, 3650), date("completionDate", "Hạn hoàn thành")];
add("quote.update", "Cập nhật hoặc bổ sung báo giá, dự toán", "/quotes/:id", "PATCH", [target("quote", "Báo giá hoặc dự toán cần sửa"), ...quoteUpdates], quoteDetailFields);
add("quote.return-to-draft", "Chuyển báo giá hoặc dự toán đã duyệt về nháp", "/quotes/:id/return-to-draft", "POST", [{ ...target("quote", "Báo giá hoặc dự toán đã duyệt"), referenceContext: { status: "approved" } }]);
for (const [action, title] of [["submit-review", "Gửi duyệt"], ["approve", "Duyệt"], ["reject", "Trả lại"], ["recalculate", "Tính lại bằng AI"], ["export/retry", "Thử tạo lại file"]]) add(`quote.${action.replace("/", "-")}`, `${title} báo giá hoặc dự toán`, `/quotes/:id/${action}`, "POST", [target("quote", "Báo giá hoặc dự toán"), ...(action === "reject" ? [text("reason", "Lý do trả lại", true, 1000)] : [])], action === "export/retry" ? ["status", "filename", "error"] : quoteFields);
add("quote.delete", "Xóa báo giá hoặc dự toán", "/quotes/:id", "DELETE", [target("quote", "Báo giá hoặc dự toán cần xóa")], ["deleted"]);
add("budget.list", "Tra cứu phương án dự toán theo ngân sách", "/budget-plans", "GET", [], ["description", "budget", "area", "floors", "total", "questions", "assumptions", "missingProducts", "createdAt"]);
add("budget.create", "Đề xuất phương án dự toán theo ngân sách", "/budget-plans/suggest", "POST", [text("description", "Mô tả công trình và yêu cầu", true, 3000), { ...number("budget", "Ngân sách", true), exclusiveMin: true }, { ...number("area", "Diện tích", false, 1e6), exclusiveMin: true }, { ...number("floors", "Số tầng", false, 200), exclusiveMin: true, integer: true }], ["description", "budget", "total", "questions", "assumptions", "missingProducts"]);
for (const [action, title, fields] of [
  ["quantity", "Xác nhận số lượng sản phẩm trong phương án ngân sách", [ref("catalogItemId", "Sản phẩm", "catalog"), { ...number("quantity", "Số lượng", true, 1e6), exclusiveMin: true }]],
  ["answer", "Trả lời câu hỏi của phương án ngân sách", [text("question", "Câu hỏi cần bổ sung", true, 500), text("answer", "Nội dung trả lời", true, 500)]],
  ["assumption", "Xác nhận hoặc sửa giả định của phương án ngân sách", [{ ...number("index", "Vị trí giả định (từ 0)", true, 99), integer: true }, text("text", "Nội dung giả định", true)]],
  ["missing", "Bổ sung hạng mục còn thiếu vào phương án ngân sách", [text("name", "Tên hạng mục còn thiếu", true), ref("catalogItemId", "Sản phẩm thay thế trong bảng giá", "catalog"), number("quantity", "Số lượng", false, 1e6)]],
  ["recalculate", "Tính lại phương án dự toán theo ngân sách", []],
] as Array<[string, string, AssistantField[]]>) {
  add(`budget.${action}`, title, "/budget-plans/:id", "PATCH", [target("budget", "Phương án ngân sách"), ...fields], ["description", "budget", "total", "questions", "assumptions", "missingProducts"]);
  QUOTATION_OPERATIONS.at(-1)!.fixedBodyValues = { action };
  if (["answer", "recalculate"].includes(action)) QUOTATION_OPERATIONS.at(-1)!.permissionGroups!.push(["quotation-ai:manage"]);
}
add("contract.list", "Tra cứu hợp đồng trong Báo giá", "/contracts", "GET", [], contractOutputs);
add("contract.detail", "Xem chi tiết hợp đồng Báo giá", "/contracts/:id", "GET", [target("contract", "Hợp đồng")], [...contractOutputs, "lines"]);
add("contract.create", "Tạo hợp đồng từ dự toán đã duyệt", "/contracts", "POST", contractFields, contractOutputs);
add("contract.update", "Cập nhật hợp đồng Báo giá đang nháp", "/contracts/:id", "PATCH", [target("contract", "Hợp đồng cần sửa"), ...optional(contractFields.filter(f => editableContract.has(f.key))).map(({ defaultValue: _default, requiredWhen: _when, ...field }) => field)], contractOutputs);
add("contract.sign", "Xác nhận đã ký hợp đồng Báo giá", "/contracts/:id/sign", "POST", [target("contract", "Hợp đồng cần xác nhận đã ký"), date("signedDate", "Ngày ký thực tế", true)], contractOutputs);
add("acceptance.list", "Tra cứu biên bản nghiệm thu", "/acceptance-records", "GET", [], acceptanceOutputs);
add("acceptance.detail", "Xem chi tiết biên bản nghiệm thu", "/acceptance-records/:id", "GET", [target("acceptance", "Biên bản nghiệm thu")], acceptanceOutputs);
add("acceptance.create", "Lập biên bản nghiệm thu từ hợp đồng đã ký", "/acceptance-records", "POST", acceptanceFields, acceptanceOutputs);
add("acceptance.update", "Cập nhật biên bản nghiệm thu đang nháp", "/acceptance-records/:id", "PATCH", [target("acceptance", "Biên bản nghiệm thu cần sửa"), ...optional(acceptanceFields.filter(f => !["contractId", "templateId"].includes(f.key))), ...acceptanceAmountFields, ...documentFields], acceptanceOutputs);
add("acceptance.complete", "Hoàn tất biên bản nghiệm thu", "/acceptance-records/:id/complete", "POST", [target("acceptance", "Biên bản nghiệm thu")], acceptanceOutputs);
for (const [id, title, path, entity] of [
  ["quote.export", "Xuất file báo giá hoặc dự toán theo mẫu", "/quotes/:id/export", "quote"], ["quote.pdf", "Xuất PDF báo giá đã duyệt", "/quotes/:id/pdf", "quote"],
  ["budget.export", "Xuất file phương án ngân sách", "/budget-plans/:id/export", "budget"], ["contract.export", "Xuất file hợp đồng", "/contracts/:id/file", "contract"],
  ["acceptance.export", "Xuất file biên bản nghiệm thu", "/acceptance-records/:id/file", "acceptance"], ["acceptance.settlement", "Xuất file quyết toán nghiệm thu", "/acceptance-records/:id/settlement/file", "acceptance"],
] as const) {
  add(id, title, path, "GET", [target(entity, "Chứng từ cần xuất"), ...(id !== "quote.pdf" ? [query(ref("templateId", "Mẫu xuất file", "template", false, { category: entity === "quote" ? "estimate" : entity === "budget" ? "quote" : entity === "acceptance" ? id.endsWith("settlement") ? "settlement" : "acceptance" : "contract" }))] : []), ...(id === "quote.export" ? [query(bool("draft", "Xuất bản nháp")), query(bool("excel", "Xuất định dạng Excel"))] : [])], ["status", "filename", "error"], false);
  if (id !== "quote.pdf") { QUOTATION_OPERATIONS.at(-1)!.permissions.push("quotation-ai:manage"); QUOTATION_OPERATIONS.at(-1)!.permissionGroups!.push(["quotation-ai:manage"]); }
}
add("file.list", "Tra cứu file đã tạo trong Báo giá", "/files", "GET", [], ["originalFilename", "mimeType", "bytes", "kind", "createdAt"]);
add("file.download", "Tải file đã tạo trong Báo giá", "/files/:id/download", "GET", [target("file", "Tên file cần tải")], ["filename"]);
add("export.latest", "Xem tiến độ và file xuất mới nhất của chứng từ", "/generated-export-files/latest", "GET", [query(options("kind", "Loại chứng từ", ["customer_quote", "estimate", "estimate_draft", "budget", "contract", "acceptance", "settlement"], true)), query(text("sourceId", "Mã hoặc tên chứng từ nguồn", true))], ["status", "filename", "createdAt", "error"]);

export const quotationWorkflowInstructions = "Khi người dùng yêu cầu nhân bản, clone, copy hoặc sao chép báo giá hay dự toán cho khách khác, chọn quotation.customer-quote.clone hoặc quotation.estimate.clone theo loại chứng từ gốc. path_id là mã chứng từ hoặc tên khách cũ. customerName, customerEmail và customerPhone chỉ lấy từ thông tin khách mới được nêu rõ. Các ý bỏ dòng, đổi số lượng, giá, phí đi cùng nhân bản đều áp dụng trên bản sao trong một thao tác clone. Chỉ lấy một số sản phẩm dùng keepProducts=[{product: 'dòng 1'}, {product: 'dòng cuối'}]. Sửa riêng dùng productEdits, gộp mỗi dòng gốc thành một mục có product (tên, mã hoặc dòng), unitPrice, discountPercent, note theo yêu cầu. Chỉ dự toán dùng quantity cho số lượng mới hoặc quantityDelta cho mức tăng giảm có dấu. Giảm giá riêng không đặt discountPercent toàn chứng từ. Bỏ dòng dùng removeProducts=[{product: 'dòng 3'}] theo thứ tự gốc, gấp đôi dùng quantityMultiplier=2, giảm 5% dùng discountPercent=5, miễn vận chuyển dùng shippingFee=0. Giữ phí cũ dùng keepShippingFee=true. Chỉ dùng latestForCustomer=true khi yêu cầu chứng từ gần nhất của khách gốc. Nếu có nhiều khách nhận, lập riêng một yêu cầu clone cho từng khách cùng chứng từ nguồn trong remainingRequests, không ghép tên khách. Chỉ đặt useCurrentPrices khi khách yêu cầu cập nhật giá và copyNotes khi khách yêu cầu giữ ghi chú. Không sửa chứng từ gốc. Dùng chi nhánh được gán; quản trị viên chưa gắn chi nhánh phải chọn theo tên. Phân hệ Báo giá gồm báo giá khách hàng, dự toán, phương án ngân sách, bảng giá, mẫu tài liệu, hợp đồng và nghiệm thu; không nhầm với báo giá sửa chữa hoặc báo giá POS. Tra hồ sơ bằng mã hiển thị, tên khách hàng hoặc tên tệp, không hỏi mã nội bộ. Tạo báo giá khách hàng có 2 cách: chọn sản phẩm từ bảng giá (items) hoặc nhập mô tả nhu cầu vào sourceRequirements để AI gợi ý sản phẩm; dự toán là hồ sơ tính khối lượng, giá và thuế. Không tự đoán sản phẩm, số lượng, thuế, ngày ký, khối lượng nghiệm thu hoặc trạng thái đã ký/hoàn tất. VAT 10% được điền taxRate=0.1. Cập nhật chỉ sửa trường người dùng yêu cầu, giữ nguyên phần khác. Khi bổ sung thông tin vừa tạo, cập nhật đúng hồ sơ đó. Nhập Excel/CSV trong chat hỗ trợ tối đa 100 dòng, kiểm tra trước rồi xác nhận nhập; không đưa URL hoặc dữ liệu nhị phân vào workflow. Mẫu Word/PDF/Excel mới và tệp yêu cầu gốc được tải ở màn hình Báo giá; chat có thể dùng mẫu đã lưu. Sau khi tạo báo giá khách hàng, dự toán, phương án ngân sách, hợp đồng hoặc biên bản nghiệm thu, tạo file tương ứng và đính kèm vào tin nhắn khi file đã sẵn sàng; nếu tạo file lỗi hoặc chưa hoàn tất, nói đúng trạng thái và giữ hồ sơ đã lưu. Yêu cầu xuất file riêng cần xác nhận vì có thể dùng AI; trạng thái xếp hàng chưa phải đã tạo xong. Mọi kết quả dùng bảng tiếng Việt, thời gian Việt Nam; không hiện ID, phiên bản hoặc kể tên workflow và trường tự điền.";
