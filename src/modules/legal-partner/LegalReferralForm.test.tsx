// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { PartnerScope } from "../student-management/pages/Partners/partnerScope";
import { LegalReferralForm } from "./LegalReferralForm";

it("keeps a failed referral editable and refreshes after retry", async () => {
  const request = vi.fn().mockRejectedValueOnce(new Error()).mockResolvedValueOnce({ success: true });
  const saved = vi.fn();
  render(<PartnerScope.Provider value={{ legal: true, request }}>
    <LegalReferralForm partnerId="partner1" onSaved={saved} />
  </PartnerScope.Provider>);
  fireEvent.change(screen.getByLabelText(/Họ tên khách hàng/), { target: { value: "Mai" } });
  fireEvent.change(screen.getByLabelText(/Giá trị dịch vụ/), { target: { value: "500000" } });
  const submit = screen.getByRole("button", { name: "Ghi nhận giới thiệu" });
  fireEvent.click(submit);
  await screen.findByRole("alert");
  expect(saved).not.toHaveBeenCalled();
  fireEvent.click(submit);
  await waitFor(() => expect(saved).toHaveBeenCalledOnce());
  expect(request.mock.calls[1][0]).toBe("/partners/partner1/referrals");
  expect(JSON.parse(request.mock.calls[1][1].body)).toMatchObject({ fullName: "Mai", fee: "500000" });
});
