import { afterEach, expect, it, vi } from "vitest";
import { rolePermissionService } from "./rolePermissionService";

vi.mock("./authService", () => ({ getAccessToken: () => "test" }));
afterEach(() => { vi.unstubAllGlobals(); });

it("loads all custom roles across pages within the selected company", async () => {
  const fetch = vi.fn().mockResolvedValueOnce(Response.json({ total: 2, data: [{ role: "one" }] }))
    .mockResolvedValueOnce(Response.json({ total: 2, data: [{ role: "two" }] }));
  vi.stubGlobal("fetch", fetch);
  const result = await rolePermissionService.getRolePermissions("ERP");
  expect(result.data.map(item => item.role)).toEqual(["one", "two"]);
  expect(fetch.mock.calls[1][0]).toContain("companyCode=ERP&page=2");
});

it("keeps the server's fixed-role policy even when no overrides exist", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ fixedRoles: true, data: [] })));
  expect(await rolePermissionService.getRolePermissions("ERP")).toEqual({ fixedRoles: true, data: [] });
});
