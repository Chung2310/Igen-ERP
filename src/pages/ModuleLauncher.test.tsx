// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import ModuleLauncher from "./ModuleLauncher";
import { getAvailableMenuItems } from "./Sidebar";

vi.mock("./Header", () => ({ default: ({ variant }: { variant: string }) => <div data-testid="launcher-controls">{variant}</div> }));

vi.mock("../context/AuthContext", () => ({
  useAuth: () => ({
    userProfile: {
      role: "admin",
      companyCode: "TEST",
      enabledModules: ["student", "worker", "hr", "finance", "resource", "chat", "marketing", "social-marketing", "omni-inbox", "company-knowledge"],
      permissions: ["*"],
    },
    hasPermission: () => true,
    logout: vi.fn(),
  }),
}));

afterEach(cleanup);

describe("ModuleLauncher", () => {
  it("shows only the AI room in the Full plan quick menu even when listing locked modules", () => {
    const items = getAvailableMenuItems({ role: "admin", enabledModules: ["marketing", "social-marketing"] } as any, () => true, true);
    expect(items.find(item => item.label === "CHIẾN DỊCH NỘI DUNG")?.locked).toBe(false);
    expect(items.some(item => item.label === "MARKETING")).toBe(false);
  });

  it("keeps Marketing automation available for tenants without content campaigns", () => {
    const items = getAvailableMenuItems({ role: "admin", enabledModules: ["marketing"], permissions: ["*"] } as any, () => true);
    expect(items.some((item) => item.label === "MARKETING")).toBe(true);
    expect(items.some((item) => item.label === "CHIẾN DỊCH NỘI DUNG")).toBe(false);
  });

  it("shows every enabled business area and omits disabled tenant modules", () => {
    render(<ModuleLauncher />);
    expect(screen.getByTestId("launcher-controls").textContent).toBe("launcher");
    expect(screen.getByRole("link", { name: "Học viên" }).getAttribute("href")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Lao động" }).getAttribute("href")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Bán lẻ" })).toBeNull();
    expect(screen.getByRole("link", { name: "CRM" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Phòng Marketing AI" }).getAttribute("href")).toBe("/chien-dich-noi-dung");
    expect(screen.queryByRole("link", { name: "Marketing tự động" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Gói AI & lượt sử dụng" })).toBeNull();
    expect(screen.getByRole("link", { name: "Nhân sự" }).querySelector('.module-launcher-icon-tile')?.className).not.toContain('bg-');
    for (const name of ["iGen Drive", "Cài đặt chung", "Trò chuyện"]) {
      expect(screen.getByRole("link", { name }).getAttribute("href")).toBeTruthy();
    }
    expect(Array.from(screen.getByRole("list", { name: "Danh sách phân hệ" }).querySelectorAll("[data-default] a")).map((link) => link.textContent)).toEqual([
      "Trò chuyện", "Tổng quan", "Cài đặt chung", "iGen Drive",
    ]);
    expect(screen.getAllByRole("link").length).toBeGreaterThan(5);
    expect(screen.queryByRole("link", { name: "Tài khoản" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Hệ thống" })).toBeNull();
  });
  it.each(["user", "admin", "superadmin"])("provides one shared settings entry for %s", (role) => {
    const items = getAvailableMenuItems({ role, enabledModules: [] } as any, () => false);
    expect(items.filter(item => item.group === "system").map(item => [item.label, item.title, item.locked])).toEqual([
      ["CÀI ĐẶT", "Cài đặt chung", undefined],
    ]);
  });
});
