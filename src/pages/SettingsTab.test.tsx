// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import SettingsTab, { LegacyAccountSettings } from "./SettingsTab";

const mocks = vi.hoisted(() => ({ role: "admin", admin: vi.fn() }));
vi.mock("../context/AuthContext", () => ({ useAuth: () => ({ userProfile: { role: mocks.role, displayName: "Người dùng", email: "test@example.com" }, uploadAvatar: vi.fn() }) }));
vi.mock("../components/settings/ProfileTab", () => ({ default: () => <p>Nội dung hồ sơ</p> }));
vi.mock("../components/settings/SecurityTab", () => ({ default: () => <p>Bảo mật tài khoản</p> }));
vi.mock("../components/settings/ErpConfigTab", () => ({ default: () => <p>Nội dung ERP</p> }));
vi.mock("./UserAdminTab", () => ({ default: ({ section }: { section: string }) => { mocks.admin(section); return <p>Quản trị: {section}</p>; } }));
vi.mock("../components/common/ModuleNavigation", () => ({
  ModuleNavigation: ({ children, label }: any) => <nav aria-label={label}>{children}</nav>,
  ModuleNavigationButton: ({ children, active, onClick }: any) => <button type="button" aria-current={active ? "page" : undefined} onClick={onClick}>{children}</button>,
}));

beforeEach(() => { mocks.role = "admin"; mocks.admin.mockClear(); window.history.replaceState(null, "", "/cai-dat"); });
afterEach(cleanup);

it.each(["admin", "superadmin"])("opens account management and roles within general settings for %s", async (role) => {
  mocks.role = role;
  render(<SettingsTab />);
  expect(await screen.findByText("Nội dung hồ sơ")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Danh sách tài khoản" }));
  expect(await screen.findByText("Quản trị: users")).toBeTruthy();
  expect(window.location.search).toBe("?sub=tai-khoan");
  fireEvent.click(screen.getByRole("button", { name: "Vai trò và phân quyền" }));
  expect(await screen.findByText("Quản trị: roles")).toBeTruthy();
  expect(window.location.search).toBe("?sub=phan-quyen");
  fireEvent.click(screen.getByRole("button", { name: "Cấu hình ERP" }));
  expect(await screen.findByText("Nội dung ERP")).toBeTruthy();
  expect(screen.queryByText("Quản trị: roles")).toBeNull();
});

it.each(["tai-khoan", "phan-quyen"])("does not load administration for ordinary users opening ?sub=%s", async (slug) => {
  mocks.role = "user";
  window.history.replaceState(null, "", `/cai-dat?sub=${slug}`);
  render(<SettingsTab />);
  expect(screen.queryByRole("button", { name: "Danh sách tài khoản" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Vai trò và phân quyền" })).toBeNull();
  expect(screen.getByRole("alert").textContent).toContain("không có quyền");
  expect(mocks.admin).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Hồ sơ cá nhân" }));
  expect(await screen.findByText("Nội dung hồ sơ")).toBeTruthy();
});

it("restores the roles section from its direct URL", async () => {
  window.history.replaceState(null, "", "/cai-dat?sub=phan-quyen");
  render(<SettingsTab />);
  expect(await screen.findByText("Quản trị: roles")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Vai trò và phân quyền" }).getAttribute("aria-current")).toBe("page");
});

it("keeps the legacy account URL opening the merged settings with all sections", async () => {
  window.history.replaceState(null, "", "/quan-tri-user");
  render(<LegacyAccountSettings />);
  expect(await screen.findByText("Quản trị: users")).toBeTruthy();
  expect(screen.getByRole("navigation", { name: "Mục Cài đặt chung" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Hồ sơ cá nhân" }));
  expect(await screen.findByText("Nội dung hồ sơ")).toBeTruthy();
});
