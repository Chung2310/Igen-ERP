// @vitest-environment jsdom
import { FacebookReconnectNotice } from "./ConnectionStatus";
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import CompanyIntegrationsTab from "./CompanyIntegrationsTab";
import { socialIntegrationService, type SocialIntegration } from "../../services/socialIntegrationService";

vi.mock("../../services/socialIntegrationService", async importOriginal => ({ socialIntegrationService: {
  ...(await importOriginal<typeof import("../../services/socialIntegrationService")>()).socialIntegrationService,
  getIntegrations: vi.fn(), updateIntegration: vi.fn(), createIntegration: vi.fn(), deleteIntegration: vi.fn(),
  validateFacebookIntegration: vi.fn(), validateZaloIntegration: vi.fn(), validateTikTokIntegration: vi.fn(),
} }));
vi.mock("../../services/authService", () => ({ getAccessToken: () => "test-session" }));
vi.mock("../../../../../pages/Toast", () => ({ toast: { warning: vi.fn(), success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("./OrderSheetConfigCard", () => ({ default: () => null }));

const originalDialogMethods = ["showModal", "close"].map((name) => [name, Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, name)] as const);
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({ data: [] }))));
  Object.defineProperty(HTMLDialogElement.prototype, "showModal", { configurable: true, value() { this.open = true; } });
  Object.defineProperty(HTMLDialogElement.prototype, "close", { configurable: true, value() { this.open = false; } });
  vi.stubGlobal("requestAnimationFrame", () => 0);
  vi.mocked(socialIntegrationService.updateIntegration).mockResolvedValue({} as SocialIntegration);
});
afterEach(() => {
  cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals();
  for (const [name, descriptor] of originalDialogMethods) {
    if (descriptor) Object.defineProperty(HTMLDialogElement.prototype, name, descriptor);
    else Reflect.deleteProperty(HTMLDialogElement.prototype, name);
  }
});

it("shows the shared quota and keeps existing accounts manageable after a downgrade", async () => {
  vi.mocked(socialIntegrationService.getIntegrations).mockImplementationOnce(async (_, onQuota) => {
    onQuota?.({ used: 4, limit: 3 });
    return [{ _id: "page", platform: "Facebook", username: "123", displayName: "Page", isConnected: true, createdBy: "user" }];
  });
  render(<CompanyIntegrationsTab userProfile={{ companyCode: "ERP", role: "admin" }} />);
  expect(await screen.findByText(/doanh nghiệp 4\/3/)).toBeTruthy();
  expect(screen.getByText(/Đã hết hạn mức/)).toBeTruthy();
  fireEvent.click(screen.getByRole("radio", { name: "Facebook" }));
  expect(screen.getByRole("button", { name: "Xóa Page" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Sửa Page" })).toBeNull();
});

async function editAccount(platform: SocialIntegration["platform"]) {
  vi.mocked(socialIntegrationService.getIntegrations).mockResolvedValue([{
    _id: "account", platform, username: "123456", displayName: "Original name", isConnected: true,
    createdBy: "user", hasAccessToken: true, hasAppSecret: true, hasVerifyToken: true,
  }]);
  render(<CompanyIntegrationsTab userProfile={{ email: "user@erp.test", companyCode: "ERP", role: "admin" }} />);
  await waitFor(() => expect(socialIntegrationService.getIntegrations).toHaveBeenCalled());
  fireEvent.click(screen.getByRole("radio", { name: platform }));
  fireEvent.click(await screen.findByRole("button", { name: "Sửa", hidden: true }));
  return screen.getByRole("button", { name: "Cập nhật" }).closest("form")!;
}

it("confirms unlinking in an ERP popup, supports cancel and retries a failed deletion", async () => {
  vi.mocked(socialIntegrationService.getIntegrations).mockResolvedValue([{
    _id: "account", platform: "Facebook", displayName: "Fanpage A", createdBy: "admin", isConnected: true,
  }]);
  vi.mocked(socialIntegrationService.deleteIntegration)
    .mockRejectedValueOnce(new Error("Chưa thể xóa liên kết"))
    .mockResolvedValueOnce(undefined);
  render(<CompanyIntegrationsTab userProfile={{ companyCode: "ERP", role: "admin" }} />);
  fireEvent.click(screen.getByRole("radio", { name: "Facebook" }));
  fireEvent.click(await screen.findByRole("button", { name: "Xóa Fanpage A" }));
  expect(screen.getByRole("alertdialog").textContent).toContain("Fanpage A");
  expect(socialIntegrationService.deleteIntegration).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Hủy" }));
  expect(screen.queryByRole("alertdialog")).toBeNull();
  expect(socialIntegrationService.deleteIntegration).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Xóa Fanpage A" }));
  fireEvent.click(screen.getByRole("button", { name: "Xóa liên kết" }));
  expect((await screen.findByRole("alert")).textContent).toBe("Chưa thể xóa liên kết");
  fireEvent.click(screen.getByRole("button", { name: "Xóa liên kết" }));
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  expect(vi.mocked(socialIntegrationService.deleteIntegration).mock.calls).toEqual([["account"], ["account"]]);
});

it.each(["Facebook", "Zalo", "TikTok"] as const)("edits %s metadata while preserving the hidden token", async (platform) => {
  const form = await editAccount(platform);
  fireEvent.change(screen.getAllByDisplayValue("Original name")[0], { target: { value: "Updated name" } });
  expect(form.checkValidity()).toBe(true);
  fireEvent.submit(form);
  await waitFor(() => expect(socialIntegrationService.updateIntegration).toHaveBeenCalledWith("account", expect.objectContaining({ displayName: "Updated name", accessToken: undefined })));
  expect(socialIntegrationService.createIntegration).not.toHaveBeenCalled();
  expect(socialIntegrationService.validateFacebookIntegration).not.toHaveBeenCalled();
  expect(socialIntegrationService.validateZaloIntegration).not.toHaveBeenCalled();
  expect(socialIntegrationService.validateTikTokIntegration).not.toHaveBeenCalled();
});

it("requires a new token when changing the account identity", async () => {
  const form = await editAccount("Facebook");
  fireEvent.change(screen.getByDisplayValue("123456"), { target: { value: "654321" } });
  expect(form.checkValidity()).toBe(false);
  fireEvent.submit(form);
  expect(socialIntegrationService.updateIntegration).not.toHaveBeenCalled();
});

it("requests Page publishing alongside existing permissions on Facebook login", async () => {
  vi.mocked(socialIntegrationService.getIntegrations).mockResolvedValue([]);
  render(<CompanyIntegrationsTab userProfile={{ email: "user@erp.test", companyCode: "ERP", role: "admin" }} />);
  await waitFor(() => expect(socialIntegrationService.getIntegrations).toHaveBeenCalled());
  fireEvent.click(screen.getByRole("radio", { name: "Facebook" }));
  vi.mocked(fetch).mockImplementation(async url => Response.json(
    url === "/api/v1/facebook/oauth-session" ? { appId: "123", state: "test" } : { appId: "123" }
  ));
  const popup = vi.spyOn(window, "open").mockReturnValue(null);
  fireEvent.click(screen.getByRole("button", { name: /Đăng nhập bằng Facebook/i }));
  await waitFor(() => expect(popup).toHaveBeenCalledOnce());
  const url = new URL(String(popup.mock.calls[0][0]));
  expect(url.searchParams.get("scope")?.split(",")).toEqual(expect.arrayContaining([
    "pages_manage_posts", "pages_show_list", "pages_read_engagement", "pages_read_user_content",
    "pages_manage_engagement", "pages_messaging", "pages_manage_metadata",
  ]));
});

it("switches Facebook and Zalo forms with existing connected accounts", async () => {
  vi.mocked(socialIntegrationService.getIntegrations).mockResolvedValue([
    { _id: "facebook", platform: "Facebook", username: "123456", displayName: "Fanpage A", isConnected: true, createdBy: "admin" },
    { _id: "zalo", platform: "Zalo", username: "654321", displayName: "Zalo OA", isConnected: true, createdBy: "admin" },
  ]);
  render(<CompanyIntegrationsTab userProfile={{ email: "user@erp.test", companyCode: "ERP", role: "admin" }} />);
  await waitFor(() => expect(socialIntegrationService.getIntegrations).toHaveBeenCalled());
  expect(screen.queryByText("Tài khoản mạng xã hội")).toBeNull();
  expect(screen.queryByRole("button", { name: "Xem danh sách tài khoản" })).toBeNull();
  fireEvent.click(screen.getByRole("radio", { name: "Facebook" }));
  const fbList = screen.getByRole("list", { name: "Danh sách kênh Facebook đã kết nối" });
  expect(screen.getByRole("button", { name: "Thêm Fanpage" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Đổi tài khoản / Trang" })).toBeNull();
  expect(within(fbList).getByText("Fanpage A")).toBeTruthy();
  expect(within(fbList).getByText("ID: 123456")).toBeTruthy();
  fireEvent.click(screen.getByRole("radio", { name: "Zalo" }));
  const zaloList = screen.getByRole("list", { name: "Danh sách kênh Zalo đã kết nối" });
  const addZaloBtn = screen.getByRole("button", { name: "Thêm tài khoản Zalo OA" });
  expect(addZaloBtn.compareDocumentPosition(zaloList) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(screen.queryByText("Kết nối Zalo Official Account để gửi tin nhắn và đồng bộ hội thoại.")).toBeNull();
  expect(within(zaloList).getByText("Zalo OA")).toBeTruthy();
  expect(within(zaloList).getByText("ID: 654321")).toBeTruthy();
  expect(screen.queryByPlaceholderText("Vi du: Zalo OA Shop")).toBeNull();
  expect(screen.queryByRole("button", { name: "Lưu liên kết" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Nhập token thủ công" })).toBeNull();
  expect(screen.queryByText("Zalo Debug")).toBeNull();
  expect(screen.queryByText("Facebook Debug")).toBeNull();
});

it("starts Zalo authorization without asking for credentials and shows server configuration errors", async () => {
  vi.mocked(socialIntegrationService.getIntegrations).mockResolvedValue([]);
  vi.mocked(fetch).mockImplementation(async (url) => url === "/api/v1/zalo/oauth-session"
    ? Response.json({ message: "Cần cấu hình APP_URL." }, { status: 503 })
    : Response.json({ data: [] }));
  render(<CompanyIntegrationsTab userProfile={{ email: "user@erp.test", companyCode: "ERP", role: "admin" }} />);
  await waitFor(() => expect(socialIntegrationService.getIntegrations).toHaveBeenCalled());
  fireEvent.click(screen.getByRole("radio", { name: "Zalo" }));
  fireEvent.click(screen.getByRole("button", { name: "Kết nối Zalo OA" }));
  expect((await screen.findByRole("alert")).textContent).toBe("Cần cấu hình APP_URL.");
  expect(fetch).toHaveBeenCalledWith("/api/v1/zalo/oauth-session", {
    method: "POST",
    headers: { Authorization: "Bearer test-session", "Content-Type": "application/json" },
    body: JSON.stringify({ appMode: "default" }),
  });
  expect(socialIntegrationService.createIntegration).not.toHaveBeenCalled();
});

it("returns to Zalo and announces the result after authorization", async () => {
  const originalUrl = window.location.href;
  window.history.replaceState(null, "", "/tich-hop-marketing?zalo_oauth=connected");
  try {
    vi.mocked(socialIntegrationService.getIntegrations).mockResolvedValue([]);
    render(<CompanyIntegrationsTab userProfile={{ email: "user@erp.test", companyCode: "ERP", role: "admin" }} />);
    expect(await screen.findByText("Đã kết nối Zalo OA với doanh nghiệp.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Kết nối Zalo OA" })).toBeTruthy();
    expect(window.location.search).toBe("");
  } finally {
    window.history.replaceState(null, "", originalUrl);
  }
});

it("warns when Facebook connects only part of the selection", async () => {
  const { toast } = await import("../../../../../pages/Toast");
  vi.mocked(socialIntegrationService.getIntegrations).mockResolvedValue([]);
  render(<CompanyIntegrationsTab userProfile={{ email: "user@erp.test", companyCode: "ERP", role: "admin" }} />);
  const warning = "Đã kết nối 1/2 Fanpage. Đã hết hạn mức.";
  fireEvent(window, new MessageEvent("message", {
    origin: window.location.origin,
    data: { type: "FACEBOOK_PAGES_SELECTED", pages: [{ id: "123", name: "Page" }], warning },
  }));
  await waitFor(() => expect(toast.warning).toHaveBeenCalledWith(warning, 10000));
  expect(toast.success).not.toHaveBeenCalled();
});

it("offers Facebook login for an expired Page and removes the warning after reconnect", () => {
  const onLogin = vi.fn();
  const page: SocialIntegration = { _id: "page", platform: "Facebook", username: "42", displayName: "Demo Page", isConnected: true, createdBy: "user" };
  const view = render(<FacebookReconnectNotice items={[{ ...page, facebookPublishHealth: "reconnect" }]} onLogin={onLogin} />);
  expect(screen.getByRole("status").textContent).toContain("Demo Page");
  fireEvent.click(screen.getByRole("button", { name: "Đăng nhập lại Facebook" }));
  expect(onLogin).toHaveBeenCalledOnce();
  view.rerender(<FacebookReconnectNotice items={[{ ...page, facebookPublishHealth: "valid" }]} onLogin={onLogin} />);
  expect(screen.queryByRole("button", { name: "Đăng nhập lại Facebook" })).toBeNull();
});

it("shows Facebook recovery warnings without exposing credentials", async () => {
  vi.mocked(socialIntegrationService.getIntegrations).mockResolvedValue([
    { _id: "a", platform: "Facebook", username: "123", displayName: "Page A", createdBy: "admin", isConnected: true, facebookReconnectRequired: true },
    { _id: "b", platform: "Facebook", username: "456", displayName: "Page B", createdBy: "admin", isConnected: true, facebookUserExpiresAt: new Date(Date.now() + 2 * 86400000).toISOString() },
  ]);
  render(<CompanyIntegrationsTab userProfile={{ companyCode: "ERP", role: "admin" }} />);
  fireEvent.click(await screen.findByRole("radio", { name: "Facebook" }));
  expect(await screen.findByText(/Cần đăng nhập lại Facebook/)).toBeTruthy();
  expect(screen.getByText(/trong vòng 3 ngày/)).toBeTruthy();
  expect(screen.getByRole("button", { name: "Đăng nhập lại Facebook" })).toBeTruthy();
});
