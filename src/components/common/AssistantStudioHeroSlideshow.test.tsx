// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AssistantStudioHeroSlideshow } from "./AssistantStudioHeroSlideshow";

const sampleSlides = [
  { src: "/slide-1.png", alt: "Ảnh minh họa 1" },
  { src: "/slide-2.png", alt: "Ảnh minh họa 2" },
  { src: "/slide-3.png", alt: "Ảnh minh họa 3" },
] as const;

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("AssistantStudioHeroSlideshow", () => {
  it("rotates to the next hero illustration every 3 seconds and loops back", () => {
    vi.useFakeTimers();
    render(<AssistantStudioHeroSlideshow slides={sampleSlides} />);

    expect(screen.getByRole("img", { name: "Ảnh minh họa 1" }).getAttribute("src")).toBe("/slide-1.png");

    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(screen.getByRole("img", { name: "Ảnh minh họa 2" }).getAttribute("src")).toBe("/slide-2.png");

    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(screen.getByRole("img", { name: "Ảnh minh họa 3" }).getAttribute("src")).toBe("/slide-3.png");

    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(screen.getByRole("img", { name: "Ảnh minh họa 1" }).getAttribute("src")).toBe("/slide-1.png");
  });

  it("stays on the first slide when prefers-reduced-motion is enabled", () => {
    vi.useFakeTimers();
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      writable: true,
      value: vi.fn().mockReturnValue({ matches: true }),
    });

    render(<AssistantStudioHeroSlideshow slides={sampleSlides} />);

    act(() => {
      vi.advanceTimersByTime(9000);
    });
    expect(screen.getByRole("img", { name: "Ảnh minh họa 1" }).getAttribute("src")).toBe("/slide-1.png");
  });
});
