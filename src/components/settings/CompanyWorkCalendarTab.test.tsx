// @vitest-environment jsdom
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import CompanyWorkCalendarTab from "./CompanyWorkCalendarTab";

vi.mock("../../pages/Toast", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

afterEach(() => cleanup());

describe("CompanyWorkCalendarTab", () => {
  beforeEach(() => {
    localStorage.setItem("accessToken", "token");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => ({ data: [
      { _id: "1", date: "2026-04-30", name: "Ngày Chiến thắng", dayType: "holiday", source: "system", sourceYear: 2026, isApplied: true },
    ] }) }));
  });

  it("shows generated days as system-owned and exposes the apply control", async () => {
    render(<CompanyWorkCalendarTab />);
    await waitFor(() => expect(screen.getByText("Ngày Chiến thắng")).toBeTruthy());
    expect(screen.getByText("Hệ thống")).toBeTruthy();
    expect((screen.getByRole("checkbox", { name: "Áp dụng Ngày Chiến thắng" }) as HTMLInputElement).checked).toBe(true);
    expect(screen.queryByRole("button", { name: "Sửa Ngày Chiến thắng" })).toBeNull();
  });

  it("allows selecting the 2028 holiday calendar", async () => {
    render(<CompanyWorkCalendarTab />);
    await waitFor(() => expect(screen.getByRole("button", { name: "Năm lịch" })).toBeTruthy());

    fireEvent.click(screen.getByRole("button", { name: "Năm lịch" }));
    fireEvent.click(screen.getByRole("option", { name: "2028" }));

    expect(screen.getByRole("button", { name: "Năm lịch" }).textContent).toContain("2028");
    expect(screen.getByText(/phương án dự kiến/i)).toBeTruthy();
    await waitFor(() => expect(fetch).toHaveBeenCalledWith(
      "/api/v1/timekeeping/work-calendar?year=2028&appliedOnly=false",
      expect.objectContaining({ headers: expect.objectContaining({ Authorization: "Bearer token" }) }),
    ));
  });
});
