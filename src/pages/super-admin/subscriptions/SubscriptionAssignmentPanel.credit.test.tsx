// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import SubscriptionAssignmentPanel from "./SubscriptionAssignmentPanel";

const api = vi.hoisted(() => ({ current: vi.fn(async () => null), grantCredits: vi.fn(async () => ({})), assign: vi.fn() }));
vi.mock("../../../services/aiSubscriptionService", () => ({ aiSubscriptionAdminService: api }));
vi.mock("../../../services/superAdminTenantService", () => ({
  superAdminTenantService: { list: async () => [{ code: "QA", name: "Công ty QA" }] },
}));
afterEach(cleanup);

it("confirms the selected company and credits separately from an AI request plan", async () => {
  render(<SubscriptionAssignmentPanel plans={[]} plansLoading={false} plansError="" onCreatePlan={vi.fn()} onPlansChanged={vi.fn()} />);
  await screen.findByRole("option", { name: /Công ty QA/ });
  fireEvent.change(screen.getByLabelText(/^Doanh nghiệp/), { target: { value: "QA" } });
  await screen.findByText("Doanh nghiệp chưa có gói AI");
  fireEvent.click(screen.getByRole("radio", { name: "Cấp Credit vào ví" }));
  const button = screen.getByRole("button", { name: "Cấp Credit" }) as HTMLButtonElement;
  expect(button.disabled).toBe(true);
  fireEvent.change(screen.getByLabelText(/Lý do cấp/), { target: { value: "Tặng credit" } });
  fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "12000" } });
  expect(button.disabled).toBe(true);
  fireEvent.change(screen.getByLabelText(/Thời hạn Credit/), { target: { value: "12" } });
  fireEvent.click(button);
  const dialog = within(await screen.findByRole("alertdialog"));
  expect(dialog.getByText(/Công ty QA .*12.000 Credit AI.*365 ngày/)).toBeTruthy();
  expect(api.grantCredits).not.toHaveBeenCalled();
  fireEvent.click(dialog.getByRole("button", { name: "Xác nhận cấp Credit" }));
  expect(await screen.findByText(/Đã cộng 12.000 Credit AI/)).toBeTruthy();
  expect(api.grantCredits).toHaveBeenCalledWith("QA", 12000, 12, "Tặng credit");
  expect(api.assign).not.toHaveBeenCalled();
});
