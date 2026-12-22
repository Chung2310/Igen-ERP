// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

const state = vi.hoisted(() => ({
  api: vi.fn(),
}));

vi.mock("./api", () => ({
  api: state.api,
  getLatestGeneratedFile: async () => ({ file: null, job: null }),
  ApiError: class extends Error {
    status: number;
    constructor(message: string, status = 500) {
      super(message);
      this.status = status;
    }
  },
  canUseErpCustomers: () => true,
  hasQuotationCapability: () => true,
  hasCustomerQuoteCapability: () => true,
  formatDate: () => "03/12/2026",
  formatMoney: (amount: number) => `${amount} ₫`,
  quotationClientUser: () => ({ id: "qa", name: "QA", email: "qa@example.test", role: "user" }),
}));

vi.mock("./customer-quote-templates", () => ({
  listCustomerQuoteTemplates: vi.fn().mockResolvedValue({
    templates: [{ id: "tpl-1", name: "Mẫu chuẩn", originalFilename: "mau.xlsx", extension: "xlsx" }],
  }),
}));

import { QuoteCards } from "./App";
import type { Quote } from "./types";
import CustomerQuotes from "./CustomerQuotes";
import CustomerProductListDetail from "./CustomerProductListDetail";

describe("CustomerQuotes create dialog UI and labels", () => {
  beforeAll(() => {
    HTMLDialogElement.prototype.showModal = function () {
      this.open = true;
    };
    HTMLDialogElement.prototype.close = function () {
      this.open = false;
    };
  });

  beforeEach(() => {
    state.api.mockReset();
    state.api.mockImplementation((url: string) => {
      if (url.startsWith("/api/quotes")) return Promise.resolve({ quotes: [] });
      if (url.startsWith("/api/catalog")) return Promise.resolve({ items: [
        { _id: "a", active: true, name: "Ống", sku: "SP1", price: 100, currency: "VND", unit: "m", description: "Ống nhựa" },
      ] });
      if (url.startsWith("/api/erp/customers")) {
        return Promise.resolve({
          customers: [{ _id: "c-1", customerCode: "KH001", name: "Công ty ABC", phone: "0912345678", email: "abc@test.vn" }],
        });
      }
      return Promise.resolve({});
    });
  });

  it.each(["estimate", "customer"] as const)("creates a %s copy using only the new customer's name", async kind => {
    const source = { kind, _id: "origin", quoteNumber: "BG-01", status: "approved", customerName: "Anh A",
      customerPhone: "0999999999", customerEmail: "old@example.com", shippingFee: kind === "estimate" ? 80000 : 0, currency: "VND", lines: [{ name: "Máy lọc" }], updatedAt: "2026-11-01T00:00:00.000Z" } as Quote;
    const onCloned = vi.fn();
    const onOpen = vi.fn();
    if (kind === "customer") {
      state.api.mockResolvedValueOnce({ quotes: [source] });
      render(<CustomerQuotes onOpen={onOpen} onCloned={onCloned} onCreated={vi.fn()} onQuotaExceeded={vi.fn()} onAiUsed={vi.fn()} onManageTemplate={vi.fn()} />);
    } else {
      render(<QuoteCards quotes={[source]} onOpen={onOpen} onCloned={onCloned} emptyTitle="" emptyText="" />);
    }
    const clone = await screen.findByRole("button", { name: "Nhân bản" });
    const preview = { quote: source, cloneReview: { changes: [{ index: 0, name: "Máy lọc", oldPrice: 10, price: 20, currency: "VND" }], version: "v1" } };
    state.api.mockResolvedValueOnce(preview).mockResolvedValueOnce(preview).mockResolvedValueOnce({ quote: { _id: "new", customerName: "Anh C" } });
    fireEvent.click(clone);
    fireEvent.click(screen.getByLabelText("Tên khách hàng"));
    fireEvent.click(screen.getByRole("button", { name: "Hủy" }));
    expect(onOpen).not.toHaveBeenCalled();
    fireEvent.click(clone);
    expect((screen.getByLabelText("Email") as HTMLInputElement).value).toBe("");
    expect((screen.getByLabelText("Số điện thoại") as HTMLInputElement).value).toBe("");
    const submit = screen.getByRole("button", { name: "Tạo bản sao" }) as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Tên khách hàng"), { target: { value: "Anh C" } });
    const pricing = await screen.findByLabelText("Cập nhật các đơn giá khớp bảng giá");
    if (kind === "estimate") {
      fireEvent.click(pricing);
      expect(submit.disabled).toBe(true);
      fireEvent.click(screen.getByRole("button", { name: /Giữ phí cũ/ }));
      expect(submit.disabled).toBe(false);
    }
    fireEvent.click(submit);
    await waitFor(() => expect(onCloned).toHaveBeenCalledWith({ _id: "new", customerName: "Anh C" }, undefined));
    expect(onOpen).not.toHaveBeenCalled();
    const [url, options] = state.api.mock.calls.at(-1)!;
    expect(url).toBe("/api/" + (kind === "customer" ? "customer-quotes" : "quotes") + "/origin/clone");
    expect(JSON.parse(options.body)).toEqual({ customerName: "Anh C", customerEmail: "", customerPhone: "", idempotencyKey: expect.any(String), priceVersion: "v1", ...(kind === "estimate" && { useCurrentPrices: true, shippingFee: 80000 }) });
  });

  afterEach(() => {
    cleanup();
  });

  it("edits customer details without submitting products and discards cancelled changes", async () => {
    const quote = { _id: "q", kind: "customer", status: "draft", customerName: "An", customerPhone: "0123",
      customerEmail: "", sourceRequirements: "Giao sáng", updatedAt: "2026-01-01", lines: [] };
    state.api.mockResolvedValueOnce({ quote }).mockResolvedValueOnce({ quote: { ...quote, customerName: "Bình" } });
    render(<CustomerProductListDetail id="q" onBack={vi.fn()} onChanged={vi.fn()} onToast={vi.fn()} onAiUsed={vi.fn()}
      confirm={vi.fn()} onDeleteQuote={vi.fn()} onCreateEstimate={vi.fn()} />);
    const open = await screen.findByRole("button", { name: "Sửa thông tin" });
    fireEvent.click(open);
    expect(screen.queryByLabelText(/Yêu cầu báo giá/)).toBeNull();
    fireEvent.change(screen.getByLabelText("Tên khách hàng"), { target: { value: " " } });
    expect(screen.getByText("Lưu thay đổi")).toHaveProperty("disabled", true);
    fireEvent.click(screen.getByText("Hủy"));
    fireEvent.click(open);
    expect(screen.getByLabelText("Tên khách hàng")).toHaveProperty("value", "An");
    fireEvent.change(screen.getByLabelText("Tên khách hàng"), { target: { value: " Bình " } });
    fireEvent.click(screen.getByText("Lưu thay đổi"));
    await screen.findByText("Bình");
    expect(screen.getByText("Giao sáng")).toBeTruthy();
    expect(JSON.parse(state.api.mock.calls.at(-1)![1].body)).toEqual({ customerInfo: {
      customerName: "Bình", customerPhone: "0123", customerEmail: "",
    } });
  });

  it("confirms removal from a draft and protects the last remaining product", async () => {
    const line = { name: "Ống", sku: "SP1", catalogItemId: "a", unitPrice: 100, currency: "VND" };
    const quote = { _id: "q", kind: "customer", status: "draft", customerName: "An", updatedAt: "2026-01-01",
      lines: [line], missingProducts: ["Bơm"] };
    state.api.mockResolvedValueOnce({ quote }).mockResolvedValueOnce({ quote: { ...quote, lines: [] } });
    const confirm = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    render(<CustomerProductListDetail id="q" onBack={vi.fn()} onChanged={vi.fn()} onToast={vi.fn()} onAiUsed={vi.fn()}
      confirm={confirm} onDeleteQuote={vi.fn()} onCreateEstimate={vi.fn()} />);
    const remove = await screen.findByRole("button", { name: "Xóa Ống SP1" });
    fireEvent.click(remove);
    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
    expect(state.api).toHaveBeenCalledTimes(1);
    fireEvent.click(remove);
    await waitFor(() => expect(screen.queryByLabelText("Xóa Ống SP1")).toBeNull());
    expect(screen.getByLabelText("Xóa Bơm")).toHaveProperty("disabled", true);
    expect(JSON.parse(state.api.mock.calls.at(-1)![1].body)).toEqual({ customerProduct: { remove: { index: 0, catalogItemId: "a" } } });
  });

  it("adds products to a draft quote without quantities or duplicates", async () => {
    const first = { name: "Ống", sku: "SP1", catalogItemId: "a", unit: "m", unitPrice: 100, currency: "VND" };
    const quote = { _id: "q", kind: "customer", status: "draft", currency: "VND", customerName: "An", updatedAt: "2026-01-01", lines: [first] };
    const pump = { _id: "b", name: "Bơm", sku: "SP2", currency: "VND", unit: "bộ", price: 500, active: true, updatedAt: "2026-01-02" };
    state.api.mockResolvedValueOnce({ quote }).mockResolvedValueOnce({ items: [{ ...pump, _id: "a" }, pump] })
      .mockResolvedValueOnce({ quote: { ...quote, lines: [first, { ...pump, catalogItemId: "b", unitPrice: 500 }] } });
    render(<CustomerProductListDetail id="q" onBack={vi.fn()} onChanged={vi.fn()} onToast={vi.fn()} onAiUsed={vi.fn()}
      confirm={vi.fn()} onDeleteQuote={vi.fn()} onCreateEstimate={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: "Thêm sản phẩm" }));
    fireEvent.click(await screen.findByRole("checkbox", { name: /Bơm/ }));
    expect(screen.queryByLabelText(/Số lượng/)).toBeNull();
    fireEvent.change(screen.getByLabelText(/Ghi chú Bơm/), { target: { value: "Giao sáng" } });
    fireEvent.click(screen.getByText("Thêm (1)"));
    await screen.findByRole("button", { name: "Chi tiết Bơm SP2" });
    expect(JSON.parse(state.api.mock.calls.at(-1)![1].body)).toEqual({ customerProduct: { additions: [
      { catalogItemId: "b", catalogUpdatedAt: pump.updatedAt, note: "Giao sáng" },
    ] } });
  });

  it("saves the draft product without asking for a quantity and keeps edits after errors", async () => {
    const line = { name: "Ống", sku: "SP1", catalogItemId: "a", unit: "m", unitPrice: 100, currency: "VND", attributes: {} };
    const quote = { _id: "q", kind: "customer", status: "draft", customerName: "An", updatedAt: "2026-01-01", lines: [line] };
    state.api.mockResolvedValueOnce({ quote }).mockRejectedValueOnce(new Error("Lỗi lưu"))
      .mockResolvedValueOnce({ quote: { ...quote, lines: [{ ...line, name: "Ống dài" }] } });
    render(<CustomerProductListDetail id="q" onBack={vi.fn()} onChanged={vi.fn()} onToast={vi.fn()} onAiUsed={vi.fn()}
      confirm={vi.fn()} onDeleteQuote={vi.fn()} onCreateEstimate={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: "Sửa Ống SP1" }));
    expect(screen.queryByLabelText("Số lượng")).toBeNull();
    fireEvent.change(screen.getByLabelText("Tên sản phẩm"), { target: { value: "Ống dài" } });
    fireEvent.click(screen.getByText("Lưu thay đổi"));
    await screen.findByRole("alert");
    expect(screen.getByLabelText("Tên sản phẩm")).toHaveProperty("value", "Ống dài");
    fireEvent.click(screen.getByText("Lưu thay đổi"));
    await screen.findByRole("button", { name: "Sửa Ống dài SP1" });
    const payload = JSON.parse(state.api.mock.calls.at(-1)![1].body);
    expect(payload.customerProduct.fields).not.toHaveProperty("quantity");
    expect(payload.customerProduct.fields.name).toBe("Ống dài");
  });

  it("shows the catalog price and unit without asking for quantity", async () => {
    render(<CustomerQuotes onOpen={vi.fn()} onCreated={vi.fn()} onQuotaExceeded={vi.fn()} onAiUsed={vi.fn()} onManageTemplate={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: "Tạo báo giá mới" }));
    fireEvent.click(await screen.findByRole("button", { name: /Thêm sản phẩm/ }));
    fireEvent.click(await screen.findByText("SP1"));
    fireEvent.click(screen.getByRole("button", { name: /Xong/ }));
    const details = screen.getByRole("button", { name: "Chi tiết Ống SP1" });
    fireEvent.click(details);
    expect(screen.getByText("100 ₫")).toBeTruthy();
    expect(screen.getByText("m")).toBeTruthy();
    expect(screen.queryByText(/Số lượng/)).toBeNull();
    fireEvent.click(screen.getByText("Đóng"));
    expect(screen.queryByText("Ống nhựa")).toBeNull();
    expect(screen.getByText("100 ₫ / m")).toBeTruthy();
  });

  it("renders updated 'Tạo báo giá' title and keeps ErpCustomerPicker outside the section heading row", async () => {
    render(
      <CustomerQuotes
        onOpen={vi.fn()}
        onCreated={vi.fn()}
        onQuotaExceeded={vi.fn()}
        onAiUsed={vi.fn()}
        onManageTemplate={vi.fn()}
      />,
    );

    const createBtn = await screen.findByRole("button", { name: "Tạo báo giá mới" });
    fireEvent.click(createBtn);

    const heading = await screen.findByRole("heading", { name: "Tạo báo giá" });
    expect(heading.textContent).toBe("Tạo báo giá");
    const requirements = screen.getByRole("textbox", { name: /Yêu cầu báo giá và ngân sách/ }) as HTMLTextAreaElement;
    fireEvent.change(requirements, { target: { value: "Camera cho nhà 3 tầng, ngân sách 20 triệu" } });
    fireEvent.click(screen.getByRole("tab", { name: "AI gợi ý" }));
    expect(requirements.value).toContain("ngân sách 20 triệu");

    const sectionLabel = screen.getByText("1. Thông tin khách hàng").closest(".cq-section-label");
    expect(sectionLabel).toBeTruthy();
    expect(sectionLabel!.querySelector(".erp-source-picker")).toBeNull();

    // Open ERP customer picker and verify aligned panel + search input + selection still works
    fireEvent.click(screen.getByRole("button", { name: "Chọn khách hàng từ ERP" }));
    const searchInput = screen.getByLabelText("Tìm tên, mã hoặc số điện thoại") as HTMLInputElement;
    expect(searchInput.closest(".erp-source-picker-panel")).toBeTruthy();
    expect(searchInput.closest(".erp-source-picker-grid")).toBeTruthy();

    await waitFor(() => {
      expect(state.api).toHaveBeenCalledWith(expect.stringContaining("/api/erp/customers"), expect.any(Object));
    });
  });
});
