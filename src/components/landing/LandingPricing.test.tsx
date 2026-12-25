// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { LandingPricing } from "./LandingPricing";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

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

it("shows the standard Basic monthly and annual prices for the default scale", () => {
  render(<LandingPricing />);
  expect(screen.getByText("750.000")).toBeTruthy();
  expect(screen.getByText("Tổng 9.000.000 đ / 12 tháng")).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Nhân sự"), { target: { value: "11" } });
  expect(screen.queryByText("Tổng 9.000.000 đ / 12 tháng")).toBeNull();
});

it("lets the purchaser set a password in the checkout popup if the email fails", async () => {
  const save = vi.fn();
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    const body = init?.body ? JSON.parse(String(init.body)) : {};
    if (url.endsWith("/initial-password")) {
      save(body);
      return Response.json({ data: { accountPasswordSet: true } });
    }
    return Response.json({ data: {
      orderCode: 12345678, token: "status-only", setupToken: "one-time", customer: body.customer,
      transferContent: "IGERP012345ABCDEF", amountVnd: 9_000_000, qrImage: "data:image/png;base64,AA==",
      status: "activated", accountSetupEmailStatus: "failed", accountPasswordSet: false,
    } });
  });
  render(<LandingPricing />);
  fireEvent.click(screen.getAllByRole("button", { name: "Mua ngay" })[0]);
  fireEvent.submit(screen.getByRole("button", { name: /Tạo mã QR chuyển khoản/ }).closest("form")!);
  const password = await screen.findByLabelText("Mật khẩu mới");
  fireEvent.change(password, { target: { value: "example-password" } });
  const submit = screen.getByRole("button", { name: "Lưu mật khẩu" });
  fireEvent.submit(submit.closest("form")!);
  expect(screen.getByRole("alert").textContent).toContain("chưa khớp");
  expect(save).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText("Nhập lại mật khẩu"), { target: { value: "example-password" } });
  fireEvent.click(submit);
  expect(await screen.findByRole("link", { name: "Đến trang đăng nhập" })).toBeTruthy();
  expect(save).toHaveBeenCalledWith({ setupToken: "one-time", password: "example-password" });
  expect(screen.queryByLabelText("Mật khẩu mới")).toBeNull();
});
