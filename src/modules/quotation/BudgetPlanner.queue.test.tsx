// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { aiProgress } from "./ai-progress";
import AiProgressPopup from "./AiProgressPopup";
import { budgetPlanQueue, type SavedBudgetPlan } from "./budget-plan-queue";

const state = vi.hoisted(() => ({
  permissions: new Set<string>(["quotation:manage", "quotation-ai:manage"]),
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
  hasQuotationCapability: (code: string) => state.permissions.has(code),
  formatMoney: (amount: number) => `${amount.toLocaleString("vi-VN")} ₫`,
  getLatestGeneratedFile: async () => ({ file: null, job: null }),
  createGeneratedExport: vi.fn(),
  downloadGeneratedFile: vi.fn(),
}));

import BudgetPlanner from "./BudgetPlanner";

const samplePlan: SavedBudgetPlan = {
  id: "65f000000000000000000001",
  input: {
    description: "Cải tạo sửa chữa một phòng ngủ 25m², sơn lại tường, làm trần thạch cao",
    budget: 60_000_000,
  },
  result: {
    scope: "Cải tạo phòng ngủ 25m²",
    budget: 60_000_000,
    currency: "VND",
    lines: [],
    knownTotal: 55_000_000,
    total: 55_000_000,
    difference: 5_000_000,
    questions: [],
    missingProducts: [],
    assumptions: [],
  },
  createdAt: "2026-12-03T07:00:00.000Z",
};

describe("Quotation background waiting list & BudgetPlanner exit-to-queue", () => {
  beforeAll(() => {
    HTMLDialogElement.prototype.showModal = function () {
      this.open = true;
    };
    HTMLDialogElement.prototype.close = function () {
      this.open = false;
    };
  });

  beforeEach(() => {
    aiProgress.reset();
    budgetPlanQueue.reset();
    state.permissions = new Set(["quotation:manage", "quotation-ai:manage"]);
    state.api.mockReset();
    window.history.replaceState(null, "", "/bao-gia?sub=ngan-sach");
  });

  afterEach(() => {
    cleanup();
    aiProgress.reset();
    budgetPlanQueue.reset();
  });

  it("renders AiProgressPopup as a non-blocking Drive-style queue panel with cancel and completion states", () => {
    const onCancel = vi.fn();
    render(<AiProgressPopup />);
    let handle!: ReturnType<typeof aiProgress.begin>;
    act(() => {
      handle = aiProgress.begin({
        label: "AI đang lập phương án ngân sách",
        detail: "Đang lựa chọn sản phẩm...",
        onCancel,
      });
    });

    expect(document.querySelector("dialog.ai-progress-dialog")).toBeNull();
    expect(screen.getByRole("status")).toBeTruthy();
    expect(screen.getByText("Đang xử lý 1 yêu cầu")).toBeTruthy();
    expect(screen.getByText("AI đang lập phương án ngân sách")).toBeTruthy();

    act(() => {
      handle.complete();
    });

    expect(screen.getByText("Đã xử lý xong 1 mục")).toBeTruthy();
    expect(screen.getByText("Hoàn tất xử lý")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Đóng danh sách chờ" }));
    expect(screen.queryByRole("status")).toBeNull();

    act(() => {
      aiProgress.begin({
        label: "AI đang phân tích yêu cầu",
        detail: "Đang đối chiếu...",
        onCancel,
      });
    });
    fireEvent.click(screen.getByRole("button", { name: "Hủy AI đang phân tích yêu cầu" }));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("allows exiting the BudgetPlanner create modal while AI is running, tracks the job in the waiting list, and opens the finished plan", async () => {
    let resolveSuggest!: (plan: SavedBudgetPlan) => void;
    state.api.mockImplementation((url: string) => {
      if (url === "/api/budget-plans") return Promise.resolve({ plans: [] });
      if (url === "/api/budget-plans/suggest") {
        return new Promise<SavedBudgetPlan>((resolve) => {
          resolveSuggest = resolve;
        });
      }
      return Promise.resolve({ items: [] });
    });

    const onAiUsed = vi.fn();
    render(<BudgetPlanner onAiUsed={onAiUsed} />);

    const createButtons = await screen.findAllByRole("button", { name: /Tạo tư vấn ngân sách mới/i });
    fireEvent.click(createButtons[0]);

    fireEvent.change(document.querySelector("#budget-description")!, {
      target: { value: samplePlan.input.description },
    });
    fireEvent.change(document.querySelector("#budget-amount")!, {
      target: { value: "60000000" },
    });

    fireEvent.click(screen.getByRole("button", { name: "Phân tích & Đề xuất phương án" }));

    // While running, user can exit to queue
    const exitToQueueBtn = await screen.findByRole("button", { name: "Thoát & đưa vào danh sách chờ" });
    fireEvent.click(exitToQueueBtn);

    // Create modal closed; waiting list shows the running job
    expect(document.querySelector("dialog.budget-dialog")).toBeNull();
    expect(screen.getByRole("region", { name: "Danh sách chờ xử lý" })).toBeTruthy();
    expect(screen.getByText("Đang xử lý")).toBeTruthy();
    expect(screen.getByText(samplePlan.input.description)).toBeTruthy();

    // Resolve background AI request
    await act(async () => {
      resolveSuggest(samplePlan);
    });

    // Plan is added to history and waiting list item offers "Xem phương án"
    await waitFor(() => {
      expect(onAiUsed).toHaveBeenCalledTimes(1);
      expect(screen.getByRole("button", { name: "Xem phương án" })).toBeTruthy();
      expect(screen.getByText(samplePlan.result.scope)).toBeTruthy();
    });

    // Clicking "Xem phương án" opens the detail modal and clears the queue entry
    fireEvent.click(screen.getByRole("button", { name: "Xem phương án" }));
    expect(screen.getByText("Chi Tiết Phương Án Đề Xuất")).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Danh sách chờ xử lý" })).toBeNull();
  });

  it("shows retry action in the waiting list when a background budget job fails", async () => {
    let rejectSuggest!: (reason?: unknown) => void;
    let suggestCalls = 0;
    state.api.mockImplementation((url: string) => {
      if (url === "/api/budget-plans") return Promise.resolve({ plans: [] });
      if (url === "/api/budget-plans/suggest") {
        suggestCalls += 1;
        if (suggestCalls === 1) {
          return new Promise((_resolve, reject) => {
            rejectSuggest = reject;
          });
        }
        return Promise.resolve(samplePlan);
      }
      return Promise.resolve({ items: [] });
    });

    render(<BudgetPlanner onAiUsed={vi.fn()} />);
    const createButtons = await screen.findAllByRole("button", { name: /Tạo tư vấn ngân sách mới/i });
    fireEvent.click(createButtons[0]);

    fireEvent.change(document.querySelector("#budget-description")!, {
      target: { value: samplePlan.input.description },
    });
    fireEvent.change(document.querySelector("#budget-amount")!, {
      target: { value: "60000000" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Phân tích & Đề xuất phương án" }));
    fireEvent.click(await screen.findByRole("button", { name: "Thoát & đưa vào danh sách chờ" }));

    await act(async () => {
      rejectSuggest(new Error("AI tạm thời quá tải."));
    });

    const retryBtn = await screen.findByRole("button", { name: "Thử lại" });
    expect(screen.getByRole("alert").textContent).toContain("AI tạm thời quá tải.");

    fireEvent.click(retryBtn);
    await waitFor(() => {
      expect(suggestCalls).toBe(2);
      expect(screen.getByRole("button", { name: "Xem phương án" })).toBeTruthy();
    });
  });
});
