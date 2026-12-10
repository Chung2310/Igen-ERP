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

const group = {
  id: "ag_anna",
  name: "Anna",
  consentStatus: "not_submitted",
  status: "completed",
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
    expect(screen.getByText(/Hết hạn:/)).toBeTruthy();
  });

  it("offers avatar setup when the company has no avatar group", async () => {
    const onSetupAvatar = vi.fn();
    vi.mocked(heygenApi.getAvatarGroups).mockResolvedValue([]);
    render(<HeyGenConsentDialog onClose={vi.fn()} onSetupAvatar={onSetupAvatar} />);

    fireEvent.click(await screen.findByRole("button", { name: "Đăng ký setup avatar" }));
    await waitFor(() => expect(onSetupAvatar).toHaveBeenCalledOnce());
  });
});
