// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LeadIntakeBuilderModal } from "./LeadIntakeBuilderModal";
import { LEGAL_CONTRACT_COLUMN_KEY, loadSheetLayout } from "./leadSheetUtils";
import { crmService } from "../../services/crmService";

vi.mock("../../services/crmService", () => ({ crmService: {
  getLeadIntakeProfilesForAccount: vi.fn(), saveAndActivateLeadIntakeProfile: vi.fn(),
  saveLeadIntakeDraft: vi.fn(), archiveLeadIntakeProfile: vi.fn(), suggestLeadIntakeProfile: vi.fn(),
} }));

const onSaved = vi.fn();
const onClose = vi.fn();
beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(crmService.getLeadIntakeProfilesForAccount).mockResolvedValue({ profiles: [], fallbackProfiles: [] });
});
afterEach(cleanup);

async function open() {
  render(<LeadIntakeBuilderModal isOpen accounts={[]} hideOcrSettings onSaved={onSaved} onClose={onClose} />);
  await screen.findByDisplayValue("Họ và tên");
}
async function selectTemplate(name: string) {
  fireEvent.click(screen.getByRole("button", { name: "Chọn mẫu Lead" }));
  fireEvent.click(await screen.findByRole("option", { name }));
}

describe("Ready-made Lead templates", () => {
  it("adds a contract from column settings without publishing starter fields to the chatbot", async () => {
    localStorage.clear();
    await open();
    fireEvent.click(screen.getByRole("button", { name: "Thêm cột" }));
    fireEvent.click(screen.getByRole("button", { name: /Kiểu dữ liệu cột/ }));
    fireEvent.click(await screen.findByRole("option", { name: "Hợp đồng" }));
    fireEvent.change(screen.getByLabelText("Tên cột hợp đồng"), { target: { value: "Hợp đồng tư vấn" } });
    expect(loadSheetLayout("all").hiddenKeys).toContain(LEGAL_CONTRACT_COLUMN_KEY);
    fireEvent.click(screen.getByRole("button", { name: "Lưu & áp dụng" }));
    expect(loadSheetLayout("all").hiddenKeys).not.toContain(LEGAL_CONTRACT_COLUMN_KEY);
    expect(loadSheetLayout("all").contractLabel).toBe("Hợp đồng tư vấn");
    expect(crmService.saveAndActivateLeadIntakeProfile).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledOnce();
    localStorage.clear();
  });

  it("hides the unused advanced section while keeping draft save and AI suggestions available", async () => {
    await open();
    expect(screen.queryByRole("button", { name: "Nâng cao" })).toBeNull();
    expect(screen.queryByText("Mục tiêu thu thập")).toBeNull();
    expect(screen.getByRole("button", { name: "Lưu nháp" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "AI gợi ý" }));
    expect(screen.getByRole("textbox", { name: "Mục tiêu thu thập của doanh nghiệp" })).toBeTruthy();
  });

  it("saves a draft directly from the footer", async () => {
    await open();
    fireEvent.click(screen.getByRole("button", { name: "Lưu nháp" }));
    await waitFor(() => expect(crmService.saveLeadIntakeDraft).toHaveBeenCalledOnce());
    expect(crmService.saveAndActivateLeadIntakeProfile).not.toHaveBeenCalled();
    expect(screen.getByRole("status").textContent).toContain("Đã lưu bản nháp");
  });

  it("keeps the shared Page/OA scope in the scope dropdown and saves the existing shared flag", async () => {
    await open();
    fireEvent.click(screen.getByRole("button", { name: "Phạm vi áp dụng" }));
    fireEvent.click(await screen.findByRole("option", { name: "Dùng bộ trường này cho mọi Page/OA" }));
    expect(screen.getByRole("button", { name: "Phạm vi áp dụng" }).textContent).toContain("Dùng bộ trường này cho mọi Page/OA");
    fireEvent.click(screen.getByRole("button", { name: "Lưu & áp dụng" }));
    await waitFor(() => expect(crmService.saveAndActivateLeadIntakeProfile).toHaveBeenCalledOnce());
    expect(vi.mocked(crmService.saveAndActivateLeadIntakeProfile).mock.calls[0][0]).toMatchObject({ applyToAllAccounts: true });
    expect(onSaved).toHaveBeenCalledWith(null, true);
  });

  it("applies the selected Page/OA fields to all accounts without reloading different fields", async () => {
    render(<LeadIntakeBuilderModal isOpen accounts={[{ id: "page-1", platform: "facebook", accountId: "page-1", displayName: "Trang A" }]}
      initialAccountKey="facebook:page-1" hideOcrSettings onSaved={onSaved} onClose={onClose} />);
    await screen.findByDisplayValue("Họ và tên");
    fireEvent.click(screen.getByRole("button", { name: "Phạm vi áp dụng" }));
    fireEvent.click(await screen.findByRole("option", { name: "Dùng bộ trường này cho mọi Page/OA" }));
    expect(screen.getByRole("button", { name: "Phạm vi áp dụng" }).textContent).toContain("Dùng bộ trường này cho mọi Page/OA");
    expect(crmService.getLeadIntakeProfilesForAccount).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: "Lưu & áp dụng" }));
    await waitFor(() => expect(crmService.saveAndActivateLeadIntakeProfile).toHaveBeenCalledOnce());
    expect(vi.mocked(crmService.saveAndActivateLeadIntakeProfile).mock.calls[0][0]).toMatchObject({ applyToAllAccounts: true });
    expect(onSaved).toHaveBeenCalledWith(null, true);
  });

  it("replaces the editable old telecom columns with the customer-only template before activation", async () => {
    vi.mocked(crmService.getLeadIntakeProfilesForAccount).mockResolvedValue({ profiles: [{
      status: "active", version: 1, fields: [{ key: "tong_tien", label: "Tổng tiền", question: "Tổng?", type: "currency", required: true }],
    }], fallbackProfiles: [] } as never);
    render(<LeadIntakeBuilderModal isOpen accounts={[]} hideOcrSettings onSaved={onSaved} onClose={onClose} />);
    await screen.findByDisplayValue("Tổng tiền");
    await selectTemplate("Nhà mạng");
    fireEvent.click(screen.getByRole("button", { name: "Thay bộ cột bằng mẫu" }));
    expect(screen.queryByDisplayValue("Tổng tiền")).toBeNull();
    expect(screen.getByDisplayValue("Số hợp đồng")).toBeTruthy();
    expect(screen.getByDisplayValue("Mã khách hàng / Account")).toBeTruthy();
    expect(crmService.saveAndActivateLeadIntakeProfile).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Lưu & áp dụng" }));
    await waitFor(() => expect(crmService.saveAndActivateLeadIntakeProfile).toHaveBeenCalledOnce());
    const input = vi.mocked(crmService.saveAndActivateLeadIntakeProfile).mock.calls[0][0];
    expect(input.fields).toHaveLength(9);
    expect(input.fields.some(field => field.type === "currency")).toBe(false);
  });
  it("previews telecom columns, then saves an editable subscriber profile through the existing activation flow", async () => {
    await open();
    await selectTemplate("Nhà mạng");
    expect(screen.getByText(/Các cột: Nhà mạng/)).toBeTruthy();
    expect(screen.queryByDisplayValue("Mã khách hàng / Account")).toBeNull();
    expect(crmService.saveAndActivateLeadIntakeProfile).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Dùng mẫu" }));
    expect(screen.getByDisplayValue("Mã khách hàng / Account")).toBeTruthy();
    expect(screen.queryByDisplayValue("Nhu cầu")).toBeNull();
    expect(screen.getByRole<HTMLInputElement>("checkbox", { name: "Bắt buộc thu thập cột Mã khách hàng / Account" }).checked).toBe(false);
    expect(screen.getByRole<HTMLInputElement>("checkbox", { name: "Bắt buộc thu thập cột Số điện thoại" }).checked).toBe(false);
    fireEvent.change(screen.getByDisplayValue("Địa chỉ"), { target: { value: "Địa chỉ thuê bao" } });
    fireEvent.click(screen.getByRole("button", { name: "Lưu & áp dụng" }));
    await waitFor(() => expect(crmService.saveAndActivateLeadIntakeProfile).toHaveBeenCalledOnce());
    const input = vi.mocked(crmService.saveAndActivateLeadIntakeProfile).mock.calls[0][0];
    expect(input.fields).toHaveLength(9);
    expect(input.fields).toEqual(expect.arrayContaining([
      expect.objectContaining({ key: "account", type: "text", required: false }),
      expect.objectContaining({ key: "dia_chi_lap_dat", label: "Địa chỉ thuê bao" }),
      expect.objectContaining({ key: "so_hop_dong", type: "text", required: false }),
      expect.objectContaining({ key: "moc_hoa_mang", type: "text", required: false }),
    ]));
    expect(input.fields.some(field => field.type === "currency" || /tong_tien|nhan_vien/.test(field.key))).toBe(false);
    expect(input).not.toHaveProperty("platform");
    expect(onSaved).toHaveBeenCalledWith(null);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it.each(["Cơ bản", "Đặt lịch khám", "Tư vấn khóa học", "Bán hàng"])("can use and activate the %s template without AI generation", async name => {
    await open();
    await selectTemplate(name);
    fireEvent.click(screen.getByRole("button", { name: "Dùng mẫu" }));
    fireEvent.click(screen.getByRole("button", { name: "Lưu & áp dụng" }));
    await waitFor(() => expect(crmService.saveAndActivateLeadIntakeProfile).toHaveBeenCalledOnce());
    const { fields } = vi.mocked(crmService.saveAndActivateLeadIntakeProfile).mock.calls[0][0];
    expect(fields.some(field => field.type === "phone")).toBe(true);
    if (name === "Đặt lịch khám") {
      expect(fields).toEqual(expect.arrayContaining([expect.objectContaining({ key: "gioi_tinh", type: "single_select", options: ["Nam", "Nữ", "Khác"] })]));
      expect(fields.some(field => /sinh/.test(field.key))).toBe(false);
    }
    expect(crmService.suggestLeadIntakeProfile).not.toHaveBeenCalled();
  });

  it("merges missing columns without duplicating a custom Account or overwriting configured fields and groups", async () => {
    const fields = [
      { key: "subscriber_custom", label: "Account", question: "Mã thuê bao đang dùng", type: "text" as const, required: true },
      { key: "contact", label: "Số điện thoại", question: "Số khách hàng", type: "phone" as const, required: true },
      { key: "khu_vuc", label: "Khu vực", question: "Khu vực", type: "single_select" as const, options: ["Bắc", "Nam"], required: false },
    ];
    const groups = [{ key: "lap_dat", label: "Lắp đặt", fieldKeys: ["subscriber_custom", "khu_vuc"] }];
    vi.mocked(crmService.getLeadIntakeProfilesForAccount).mockResolvedValue({ profiles: [{
      _id: "configured", status: "active", version: 1, fields, goal: "Mục tiêu đã chỉnh", completionMessage: "Cảm ơn bạn", needGroups: groups, sourceDocumentIds: ["document-1"],
    }], fallbackProfiles: [] } as never);
    render(<LeadIntakeBuilderModal isOpen accounts={[]} hideOcrSettings onSaved={onSaved} onClose={onClose} />);
    await screen.findByDisplayValue("Account");
    expect(screen.queryByRole("region", { name: "Nhóm nhu cầu" })).toBeNull();
    await selectTemplate("Nhà mạng");
    fireEvent.click(screen.getByRole("button", { name: "Thêm cột từ mẫu" }));
    fireEvent.click(screen.getByRole("button", { name: "Thêm cột từ mẫu" }));
    expect(screen.getByRole("status").textContent).toContain("đã có đủ");
    expect(screen.queryByDisplayValue("Mã khách hàng / Account")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Lưu & áp dụng" }));
    await waitFor(() => expect(crmService.saveAndActivateLeadIntakeProfile).toHaveBeenCalledOnce());
    const input = vi.mocked(crmService.saveAndActivateLeadIntakeProfile).mock.calls[0][0];
    expect(input).toMatchObject({ goal: "Mục tiêu đã chỉnh", sourceDocumentIds: ["document-1"], needGroups: groups });
    expect(input.fields.slice(0, 3)).toMatchObject(fields);
    expect(input.fields.filter(field => field.type === "phone")).toHaveLength(1);
  });

  it("keeps manual column creation available without choosing a template", async () => {
    await open();
    fireEvent.click(screen.getByRole("button", { name: "Thêm cột" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Tên cột 4" }), { target: { value: "Mã nội bộ" } });
    fireEvent.click(screen.getByRole("button", { name: "Lưu & áp dụng" }));
    await waitFor(() => expect(crmService.saveAndActivateLeadIntakeProfile).toHaveBeenCalledOnce());
    expect(vi.mocked(crmService.saveAndActivateLeadIntakeProfile).mock.calls[0][0].fields).toHaveLength(4);
    expect(crmService.suggestLeadIntakeProfile).not.toHaveBeenCalled();
  });

  it("opens settings for a newly added column even when the list already has many columns", async () => {
    const existingFields = Array.from({ length: 6 }, (_, index) => ({
      key: `cot_${index + 1}`, label: `Cột ${index + 1}`, question: `Cột ${index + 1}`, type: "text" as const, required: false,
    }));
    vi.mocked(crmService.getLeadIntakeProfilesForAccount).mockResolvedValue({ profiles: [{
      status: "active", version: 1, fields: existingFields,
    }], fallbackProfiles: [] } as never);
    render(<LeadIntakeBuilderModal isOpen accounts={[]} hideOcrSettings onSaved={onSaved} onClose={onClose} />);
    await screen.findByDisplayValue("Cột 6");
    fireEvent.click(screen.getByRole("button", { name: "Thêm cột" }));
    expect(screen.getByRole("button", { name: "Tùy chỉnh cột 7" }).getAttribute("aria-expanded")).toBe("true");
    fireEvent.change(screen.getByRole("textbox", { name: "Tên cột 7" }), { target: { value: "Số liên hệ mới" } });
    fireEvent.click(screen.getByRole("button", { name: "Kiểu dữ liệu cột 7" }));
    fireEvent.click(await screen.findByRole("option", { name: "SĐT" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Gợi ý nhận diện dữ liệu cho cột Số liên hệ mới" }), {
      target: { value: "Số để liên hệ" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Lưu & áp dụng" }));
    await waitFor(() => expect(crmService.saveAndActivateLeadIntakeProfile).toHaveBeenCalledOnce());
    expect(vi.mocked(crmService.saveAndActivateLeadIntakeProfile).mock.calls[0][0].fields).toEqual(expect.arrayContaining([
      expect.objectContaining({ label: "Số liên hệ mới", question: "Số để liên hệ", type: "phone" }),
    ]));
  });

  it("does not silently truncate a template when the existing profile is near the column limit", async () => {
    const fields = Array.from({ length: 29 }, (_, index) => ({ key: `cot_${index}`, label: `Cột riêng ${index}`, question: "Thông tin", type: "text", required: false }));
    vi.mocked(crmService.getLeadIntakeProfilesForAccount).mockResolvedValue({ profiles: [{
      status: "active", version: 1, fields,
    }], fallbackProfiles: [] } as never);
    render(<LeadIntakeBuilderModal isOpen accounts={[]} hideOcrSettings onSaved={onSaved} onClose={onClose} />);
    await screen.findByDisplayValue("Cột riêng 0");
    await selectTemplate("Nhà mạng");
    fireEvent.click(screen.getByRole("button", { name: "Thêm cột từ mẫu" }));
    expect(screen.getByRole("alert").textContent).toContain("30 cột");
    expect(screen.queryByDisplayValue("Mã khách hàng / Account")).toBeNull();
    expect(screen.getAllByRole("textbox", { name: /^Tên cột/ })).toHaveLength(29);
    expect(crmService.saveAndActivateLeadIntakeProfile).not.toHaveBeenCalled();
  });

  it("preserves the edited template on save failure so it can be retried", async () => {
    await open();
    await selectTemplate("Nhà mạng");
    fireEvent.click(screen.getByRole("button", { name: "Dùng mẫu" }));
    vi.mocked(crmService.saveAndActivateLeadIntakeProfile).mockRejectedValueOnce(new Error("Không lưu được cấu hình"));
    fireEvent.click(screen.getByRole("button", { name: "Lưu & áp dụng" }));
    await screen.findByText("Không lưu được cấu hình");
    expect(screen.getByDisplayValue("Mã khách hàng / Account")).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Lưu & áp dụng" }));
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  });
});
