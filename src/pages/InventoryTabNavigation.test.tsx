// @vitest-environment jsdom

import React from "react";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { productCatalogService } from "../services/productCatalogService";
import { retailReportsApi } from "../modules/retail/api/retailReports.api";
vi.mock("../modules/retail/api/retailReports.api", () => ({ retailReportsApi: { serviceForecast: vi.fn() } }));
import type { CatalogWorkspaceSettings } from "../../shared/inventory/catalog-workspace";

const legacy = vi.hoisted(() => ({ enabled: false, allowed: false }));
vi.mock("../modules/student-management/hooks/useEntityLabel", () => ({ useEntityLabel: () => ({ preset: "customer", loading: false }) }));
vi.mock("../modules/student-management/pages/Courses/CoursesPage", () => ({ CoursesPage: ({canManage}: {canManage: boolean}) => <p>{canManage ? "Chỉnh sửa" : "Tra cứu dịch vụ"}</p> }));
const prices = vi.hoisted(() => ({ enabled: false }));
vi.mock("../context/AuthContext", () => ({
  useAuth: () => ({ user: { uid: "admin-1" }, userProfile: { role: "admin", permissions: legacy.allowed ? ["people:read"] : [], enabledModules: legacy.enabled ? ["inventory", "student"] : prices.enabled ? ["inventory", "quotation", "healthcare"] : ["inventory"], canUseAdvancedFeatures: prices.enabled }, hasPermission: () => true }),
}));

vi.mock("../context/BranchContext", () => ({
  useBranch: () => ({ activeBranchId: "branch-a", loading: false }),
}));

vi.mock("../services/inventoryCategoryService", () => ({
  inventoryCategoryService: { subscribe: vi.fn(() => vi.fn()) },
}));

vi.mock("../services/inventoryProductService", () => ({
  inventoryProductService: { subscribe: vi.fn(() => vi.fn()) },
}));

vi.mock("../services/inventoryStockLogService", () => ({
  inventoryStockLogService: { subscribe: vi.fn(() => vi.fn()) },
}));

vi.mock("../services/productCatalogService", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    productCatalogService: {
      ...(actual.productCatalogService as Record<string, unknown>),
      listProducts: vi.fn().mockResolvedValue({ items: [], total: 0 }),
      listResources: vi.fn().mockResolvedValue([]),
      getWorkspace: vi.fn(),
      updateWorkspace: vi.fn(),
      deleteProduct: vi.fn(),
    },
    subscribeResourceChanges: vi.fn(() => vi.fn()),
  };
});

import InventoryTab from "./InventoryTab";

describe("InventoryTab navigation standardization", () => {
  afterEach(() => {
    legacy.enabled = legacy.allowed = false;
    prices.enabled = false;
    cleanup();
    vi.clearAllMocks();
    window.history.replaceState(null, "", "/");
  });

  it.each([true, false])("checks legacy service permissions on direct access (%s)", async allowed => {
    legacy.enabled = true;
    legacy.allowed = allowed;
    window.history.replaceState(null, "", "/kho-san-pham?sub=dich-vu-cu");
    vi.mocked(productCatalogService.getWorkspace).mockResolvedValue({ mode: "services", configured: true, hasSerial: false });
    render(<InventoryTab />);
    await waitFor(() => expect(window.location.search).toContain("sub=san-pham"));
    expect(screen.queryByRole("button", {name: "Dịch vụ cũ"})).toBeNull();
    if (allowed) {
      fireEvent.click(await screen.findByRole("button", { name: "Tra cứu dữ liệu cũ" }));
      expect(await screen.findByText("Tra cứu dịch vụ")).toBeTruthy();
    } else expect(screen.queryByRole("button", { name: "Tra cứu dữ liệu cũ" })).toBeNull();
  });

  it.each(["bang-gia", "vat-tu-y-te", "dich-vu-cu"])("routes %s to one shared catalog", async slug => {
    prices.enabled = true;
    window.history.replaceState(null, "", "/kho-san-pham?sub=" + slug);
    vi.mocked(productCatalogService.getWorkspace).mockResolvedValue({ mode: "mixed", configured: true, hasSerial: false });
    render(<InventoryTab />);
    const nav = within(screen.getByRole("navigation", { name: "Mục Kho & Sản phẩm" }));
    expect(await screen.findByLabelText("Tìm trong danh mục")).toBeTruthy();
    expect(nav.getByRole("button", {name: "Sản phẩm & dịch vụ"}).getAttribute("aria-current")).toBe("page");
    expect(nav.queryByRole("button", {name: /Bảng giá|Vật tư y tế|Dịch vụ cũ/})).toBeNull();
    expect(window.location.search).toContain("sub=san-pham");
  });

  it("shows warehouse operations and Serial for companies using them", async () => {
    vi.mocked(productCatalogService.getWorkspace).mockResolvedValue({ mode: "goods", configured: true, hasSerial: true });
    render(<InventoryTab />);

    const nav = screen.getByRole("navigation", { name: "Mục Kho & Sản phẩm" });
    expect(nav).toBeDefined();
    expect(productCatalogService.getWorkspace).toHaveBeenCalledWith(expect.any(AbortSignal), "branch-a");
    expect(screen.queryByRole("button", { name: "Bảng giá" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Vật tư y tế" })).toBeNull();

    const expectedTabs = [
      "Sản phẩm & dịch vụ",
      "Kho hàng",
      "Nhập hàng",
      "IMEI / Serial",
      "Xuất hàng",
      "Điều chuyển",
      "Giao dịch kho",
      "Dự báo",
    ];

    for (const tabLabel of expectedTabs) {
      const button = await within(nav).findByRole("button", { name: tabLabel });
      expect(button).toBeDefined();
    }

    // Check active tab has aria-current="page"
    const activeTabButton = within(nav).getByRole("button", { name: "Sản phẩm & dịch vụ" });
    expect(activeTabButton.getAttribute("aria-current")).toBe("page");
  });

  it("hides warehouse operations and stock columns in a service-only workspace", async () => {
    vi.mocked(productCatalogService.getWorkspace).mockResolvedValue({ mode: "services", configured: true, hasSerial: true });
    render(<InventoryTab />);
    const nav = screen.getByRole("navigation", { name: "Mục Kho & Sản phẩm" });
    expect(await within(nav).findByRole("button", { name: "Sản phẩm & dịch vụ" })).toBeTruthy();
    expect(within(nav).queryByRole("button", { name: "Nhập hàng" })).toBeNull();
    expect(within(nav).queryByRole("button", { name: "IMEI / Serial" })).toBeNull();
    expect(await screen.findByRole("button", { name: "Thêm dịch vụ" })).toBeTruthy();
  });

  it("opens a service forecast directly and changes the period without another request", async () => {
    vi.mocked(productCatalogService.getWorkspace).mockResolvedValue({ mode: "services", configured: true, hasSerial: false });
    vi.mocked(retailReportsApi.serviceForecast).mockResolvedValue({
      from: "2026-03-01", to: "2026-03-30",
      rows: [{ name: "Spa", code: "S", units: 30, sales: 300000, previousUnits: 20 }],
    });
    window.history.replaceState(null, "", "/kho-san-pham?sub=du-bao");
    render(<InventoryTab />);
    expect(await screen.findByText("30 lượt")).toBeTruthy();
    expect(screen.getByText("+50%")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "7 ngày" }));
    expect(screen.getByText("7 lượt")).toBeTruthy();
    expect(retailReportsApi.serviceForecast).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button", { name: "Kho hàng" })).toBeNull();
  });

  it("allows mixed companies to switch from stock to services and retry a failed report", async () => {
    vi.mocked(productCatalogService.getWorkspace).mockResolvedValue({ mode: "mixed", configured: true, hasSerial: false });
    vi.mocked(retailReportsApi.serviceForecast).mockRejectedValueOnce(new Error()).mockResolvedValueOnce({
      from: "2026-03-01", to: "2026-03-30", rows: [],
    });
    render(<InventoryTab />);
    fireEvent.click(await screen.findByRole("button", { name: "Dự báo" }));
    const group = within(await screen.findByRole("group", { name: "Loại dự báo" }));
    expect(group.getByRole("button", { name: "Hàng hóa" }).getAttribute("aria-pressed")).toBe("true");
    expect(retailReportsApi.serviceForecast).not.toHaveBeenCalled();
    fireEvent.click(group.getByRole("button", { name: "Dịch vụ" }));
    fireEvent.click(await screen.findByRole("button", { name: "Thử lại" }));
    expect(await screen.findByText(/chưa có lượt bán dịch vụ/)).toBeTruthy();
  });

  it("switches catalog mode repeatedly and restores stock navigation and filters", async () => {
    vi.mocked(productCatalogService.getWorkspace).mockResolvedValue({ mode: "goods", configured: false, hasSerial: true });
    vi.mocked(productCatalogService.updateWorkspace).mockImplementation(async mode => ({ mode, configured: true, hasSerial: true }));
    render(<InventoryTab />);
    const nav = within(screen.getByRole("navigation", { name: "Mục Kho & Sản phẩm" }));
    const settings = [
      { mode: "services", option: "Chỉ cung cấp dịch vụ", create: "Thêm dịch vụ" },
      { mode: "mixed", option: "Hàng hóa và dịch vụ", create: "Thêm" },
      { mode: "goods", option: "Chỉ bán hàng hóa", create: "Thêm hàng hóa" },
    ] as const;
    for (const [index, choice] of [...settings, ...settings].entries()) {
      fireEvent.click(await screen.findByRole("button", { name: "Thiết lập danh mục" }));
      const dialog = within(screen.getByRole("dialog", { name: "Thiết lập danh mục" }));
      const modes = within(dialog.getByRole("group", { name: "Chế độ hiển thị của doanh nghiệp" }));
      expect(modes.getAllByRole("radio")).toHaveLength(3);
      fireEvent.click(modes.getByRole("radio", { name: choice.option }));
      expect(productCatalogService.updateWorkspace).toHaveBeenCalledTimes(index);
      fireEvent.click(dialog.getByRole("button", { name: "Lưu chế độ" }));
      expect(await screen.findByRole("button", { name: choice.create })).toBeTruthy();
      expect(productCatalogService.updateWorkspace).toHaveBeenLastCalledWith(choice.mode);
      expect(Boolean(nav.queryByRole("button", { name: "IMEI / Serial" }))).toBe(choice.mode !== "services");
      expect(new URLSearchParams(window.location.search).get("sub")).toBe("san-pham");
      await waitFor(() => expect(productCatalogService.listProducts).toHaveBeenLastCalledWith(
        expect.objectContaining({ catalogKind: choice.mode === "mixed" ? undefined : choice.mode, page: 1 }),
        expect.anything(),
      ));
    }
  }, 15_000);

  it("returns a hidden Serial deep link to the catalog", async () => {
    window.history.replaceState(null, "", "/kho-san-pham?sub=imei-serial");
    vi.mocked(productCatalogService.getWorkspace).mockResolvedValue({ mode: "goods", configured: true, hasSerial: false });
    render(<InventoryTab />);
    expect(await screen.findByRole("button", { name: "Thêm hàng hóa" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "IMEI / Serial" })).toBeNull();
    await waitFor(() => expect(new URLSearchParams(window.location.search).get("sub")).toBe("san-pham"));
  });

  it("keeps the catalog usable and hides warehouse operations until settings recover", async () => {
    vi.mocked(productCatalogService.getWorkspace)
      .mockRejectedValueOnce(new Error("network"))
      .mockResolvedValueOnce({ mode: "services", configured: true, hasSerial: false });
    render(<InventoryTab />);
    expect(await screen.findByText("Chưa tải được thiết lập danh mục.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Kho hàng" })).toBeNull();
    expect(screen.queryByRole("button", { name: "IMEI / Serial" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Thử lại" }));
    expect(await screen.findByRole("button", { name: "Thêm dịch vụ" })).toBeTruthy();
  });

  it("ignores a workspace refresh that resolves after a newer mode was saved", async () => {
    let resolveRefresh!: (settings: CatalogWorkspaceSettings) => void;
    const delayed = new Promise<CatalogWorkspaceSettings>(resolve => { resolveRefresh = resolve; });
    const goods = { mode: "goods", configured: true, hasSerial: false } as const;
    vi.mocked(productCatalogService.getWorkspace).mockResolvedValueOnce(goods).mockReturnValueOnce(delayed);
    vi.mocked(productCatalogService.updateWorkspace).mockResolvedValue({ ...goods, mode: "services" });
    vi.mocked(productCatalogService.deleteProduct).mockResolvedValue(undefined);
    vi.mocked(productCatalogService.listProducts).mockResolvedValueOnce({ items: [{
      _id: "goods-1", name: "Hàng mẫu", productCode: "SP-01", productType: "physical", status: "active",
      categoryCode: "GENERAL", baseUnitCode: "PCS", mediaIds: [], documentIds: [],
    }], total: 1, page: 1, limit: 10 });
    render(<InventoryTab />);
    // A catalog refresh can still be in flight when a settings write finishes.
    const row = await screen.findByRole("row", { name: /Hàng mẫu/ });
    fireEvent.click(within(row).getByRole("button", { name: "Xóa Hàng mẫu" }));
    fireEvent.click(screen.getByRole("button", { name: "Xóa sản phẩm" }));
    await waitFor(() => expect(productCatalogService.getWorkspace).toHaveBeenCalledTimes(2));
    fireEvent.click(screen.getByRole("button", { name: "Thiết lập danh mục" }));
    const dialog = within(screen.getByRole("dialog", { name: "Thiết lập danh mục" }));
    fireEvent.click(dialog.getByRole("radio", { name: "Chỉ cung cấp dịch vụ" }));
    fireEvent.click(dialog.getByRole("button", { name: "Lưu chế độ" }));
    await screen.findByRole("button", { name: "Thêm dịch vụ" });
    await act(async () => resolveRefresh(goods));
    expect(screen.getByRole("button", { name: "Thêm dịch vụ" })).toBeTruthy();
  });
});

