// @vitest-environment jsdom
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CreateCalendarEventModal } from "./CreateCalendarEventModal";

vi.mock("../../services/authService", () => ({ getAccessToken: () => "token" }));
vi.mock("../../pages/Toast", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

const profile = { uid: "u1", displayName: "Nguyễn An", email: "an@example.com" } as any;

describe("CreateCalendarEventModal", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({ status: "success", data: { _id: "ev1" } }) })));
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("báo lỗi khi chưa nhập tên sự kiện", async () => {
    render(
      <CreateCalendarEventModal
        isOpen
        onClose={vi.fn()}
        onSuccess={vi.fn()}
        initialDate={new Date("2026-12-04T00:00:00")}
        selectedCompanyCode="IGEN"
        userProfile={profile}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Tạo sự kiện" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Vui lòng nhập tên sự kiện");
  });

  it("gửi payload tạo sự kiện có tên sự kiện, địa điểm và mô tả", async () => {
    const onSuccess = vi.fn();
    const onClose = vi.fn();
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => ({ ok: true, json: async () => ({ status: "success", data: { _id: "ev1" } }) }));
    vi.stubGlobal("fetch", fetchMock);

    render(
      <CreateCalendarEventModal
        isOpen
        onClose={onClose}
        onSuccess={onSuccess}
        initialDate={new Date("2026-12-04T00:00:00")}
        selectedCompanyCode="IGEN"
        userProfile={profile}
      />,
    );

    fireEvent.change(screen.getByLabelText(/Tên sự kiện/i), { target: { value: "Họp tổng kết quý 4" } });
    fireEvent.change(screen.getByLabelText("Địa điểm"), { target: { value: "Phòng họp tầng 3" } });
    fireEvent.change(screen.getByLabelText("Mô tả"), { target: { value: "Tổng kết KPI và kế hoạch mới" } });
    fireEvent.click(screen.getByRole("button", { name: "Tạo sự kiện" }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/v1/crud/hr-calendar-events",
        expect.objectContaining({ method: "POST" }),
      );
      expect(onSuccess).toHaveBeenCalledTimes(1);
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    const body = JSON.parse((fetchMock.mock.calls[0][1] as RequestInit).body as string);
    expect(body).toMatchObject({
      companyCode: "IGEN",
      type: "event",
      title: "Họp tổng kết quý 4",
      location: "Phòng họp tầng 3",
      description: "Tổng kết KPI và kế hoạch mới",
      creatorId: "u1",
      status: "active",
    });
  });

  it("đóng modal khi nhấn phím Escape", () => {
    const onClose = vi.fn();
    render(
      <CreateCalendarEventModal
        isOpen
        onClose={onClose}
        onSuccess={vi.fn()}
        initialDate={new Date("2026-12-04T00:00:00")}
        selectedCompanyCode="IGEN"
        userProfile={profile}
      />,
    );

    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
