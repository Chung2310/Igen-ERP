// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import HRTab from "./HRTab";

const plan = vi.hoisted(() => ({ enabled: false, role: "admin" }));
vi.mock("../components/hr/PayrollTab", () => ({ default: () => <p>Quản lý kỳ lương</p> }));
vi.mock("../components/hr/EmployeePayslips", () => ({ default: () => <p>Phiếu lương cá nhân</p> }));
vi.mock("../components/hr/KanbanTab", () => ({ default: () => <p>Bảng dự án</p> }));
vi.mock("../components/hr/OrgChartTab", () => ({ default: () => <p>Sơ đồ nhân sự</p> }));
vi.mock("../context/AuthContext", () => ({ useAuth: () => ({ userProfile: { canManagePayroll: plan.enabled, canUseWorkManagement: plan.enabled, uid: "test", role: plan.role, companyCode: "SYSTEM", displayName: "Test", email: "test@example.com" }, hasPermission: () => false }) }));
vi.mock("../context/BranchContext", () => ({ useBranch: () => ({ activeBranchId: null }) }));
vi.mock("../services/authService", () => ({ authService: { getAllUsers: async () => [] }, getAccessToken: () => null }));
vi.mock("../hooks/useMediaQuery", () => ({ useIsMobile: () => false }));

describe("HR page direct link", () => {
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
  beforeEach(() => {
    plan.enabled = false;
    plan.role = "admin";
    window.history.replaceState(null, "", "/nhan-su?sub=lich");
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({ data: [] }) })));
  });

  it.each([true, false])("checks work access on direct navigation (%s)", async enabled => {
    plan.enabled = enabled;
    window.history.replaceState(null, "", "/nhan-su?sub=kanban");
    render(<HRTab />);
    await waitFor(() => expect(screen.getByText(enabled ? "Bảng dự án" : "Sơ đồ nhân sự")).toBeTruthy());
    expect(Boolean(screen.queryByRole("button", { name: "Giao việc" }))).toBe(enabled);
    expect(window.location.search.includes("kanban")).toBe(enabled);
  });

  it.each([
    [false, "admin"], [false, "employee"], [true, "admin"], [true, "employee"],
  ] as const)("limits payroll navigation by plan (%s) and role (%s)", async (enabled, role) => {
    plan.role = role;
    plan.enabled = enabled;
    window.history.replaceState(null, "", "/nhan-su?sub=payroll");
    render(<HRTab />);
    const expected = !enabled ? "Sơ đồ nhân sự" : role === "admin" ? "Quản lý kỳ lương" : "Phiếu lương cá nhân";
    expect(await screen.findByText(expected)).toBeTruthy();
    expect(Boolean(screen.queryByRole("button", { name: "Bảng lương" }))).toBe(enabled);
    expect(window.location.search.includes("payroll")).toBe(enabled);
    if (!enabled) expect(screen.queryByText(/Quản lý kỳ lương|Phiếu lương cá nhân/)).toBeNull();
  });

  it("loads the schedule from its URL without a render error", async () => {
    render(<HRTab />);
    expect(screen.queryByRole("button", { name: "Cài đặt hệ thống" })).toBeNull();
    expect(await screen.findByLabelText("Chọn ngày xem lịch", {}, { timeout: 10000 })).toBeTruthy();
  }, 20000);
});
