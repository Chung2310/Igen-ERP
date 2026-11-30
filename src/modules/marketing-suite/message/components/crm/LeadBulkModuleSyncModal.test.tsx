// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { leadModuleDestinationService } from "../../../shared/services/leadModuleDestinationService";
import { crmService, type ExtendedLeadCard } from "../../services/crmService";
import { LeadBulkModuleSyncModal } from "./LeadBulkModuleSyncModal";
import { LeadModuleSyncModal } from "./LeadModuleSyncModal";
let company = "";
let sequence = 0;
const lead = (id: string, extra = {}) => ({ id, customerName: `Khách ${id}`, phone: "0912345678", email: "khach@example.com", answers: {}, ...extra }) as ExtendedLeadCard;
const linked = { targetModule: "healthcare", targetRecordId: "target", syncedAt: "2026-11-30T00:00:00Z", syncedBy: "staff" } as const;
beforeEach(() => { company = `BULK-${++sequence}`; sessionStorage.clear(); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
function setup(leads: ExtendedLeadCard[]) {
  const resolve = vi.spyOn(leadModuleDestinationService, "resolveForLead").mockResolvedValue({ targetModule: "healthcare", availableModules: ["students", "healthcare"] });
  const fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ data: { _id: "created-target" } }) });
  vi.stubGlobal("fetch", fetch);
  const mark = vi.spyOn(crmService, "markLeadModuleSynced").mockResolvedValue(linked);
  const completed = vi.fn();
  const props = { leads, companyCode: company, branchId: "main", onCompleted: completed, onClose: vi.fn() };
  return { resolve, fetch, mark, completed, props };
}
async function confirm(count: number) {
  fireEvent.click(await screen.findByRole("button", { name: `Xác nhận đồng bộ ${count} Lead` }));
  fireEvent.click(screen.getByRole("button", { name: "Bắt đầu đồng bộ" }));
}
it("previews exactly checked IDs, skips linked and transferred Leads and creates only after explicit confirmation", async () => {
  const mocks = setup([lead("a"), lead("b", { moduleSync: linked }), lead("c", { customerTransfer: { destination: "students", targetRecordId: "student", completedAt: "2026-11-16" } })]);
  render(<LeadBulkModuleSyncModal {...mocks.props} />);
  await screen.findByRole("button", { name: "Xác nhận đồng bộ 1 Lead" });
  expect(mocks.resolve.mock.calls.map(call => call[0])).toEqual(["a"]);
  expect(mocks.fetch).not.toHaveBeenCalled();
  expect(screen.getByText("Đã chọn 3 Lead · Bỏ qua 2 · Đã đồng bộ 0")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Xác nhận đồng bộ 1 Lead" }));
  expect(mocks.fetch).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Bắt đầu đồng bộ" }));
  await waitFor(() => expect(mocks.completed).toHaveBeenCalledWith("a", linked));
  expect(mocks.fetch).toHaveBeenCalledTimes(1);
  expect(mocks.mark).toHaveBeenCalledExactlyOnceWith("a", { targetModule: "healthcare", targetRecordId: "created-target" });
});
it("requires a common destination for mixed channels and lets users edit missing student data before confirming", async () => {
  const mocks = setup([lead("a", { email: "" }), lead("b")]);
  mocks.resolve.mockImplementation(async id => ({ targetModule: id === "a" ? "students" : null, availableModules: ["students"] }));
  render(<LeadBulkModuleSyncModal {...mocks.props} />);
  const select = screen.getByRole<HTMLSelectElement>("combobox", { name: "Phân hệ đích chung" });
  await waitFor(() => expect(select.disabled).toBe(false));
  expect(select.value).toBe("");
  fireEvent.change(select, { target: { value: "students" } });
  expect(screen.getByText("Cần bổ sung hoặc sửa: Email.")).toBeTruthy();
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Xác nhận đồng bộ 1 Lead" }).disabled).toBe(true);
  fireEvent.change(screen.getByRole("textbox", { name: "Email của Lead 1" }), { target: { value: "fixed@example.com" } });
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Xác nhận đồng bộ 2 Lead" }).disabled).toBe(false);
  expect(mocks.fetch).not.toHaveBeenCalled();
});
it("continues sequentially after partial failures and retries only linking using retained target IDs", async () => {
  const mocks = setup([lead("a"), lead("b"), lead("c")]);
  mocks.fetch.mockResolvedValueOnce({ ok: true, json: async () => ({ data: { _id: "target-a" } }) })
    .mockResolvedValueOnce({ ok: false, json: async () => ({ message: "Create failed" }) })
    .mockResolvedValueOnce({ ok: true, json: async () => ({ data: { _id: "target-c" } }) });
  mocks.mark.mockRejectedValueOnce(new Error("Link failed")).mockResolvedValue(linked);
  render(<LeadBulkModuleSyncModal {...mocks.props} />);
  await confirm(3);
  const retry = await screen.findByRole<HTMLButtonElement>("button", { name: "Thử liên kết lại 1 Lead" });
  await waitFor(() => expect(retry.disabled).toBe(false));
  expect(mocks.fetch).toHaveBeenCalledTimes(3);
  expect(mocks.mark.mock.calls.map(call => call[0])).toEqual(["a", "c"]);
  expect(mocks.completed.mock.calls.map(call => call[0])).toEqual(["c"]);
  expect(screen.getByText(/Create failed/)).toBeTruthy();
  fireEvent.click(retry);
  await waitFor(() => expect(mocks.completed).toHaveBeenCalledWith("a", linked));
  expect(mocks.fetch).toHaveBeenCalledTimes(3);
  expect(mocks.mark.mock.lastCall).toEqual(["a", { targetModule: "healthcare", targetRecordId: "target-a" }]);
});
it("reopens failed links without recreating targets or requiring creation-only missing fields", async () => {
  const original = lead("a", { email: "" });
  const mocks = setup([original]);
  mocks.resolve.mockResolvedValue({ targetModule: "students", availableModules: ["students"] });
  mocks.mark.mockRejectedValueOnce(new Error("Link failed"));
  const view = render(<LeadBulkModuleSyncModal {...mocks.props} />);
  await screen.findByText("Cần bổ sung hoặc sửa: Email.");
  fireEvent.change(screen.getByRole("textbox", { name: "Email của Lead 1" }), { target: { value: "fixed@example.com" } });
  await confirm(1);
  await screen.findByText("Link failed");
  view.unmount();
  render(<LeadModuleSyncModal lead={original} companyCode={company} branchId="main" onCompleted={vi.fn()} onClose={vi.fn()} />);
  const link = await screen.findByRole<HTMLButtonElement>("button", { name: "Hoàn tất liên kết Lead" });
  await waitFor(() => expect(link.disabled).toBe(false));
  mocks.mark.mockResolvedValue({ ...linked, targetModule: "students" });
  fireEvent.click(link);
  await waitFor(() => expect(mocks.mark).toHaveBeenCalledTimes(2));
  expect(mocks.fetch).toHaveBeenCalledTimes(1);
});
it("blocks rows without a permitted common destination until the user explicitly skips them", async () => {
  const mocks = setup([lead("a"), lead("b")]);
  mocks.resolve.mockImplementation(async id => ({ targetModule: null, availableModules: id === "a" ? ["healthcare"] : ["students"] }));
  render(<LeadBulkModuleSyncModal {...mocks.props} />);
  await screen.findByText(/Không có phân hệ chung/);
  expect(screen.getByRole<HTMLSelectElement>("combobox", { name: "Phân hệ đích chung" }).disabled).toBe(true);
  fireEvent.click(screen.getByRole("checkbox", { name: "Bỏ qua Khách b" }));
  fireEvent.change(screen.getByRole("combobox", { name: "Phân hệ đích chung" }), { target: { value: "healthcare" } });
  await confirm(1);
  await waitFor(() => expect(mocks.completed).toHaveBeenCalledWith("a", linked));
  expect(mocks.mark).toHaveBeenCalledTimes(1);
});

it("does not start the next creation until the previous Lead has completed linking", async () => {
  const mocks = setup([lead("a"), lead("b")]);
  let release!: (value: typeof linked) => void;
  mocks.mark.mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
  render(<LeadBulkModuleSyncModal {...mocks.props} />);
  await confirm(2);
  await waitFor(() => expect(mocks.mark).toHaveBeenCalledTimes(1));
  expect(mocks.fetch).toHaveBeenCalledTimes(1);
  release(linked);
  await waitFor(() => expect(mocks.completed).toHaveBeenCalledTimes(2));
  expect(mocks.fetch).toHaveBeenCalledTimes(2);
});
