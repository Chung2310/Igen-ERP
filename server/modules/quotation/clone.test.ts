import { describe, expect, it } from "vitest";
import { prepareClone } from "./clone";
import type { Quote } from "./types";

const source = {
  kind: "estimate", customerName: "Nguyễn An", customerEmail: "an@example.com", customerPhone: "0901234567",
  shippingFee: 100, taxRate: 0.1,
  lines: ["A", "B", "C"].map(name => ({
    name, sku: name, catalogItemId: name, unitPrice: 100, quantity: 2, lineTotal: 200, unit: "bộ", currency: "VND",
    description: "Giao cho Nguyễn An", attributes: { "Ghi chú": "Màu xanh", "Liên hệ": "090 123 4567" },
    catalogAttributes: { "Địa chỉ": "an@example.com", "Kích thước": "M" },
  })),
} as unknown as Quote;

describe("prepareClone", () => {
  it("keeps original order and applies overrides after catalog prices and global changes", () => {
    const copy = prepareClone({ ...source, missingProducts: ["Khác"] }, {
      keepProducts: [{ product: "dong cuoi" }, { product: "dòng đầu tiên" }],
      quantityMultiplier: 2, discountPercent: 10, useCurrentPrices: true,
      productEdits: [{ product: "A", quantity: 5, unitPrice: 60, note: "Giao chiều" },
        { product: "sản phẩm thứ 3", quantityDelta: -1, discountPercent: 20 }],
    }, [{ index: 2, price: 200 }]);
    expect(copy).toMatchObject({ missingProducts: [], subtotal: 780, taxAmount: 78,
      lines: [{ name: "A", quantity: 5, unitPrice: 60, attributes: { "Ghi chú": "Giao chiều" } },
        { name: "C", quantity: 3, unitPrice: 160 }] });
  });
  it("asks for positions when names collide and rejects conflicting or impossible edits", () => {
    const duplicate = { ...source, lines: [source.lines[0], source.lines[0]] };
    expect(() => prepareClone(duplicate, { keepProducts: [{ product: "A" }] }, [])).toThrow("1 hoặc 2");
    expect(() => prepareClone(source, { keepProducts: [{ product: "A" }], productEdits: [{ product: "B", quantity: 4 }] }, [])).toThrow("vừa bị loại");
    expect(() => prepareClone(source, { productEdits: [{ product: "A", quantityDelta: -2 }] }, [])).toThrow("số lượng dương");
    expect(() => prepareClone({ ...source, kind: "customer" }, { productEdits: [{ product: "A", quantity: 5 }] }, [])).toThrow("không dùng số lượng");
  });
  it("allows a price correction on a quote without adding quantities", () => {
    const copy = prepareClone({ ...source, kind: "customer" }, { productEdits: [{ product: "A", unitPrice: 150 }] }, []);
    expect(copy.lines[0]).toMatchObject({ customerPriceEdited: true, unitPrice: 150, lineTotal: 0 });
  });
  it("uses original row positions for exclusions and repricing, then applies the discount, quantity and tax", () => {
    const copy = prepareClone(source, { removeProducts: [{ product: "dòng 1" }, { product: "C" }],
      quantityMultiplier: 2, discountPercent: 5, shippingFee: 0, useCurrentPrices: true }, [{ index: 1, price: 300 }]);
    expect(copy).toMatchObject({ lines: [{ name: "B", quantity: 4, unitPrice: 285, lineTotal: 1140 }],
      subtotal: 1140, taxAmount: 114, shippingFee: 0, shippingFeeConfirmed: true, removedPrivateText: true });
    expect(copy.lines[0].attributes).toEqual({});
    expect(copy.lines[0].catalogAttributes).toEqual({ "Kích thước": "M" });
    expect(copy.lines[0].description).toBeUndefined();
    expect(source.lines[1].quantity).toBe(2);
    expect(source.lines[1].attributes["Ghi chú"]).toBe("Màu xanh");
  });
  it("keeps reviewed notes but omits private contact fields and does not assume free shipping", () => {
    const copy = prepareClone(source, { copyNotes: true }, []);
    expect(copy.lines[0].attributes).toEqual({ "Ghi chú": "Màu xanh" });
    expect(copy.shippingFeeConfirmed).toBe(false);
    expect(copy.shippingFee).toBeNull();
  });
  it("rejects invalid totals, empty copies, unknown rows and quantities on a customer quote", () => {
    expect(() => prepareClone(source, { discountPercent: 101 }, [])).toThrow();
    expect(() => prepareClone(source, { quantityMultiplier: 0 }, [])).toThrow();
    expect(() => prepareClone(source, { shippingFee: -1 }, [])).toThrow();
    expect(() => prepareClone(source, { removeProducts: source.lines.map(line => ({ product: line.name })) }, [])).toThrow();
    expect(() => prepareClone(source, { removeProducts: [{ product: "dòng 4" }] }, [])).toThrow();
    expect(() => prepareClone({ ...source, kind: "customer" }, { quantityMultiplier: 2 }, [])).toThrow();
  });
});
