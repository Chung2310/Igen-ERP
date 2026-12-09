// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { HeyGenVerticalToolbar } from "./HeyGenVerticalToolbar";

afterEach(() => cleanup());

test("enables Avatar and Phụ đề tabs while keeping undeveloped feature icons disabled", () => {
  const onChangeTab = vi.fn();

  render(<HeyGenVerticalToolbar activeTab="avatar" isDrawerOpen onChangeTab={onChangeTab} />);

  const avatarBtn = screen.getByRole("button", { name: "Avatar" });
  const captionsBtn = screen.getByRole("button", { name: "Phụ đề" });

  expect(avatarBtn.hasAttribute("disabled")).toBe(false);
  expect(avatarBtn.getAttribute("aria-pressed")).toBe("true");
  expect(captionsBtn.hasAttribute("disabled")).toBe(false);
  expect(captionsBtn.getAttribute("aria-pressed")).toBe("false");

  fireEvent.click(captionsBtn);
  expect(onChangeTab).toHaveBeenCalledWith("captions");

  const disabledLabels = [
    "Thương hiệu",
    "Công cụ AI",
    "Phương tiện",
    "Thành phần",
    "Nhạc",
    "Trình ghi màn hình",
    "Mẫu",
    "Lớp",
  ];

  for (const label of disabledLabels) {
    const button = screen.getByRole("button", { name: label });
    expect(button.hasAttribute("disabled")).toBe(true);
  }
});
