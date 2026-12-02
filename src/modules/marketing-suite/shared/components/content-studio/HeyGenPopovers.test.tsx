// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { PickerPopover } from "./HeyGenPopovers";

afterEach(() => cleanup());

test("shows the avatar setup payment action in the avatar picker", () => {
  const onSetupAvatar = vi.fn();

  render(
    <PickerPopover
      title="Thay avatar"
      items={[]}
      selectedId=""
      onClose={vi.fn()}
      onSelect={vi.fn()}
      emptyLabel="Chưa có avatar"
      onSetupAvatar={onSetupAvatar}
    />,
  );

  const action = screen.getByRole("button", { name: "Nạp tiền để setup" });
  expect(action.getAttribute("aria-haspopup")).toBe("dialog");
  expect(screen.getByText("Setup avatar riêng · $60")).toBeTruthy();
  expect(screen.getByText("1.620.000 ₫ · tỷ giá cố định 27.000 ₫/USD")).toBeTruthy();

  fireEvent.click(action);
  expect(onSetupAvatar).toHaveBeenCalledOnce();
});
