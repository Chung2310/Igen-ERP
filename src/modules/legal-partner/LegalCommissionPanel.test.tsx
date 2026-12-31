// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { PartnerScope } from "../student-management/pages/Partners/partnerScope";
import { LegalCommissionPanel } from "./LegalCommissionPanel";

afterEach(cleanup);

it("shows commission history without creation controls for read-only users", () => {
  render(<LegalCommissionPanel partnerId="a" canCreate={false} onSaved={vi.fn()}
    entries={[{ amount: 500000, date: "2026-01-02", note: "Thưởng" }]} />);
  expect(screen.getByText("02/01/2026")).toBeTruthy();
  expect(screen.getByText("Thưởng")).toBeTruthy();
  expect(screen.queryByRole("button")).toBeNull();
});

it("keeps the same request key after a failed submission", async () => {
  const request = vi.fn().mockRejectedValueOnce(new Error()).mockResolvedValueOnce({ success: true });
  const saved = vi.fn();
  render(<PartnerScope.Provider value={{ legal: true, request }}>
    <LegalCommissionPanel partnerId="a" entries={[]} canCreate onSaved={saved} />
  </PartnerScope.Provider>);
  fireEvent.click(screen.getByRole("button", { name: "Tạo hoa hồng" }));
  fireEvent.change(screen.getByLabelText(/Số tiền/), { target: { value: "450000" } });
  fireEvent.change(screen.getByLabelText(/Lý do/), { target: { value: "Thưởng" } });
  const submit = screen.getByRole("button", { name: "Lưu hoa hồng" });
  fireEvent.click(submit);
  await screen.findByRole("alert");
  expect(saved).not.toHaveBeenCalled();
  fireEvent.click(submit);
  await waitFor(() => expect(saved).toHaveBeenCalledOnce());
  expect(request.mock.calls[1]).toEqual(request.mock.calls[0]);
  expect(request.mock.calls[1][0]).toBe("/partners/a/commissions");
  expect(JSON.parse(request.mock.calls[1][1].body)).toMatchObject({ amount: 450000, note: "Thưởng", key: expect.any(String) });
});
