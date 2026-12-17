// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { AssistantQuotationRevision } from "./AssistantQuotationRevision";
import { AssistantEstimatePreview } from "./AssistantEstimatePreview";

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
});
afterEach(cleanup);
const lines = [
  { name: "Máy lọc", quantity: 2, unit: "bộ", unitPrice: 250000, currency: "VND", note: "Giao sáng" },
  { name: "Công lắp", quantity: 1.5, unit: "giờ", external: true },
];
function setup(disabled = false) {
  const submit = vi.fn();
  render(<AssistantEstimatePreview lines={lines} previewId="current" disabled={disabled} onSubmit={submit} />);
  return submit;
}
it("separates quantities, notes and known prices, and lets the user complete a missing price", () => {
  const submit = setup();
  expect(screen.getByText("Tạm tính 500.000 VND")).toBeTruthy();
  expect(screen.getByText("Giao sáng")).toBeTruthy();
  expect(screen.getByText("Chưa có giá")).toBeTruthy();
  fireEvent.click(screen.getByText("Sửa danh sách"));
  const dialog = within(screen.getByRole("dialog"));
  fireEvent.change(dialog.getAllByLabelText(/Đơn giá/)[1], { target: { value: "80000" } });
  expect(dialog.getByText("Thành tiền 120.000 VND")).toBeTruthy();
  fireEvent.click(dialog.getByText("Cập nhật bản xem trước"));
  expect(submit).toHaveBeenCalledWith({ previewId: "current", rows: [
    { position: 0, quantity: 2, note: "Giao sáng" },
    { externalName: "Công lắp", unit: "giờ", quantity: 1.5, unitPrice: 80000, note: "" },
  ] });
});
it("retains positions after removal, validates added lines and discards local edits on cancel", () => {
  const submit = setup();
  const open = screen.getByText("Sửa danh sách");
  fireEvent.click(open);
  const dialog = within(screen.getByRole("dialog"));
  fireEvent.click(dialog.getByText("Bỏ dòng 1"));
  expect((dialog.getByText("Bỏ dòng 1") as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(dialog.getByText("Thêm từ bảng giá"));
  fireEvent.click(dialog.getByText("Thêm ngoài bảng giá"));
  expect((dialog.getByText("Cập nhật bản xem trước") as HTMLButtonElement).disabled).toBe(true);
  fireEvent.change(dialog.getAllByLabelText("Số lượng")[0], { target: { value: "0" } });
  expect(dialog.getByRole("alert")).toBeTruthy();
  fireEvent.click(dialog.getByText("Hủy"));
  fireEvent.click(open);
  expect(dialog.getAllByLabelText("Số lượng")).toHaveLength(2);
  expect(submit).not.toHaveBeenCalled();
});
it("does not allow changes in read-only previews", () => {
  setup(true);
  expect((screen.getByText("Sửa danh sách") as HTMLButtonElement).disabled).toBe(true);
});

it("edits quote prices without showing quantity, totals or manual outside rows", () => {
  const submit = vi.fn();
  render(<AssistantEstimatePreview lines={[lines[0]]} previewId="quote" customerQuote disabled={false} onSubmit={submit} />);
  fireEvent.click(screen.getByText("Sửa danh sách"));
  expect(screen.queryByText(/Số lượng|Thành tiền|Tạm tính|Thêm ngoài bảng giá/)).toBeNull();
  fireEvent.change(screen.getByLabelText(/Đơn giá/), { target: { value: "125000" } });
  fireEvent.click(screen.getByText("Cập nhật bản xem trước"));
  expect(submit).toHaveBeenCalledWith({ previewId: "quote", rows: [{ position: 0, quantity: 1, unitPrice: 125000, note: "Giao sáng" }] });
});
it("submits only modified fields for the current preview", () => {
  const submit = vi.fn();
  render(<AssistantQuotationRevision action={{ id: "doc", title: "Hợp đồng", values: [], quotationFields: [
    { key: "customerName", label: "Khách", type: "text", required: true, value: "An" },
    { key: "companyPhone", label: "Điện thoại", type: "phone", required: false },
  ] }} disabled={false} onSubmit={submit} />);
  fireEvent.click(screen.getByText("Sửa thông tin"));
  fireEvent.change(screen.getByLabelText("Điện thoại"), { target: { value: "0901234567" } });
  fireEvent.click(screen.getByText("Cập nhật bản xem trước"));
  expect(submit).toHaveBeenCalledWith({ previewId: "doc", changes: { companyPhone: "0901234567" } });
});
