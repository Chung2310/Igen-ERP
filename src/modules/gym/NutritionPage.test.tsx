// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import NutritionPage from "./NutritionPage";
import type { GymApi } from "./api";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function createMockApi(analyzeErrorMessage: string): GymApi {
  const request = vi.fn(async (path: string, method = "GET") => {
    if (path.startsWith("/customers?")) {
      return { data: [], meta: { page: 1, limit: 200, total: 0, totalPages: 1 } };
    }
    if (path.startsWith("/nutrition-plans?")) {
      return { data: [], meta: { page: 1, limit: 15, total: 0, totalPages: 1 } };
    }
    if (path.startsWith("/nutrition-logs?")) {
      return { data: [], meta: { page: 1, limit: 15, total: 0, totalPages: 1 } };
    }
    if (path === "/nutrition/analyze" && method === "POST") {
      throw new Error(analyzeErrorMessage);
    }
    return { data: [], meta: { page: 1, limit: 15, total: 0, totalPages: 1 } };
  });

  return {
    request,
    save: vi.fn(),
    remove: vi.fn(),
    publish: vi.fn(),
    archive: vi.fn(),
    branchId: "branch-1",
  } as unknown as GymApi;
}

describe("NutritionPage analyze validation error dismissal", () => {
  it("clears the age validation message as soon as the user enters a valid age", async () => {
    const ageMessage = "Vui lòng nhập tuổi hoặc cập nhật ngày sinh học viên.";
    const api = createMockApi(ageMessage);

    render(<NutritionPage api={api} canWrite />);

    const ageInput = screen.getByLabelText("Tuổi") as HTMLInputElement;
    fireEvent.change(ageInput, { target: { value: "" } });

    fireEvent.click(screen.getByRole("button", { name: "Phân tích với AI" }));

    expect(await screen.findByText(ageMessage)).toBeTruthy();

    fireEvent.change(ageInput, { target: { value: "20" } });

    await waitFor(() => {
      expect(screen.queryByText(ageMessage)).toBeNull();
    });
  });

  it("clears weight/height validation message once both values are provided", async () => {
    const bodyMessage = "Vui lòng nhập cân nặng và chiều cao hiện tại hoặc bổ sung bản InBody đã xuất bản.";
    const api = createMockApi(bodyMessage);

    render(<NutritionPage api={api} canWrite />);

    const weightInput = screen.getByLabelText("Cân nặng (kg)") as HTMLInputElement;
    const heightInput = screen.getByLabelText("Chiều cao (cm)") as HTMLInputElement;
    fireEvent.change(weightInput, { target: { value: "" } });
    fireEvent.change(heightInput, { target: { value: "" } });

    fireEvent.click(screen.getByRole("button", { name: "Phân tích với AI" }));
    expect(await screen.findByText(bodyMessage)).toBeTruthy();

    fireEvent.change(weightInput, { target: { value: "56.8" } });
    expect(screen.getByText(bodyMessage)).toBeTruthy();

    fireEvent.change(heightInput, { target: { value: "163" } });
    await waitFor(() => {
      expect(screen.queryByText(bodyMessage)).toBeNull();
    });
  });

  it("renders the Macro Ring AI loader while analyzing and replaces it with results on completion", async () => {
    let resolveAnalyze!: (value: unknown) => void;
    const request = vi.fn((path: string, method = "GET") => {
      if (path === "/nutrition/analyze" && method === "POST") {
        return new Promise((resolve) => {
          resolveAnalyze = resolve;
        });
      }
      return Promise.resolve({ data: [], meta: { page: 1, limit: 15, total: 0, totalPages: 1 } });
    });

    const api = {
      request,
      save: vi.fn(),
      remove: vi.fn(),
      publish: vi.fn(),
      archive: vi.fn(),
      branchId: "branch-1",
    } as unknown as GymApi;

    render(<NutritionPage api={api} canWrite />);

    fireEvent.click(screen.getByRole("button", { name: "Phân tích với AI" }));

    const loader = await screen.findByTestId("nutrition-analyze-macro-loader");
    expect(loader).toBeTruthy();
    expect(screen.getByText("AI đang phân tích chuyển hóa & Macro")).toBeTruthy();
    expect(screen.getByText("Đọc chỉ số cơ thể & dạng thể chất")).toBeTruthy();
    expect(screen.getByText("kcal ước tính")).toBeTruthy();

    resolveAnalyze({
      bmr: 1350,
      tdee: 2025,
      targetCalories: 1700,
      macros: { protein: 120, carbs: 185, fat: 52 },
      waterLiters: 2.3,
      summary: "Phân tích hoàn tất",
      mealTiming: [],
      recommendations: [],
      warnings: [],
    });

    await waitFor(() => {
      expect(screen.queryByTestId("nutrition-analyze-macro-loader")).toBeNull();
      expect(screen.getByText("1350")).toBeTruthy();
    });
  });
});
