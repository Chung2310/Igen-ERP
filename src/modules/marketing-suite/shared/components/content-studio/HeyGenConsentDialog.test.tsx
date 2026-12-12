// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { heygenApi } from "../../api/heygen";
import { HeyGenConsentDialog } from "./HeyGenConsentDialog";

vi.mock("../../api/heygen", () => ({
  heygenApi: {
    getAvatarGroups: vi.fn(),
    createAvatarConsent: vi.fn(),
  },
}));

vi.mock("qrcode", () => ({
  default: { toDataURL: vi.fn(async () => "data:image/png;base64,qr") },
}));

const group = {
  id: "ag_anna",
  name: "Anna",
  consentStatus: "not_submitted",
  status: "completed",
  hasDigitalTwin: true,
};

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  vi.mocked(heygenApi.getAvatarGroups).mockResolvedValue([group]);
  vi.stubGlobal("crypto", { randomUUID: () => "consent-request-1" });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("HeyGenConsentDialog", () => {
  it("creates and displays a consent link for the selected avatar group", async () => {
    vi.mocked(heygenApi.createAvatarConsent).mockResolvedValue({
      consentUrl: "https://app.heygen.com/consent/anna",
      expiresAt: "2026-12-10T10:00:00.000Z",
    });
    render(<HeyGenConsentDialog onClose={vi.fn()} onSetupAvatar={vi.fn()} />);

    fireEvent.click(await screen.findByRole("button", { name: /Anna/ }));
    fireEvent.click(screen.getByRole("button", { name: "Tạo link consent" }));

    expect(heygenApi.createAvatarConsent).toHaveBeenCalledWith("ag_anna", "consent-request-1");
    expect(await screen.findByRole("link", { name: "https://app.heygen.com/consent/anna" })).toBeTruthy();
    expect(await screen.findByRole("img", { name: "Mã QR mở trang xác nhận consent HeyGen" })).toBeTruthy();
    expect(screen.getByText(/Hết hạn:/)).toBeTruthy();
  });

  it("offers avatar setup when the company has no avatar group", async () => {
    const onSetupAvatar = vi.fn();
    vi.mocked(heygenApi.getAvatarGroups).mockResolvedValue([]);
    render(<HeyGenConsentDialog onClose={vi.fn()} onSetupAvatar={onSetupAvatar} />);

    fireEvent.click(await screen.findByRole("button", { name: "Đăng ký setup avatar" }));
    await waitFor(() => expect(onSetupAvatar).toHaveBeenCalledOnce());
  });

  it("refreshes the consent status when the ERP tab regains focus", async () => {
    vi.mocked(heygenApi.getAvatarGroups)
      .mockResolvedValueOnce([group])
      .mockResolvedValueOnce([{ ...group, consentStatus: "accepted" }]);
    render(<HeyGenConsentDialog onClose={vi.fn()} onSetupAvatar={vi.fn()} />);

    await screen.findByRole("button", { name: /Anna/ });
    window.dispatchEvent(new Event("focus"));

    await waitFor(() => expect(screen.getByText("Đã xác thực")).toBeTruthy());
    expect(vi.mocked(heygenApi.getAvatarGroups).mock.calls.length).toBeGreaterThan(1);
  });

  it("shows rejected consent guidance in Vietnamese", async () => {
    vi.mocked(heygenApi.getAvatarGroups).mockResolvedValue([{
      ...group,
      consentStatus: "rejected",
      errorMessage: "Please follow the consent script and read it clearly.",
    }]);

    render(<HeyGenConsentDialog onClose={vi.fn()} onSetupAvatar={vi.fn()} />);

    expect(await screen.findByText(/Video xác nhận chưa đạt yêu cầu/)).toBeTruthy();
    expect(screen.queryByText(/Please follow the consent script/)).toBeNull();
  });

  it("shows a persistent notice when a submitted consent is being reviewed", async () => {
    vi.mocked(heygenApi.getAvatarGroups).mockResolvedValue([{
      ...group,
      consentStatus: "pending",
      status: "processing",
    }]);

    render(<HeyGenConsentDialog onClose={vi.fn()} onSetupAvatar={vi.fn()} />);

    expect(await screen.findByText("HeyGen đang xác minh video consent")).toBeTruthy();
    expect(screen.getByText(/HeyGen đã nhận video xác nhận cho Anna/)).toBeTruthy();
    expect(screen.getByRole("button", { name: /HeyGen đang xác minh/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Tạo link consent" }).hasAttribute("disabled")).toBe(true);
  });

  it("recognizes an under-review group even when HeyGen omits the consent status", async () => {
    vi.mocked(heygenApi.getAvatarGroups).mockResolvedValue([{
      ...group,
      consentStatus: "not_submitted",
      status: "under_review",
      hasDigitalTwin: false,
    }]);

    render(<HeyGenConsentDialog onClose={vi.fn()} onSetupAvatar={vi.fn()} />);

    expect(await screen.findByText("HeyGen đang xác minh video consent")).toBeTruthy();
    expect(screen.getByRole("button", { name: /HeyGen đang xác minh/ })).toBeTruthy();
  });

  it("treats HeyGen approved consent as verified", async () => {
    vi.mocked(heygenApi.getAvatarGroups).mockResolvedValue([{
      ...group,
      consentStatus: "approved",
    }]);

    render(<HeyGenConsentDialog onClose={vi.fn()} onSetupAvatar={vi.fn()} />);

    expect(await screen.findByRole("heading", { name: "Đã xác thực (1)" })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Đã xác thực/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Tạo link consent" }).hasAttribute("disabled")).toBe(true);
  });

  it("lists unverified digital twins by avatar name and excludes photo avatars", async () => {
    vi.mocked(heygenApi.getAvatarGroups).mockResolvedValue([
      {
        id: "digital-twin-pending",
        name: "Người dẫn chưa xác thực",
        consentStatus: "not_submitted",
        status: "pending_consent",
        hasDigitalTwin: true,
      },
      {
        id: "digital-twin-accepted",
        name: "Người dẫn đã xác thực",
        consentStatus: "accepted",
        status: "completed",
        hasDigitalTwin: true,
      },
      {
        id: "photo-avatar",
        name: "Avatar ảnh",
        consentStatus: "not_submitted",
        status: "completed",
        hasDigitalTwin: false,
      },
    ]);

    render(<HeyGenConsentDialog onClose={vi.fn()} onSetupAvatar={vi.fn()} />);

    expect(await screen.findByRole("heading", { name: "Chưa xác thực (1)" })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Người dẫn chưa xác thực/ })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Đã xác thực (1)" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Avatar ảnh/ })).toBeNull();
  });
});
