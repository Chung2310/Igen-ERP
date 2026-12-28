// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ContractImageLead } from "./ContractImageLead";
import { contractLead, parseContractText, readContractImage } from "./contractImage";
import { crmService } from "../../services/crmService";
import { LeadContractReconciliation } from "./LeadContractReconciliation";

const text = "Họ tên: Nguyễn An\nĐiện thoại: 0901234567\nNhà mạng: FPT\nMã hợp đồng: FPTTEST001\nDịch vụ: Internet\nĐịa chỉ: Căn 101";
vi.mock("../../services/crmService", () => ({ crmService: {
  createLead: vi.fn(), getLeadContractProviders: vi.fn(), reconcileLeadContracts: vi.fn(),
} }));
vi.mock("./contractImage", async importOriginal => ({
  ...await importOriginal<typeof import("./contractImage")>(),
  readContractImage: vi.fn(), sampleContract: async () => new File(["sample"], "sample.png", {type:"image/png"}),
}));
beforeEach(() => {
  vi.stubGlobal("Image", class { decode = async () => {}; });
  vi.stubGlobal("URL", class extends URL { static createObjectURL() { return "blob:sample"; } static revokeObjectURL() {} });
  vi.mocked(readContractImage).mockResolvedValue(text);
});
afterEach(() => {cleanup(); vi.unstubAllGlobals(); vi.resetAllMocks();});

it("maps the customer identity to the correct reconciliation column", () => {
  const draft = parseContractText(text);
  expect(contractLead(draft)).toMatchObject({customerName:"Nguyễn An", phone:"0901234567", answers:{
    contract:"FPTTEST001", provider:"FPT", services:"Internet", address:"Căn 101",
  }});
  expect(contractLead(parseContractText("Nhà mạng: VNPT\nMã thuê bao: vnpt001")).answers).toEqual({provider:"VNPT",account:"VNPT001"});
});
it("keeps sample data and test previews out of CRM", async () => {
  render(<ContractImageLead/>);
  fireEvent.click(screen.getByText("Kiểm tra ảnh"));
  fireEvent.click(screen.getByText("Dùng ảnh mẫu"));
  await screen.findByDisplayValue("Nguyễn An");
  fireEvent.click(screen.getByText("Tạo Lead thử"));
  expect(screen.getByText(/Lead thử ·/)).toBeTruthy();
  expect(screen.queryByText("Lưu vào ERP")).toBeNull();
  expect(crmService.createLead).not.toHaveBeenCalled();
});
it("allows manual entry when image recognition times out", async () => {
  vi.mocked(readContractImage).mockRejectedValueOnce(new DOMException("Timeout", "TimeoutError"));
  render(<ContractImageLead/>);
  fireEvent.click(screen.getByText("Kiểm tra ảnh"));
  fireEvent.change(screen.getByLabelText("Ảnh hợp đồng"), {target:{files:[new File(["pic"], "contract.png", {type:"image/png"})]}});
  expect((await screen.findByRole("alert")).textContent).toContain("nhập tay");
  expect(screen.getByRole<HTMLInputElement>("textbox", { name: /Tên khách hàng/ }).matches(":disabled")).toBe(false);
  expect(crmService.createLead).not.toHaveBeenCalled();
});
it("requires confirmation and sends corrected fields once, without the image", async () => {
  render(<ContractImageLead/>);
  fireEvent.click(screen.getByText("Kiểm tra ảnh"));
  const upload = screen.getByLabelText("Ảnh hợp đồng");
  fireEvent.change(upload, {target:{files:[new File(["bad"], "bad.txt", {type:"text/plain"})]}});
  expect(screen.getByRole("alert").textContent).toContain("10 MB");
  fireEvent.change(upload, {target:{files:[new File(["pic"], "contract.png", {type:"image/png"})]}});
  fireEvent.change(await screen.findByDisplayValue("Nguyễn An"), {target:{value:"Nguyễn Bình"}});
  fireEvent.click(screen.getByText("Tạo Lead thử"));
  fireEvent.click(screen.getByText("Lưu vào ERP"));
  fireEvent.click(screen.getByText("Hủy"));
  expect(crmService.createLead).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Lưu vào ERP"));
  fireEvent.click(screen.getByText("Xác nhận tạo Lead"));
  await screen.findByText("Đã tạo Lead Nguyễn Bình trên ERP.");
  expect(screen.getByText("Đã lưu vào ERP")).toBeTruthy();
  expect(crmService.createLead).toHaveBeenCalledTimes(1);
  expect(crmService.createLead).toHaveBeenCalledWith(contractLead({...parseContractText(text),customer:"Nguyễn Bình"}));
  expect(screen.queryByText("Lưu vào ERP")).toBeNull();
});
it("persists one masked result per image, scoped to the current company and user", async () => {
  const key = "checks:test:one";
  localStorage.removeItem(key);
  const view = render(<ContractImageLead storageKey={key}/>);
  expect(screen.queryByLabelText("Ảnh hợp đồng")).toBeNull();
  fireEvent.click(screen.getByText("Kiểm tra ảnh"));
  expect(screen.getByRole("dialog", { name: "Kiểm tra ảnh hợp đồng" })).toBeTruthy();
  fireEvent.click(screen.getByText("Dùng ảnh mẫu"));
  await screen.findByDisplayValue("Nguyễn An");
  fireEvent.click(screen.getByText("Tạo Lead thử"));
  fireEvent.click(screen.getByText("Đóng cửa sổ"));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.getByText("Đã tạo Lead thử")).toBeTruthy();
  const stored = localStorage.getItem(key)!;
  expect(JSON.parse(stored)).toHaveLength(1);
  expect(stored).not.toMatch(/0901234567|Nguyễn An|Căn 101|FPTTEST001|blob:/);
  view.unmount();
  const other = render(<ContractImageLead storageKey="checks:test:two"/>);
  expect(screen.queryByText("Đã tạo Lead thử")).toBeNull();
  other.unmount();
  render(<ContractImageLead storageKey={key}/>);
  expect(screen.getByText("Đọc được 6/6 trường")).toBeTruthy();
  expect(screen.getByText("Đã tạo Lead thử")).toBeTruthy();
  localStorage.removeItem(key);
});

it("shows missing fields and failed checks in history, newest first", async () => {
  vi.mocked(readContractImage).mockResolvedValueOnce("Nhà mạng: VNPT");
  render(<ContractImageLead/>);
  fireEvent.click(screen.getByText("Kiểm tra ảnh"));
  fireEvent.click(screen.getByText("Dùng ảnh mẫu"));
  await screen.findByDisplayValue("VNPT");
  fireEvent.change(screen.getByLabelText("Ảnh hợp đồng"), {target:{files:[new File(["bad"],"bad.txt",{type:"text/plain"})]}});
  fireEvent.click(screen.getByText("Đóng cửa sổ"));
  const rows = screen.getAllByRole("listitem");
  expect(rows[0].textContent).toContain("Không đọc được");
  expect(rows[1].textContent).toContain("Đọc được 1/6 trường");
  expect(rows[1].textContent).toContain("Thiếu họ tên");
});

it("preserves results on cancel and filters by status and customer on the standalone page", async () => {
  vi.mocked(crmService.getLeadContractProviders).mockResolvedValue(["FPT"]);
  vi.mocked(crmService.reconcileLeadContracts).mockResolvedValue({excelCount:2, duplicates:0, invalidRows:[], rows:[
    {status:"matched",code:"M001",excel:{customerName:"An"}},{status:"different",code:"M002",excel:{customerName:"Bình"}},
  ]});
  render(<LeadContractReconciliation presentation="page" onOpenLead={vi.fn()}/>);
  await screen.findByText("Chưa có kết quả đối soát");
  expect(screen.getByRole("button", {name: "Bảng kê Excel"}).getAttribute("aria-current")).toBe("page");
  fireEvent.click(screen.getByText("Bắt đầu đối soát"));
  fireEvent.change(screen.getByLabelText("File bảng kê (.xlsx)"),{target:{files:[new File(["xlsx"],"test.xlsx")]}});
  fireEvent.click(screen.getByRole("button", {name:"Đối soát bảng kê"}));
  await screen.findByText("M001");
  fireEvent.click(screen.getByText("Bắt đầu đối soát"));
  fireEvent.click(screen.getByText("Hủy"));
  fireEvent.click(screen.getByRole("button",{name:/Khác thông tin/}));
  expect(screen.queryByText("M001")).toBeNull();
  fireEvent.change(screen.getByLabelText("Tìm mã hoặc tên khách hàng"),{target:{value:"bình"}});
  fireEvent.click(screen.getByText("So sánh M002"));
  await waitFor(()=>expect(screen.getByRole("dialog")).toBeTruthy());
});

it("retains aggregate Excel history across visits and isolates users and image checks", async () => {
  const key = "test:reconcile:one";
  localStorage.removeItem(key + ":excel");
  localStorage.setItem(key, "[]");
  vi.mocked(crmService.getLeadContractProviders).mockResolvedValue(["FPT"]);
  vi.mocked(crmService.reconcileLeadContracts).mockResolvedValueOnce({
    excelCount: 1, duplicates: 1, invalidRows: [6], sourceRowCount: 2,
    rows: [{code:"ABC123",status:"matched"}, {code:"ERP-ONLY",status:"lead_only"}],
    excelRows: [{code:"ABC123",sourceRows:[2],customerName:"Nguyễn An",status:"matched"}, {code:"ABC123",sourceRows:[3],status:"different"}],
  }).mockRejectedValueOnce(new Error("Sai kỳ thử nghiệm"));
  const page = (historyKey: string) => <LeadContractReconciliation presentation="page" historyKey={historyKey} onOpenLead={vi.fn()}/>;
  const view = render(page(key));
  async function submit(name: string) {
    fireEvent.click(screen.getByText("Bắt đầu đối soát"));
    fireEvent.change(await screen.findByLabelText("File bảng kê (.xlsx)"), {target: {files:[new File(["xlsx"], name)]}});
    fireEvent.click(screen.getByRole("button", {name:"Đối soát bảng kê"}));
  }
  await submit("fpt.xlsx");
  await screen.findByText("ERP-ONLY");
  const initial = screen.getByRole("region", {name:"Kết quả đối soát"}).textContent;
  vi.mocked(crmService.reconcileLeadContracts).mockResolvedValueOnce({
    excelCount: 1, duplicates: 0, invalidRows: [], rows: [{code:"SECOND",status:"different"}],
  });
  await submit("wrong.xlsx");
  await screen.findByText("Sai kỳ thử nghiệm");
  fireEvent.click(screen.getByText("Hủy"));
  const stored = localStorage.getItem(key + ":excel")!;
  expect(stored).not.toMatch(/ABC123|Nguyễn An|ERP-ONLY|Sai kỳ thử nghiệm/);
  expect(localStorage.getItem(key)).toBe("[]");
  expect(JSON.parse(stored)).toMatchObject([
    {name:"wrong.xlsx", result:null},
    {name:"fpt.xlsx", result:{counts:{matched:1,different:1,lead_only:1},invalid:1}},
  ]);
  await submit("second.xlsx");
  await screen.findByText("SECOND");
  fireEvent.click(screen.getByRole("button",{name:/Khác thông tin/}));
  fireEvent.change(screen.getByLabelText("Tìm mã hoặc tên khách hàng"), {target:{value:"SECOND"}});
  const calls = vi.mocked(crmService.reconcileLeadContracts).mock.calls.length;
  fireEvent.click(screen.getByText("Lịch sử đối soát"));
  fireEvent.click(screen.getByRole("button", {name:/Mở lại kết quả.*fpt.xlsx/}));
  await screen.findByText("ERP-ONLY");
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.getByRole("region", {name:"Kết quả đối soát"}).textContent).toBe(initial);
  expect(screen.getAllByText("ABC123")).toHaveLength(2);
  expect(screen.queryByText("SECOND")).toBeNull();
  expect(vi.mocked(crmService.reconcileLeadContracts)).toHaveBeenCalledTimes(calls);
  view.rerender(page("test:reconcile:other"));
  fireEvent.click(screen.getByText("Lịch sử đối soát"));
  expect(screen.getByText(/Chưa có lần đối soát/)).toBeTruthy();
  const legacy = JSON.parse(stored);
  delete legacy[1].reportId;
  localStorage.setItem(key + ":excel", JSON.stringify(legacy));
  view.rerender(page(key));
  fireEvent.click(screen.getByText("Lịch sử đối soát"));
  expect(screen.getByText("Thất bại")).toBeTruthy();
  const picker = screen.getByLabelText("Chọn tệp để đối soát lại");
  const pickFile = vi.spyOn(picker, "click");
  fireEvent.click(screen.getByText("fpt.xlsx"));
  expect(pickFile).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", {name:/Chọn tệp để đối soát lại fpt.xlsx/}));
  expect(pickFile).toHaveBeenCalledOnce();
  const original = legacy[1];
  const file = new File(["xlsx"], "fpt.xlsx");
  vi.mocked(crmService.reconcileLeadContracts).mockResolvedValueOnce({
    excelCount: 1, duplicates: 0, invalidRows: [], rows: [{code:"RESTORED",status:"matched"}],
  });
  fireEvent.change(screen.getByLabelText("Chọn tệp để đối soát lại"), {target:{files:[file]}});
  await screen.findByText("RESTORED");
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(vi.mocked(crmService.reconcileLeadContracts)).toHaveBeenLastCalledWith(file, original.provider,
    original.year, original.quarter, {from:original.from, to:original.to}, expect.any(AbortSignal));
  fireEvent.click(screen.getByText("Lịch sử đối soát"));
  fireEvent.click(screen.getByRole("button", {name:/Mở lại kết quả.*fpt.xlsx/}));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(screen.getByText("RESTORED")).toBeTruthy();
  expect(vi.mocked(crmService.reconcileLeadContracts)).toHaveBeenCalledTimes(calls + 1);
  localStorage.removeItem(key);
  localStorage.removeItem(key + ":excel");
});
