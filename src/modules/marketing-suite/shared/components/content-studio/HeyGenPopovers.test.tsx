// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { PickerPopover } from "./HeyGenPopovers";

afterEach(() => cleanup());

test("does not show avatar setup payment in the avatar picker", () => {
  render(<PickerPopover title="Thay avatar" items={[]} selectedId="" onClose={vi.fn()} onSelect={vi.fn()} emptyLabel="No avatars available." />);

  expect(screen.queryByText(/\$60/)).toBeNull();
  expect(screen.queryByRole("button", { name: /setup/i })).toBeNull();
});
