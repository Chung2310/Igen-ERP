// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NewQuote } from "./App";

const client = vi.hoisted(() => ({ api: vi.fn(), save: vi.fn(), upload: vi.fn() }));
vi.mock("./api", async importOriginal => ({ ...await importOriginal<typeof import("./api")>(), api: client.api, apiUploadWithProgress: client.upload }));
vi.mock("./draft-export", () => ({ createSavedDraftEstimateFile: client.save }));
vi.mock("./ErpCustomerPicker", () => ({ default: () => null }));
afterEach(() => { cleanup(); vi.clearAllMocks(); });

function openForm() {
  const created = vi.fn();
  const template = { id: "tpl", name: "Dự toán", originalFilename: "dt.xlsx", extension: "xlsx", bytes: 32, createdAt: "2026-01-01" };
  render(<NewQuote options={{ templates: [template], defaultTemplateId: "tpl", productsAvailable: true }}
    canManageTemplate onCreated={created} onBusyChange={vi.fn()} onManageTemplate={vi.fn()} onQuotaExceeded={vi.fn()}
    onAiUsed={vi.fn()} onFilePickerOpen={vi.fn()} onFilePickerDismissed={vi.fn()} onFileSelected={vi.fn()} />);
  return created;
}

it("creates an independent estimate from checked products and removes unchecked details", async () => {
  const items = ["Bơm", "Ống"].map((name, i) => ({ _id: String(i), sku: "SP" + i, name, unit: "m", active: true, price: 10, currency: "VND", updatedAt: "2026-01-01" }));
  client.api.mockResolvedValueOnce({ items }).mockResolvedValueOnce({ quote: { _id: "dt" } });
  const created = openForm();
  const first = await screen.findByRole("checkbox", { name: /Bơm/ });
  const submit = screen.getByRole("button", { name: "Tạo dự toán" });
  fireEvent.change(screen.getByPlaceholderText("Nhập tên khách hàng"), { target: { value: "An" } });
  expect(submit).toHaveProperty("disabled", true);
  fireEvent.click(first);
  fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "3" } });
  fireEvent.change(screen.getByLabelText(/Ghi chú Bơm/), { target: { value: "Bỏ" } });
  fireEvent.click(first);
  expect(screen.queryByRole("spinbutton")).toBeNull();
  fireEvent.click(first);
  expect(screen.getByRole("spinbutton")).toHaveProperty("value", "1");
  expect(screen.getByLabelText(/Ghi chú Bơm/)).toHaveProperty("value", "");
  fireEvent.click(first);
  fireEvent.click(screen.getByRole("checkbox", { name: /Ống/ }));
  fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "0" } });
  expect(submit).toHaveProperty("disabled", true);
  fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "2.5" } });
  fireEvent.change(screen.getByLabelText(/Ghi chú Ống/), { target: { value: " Dài " } });
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "Bơm" } });
  fireEvent.click(submit);
  await waitFor(() => expect(created).toHaveBeenCalledWith("dt", undefined));
  expect(client.api).toHaveBeenCalledTimes(2);
  expect(client.api.mock.calls[1][0]).toBe("/api/quotes/direct");
  expect(JSON.parse(client.api.mock.calls[1][1].body)).toMatchObject({
    templateId: "tpl", customerName: "An", items: [{ catalogItemId: "1", quantity: 2.5, unit: "m", note: "Dài", catalogUpdatedAt: "2026-01-01" }],
  });
});

it("reviews products from a file and appends a catalog selection before creating a single estimate", async () => {
  const items = ["Ống", "Bơm"].map((name, index) => ({ _id: String(index), name, sku: "SP" + index, active: true, price: 20, unit: "m", currency: "VND", updatedAt: "2026-01-01" }));
  client.upload.mockResolvedValueOnce({ file: { id: "file" } });
  client.api.mockImplementation(async (url: string) => {
    if (url.includes("/catalog?")) return { items };
    if (url.endsWith("/quote-requests")) return { request: { _id: "rq" } };
    if (url.endsWith("/analyze")) return { analysis: { status: "matched", items: [{ catalogItemId: "0", quantity: 3, unit: "m" }], missingFields: [] }, candidates: [items[0]] };
    return { quote: { _id: "dt" } };
  });
  const created = openForm();
  fireEvent.click(screen.getByRole("button", { name: /AI gợi ý/ }));
  fireEvent.change(screen.getByLabelText(/Hoặc tải file yêu cầu/), { target: { files: [new File(["SKU"], "hang.xlsx")] } });
  fireEvent.click(screen.getByRole("button", { name: /Đọc tệp và xem/ }));
  fireEvent.click(await screen.findByText(/Thêm sản phẩm từ bảng giá/));
  const saves = () => client.api.mock.calls.filter(([url]) => url === "/api/quotes");
  expect(saves()).toHaveLength(0);
  fireEvent.click(await screen.findByRole("checkbox", { name: /Bơm/ }));
  expect(screen.getAllByRole("checkbox")).toHaveLength(1);
  fireEvent.change(screen.getByLabelText("Số lượng Bơm SP1"), { target: { value: "4" } });
  fireEvent.change(screen.getByLabelText("Ghi chú Bơm SP1"), { target: { value: "Giao sáng" } });
  fireEvent.click(screen.getByRole("button", { name: "Tạo dự toán" }));
  await waitFor(() => expect(created).toHaveBeenCalledOnce());
  expect(saves()).toHaveLength(1);
  expect(JSON.parse(saves()[0][1].body)).toMatchObject({ requestId: "rq", items: [
    { catalogItemId: "0", quantity: 3 }, { catalogItemId: "1", quantity: 4, note: "Giao sáng" },
  ] });
});

it("retries a failed catalog load and keeps AI and file input available", async () => {
  client.api.mockRejectedValueOnce(new Error()).mockResolvedValueOnce({ items: [] });
  openForm();
  fireEvent.click(await screen.findByRole("button", { name: "Tải lại" }));
  expect(await screen.findByText(/Bảng giá chưa có/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: /AI gợi ý/ }));
  expect(screen.getByLabelText(/Yêu cầu của khách hàng/)).toBeTruthy();
  expect(screen.getByLabelText(/Hoặc tải file yêu cầu/)).toBeTruthy();
});
