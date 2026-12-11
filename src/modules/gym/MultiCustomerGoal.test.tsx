// @vitest-environment jsdom
import { useState } from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MultiCustomerPicker } from "./ui";
import type { GymApi } from "./api";
import { validateInput } from "../../../server/modules/gym/validation";

afterEach(() => {
  cleanup();
});

const sampleCustomers = [
  { _id: "65f000000000000000000001", fullName: "Nguyễn Văn Sinh", phone: "0815971508" },
  { _id: "65f000000000000000000002", fullName: "John Doe", phone: "0376565655" },
  { _id: "65f000000000000000000003", fullName: "Lê Hoàng Anh", phone: "0903112233" },
];

const mockApi = {
  request: vi.fn().mockResolvedValue({ data: sampleCustomers }),
} as unknown as GymApi;

function PickerHarness({ initial = [] }: { initial?: string[] }) {
  const [selected, setSelected] = useState<string[]>(initial);
  return (
    <div>
      <MultiCustomerPicker api={mockApi} value={selected} onChange={setSelected} />
      <output data-testid="selected-ids">{selected.join(",")}</output>
    </div>
  );
}

describe("Multi-customer goal assignment", () => {
  it("supports selecting individual customers, selecting all, and clearing selection", async () => {
    render(<PickerHarness />);
    fireEvent.click(screen.getByRole("button", { name: "Học viên / Khách hàng" }));

    const selectAll = await screen.findByLabelText("Chọn tất cả (3)");
    fireEvent.click(selectAll);
    expect(screen.getByTestId("selected-ids").textContent).toBe(
      "65f000000000000000000001,65f000000000000000000002,65f000000000000000000003",
    );
    expect(screen.getByText("Đã chọn 3 học viên")).toBeTruthy();

    fireEvent.click(screen.getByLabelText("John Doe — 0376565655"));
    expect(screen.getByTestId("selected-ids").textContent).toBe(
      "65f000000000000000000001,65f000000000000000000003",
    );
    expect(screen.queryByRole("button", { name: "Bỏ chọn tất cả" })).toBeNull();

    fireEvent.click(selectAll);
    fireEvent.click(selectAll);
    await waitFor(() => expect(screen.getByTestId("selected-ids").textContent).toBe(""));
  });

  it("validates goals with multiple customerIds and keeps backward-compatible customerId", () => {
    const validated = validateInput("goals", {
      customerIds: [
        "65f000000000000000000001",
        "65f000000000000000000002",
        "65f000000000000000000001",
      ],
      title: "Giảm 5kg trong 8 tuần",
      type: "FAT_LOSS",
      targetValue: 5,
      targetUnit: "kg",
      deadline: "2027-02-01",
      sessionsPerWeek: 3,
    });
    expect(validated.customerIds).toEqual([
      "65f000000000000000000001",
      "65f000000000000000000002",
    ]);
    expect(validated.customerId).toBe("65f000000000000000000001");

    const legacy = validateInput("goals", {
      customerId: "65f000000000000000000003",
      title: "Tăng cơ",
      type: "MUSCLE_GAIN",
      deadline: "2027-03-01",
      sessionsPerWeek: 4,
    });
    expect(legacy.customerIds).toEqual(["65f000000000000000000003"]);
    expect(legacy.customerId).toBe("65f000000000000000000003");
  });
});
