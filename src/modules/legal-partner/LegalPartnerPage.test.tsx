// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import LegalPartnerPage from "./LegalPartnerPage";

const auth = vi.hoisted(() => ({ manage: false, profile: { role: "user", uid: "a" } }));
vi.mock("../../context/AuthContext", () => ({
  useAuth: () => ({ userProfile: auth.profile, hasPermission: (key: string) => auth.manage && key === "legal-partner:manage" }),
}));
vi.mock("../../context/BranchContext", () => ({
  useBranch: () => ({ activeBranchId: "branch-a" }),
  useBranchOptional: () => ({ activeBranchId: "branch-a" }),
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it.each([390, 768, 1440])("loads only the legal branch directory at %i px", async width => {
  auth.manage = width !== 768;
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query === "(max-width: 767px)" && width < 768,
    addEventListener: vi.fn(), removeEventListener: vi.fn(),
  }));
  const fetchData = vi.fn(async (_url: URL, _options: RequestInit) => Response.json({
    success: true, partners: [{ _id: "id", name: "Công ty A", phone: "0912345678", isActive: true,
      referredStudentsCount: 2, totalReferredTuition: 1000000, totalCommission: 50000, totalPaid: 0, unpaidBalance: 50000 }],
  }));
  vi.stubGlobal("fetch", fetchData);
  render(<LegalPartnerPage />);
  await screen.findByText("Công ty A");
  const [url, options] = fetchData.mock.calls[0];
  expect(String(url)).toContain("/api/v1/legal-partners");
  expect(new Headers(options.headers).get("x-branch-id")).toBe("branch-a");
  expect(screen.queryByRole("button", { name: /thêm đối tác/i }) !== null).toBe(auth.manage);
  expect(document.body.textContent).not.toMatch(/học viên|học phí/i);
});
