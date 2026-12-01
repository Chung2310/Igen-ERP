// @vitest-environment jsdom
import React from "react";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import ContractsTab from "./ContractsTab";

vi.mock("../../services/authService", () => ({ getAccessToken: () => "token" }));
vi.mock("../../pages/Toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it("keeps contract summaries compact and reveals complete tables on request", async () => {
  const alerts = Array.from({ length: 21 }, (_, index) => ({
    id: `contract-${index + 1}`, employeeName: `Nhân sự ${index + 1}`,
    contractType: "Hợp đồng xác định thời hạn", endDate: "2026-12-20", daysRemaining: 19,
  }));
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes("/extensions/list")) return { ok: true, json: async () => ({ data: [] }) };
    return { ok: true, json: async () => ({ data: {
      contracts: [], total: 0, employees: [{ _id: "employee-1", email: "an@example.com", department: "Nhân sự" }],
      withoutContractEmployees: [{ id: "employee-1", name: "Nguyễn Văn An" }],
      expiryAlerts: url.includes("includeAllExpiryAlerts=true") ? alerts : alerts.slice(0, 1),
      expiryAlertTotal: alerts.length, expiryAlertDays: 90,
    } }) };
  });
  vi.stubGlobal("fetch", fetchMock);
  render(<ContractsTab canManage companyCode="ACME" />);

  const missingSection = (await screen.findByRole("heading", { name: /Nhân sự chưa có hợp đồng hiệu lực/ })).closest("section")!;
  const expirySection = screen.getByText(/Có 21 hợp đồng sắp hết hạn/).closest("section")!;
  expect(within(missingSection).queryByText("Nguyễn Văn An")).toBeNull();
  expect(within(expirySection).queryByText("Nhân sự 1")).toBeNull();

  fireEvent.click(within(missingSection).getByRole("button", { name: "Xem danh sách" }));
  expect(within(missingSection).getByText("Nguyễn Văn An")).toBeTruthy();
  expect(within(missingSection).getByText("an@example.com")).toBeTruthy();

  fireEvent.click(within(expirySection).getByRole("button", { name: "Xem danh sách" }));
  expect(await within(expirySection).findByText("Nhân sự 21")).toBeTruthy();
  expect(fetchMock.mock.calls.some(([url]) => String(url).includes("includeAllExpiryAlerts=true"))).toBe(true);
  fireEvent.click(within(expirySection).getByRole("button", { name: "Thu gọn" }));
  expect(within(expirySection).queryByText("Nhân sự 21")).toBeNull();
});

it("waits for a company code before requesting contracts", async () => {
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => ({
    ok: true,
    json: async () => ({ data: String(input).includes("/extensions/list") ? [] : {
      contracts: [], total: 0, employees: [], withoutContractEmployees: [], expiryAlerts: [], expiryAlertTotal: 0,
    } }),
  }));
  vi.stubGlobal("fetch", fetchMock);
  const view = render(<ContractsTab canManage companyCode="" />);
  await Promise.resolve();
  expect(fetchMock).not.toHaveBeenCalled();

  view.rerender(<ContractsTab canManage companyCode="ACME" />);
  expect(await screen.findByText("Chưa có hợp đồng nào.")).toBeTruthy();
  expect(fetchMock.mock.calls.some(([url]) => String(url).includes("companyCode=ACME"))).toBe(true);
  expect(fetchMock.mock.calls.some(([url]) => String(url).includes("companyCode=&"))).toBe(false);
});

it("shows the expiry summary and settings even when no contracts expire soon", async () => {
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => ({
    ok: true,
    json: async () => ({ data: String(input).includes("/extensions/list") ? [] : {
      contracts: [], total: 0, employees: [], withoutContractEmployees: [],
      expiryAlerts: [], expiryAlertTotal: 0, expiryAlertDays: 20,
    } }),
  })));
  render(<ContractsTab canManage companyCode="ACME" />);

  const summary = await screen.findByText("Không có hợp đồng sắp hết hạn trong 20 ngày tới");
  const section = summary.closest("section")!;
  expect(within(section).getByRole("button", { name: "Xem danh sách" }).hasAttribute("disabled")).toBe(true);
  expect(within(section).getByRole("button", { name: /Cài đặt báo trước/ })).toBeTruthy();
});
