// @vitest-environment jsdom
import { useState } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CustomFieldPlan } from "../../../../shared/custom-fields/plan";
import { LeadTable } from "./LeadTable";
import { leadModuleDestinationService } from "../../../shared/services/leadModuleDestinationService";
import { LeadIntakeBuilderModal } from "./LeadIntakeBuilderModal";
import { CreateLeadModal } from "./CreateLeadModal";
import { crmService, type ActiveLeadIntakeProfile, type ExtendedLeadCard } from "../../services/crmService";
import { leadExcelImportService } from "../../services/leadExcelImportService";
import { DEFAULT_HIDDEN_SYSTEM_COLUMNS, downloadLeadsExcel, saveSheetLayout, type LeadAccountOption } from "./leadSheetUtils";

vi.mock("../../../shared/services/leadModuleDestinationService", () => ({
  leadModuleDestinationService: { resolveForLead: vi.fn() },
}));
vi.mock("../../services/leadExcelImportService", () => ({ leadExcelImportService: { list: vi.fn() } }));

vi.mock("./leadSheetUtils", async (importOriginal) => ({
  ...await importOriginal<typeof import("./leadSheetUtils")>(),
  downloadLeadsExcel: vi.fn(),
}));

vi.mock("../../../../../pages/Toast", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
  },
}));

vi.mock("../../services/crmService", () => ({
  crmService: {
    getActiveLeadIntakeProfiles: vi.fn(),
    getLeadPage: vi.fn(),
    getAllLeadRows: vi.fn(),
    applyLeadBulkAction: vi.fn(),
    updateLead: vi.fn(),
    createLead: vi.fn(),
    getLeadIntakeProfilesForAccount: vi.fn(),
    suggestLeadIntakeProfile: vi.fn(),
    saveLeadIntakeDraft: vi.fn(),
    saveAndActivateLeadIntakeProfile: vi.fn(),
    archiveLeadIntakeProfile: vi.fn(),
  },
}));

// jsdom has no native Popover API; emulate only its visibility for interaction tests.
Object.defineProperties(HTMLElement.prototype, {
  showPopover: { configurable: true, value() { this.style.display = "block"; } },
  hidePopover: { configurable: true, value() { this.style.display = "none"; } },
});

const accounts: LeadAccountOption[] = [
  { id: "fb-1", platform: "facebook", accountId: "page_spa_01", displayName: "Spa Hoa Hồng" },
  { id: "zalo-1", platform: "zalo", accountId: "zalo_01", displayName: "Zalo Tư Vấn" },
];

const activeProfiles: ActiveLeadIntakeProfile[] = [
  {
    id: "profile-1",
    platform: "facebook",
    accountId: "page_spa_01",
    version: 3,
    goal: "Tư vấn liệu trình chăm sóc da",
    completionMessage: "Cảm ơn chị đã để lại thông tin.",
    fields: [
      { key: "nhu_cau", label: "Dịch vụ quan tâm", question: "Chị quan tâm dịch vụ nào ạ?", type: "multi_select", required: true, options: ["Trị mụn", "Trẻ hóa da", "Tắm trắng"] },
      { key: "ngan_sach", label: "Ngân sách dự kiến", question: "Chị dự kiến ngân sách khoảng bao nhiêu ạ?", type: "currency", required: false, options: [] },
      { key: "dat_lich", label: "Xác nhận đặt lịch", question: "Chị muốn đặt lịch hẹn luôn không ạ?", type: "checkbox", required: false, options: [] },
    ],
  },
];

const sampleLead: ExtendedLeadCard = {
  id: "lead-1",
  customerName: "Nguyễn Minh Anh",
  phone: "0901234567",
  email: "minhanh@example.com",
  company: "",
  value: 5000000,
  avatar: "MA",
  productOfChoice: "Trị mụn",
  status: "warm",
  lastInteraction: "Quan tâm trị mụn",
  lastInteractionTime: "Vừa xong",
  sourcePlatform: "facebook",
  sourceAccountId: "page_spa_01",
  sourceConversationId: "conv-1",
  collectionStatus: "collecting",
  answers: {
    nhu_cau: "Trị mụn",
  },
  intakeFields: activeProfiles[0].fields,
};

beforeEach(() => {
  vi.resetAllMocks();
  localStorage.clear();
  vi.mocked(leadExcelImportService.list).mockResolvedValue([]);
  vi.mocked(leadModuleDestinationService.resolveForLead).mockResolvedValue({ targetModule: "healthcare", availableModules: ["healthcare"] });
  vi.mocked(crmService.getActiveLeadIntakeProfiles).mockResolvedValue(activeProfiles);
  vi.mocked(crmService.getLeadPage).mockResolvedValue({
    data: [sampleLead],
    total: 1,
    page: 1,
    limit: 25,
    totalPages: 1,
  });
  vi.mocked(crmService.getLeadIntakeProfilesForAccount).mockResolvedValue({
    profiles: [
      {
        _id: "profile-1",
        platform: "facebook",
        accountId: "page_spa_01",
        version: 3,
        status: "active",
        goal: "Tư vấn liệu trình chăm sóc da",
        completionMessage: "Cảm ơn chị.",
        fields: activeProfiles[0].fields,
      },
    ],
    fallbackProfiles: [],
  });
});

afterEach(() => {
  cleanup();
});

describe("LeadTable", () => {
  it("adds a branch contract column without changing chatbot fields and persists its visibility", async () => {
    localStorage.setItem("crm_lead_sheet_v2_layout_all", JSON.stringify({ version: 3, widths: {}, hiddenKeys: [] }));
    const page = vi.mocked(crmService.getLeadPage);
    page.mockImplementation(async options => ({
      data: [options.contractBranchId ? { ...sampleLead, legalContract: { number: "HĐ-09", signed: false, branchId: "main" } } : sampleLead],
      total: 1, page: 1, limit: 25, totalPages: 1,
    }));
    const table = <LeadTable searchQuery="" setSearchQuery={vi.fn()} onCreateLead={vi.fn()} canManageLeads
      deleteLead={vi.fn()} handleGoToChat={vi.fn()} activeChannel="all" companyCode="SPA01" branchId="main" accounts={accounts} />;
    const view = render(table);
    await screen.findByText(sampleLead.customerName);
    expect(screen.queryByRole("columnheader", { name: /Hợp đồng/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Thêm cột" }));
    const form = screen.getByLabelText("Tên cột mới").closest("form")!;
    fireEvent.click(within(form).getByLabelText("Kiểu dữ liệu"));
    fireEvent.click(await screen.findByText("Hợp đồng"));
    expect(within(form).queryByText("Chatbot chủ động hỏi trường này")).toBeNull();
    fireEvent.click(within(form).getByRole("button", { name: "Thêm cột" }));
    expect(await screen.findByRole("button", { name: /Bản nháp · HĐ-09/ })).toBeTruthy();
    expect(crmService.saveAndActivateLeadIntakeProfile).not.toHaveBeenCalled();
    view.unmount();
    render(table);
    await screen.findByRole("button", { name: /Bản nháp · HĐ-09/ });
    fireEvent.click(screen.getByRole("button", { name: /Cột hiển thị/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Hợp đồng" }));
    expect(screen.queryByRole("button", { name: /Bản nháp · HĐ-09/ })).toBeNull();
  });
  it("keeps the standard Lead sheet but hides the custom column action on Basic", async () => {
    render(<CustomFieldPlan.Provider value={false}><LeadTable searchQuery="" setSearchQuery={vi.fn()} onCreateLead={vi.fn()}
      deleteLead={vi.fn()} handleGoToChat={vi.fn()} activeChannel="all" companyCode="A" branchId="main" canManageLeads /></CustomFieldPlan.Provider>);
    await screen.findByText("Họ và tên");
    expect(screen.queryByRole("button", { name: "Thêm cột" })).toBeNull();
  });
  it("loads and selects all 1141 Leads across backend pages, and keeps show-all after totals grow", async () => {
    const actual = await vi.importActual<typeof import("../../services/crmService")>("../../services/crmService");
    const rows = Array.from({ length: 1141 }, (_, i) => ({ ...sampleLead, id: `lead-${i}`, customerName: `Khách ${i + 1}` }));
    const getPage = vi.spyOn(actual.crmService, "getLeadPage").mockImplementation(async options => {
      const page = options?.page ?? 1;
      const limit = Math.min(options?.limit ?? 25, 1000);
      return { data: rows.slice((page - 1) * limit, page * limit), total: rows.length, page, limit, totalPages: Math.ceil(rows.length / limit) };
    });
    vi.mocked(crmService.getLeadPage).mockImplementation(getPage);
    vi.mocked(crmService.getAllLeadRows).mockImplementation(actual.crmService.getAllLeadRows);
    const props = { searchQuery: "", setSearchQuery: vi.fn(), onCreateLead: vi.fn(), deleteLead: vi.fn(), handleGoToChat: vi.fn(), activeChannel: "all" as const, companyCode: "A", branchId: "main" };
    try {
      const view = render(<LeadTable {...props} />);
      await screen.findByText("Khách 1");
      fireEvent.click(screen.getByRole("button", { name: "Số dòng mỗi trang" }));
      fireEvent.click(screen.getByRole("option", { name: "Hiển thị hết" }));
      await screen.findByText("Hiển thị thêm Lead");
      // The virtualized sheet renders the first hundred rows while selecting across all pages.
      const loaded = vi.mocked(crmService.getAllLeadRows).mock.results.at(-1)!.value;
      expect((await loaded).at(-1)?.customerName).toBe("Khách 1141");
      expect(getPage).toHaveBeenCalledWith(expect.objectContaining({ page: 2, limit: 1000, channel: "all" }));
      fireEvent.click(screen.getByRole("checkbox", { name: "Chọn tất cả Lead trên trang này" }));
      expect(screen.getByText("Đã chọn 1141 Lead")).toBeTruthy();
      rows.push({ ...sampleLead, id: "lead-new", customerName: "Khách mới" });
      view.rerender(<LeadTable {...props} refreshToken={1} />);
      await waitFor(async () => {
        const refreshed = vi.mocked(crmService.getAllLeadRows).mock.results.at(-1)!.value;
        expect((await refreshed).at(-1)?.customerName).toBe("Khách mới");
      });
      expect(screen.getByRole("button", { name: "Số dòng mỗi trang" }).textContent).toContain("Hiển thị hết");
    } finally {
      getPage.mockRestore();
    }
  }, 30000);

  it("disables selection while loading all Leads and after an incomplete load fails", async () => {
    let reject!: (error: Error) => void;
    vi.mocked(crmService.getAllLeadRows).mockReturnValue(new Promise((_, fail) => { reject = fail; }));
    render(<LeadTable searchQuery="" setSearchQuery={vi.fn()} onCreateLead={vi.fn()} deleteLead={vi.fn()} handleGoToChat={vi.fn()} activeChannel="all" companyCode="A" branchId="main" />);
    await screen.findByText(sampleLead.customerName);
    fireEvent.click(screen.getByRole("button", { name: "Số dòng mỗi trang" }));
    fireEvent.click(screen.getByRole("option", { name: "Hiển thị hết" }));
    await waitFor(() => expect(crmService.getAllLeadRows).toHaveBeenCalled());
    expect(screen.getByRole("checkbox", { name: "Chọn tất cả Lead trên trang này" })).toHaveProperty("disabled", true);
    await act(async () => reject(new Error("Không tải được trang tiếp theo")));
    expect(await screen.findByText("Không tải được trang tiếp theo")).toBeTruthy();
    expect(screen.getByRole("checkbox", { name: "Chọn tất cả Lead trên trang này" })).toHaveProperty("disabled", true);
    expect(screen.queryByText("Đã chọn 1 Lead")).toBeNull();
  });

  it("allows only managers to open Excel import and identifies imported Leads", async () => {
    localStorage.setItem("crm_lead_sheet_v2_layout_all", JSON.stringify({ widths: {}, hiddenKeys: [] }));
    vi.mocked(crmService.getLeadPage).mockResolvedValue({ data: [{ ...sampleLead, sourcePlatform: undefined, sourceAccountId: undefined, excelImportSource: "Phòng khám" }], total: 1, page: 1, limit: 25, totalPages: 1 });
    const props = { searchQuery: "", setSearchQuery: vi.fn(), onCreateLead: vi.fn(), deleteLead: vi.fn(), handleGoToChat: vi.fn(), activeChannel: "all" as const, companyCode: "A", branchId: "main" };
    const view = render(<LeadTable {...props} />);
    await screen.findByText("Excel");
    fireEvent.click(screen.getByRole("button", { name: "Quản lý" }));
    expect(screen.queryByRole("button", { name: "Nhập Excel" })).toBeNull();
    view.rerender(<LeadTable {...props} canManageLeads />);
    expect(screen.getByRole("button", { name: "Nhập Excel" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Nhập Excel" }));
    const dialog = await screen.findByRole("dialog", { name: "Nhập Excel vào Lead" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Đóng" }));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Quản lý" })));
  });
  it("shows the read-only creation time in Vietnam time and remembers when the user hides the column", async () => {
    vi.mocked(crmService.getLeadPage).mockResolvedValue({ data: [{ ...sampleLead, createdAt: "2026-11-18T17:00:00Z" }], total: 1, page: 1, limit: 25, totalPages: 1 });
    const worksheet = <LeadTable searchQuery="" setSearchQuery={vi.fn()} onCreateLead={vi.fn()} deleteLead={vi.fn()}
      handleGoToChat={vi.fn()} activeChannel="all" companyCode="SPA01" branchId="main" accounts={accounts} />;
    const view = render(worksheet);
    const timestamp = await screen.findByText("19/11/2026 00:00");
    expect(timestamp.tagName).toBe("TIME");
    expect(timestamp.getAttribute("datetime")).toBe("2026-11-18T17:00:00.000Z");
    expect(timestamp.closest("td")?.querySelector("input,textarea,[contenteditable=true]")).toBeNull();
    expect(screen.getByRole("columnheader", { name: /Ngày tạo Lead/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Cột hiển thị/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Ngày tạo Lead" }));
    expect(screen.queryByText("19/11/2026 00:00")).toBeNull();
    view.unmount();
    render(worksheet);
    await screen.findByText(sampleLead.customerName);
    expect(screen.queryByRole("columnheader", { name: /Ngày tạo Lead/ })).toBeNull();
  });
  it("keeps the Zalo UID column hidden on saved worksheets until enabled, then shows the UID with its OA", async () => {
    localStorage.setItem("crm_lead_sheet_v2_layout_all", JSON.stringify({ widths: {}, hiddenKeys: ["email"] }));
    const zaloLead = { ...sampleLead, sourcePlatform: "zalo" as const, sourceAccountId: "zalo_01" };
    const uid = "0012345678901234567";
    const getLeadPage = vi.mocked(crmService.getLeadPage);
    getLeadPage.mockImplementation(async options => ({
      data: [options?.includeZaloUid ? { ...zaloLead, zaloIdentity: { uid, oaId: "zalo_01" } } : zaloLead],
      total: 1, page: 1, limit: 25, totalPages: 1,
    }));
    const worksheet = <LeadTable searchQuery="" setSearchQuery={vi.fn()} onCreateLead={vi.fn()}
      deleteLead={vi.fn()} handleGoToChat={vi.fn()} activeChannel="all" companyCode="SPA01" branchId="main" accounts={accounts} />;

    const view = render(worksheet);
    await screen.findByText(sampleLead.customerName);
    expect(screen.queryByRole("columnheader", { name: "UID Zalo" })).toBeNull();
    expect(getLeadPage.mock.lastCall?.[0]).not.toHaveProperty("includeZaloUid");

    fireEvent.click(screen.getByRole("button", { name: /Cột hiển thị/ }));
    const option = screen.getByRole<HTMLInputElement>("checkbox", { name: "UID Zalo" });
    expect(option.checked).toBe(false);
    fireEvent.click(option);

    const uidLabel = await screen.findByText(`UID ${uid}`);
    expect(uidLabel.closest("td")).toBe(screen.getByText("OA zalo_01").closest("td"));
    expect(getLeadPage.mock.lastCall?.[0]).toMatchObject({ includeZaloUid: true });
    view.unmount();

    render(worksheet);
    expect(await screen.findByText(`UID ${uid}`)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Cột hiển thị/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: "UID Zalo" }));
    await waitFor(() => expect(getLeadPage.mock.lastCall?.[0]).not.toHaveProperty("includeZaloUid"));
    expect(screen.queryByText(`UID ${uid}`)).toBeNull();
  });

  it("passes only checked Leads and their collected fields to the Zalo send popup", async () => {
    const chosen = { ...sampleLead, sourcePlatform: "zalo" as const, sourceAccountId: "123456" };
    vi.mocked(crmService.getLeadPage).mockResolvedValue({ data: [chosen, { ...sampleLead, id: "lead-2", customerName: "Khách chưa chọn" }], total: 2, page: 1, limit: 25, totalPages: 1 });
    const send = vi.fn();
    render(<LeadTable searchQuery="Minh" setSearchQuery={vi.fn()} onCreateLead={vi.fn()} deleteLead={vi.fn()} handleGoToChat={vi.fn()}
      activeChannel="all" companyCode="SPA01" branchId="main" canManageLeads onSendZalo={send} />);
    fireEvent.click(await screen.findByRole("checkbox", { name: `Chọn ${sampleLead.customerName}, dòng 1` }));
    fireEvent.click(screen.getByRole("button", { name: "Gửi mẫu Zalo" }));
    expect(send).toHaveBeenCalledExactlyOnceWith(["lead-1"], false, "123456", [chosen]);
    expect(screen.getByRole("checkbox", { name: `Chọn ${sampleLead.customerName}, dòng 1` })).toHaveProperty("checked", true);
  });
  it("opens row sync from the action menu while selected Leads can still be sent a Zalo template", async () => {
    const send = vi.fn();
    render(<LeadTable searchQuery="" setSearchQuery={vi.fn()} onCreateLead={vi.fn()} deleteLead={vi.fn()}
      handleGoToChat={vi.fn()} activeChannel="all" companyCode="SPA01" branchId="main" canManageLeads onSendZalo={send} />);
    fireEvent.click(await screen.findByRole("checkbox", { name: `Chọn ${sampleLead.customerName}, dòng 1` }));
    expect(screen.getByRole("button", { name: "Gửi mẫu Zalo" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: `Thao tác cho ${sampleLead.customerName}` }));
    const sync = within(screen.getByRole("group", { name: `Thao tác cho ${sampleLead.customerName}` })).getByRole("button", { name: "Đồng bộ khách hàng" });
    fireEvent.click(sync);
    expect(await screen.findByRole("dialog", { name: `Đồng bộ Lead: ${sampleLead.customerName}` })).toBeTruthy();
    await waitFor(() => expect(leadModuleDestinationService.resolveForLead).toHaveBeenCalledWith(sampleLead.id, expect.any(AbortSignal)));
    expect(send).not.toHaveBeenCalled();
    expect(screen.getByRole("checkbox", { name: `Chọn ${sampleLead.customerName}, dòng 1`, hidden: true })).toHaveProperty("checked", true);
  });

  it("groups row actions in one dropdown without changing their handlers", async () => {
    const chat = vi.fn();
    render(<LeadTable searchQuery="" setSearchQuery={vi.fn()} onCreateLead={vi.fn()} deleteLead={vi.fn()}
      handleGoToChat={chat} activeChannel="all" companyCode="SPA01" branchId="main" canManageLeads />);
    const actions = await screen.findByRole("button", { name: `Thao tác cho ${sampleLead.customerName}` });
    expect(screen.queryByRole("button", { name: `Mở hội thoại với ${sampleLead.customerName}` })).toBeNull();
    expect(screen.queryByRole("button", { name: `Xóa ${sampleLead.customerName}` })).toBeNull();
    fireEvent.click(actions);
    const rowMenu = within(screen.getByRole("group", { name: `Thao tác cho ${sampleLead.customerName}` }));
    expect(rowMenu.getByRole("button", { name: "Đồng bộ khách hàng" })).toHaveProperty("disabled", false);
    fireEvent.click(screen.getByRole("button", { name: `Mở hội thoại với ${sampleLead.customerName}` }));
    expect(chat).toHaveBeenCalledExactlyOnceWith(sampleLead.customerName, sampleLead.sourceConversationId, sampleLead.sourcePlatform, sampleLead.sourceAccountId);
    expect(screen.queryByRole("button", { name: `Xóa ${sampleLead.customerName}` })).toBeNull();
  });

  it("hides Zalo send and history controls when no linked account callback is provided", async () => {
    render(<LeadTable searchQuery="" setSearchQuery={vi.fn()} onCreateLead={vi.fn()} deleteLead={vi.fn()}
      handleGoToChat={vi.fn()} activeChannel="all" companyCode="SPA01" branchId="main" canManageLeads />);
    fireEvent.click(await screen.findByRole("checkbox", { name: `Chọn ${sampleLead.customerName}, dòng 1` }));
    expect(screen.queryByRole("button", { name: "Gửi mẫu Zalo" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: `Thao tác cho ${sampleLead.customerName}` }));
    fireEvent.click(screen.getByRole("button", { name: "Xem chi tiết" }));
    const drawer = within(screen.getByRole("dialog", { name: sampleLead.customerName }));
    expect(drawer.queryByRole("button", { name: "Gửi mẫu Zalo" })).toBeNull();
    fireEvent.click(drawer.getByRole("button", { name: "Thao tác khác của Lead" }));
    expect(drawer.queryByRole("button", { name: "Lịch sử gửi Zalo" })).toBeNull();
  });

  it("keeps module sync and Zalo visible in details and groups history and deletion under Thêm", async () => {
    const send = vi.fn();
    render(<LeadTable searchQuery="" setSearchQuery={vi.fn()} onCreateLead={vi.fn()} deleteLead={vi.fn()}
      handleGoToChat={vi.fn()} activeChannel="all" companyCode="SPA01" branchId="main" canManageLeads onSendZalo={send} />);
    fireEvent.click(await screen.findByRole("button", { name: `Thao tác cho ${sampleLead.customerName}` }));
    fireEvent.click(screen.getByRole("button", { name: "Xem chi tiết" }));
    const drawer = within(screen.getByRole("dialog", { name: sampleLead.customerName }));
    expect(drawer.getByRole("button", { name: "Đồng bộ khách hàng" })).toBeTruthy();
    expect(drawer.getByRole("button", { name: "Gửi mẫu Zalo" })).toBeTruthy();
    expect(drawer.queryByRole("button", { name: "Xóa Lead" })).toBeNull();
    expect(drawer.queryByRole("button", { name: "Lịch sử gửi Zalo" })).toBeNull();
    fireEvent.click(drawer.getByRole("button", { name: "Thao tác khác của Lead" }));
    fireEvent.click(drawer.getByRole("button", { name: "Lịch sử gửi Zalo" }));
    expect(send).toHaveBeenCalledExactlyOnceWith([sampleLead.id], true, undefined);
  });

  it("opens bulk module preview for exactly checked Leads and preserves the selection on close", async () => {
    vi.mocked(crmService.getLeadPage).mockResolvedValue({ data: [sampleLead, { ...sampleLead, id: "other", customerName: "Chưa chọn" }], total: 2, totalPages: 1, page: 1, limit: 25 });
    render(<LeadTable searchQuery="" setSearchQuery={vi.fn()} onCreateLead={vi.fn()} deleteLead={vi.fn()}
      handleGoToChat={vi.fn()} activeChannel="all" companyCode="SPA01" branchId="main" canManageLeads />);
    const selected = await screen.findByRole("checkbox", { name: `Chọn ${sampleLead.customerName}, dòng 1` });
    fireEvent.click(selected);
    fireEvent.click(screen.getByRole("button", { name: "Đồng bộ khách hàng" }));
    const preview = within(screen.getByRole("dialog", { name: "Đồng bộ các Lead đã chọn sang module" }));
    expect(preview.getByRole("article", { name: `Lead 1: ${sampleLead.customerName}` })).toBeTruthy();
    expect(preview.queryByText("Chưa chọn")).toBeNull();
    fireEvent.click(preview.getAllByRole("button", { name: "Đóng" }).at(-1)!);
    expect(selected).toHaveProperty("checked", true);
    fireEvent.click(screen.getByRole("button", { name: `Thao tác cho ${sampleLead.customerName}` }));
    expect(within(screen.getByRole("group", { name: `Thao tác cho ${sampleLead.customerName}` })).getByRole("button", { name: "Đồng bộ khách hàng" })).toHaveProperty("disabled", false);
  });

  it("updates only the selected page in one batch", async () => {
    vi.mocked(crmService.getLeadPage).mockResolvedValue({
      data: [sampleLead, { ...sampleLead, id: "lead-2", customerName: "Khách thứ hai" }],
      total: 28, page: 1, limit: 25, totalPages: 2,
    });
    vi.mocked(crmService.applyLeadBulkAction).mockResolvedValue({ affected: 2, skipped: 0 });
    render(<LeadTable searchQuery="" setSearchQuery={vi.fn()} onCreateLead={vi.fn()}
      deleteLead={vi.fn()} handleGoToChat={vi.fn()} activeChannel="all" companyCode="SPA01" branchId="main"
      canManageLeads />);

    fireEvent.click(await screen.findByRole("checkbox", { name: `Chọn ${sampleLead.customerName}, dòng 1` }));
    const selectPage = screen.getByRole("checkbox", { name: "Chọn tất cả Lead trên trang này" });
    expect(selectPage).toHaveProperty("indeterminate", true);
    fireEvent.click(selectPage);
    expect(selectPage).toHaveProperty("checked", true);
    const actions = within(screen.getByRole("group", { name: "Thao tác hàng loạt Lead" }));
    expect(actions.getByText("Đã chọn 2 Lead")).toBeTruthy();
    fireEvent.click(actions.getByRole("button", { name: "Thao tác khác" }));
    fireEvent.click(actions.getByRole("button", { name: "Trạng thái chốt hàng loạt" }));
    fireEvent.click(within(screen.getByRole("listbox")).getByRole("option", { name: "Đã chốt" }));
    fireEvent.click(actions.getByRole("button", { name: "Áp dụng" }));

    await waitFor(() => expect(screen.queryByRole("group", { name: "Thao tác hàng loạt Lead" })).toBeNull());
    expect(crmService.applyLeadBulkAction).toHaveBeenCalledExactlyOnceWith(["lead-1", "lead-2"], {
      action: "update", status: "won",
    });
    expect(crmService.updateLead).not.toHaveBeenCalled();
  });

  it("confirms the selected IDs before deleting leads", async () => {
    vi.mocked(crmService.applyLeadBulkAction).mockResolvedValue({ affected: 1, skipped: 0 });
    render(<LeadTable searchQuery="" setSearchQuery={vi.fn()} onCreateLead={vi.fn()}
      deleteLead={vi.fn()} handleGoToChat={vi.fn()} activeChannel="all" companyCode="SPA01" branchId="main"
      canManageLeads />);

    fireEvent.click(await screen.findByRole("checkbox", { name: `Chọn ${sampleLead.customerName}, dòng 1` }));
    fireEvent.click(screen.getByRole("button", { name: "Thao tác khác" }));
    fireEvent.click(screen.getByRole("button", { name: "Xóa đã chọn" }));
    expect(crmService.applyLeadBulkAction).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Xóa các Lead đã chọn" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(crmService.applyLeadBulkAction).toHaveBeenCalledExactlyOnceWith(["lead-1"], { action: "delete" });
  });

  it("lets readers export just the selected rows and clears selection when search changes", async () => {
    const props = {
      setSearchQuery: vi.fn(), onCreateLead: vi.fn(), deleteLead: vi.fn(), handleGoToChat: vi.fn(),
      activeChannel: "all" as const, companyCode: "SPA01", branchId: "main",
    };
    const { rerender } = render(<LeadTable {...props} searchQuery="" />);
    fireEvent.click(await screen.findByRole("checkbox", { name: `Chọn ${sampleLead.customerName}, dòng 1` }));
    const actions = within(screen.getByRole("group", { name: "Thao tác hàng loạt Lead" }));
    fireEvent.click(actions.getByRole("button", { name: "Thao tác khác" }));
    expect(actions.queryByRole("button", { name: "Áp dụng" })).toBeNull();
    expect(actions.queryByRole("button", { name: "Xóa đã chọn" })).toBeNull();
    fireEvent.click(actions.getByRole("button", { name: "Xuất Excel đã chọn" }));
    await waitFor(() => expect(downloadLeadsExcel).toHaveBeenCalledExactlyOnceWith([sampleLead], expect.any(Array)));
    expect(crmService.getAllLeadRows).not.toHaveBeenCalled();

    rerender(<LeadTable {...props} searchQuery="Khách khác" />);
    expect(screen.queryByRole("group", { name: "Thao tác hàng loạt Lead" })).toBeNull();
  });

  it("keeps sync available in row actions while protecting leads already transferred to a native module", async () => {
    vi.mocked(crmService.getLeadPage).mockResolvedValue({
      data: [sampleLead, {
        ...sampleLead,
        id: "lead-2",
        customerName: "Học viên cũ",
        customerTransfer: { destination: "students", targetRecordId: "student-1", completedAt: "2026-11-16" },
      }],
      total: 2,
      page: 1,
      limit: 25,
      totalPages: 1,
    });

    render(<LeadTable searchQuery="" setSearchQuery={vi.fn()} onCreateLead={vi.fn()}
      deleteLead={vi.fn()} handleGoToChat={vi.fn()} activeChannel="all" companyCode="SPA01" branchId="main"
      accounts={accounts} enabledModules={["student"]} />);

    fireEvent.click(await screen.findByRole("button", { name: "Thao tác cho Học viên cũ" }));
    expect(within(screen.getByRole("group", { name: "Thao tác cho Học viên cũ" })).getByRole("button", { name: "Đã đồng bộ khách hàng" })).toHaveProperty("disabled", true);
    fireEvent.click(screen.getByRole("button", { name: "Thao tác cho Học viên cũ" }));
    fireEvent.click(screen.getByRole("button", { name: `Thao tác cho ${sampleLead.customerName}` }));
    expect(within(screen.getByRole("group", { name: `Thao tác cho ${sampleLead.customerName}` })).getByRole("button", { name: "Đồng bộ khách hàng" })).toHaveProperty("disabled", false);
  });

  it("waits one second after the last search edit before fetching", async () => {
    const props = {
      setSearchQuery: vi.fn(), onCreateLead: vi.fn(), deleteLead: vi.fn(), handleGoToChat: vi.fn(),
      activeChannel: "facebook" as const, accountId: "page_spa_01", companyCode: "SPA01",
      branchId: "main", accounts,
    };
    const { rerender } = render(<LeadTable {...props} searchQuery="" />);
    await screen.findByText("Nguyễn Minh Anh");
    vi.mocked(crmService.getLeadPage).mockClear();
    vi.useFakeTimers();
    try {
      rerender(<LeadTable {...props} searchQuery="Minh" />);
      await act(() => vi.advanceTimersByTimeAsync(600));
      rerender(<LeadTable {...props} searchQuery="Minh Anh" />);
      await act(() => vi.advanceTimersByTimeAsync(999));
      expect(crmService.getLeadPage).not.toHaveBeenCalled();
      await act(() => vi.advanceTimersByTimeAsync(1));
      expect(crmService.getLeadPage).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ search: "Minh Anh", page: 1 }));
    } finally {
      vi.useRealTimers();
    }
  });

  it("creates a manual Lead from the editable columns visible in the current worksheet", async () => {
    saveSheetLayout("facebook:page_spa_01", {
      widths: {},
      hiddenKeys: [...DEFAULT_HIDDEN_SYSTEM_COLUMNS.filter(key => key !== "email"), "intake:dat_lich"],
    });
    const onSave = vi.fn().mockResolvedValue(undefined);
    function Worksheet() {
      const [columns, setColumns] = useState<Parameters<typeof CreateLeadModal>[0]["columns"]>();
      return <>
        <LeadTable searchQuery="" setSearchQuery={vi.fn()} onCreateLead={setColumns}
          deleteLead={vi.fn()} handleGoToChat={vi.fn()} activeChannel="facebook" accountId="page_spa_01"
          companyCode="SPA01" branchId="main" accounts={accounts} />
        {columns && <CreateLeadModal columns={columns} scope={{ platform: "facebook", accountId: "page_spa_01" }}
          accounts={accounts} conversations={[]} onSave={onSave} onClose={vi.fn()} />}
      </>;
    }
    render(<Worksheet />);
    await screen.findByText("Nguyễn Minh Anh");
    fireEvent.click(screen.getByRole("button", { name: "Thêm Lead" }));
    const form = within(screen.getByRole("dialog", { name: "Thêm Lead" }));
    expect(form.queryByRole("textbox", { name: "Họ tên" })).toBeNull();
    expect(form.queryByLabelText("Số điện thoại")).toBeNull();
    expect(form.queryByLabelText("Xác nhận đặt lịch")).toBeNull();
    expect(form.getByRole("textbox", { name: "Email" })).toBeTruthy();
    fireEvent.click(form.getByRole("checkbox", { name: "Trị mụn" }));
    fireEvent.change(form.getByLabelText("Ngân sách dự kiến"), { target: { value: "0" } });
    fireEvent.click(form.getByRole("button", { name: "Lưu Lead" }));
    await waitFor(() => expect(onSave).toHaveBeenCalledWith(expect.objectContaining({
      sourcePlatform: "facebook", sourceAccountId: "page_spa_01",
      customerName: "Khách mới", answers: { nhu_cau: "Trị mụn", ngan_sach: "0" },
    })));
    expect(onSave.mock.calls[0][0]).not.toHaveProperty("sourceConversationId");
  });

  it("deduplicates overlapping custom and system fields in CreateLeadModal and updates system fields by default", async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    const duplicateColumns: Parameters<typeof CreateLeadModal>[0]["columns"] = [
      { key: "intake:so_dien_thoai", answerKey: "so_dien_thoai", label: "Số điện thoại", kind: "intake", type: "phone", editable: true, required: true, defaultWidth: 160 },
      { key: "phone", label: "Số điện thoại", kind: "system", type: "phone", editable: true, required: false, defaultWidth: 160 },
      { key: "intake:ho_va_ten", answerKey: "ho_va_ten", label: "Họ và tên", kind: "intake", type: "text", editable: true, required: true, defaultWidth: 160 },
      { key: "customerName", label: "Tên hệ thống", kind: "system", type: "text", editable: true, required: false, defaultWidth: 160 },
      { key: "intake:dia_chi", answerKey: "dia_chi", label: "Địa chỉ", kind: "intake", type: "text", editable: true, required: false, defaultWidth: 160 },
    ];
    render(
      <CreateLeadModal
        columns={duplicateColumns}
        accounts={accounts}
        conversations={[]}
        onSave={onSave}
        onClose={vi.fn()}
      />,
    );
    const form = within(screen.getByRole("dialog", { name: "Thêm Lead" }));
    expect(form.getAllByLabelText("Số điện thoại")).toHaveLength(1);
    expect(form.queryByLabelText("Tên hệ thống")).toBeNull();
    const nameInput = form.getByLabelText("Họ và tên");
    expect(nameInput).toBeTruthy();
    const allInputs = form.getAllByRole("textbox");
    expect(allInputs[0]).toBe(nameInput);

    fireEvent.change(nameInput, { target: { value: "Nguyễn Văn An" } });
    fireEvent.change(form.getByLabelText("Số điện thoại"), { target: { value: "0901234567" } });
    fireEvent.change(form.getByLabelText("Địa chỉ"), { target: { value: "Hà Nội" } });
    fireEvent.click(form.getByRole("button", { name: "Lưu Lead" }));

    await waitFor(() =>
      expect(onSave).toHaveBeenCalledWith(
        expect.objectContaining({
          customerName: "Nguyễn Văn An",
          phone: "0901234567",
          answers: {
            ho_va_ten: "Nguyễn Văn An",
            so_dien_thoai: "0901234567",
            dia_chi: "Hà Nội",
          },
        }),
      ),
    );
  });
  it("prefills and activates the required contact columns without opening field details", async () => {
    vi.mocked(crmService.getLeadIntakeProfilesForAccount).mockResolvedValue({ profiles: [], fallbackProfiles: [] });
    render(<LeadIntakeBuilderModal isOpen accounts={accounts} initialAccountKey="zalo:zalo_01"
      onClose={vi.fn()} onSaved={vi.fn()} />);
    const dialog = within(screen.getByRole("dialog", { name: "Thiết lập thu thập Lead" }));
    const name = await dialog.findByRole<HTMLInputElement>("checkbox", { name: "Bắt buộc thu thập cột Họ và tên" });
    const phone = dialog.getByRole<HTMLInputElement>("checkbox", { name: "Bắt buộc thu thập cột Số điện thoại" });
    expect(name.checked).toBe(true);
    expect(phone.checked).toBe(true);
    expect(dialog.queryByLabelText("Kiểu dữ liệu cột 2")).toBeNull();
    fireEvent.click(dialog.getByRole("button", { name: "Lưu & áp dụng" }));
    await waitFor(() => expect(crmService.saveAndActivateLeadIntakeProfile).toHaveBeenCalledWith(expect.objectContaining({
      platform: "zalo", accountId: "zalo_01",
      fields: [expect.objectContaining({ key: "ho_va_ten", required: true }),
        expect.objectContaining({ key: "so_dien_thoai", type: "phone", required: true }),
        expect.objectContaining({ key: "nhu_cau", required: true })],
    })));
  });

  it("publishes the fields already configured on a Page as one company profile", async () => {
    const onSaved = vi.fn();
    render(<LeadIntakeBuilderModal isOpen accounts={accounts} initialAccountKey="facebook:page_spa_01"
      onClose={vi.fn()} onSaved={onSaved} />);
    const dialog = within(screen.getByRole("dialog", { name: "Thiết lập thu thập Lead" }));
    await dialog.findByDisplayValue("Dịch vụ quan tâm");
    fireEvent.click(dialog.getByRole("button", { name: "Phạm vi áp dụng" }));
    fireEvent.click(dialog.getByRole("option", { name: "Dùng bộ trường này cho mọi Page/OA" }));
    fireEvent.click(dialog.getByRole("button", { name: "Lưu & áp dụng" }));

    await waitFor(() => expect(onSaved).toHaveBeenCalledExactlyOnceWith(null, true));
    expect(crmService.saveAndActivateLeadIntakeProfile).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      applyToAllAccounts: true, fields: activeProfiles[0].fields,
    }));
    expect(vi.mocked(crmService.saveAndActivateLeadIntakeProfile).mock.calls[0][0]).not.toHaveProperty("platform");
  });

  it("shows the same shared columns on all worksheets, including existing leads without those fields", async () => {
    vi.mocked(crmService.getActiveLeadIntakeProfiles).mockResolvedValue([...activeProfiles, {
      id: "company", applyToAllAccounts: true,
      fields: [{ key: "ma_khach", label: "Mã khách chung", question: "Mã khách của mình?", type: "text" }],
    }]);
    const props = {
      searchQuery: "", setSearchQuery: vi.fn(), onCreateLead: vi.fn(), deleteLead: vi.fn(), handleGoToChat: vi.fn(),
      companyCode: "SPA01", branchId: "main", accounts,
    };
    const { rerender } = render(<LeadTable {...props} activeChannel="all" />);

    expect(await screen.findByRole("button", { name: "Mã khách chung" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Dịch vụ quan tâm" })).toBeNull();
    fireEvent.click(await screen.findByRole("button", { name: "Thao tác cho Nguyễn Minh Anh" }));
    fireEvent.click(screen.getByRole("button", { name: "Xem chi tiết" }));
    expect(screen.getByLabelText("Mã khách chung")).toBeTruthy();
    expect(screen.queryByLabelText("Dịch vụ quan tâm")).toBeNull();
    fireEvent.click(within(screen.getByRole("dialog")).getByText("Đóng"));
    rerender(<LeadTable {...props} activeChannel="facebook" accountId="page_spa_01" />);
    expect(screen.getByRole("button", { name: "Mã khách chung" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Dịch vụ quan tâm" })).toBeNull();
  });

  it("adds AI suggestions without replacing existing Lead columns", async () => {
    vi.mocked(crmService.suggestLeadIntakeProfile).mockResolvedValue({
      version: 4, status: "draft", goal: "Tư vấn", completionMessage: "Cảm ơn", sourceDocumentIds: [],
      fields: [{ ...activeProfiles[0].fields[0], label: "Tên khác" },
        { key: "email", label: "Email", type: "email", question: "Email liên hệ", required: false }],
    });
    render(<LeadIntakeBuilderModal isOpen accounts={accounts} initialAccountKey="facebook:page_spa_01"
      onClose={vi.fn()} onSaved={vi.fn()} />);
    const dialog = within(screen.getByRole("dialog", { name: "Thiết lập thu thập Lead" }));
    await dialog.findByDisplayValue("Dịch vụ quan tâm");
    expect(dialog.getByRole<HTMLInputElement>("checkbox", { name: "Bắt buộc thu thập cột Ngân sách dự kiến" }).checked).toBe(false);
    fireEvent.click(dialog.getByRole("button", { name: "AI gợi ý" }));
    fireEvent.click(dialog.getByRole("button", { name: "Gợi ý cột" }));
    expect(await dialog.findByDisplayValue("Email")).toBeTruthy();
    expect(dialog.getByDisplayValue("Dịch vụ quan tâm")).toBeTruthy();
    expect(dialog.queryByDisplayValue("Tên khác")).toBeNull();
    expect(crmService.saveAndActivateLeadIntakeProfile).not.toHaveBeenCalled();
  });

  it("selects one Lead Page from the compact dropdown and keeps custom chatbot columns", async () => {
    const onSelectAccountScope = vi.fn();
    render(
      <LeadTable
        searchQuery=""
        setSearchQuery={vi.fn()}
        onCreateLead={vi.fn()}
        deleteLead={vi.fn()}
        handleGoToChat={vi.fn()}
        activeChannel="facebook"
        accountId="page_spa_01"
        companyCode="SPA01"
        branchId="main"
        accounts={accounts}
        onSelectAccountScope={onSelectAccountScope}
      />,
    );

    expect(await screen.findByText("Nguyễn Minh Anh")).toBeTruthy();
    const pageFilter = screen.getByRole("button", { name: "Lọc Lead theo Page" });
    expect(pageFilter.textContent).toContain("Spa Hoa Hồng");
    fireEvent.click(pageFilter);
    expect(screen.getByRole("option", { name: /Spa Hoa Hồng/ }).getAttribute("aria-selected")).toBe("true");
    expect(screen.getByRole("option", { name: "Tất cả Lead" })).toBeTruthy();
    expect(screen.getByRole("columnheader", { name: /Dịch vụ quan tâm/ })).toBeTruthy();
    expect(screen.getByRole("columnheader", { name: /Ngân sách dự kiến/ })).toBeTruthy();
    expect(screen.getByRole("columnheader", { name: /Xác nhận đặt lịch/ })).toBeTruthy();
    expect(screen.queryByRole("columnheader", { name: /Email/ })).toBeNull();
    expect(screen.queryByRole("columnheader", { name: /Doanh nghiệp/ })).toBeNull();
    expect(screen.queryByRole("columnheader", { name: /Giá trị dự kiến/ })).toBeNull();
    expect(screen.queryByText(/Nhập dữ liệu/)).toBeNull();

    fireEvent.click(screen.getByRole("option", { name: /Zalo Tư Vấn/ }));
    expect(pageFilter.textContent).toContain("Đã chọn 2 Page");
    expect(screen.getByRole("option", { name: /Zalo Tư Vấn/ }).getAttribute("aria-selected")).toBe("true");
    expect(screen.getByRole("option", { name: /Spa Hoa Hồng/ }).getAttribute("aria-selected")).toBe("true");

    fireEvent.click(screen.getByRole("option", { name: /Spa Hoa Hồng/ }));
    expect(onSelectAccountScope).toHaveBeenLastCalledWith("zalo", "zalo_01");
  });

  it("supports inline cell editing for text, multi-select popover, and 1-tap checkbox toggle", async () => {
    vi.mocked(crmService.updateLead).mockImplementation(async (_id, patch) => ({
      ...sampleLead,
      ...patch,
      answers: patch.answers ?? sampleLead.answers,
    }));

    render(
      <LeadTable
        searchQuery=""
        setSearchQuery={vi.fn()}
        onCreateLead={vi.fn()}
        deleteLead={vi.fn()}
        handleGoToChat={vi.fn()}
        activeChannel="facebook"
        accountId="page_spa_01"
        companyCode="SPA01"
        branchId="main"
        accounts={accounts}
        onSelectAccountScope={vi.fn()}
      />,
    );

    await screen.findByText("Nguyễn Minh Anh");

    // 1. Multi-select popover
    fireEvent.click(screen.getByRole("button", { name: /Sửa Dịch vụ quan tâm/ }));
    const popover = await screen.findByRole("dialog", { name: "Chỉnh sửa Dịch vụ quan tâm" });
    fireEvent.click(within(popover).getByLabelText("Trẻ hóa da"));
    fireEvent.click(within(popover).getByRole("button", { name: "Áp dụng" }));

    await waitFor(() => {
      expect(crmService.updateLead).toHaveBeenCalledWith("lead-1", {
        answers: { nhu_cau: "Trị mụn, Trẻ hóa da" },
      });
    });

    // 2. Checkbox 1-tap toggle
    fireEvent.click(screen.getByRole("button", { name: /^Xác nhận đặt lịch:/ }));
    await waitFor(() => {
      expect(crmService.updateLead).toHaveBeenCalledWith("lead-1", {
        answers: { nhu_cau: "Trị mụn, Trẻ hóa da", dat_lich: "Có" },
      });
    });

    // 3. Inline currency text edit + Enter commit
    fireEvent.click(screen.getByRole("button", { name: /Sửa Ngân sách dự kiến/ }));
    const currencyInput = screen.getByRole("textbox", { name: "Sửa Ngân sách dự kiến" });
    fireEvent.change(currencyInput, { target: { value: "12000000" } });
    fireEvent.keyDown(currencyInput, { key: "Enter" });

    await waitFor(() => {
      expect(crmService.updateLead).toHaveBeenCalledWith("lead-1", {
        answers: { nhu_cau: "Trị mụn, Trẻ hóa da", dat_lich: "Có", ngan_sach: "12000000" },
      });
    });
  });

  it("opens Column & Chatbot Builder to add a column and activate in one click", async () => {
    const onSelectAccountScope = vi.fn();
    vi.mocked(crmService.saveAndActivateLeadIntakeProfile).mockResolvedValue({
      version: 4,
      status: "active",
      goal: "Tư vấn",
      completionMessage: "Cảm ơn",
      fields: [],
    });

    render(
      <LeadTable
        searchQuery=""
        setSearchQuery={vi.fn()}
        onCreateLead={vi.fn()}
        deleteLead={vi.fn()}
        handleGoToChat={vi.fn()}
        activeChannel="facebook"
        accountId="page_spa_01"
        companyCode="SPA01"
        branchId="main"
        accounts={accounts}
        onSelectAccountScope={onSelectAccountScope}
      />,
    );

    await screen.findByText("Nguyễn Minh Anh");

    fireEvent.click(screen.getByRole("button", { name: "Thêm thông tin cần hỏi" }));
    expect(await screen.findByRole("dialog", { name: "Thiết lập thu thập Lead" })).toBeTruthy();

    const newLabelInput = await screen.findByRole("textbox", { name: "Tên cột 4" });
    fireEvent.change(newLabelInput, { target: { value: "Khung giờ gọi lại" } });
    fireEvent.click(screen.getByRole("button", { name: "Lưu & áp dụng" }));

    await waitFor(() => {
      expect(crmService.saveAndActivateLeadIntakeProfile).toHaveBeenCalledWith(
        expect.objectContaining({
          platform: "facebook",
          accountId: "page_spa_01",
          fields: expect.arrayContaining([
            expect.objectContaining({
              key: "khung_gio_goi_lai",
              label: "Khung giờ gọi lại",
            }),
          ]),
        }),
      );
    });
    expect(onSelectAccountScope).toHaveBeenCalledWith("facebook", "page_spa_01");
  });

  it("keeps field details collapsed and allows saving a draft", async () => {
    vi.mocked(crmService.saveLeadIntakeDraft).mockResolvedValue({
      version: 4, status: "draft", goal: "Tư vấn", completionMessage: "Cảm ơn", fields: [],
    });
    render(<LeadTable searchQuery="" setSearchQuery={vi.fn()} onCreateLead={vi.fn()}
      deleteLead={vi.fn()} handleGoToChat={vi.fn()} activeChannel="facebook" accountId="page_spa_01"
      companyCode="SPA01" branchId="main" accounts={accounts} />);

    fireEvent.click(screen.getByRole("button", { name: "Quản lý" }));
    fireEvent.click(await screen.findByRole("button", { name: "Thiết lập thu thập Lead" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Thiết lập thu thập Lead" }));
    const details = await dialog.findByRole("button", { name: "Tùy chỉnh cột Dịch vụ quan tâm" });
    expect(dialog.queryByLabelText("Mã cột")).toBeNull();
    expect(dialog.getByRole("button", { name: "Lưu nháp" })).toBeTruthy();
    fireEvent.click(details);
    expect(dialog.getByLabelText("Mã cột")).toBeTruthy();
    expect(dialog.getByLabelText("Gợi ý nhận diện dữ liệu cho cột Dịch vụ quan tâm")).toBeTruthy();
    fireEvent.click(dialog.getByRole("button", { name: "Lưu nháp" }));

    await waitFor(() => expect(crmService.saveLeadIntakeDraft).toHaveBeenCalledWith(
      expect.objectContaining({ platform: "facebook", accountId: "page_spa_01" }),
    ));
    expect(crmService.saveAndActivateLeadIntakeProfile).not.toHaveBeenCalled();
    expect(await dialog.findByText("Đã lưu bản nháp.")).toBeTruthy();
  });

  it("omits bottom quick-add row, opens detail drawer, edits lead, and confirms deletion with ConfirmDialog", async () => {
    const deleteLead = vi.fn().mockResolvedValue(undefined);
    vi.mocked(crmService.updateLead).mockResolvedValue({
      ...sampleLead,
      company: "Công ty ABC",
    });

    render(
      <LeadTable
        searchQuery=""
        setSearchQuery={vi.fn()}
        onCreateLead={vi.fn()}
        deleteLead={deleteLead}
        handleGoToChat={vi.fn()}
        activeChannel="facebook"
        accountId="page_spa_01"
        companyCode="SPA01"
        branchId="main"
        accounts={accounts}
        onSelectAccountScope={vi.fn()}
      />,
    );

    await screen.findByText("Nguyễn Minh Anh");

    expect(screen.queryByRole("textbox", { name: "Thêm nhanh dòng Lead mới" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Thêm dòng" })).toBeNull();

    // Open Detail Drawer & save
    fireEvent.click(screen.getByRole("button", { name: "Thao tác cho Nguyễn Minh Anh" }));
    fireEvent.click(screen.getByRole("button", { name: "Xem chi tiết" }));
    const drawer = await screen.findByRole("dialog");
    expect(within(drawer).getByText("Thông tin Lead theo bộ cột của bạn")).toBeTruthy();
    expect(within(drawer).queryByLabelText("Doanh nghiệp")).toBeNull();
    fireEvent.change(within(drawer).getByLabelText("Họ và tên *"), { target: { value: "Nguyễn Minh Anh VIP" } });
    fireEvent.click(within(drawer).getByRole("button", { name: "Lưu thay đổi" }));

    await waitFor(() => {
      expect(crmService.updateLead).toHaveBeenCalledWith(
        "lead-1",
        expect.objectContaining({ customerName: "Nguyễn Minh Anh VIP" }),
      );
    });

    // Delete via ConfirmDialog
    fireEvent.click(screen.getByRole("button", { name: "Thao tác cho Nguyễn Minh Anh" }));
    fireEvent.click(screen.getByRole("button", { name: "Xóa Nguyễn Minh Anh" }));
    expect(await screen.findByText("Xóa Lead khỏi bảng?")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Xóa Lead" }));

    await waitFor(() => expect(deleteLead).toHaveBeenCalledWith("lead-1"));
  });

  it("allows adding a company-wide column directly from table header even without connected social accounts", async () => {
    vi.mocked(crmService.getActiveLeadIntakeProfiles).mockResolvedValue([]);
    vi.mocked(crmService.saveAndActivateLeadIntakeProfile).mockResolvedValue({
      version: 1,
      status: "active",
      goal: "Thu thập thông tin khách hàng tiềm năng",
      completionMessage: "Cảm ơn",
      fields: [],
    });

    render(
      <LeadTable
        searchQuery=""
        setSearchQuery={vi.fn()}
        onCreateLead={vi.fn()}
        deleteLead={vi.fn()}
        handleGoToChat={vi.fn()}
        activeChannel="all"
        companyCode="SPA01"
        branchId="main"
        accounts={[]}
      />,
    );

    await screen.findByText("Nguyễn Minh Anh");
    fireEvent.click(screen.getByRole("button", { name: "Quản lý" }));
    const configBtn = screen.getByRole("button", { name: "Thiết lập thu thập Lead" });
    expect(configBtn.hasAttribute("disabled")).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "Thêm cột" }));
    expect(await screen.findByText("Thêm cột mới vào Lead Sheet")).toBeTruthy();
    const labelInput = screen.getByLabelText("Tên cột mới");
    const modalForm = labelInput.closest("form")!;
    fireEvent.change(labelInput, { target: { value: "Nguồn khách hàng" } });
    fireEvent.click(within(modalForm).getByRole("button", { name: "Thêm cột" }));

    await waitFor(() => {
      expect(crmService.saveAndActivateLeadIntakeProfile).toHaveBeenCalledWith(
        expect.objectContaining({
          fields: expect.arrayContaining([
            expect.objectContaining({
              key: "nguon_khach_hang",
              label: "Nguồn khách hàng",
            }),
          ]),
        }),
      );
    });
    expect(vi.mocked(crmService.saveAndActivateLeadIntakeProfile).mock.calls[0][0].platform).toBeUndefined();
  });

  it("allows deleting a custom column directly from its column header", async () => {
    vi.mocked(crmService.saveAndActivateLeadIntakeProfile).mockResolvedValue({
      version: 4,
      status: "active",
      goal: "Tư vấn liệu trình chăm sóc da",
      completionMessage: "Cảm ơn",
      fields: [],
    });

    render(
      <LeadTable
        searchQuery=""
        setSearchQuery={vi.fn()}
        onCreateLead={vi.fn()}
        deleteLead={vi.fn()}
        handleGoToChat={vi.fn()}
        activeChannel="facebook"
        accountId="page_spa_01"
        companyCode="SPA01"
        branchId="main"
        accounts={accounts}
        onSelectAccountScope={vi.fn()}
      />,
    );

    await screen.findByText("Nguyễn Minh Anh");

    fireEvent.click(screen.getByRole("button", { name: "Xóa cột Dịch vụ quan tâm" }));

    expect(await screen.findByText("Xóa cột khỏi Lead Sheet?")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Xóa cột" }));

    await waitFor(() => {
      expect(crmService.saveAndActivateLeadIntakeProfile).toHaveBeenCalledWith(
        expect.objectContaining({
          platform: "facebook",
          accountId: "page_spa_01",
          fields: expect.not.arrayContaining([
            expect.objectContaining({ key: "nhu_cau" }),
          ]),
        }),
      );
    });
  });

  it("uses multi-condition Bộ lọc popover scoped to visible columns, sorts, and clears via Xóa bộ lọc", async () => {
    const setSearchQuery = vi.fn();

    render(
      <LeadTable
        searchQuery="Minh Anh"
        setSearchQuery={setSearchQuery}
        onCreateLead={vi.fn()}
        deleteLead={vi.fn()}
        handleGoToChat={vi.fn()}
        activeChannel="facebook"
        accountId="page_spa_01"
        companyCode="SPA01"
        branchId="main"
        accounts={accounts}
        onSelectAccountScope={vi.fn()}
      />,
    );

    await screen.findByText("Nguyễn Minh Anh");

    // 1. Open Bộ lọc popover — condition 1 appears immediately, no "+ Ghim lọc" step, hidden columns are excluded
    fireEvent.click(screen.getByRole("button", { name: /Bộ lọc/ }));
    const popover = screen.getByRole("dialog", { name: "Lọc theo cột hiển thị" });

    fireEvent.click(within(popover).getByRole("button", { name: "Trường lọc 1" }));
    const colListbox = screen.getByRole("listbox");
    expect(within(colListbox).queryByText("Email")).toBeNull();
    expect(within(colListbox).queryByText("Doanh nghiệp")).toBeNull();
    expect(within(colListbox).queryByText("Trạng thái chốt")).toBeNull();
    fireEvent.click(within(colListbox).getByText("Dịch vụ quan tâm"));

    fireEvent.click(within(popover).getByRole("button", { name: "Giá trị lọc Dịch vụ quan tâm" }));
    fireEvent.click(within(screen.getByRole("listbox")).getByText("Trị mụn"));

    await waitFor(() => {
      expect(crmService.getLeadPage).toHaveBeenLastCalledWith(
        expect.objectContaining({
          fieldFilters: [{ key: "answers.nhu_cau", value: "Trị mụn", mode: "contains" }],
        }),
      );
    }, { timeout: 2500 });

    // 2. Add condition 2 inside the same popover ("Ngân sách dự kiến")
    fireEvent.click(within(popover).getByRole("button", { name: "Thêm điều kiện" }));
    fireEvent.click(within(popover).getByRole("button", { name: "Trường lọc 2" }));
    fireEvent.click(within(screen.getByRole("listbox")).getByText("Ngân sách dự kiến"));

    fireEvent.change(within(popover).getByRole("textbox", { name: "Giá trị lọc Ngân sách dự kiến" }), {
      target: { value: "5000000" },
    });

    await waitFor(() => {
      expect(crmService.getLeadPage).toHaveBeenLastCalledWith(
        expect.objectContaining({
          fieldFilters: [
            { key: "answers.nhu_cau", value: "Trị mụn", mode: "contains" },
            { key: "answers.ngan_sach", value: "5000000", mode: "contains" },
          ],
        }),
      );
    }, { timeout: 2500 });

    // Close popover via "Xong" -> badge count and removable chips are visible
    fireEvent.click(within(popover).getByRole("button", { name: "Xong" }));
    expect(screen.getByRole("button", { name: /Bộ lọc/ }).textContent).toContain("2");
    expect(screen.getByRole("button", { name: "Bỏ lọc Dịch vụ quan tâm" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Bỏ lọc Ngân sách dự kiến" })).toBeTruthy();

    // Remove condition 1 chip directly
    fireEvent.click(screen.getByRole("button", { name: "Bỏ lọc Dịch vụ quan tâm" }));
    await waitFor(() => {
      expect(crmService.getLeadPage).toHaveBeenLastCalledWith(
        expect.objectContaining({
          fieldFilters: [{ key: "answers.ngan_sach", value: "5000000", mode: "contains" }],
        }),
      );
    }, { timeout: 2500 });

    // 3. Sort by visible custom column (hidden system columns excluded)
    fireEvent.click(screen.getByRole("button", { name: "Sắp xếp danh sách Lead theo trường" }));
    const sortListbox = screen.getByRole("listbox");
    expect(within(sortListbox).queryByText("Email (A → Z)")).toBeNull();
    expect(within(sortListbox).queryByText("Trạng thái chốt (A → Z)")).toBeNull();
    fireEvent.click(within(sortListbox).getByText("Dịch vụ quan tâm (A → Z)"));

    await waitFor(() => {
      expect(crmService.getLeadPage).toHaveBeenLastCalledWith(
        expect.objectContaining({
          sort: "answers.nhu_cau:asc",
        }),
      );
    }, { timeout: 2500 });

    // 4. Clear all search, filters, chips & sort via "Xóa bộ lọc"
    fireEvent.click(screen.getByRole("button", { name: "Xóa bộ lọc" }));

    expect(setSearchQuery).toHaveBeenCalledWith("");
    expect(screen.queryByRole("button", { name: "Bỏ lọc Ngân sách dự kiến" })).toBeNull();

    await waitFor(() => {
      const lastCall = vi.mocked(crmService.getLeadPage).mock.calls.at(-1)?.[0];
      expect(lastCall?.fieldFilters).toBeUndefined();
      expect(lastCall?.sort).toBe("updatedAt:desc");
    }, { timeout: 2500 });
  }, 12_000);

  it("deduplicates cross-channel columns and updates Bộ lọc / Sắp xếp when toggling Cột hiển thị", async () => {
    vi.mocked(crmService.getActiveLeadIntakeProfiles).mockResolvedValue([
      ...activeProfiles,
      {
        id: "profile-zalo",
        platform: "zalo",
        accountId: "zalo_01",
        version: 1,
        goal: "Tư vấn Zalo",
        completionMessage: "Cảm ơn!",
        fields: [
          { key: "dich_vu", label: "Dịch vụ quan tâm", question: "Bạn cần dịch vụ gì?", type: "single_select", required: false, options: ["Gội đầu dưỡng sinh"] },
        ],
      },
    ]);

    render(
      <LeadTable
        searchQuery=""
        setSearchQuery={vi.fn()}
        onCreateLead={vi.fn()}
        deleteLead={vi.fn()}
        handleGoToChat={vi.fn()}
        activeChannel="all"
        companyCode="SPA01"
        branchId="main"
        accounts={accounts}
        onSelectAccountScope={vi.fn()}
      />,
    );

    await screen.findByText("Nguyễn Minh Anh");

    // On "Tất cả Lead", duplicate column label across Facebook & Zalo appears only ONCE in Sort & Filter
    fireEvent.click(screen.getByRole("button", { name: "Sắp xếp danh sách Lead theo trường" }));
    const initialSortListbox = screen.getByRole("listbox");
    expect(within(initialSortListbox).getAllByText("Dịch vụ quan tâm (A → Z)")).toHaveLength(1);
    expect(within(initialSortListbox).queryByText("Trạng thái chốt (A → Z)")).toBeNull();
    fireEvent.keyDown(document, { key: "Escape" });

    // Enable hidden system column "Trạng thái chốt" -> immediately available in Bộ lọc & Sắp xếp
    fireEvent.click(screen.getByRole("button", { name: /Cột hiển thị/ }));
    const colMenu = screen.getByRole("menu", { name: "Tùy chỉnh hiển thị cột Sheet" });
    fireEvent.click(within(colMenu).getByLabelText("Trạng thái chốt"));
    fireEvent.keyDown(document, { key: "Escape" });

    fireEvent.click(screen.getByRole("button", { name: /Bộ lọc/ }));
    const popover = screen.getByRole("dialog", { name: "Lọc theo cột hiển thị" });
    fireEvent.click(within(popover).getByRole("button", { name: "Trường lọc 1" }));
    fireEvent.click(within(screen.getByRole("listbox")).getByText("Trạng thái chốt"));
    fireEvent.click(within(popover).getByRole("button", { name: "Giá trị lọc Trạng thái chốt" }));
    fireEvent.click(within(screen.getByRole("listbox")).getByText("Đã chốt"));

    await waitFor(() => {
      expect(crmService.getLeadPage).toHaveBeenLastCalledWith(
        expect.objectContaining({
          fieldFilters: [{ key: "status", value: "won", mode: "exact" }],
        }),
      );
    }, { timeout: 2500 });
    fireEvent.click(within(popover).getByRole("button", { name: "Xong" }));

    // Turn off "Trạng thái chốt" again -> active filter on hidden column is cleared cleanly
    fireEvent.click(screen.getByRole("button", { name: /Cột hiển thị/ }));
    fireEvent.click(within(screen.getByRole("menu", { name: "Tùy chỉnh hiển thị cột Sheet" })).getByLabelText("Trạng thái chốt"));

    await waitFor(() => {
      const lastCall = vi.mocked(crmService.getLeadPage).mock.calls.at(-1)?.[0];
      expect(lastCall?.fieldFilters).toBeUndefined();
    }, { timeout: 2500 });
    expect(screen.queryByRole("button", { name: "Bỏ lọc Trạng thái chốt" })).toBeNull();
  }, 12_000);

  it("exposes visible horizontal scrollbar, scroll buttons, and centered empty state when many columns overflow", async () => {
    vi.mocked(crmService.getLeadPage).mockResolvedValue({
      data: [],
      total: 0,
      page: 1,
      limit: 25,
      totalPages: 1,
    });

    const { container } = render(
      <LeadTable
        searchQuery=""
        setSearchQuery={vi.fn()}
        onCreateLead={vi.fn()}
        deleteLead={vi.fn()}
        handleGoToChat={vi.fn()}
        activeChannel="all"
        companyCode="SPA01"
        branchId="main"
        accounts={[]}
        onSelectAccountScope={vi.fn()}
      />,
    );

    await screen.findByText("Chưa có dữ liệu Lead");

    // Empty state sits outside the horizontally overflowing <table> so it remains viewport-centered
    const emptyHeading = screen.getByRole("heading", { name: "Chưa có dữ liệu Lead" });
    expect(emptyHeading.closest("table")).toBeNull();

    // Grid wrapper uses visible-scrollbar + overflow-auto + border-separate so sticky borders & scrollbar remain visible
    const scrollWrapper = container.querySelector(".visible-scrollbar.overflow-auto") as HTMLDivElement | null;
    expect(scrollWrapper).not.toBeNull();
    expect(within(scrollWrapper!).getByRole("table").className).toContain("border-separate");

    // Turn on many system columns
    fireEvent.click(screen.getByRole("button", { name: /Cột hiển thị/ }));
    const colMenu = screen.getByRole("menu", { name: "Tùy chỉnh hiển thị cột Sheet" });
    for (const label of ["Số điện thoại", "Kênh / Tài khoản", "Tình trạng Bot", "Trạng thái chốt", "Giá trị dự kiến", "Email", "Doanh nghiệp", "Cập nhật"]) {
      fireEvent.click(within(colMenu).getByLabelText(label));
    }
    fireEvent.keyDown(document, { key: "Escape" });

    // All columns exist in the table header without truncation of the column list
    for (const label of ["Số điện thoại", "Kênh / Tài khoản", "Tình trạng Bot", "Trạng thái chốt", "Email", "Doanh nghiệp", "Cập nhật"]) {
      expect(screen.getByRole("columnheader", { name: new RegExp(label) })).toBeTruthy();
    }

    // Simulate horizontal overflow and verify scroll arrows appear & pan horizontally
    Object.defineProperty(scrollWrapper!, "clientWidth", { value: 900, configurable: true });
    Object.defineProperty(scrollWrapper!, "scrollWidth", { value: 1850, configurable: true });
    Object.defineProperty(scrollWrapper!, "scrollLeft", { value: 0, writable: true, configurable: true });
    fireEvent.scroll(scrollWrapper!);

    const scrollRightBtn = await screen.findByRole("button", { name: "Cuộn bảng sang phải" });
    const scrollLeftBtn = screen.getByRole("button", { name: "Cuộn bảng sang trái" });
    expect((scrollLeftBtn as HTMLButtonElement).disabled).toBe(true);
    expect((scrollRightBtn as HTMLButtonElement).disabled).toBe(false);

    fireEvent.click(scrollRightBtn);
    expect(scrollWrapper!.scrollLeft).toBeGreaterThan(0);
  });

  it("bounds table viewport into a 2-way scroll container with sticky column headers when rows exist", async () => {
    const { container } = render(
      <LeadTable
        searchQuery=""
        setSearchQuery={vi.fn()}
        onCreateLead={vi.fn()}
        deleteLead={vi.fn()}
        handleGoToChat={vi.fn()}
        activeChannel="all"
        companyCode="SPA01"
        branchId="main"
        accounts={accounts}
        onSelectAccountScope={vi.fn()}
      />,
    );

    await screen.findByText("Nguyễn Minh Anh");

    const scrollWrapper = container.querySelector(".visible-scrollbar.overflow-auto") as HTMLDivElement | null;
    expect(scrollWrapper).not.toBeNull();
    expect(scrollWrapper!.className).toContain("sm:flex-1");
    expect(scrollWrapper!.className).toContain("sm:min-h-0");

    const table = within(scrollWrapper!).getByRole("table");
    const thead = table.querySelector("thead");
    expect(thead).not.toBeNull();
    expect(thead!.className).toContain("sticky");
    expect(thead!.className).toContain("top-0");

    const firstBodyRow = table.querySelector("tbody tr");
    expect(firstBodyRow).not.toBeNull();
    const indexCell = firstBodyRow!.querySelector("td");
    expect(indexCell!.className).toContain("border-b");
    expect(indexCell!.className).not.toContain("group-last/row:border-b-0");
  });
});

it("selects and exports all filtered Leads beyond the first 1,000", async () => {
  const rows = Array.from({ length: 1001 }, (_, i) => ({ ...sampleLead, id: String(i) }));
  vi.mocked(crmService.getLeadPage).mockResolvedValue({ data: rows.slice(0, 1), total: rows.length, page: 1, limit: 25, totalPages: 41 });
  vi.mocked(crmService.getAllLeadRows).mockResolvedValue(rows);
  render(<LeadTable searchQuery="Khách" setSearchQuery={vi.fn()} onCreateLead={vi.fn()} deleteLead={vi.fn()}
    handleGoToChat={vi.fn()} activeChannel="facebook" accountId="page_spa_01" companyCode="SPA01" branchId="main" />);
  await screen.findByRole("checkbox", { name: `Chọn ${sampleLead.customerName}, dòng 1` });
  fireEvent.click(screen.getByRole("checkbox", { name: "Chọn tất cả Lead trên trang này" }));
  fireEvent.click(await screen.findByRole("button", { name: "Chọn tất cả 1.001 Lead" }));
  await screen.findByText("Đã chọn 1001 Lead");
  expect(crmService.getAllLeadRows).toHaveBeenCalledWith(expect.objectContaining({ search: "Khách", channel: "facebook", accountId: "page_spa_01" }));
  const actions = within(screen.getByRole("group", { name: "Thao tác hàng loạt Lead" }));
  fireEvent.click(actions.getByRole("button", { name: "Thao tác khác" }));
  fireEvent.click(actions.getByRole("button", { name: "Xuất Excel đã chọn" }));
  expect(downloadLeadsExcel).toHaveBeenCalledWith(rows, expect.any(Array));
}, 15_000);

it("opens the template list from Cấu hình nhiều cột and applies the selected fields beside existing columns", async () => {
  render(<LeadTable searchQuery="" setSearchQuery={vi.fn()} onCreateLead={vi.fn()} deleteLead={vi.fn()}
    handleGoToChat={vi.fn()} activeChannel="all" companyCode="SPA01" branchId="main" />);
  await screen.findByText(sampleLead.customerName);
  fireEvent.click(screen.getByRole("button", { name: "Thêm cột" }));
  fireEvent.click(await screen.findByRole("button", { name: "Cấu hình nhiều cột…" }));
  const dialog = within(await screen.findByRole("dialog", { name: "Thiết lập thu thập Lead" }));
  await dialog.findByDisplayValue("Dịch vụ quan tâm");
  fireEvent.click(dialog.getByRole("button", { name: "Chọn mẫu Lead" }));
  fireEvent.click(await screen.findByRole("option", { name: "Nhà mạng" }));
  fireEvent.click(dialog.getByRole("button", { name: "Thêm cột từ mẫu" }));
  expect(dialog.getByDisplayValue("Số hợp đồng")).toBeTruthy();
  expect(dialog.getByDisplayValue("Mã khách hàng / Account")).toBeTruthy();
  fireEvent.click(dialog.getByRole("button", { name: "Lưu & áp dụng" }));
  await waitFor(() => expect(crmService.saveAndActivateLeadIntakeProfile).toHaveBeenCalledOnce());
  const saved = vi.mocked(crmService.saveAndActivateLeadIntakeProfile).mock.calls[0][0];
  expect(saved.platform).toBeUndefined();
  expect(saved.fields.map(f => f.label)).toEqual(expect.arrayContaining(["Dịch vụ quan tâm", "Số hợp đồng", "Mã khách hàng / Account"]));
});

it("shows saved Excel values alongside fields configured for another source", async () => {
  vi.mocked(crmService.getActiveLeadIntakeProfiles).mockResolvedValue([{
    ...activeProfiles[0], fields: [
      { key: "ho_va_ten", label: "Họ và tên", type: "text", question: "Tên" },
      { key: "so_dien_thoai", label: "Số điện thoại", type: "phone", question: "SĐT" },
      { key: "gioi_tinh", label: "Giới tính", type: "text", question: "Giới tính" },
    ],
  }]);
  const imported = { ...sampleLead, sourcePlatform: undefined, sourceAccountId: undefined, excelImportSource: "Excel",
    intakeFields: [{ key: "excel_gender", label: "Giới tính", question: "Giới tính", type: "text" as const },
      { key: "excel_visit", label: "Ngày giờ khám", question: "Ngày giờ khám", type: "text" as const }],
    answers: { excel_gender: "Nữ", excel_visit: "03/12/2026" } };
  vi.mocked(crmService.getLeadPage).mockResolvedValue({ data: [imported], total: 1, page: 1, limit: 25, totalPages: 1 });
  render(<LeadTable searchQuery="" setSearchQuery={vi.fn()} onCreateLead={vi.fn()} deleteLead={vi.fn()}
    handleGoToChat={vi.fn()} activeChannel="all" companyCode="SPA01" branchId="main" />);
  const row = within((await screen.findByRole("checkbox", { name: `Chọn ${sampleLead.customerName}, dòng 1` })).closest("tr")!);
  for (const value of [sampleLead.customerName, sampleLead.phone, "Nữ", "03/12/2026"]) expect(row.getByText(value)).toBeTruthy();
  expect(screen.getByRole("columnheader", { name: /Giới tính \(Excel\)/ })).toBeTruthy();
});
