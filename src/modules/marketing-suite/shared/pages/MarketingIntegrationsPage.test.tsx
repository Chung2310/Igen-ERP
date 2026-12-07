// @vitest-environment jsdom
import React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import MarketingIntegrationsPage from "./MarketingIntegrationsPage";

vi.mock("../context/AuthContext", () => ({ useAuth: () => ({ userProfile: { role: "admin" } }) }));
vi.mock("../components/settings/CompanyIntegrationsTab", () => ({ default: function CompanyTab() {
  const [broken, setBroken] = React.useState(false);
  if (broken) throw new Error("Lỗi dữ liệu tích hợp Facebook");
  return <button type="button" onClick={() => setBroken(true)}>Facebook</button>;
} }));
afterEach(cleanup);

it("keeps the Marketing page available when the company integration form fails to render", () => {
  const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    render(<MarketingIntegrationsPage />);
    fireEvent.click(screen.getByRole("button", { name: "Facebook" }));
    expect(screen.getByRole("alert").textContent).toContain("Lỗi dữ liệu tích hợp Facebook");
    expect(screen.getByRole("heading", { name: "Kết nối mạng xã hội" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Thử lại" })).toBeTruthy();
  } finally {
    consoleSpy.mockRestore();
  }
});

it("shows only company social integrations without personal or general settings tabs", () => {
  render(<MarketingIntegrationsPage />);

  expect(screen.getByRole("button", { name: "Facebook" })).toBeDefined();
  expect(screen.queryByRole("button", { name: "MXH Cá nhân" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Cấu hình tích hợp" })).toBeNull();
});
