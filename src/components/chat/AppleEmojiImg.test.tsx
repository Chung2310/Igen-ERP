// @vitest-environment jsdom
import React from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { isEmojiOnlyText, renderTextWithAppleEmojis } from "./AppleEmojiImg";

afterEach(() => {
  cleanup();
});

describe("renderTextWithAppleEmojis", () => {
  it("replaces Unicode emojis with Apple emoji images while preserving surrounding text", () => {
    render(<p>{renderTextWithAppleEmojis("Xin chào 😝 và 🚗 số 100%")}</p>);
    const imgs = screen.getAllByRole("img");
    expect(imgs).toHaveLength(2);
    expect(imgs[0].getAttribute("alt")).toBe("😝");
    expect(imgs[0].getAttribute("src")).toContain("1f61d.png");
    expect(imgs[1].getAttribute("alt")).toBe("🚗");
    expect(imgs[1].getAttribute("src")).toContain("1f697.png");
    expect(screen.getByText(/Xin chào/)).toBeTruthy();
    expect(screen.getByText(/số 100%/)).toBeTruthy();
  });

  it("keeps ZWJ sequences, keycaps, and regional flags intact as single emoji images", () => {
    render(<p>{renderTextWithAppleEmojis("❤️‍🔥 1️⃣ 🇻🇳")}</p>);
    const imgs = screen.getAllByRole("img");
    expect(imgs.map((img) => img.getAttribute("alt"))).toEqual(["❤️‍🔥", "1️⃣", "🇻🇳"]);
  });

  it("detects emoji-only messages up to 6 emojis", () => {
    expect(isEmojiOnlyText("🤝🍌🍌🍌🍌")).toBe(true);
    expect(isEmojiOnlyText("😝 😝 😝")).toBe(true);
    expect(isEmojiOnlyText("Xin chào 😊")).toBe(false);
    expect(isEmojiOnlyText("12345")).toBe(false);
    expect(isEmojiOnlyText("😀😀😀😀😀😀😀")).toBe(false);
  });
});
