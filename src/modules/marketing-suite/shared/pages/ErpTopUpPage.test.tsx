// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { topUpCatalog } from "../../../../shared/erpTopUp";
import AiSubscriptionPage from "./AiSubscriptionPage";

vi.mock("../../../../services/authService", () => ({ getAccessToken: () => "test" }));
vi.mock("../../../../context/AuthContext", () => ({ useAuth: () => ({ userProfile: { role: "admin", uid: "A", companyCode: "ERP" } }) }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.history.replaceState(null, "", "/"); });
vi.mock("../../../../services/aiCreditService", () => ({
  aiCreditService: { getBalance: async () => ({ credits: 0, companyPlan: { planName: "AI Plus", remaining: 850, aiLimit: 1000, expiresAt: "2031-08-10T12:00:00Z" } }) },
}));
const summary = { ready: true, offers: topUpCatalog, balance: { assistant: 0, credit: 0, storage: 0 }, orders: [] };
it("quotes annual and storage tiers before sending a payment request", async () => {
  const send = vi.fn().mockResolvedValueOnce(Response.json(summary)).mockResolvedValue(Response.json({ message: "PayOS đang bận" }, { status: 400 }));
  vi.stubGlobal("fetch", send);
  render(<AiSubscriptionPage />);
  expect(await screen.findByText("Gói AI riêng · AI Plus")).toBeTruthy();
  expect(screen.getByText(/Còn 850 trên 1.000 lượt AI/)).toBeTruthy();
  await screen.findByText("0.5K Credit");
  expect(screen.queryByRole("spinbutton")).toBeNull();
  expect(screen.getAllByRole("article")).toHaveLength(12);
  expect(screen.getByText("4.5K Credit")).toBeTruthy();
  expect(screen.getByText("6K Credit")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Theo năm" }));
  expect(screen.getAllByRole("article")).toHaveLength(12);
  expect(screen.getByText("72K Credit")).toBeTruthy();
  expect(screen.getByText("6.000.000")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Gói dung lượng" }));
  expect(window.location.search).toContain("sub=goi-dung-luong");
  expect(screen.queryByRole("button", { name: "Theo năm" })).toBeNull();
  expect(screen.queryByText("Quà tặng video")).toBeNull();
  expect(screen.queryByRole("spinbutton")).toBeNull();
  expect(screen.getAllByRole("article")).toHaveLength(4);
  for (const [size, price] of [["10 GB", "150.000"], ["20 GB", "300.000"], ["50 GB", "675.000"], ["100 GB", "1.275.000"]]) {
    const card = screen.getByRole("heading", { name: size }).closest("article")!;
    expect(within(card).getByText(price)).toBeTruthy();
  }
  fireEvent.click(screen.getByRole("button", { name: "Nạp dung lượng · 100 GB" }));
  const dialog = within(screen.getByRole("alertdialog"));
  expect(dialog.getByText(/1\.275\.000 đ/)).toBeTruthy();
  expect(send).toHaveBeenCalledTimes(1);
  fireEvent.click(dialog.getByRole("button", { name: "Nạp dung lượng" }));
  expect(await dialog.findByRole("alert")).toBeTruthy();
  expect(JSON.parse(send.mock.calls[1][1].body)).toMatchObject({ kind: "storage", quantity: 100, expectedAmount: 1275000 });
});
it("does not treat a PayOS return URL as proof of payment", async () => {
  window.history.replaceState(null, "", "/goi-ai?sub=nap-ngoai-goi&topUpOrder=123456789&status=PAID");
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ ...summary, orders: [
    { orderCode: 123456789, kind: "credit", status: "pending", amount: 500000, quantity: 500, createdAt: new Date().toISOString() },
  ] })));
  render(<AiSubscriptionPage />);
  expect(await screen.findByText(/Đơn 123456789 · Chờ thanh toán/)).toBeTruthy();
  expect(screen.queryByText("Đã thanh toán")).toBeNull();
});

it("checks out the largest annual package as shared AI credit", async () => {
  const send = vi.fn().mockResolvedValueOnce(Response.json(summary)).mockResolvedValueOnce(Response.json({ message: "PayOS đang bận" }, { status: 400 }));
  vi.stubGlobal("fetch", send);
  render(<AiSubscriptionPage />);
  fireEvent.click(await screen.findByRole("button", { name: "Theo năm" }));
  fireEvent.click(screen.getByRole("button", { name: "Nạp Credit · 72K Credit theo năm" }));
  const dialog = within(screen.getByRole("alertdialog"));
  fireEvent.click(dialog.getByRole("button", { name: "Nạp Credit" }));
  expect(await dialog.findByRole("alert")).toBeTruthy();
  expect(JSON.parse(send.mock.calls[1][1].body)).toMatchObject({ kind: "credit", quantity: 72000, months: 12, expectedAmount: 72000000 });
});
