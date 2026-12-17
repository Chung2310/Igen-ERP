import { documentInfoKeys as infoKeys } from "../../src/shared/quotation-document-info";
import { AssistantError } from "./policy";

type Row = Record<string, any>;
const normalize = (value: string) => value.normalize("NFD").replace(/\p{M}/gu, "").replace(/[đĐ]/g, "d").trim().toLowerCase().replace(/\s+/g, " ");
const contacts = ["customerName", "customerEmail", "customerPhone"];

export function acceptanceWithInfo(record: Row, contract?: Row) {
  const source = record.documentInfo ?? contract;
  if (!source) return record;
  return { ...record, ...Object.fromEntries(infoKeys.map(key => [key, source[key] ?? ""])) };
}

export function documentPatch(existing: Row, changes: Row, fields: string[]) {
  if (existing.status !== "draft") throw new AssistantError("Chỉ có thể sửa hợp đồng hoặc biên bản nghiệm thu còn nháp.");
  const hasTerms = fields.some(key => !infoKeys.some(info => info === key) && changes[key] !== undefined);
  const projectIsInline = fields.includes("scope") && hasTerms;
  if (infoKeys.some(key => changes[key] !== undefined && !(projectIsInline && key.startsWith("project")))) {
    if (hasTerms) {
      throw new AssistantError("Hãy sửa thông tin hai bên và công trình riêng với nội dung, điều khoản hoặc thanh toán.");
    }
    return { documentInfo: Object.fromEntries(infoKeys.map(key => [key, changes[key] ?? existing[key] ?? ""])) };
  }
  return Object.fromEntries(fields.filter(key => !infoKeys.some(info => info === key) || key === "projectName" || key === "projectAddress")
    .map(key => [key, changes[key] ?? existing[key]]));
}

function findLine(lines: Row[], selector: string) {
  const search = normalize(selector);
  const position = /^dong (?:so )?(\d+)$/.exec(search);
  const matches = lines.filter((line, index) => position ? index + 1 === Number(position[1])
    : [line.name, line.sku].some(value => value && normalize(value) === search));
  if (matches.length !== 1) throw new AssistantError("Hãy cho biết đúng tên sản phẩm hoặc số thứ tự dòng trong chứng từ để mình xác định một sản phẩm.");
  return matches[0];
}

export function quotePatch(existing: Row, changes: Row, versions: Row) {
  const customer = existing.kind === "customer";
  const lines: Row[] = existing.lines || [];
  const { additions = [], productEdits = [], removeProduct, removeProducts = [], items = [], supplementalProducts = [], ...other } = changes;
  if (existing.status && !(customer ? ["draft"] : ["draft", "needs_info"]).includes(existing.status)) {
    throw new AssistantError("Hồ sơ chưa ở trạng thái cho phép sửa. Với hồ sơ đã duyệt, hãy chuyển về nháp trước.");
  }
  const added = additions.map((item: Row) => {
    if (lines.some(line => line.catalogItemId === item.catalogItemId)) throw new AssistantError("Sản phẩm đã có trong chứng từ. Hãy chọn sửa sản phẩm.");
    return { catalogItemId: item.catalogItemId, catalogUpdatedAt: versions[item.catalogItemId], ...(customer && item.note ? { note: item.note } : {}),
      ...(!customer ? { quantity: item.quantity ?? 1, product: item.note ? { note: item.note } : {} } : {}) };
  });
  if (customer) {
    if (removeProduct || removeProducts.length || items.length || supplementalProducts.length || Object.keys(other).some(key => !contacts.includes(key))) {
      throw new AssistantError("Báo giá khách chỉ hỗ trợ sửa liên hệ, thêm từ bảng giá hoặc sửa thông tin sản phẩm. Số lượng và sản phẩm ngoài bảng giá thuộc dự toán.");
    }
    if (Number(!!added.length) + productEdits.length + Number(!!Object.keys(other).length) !== 1) {
      throw new AssistantError("Hãy chọn một lần sửa thông tin khách, thêm sản phẩm hoặc sửa một dòng báo giá.");
    }
    if (added.length) return { customerProduct: { additions: added } };
    if (productEdits.length) {
      const [{ product, ...fields }] = productEdits;
      const line = findLine(lines, product);
      if (fields.quantity !== undefined || !Object.keys(fields).length) throw new AssistantError("Hãy cho biết tên, quy cách, đơn vị, đơn giá hoặc ghi chú cần sửa. Báo giá khách không dùng số lượng.");
      return { customerProduct: { index: lines.indexOf(line), catalogItemId: line.catalogItemId, fields } };
    }
    return { customerInfo: Object.fromEntries(contacts.map(key => [key, other[key] ?? existing[key] ?? ""])) };
  }

  const selectors: string[] = removeProducts.map((entry: Row) => entry.product);
  if (removeProduct) selectors.push(removeProduct);
  const removed = new Set(selectors.map(selector => findLine(lines, selector)));
  const edits = new Map<Row, Row>();
  for (const { product, ...fields } of productEdits) {
    const line = findLine(lines, product);
    if (!Object.keys(fields).length || edits.has(line) || removed.has(line)) throw new AssistantError("Hãy nêu một thay đổi rõ ràng cho mỗi dòng sản phẩm.");
    edits.set(line, fields);
  }
  for (const item of items) {
    const line = lines.find(line => line.catalogItemId === item.catalogItemId);
    if (!line || removed.has(line) || edits.has(line)) throw new AssistantError("Hãy chọn đúng dòng cần sửa hoặc yêu cầu thêm sản phẩm mới.");
    edits.set(line, { quantity: item.quantity });
  }
  const catalog: Row[] = [];
  const supplements: Row[] = [];
  let changedSupplement = [...removed].some(line => line.source === "supplemental") || supplementalProducts.length > 0;
  for (const line of lines) {
    if (removed.has(line)) continue;
    const { quantity = line.quantity, ...product } = edits.get(line) || {};
    if (line.source === "supplemental") {
      if (edits.has(line)) changedSupplement = true;
      supplements.push({ id: line.catalogItemId, informationField: line.supplementalFor, name: line.name, unit: line.unit,
        description: line.description || "", unitPrice: line.unitPrice, quantity,
        ...(line.priceUnavailable && product.unitPrice === undefined ? { priceUnavailable: true } : {}), ...product });
    } else {
      catalog.push({ catalogItemId: line.catalogItemId, quantity, unit: line.unit, ...(Object.keys(product).length ? { product } : {}) });
    }
  }
  for (const requested of supplementalProducts) {
    const matching = supplements.filter(line => normalize(line.name) === normalize(requested.name));
    if (matching.length > 1) throw new AssistantError("Có nhiều sản phẩm cùng tên. Hãy sửa theo số thứ tự dòng.");
    if (matching.length) Object.assign(matching[0], requested, { priceUnavailable: false });
    else supplements.push(requested);
  }
  if (removed.size && !catalog.length && !added.length && !supplements.length) throw new AssistantError("Dự toán cần ít nhất một sản phẩm.");
  if (other.additionalInformation) other.additionalInformation = { ...existing.additionalInformation, ...other.additionalInformation };
  if (other.taxRate !== undefined) other.taxRateConfirmed = true;
  if (other.shippingFee !== undefined) other.shippingFeeConfirmed = true;
  return { ...other, editProducts: true, items: [...catalog, ...added], ...(changedSupplement ? { supplementalProducts: supplements } : {}) };
}
