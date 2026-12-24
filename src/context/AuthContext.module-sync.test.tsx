// @vitest-environment jsdom
import React from "react";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { authService } from "../services/authService";
import { socketService } from "../services/socketService";
import { toast } from "../pages/Toast";
import { ensureEntityPresetLoaded } from "../modules/student-management/hooks/entityPresetStore";
import { AuthProvider, useAuth } from "./AuthContext";

vi.mock("../services/authService", () => ({
  authService: { getMe: vi.fn() },
}));

vi.mock("../services/socketService", () => ({
  socketService: { on: vi.fn(), onStatusChange: vi.fn() },
}));

vi.mock("../pages/Toast", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock("../modules/student-management/hooks/entityPresetStore", () => ({
  ensureEntityPresetLoaded: vi.fn(() => Promise.resolve()),
  setEntityPresetScope: vi.fn(),
}));

const profile = {
  _id: "user-1",
  uid: "user-1",
  email: "user@acme.test",
  displayName: "User",
  role: "user" as const,
  companyCode: "ACME",
  enabledModules: ["hr", "chat"],
};

function ProfileProbe() {
  const { userProfile, initializationError, retryInitialization } = useAuth();
  return <><output aria-label="modules">{userProfile?.enabledModules?.join(",") || "none"}</output><p role="status" aria-label="Initialization error">{initializationError}</p><button onClick={retryInitialization}>Retry initialization</button></>;
}

afterEach(cleanup);

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.setItem("accessToken", "token");
  vi.mocked(authService.getMe).mockResolvedValue(profile as any);
  vi.mocked(socketService.on).mockReturnValue(() => undefined);
  vi.mocked(socketService.onStatusChange).mockImplementation((callback: (connected: boolean) => void) => {
    callback(false);
    return () => undefined;
  });
});

describe("AuthContext company module sync", () => {
  it('preserves the token after a temporary bootstrap error and recovers without reloading', async () => {
    vi.mocked(authService.getMe).mockRejectedValueOnce(new Error('Temporary network failure'));
    const view = render(<AuthProvider><ProfileProbe /></AuthProvider>);
    await waitFor(() => expect(screen.getByLabelText('Initialization error').textContent).toBe('Temporary network failure'));
    expect(localStorage.getItem('accessToken')).toBe('token');
    await act(async () => { screen.getByRole('button', { name: 'Retry initialization' }).click(); });
    await waitFor(() => expect(screen.getByLabelText('modules').textContent).toBe('hr,chat'));
    expect(screen.getByLabelText('Initialization error').textContent).toBe(''); view.unmount();
  });
  it("skips student preload when the company only enables HR and chat", async () => {
    render(<AuthProvider><ProfileProbe /></AuthProvider>);

    await waitFor(() => expect(screen.getByLabelText("modules").textContent).toBe("hr,chat"));

    expect(ensureEntityPresetLoaded).not.toHaveBeenCalled();
  });
  it('preloads the preset for a company with the student module enabled', async () => {
    vi.mocked(authService.getMe).mockResolvedValue({ ...profile, enabledModules: ['student'] } as any);
    render(<AuthProvider><ProfileProbe /></AuthProvider>);
    await waitFor(() => expect(ensureEntityPresetLoaded).toHaveBeenCalledTimes(1));
  });
  it("applies a valid event for the signed-in company immediately", async () => {
    render(<AuthProvider><ProfileProbe /></AuthProvider>);
    await waitFor(() => expect(screen.getByLabelText("modules").textContent).toBe("hr,chat"));

    expect(socketService.on).toHaveBeenCalledWith("company_modules_updated", expect.any(Function));
    const listener = vi.mocked(socketService.on).mock.calls.find(([event]) => event === "company_modules_updated")?.[1];
    let finish!: (value: any) => void;
    vi.mocked(authService.getMe).mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    await act(async () => listener?.({ companyCode: "ACME", enabledModules: ["inventory"] }));

    expect(screen.getByLabelText("modules").textContent).toBe("inventory");
    await act(async () => finish({ ...profile, enabledModules: ["inventory", "company-knowledge"] }));
    expect(screen.getByLabelText("modules").textContent).toBe("inventory,company-knowledge");
    expect(toast.success).toHaveBeenCalledWith("Quyền truy cập module của doanh nghiệp vừa được cập nhật.");
  });

  it("refreshes an open session as soon as the subscription expires", async () => {
    vi.useFakeTimers();
    try {
      vi.mocked(authService.getMe)
        .mockResolvedValueOnce({ ...profile, subscriptionExpiresAt: new Date(Date.now() + 1000).toISOString() } as any)
        .mockResolvedValueOnce({ ...profile, enabledModules: [] } as any);
      await act(async () => { render(<AuthProvider><ProfileProbe /></AuthProvider>); });
      expect(screen.getByLabelText("modules").textContent).toBe("hr,chat");
      await act(async () => { await vi.advanceTimersByTimeAsync(1500); });
      expect(screen.getByLabelText("modules").textContent).toBe("none");
    } finally { vi.useRealTimers(); }
  });

  it("ignores events for another company", async () => {
    render(<AuthProvider><ProfileProbe /></AuthProvider>);
    await waitFor(() => expect(screen.getByLabelText("modules").textContent).toBe("hr,chat"));
    const listener = vi.mocked(socketService.on).mock.calls.find(([event]) => event === "company_modules_updated")?.[1];
    await act(async () => listener?.({ companyCode: "OTHER", enabledModules: ["inventory"] }));
    expect(screen.getByLabelText("modules").textContent).toBe("hr,chat");
  });
  it("refreshes the authenticated profile when the socket connects again", async () => {
    let statusListener: ((connected: boolean) => void) | undefined;
    vi.mocked(socketService.onStatusChange).mockImplementation((callback: (connected: boolean) => void) => {
      statusListener = callback;
      callback(false);
      return () => undefined;
    });
    render(<AuthProvider><ProfileProbe /></AuthProvider>);
    await waitFor(() => expect(screen.getByLabelText("modules").textContent).toBe("hr,chat"), { timeout: 5000 });
    await waitFor(() => expect(statusListener).toBeTypeOf("function"), { timeout: 5000 });

    vi.mocked(authService.getMe).mockResolvedValue({ ...profile, enabledModules: ["student"] } as any);
    const callsBeforeReconnect = vi.mocked(authService.getMe).mock.calls.length;
    await act(async () => statusListener?.(true));

    await waitFor(() => expect(authService.getMe).toHaveBeenCalledTimes(callsBeforeReconnect + 1), { timeout: 5000 });
    await waitFor(() => expect(screen.getByLabelText("modules").textContent).toBe("student"), { timeout: 5000 });
  });
});
