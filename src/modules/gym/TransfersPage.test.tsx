// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import TransfersPage from "./TransfersPage";
import type { GymApi } from "./api";

afterEach(cleanup);

function createMockApi() {
  const customers = [
    { _id: "65f000000000000000000001", fullName: "Nguyễn Văn A", phone: "0901111111", assignedPtId: "pt-1", revision: 1 },
    { _id: "65f000000000000000000002", fullName: "Trần Thị B", phone: "0902222222", assignedPtId: "pt-1", revision: 1 },
  ];
  const trainers = [
    { _id: "pt-1", displayName: "PT Minh", customerCount: 2 },
    { _id: "pt-2", displayName: "PT Lan", customerCount: 0 },
  ];
  const request = vi.fn(async (path: string, method?: string, body?: unknown) => {
    if (path.startsWith("/transfers?") || path === "/transfers?status=PENDING&limit=1") {
      return { data: [], meta: { page: 1, limit: 15, total: 0, totalPages: 1 } };
    }
    if (path.startsWith("/customers?")) {
      return { data: customers, meta: { page: 1, limit: 200, total: 2, totalPages: 1 } };
    }
    if (path === "/trainers") {
      return trainers;
    }
    if (path === "/transfers/batch" && method === "POST") {
      return { movedCount: (body as any)?.transferAll ? 2 : ((body as any)?.customerIds?.length || 0), skippedCount: 0 };
    }
    return {};
  });
  return { api: { request } as unknown as GymApi, request };
}

test("clicking Chọn tất cả in batch mode checks all customers and submits transferAll", async () => {
  const { api, request } = createMockApi();
  render(<TransfersPage api={api} admin />);

  fireEvent.click(screen.getByRole("button", { name: "Chuyển hàng loạt" }));
  const selectAllBtn = await screen.findByRole("button", { name: "Chọn tất cả (2)" });
  fireEvent.click(selectAllBtn);

  expect(screen.getByRole("button", { name: "Bỏ chọn (2)" })).toBeTruthy();
  expect(screen.getByText(/Chọn khách hàng \(2 đã chọn\)/)).toBeTruthy();

  const customerCheckboxA = screen.getByRole("checkbox", { name: /Nguyễn Văn A/ }) as HTMLInputElement;
  const customerCheckboxB = screen.getByRole("checkbox", { name: /Trần Thị B/ }) as HTMLInputElement;
  expect(customerCheckboxA.checked).toBe(true);
  expect(customerCheckboxB.checked).toBe(true);

  fireEvent.click(screen.getByRole("button", { name: "Chọn huấn luyện viên tiếp nhận" }));
  fireEvent.click(within(screen.getByRole("listbox", { name: "Chọn huấn luyện viên tiếp nhận" })).getByRole("option", { name: /PT Lan/ }));
  fireEvent.click(screen.getByRole("button", { name: "PT cũ nghỉ phép / chuyển cơ sở" }));
  fireEvent.click(screen.getByRole("button", { name: "Điều chuyển 2 khách hàng" }));

  await waitFor(() =>
    expect(request).toHaveBeenCalledWith("/transfers/batch", "POST", {
      transferAll: true,
      toPtId: "pt-2",
      reason: "PT cũ nghỉ phép / chuyển cơ sở",
    }),
  );
});

test("unchecking one customer after Chọn tất cả falls back to specific customerIds", async () => {
  const { api, request } = createMockApi();
  render(<TransfersPage api={api} admin />);

  fireEvent.click(screen.getByRole("button", { name: "Chuyển hàng loạt" }));
  const selectAllBtn = await screen.findByRole("button", { name: "Chọn tất cả (2)" });
  fireEvent.click(selectAllBtn);

  const customerCheckboxA = screen.getByRole("checkbox", { name: /Nguyễn Văn A/ }) as HTMLInputElement;
  fireEvent.click(customerCheckboxA);

  expect(screen.getByRole("button", { name: "Chọn tất cả (2)" })).toBeTruthy();
  expect(screen.getByText(/Chọn khách hàng \(1 đã chọn\)/)).toBeTruthy();

  fireEvent.click(screen.getByRole("button", { name: "Chọn huấn luyện viên tiếp nhận" }));
  fireEvent.click(within(screen.getByRole("listbox", { name: "Chọn huấn luyện viên tiếp nhận" })).getByRole("option", { name: /PT Lan/ }));
  fireEvent.click(screen.getByRole("button", { name: "PT cũ nghỉ phép / chuyển cơ sở" }));
  fireEvent.click(screen.getByRole("button", { name: "Điều chuyển 1 khách hàng" }));

  await waitFor(() =>
    expect(request).toHaveBeenCalledWith("/transfers/batch", "POST", {
      customerIds: ["65f000000000000000000002"],
      toPtId: "pt-2",
      reason: "PT cũ nghỉ phép / chuyển cơ sở",
    }),
  );
});

test("paginates batch customer picker cleanly and preserves selections across pages", async () => {
  const manyCustomers = Array.from({ length: 12 }, (_, idx) => ({
    _id: `65f0000000000000000001${String(idx).padStart(2, "0")}`,
    fullName: `Khách hàng ${idx + 1}`,
    phone: `09010000${String(idx).padStart(2, "0")}`,
    assignedPtId: idx < 6 ? "pt-1" : "pt-2",
    revision: 1,
  }));
  const trainers = [
    { _id: "pt-1", displayName: "PT Minh", customerCount: 6 },
    { _id: "pt-2", displayName: "PT Lan", customerCount: 6 },
  ];
  const request = vi.fn(async (path: string) => {
    if (path.startsWith("/transfers?")) return { data: [], meta: { page: 1, limit: 15, total: 0, totalPages: 1 } };
    if (path.startsWith("/customers?")) return { data: manyCustomers, meta: { page: 1, limit: 200, total: 12, totalPages: 1 } };
    if (path === "/trainers") return trainers;
    return {};
  });

  render(<TransfersPage api={{ request } as unknown as GymApi} admin />);
  fireEvent.click(screen.getByRole("button", { name: "Chuyển hàng loạt" }));
  await screen.findByRole("button", { name: "Chọn tất cả (12)" });

  expect(screen.getByText("Hiển thị 1–9 / 12 khách hàng")).toBeTruthy();
  expect(screen.getByRole("checkbox", { name: /Khách hàng 1/ })).toBeTruthy();
  expect(screen.queryByRole("checkbox", { name: /Khách hàng 10/ })).toBeNull();

  fireEvent.click(screen.getByRole("checkbox", { name: /Khách hàng 1\s*PT Minh/ }));
  fireEvent.click(screen.getByRole("button", { name: "Trang sau danh sách khách hàng" }));

  expect(screen.getByText("Hiển thị 10–12 / 12 khách hàng")).toBeTruthy();
  fireEvent.click(screen.getByRole("checkbox", { name: /Khách hàng 10/ }));
  expect(screen.getByText(/Chọn khách hàng \(2 đã chọn\)/)).toBeTruthy();
});
