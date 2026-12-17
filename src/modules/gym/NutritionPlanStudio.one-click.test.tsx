// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { StrictMode } from "react";
import NutritionPlanStudio from "./NutritionPlanStudio";
import type { GymApi } from "./api";

afterEach(cleanup);

it("keeps AI across repeated collapses even if the parent falls back to manual mid-session", () => {
  const api = { request: vi.fn().mockResolvedValue({ data: [] }) } as unknown as GymApi;
  const props = { api, onBack: vi.fn(), onSaved: vi.fn() };
  const { rerender } = render(<NutritionPlanStudio key="first" {...props} initialMode="ai" />);
  rerender(<NutritionPlanStudio key="first" {...props} initialMode="manual" />);
  for (let i = 0; i < 3; i++) {
    const collapse = screen.getByRole("button", { name: "Thu gọn", expanded: true });
    expect(document.getElementById(collapse.getAttribute("aria-controls")!)).toBeTruthy();
    fireEvent.click(collapse);
    expect(screen.getByText("Sẵn sàng thiết kế thực đơn bằng AI")).toBeTruthy();
    expect(screen.getByRole("button", { name: "AI Sinh Thực Đơn Ngay" })).toBeTruthy();
    expect(screen.queryByText("+ Tạo bữa ăn thủ công")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Nhu cầu dinh dưỡng", expanded: false }));
  }
  rerender(<NutritionPlanStudio key="second" {...props} initialMode="manual" />);
  expect(screen.getByText("Chưa có bữa ăn nào")).toBeTruthy();
  expect(screen.getByText("+ Tạo bữa ăn thủ công")).toBeTruthy();
  expect(screen.queryByText("AI Sinh Thực Đơn Ngay")).toBeNull();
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
