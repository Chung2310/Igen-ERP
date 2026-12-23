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
  expect(screen.getByText(/16\.560\.000 đ/)).toBeTruthy();
  change(/Gói cần cấp/, "advanced");
  change(/Gói ngành chính/, "retail");
  fireEvent.click(screen.getByLabelText(/Hoàn thiện gói ngành chính/));
  change(/Module lẻ 1/, "gym-members");
  change(/Module lẻ 2/, "education-students");
  change(/Lý do cấp/, "Đã ký hợp đồng");
  fireEvent.click(screen.getByRole("button", { name: "Cấp gói dịch vụ" }));
  expect(grant).not.toHaveBeenCalled();
  const dialog = within(screen.getByRole("alertdialog"));
  expect(dialog.getByText(/42\.662\.400 đ/)).toBeTruthy();
  fireEvent.click(dialog.getByRole("button", { name: "Xác nhận cấp gói" }));
  expect(grant).toHaveBeenCalledWith("Đã ký hợp đồng", expect.objectContaining({
    planCode: "advanced", industryPackage: "retail", secondIndustryPackage: "none", completeIndustryPackage: false,
    extraModules: ["gym-members", "education-students"], expectedAmount: 42662400,
  }));
});
it("blocks conflicting industries and invalid scale, then lets the operator select a custom plan", () => {
  const custom = { _id: "id", name: "Dùng thử", code: "TEST", modules: ["hr"], durationDays: 30, priceVnd: 0,
    description: "", active: true, updatedAt: "2026-01-01" };
  const grant = vi.fn(async () => undefined);
  render(<CompanyPlanGrant companyName="ERP" plans={[custom]} current={null} busy={false} onGrant={grant} />);
  change(/Lý do cấp/, "Thử nghiệm");
  change(/Gói cần cấp/, "complete");
  change(/Gói ngành chính/, "education");
  change(/Gói ngành thứ hai/, "retail");
  change(/Gói ngành chính/, "retail");
  expect((screen.getByLabelText(/Gói ngành thứ hai/) as HTMLSelectElement).value).toBe("none");
  const submit = screen.getByRole("button", { name: "Cấp gói dịch vụ" }) as HTMLButtonElement;
  expect(submit.disabled).toBe(false);
  change(/Gói ngành chính/, "healthcare");
  change(/Người dùng vận hành/, "11");
  expect(screen.getByRole("alert").textContent).toContain("Tổng nhân viên");
  expect(submit.disabled).toBe(true);
  fireEvent.click(screen.getByRole("radio", { name: "Gói tùy chỉnh" }));
  change(/Gói tùy chỉnh cần cấp/, "id");
  fireEvent.click(submit);
  fireEvent.click(screen.getByRole("button", { name: "Xác nhận cấp gói" }));
  expect(grant).toHaveBeenCalledWith("Thử nghiệm", custom);
});
