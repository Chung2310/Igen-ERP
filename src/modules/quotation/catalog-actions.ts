export type CatalogAction = "activate" | "deactivate" | "delete" | "restore" | "price" | "link";
export const catalogActionLabels: Record<CatalogAction, string> = { link: "Liên kết Kho", activate: "Bật áp dụng", deactivate: "Ngừng áp dụng", delete: "Xóa sản phẩm", restore: "Khôi phục", price: "Điều chỉnh giá" };
