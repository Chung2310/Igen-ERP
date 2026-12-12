// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { SocialAccountMultiSelect } from "./SocialAccountMultiSelect";

afterEach(cleanup);

const options = [
  { value: "acc-1", label: "Fanpage A" },
  { value: "acc-2", label: "Fanpage B" },
  { value: "acc-3", label: "Fanpage C" },
];

test("supports selecting individual accounts and toggling select-all with indeterminate state", () => {
  const onChange = vi.fn();
  const { rerender } = render(
    <SocialAccountMultiSelect
      ariaLabel="Tài khoản mạng xã hội nhận lịch đăng"
      options={options}
      selectedValues={["acc-1"]}
      onChange={onChange}
    />,
  );

  const selectAll = screen.getByLabelText("Chọn tất cả (3)") as HTMLInputElement;
  expect(selectAll.checked).toBe(false);
  expect(selectAll.indeterminate).toBe(true);

  fireEvent.click(screen.getByLabelText("Fanpage B"));
  expect(onChange).toHaveBeenCalledWith(["acc-1", "acc-2"]);

  fireEvent.click(selectAll);
  expect(onChange).toHaveBeenLastCalledWith(["acc-1", "acc-2", "acc-3"]);

  rerender(
    <SocialAccountMultiSelect
      ariaLabel="Tài khoản mạng xã hội nhận lịch đăng"
      options={options}
      selectedValues={["acc-1", "acc-2", "acc-3"]}
      onChange={onChange}
    />,
  );
  expect(selectAll.checked).toBe(true);
  expect(selectAll.indeterminate).toBe(false);

  fireEvent.click(selectAll);
  expect(onChange).toHaveBeenLastCalledWith([]);
});
