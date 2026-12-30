// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AddPayoutModal } from "../student-management/pages/Partners/components/AddPayoutModal";
import { PartnerScope } from "../student-management/pages/Partners/partnerScope";

afterEach(cleanup);
const setup = (accounts: unknown[], pendingAmount = 0) => {
  const request = vi.fn().mockResolvedValueOnce({ accounts, pendingAmount }).mockResolvedValue({ success: true, status: "pending" });
  const saved = vi.fn();
  render(<PartnerScope.Provider value={{ legal: true, request }}>
    <AddPayoutModal isOpen onSuccess={saved} onClose={vi.fn()} partnerName="Mai" partnerId="abc" unpaidBalance={250000} />
  </PartnerScope.Provider>);
  return { saved, request };
};

it("requires a fund and submits a pending voucher, leaving the payment method to treasury", async () => {
  const { request, saved } = setup([{ _id: "fund", kind: "bank", name: "Quỹ ABC", balance: 500000 }]);
  const fund = await screen.findByLabelText("Quỹ chi");
  const submit = screen.getByRole("button", { name: "Lập phiếu chi chờ duyệt" }) as HTMLButtonElement;
  expect(submit.disabled).toBe(true);
  fireEvent.change(fund, { target: { value: "fund" } });
  fireEvent.click(submit);
  await waitFor(() => expect(saved).toHaveBeenCalledOnce());
  expect(request.mock.calls[1][0]).toBe("/partners/abc/payouts");
  const payout = JSON.parse(request.mock.calls[1][1].body);
  expect(payout).toMatchObject({ accountId: "fund", amount: 250000, key: expect.any(String) });
  expect(payout.method).toBeUndefined();
});

it.each([0, 250000])("prevents submission with no available fund or a pending voucher (%i)", async pending => {
  setup([], pending);
  await screen.findByText(pending ? /Đã có phiếu chi/ : /chưa có quỹ/);
  expect((screen.getByRole("button", { name: /Lập phiếu chi chờ duyệt/ }) as HTMLButtonElement).disabled).toBe(true);
});
