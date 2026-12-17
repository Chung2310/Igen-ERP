// @vitest-environment jsdom
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QuoteDetail } from "./App";

const client = vi.hoisted(() => ({ api: vi.fn(), manage: true }));
vi.mock("./api", async importOriginal => ({
  ...await importOriginal<typeof import("./api")>(),
  api: client.api,
  getLatestGeneratedFile: async () => ({ file: null, job: null }),
  hasQuotationCapability: (key: string) => client.manage && ["quotation:manage", "quotation-price-book:read"].includes(key),
}));
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
});
afterEach(() => { cleanup(); client.api.mockReset(); client.manage = true; });

function openEstimate(status = "draft", informationNeeded: string[] = []) {
  const confirm = vi.fn().mockResolvedValue(true);
  const quote = {
    _id: "q", kind: "estimate", status, customerName: "An", customerEmail: "", quoteNumber: "DT-1",
    createdAt: "2026-01-01", updatedAt: "2026-01-01", currency: "VND", taxRate: 0, taxRateConfirmed: true,
    shippingFee: 0, shippingFeeConfirmed: true, total: 10, informationNeeded, additionalInformation: {},
    lines: [{ catalogItemId: "1", name: "Ống", sku: "SP1", unit: "m", quantity: 1, unitPrice: 10, currency: "VND", attributes: {} }],
  };
  client.api.mockImplementation(async (url: string) => url.includes("/catalog?") ? { items: [
    { _id: "1", name: "Ống", sku: "SP1", currency: "VND", active: true },
    { _id: "2", name: "Bơm", sku: "SP2", currency: "VND", active: true, price: 50, unit: "cái", updatedAt: "2026-01-01" },
  ] } : { quote });
  render(<QuoteDetail id="q" user={{ id: "u", name: "An", role: "user", email: "" }}
    confirm={confirm} onBack={vi.fn()} onToast={vi.fn()} onChanged={vi.fn()} onAiUsed={vi.fn()} onDeleteQuote={vi.fn()} onCreateContract={vi.fn()} />);
  return confirm;
}

it("edits estimate contacts in a modal, discards cancellation and keeps failed edits for retry", async () => {
  openEstimate();
  const open = await screen.findByRole("button", { name: "Sửa thông tin khách" });
  const dialog = () => within(screen.getByRole("dialog", { name: "Sửa thông tin khách hàng" }));
  fireEvent.click(open);
  fireEvent.change(dialog().getByLabelText("Tên khách hàng"), { target: { value: "Bình" } });
  fireEvent.click(dialog().getByText("Hủy"));
  expect(screen.queryByRole("dialog")).toBeNull();
  fireEvent.click(open);
  expect(dialog().getByLabelText("Tên khách hàng")).toHaveProperty("value", "An");
  expect(dialog().queryByLabelText(/Yêu cầu/)).toBeNull();
  fireEvent.change(dialog().getByLabelText("Tên khách hàng"), { target: { value: "Lan" } });
  fireEvent.change(dialog().getByLabelText("Số điện thoại"), { target: { value: "0901234567" } });
  fireEvent.change(dialog().getByLabelText("Email"), { target: { value: "lan@example.org" } });
  client.api.mockRejectedValueOnce(new Error("Lỗi lưu"));
  fireEvent.click(dialog().getByText("Lưu thay đổi"));
  await dialog().findByRole("alert");
  expect(dialog().getByLabelText("Tên khách hàng")).toHaveProperty("value", "Lan");
  fireEvent.click(dialog().getByText("Lưu thay đổi"));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  const saves = client.api.mock.calls.filter(([, init]) => init?.method === "PATCH");
  expect(saves).toHaveLength(2);
  expect(JSON.parse(saves[1][1].body)).toMatchObject({
    customerName: "Lan", customerPhone: "0901234567", customerEmail: "lan@example.org",
  });
});

it("omits the AI update section and keeps manual product editing available", async () => {
  openEstimate("needs_info", ["Diện tích thực tế"]);
  const add = await screen.findByText("Thêm ngoài bảng giá");
  expect(screen.getByText("Chưa thể duyệt dự toán")).toBeTruthy();
  expect(screen.getByText("Diện tích thực tế")).toBeTruthy();
  expect(screen.queryByText("Thông tin cần bổ sung")).toBeNull();
  expect(screen.queryByText("Cần xác nhận thông tin trước khi duyệt")).toBeNull();
  expect(screen.queryByText("Cập nhật bằng AI")).toBeNull();
  expect(screen.queryByText("Lưu và chạy lại AI")).toBeNull();
  expect(screen.queryByLabelText("Yêu cầu cập nhật dự toán")).toBeNull();
  expect(screen.queryByLabelText("Diện tích thực tế")).toBeNull();
  fireEvent.click(add);
  const table = within(document.querySelector<HTMLElement>(".quote-modern-table")!);
  const popup = () => within(screen.getByRole("dialog", { name: "Thêm sản phẩm ngoài bảng giá" }));
  expect(popup().getByText("Thêm vào dự toán")).toHaveProperty("disabled", true);
  fireEvent.click(popup().getByText("Hủy"));
  expect(table.queryByLabelText("Tên sản phẩm dòng 2")).toBeNull();
  fireEvent.click(add);
  fireEvent.change(popup().getByLabelText("Tên sản phẩm"), { target: { value: "Công lắp đặt" } });
  fireEvent.change(popup().getByLabelText(/Đơn giá/), { target: { value: "100" } });
  fireEvent.change(popup().getByLabelText("Quy cách"), { target: { value: "Lắp đặt tại chỗ" } });
  fireEvent.click(popup().getByText("Thêm vào dự toán"));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(table.getByDisplayValue("Công lắp đặt")).toBeTruthy();
  const view = table.getByRole("button", { name: "Chi tiết Công lắp đặt" });
  fireEvent.click(view);
  expect(screen.getByLabelText("Quy cách")).toHaveProperty("value", "Lắp đặt tại chỗ");
  fireEvent.change(screen.getByLabelText("Quy cách"), { target: { value: "Lắp trên cao" } });
  fireEvent.click(screen.getByText("Áp dụng"));
  fireEvent.click(view);
  expect(screen.getByLabelText("Quy cách")).toHaveProperty("value", "Lắp trên cao");
  fireEvent.click(screen.getByText("Hủy"));
  fireEvent.click(table.getByRole("button", { name: "Xóa dòng 2" }));
  expect(table.queryByDisplayValue("Công lắp đặt")).toBeNull();
});

it("can save a catalog addition without pricing an unmatched file row", async () => {
  openEstimate("needs_info", ["Sản phẩm cần bổ sung giá: Vật tư khác"]);
  fireEvent.click(await screen.findByRole("button", { name: "Thêm sản phẩm" }));
  fireEvent.click(await screen.findByRole("checkbox", { name: /Bơm/ }));
  fireEvent.click(screen.getByText("Thêm (1)"));
  const save = within(document.querySelector<HTMLElement>(".quote-products-card")!).getByText("Lưu thay đổi");
  expect(save).toHaveProperty("disabled", false);
  fireEvent.click(save);
  const payload = JSON.parse(client.api.mock.calls.find(([, init]) => init?.method === "PATCH")![1].body);
  expect(payload.items).toHaveLength(2);
  expect(payload).not.toHaveProperty("supplementalProducts");
});

it("edits, adds and removes draft products before one save", async () => {
  const confirm = openEstimate();
  const title = within((await screen.findByText("Ống")).closest<HTMLElement>(".quote-item-title-row")!);
  expect(title.getByRole("button", { name: "Xóa Ống SP1" })).toBeTruthy();
  fireEvent.click(title.getByRole("button", { name: "Sửa Ống SP1" }));
  const editor = within(screen.getByRole("dialog", { name: /Sửa sản phẩm/ }));
  for (const label of ["Tên sản phẩm", "Quy cách", "Ghi chú"]) {
    expect(editor.getByLabelText(label)).toBeInstanceOf(HTMLTextAreaElement);
  }
  const specification = "Kích thước ống theo bản vẽ\nBọc cách nhiệt toàn bộ chiều dài";
  fireEvent.change(editor.getByLabelText("Quy cách"), { target: { value: specification } });
  fireEvent.change(editor.getByLabelText("Tên sản phẩm"), { target: { value: "Ống dài" } });
  fireEvent.change(editor.getByLabelText("Số lượng"), { target: { value: "3" } });
  fireEvent.change(editor.getByLabelText("Ghi chú"), { target: { value: "Giao sáng" } });
  fireEvent.click(editor.getByText("Áp dụng"));
  expect(screen.queryByText(/Kích thước ống theo bản vẽ/)).toBeNull();
  expect(screen.queryByText("SP1")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Chi tiết Ống dài SP1" }));
  const details = within(screen.getByRole("dialog", { name: "Chi tiết sản phẩm" }));
  expect(details.getByText("SP1")).toBeTruthy();
  expect(details.getByText(/Kích thước ống theo bản vẽ/).textContent).toBe(specification);
  expect(details.getByText("Giao sáng")).toBeTruthy();
  fireEvent.click(details.getByText("Đóng"));
  expect(screen.getByLabelText("Số lượng cho Ống dài")).toHaveProperty("value", "3");
  fireEvent.click(screen.getByText("Thêm sản phẩm"));
  const picker = within(screen.getByRole("dialog", { name: /Thêm sản phẩm/ }));
  fireEvent.click(await picker.findByRole("checkbox", { name: /Bơm/ }));
  expect(picker.getAllByRole("checkbox")).toHaveLength(1);
  fireEvent.click(picker.getByText("Thêm (1)"));
  confirm.mockResolvedValueOnce(false);
  const remove = screen.getByRole("button", { name: "Xóa Ống dài SP1" });
  fireEvent.click(remove);
  await waitFor(() => expect(confirm).toHaveBeenCalledOnce());
  fireEvent.click(remove);
  await waitFor(() => expect(screen.queryByText("Ống dài")).toBeNull());
  expect(client.api.mock.calls.some(([, init]) => init?.method === "PATCH")).toBe(false);
  fireEvent.click(within(document.querySelector<HTMLElement>(".quote-products-card")!).getByText("Lưu thay đổi"));
  await waitFor(() => expect(client.api.mock.calls.some(([, init]) => init?.method === "PATCH")).toBe(true));
  const payload = JSON.parse(client.api.mock.calls.find(([, init]) => init?.method === "PATCH")![1].body);
  expect(payload.editProducts).toBe(true);
  expect(payload).not.toHaveProperty("recalculateWithAi");
  expect(payload).not.toHaveProperty("revisionRequirements");
  expect(payload).not.toHaveProperty("additionalInformation");
  expect(payload.items).toEqual([{ catalogItemId: "2", quantity: 1, catalogUpdatedAt: "2026-01-01" }]);
});

it.each(["approved", "pending_review", "readonly"])("hides product actions for %s", async state => {
  client.manage = state !== "readonly";
  openEstimate(client.manage ? state : "draft");
  await screen.findByText("Chi tiết sản phẩm & đơn giá");
  expect(screen.queryByText("Thêm sản phẩm")).toBeNull();
  expect(screen.queryByRole("button", { name: /^(Sửa|Xóa) Ống/ })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Chi tiết Ống SP1" }));
  const details = within(screen.getByRole("dialog", { name: "Chi tiết sản phẩm" }));
  expect(details.getByText("SP1")).toBeTruthy();
  expect(details.queryByRole("textbox")).toBeNull();
});
