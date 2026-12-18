import { describe, expect, it } from "vitest";
import { reviseClonePreview } from "./quotation-clone-revision";

const source = JSON.stringify({ kind: "estimate", lines: [
  { name: "A", quantity: 2, unitPrice: 100 }, { name: "B", quantity: 3, unitPrice: 200 },
  { name: "C", quantity: 4, unitPrice: 300 },
] });
const provided = {
  customerName: "Bình", discountPercent: 5, quantityMultiplier: 2, useCurrentPrices: true,
  productEdits: JSON.stringify([{ product: "B", quantityDelta: 3, unitPrice: 250, discountPercent: 10, note: "Giao sáng" }]),
};

describe("clone preview corrections", () => {
  it("can restore only original prices, preserving quantities, notes and recipient", () => {
    expect(reviseClonePreview("Dùng lại giá gốc nhé", provided, source)).toEqual({ values: {
      customerName: "Bình", quantityMultiplier: 2,
      productEdits: JSON.stringify([{ product: "B", quantityDelta: 3, note: "Giao sáng" }]),
    } });
  });
  it("restores just one price and quantity even with global modifiers", () => {
    const revision = reviseClonePreview("Khôi phục giá dòng 2 và khôi phục số lượng dòng 2", provided, source);
    expect(revision).toEqual({ values: { ...provided,
      productEdits: JSON.stringify([{ product: "B", unitPrice: 200, note: "Giao sáng", quantity: 3 }]),
    } });
  });
  it("drops all discounts while keeping manual prices and restores the original quantities", () => {
    expect(reviseClonePreview("Không giảm giá nữa, dùng lại số lượng gốc", provided, source)).toEqual({ values: {
      customerName: "Bình", useCurrentPrices: true,
      productEdits: JSON.stringify([{ product: "B", unitPrice: 250, note: "Giao sáng" }]),
    } });
  });
  it("adds exclusions incrementally, restores by original position and clears filters", () => {
    const prior = { removeProducts: '[{"product":"C"}]' };
    expect(reviseClonePreview("Bỏ thêm dòng đầu", prior, source)).toEqual({ values: {
      removeProducts: '[{"product":"C"},{"product":"dòng 1"}]',
    } });
    expect(reviseClonePreview("Lấy lại dòng cuối", prior, source)).toEqual({ values: {} });
    expect(reviseClonePreview("Lấy tất cả sản phẩm", prior, source)).toEqual({ values: {} });
  });
  it("restores a list and changes shipping terms without retaining the old fee", () => {
    const prior = { keepShippingFee: true, keepProducts: '[{"product":"B"}]' };
    expect(reviseClonePreview("Thêm lại dòng 1 và 3, phí ship 150k", prior, source)).toEqual({ values: {
      keepProducts: '[{"product":"B"},{"product":"dòng 1"},{"product":"dòng 3"}]', shippingFee: 150000,
    } });
    expect(reviseClonePreview("Giữ phí vận chuyển cũ", { shippingFee: 150000 }, source)).toEqual({ values: { keepShippingFee: true } });
    expect(reviseClonePreview("Miễn ship", { keepShippingFee: true }, source)).toEqual({ values: { shippingFee: 0 } });
    expect(reviseClonePreview("Phí vận chuyển 1,5 triệu", {}, source)).toEqual({ values: { shippingFee: 1500000 } });
  });
  it.each(["Bỏ dòng 2 được không?", "Đừng bỏ dòng 2", "Bỏ dòng 2 rồi đổi khách sang An", "Bỏ dòng 2 hoặc 3"])(
    "never partially executes an uncertain request %s", text => {
      expect(reviseClonePreview(text, provided, source)).toBeUndefined();
    });
});
