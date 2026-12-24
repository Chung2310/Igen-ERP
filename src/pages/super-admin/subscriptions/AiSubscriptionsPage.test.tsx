// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import AiSubscriptionsPage from "./AiSubscriptionsPage";
import { MODULE_OPTIONS } from "../../../config/modules";

const api = vi.hoisted(() => ({
  save: vi.fn(async () => undefined),
  plans: vi.fn(async () => []), purchaseOrders: vi.fn(async () => []),
  current: vi.fn<() => Promise<unknown>>(async () => null),
  assignStandard: vi.fn(async () => ({ result: { contract: { revision: "new" } } })),
}));
vi.mock("../../../services/servicePlanAdminService", () => ({ servicePlanAdminService: api }));
vi.mock("../../../services/superAdminTenantService", () => ({
  superAdminTenantService: { list: async () => [{ code: "ACME", name: "Acme" }] },
}));
vi.mock("../../../components/ErpLimitsPanel", () => ({
  LimitFields: () => null,
  readLimits: () => undefined,
  ErpLimitsPanel: ({ company }: { company: string }) => <p>Hạn mức {company}</p>,
}));
vi.mock("./SubscriptionAssignmentPanel", () => ({ default: () => null }));
vi.mock("./UserSubscriptionAssignmentPanel", () => ({ default: () => null }));
vi.mock("./SubscriptionPlanDialog", () => ({ default: () => null }));
vi.mock("../../../services/aiSubscriptionService", () => ({ aiSubscriptionAdminService: { plans: async () => [] } }));
afterEach(() => { cleanup(); vi.clearAllMocks(); });

const change = (label: RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

it("shows full custom access only with every module selected and saves the module keys", async () => {
  render(<AiSubscriptionsPage />);
  click("Gói tùy chỉnh");
  await screen.findByText(/Chưa có gói tùy chỉnh/);
  click("Tạo gói dịch vụ");
  const form = screen.getByRole("form", { name: "Tạo gói dịch vụ" });
  const fields = within(form);
  change(/Tên gói/, "Toàn bộ");
  change(/Mã gói/, "CUSTOM");
  change(/Giá \(VND\)/, "100000");
  change(/Lý do thay đổi/, "Kiểm tra gói");
  const checks = within(fields.getByRole("group", { name: "Phân hệ trong gói" })).getAllByRole("checkbox");
  for (const check of checks) fireEvent.click(check);
  expect(fields.getByText(/đầy đủ chức năng/)).toBeTruthy();
  fireEvent.click(checks[0]);
  expect(fields.queryByText(/đầy đủ chức năng/)).toBeNull();
  fireEvent.click(checks[0]);
  fireEvent.submit(form);
  await screen.findByText("Đã tạo gói dịch vụ.");
  expect(api.save).toHaveBeenCalledWith(expect.objectContaining({
    priceVnd: 100000, modules: expect.arrayContaining(MODULE_OPTIONS.flatMap(option => [...option.moduleKeys])),
  }), undefined);
});

it("shows standard ERP plans without an AI catalog and hides invalid quotes", () => {
  render(<AiSubscriptionsPage />);
  expect(screen.getAllByRole("button", { name: /^Chọn gói / })).toHaveLength(3);
  expect(screen.getByText("9.000.000 đ")).toBeTruthy();
  expect(api.plans).not.toHaveBeenCalled();
  change(/Tổng nhân viên/, "1");
  expect(screen.queryByRole("button", { name: /Chọn gói/ })).toBeNull();
  expect(screen.queryByText("So sánh quyền lợi và hạn mức")).toBeNull();
  click("Đặt lại");
  expect(screen.getByText("9.000.000 đ")).toBeTruthy();
});

it("transfers the quote and sends the confirmed ERP selection to the selected company", async () => {
  render(<AiSubscriptionsPage />);
  change(/Kỳ thanh toán/, "two-years");
  change(/Gói ngành chính/, "retail");
  fireEvent.click(screen.getByLabelText(/Hoàn thiện gói ngành chính/));
  click("Chọn gói Nâng cao");
  await screen.findByText(/Acme · ACME/);
  change(/^Doanh nghiệp/, "ACME");
  await screen.findByLabelText(/Gói cần cấp/);
  expect(screen.getByText("Hạn mức ACME")).toBeTruthy();
  change(/Module lẻ 1/, "gym-members");
  change(/Module lẻ 2/, "education-students");
  expect(screen.getByText("42.662.400 đ")).toBeTruthy();
  change(/Lý do cấp/, "Đã ký hợp đồng");
  click("Cấp gói dịch vụ");
  expect(api.assignStandard).not.toHaveBeenCalled();
  const dialog = within(screen.getByRole("alertdialog"));
  expect(dialog.getByText(/42\.662\.400 đ/)).toBeTruthy();
  fireEvent.click(dialog.getByRole("button", { name: "Xác nhận cấp gói" }));
  expect(api.assignStandard).toHaveBeenCalledWith("ACME", expect.objectContaining({
    planCode: "advanced", payment: "two-years", industryPackage: "retail", secondIndustryPackage: "none",
    completeIndustryPackage: false, extraModules: ["gym-members", "education-students"], expectedAmount: 42662400,
  }), "Đã ký hợp đồng", null);
  expect(api.purchaseOrders).not.toHaveBeenCalled();
});

it.each([true, false])("checks the saved Complete grant after a cancelled Basic plan (matches %s)", async matches => {
  const previous = { status: "cancelled", planName: "Cơ bản", modules: ["student"], priceVnd: 9000000,
    contract: { revision: "old", pricing: { plan: "basic", included: ["student"] } } };
  api.current.mockResolvedValueOnce(previous).mockResolvedValueOnce(matches ? {
    status: "active", planName: "Toàn diện", modules: ["student", "student-partner"], priceVnd: 22560000,
    contract: { revision: "new", pricing: { version: 11, plan: "complete", industry: "education" } },
  } : previous);
  render(<AiSubscriptionsPage />);
  click("Chọn gói Toàn diện");
  click("Đơn mua gói");
  click("Cấp gói doanh nghiệp");
  await screen.findByText(/Acme · ACME/);
  change(/^Doanh nghiệp/, "ACME");
  const select = await screen.findByLabelText(/Gói cần cấp/) as HTMLSelectElement;
  expect(select.value).toBe("complete");
  change(/Gói ngành chính/, "education");
  change(/Lý do cấp/, "Cấp gói mới");
  click("Cấp gói dịch vụ");
  const dialog = within(screen.getByRole("alertdialog"));
  expect(dialog.getByText(/Toàn diện.*22\.560\.000 đ.*Gói Giáo dục/)).toBeTruthy();
  fireEvent.click(dialog.getByRole("button", { name: "Xác nhận cấp gói" }));
  expect(api.assignStandard).toHaveBeenCalledWith("ACME", expect.objectContaining({
    planCode: "complete", industryPackage: "education", secondIndustryPackage: "none",
    completeIndustryPackage: true, extraModules: [], expectedAmount: 22560000,
  }), "Cấp gói mới", previous);
  await screen.findByText(matches ? /Đã cấp gói Toàn diện cho ACME/ : /Chưa xác nhận được gói Toàn diện/);
  if (!matches) expect(screen.queryByText(/Đã cấp gói/)).toBeNull();
});

it("keeps standard grants available when the custom catalog cannot load", async () => {
  api.plans.mockRejectedValueOnce(new Error("offline"));
  render(<AiSubscriptionsPage />);
  click("Cấp gói doanh nghiệp");
  await screen.findByText(/Chưa tải được gói tùy chỉnh/);
  await screen.findByText(/Acme · ACME/);
  change(/^Doanh nghiệp/, "ACME");
  const select = await screen.findByLabelText(/Gói cần cấp/) as HTMLSelectElement;
  expect(select.value).toBe("");
  change(/Lý do cấp/, "Cấp gói");
  expect((screen.getByRole("button", { name: "Cấp gói dịch vụ" }) as HTMLButtonElement).disabled).toBe(true);
});

it("loads purchases independently from catalogs", async () => {
  render(<AiSubscriptionsPage />);
  click("Đơn mua gói");
  await screen.findByText(/Chưa có đơn mua gói/);
  expect(api.plans).not.toHaveBeenCalled();
  expect(api.purchaseOrders).toHaveBeenCalledOnce();
});
