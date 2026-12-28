// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import CompanyKnowledgePage from "./CompanyKnowledgePage";
import { companyKnowledgeService, type CompanyKnowledgeDocument } from "../services/companyKnowledgeService";
import { socialIntegrationService } from "../../shared/services/socialIntegrationService";

vi.mock("../../shared/context/AuthContext", () => ({
  useAuth: () => ({ hasPermission: () => true }),
}));

vi.mock("../../../../hooks/useSubTabRouter", () => ({
  useSubTabRouter: (_routes: unknown, initial: string) => [initial, vi.fn()] as const,
}));

vi.mock("../../../../pages/Toast", () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

vi.mock("../services/companyKnowledgeService", () => ({
  companyKnowledgeService: {
    getLogo: vi.fn(),
    getFont: vi.fn(),
    saveFont: vi.fn(),
    previewFont: vi.fn(),
    saveLogo: vi.fn(),
    health: vi.fn(),
    listDocuments: vi.fn(),
    upload: vi.fn(),
    updateScopes: vi.fn(),
    deleteDocument: vi.fn(),
    testSearch: vi.fn(),
  },
}));

vi.mock("../../shared/services/socialIntegrationService", () => ({
  socialIntegrationService: {
    getAccounts: vi.fn(),
  },
}));

const sampleDoc: CompanyKnowledgeDocument = {
  id: "doc-1",
  title: "Kich_ban_test_Tro_ly_AI_ERP.xlsx",
  sourceType: "manual",
  status: "active",
  version: 1,
  channelScope: ["all"],
  purposeScope: ["all"],
  pageScope: "all",
  pageIds: [],
  documentType: "company_profile",
  chunksCount: 12,
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-02T00:00:00.000Z",
};

afterEach(cleanup);

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(companyKnowledgeService.getFont).mockResolvedValue({ choice: "none", imageTitle: false, customName: "" });
  vi.mocked(companyKnowledgeService.getLogo).mockResolvedValue({ url: "", enabled: true });
  vi.mocked(companyKnowledgeService.health).mockResolvedValue({
    companyCode: "IGEN",
    mode: "trained",
    documentsCount: 1,
    chunksCount: 258,
    warnings: ["Knowledge base khá lớn; nên chia tài liệu theo chủ đề để kiểm soát chất lượng tốt hơn."],
    conflicts: [],
  });
  vi.mocked(companyKnowledgeService.listDocuments).mockResolvedValue([sampleDoc]);
  vi.mocked(companyKnowledgeService.upload).mockResolvedValue({
    status: "success",
    documentId: "doc-2",
    title: "new-guide.pdf",
    chunksCount: 4,
  });
  vi.mocked(companyKnowledgeService.updateScopes).mockResolvedValue(sampleDoc);
  vi.mocked(socialIntegrationService.getAccounts).mockResolvedValue([]);
});

describe("CompanyKnowledgePage", () => {
  it("keeps older catalog documents searchable without a separate product or pricing tab", async () => {
    vi.mocked(companyKnowledgeService.listDocuments).mockResolvedValueOnce([
      { ...sampleDoc, documentType: "product" },
      { ...sampleDoc, id: "p2", documentType: "pricing", title: "Giá cũ.pdf" },
    ]);
    render(<CompanyKnowledgePage />);
    const table = await screen.findByRole("table");
    expect(within(table).getByText(sampleDoc.title)).toBeTruthy();
    expect(within(table).getByText("Giá cũ.pdf")).toBeTruthy();
    const nav = screen.getByRole("navigation", { name: "Điều hướng kho tri thức" });
    expect(within(nav).queryByRole("button", { name: /Sản phẩm|Bảng giá/ })).toBeNull();
  });

  it("previews a preset and opts into campaign image titles", async () => {
    const fonts = new Set();
    const original = Object.getOwnPropertyDescriptor(document, "fonts");
    Object.defineProperty(document, "fonts", { value: fonts, configurable: true });
    vi.stubGlobal("FontFace", class { async load() { return this; } });
    try {
      vi.mocked(companyKnowledgeService.previewFont).mockResolvedValue(new ArrayBuffer(12));
      vi.mocked(companyKnowledgeService.saveFont).mockResolvedValue({ choice: "BeVietnamPro-Bold", imageTitle: true, customName: "" });
      const view = render(<CompanyKnowledgePage />);
      const select = await screen.findByRole("button", { name: "Phông chữ Chiến dịch" });
      fireEvent.click(select);
      fireEvent.click(screen.getByRole("button", { name: "Be Vietnam Pro đậm" }));
      await screen.findByText(/Thương hiệu Việt/);
      expect(fonts.size).toBeGreaterThanOrEqual(1);
      fireEvent.click(screen.getByLabelText(/Chèn tiêu đề/));
      fireEvent.click(screen.getByRole("button", { name: "Lưu phông chữ" }));
      await screen.findByText("Đã lưu phông chữ cho Chiến dịch.");
      expect(companyKnowledgeService.saveFont).toHaveBeenCalledWith("BeVietnamPro-Bold", true, undefined);
      fireEvent.click(select);
      fireEvent.click(screen.getByRole("button", { name: "Tải phông chữ riêng…" }));
      fireEvent.change(screen.getByLabelText("Tải phông chữ riêng"), { target: { files: [new File(["zip"], "font.zip")] } });
      expect(screen.getByText("Chọn tệp TTF hoặc OTF tối đa 5 MB.")).toBeTruthy();
      view.unmount();
      expect(fonts.size).toBe(0);
    } finally {
      if (original) Object.defineProperty(document, "fonts", original);
      else Reflect.deleteProperty(document, "fonts");
      vi.unstubAllGlobals();
    }
  });
  it("allows a manager to disable the logo without uploading it again", async () => {
    const url = "https://example.org/logo.png";
    vi.mocked(companyKnowledgeService.getLogo).mockResolvedValue({ url, enabled: true });
    vi.mocked(companyKnowledgeService.saveLogo).mockResolvedValue({ url, enabled: false });
    render(<CompanyKnowledgePage />);
    expect((await screen.findByAltText("Logo doanh nghiệp")).getAttribute("src")).toBe(url);
    fireEvent.click(screen.getByLabelText(/Gắn logo/));
    fireEvent.click(screen.getByRole("button", { name: "Lưu logo" }));
    await screen.findByText("Đã lưu logo doanh nghiệp.");
    expect(companyKnowledgeService.saveLogo).toHaveBeenCalledWith(false, undefined);
  });
  it("renders uploaded documents in a table and omits removed banners and metadata subtitles", async () => {
    render(<CompanyKnowledgePage />);

    const table = await screen.findByRole("table");
    expect(within(table).getByText("Kich_ban_test_Tro_ly_AI_ERP.xlsx")).toBeTruthy();
    expect(within(table).getByText("Toàn hệ thống")).toBeTruthy();
    expect(within(table).getByText("Mọi kênh")).toBeTruthy();
    expect(within(table).getByText("Mọi Page")).toBeTruthy();

    expect(screen.queryByText(/khối tri thức đang được sử dụng/)).toBeNull();
    expect(screen.queryByText(/Knowledge base khá lớn/)).toBeNull();
    expect(screen.queryByText(/Tệp tải lên · v1 · 12 khối/)).toBeNull();
    expect(screen.queryByText("Tùy chọn phạm vi sử dụng")).toBeNull();
  });

  it("stages file selection and scope in a dedicated upload dialog before uploading", async () => {
    render(<CompanyKnowledgePage />);
    await screen.findByRole("table");

    fireEvent.click(screen.getByRole("button", { name: /Tải tài liệu/ }));
    const dialog = screen.getByRole("dialog", { name: "Tải tài liệu mới" });
    const submitBtn = within(dialog).getByRole("button", { name: "Tải lên" }) as HTMLButtonElement;
    expect(submitBtn.disabled).toBe(true);

    const fileInput = dialog.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File(["hello"], "new-guide.pdf", { type: "application/pdf" });
    fireEvent.change(fileInput, { target: { files: [file] } });

    expect(within(dialog).getByText("new-guide.pdf")).toBeTruthy();
    expect(companyKnowledgeService.upload).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole("button", { name: "Sale" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Zalo" }));
    fireEvent.click(submitBtn);

    await waitFor(() =>
      expect(companyKnowledgeService.upload).toHaveBeenCalledWith(
        file,
        expect.objectContaining({
          purposeScope: ["sales"],
          channelScope: ["zalo"],
          pageScope: "all",
          documentType: "company_profile",
        }),
      ),
    );
  });

  it("opens a distinct edit-scope dialog from a document table row and saves changes", async () => {
    render(<CompanyKnowledgePage />);
    const table = await screen.findByRole("table");

    fireEvent.click(within(table).getByRole("button", { name: /Phạm vi/ }));
    const dialog = screen.getByRole("dialog", { name: "Cập nhật phạm vi tài liệu" });
    expect(within(dialog).getByText("Kich_ban_test_Tro_ly_AI_ERP.xlsx")).toBeTruthy();

    fireEvent.click(within(dialog).getByRole("button", { name: "Marketing" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Lưu thay đổi" }));

    await waitFor(() =>
      expect(companyKnowledgeService.updateScopes).toHaveBeenCalledWith(
        "doc-1",
        expect.objectContaining({
          purposeScope: ["marketing"],
          channelScope: ["all"],
          pageScope: "all",
          documentType: "company_profile",
        }),
      ),
    );
  });
});
