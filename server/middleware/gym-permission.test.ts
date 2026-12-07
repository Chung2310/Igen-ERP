import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { UserModel } from "../model/user.model";
import { RolePermissionModel } from "../model/role-permission.model";
import { getEffectivePermissions, hasAnyPermission } from "./auth";
import { resolveModuleAccess } from "./require-module";
import { APP_ROUTES } from "../../src/router/route-config";
import { resolveEnabledTab } from "../../src/config/modules";

beforeEach(() => {
  vi.spyOn(UserModel, "findById").mockReturnValue({ select: () => ({ lean: async () => ({ permissions: [] }) }) } as any);
  vi.spyOn(RolePermissionModel, "findOne").mockReturnValue({ lean: async () => null } as any);
});
afterEach(() => vi.restoreAllMocks());

it("lets the default company administrator open an enabled Gym and read/manage its data", async () => {
  const permissions = await getEffectivePermissions("admin-1", "admin", "GYM");
  const user = { role: "admin", companyCode: "GYM", permissions: [...permissions] };
  expect(resolveModuleAccess(user, "gym", ["gym"])).toBe(true);
  expect(resolveEnabledTab("GYM", ["gym"])).toBe("GYM");
  expect(APP_ROUTES.find(route => route.tab === "GYM")?.canAccess?.(user as any)).toBe(true);
  expect(hasAnyPermission(permissions, ["gym:read"])).toBe(true);
  expect(hasAnyPermission(permissions, ["gym:manage"])).toBe(true);
});

it("still blocks Gym when the company has not enabled it", async () => {
  expect(resolveModuleAccess({ role: "admin", companyCode: "GYM" }, "gym", ["hr"])).toBe(false);
  expect(resolveEnabledTab("GYM", ["hr"])).toBe("TỔNG QUAN");
});

it("preserves explicitly configured role permissions", async () => {
  vi.mocked(RolePermissionModel.findOne).mockReturnValue({ lean: async () => ({ permissions: ["hr:read"] }) } as any);
  const permissions = await getEffectivePermissions("admin-1", "admin", "GYM");
  expect(hasAnyPermission(permissions, ["gym:read", "gym:manage"])).toBe(false);
});

it("lets legacy company admins with access management use an enabled Gym", async () => {
  vi.mocked(RolePermissionModel.findOne).mockReturnValue({ lean: async () => ({ permissions: ["access:manage"] }) } as any);
  const permissions = await getEffectivePermissions("admin-1", "admin", "GYM");
  expect(hasAnyPermission(permissions, ["gym:manage"])).toBe(true);
});

it("gives a PT Gym permissions without access to unrelated modules", async () => {
  const permissions = await getEffectivePermissions("pt-1", "pt", "GYM");
  expect(hasAnyPermission(permissions, ["gym:read"])).toBe(true);
  expect(hasAnyPermission(permissions, ["gym:manage"])).toBe(true);
  expect(hasAnyPermission(permissions, ["access:manage", "people:manage"])).toBe(false);
});

it("does not grant ordinary staff access just because Gym is enabled", async () => {
  const permissions = await getEffectivePermissions("user-1", "user", "GYM");
  expect(hasAnyPermission(permissions, ["gym:read", "gym:manage"])).toBe(false);
});
