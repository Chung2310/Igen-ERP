import { roundMoney } from "./pricing";
import type { Quote, QuoteLine } from "./types";

interface CloneEdit {
  product: string;
  quantity?: number;
  quantityDelta?: number;
  unitPrice?: number;
  discountPercent?: number;
  note?: string;
}

interface CloneOptions {
  keepProducts?: Array<{ product: string }>;
  productEdits?: CloneEdit[];
  removeProducts?: Array<{ product: string }>;
  quantityMultiplier?: number;
  discountPercent?: number;
  copyNotes?: boolean;
  useCurrentPrices?: boolean;
  shippingFee?: number;
  keepShippingFee?: boolean;
}

const normalize = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").replace(/[đĐ]/g, "d").trim().toLowerCase().replace(/\s+/g, " ");

export function cloneLineIndex(lines: QuoteLine[], selector: string) {
  const value = typeof selector === "string" ? normalize(selector) : "";
  const ordinal = /^(?:(?:dong|san pham|muc)(?: thu| so)? )?(\d+|dau(?: tien)?|cuoi(?: cung)?)$/.exec(value)?.[1];
  const position = ordinal?.startsWith("dau") ? 1 : ordinal?.startsWith("cuoi") ? lines.length : Number(ordinal);
  const matches = lines.flatMap((line, index) => (ordinal ? index + 1 === position
    : value && [line.name, line.sku].some(label => label && normalize(label) === value)) ? [index] : []);
  if (matches.length > 1) throw new Error("Có nhiều sản phẩm trùng tên hoặc mã. Hãy chọn dòng " + matches.map(i => i + 1).join(" hoặc ") + " trên bản gốc.");
  if (!matches.length) throw new Error("Không tìm thấy sản phẩm. Hãy cho biết tên, mã hoặc số dòng trong chứng từ gốc.");
  return matches[0];
}

function selectedRows(lines: QuoteLine[], selectors: CloneOptions["removeProducts"]) {
  if (selectors === undefined) return new Set<number>();
  if (!Array.isArray(selectors) || !selectors.length || selectors.length > 100) throw new Error("Danh sách sản phẩm không hợp lệ.");
  return new Set(selectors.map(selector => cloneLineIndex(lines, selector?.product)));
}

function editsByRow(source: Quote, edits: CloneOptions["productEdits"], removed: Set<number>) {
  const changes = new Map<number, CloneEdit>();
  if (edits === undefined) return changes;
  if (!Array.isArray(edits) || !edits.length || edits.length > 100) throw new Error("Danh sách chỉnh sửa sản phẩm không hợp lệ.");
  for (const edit of edits) {
    const index = cloneLineIndex(source.lines, edit?.product);
    if (removed.has(index)) throw new Error("Dòng " + (index + 1) + " vừa bị loại vừa được sửa. Hãy chọn một thao tác.");
    if (changes.has(index)) throw new Error("Hãy gộp các thay đổi của dòng " + (index + 1) + " thành một yêu cầu.");
    const { quantity, quantityDelta, unitPrice, discountPercent, note } = edit;
    if (Object.keys(edit).some(key => !["product", "quantity", "quantityDelta", "unitPrice", "discountPercent", "note"].includes(key))
      || [quantity, quantityDelta, unitPrice, discountPercent, note].every(v => v === undefined))
      throw new Error("Hãy cho biết số lượng, giá hoặc ghi chú cần sửa trên bản sao.");
    if (quantity !== undefined && quantityDelta !== undefined) throw new Error("Hãy nhập số lượng mới hoặc mức tăng giảm, chỉ chọn một.");
    if (quantity !== undefined || quantityDelta !== undefined) {
      if (source.kind === "customer") throw new Error("Báo giá không dùng số lượng. Hãy chỉnh số lượng trên dự toán.");
      if (!Number.isFinite(quantity ?? quantityDelta) || quantity === null || quantityDelta === null)
        throw new Error("Số lượng không hợp lệ.");
    }
    if (unitPrice !== undefined && (!Number.isFinite(unitPrice) || unitPrice < 0 || unitPrice > 1e12)) throw new Error("Đơn giá không hợp lệ.");
    if (discountPercent !== undefined && (!Number.isFinite(discountPercent) || discountPercent < 0 || discountPercent > 100))
      throw new Error("Mức giảm giá từng dòng phải từ 0 đến 100%.");
    if (note !== undefined && (typeof note !== "string" || note.length > 500)) throw new Error("Ghi chú từng dòng tối đa 500 ký tự.");
    changes.set(index, edit);
  }
  return changes;
}

function privateText(source: Quote) {
  const name = normalize(source.customerName || "");
  const phone = (source.customerPhone || "").replace(/\D/g, "");
  const email = source.customerEmail?.trim().toLowerCase();
  return (text: string) => {
    const words = " " + normalize(text).replace(/[^\p{L}\p{N}]+/gu, " ") + " ";
    return Boolean(name.length >= 3 && words.includes(" " + name + " ")
      || phone.length >= 7 && text.replace(/\D/g, "").includes(phone)
      || email && text.toLowerCase().includes(email));
  };
}

// The preview and the saved copy must apply changes to the same original row numbers.
export function prepareClone(source: Quote, options: CloneOptions, changes: Array<{ index: number; price: number | null }>) {
  const customer = source.kind === "customer";
  const { quantityMultiplier = 1, discountPercent = 0, shippingFee, keepShippingFee = false } = options;
  if (!Number.isFinite(quantityMultiplier) || quantityMultiplier <= 0 || quantityMultiplier > 1e6 || (customer && quantityMultiplier !== 1))
    throw new Error("Chỉ dự toán mới được nhân số lượng với hệ số dương.");
  if (!Number.isFinite(discountPercent) || discountPercent < 0 || discountPercent > 100)
    throw new Error("Mức giảm giá phải từ 0 đến 100%.");
  if (typeof keepShippingFee !== "boolean" || shippingFee !== undefined && (!Number.isFinite(shippingFee) || shippingFee < 0 || shippingFee > 1e12)
    || keepShippingFee && shippingFee !== undefined || customer && (keepShippingFee || shippingFee !== undefined))
    throw new Error("Hãy kiểm tra phí vận chuyển của dự toán mới.");
  const removed = selectedRows(source.lines, options.removeProducts);
  const kept = selectedRows(source.lines, options.keepProducts);
  for (const index of kept) if (removed.has(index)) throw new Error("Không thể vừa giữ vừa bỏ dòng " + (index + 1) + ".");
  if (kept.size) source.lines.forEach((_, i) => { if (!kept.has(i)) removed.add(i); });
  const edits = editsByRow(source, options.productEdits, removed);
  const missingProducts = kept.size ? [] : source.missingProducts ?? [];
  const prices = new Map(changes.map(change => [change.index, change.price]));
  const containsContact = privateText(source);
  let removedPrivateText = false;
  const scrub = (text: string) => {
    if (!containsContact(text)) return true;
    removedPrivateText = true;
    return false;
  };
  const cleanAttributes = (attrs: Record<string, string>) =>
    Object.fromEntries(Object.entries(attrs).filter(([key, value]) => scrub(key) && scrub(String(value))));
  const lines: QuoteLine[] = [];
  for (const [index, original] of source.lines.entries()) {
    if (removed.has(index)) continue;
    const { supplementalFor, ...line } = original;
    line.attributes = cleanAttributes(line.attributes || {});
    if (line.catalogAttributes) line.catalogAttributes = cleanAttributes(line.catalogAttributes);
    if (line.description && !scrub(line.description)) delete line.description;
    if (!options.copyNotes) delete line.attributes["Ghi chú"];
    const edit = edits.get(index);
    if (edit?.note !== undefined) {
      if (edit.note.trim()) line.attributes["Ghi chú"] = edit.note.trim();
      else delete line.attributes["Ghi chú"];
    }
    const price = edit?.unitPrice ?? (options.useCurrentPrices ? prices.get(index) : undefined);
    if (price != null) {
      line.unitPrice = price;
      delete line.priceUnavailable;
      if (customer && edit?.unitPrice !== undefined) line.customerPriceEdited = true;
      else delete line.customerPriceEdited;
      delete line.lineTotalUnknown;
    }
    if (!customer) {
      const quantity = edit?.quantity ?? (line.quantity * quantityMultiplier + (edit?.quantityDelta ?? 0));
      if ((line.quantityUnknown && edit?.quantity === undefined) || !Number.isFinite(quantity) || quantity <= 0 || quantity > 1e6)
        throw new Error("Dòng " + (index + 1) + " cần số lượng dương và không vượt một triệu. Muốn xóa sản phẩm, hãy yêu cầu bỏ dòng.");
      if (quantity !== original.quantity || line.quantityUnknown) {
        line.quantity = Number(quantity.toPrecision(14));
        delete line.quantityUnknown;
        if (!line.priceUnavailable) delete line.lineTotalUnknown;
        delete line.attributes["Cách tính số lượng"];
      }
    }
    // A specific row price is final unless a discount is also specified for this row.
    const reduction = edit?.discountPercent ?? (edit?.unitPrice !== undefined ? 0 : discountPercent);
    if (reduction && !line.priceUnavailable) {
      line.unitPrice = roundMoney(line.unitPrice * (100 - reduction) / 100);
      if (customer) line.customerPriceEdited = true;
    }
    if (price != null || original.quantityUnknown || line.quantity !== original.quantity || reduction)
      line.lineTotal = customer ? 0 : roundMoney(line.quantity * line.unitPrice);
    lines.push(line);
  }
  if (!lines.length && !missingProducts.length) throw new Error("Bản sao cần ít nhất một sản phẩm.");
  const preserveSnapshot = customer && !discountPercent && !edits.size && !removed.size && !options.useCurrentPrices;
  const subtotal = preserveSnapshot ? source.subtotal : customer ? 0 : roundMoney(lines.reduce((sum, line) => sum + line.lineTotal, 0));
  const taxAmount = preserveSnapshot ? source.taxAmount : customer ? 0 : roundMoney(subtotal * (source.taxRate || 0));
  const fee = customer ? 0 : keepShippingFee ? source.shippingFee : shippingFee ?? (source.shippingFee === 0 ? 0 : null);
  return { lines, missingProducts, subtotal, taxAmount, shippingFee: fee ?? null, shippingFeeConfirmed: fee != null, removedPrivateText };
}
