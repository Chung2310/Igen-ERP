// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import PricingPage from "./PricingPage";

const originalMatchMedia = window.matchMedia;

afterEach(() => {
  cleanup();
  if (originalMatchMedia) Object.defineProperty(window, "matchMedia", { configurable: true, value: originalMatchMedia });
  else Reflect.deleteProperty(window, "matchMedia");
});

it("shows the pricing calculator and plan cards on its own page", () => {
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: vi.fn(() => ({ matches: true } as MediaQueryList)),
  });
  const { container } = render(<PricingPage />);

  expect(screen.getByRole("heading", { name: /Bảng giá iGen ERP/ })).not.toBeNull();
  expect(screen.getByLabelText("Nhân sự")).not.toBeNull();
  expect(screen.getByRole("heading", { name: "Cơ bản" })).not.toBeNull();
  expect(screen.getByRole("heading", { name: "Nâng cao" })).not.toBeNull();
  expect(screen.getByRole("heading", { name: "Toàn diện" })).not.toBeNull();
  expect(screen.getByRole("link", { name: "Báo giá 1-1" })).not.toBeNull();
  expect(container.querySelector("header")).not.toBeNull();
  expect(container.querySelector("footer")).not.toBeNull();
  expect(screen.getByRole("link", { name: /IGEN ERP/i }).getAttribute("href")).toBe("/");
  expect(screen.getByRole("link", { name: "Bảng giá" }).getAttribute("href")).toBe("/bang-gia");

  const employeesInput = screen.getByLabelText("Nhân sự");
  fireEvent.change(employeesInput, { target: { value: "4" } });
  const buyButtons = screen.getAllByRole("button", { name: /Mua ngay/i });
  expect(buyButtons.length).toBeGreaterThanOrEqual(3);
  for (const btn of buyButtons) {
    expect((btn as HTMLButtonElement).disabled).toBe(true);
  }

  fireEvent.change(employeesInput, { target: { value: "7" } });
  for (const btn of screen.getAllByRole("button", { name: /Mua ngay/i })) {
    expect((btn as HTMLButtonElement).disabled).toBe(false);
  }
});
