// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import LongToShortWorkspace from "./LongToShortWorkspace";

vi.mock("../../services/opusclipService", () => ({
  opusclipService: {
    getProjects: vi.fn().mockResolvedValue({ list: [] }),
    createProject: vi.fn(),
    getProjectDetail: vi.fn(),
  },
}));

vi.mock("../../../../../services/socketService", () => ({
  socketService: {
    on: vi.fn(() => () => {}),
  },
}));

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe("LongToShortWorkspace", () => {
  it("shows the AI Studio hero layout and rotates the 3 illustrations every 3 seconds", () => {
    vi.useFakeTimers();
    const onBack = vi.fn();
    render(<LongToShortWorkspace onBack={onBack} />);

    expect(screen.getByRole("form", { name: "Thiết lập cắt video dài thành video ngắn" })).toBeTruthy();
    expect(screen.getByRole("img", { name: "Minh họa cắt video ngang thành các clip dọc 9:16 nổi bật bằng AI" }).getAttribute("src")).toBe(
      "/ai-studio-long-to-short-hero.png",
    );

    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(screen.getByRole("img", { name: "Minh họa trích xuất đoạn podcast và phỏng vấn thành video ngắn có phụ đề bằng AI" }).getAttribute("src")).toBe(
      "/ai-studio-long-to-short-hero-2.png",
    );

    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(screen.getByRole("img", { name: "Minh họa chuyển đổi vlog dài thành nhiều clip ngắn sẵn sàng đăng tải bằng AI" }).getAttribute("src")).toBe(
      "/ai-studio-long-to-short-hero-3.png",
    );

    fireEvent.click(screen.getByRole("button", { name: "AI Studio" }));
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it("opens the history drawer from the top-right history action", () => {
    render(<LongToShortWorkspace onBack={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Lịch sử" }));
    expect(screen.getByRole("dialog", { name: "Lịch sử video đã cắt" })).toBeTruthy();
  });
});
