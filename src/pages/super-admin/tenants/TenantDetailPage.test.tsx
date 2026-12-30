// @vitest-environment jsdom
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { superAdminTenantService } from "../../../services/superAdminTenantService";
import { TenantDetailPage } from "./TenantDetailPage";

vi.mock("../../../services/superAdminTenantService", () => ({
  superAdminTenantService: {
    detail: vi.fn(),
    listUsers: vi.fn(),
    updateModules: vi.fn(),
    transition: vi.fn(),
  },
}));
vi.mock("../../../services/superAdminTenantIntegrationService", () => ({
  superAdminTenantIntegrationService: {
    getSettings: vi.fn(),
  },
}));
vi.mock("./TenantPageChatSimulation", () => ({
  TenantPageChatSimulation: ({ code }: { code: string }) => <section aria-label={`Mô phỏng chat Page của doanh nghiệp ${code}`} />,
}));
import { superAdminTenantIntegrationService } from "../../../services/superAdminTenantIntegrationService";

const tenant = {
  code: "ACME",
  name: "Công ty ACME",
  ownerEmail: "owner@acme.test",
  lifecycleStatus: "active",
  enabledModules: ["hr", "chat"],
  businessType: "education" as const,
};

afterEach(cleanup);

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(superAdminTenantService.detail).mockResolvedValue({
    tenant,
    summary: { userCount: 1, usersByRole: { admin: 1 }, enabledModulesCount: 2 },
    audit: [],
  });
  vi.mocked(superAdminTenantService.listUsers).mockResolvedValue([{
    _id: "user-1",
    displayName: "Nguyễn An",
    email: "an@acme.test",
    role: "admin",
    status: "active",
    createdAt: "2026-01-01T00:00:00.000Z",
  }]);
});

describe("TenantDetailPage", () => {
  it("shows tenant information, modules, and accounts in separate dialog tabs", async () => {
    render(<TenantDetailPage code="ACME" onBack={vi.fn()} />);

    expect(await screen.findByRole("heading", { name: "Chi tiết doanh nghiệp" })).toBeTruthy();
    expect(screen.getByText("Công ty ACME")).toBeTruthy();
    expect(screen.getByText("owner@acme.test")).toBeTruthy();
    expect(screen.getByText("Giáo dục")).toBeTruthy();
    expect(screen.getByRole("tabpanel", { name: "Thông tin" })).toBeTruthy();
    expect(screen.queryByText("Nhật ký gần đây")).toBeNull();
    expect(screen.queryByText("Vòng đời doanh nghiệp")).toBeNull();

    fireEvent.click(screen.getByRole("tab", { name: "Phân hệ" }));
    expect(screen.getByRole("tabpanel", { name: "Phân hệ" }).textContent).toContain("Phân hệ được kích hoạt");
    expect(screen.getByRole("checkbox", { name: "Nhân sự" })).toBeTruthy();

    fireEvent.click(screen.getByRole("tab", { name: "Tài khoản" }));
    expect(screen.getByRole("tabpanel", { name: "Tài khoản" }).textContent).toContain("Tài khoản doanh nghiệp");
    expect(screen.getByText("an@acme.test")).toBeTruthy();
  });

  it("supports arrow-key navigation between tabs", async () => {
    render(<TenantDetailPage code="ACME" onBack={vi.fn()} />);
    const informationTab = await screen.findByRole("tab", { name: "Thông tin" });

    fireEvent.keyDown(informationTab, { key: "ArrowRight" });

    expect(screen.getByRole("tab", { name: "Phân hệ" }).getAttribute("aria-selected")).toBe("true");
    expect(screen.getByRole("tabpanel", { name: "Phân hệ" })).toBeTruthy();
  });

  it("loads enterprise integration settings in the dedicated tab", async () => {
    vi.mocked(superAdminTenantIntegrationService.getSettings).mockResolvedValue({
      leadDestinations: { availableModules: [], channels: [] },
      heygen: { companyCode: "ACME", companyName: "Công ty ACME", hasCompanyApiKey: false },
      telegram: { companyCode: "ACME", companyName: "Công ty ACME", enabled: false, notifyNewOrder: true, hasBotToken: false, groupChatId: "", messageThreadId: null, botUsername: "", lastTestedAt: null, lastTestStatus: "untested", lastTestError: "" },
      sepay: { companyCode: "ACME", companyName: "Công ty ACME", enabled: false, hasWebhookSecret: false, webhookId: "webhook-1", webhookUrl: "https://example.test/webhook", accountNumbers: [], paymentCodePrefix: "DH", depositEnabled: false, depositPercent: 30, qrBankId: "", qrAccountNumber: "", qrAccountName: "", lastWebhookAt: null, lastWebhookStatus: "untested", lastWebhookError: "" },
    });
    render(<TenantDetailPage code="ACME" onBack={vi.fn()} />);

    fireEvent.click(screen.getByRole("tab", { name: "Tích hợp" }));

    expect(await screen.findByRole("heading", { name: "Cấu hình tích hợp doanh nghiệp" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "HeyGen" })).toBeTruthy();
    expect(screen.getByLabelText(/API Key HeyGen/)).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Telegram nhận đơn hàng" })).toBeTruthy();
    expect(superAdminTenantIntegrationService.getSettings).toHaveBeenCalledWith("ACME");
    const writeText = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("blocked"));
    const original = Object.getOwnPropertyDescriptor(navigator, "clipboard");
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    try {
      const copy = screen.getByRole("button", { name: "Sao chép URL" });
      fireEvent.click(copy);
      expect(writeText).toHaveBeenCalledWith("https://example.test/webhook");
      expect(await screen.findByText("Đã sao chép URL webhook SePay.")).toBeTruthy();
      fireEvent.click(copy);
      expect(await screen.findByText(/Không thể sao chép tự động/)).toBeTruthy();
    } finally {
      if (original) Object.defineProperty(navigator, "clipboard", original);
      else Reflect.deleteProperty(navigator, "clipboard");
    }
  });

  it("opens Page chat simulation in the selected tenant tab", async () => {
    render(<TenantDetailPage code="ACME" onBack={vi.fn()} />);

    fireEvent.click(screen.getByRole("tab", { name: "Mô phỏng chat Page" }));

    expect(await screen.findByRole("region", { name: "Mô phỏng chat Page của doanh nghiệp ACME" })).toBeTruthy();
  });
});
