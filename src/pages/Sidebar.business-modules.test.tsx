// @vitest-environment jsdom
import React from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import Sidebar, { getAvailableMenuItems } from "./Sidebar";
import { APP_ROUTES } from "../router/route-config";

vi.mock("../context/AuthContext", () => ({
  useAuth: () => ({
    userProfile: {
      role: "admin",
      enabledModules: ["student", "worker", "hr", "finance"],
      businessType: "labor",
      permissions: ["*"],
    },
    hasPermission: () => true,
  }),
}));

vi.mock("../hooks/useMediaQuery", () => ({ useIsMobile: () => false }));

afterEach(cleanup);

describe("Sidebar business modules", () => {
  it("shows both enabled modules regardless of legacy business type", () => {
    render(<Sidebar activeTab="TỔNG QUAN" setActiveTab={vi.fn()} mobileOpen onMobileClose={vi.fn()} />);

    expect(screen.getByText("Lao động")).toBeTruthy();
    expect(screen.getByText("Học viên")).toBeTruthy();
  });

  it("shows Finance when the tenant enables the module", () => {
    render(<Sidebar activeTab="TỔNG QUAN" setActiveTab={vi.fn()} mobileOpen onMobileClose={vi.fn()} />);
    expect(screen.getByText("Tài chính")).toBeTruthy();
  });

  it("keeps disabled modules visible only for the detailed menu and distinguishes missing permission", () => {
    const profile = { role: "employee", enabledModules: ["hr"], permissions: [] } as unknown as Parameters<typeof getAvailableMenuItems>[0];
    const compact = getAvailableMenuItems(profile, () => false);
    const detailed = getAvailableMenuItems(profile, () => false, true);

    expect(compact.some((item) => item.label === "BÁN LẺ")).toBe(false);
    expect(detailed.find((item) => item.label === "BÁN LẺ")).toMatchObject({ locked: true, lockReason: "module" });
    expect(detailed.find((item) => item.label === "NHÂN SỰ")).toMatchObject({ locked: true, lockReason: "permission" });
  });

  it("shows social integrations when an enabled marketing module and permission are present", () => {
    const profile = { role: "admin", enabledModules: ["social-marketing", "omni-inbox"], permissions: ["*"] } as unknown as Parameters<typeof getAvailableMenuItems>[0];
    const item = (items: ReturnType<typeof getAvailableMenuItems>) => items.find((entry) => entry.label !== "MARKETING" && entry.label.endsWith("MARKETING"));
    const compactItem = item(getAvailableMenuItems(profile, () => true));
    const detailedItem = item(getAvailableMenuItems(profile, () => true, true));
    const route = APP_ROUTES.find((entry) => entry.tab !== "MARKETING" && entry.tab.endsWith("MARKETING"));

    expect(compactItem).toBeTruthy();
    expect(detailedItem).toBeTruthy();
    expect(route?.canAccess?.(profile)).toBe(true);

    const disabledProfile = { role: "admin", enabledModules: [], permissions: ["*"] } as unknown as Parameters<typeof getAvailableMenuItems>[0];
    expect(item(getAvailableMenuItems(disabledProfile, () => true))).toBeUndefined();
    expect(item(getAvailableMenuItems(disabledProfile, () => true, true))).toMatchObject({ locked: true, lockReason: "module" });
    expect(route?.canAccess?.(disabledProfile)).toBe(false);
  });

  it("allows company admins to open the enabled Legal Reference module", () => {
    const profile = { role: "admin", enabledModules: ["legal-reference"], permissions: [] } as unknown as Parameters<typeof getAvailableMenuItems>[0];
    const legalMenuItem = getAvailableMenuItems(profile, () => false).find((item) => item.label === "VĂN BẢN PHÁP LUẬT");

    expect(legalMenuItem).toMatchObject({ locked: false });
  });
});
