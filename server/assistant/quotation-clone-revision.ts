import { cloneLineIndex } from "../modules/quotation/clone";
import type { Quote } from "../modules/quotation/types";

type Fields = Record<string, unknown>;
type Row = { product: string } & Fields;

// Only accept complete, explicit corrections. Leave questions and compound requests
// with unrecognized clauses to the interpreter, without applying a partial edit.
export function reviseClonePreview(text: string, provided: Fields, snapshot: unknown):
  { values: Fields } | { message: string } | undefined {
  const normalized = text.normalize("NFD").replace(/\p{M}/gu, "").replace(/[đĐ]/g, "d")
    .toLowerCase().trim().replace(/[.!]+$/, "").replace(/\s+/g, " ").replace(/ (?:nhe|nha|giup minh|giup toi)$/, "");
  // Expand only explicit row lists, e.g. "lấy lại dòng 1, 2 và dòng 4".
  const expanded = normalized.replace(/\b(bo|bo them|xoa|xoa them|lay lai|them lai|giu lai|khoi phuc) dong (\d+(?:(?:, | va )(?:dong )?\d+)+)(?![\d.,]\d)/g,
    (_, action: string, list: string) => (list.match(/\d+/g) ?? []).map(n => action + " dong " + n).join("; "));
  const commands = expanded.split(/\s*(?:,(?!\d)|;|\b(?:va|roi|sau do)\b)\s*/);
  if (!commands.every(command => /^(?:bo|xoa|khoi phuc|lay lai|them lai|giu lai|tra lai|dung lai|giu nguyen|huy|khong giam|lay tat ca|mien|giu phi|phi|ship) /.test(command))) return;
  const next = { ...provided };
  const read = (key: string): Row[] => JSON.parse(String(provided[key] ?? "[]"));
  try {
    const source: Quote = JSON.parse(String(snapshot));
    if (!Array.isArray(source?.lines)) return;
    const index = (row: Row) => cloneLineIndex(source.lines, row.product);
    let keep = read("keepProducts");
    let remove = read("removeProducts");
    let edits = read("productEdits");
    for (const command of commands) {
      const fee = /^(?:phi (?:ship|van chuyen)|ship)(?: la| thanh)? (\d+(?:\.\d{3})*|\d+,\d+) ?(k|nghin|ngan|trieu|tr|d|vnd)?$/.exec(command);
      if (source.kind === "estimate" && (fee || /^(?:mien (?:ship|phi van chuyen)|giu (?:nguyen )?phi (?:ship|van chuyen) cu)$/.test(command))) {
        if (command.startsWith("giu ")) {
          delete next.shippingFee;
          next.keepShippingFee = true;
        } else {
          delete next.keepShippingFee;
          const amount = fee ? Number(fee[1].replaceAll(".", "").replace(",", ".")) : 0;
          next.shippingFee = amount * (fee?.[2]?.startsWith("tr") ? 1e6 : /^(k|nghin|ngan)$/.test(fee?.[2] ?? "") ? 1000 : 1);
        }
        continue;
      }
      if (/^(?:lay tat ca|khoi phuc tat ca|lay lai tat ca|giu lai tat ca)(?: cac)? (?:dong|san pham)$/.test(command)) {
        keep = [];
        remove = [];
        continue;
      }
      if (/^(?:(?:bo|xoa|huy) (?:muc )?(?:giam gia|chiet khau)|khong giam gia nua)(?: toan bo)?$/.test(command)) {
        delete next.discountPercent;
        for (const edit of edits) delete edit.discountPercent;
        continue;
      }
      if (/^(?:khoi phuc|dung lai|giu nguyen|tra lai) (?:don gia|gia|so luong) (?:goc|cu)$/.test(command)) {
        if (command.includes("so luong")) {
          delete next.quantityMultiplier;
          for (const edit of edits) { delete edit.quantity; delete edit.quantityDelta; }
        } else {
          delete next.discountPercent;
          delete next.useCurrentPrices;
          for (const edit of edits) { delete edit.unitPrice; delete edit.discountPercent; }
        }
        continue;
      }
      const row = /^(bo|xoa|bo them|xoa them|lay lai|them lai|giu lai|khoi phuc|bo giam gia|huy giam gia|bo chiet khau|khoi phuc so luong|tra lai so luong|khoi phuc don gia|khoi phuc gia) ((?:dong|muc|san pham) (?:(?:so|thu) )?(?:\d+|dau(?: tien)?|cuoi(?: cung)?))$/.exec(command);
      if (!row) return;
      const [, action, selector] = row;
      const position = cloneLineIndex(source.lines, selector);
      const product = "dòng " + (position + 1);
      const other = (item: Row) => index(item) !== position;
      if (/^(?:bo|xoa)(?: them)?$/.test(action)) {
        if (keep.length) {
          keep = keep.filter(other);
          if (!keep.length) return { message: "Bản sao cần ít nhất một sản phẩm. Bạn muốn giữ dòng nào?" };
        } else if (remove.every(other)) remove.push({ product });
        edits = edits.filter(other);
      } else if (/^(?:lay lai|them lai|giu lai|khoi phuc)$/.test(action)) {
        if (keep.length && keep.every(other)) keep.push({ product });
        remove = remove.filter(other);
      } else {
        if ((keep.length && keep.every(other)) || !remove.every(other))
          return { message: "Dòng này đang bị loại. Bạn có muốn thêm lại " + product + " trước không?" };
        const edit = edits.find(item => !other(item)) ?? { product } as Row;
        if (!edits.includes(edit)) edits.push(edit);
        const original = source.lines[position];
        if (action.endsWith("so luong")) {
          if (source.kind === "customer" || original.quantityUnknown) return { message: "Dòng này không có số lượng gốc để khôi phục." };
          delete edit.quantityDelta;
          edit.quantity = original.quantity;
        } else if (action.startsWith("khoi phuc")) {
          if (original.priceUnavailable) return { message: "Dòng gốc chưa có giá. Bạn muốn dùng đơn giá bao nhiêu?" };
          edit.unitPrice = original.unitPrice;
          delete edit.discountPercent;
        } else edit.discountPercent = 0;
      }
    }
    if (!keep.length && remove.length && !source.missingProducts?.length && new Set(remove.map(index)).size === source.lines.length)
      return { message: "Bản sao cần ít nhất một sản phẩm. Bạn muốn giữ dòng nào?" };
    const save = (key: string, rows: Row[]) => {
      if (rows.length) next[key] = JSON.stringify(rows);
      else delete next[key];
    };
    save("keepProducts", keep);
    save("removeProducts", remove);
    save("productEdits", edits.filter(edit => Object.keys(edit).length > 1));
    return { values: next };
  } catch (error) {
    if (error instanceof SyntaxError || error instanceof TypeError) return;
    return { message: error instanceof Error ? error.message : "Bạn kiểm tra lại số dòng trên bản gốc nhé." };
  }
}
