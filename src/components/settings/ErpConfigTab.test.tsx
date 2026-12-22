// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import ErpConfigTab from "./ErpConfigTab";

const profile = vi.hoisted(() => ({ role: "admin", canUseAdvancedErpConfig: false, canUseCompanyCommunications: false }));
vi.mock("../../context/AuthContext", () => ({ useAuth: () => ({ userProfile: profile, hasPermission: () => true }) }));
vi.mock("../../pages/Toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("./CompanySmtpSettingsTab", () => ({ default: () => <p>SMTP</p> }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it.each(["basic", "advanced", "complete"])("saves GPS and sends only permitted settings on %s", async plan => {
  profile.canUseAdvancedErpConfig = plan === "complete";
  profile.canUseCompanyCommunications = plan !== "basic";
  const gps = { latitude: 10, longitude: 106, allowedRadius: 100, addressName: "A" };
  const api = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ data: { ...gps, checkInLimit: "8:00", annualLeaveDays: 15 } }) });
  vi.stubGlobal("fetch", api);
  render(<ErpConfigTab />);
  const save = await screen.findByRole("button", { name: "Lưu cấu hình" });
  expect(Boolean(screen.queryByText("Cấu hình email"))).toBe(plan !== "basic");
  expect(Boolean(screen.queryByLabelText(/Check-in/))).toBe(plan === "complete");
  if (plan === "complete") fireEvent.change(screen.getByLabelText("Số ngày phép năm"), { target: { value: "0" } });
  else expect(screen.queryByLabelText("Số ngày phép năm")).toBeNull();
  fireEvent.click(save);
  await waitFor(() => expect(api).toHaveBeenCalledTimes(2));
  const payload = JSON.parse(api.mock.calls[1][1].body);
  if (plan === "complete") expect(payload).toMatchObject({ ...gps, annualLeaveDays: 0, checkInLimit: "08:00", workingDays: [1,2,3,4,5] });
  else expect(payload).toEqual(gps);
});
