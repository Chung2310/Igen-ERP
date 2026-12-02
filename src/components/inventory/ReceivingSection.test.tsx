// @vitest-environment jsdom
import React from "react";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { ReceivingSection } from "./ReceivingSection";
import { listSupplierPartners } from "../../modules/partners/partnerApi";
import { inventoryReceivingService } from "../../services/inventoryReceivingService";

vi.mock("../../modules/partners/partnerApi", () => ({ listSupplierPartners: vi.fn().mockResolvedValue([
  { _id: "partner-1", code: "DT-1", name: "Nhà cung cấp đối tác", supplierId: "supplier-1" },
]) }));
vi.mock("../../services/inventoryReceivingService", () => ({ inventoryReceivingService: {
  listReceipts: vi.fn().mockResolvedValue({ items: [] }), listSuppliers: vi.fn(),
  createSupplierPartner: vi.fn(),
} }));
vi.mock("../../services/productCatalogService", () => ({ productCatalogService: {
  listProducts: vi.fn().mockResolvedValue({ items: [], total: 0 }),
} }));
vi.mock("../../pages/Toast", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
afterEach(cleanup);

it("loads receipt suppliers from partners and selects the inventory link instead of the partner ID", async () => {
  render(<ReceivingSection />);
  await userEvent.click(screen.getByRole("button", { name: "Tạo phiếu nhập mới" }));
  const option = await screen.findByRole("option", { name: "Nhà cung cấp đối tác (DT-1)" });
  expect((option as HTMLOptionElement).value).toBe("supplier-1");
  await waitFor(() => expect((screen.getByRole("combobox", { name: "Nhà cung cấp" }) as HTMLSelectElement).value).toBe("supplier-1"));
  expect(listSupplierPartners).toHaveBeenCalledOnce();
  expect(inventoryReceivingService.listSuppliers).not.toHaveBeenCalled();
});

it("creates a supplier partner from the receipt and selects the new supplier", async () => {
  vi.mocked(inventoryReceivingService.createSupplierPartner).mockResolvedValueOnce({
    _id: "supplier-new", code: "NCC-MOI", name: "Nhà cung cấp mới", status: "active",
  });
  render(<ReceivingSection />);
  await userEvent.click(screen.getByRole("button", { name: "Tạo phiếu nhập mới" }));
  expect(screen.queryByText(/Khai báo nhà cung cấp tại Đối tác bán lẻ/)).toBeNull();
  await userEvent.click(screen.getByRole("button", { name: "Thêm nhà cung cấp" }));
  const dialog = await screen.findByRole("dialog", { name: "Thêm đối tác mới" });
  const roles = dialog.querySelectorAll<HTMLInputElement>('input[name="supplier-partner-role"]');
  expect(Array.from(roles).map((role) => [role.checked, role.disabled])).toEqual([[false, true], [false, true], [true, false]]);
  await userEvent.type(screen.getByRole("textbox", { name: /Mã đối tác/ }), "ncc-moi");
  await userEvent.type(screen.getByRole("textbox", { name: /Tên đối tác/ }), "Nhà cung cấp mới");
  await userEvent.click(screen.getByRole("button", { name: "Khai báo đối tác" }));
  await waitFor(() => expect(inventoryReceivingService.createSupplierPartner).toHaveBeenCalledWith(expect.objectContaining({ code: "NCC-MOI", name: "Nhà cung cấp mới" })));
  await waitFor(() => expect((screen.getByRole("combobox", { name: "Nhà cung cấp" }) as HTMLSelectElement).value).toBe("supplier-new"));
});
