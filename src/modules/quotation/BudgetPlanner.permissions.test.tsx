// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
const state = vi.hoisted(() => ({ permissions: new Set<string>(), api: vi.fn() }));
vi.mock("./api", () => ({ api: state.api, ApiError: class extends Error {}, hasQuotationCapability: (code: string) => state.permissions.has(code), formatMoney: (amount: number) => String(amount), getLatestGeneratedFile: async () => ({ file: null, job: null }), createGeneratedExport: vi.fn(), downloadGeneratedFile: vi.fn() }));
import BudgetPlanner from "./BudgetPlanner";

describe("budget AI permission", () => {
  beforeAll(() => { HTMLDialogElement.prototype.showModal = function () { this.open = true; }; HTMLDialogElement.prototype.close = function () { this.open = false; }; });
  beforeEach(() => { state.permissions = new Set(["quotation:manage"]); state.api.mockResolvedValue({ plans: [] }); });
  afterEach(() => { cleanup(); window.history.replaceState(null, "", "/bao-gia?sub=ngan-sach"); vi.clearAllMocks(); });
  it("keeps analysis disabled with valid input when AI permission is missing", async () => {
    const view = render(<BudgetPlanner onAiUsed={vi.fn()} />);
    const create = await screen.findAllByRole("button", { name: /Tạo phương án/i });
    fireEvent.click(create[0]);
    fireEvent.change(document.querySelector("#budget-description")!, { target: { value: "Lắp PC văn phòng" } });
    fireEvent.change(document.querySelector("#budget-amount")!, { target: { value: "15000000" } });
    const submit = screen.getByRole("button", { name: "Phân tích & Đề xuất phương án" }) as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    state.permissions.add("quotation-ai:manage"); view.rerender(<BudgetPlanner onAiUsed={vi.fn()} />);
    await waitFor(() => expect(submit.disabled).toBe(false));
    expect(state.api).not.toHaveBeenCalledWith("/api/budget-plans/suggest", expect.anything());
  });

  it("waits for every clarification and sends them together for recalculation", async () => {
    state.permissions.add("quotation-ai:manage");
    const questions = ["Cần bao nhiêu bóng đèn?", "Camera lắp ở khu vực nào?"];
    const plan = {
      id: "plan-1", input: { description: "Lắp đèn và camera", budget: 1000 }, createdAt: "2026-01-01",
      result: { scope: "Lắp đèn và camera", budget: 1000, currency: "VND", lines: [], knownTotal: null, total: null, difference: null, questions, missingProducts: [], assumptions: [] },
    };
    state.api.mockImplementation(async (path: string) => path === "/api/budget-plans" ? { plans: [plan] } : plan);
    window.history.replaceState(null, "", "/bao-gia?sub=ngan-sach&plan=plan-1");
    render(<BudgetPlanner onAiUsed={vi.fn()} />);

    const recalculate = await screen.findByRole("button", { name: "Tính lại phương án" }) as HTMLButtonElement;
    expect(recalculate.disabled).toBe(true);
    fireEvent.change(screen.getByRole("textbox", { name: `Câu trả lời: ${questions[0]}` }), { target: { value: "12 bóng đèn" } });
    expect(recalculate.disabled).toBe(true);
    fireEvent.change(screen.getByRole("textbox", { name: `Câu trả lời: ${questions[1]}` }), { target: { value: "Cổng chính và bãi xe" } });
    await waitFor(() => expect(recalculate.disabled).toBe(false));

    fireEvent.click(screen.getByRole("button", { name: "Lưu đầy đủ câu trả lời và tính lại" }));
    await waitFor(() => expect(state.api).toHaveBeenCalledWith("/api/budget-plans/plan-1", {
      method: "PATCH",
      body: JSON.stringify({ action: "answers", answers: { [questions[0]!]: "12 bóng đèn", [questions[1]!]: "Cổng chính và bãi xe" } }),
    }));
  });

  it("opens product search prefilled with the missing item and filters Vietnamese names", async () => {
    state.permissions.add("quotation-ai:manage");
    state.permissions.add("quotation-price-book:read");
    const plan = {
      id: "plan-2", input: { description: "Lắp bóng đèn", budget: 1000 }, createdAt: "2026-01-01",
      result: { scope: "Lắp bóng đèn", budget: 1000, currency: "VND", lines: [], knownTotal: null, total: null, difference: null, questions: [], missingProducts: ["Bóng đèn"], assumptions: [] },
    };
    const products = [
      { _id: "bulb", sku: "DEN-01", name: "Bóng đèn LED 12W", description: "", unit: "cái", price: 120000, currency: "VND", active: true },
      { _id: "camera", sku: "CAM-01", name: "Camera IP 1080p", description: "", unit: "cái", price: 3500000, currency: "VND", active: true },
    ];
    state.api.mockImplementation(async (path: string) => path === "/api/budget-plans" ? { plans: [plan] } : path === "/api/catalog?status=active" ? { items: products } : plan);
    window.history.replaceState(null, "", "/bao-gia?sub=ngan-sach&plan=plan-2");
    render(<BudgetPlanner onAiUsed={vi.fn()} />);

    fireEvent.click(await screen.findByRole("button", { name: "Tìm sản phẩm thay thế cho Bóng đèn" }));
    expect(screen.queryByText(/Thêm sản phẩm mới/)).toBeNull();
    const search = await screen.findByRole("searchbox", { name: "Tìm theo tên hoặc mã sản phẩm" }) as HTMLInputElement;
    expect(search.value).toBe("Bóng đèn");
    expect(screen.getByRole("button", { name: /Bóng đèn LED 12W/ })).toBeTruthy();
    fireEvent.change(search, { target: { value: "camera" } });
    expect(screen.getByRole("button", { name: /Camera IP 1080p/ })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Bóng đèn LED 12W/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Camera IP 1080p/ }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Tìm sản phẩm trong bảng giá" })).toBeNull());
    expect(screen.getByRole("button", { name: "Đổi sản phẩm thay thế cho Bóng đèn" })).toBeTruthy();
  });
});
