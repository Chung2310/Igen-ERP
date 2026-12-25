// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { StrictMode } from "react";
import NutritionPlanStudio from "./NutritionPlanStudio";
import type { GymApi } from "./api";

afterEach(cleanup);

it("keeps AI configuration open without collapse or manual meal creation", () => {
  const api = { request: vi.fn().mockResolvedValue({ data: [] }) } as unknown as GymApi;
  const props = { api, onBack: vi.fn(), onSaved: vi.fn() };
  render(<NutritionPlanStudio key="first" {...props} initialMode="ai" />);
  expect(screen.getByText("Cấu Hình Nhu Cầu Dinh Dưỡng")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Thu gọn" })).toBeNull();
  expect(screen.queryByText("+ Tạo bữa ăn thủ công")).toBeNull();
});

it("starts meal generation once when opening AI mode for a selected customer", async () => {
  const request = vi.fn().mockResolvedValue({ title: "Thực đơn", targetCalories: 1800, dailyPlans: [] });
  const api = { request } as unknown as GymApi;
  render(<StrictMode><NutritionPlanStudio api={api} fixedCustomerId="customer-1" initialMode="ai" onBack={() => {}} onSaved={() => {}} /></StrictMode>);

  await waitFor(() => expect(request).toHaveBeenCalledWith(
    "/nutrition/generate-plan",
    "POST",
    expect.objectContaining({ customerId: "customer-1", targetCalories: undefined }),
  ));
  expect(request.mock.calls.filter(([path]) => path === "/nutrition/generate-plan")).toHaveLength(1);
});
