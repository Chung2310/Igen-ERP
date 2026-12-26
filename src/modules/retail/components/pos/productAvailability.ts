import type { RetailProduct } from "../../types";

export function canAddProduct(product: RetailProduct, inCart = 0) {
  return product.isService || product.stock > inCart;
}

export function stockLabel(product: RetailProduct) {
  return product.isService ? "Dịch vụ" : `Tồn: ${product.stock}`;
}
