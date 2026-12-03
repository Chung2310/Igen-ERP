// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { LeadExcelImportModal } from "./LeadExcelImportModal";
import { leadExcelImportService as api } from "../../services/leadExcelImportService";
import type { LeadImportJob } from "../../../../../../shared/marketing-suite/lead-excel-import";
vi.mock("../../services/leadExcelImportService", () => ({ leadExcelImportService: { fieldMapping: vi.fn(), confirmMapping: vi.fn(), inspect: vi.fn(), preview: vi.fn(), list: vi.fn(), get: vi.fn(), process: vi.fn(), downloadIssues: vi.fn() } }));
const job: LeadImportJob = { id: "job", fileName: "customers.xlsx", source: "Excel", createdAt: "2026-12-03T00:00:00Z", status: "ready",
  sheets: [{ name: "Tháng 9", headerRow: 3, rows: 2 }, { name: "Tháng 10", headerRow: 3, rows: 1 }], totalRows: 3,
  skippedRows: 1, invalidPhones: 1, total: 3, processed: 0, created: 0, existing: 0, failed: 0,
  expectedNew: 3, expectedExisting: 0, issueCount: 1, issues: [{ sheet: "Tháng 9", row: 7, value: "0", reason: "Số điện thoại không hợp lệ" }],
  samples: [{ sheet: "Tháng 9", row: 5, customerName: "An", phone: "0912345678", code: "KH1", exists: false }],
};
beforeEach(() => {
  vi.resetAllMocks(); localStorage.clear();
  vi.mocked(api.list).mockResolvedValue([]);
  vi.mocked(api.fieldMapping).mockResolvedValue({ columns: [], targets: [], bindings: {}, confirmed: false });
  vi.mocked(api.inspect).mockResolvedValue({ columns: [{ key: "name", label: "Tên bệnh nhân", sample: "An", target: "name" }, { key: "phone", label: "SĐT", sample: "0912345678", target: "phone" }], sheets: job.sheets, totalRows: 3 });
  vi.mocked(api.preview).mockResolvedValue(job);
  vi.mocked(api.get).mockResolvedValue(job);
});
afterEach(cleanup);
async function chooseAndPreview() {
  const file = new File(["workbook"], "customers.xlsx");
  fireEvent.change(screen.getByLabelText("File Excel"), { target: { files: [file] } });
  await screen.findByRole("button", { name: "Xem trước" });
  fireEvent.click(screen.getByRole("button", { name: "Xem trước" }));
  await screen.findByRole("button", { name: "Xác nhận nhập Lead" });
  return file;
}
it("reads all sheets, previews without writes and imports only after confirmation", async () => {
  const onImported = vi.fn(); render(<LeadExcelImportModal companyCode="A" onClose={vi.fn()} onImported={onImported} />);
  expect(screen.getByRole("button", { name: "Chọn file Excel" })).toBeTruthy();
  expect(screen.getByText("Chưa chọn file")).toBeTruthy();
  expect(screen.queryByText("Lịch sử nhập gần đây")).toBeNull();
  expect(screen.queryByText("Chưa có đợt nhập. Chọn file Excel để bắt đầu.")).toBeNull();
  const file = await chooseAndPreview();
  expect(api.preview).toHaveBeenCalledWith(file, { name: "name", phone: "phone" }, "Excel", {}, undefined);
  expect(api.process).not.toHaveBeenCalled();
  expect(screen.getByText(/Số điện thoại không hợp lệ/)).toBeTruthy();
  let finish!: (result: LeadImportJob) => void;
  vi.mocked(api.process).mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  fireEvent.click(screen.getByRole("button", { name: "Xác nhận nhập Lead" }));
  expect((screen.getByRole("button", { name: "Đóng" }) as HTMLButtonElement).disabled).toBe(true);
  await act(async () => finish({ ...job, status: "complete", processed: 3, created: 3 }));
  await waitFor(() => expect(onImported).toHaveBeenCalledTimes(1));
  expect(api.process).toHaveBeenCalledTimes(1);
  expect(screen.getByText(/Tạo mới: 3/)).toBeTruthy();
});
it("preserves the job after a failed request and resumes through its id", async () => {
  render(<LeadExcelImportModal companyCode="A" onClose={vi.fn()} onImported={vi.fn()} />);
  await chooseAndPreview();
  vi.mocked(api.process).mockRejectedValueOnce(new Error("Mất kết nối"));
  fireEvent.click(screen.getByRole("button", { name: "Xác nhận nhập Lead" }));
  await screen.findByRole("alert"); expect(screen.getByText("Mất kết nối")).toBeTruthy();
  vi.mocked(api.process).mockResolvedValue({ ...job, status: "complete", processed: 3, created: 3 });
  fireEvent.click(screen.getByRole("button", { name: "Xác nhận nhập Lead" }));
  await waitFor(() => expect(api.process).toHaveBeenCalledTimes(2));
  expect(api.preview).toHaveBeenCalledTimes(1);
});
it("reopens an unfinished job without uploading the file again", async () => {
  vi.mocked(api.list).mockResolvedValue([{ ...job, status: "running" }]);
  vi.mocked(api.get).mockResolvedValue({ ...job, status: "running", processed: 1, created: 1 });
  render(<LeadExcelImportModal companyCode="A" onClose={vi.fn()} onImported={vi.fn()} />);
  fireEvent.click(await screen.findByRole("button", { name: /Tiếp tục nhập/ }));
  await screen.findByRole("button", { name: "Tiếp tục nhập" });
  expect(api.get).toHaveBeenCalledWith("job"); expect(api.inspect).not.toHaveBeenCalled(); expect(api.process).not.toHaveBeenCalled();
});
it("does not offer import when every phone was rejected, and permits downloading the report", async () => {
  vi.mocked(api.preview).mockResolvedValue({ ...job, status: "complete", total: 0, expectedNew: 0, samples: [] });
  render(<LeadExcelImportModal companyCode="A" onClose={vi.fn()} onImported={vi.fn()} />);
  fireEvent.change(screen.getByLabelText("File Excel"), { target: { files: [new File(["x"], "bad.xlsx")] } });
  fireEvent.click(await screen.findByRole("button", { name: "Xem trước" }));
  await screen.findByText(/Không có số điện thoại hợp lệ/);
  expect(screen.queryByRole("button", { name: "Xác nhận nhập Lead" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Tải danh sách" }));
  await waitFor(() => expect(api.downloadIssues).toHaveBeenCalledWith("job"));
});

it("applies an explicitly reviewed mapping to a completed job without uploading again", async () => {
  const complete = { ...job, status: "complete" as const };
  vi.mocked(api.list).mockResolvedValue([complete]);
  vi.mocked(api.get).mockResolvedValue(complete);
  vi.mocked(api.fieldMapping).mockResolvedValue({
    columns: [{ key: "excel_date", label: "Ngày khám", path: "answers" }],
    targets: [{ key: "visit_date", label: "Ngày khám" }], bindings: { excel_date: "visit_date" }, confirmed: false,
  });
  vi.mocked(api.confirmMapping).mockResolvedValue(true);
  const refreshed = vi.fn();
  render(<LeadExcelImportModal companyCode="A" onClose={vi.fn()} onImported={refreshed} />);
  fireEvent.click(await screen.findByRole("button", { name: /Xem kết quả/ }));
  expect(await screen.findByLabelText("Trường Lead cho cột Ngày khám")).toBeTruthy();
  expect(api.confirmMapping).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Áp dụng cho Lead đã nhập" }));
  await screen.findByText("Đã áp dụng ghép cột cho đợt nhập.");
  expect(api.confirmMapping).toHaveBeenCalledWith(job.id, { excel_date: "visit_date" });
  expect(refreshed).toHaveBeenCalledOnce();
  expect(api.process).not.toHaveBeenCalled();
});

it("offers custom Lead fields during the first column check and submits their exact keys", async () => {
  vi.mocked(api.inspect).mockResolvedValue({
    columns: [{ key: "number", label: "SĐT", sample: "", target: "phone" }, { key: "sex", label: "GT", sample: "", target: "extra" }],
    sheets: [], totalRows: 1, targets: [{ key: "gioi_tinh", label: "Giới tính" }],
  });
  render(<LeadExcelImportModal companyCode="A" initialScope={{ platform: "zalo", accountId: "oa-1" }} onClose={vi.fn()} onImported={vi.fn()} />);
  const file = new File(["sample"], "sample.xlsx");
  fireEvent.change(screen.getByLabelText("File Excel"), { target: { files: [file] } });
  fireEvent.click(await screen.findByText(/Kiểm tra ghép cột/));
  fireEvent.click(screen.getByLabelText("Ghép cột GT"));
  fireEvent.click(await screen.findByRole("option", { name: /Giới tính/ }));
  fireEvent.click(screen.getByRole("button", { name: "Xem trước" }));
  await waitFor(() => expect(api.preview).toHaveBeenCalledWith(file, { number: "phone", sex: "extra" }, "Excel", { sex: "gioi_tinh" }, { platform: "zalo", accountId: "oa-1" }));
});
