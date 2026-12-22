// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import MarketingAutomationSettingsPage from "./MarketingAutomationSettingsPage";
import { marketingApi, type MarketingSettings } from "../api/marketing.api";

vi.mock("../components/TemplateEditor", () => ({
  default: ({ automationType, subject }: { automationType: string; subject: string }) => (
    <div data-testid="template-editor" data-type={automationType}>{subject}</div>
  ),
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const baseSettings: MarketingSettings = {
  advanced: true,
  companyCode: "demo",
  timeZone: "Asia/Ho_Chi_Minh",
  sendTime: "08:00",
  remarketingInactiveDays: 90,
  remarketingCooldownDays: 180,
  attachInvoicePdf: false,
  thank_you: { enabled: true, channels: ["email"], subject: "Cảm ơn", html: "<p>Cảm ơn</p>" },
  birthday: { enabled: false, channels: ["email"], subject: "Sinh nhật", html: "<p>Sinh nhật</p>" },
  holiday: { enabled: false, channels: ["email"], subject: "Lễ tết", html: "<p>Lễ tết</p>" },
  remarketing: { enabled: false, channels: ["email"], subject: "Nhớ khách", html: "<p>Nhớ khách</p>" },
};

test("basic exposes only built-in email automation and cycles between two tabs", async () => {
  const settings = { ...baseSettings, advanced: false };
  vi.spyOn(marketingApi, "getSettings").mockResolvedValue({
    settings, channels: [{ channel: "email", label: "Email", implemented: true, configured: true }],
    variables: [], defaults: baseSettings,
  });
  const update = vi.spyOn(marketingApi, "updateSettings").mockResolvedValue(settings);
  render(<MarketingAutomationSettingsPage canManage />);
  const tabs = await screen.findAllByRole("tab");
  expect(tabs).toHaveLength(2);
  expect(screen.queryByTestId("template-editor")).toBeNull();
  fireEvent.keyDown(tabs[0], { key: "ArrowUp" });
  expect(document.activeElement).toBe(tabs[1]);
  fireEvent.click(screen.getByLabelText("Bật tự động"));
  fireEvent.click(screen.getByRole("button", { name: "Lưu cài đặt" }));
  await waitFor(() => expect(update).toHaveBeenCalledWith({
    sendTime: "08:00", attachInvoicePdf: false, birthday: { enabled: true }, thank_you: { enabled: true },
  }));
});

test("switches automation scenarios in master-detail layout and saves changes", async () => {
  vi.spyOn(marketingApi, "getSettings").mockResolvedValue({
    settings: baseSettings,
    channels: [
      { channel: "email", label: "Email", implemented: true, configured: false },
      { channel: "sms", label: "SMS", implemented: false, configured: false },
    ],
    variables: [],
    defaults: {
      thank_you: { subject: "", html: "" },
      birthday: { subject: "", html: "" },
      holiday: { subject: "", html: "" },
      remarketing: { subject: "", html: "" },
    },
  });
  const updateSpy = vi.spyOn(marketingApi, "updateSettings").mockImplementation(async (next) => ({ ...baseSettings, ...next } as MarketingSettings));

  render(<MarketingAutomationSettingsPage canManage />);

  await waitFor(() => {
    expect(screen.getByRole("tab", { name: /Cảm ơn sau hoá đơn/ })).toBeTruthy();
  });

  // Default panel is thank_you with PDF option and upcoming channel summary
  expect(screen.getByText("Gửi kèm hoá đơn PDF")).toBeTruthy();
  expect(screen.getByText("Sắp ra mắt: SMS")).toBeTruthy();

  // Switch to remarketing
  fireEvent.click(screen.getByRole("tab", { name: /Remarketing khách cũ/ }));
  expect(screen.getByLabelText("Không mua sau (ngày)")).toBeTruthy();
  expect(screen.queryByText("Gửi kèm hoá đơn PDF")).toBeNull();

  // Toggle enabled & save
  fireEvent.click(screen.getByLabelText("Bật tự động"));
  const saveButton = screen.getByRole("button", { name: "Lưu cài đặt" });
  expect(saveButton.hasAttribute("disabled")).toBe(false);
  fireEvent.click(saveButton);

  await waitFor(() => {
    expect(updateSpy).toHaveBeenCalledTimes(1);
  });
  expect((updateSpy.mock.calls[0][0] as MarketingSettings).remarketing?.enabled).toBe(true);
});
