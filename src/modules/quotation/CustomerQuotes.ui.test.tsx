// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

const state = vi.hoisted(() => ({
  api: vi.fn(),
}));

vi.mock("./api", () => ({
  api: state.api,
  ApiError: class extends Error {
    status: number;
    constructor(message: string, status = 500) {
      super(message);
      this.status = status;
    }
  },
  canUseErpCustomers: () => true,
  hasQuotationCapability: () => true,
  formatDate: () => "03/12/2026",
  formatMoney: (amount: number) => `${amount} ₫`,
  quotationClientUser: () => ({ id: "qa", name: "QA", email: "qa@example.test", role: "user" }),
}));

vi.mock("./customer-quote-templates", () => ({
  listCustomerQuoteTemplates: vi.fn().mockResolvedValue({
    templates: [{ id: "tpl-1", name: "Mẫu chuẩn", originalFilename: "mau.xlsx", extension: "xlsx" }],
  }),
}));

import CustomerQuotes from "./CustomerQuotes";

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
      if (url.startsWith("/api/catalog")) return Promise.resolve({ items: [] });
      if (url.startsWith("/api/erp/customers")) {
        return Promise.resolve({
          customers: [{ _id: "c-1", customerCode: "KH001", name: "Công ty ABC", phone: "0912345678", email: "abc@test.vn" }],
        });
      }
      return Promise.resolve({});
    });
  });

  afterEach(() => {
    cleanup();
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
