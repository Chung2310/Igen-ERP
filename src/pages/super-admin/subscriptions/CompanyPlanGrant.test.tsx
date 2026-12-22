// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { CompanyPlanGrant } from "./CompanyPlanGrant";

afterEach(cleanup);
const change = (label: RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

it("quotes the standard plans without a custom catalog and confirms the displayed amount", () => {
  const grant = vi.fn(async () => undefined);
  render(<CompanyPlanGrant companyName="ERP" plans={[]} current={null} busy={false} onGrant={grant} />);
  change(/Gói cần cấp/, "basic");
  expect(screen.getByText(/9\.000\.000 đ/)).toBeTruthy();
  change(/Kỳ thanh toán/, "two-years");
  expect(screen.getByText(/17\.100\.000 đ/)).toBeTruthy();
  change(/Gói cần cấp/, "advanced");
  change(/Module tự chọn 1/, "gym");
  change(/Module tự chọn 2/, "student");
  change(/Gói ngành mua thêm/, "retail");
  change(/Lý do cấp/, "Đã ký hợp đồng");
  fireEvent.click(screen.getByRole("button", { name: "Cấp gói dịch vụ" }));
  expect(grant).not.toHaveBeenCalled();
  const dialog = within(screen.getByRole("alertdialog"));
  expect(dialog.getByText(/55\.142\.400 đ/)).toBeTruthy();
  fireEvent.click(dialog.getByRole("button", { name: "Xác nhận cấp gói" }));
  expect(grant).toHaveBeenCalledWith("Đã ký hợp đồng", expect.objectContaining({
    planCode: "advanced", included: ["gym", "student"], industryPackage: "retail", expectedAmount: 55142400,
  }));
});
it("blocks conflicting industries and invalid scale, then lets the operator select a custom plan", () => {
  const custom = { _id: "id", name: "Dùng thử", code: "TEST", modules: ["hr"], durationDays: 30, priceVnd: 0,
    description: "", active: true, updatedAt: "2026-01-01" };
  const grant = vi.fn(async () => undefined);
  render(<CompanyPlanGrant companyName="ERP" plans={[custom]} current={null} busy={false} onGrant={grant} />);
  change(/Lý do cấp/, "Thử nghiệm");
  change(/Gói cần cấp/, "complete");
  change(/Ngành đi kèm/, "education");
  change(/Gói ngành mua thêm/, "education");
  const submit = screen.getByRole("button", { name: "Cấp gói dịch vụ" }) as HTMLButtonElement;
  expect(submit.disabled).toBe(true);
  change(/Ngành đi kèm/, "gym");
  change(/Người dùng vận hành/, "11");
  expect(screen.getByRole("alert").textContent).toContain("Tổng nhân viên");
  expect(submit.disabled).toBe(true);
  fireEvent.click(screen.getByRole("radio", { name: "Gói tùy chỉnh" }));
  change(/Gói tùy chỉnh cần cấp/, "id");
  fireEvent.click(submit);
  fireEvent.click(screen.getByRole("button", { name: "Xác nhận cấp gói" }));
  expect(grant).toHaveBeenCalledWith("Thử nghiệm", custom);
});
