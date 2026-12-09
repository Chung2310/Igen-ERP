// @vitest-environment jsdom
import { afterEach, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { LandingPricing } from "./LandingPricing";

afterEach(cleanup);

it("hides the employee range hint visually while preserving accessible validation", () => {
  render(<LandingPricing />);

  const employees = screen.getByLabelText("Nhân sự");
  fireEvent.change(employees, { target: { value: "4" } });

  const error = document.getElementById("pricing-error-employees");
  expect(employees.getAttribute("aria-invalid")).toBe("true");
  expect(employees.getAttribute("aria-describedby")).toBe("pricing-error-employees");
  expect(error?.textContent).toBe("Nhập số nguyên từ 5 đến 300.");
  expect(error?.classList.contains("sr-only")).toBe(true);
  expect(screen.queryByRole("button", { name: /Khôi phục quy mô mẫu/ })).toBeNull();
});
