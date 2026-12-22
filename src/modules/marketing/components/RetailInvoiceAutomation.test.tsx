// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { marketingApi, type MarketingSettings } from "../api/marketing.api";
import { broadcastApi } from "../api/broadcast.api";
import { NotificationComposer } from "../pages/MarketingNotificationsPage";
import { RetailInvoiceAutomation } from "./RetailInvoiceAutomation";

const settings: MarketingSettings = {
  advanced: true,
  companyCode: "ACME", timeZone: "Asia/Ho_Chi_Minh", sendTime: "08:00", attachInvoicePdf: false,
  remarketingInactiveDays: 90, remarketingCooldownDays: 180,
  thank_you: { enabled: false, channels: ["email"], subject: "Cảm ơn {{customerName}}", html: "<p>Đơn {{orderCode}}</p>" },
  birthday: { enabled: true, channels: ["email"], subject: "Sinh nhật", html: "<p>Chúc mừng</p>" },
  holiday: { enabled: false, channels: ["email"], subject: "Lễ Tết", html: "<p>Lễ Tết</p>" },
  remarketing: { enabled: false, channels: ["email"], subject: "Nhắc khách", html: "<p>Nhắc khách</p>" },
};
beforeEach(() => {
  vi.spyOn(marketingApi, "getSettings").mockResolvedValue({ settings, channels: [], variables: [], defaults: {} as never });
  let current = settings;
  vi.spyOn(marketingApi, "updateSettings").mockImplementation(async input => {
    current = {
      ...current,
      ...input,
      birthday: { ...current.birthday, ...input.birthday },
      thank_you: { ...current.thank_you, ...input.thank_you },
    };
    return current;
  });
  vi.spyOn(broadcastApi, "audience").mockResolvedValue({ total: 0, sendable: 0, skipped: 0 });
  vi.spyOn(broadcastApi, "list").mockResolvedValue([]);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

test("shows the compact controls only inside the selected retail thank-you template", async () => {
  render(<NotificationComposer source="retail" branchId="b1" canManage invoiceAutomationAccess={{ canManage: true }} />);
  expect(marketingApi.getSettings).not.toHaveBeenCalled();
  expect(screen.queryByText("Tự gửi email sau khi xuất hóa đơn")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Cảm ơn sau hóa đơn" }));
  const automatic = await screen.findByRole("checkbox", { name: "Tự động gửi email sau khi xuất hóa đơn" });
  fireEvent.click(automatic);
  await waitFor(() => expect((automatic as HTMLInputElement).checked).toBe(true));
  expect(marketingApi.updateSettings).toHaveBeenLastCalledWith({ thank_you: { ...settings.thank_you, enabled: true, channels: ["email"] } });
  fireEvent.click(screen.getByRole("checkbox", { name: "Gửi kèm hóa đơn PDF" }));
  await waitFor(() => expect(marketingApi.updateSettings).toHaveBeenLastCalledWith({ attachInvoicePdf: true }));
  expect((automatic as HTMLInputElement).checked).toBe(true);
  expect(screen.queryByRole("button", { name: "Lưu cài đặt" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Ưu đãi" }));
  expect(screen.queryByRole("checkbox", { name: "Tự động gửi email sau khi xuất hóa đơn" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Cảm ơn sau hóa đơn" }));
  expect(marketingApi.getSettings).toHaveBeenCalledTimes(1);
});

test("keeps stored values after a save error and allows retry without sending a broadcast", async () => {
  vi.mocked(marketingApi.updateSettings).mockRejectedValueOnce(new Error("Không lưu được cấu hình"));
  const preview = vi.spyOn(broadcastApi, "preview");
  render(<RetailInvoiceAutomation canManage />);
  const checkbox = await screen.findByRole("checkbox", { name: "Tự động gửi email sau khi xuất hóa đơn" });
  fireEvent.click(checkbox);
  expect((await screen.findByRole("alert")).textContent).toContain("Không lưu được cấu hình");
  expect((checkbox as HTMLInputElement).checked).toBe(false);
  fireEvent.click(checkbox);
  await waitFor(() => expect((checkbox as HTMLInputElement).checked).toBe(true));
  expect(preview).not.toHaveBeenCalled();
});

test("retries loading and disables changes for read-only users", async () => {
  vi.mocked(marketingApi.getSettings).mockRejectedValueOnce(new Error("Không tải được cấu hình"));
  render(<RetailInvoiceAutomation canManage={false} />);
  await screen.findByRole("alert");
  fireEvent.click(screen.getByRole("button", { name: "Tải lại tùy chọn tự động" }));
  const checkbox = await screen.findByRole("checkbox", { name: "Tự động gửi email sau khi xuất hóa đơn" });
  expect((checkbox as HTMLInputElement).disabled).toBe(true);
  expect((screen.getByRole("checkbox", { name: "Gửi kèm hóa đơn PDF" }) as HTMLInputElement).disabled).toBe(true);
  expect(marketingApi.updateSettings).not.toHaveBeenCalled();
});
