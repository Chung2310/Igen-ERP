// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import WorkShiftsTab from "./WorkShiftsTab";

vi.mock("../../pages/Toast", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

beforeEach(() => {
  vi.stubGlobal("localStorage", { getItem: vi.fn(() => "test-token") });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("chọn nhanh nhân viên để phân ca", () => {
  it("chọn giờ theo định dạng 24 giờ trong popup thêm ca", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({
      ok: true,
      json: async () => ({ data: [] }),
    })));

    render(<WorkShiftsTab />);
    fireEvent.click(await screen.findByRole("button", { name: "Thêm ca" }));
    const startTime = screen.getByRole("button", { name: "Giờ bắt đầu" });
    fireEvent.click(startTime);
    fireEvent.click(screen.getByRole("button", { name: "Giờ 09" }));
    fireEvent.click(screen.getByRole("button", { name: "Phút 30" }));
    expect(startTime.textContent).toContain("09:30");
  });

  it("chọn tất cả hoặc chỉ nhân viên chưa có ca", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => ({
      ok: true,
      json: async () => ({ data: url.includes("shift-assignments") ? [
        { _id: "a", displayName: "An", email: "an@example.com" },
        { _id: "b", displayName: "Bình", email: "binh@example.com", assignment: { shiftId: "shift-1", effectiveFrom: "2026-11-01", daysOfWeek: [1] } },
        { _id: "c", displayName: "Chi", email: "chi@example.com" },
      ] : [{ _id: "shift-1", name: "Ca sáng", isActive: true }] }),
    })));

    render(<WorkShiftsTab />);
    const selectAll = await screen.findByRole("button", { name: "Chọn tất cả (3)" });
    const checkbox = (name: string) => screen.getByRole("checkbox", { name: new RegExp(name) }) as HTMLInputElement;

    fireEvent.click(screen.getByRole("button", { name: "Chọn chưa có ca (2)" }));
    await waitFor(() => {
      expect(checkbox("An").checked).toBe(true);
      expect(checkbox("Bình").checked).toBe(false);
      expect(checkbox("Chi").checked).toBe(true);
    });

    fireEvent.click(selectAll);
    expect(checkbox("Bình").checked).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Bỏ chọn" }));
    expect(checkbox("An").checked).toBe(false);
    expect(checkbox("Bình").checked).toBe(false);
    expect(checkbox("Chi").checked).toBe(false);
  });

  it("mở hộp thoại xác nhận và gọi API xóa ca làm việc", async () => {
    let shifts = [{ _id: "shift-1", code: "CA1", name: "Ca sáng", color: "#4F46E5", startTime: "08:00", endTime: "17:00", crossesMidnight: false, workingDays: [1, 2, 3, 4, 5], allowedLateMinutes: 0, allowedEarlyLeaveMinutes: 0, isDefault: false, isActive: true }];
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === "DELETE" && url === "/api/v1/timekeeping/shifts/shift-1") {
        shifts = [];
        return { ok: true, json: async () => ({ status: "success" }) };
      }
      return {
        ok: true,
        json: async () => ({ data: url.includes("shift-assignments") ? [] : shifts }),
      };
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<WorkShiftsTab />);
    fireEvent.click(await screen.findByRole("button", { name: "Xóa ca Ca sáng" }));
    expect(screen.getByRole("heading", { name: "Xóa ca làm việc?" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Xóa ca" }));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/v1/timekeeping/shifts/shift-1",
        expect.objectContaining({ method: "DELETE" }),
      );
      expect(screen.queryByRole("heading", { name: "Xóa ca làm việc?" })).toBeNull();
    });
  });

  it("hiển thị lỗi ngay trong hộp thoại khi ca đang được phân cho nhân viên", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === "DELETE") {
        return { ok: false, json: async () => ({ message: "Ca đang được phân cho nhân viên. Hãy ngừng sử dụng ca thay vì xóa." }) };
      }
      return {
        ok: true,
        json: async () => ({
          data: url.includes("shift-assignments") ? [] : [
            { _id: "shift-1", code: "CA1", name: "Ca sáng", color: "#4F46E5", startTime: "08:00", endTime: "17:00", crossesMidnight: false, workingDays: [1, 2, 3, 4, 5], allowedLateMinutes: 0, allowedEarlyLeaveMinutes: 0, isDefault: false, isActive: true },
          ],
        }),
      };
    }));

    render(<WorkShiftsTab />);
    fireEvent.click(await screen.findByRole("button", { name: "Xóa ca Ca sáng" }));
    fireEvent.click(screen.getByRole("button", { name: "Xóa ca" }));

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Ca đang được phân cho nhân viên");
  });
});
