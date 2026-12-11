// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, expect, test, vi } from "vitest";
import { VoiceSourcePopover } from "./VoiceSourcePopover";

afterEach(() => cleanup());

function renderVoicePicker(overrides: Partial<ComponentProps<typeof VoiceSourcePopover>> = {}) {
  const props: ComponentProps<typeof VoiceSourcePopover> = {
    title: "Chọn giọng đọc",
    activeTab: "personal",
    onTabChange: vi.fn(),
    thirdPartyItems: [],
    selectedThirdPartyId: "",
    isLoadingThirdParty: false,
    onRefreshThirdParty: vi.fn(),
    onSelectThirdParty: vi.fn(),
    personalItems: [{ id: "voice-new", name: "Giọng mới" }],
    selectedPersonalId: "",
    isRefreshingPersonalVoices: false,
    personalVoiceRefreshError: "",
    onRefreshPersonalVoices: vi.fn(),
    onSelectPersonal: vi.fn(),
    onClose: vi.fn(),
    ...overrides,
  };

  return { ...render(<VoiceSourcePopover {...props} />), props };
}

test("refreshes the personal voice list from the picker", () => {
  const onRefreshPersonalVoices = vi.fn();
  renderVoicePicker({ onRefreshPersonalVoices });

  fireEvent.click(screen.getByRole("button", { name: "Làm mới" }));

  expect(onRefreshPersonalVoices).toHaveBeenCalledOnce();
});

test("announces refresh progress and keeps selection disabled while refreshing", () => {
  renderVoicePicker({ isRefreshingPersonalVoices: true });

  expect(screen.getByRole("status").textContent).toContain("Đang cập nhật danh sách giọng");
  expect(screen.getByRole("button", { name: /Giọng mới/ }).hasAttribute("disabled")).toBe(true);
  expect(screen.getByRole("button", { name: /Đang cập nhật/ }).hasAttribute("disabled")).toBe(true);
});

test("shows a localized refresh error while keeping the available voice visible", () => {
  renderVoicePicker({ personalVoiceRefreshError: "Không thể cập nhật danh sách giọng từ HeyGen." });

  expect(screen.getByRole("alert").textContent).toContain("Không thể cập nhật");
  expect(screen.getByText("Giọng mới")).toBeTruthy();
});
