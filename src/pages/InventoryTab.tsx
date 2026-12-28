import React, { useCallback, useEffect, useMemo, useRef, useState, lazy, Suspense } from "react";
import { CheckCircle, FolderTree, Pencil, Plus, Search, Trash2, ArrowLeftRight, Warehouse, Package, PackagePlus, Barcode, PackageMinus, ClipboardList, TrendingUp } from "lucide-react";
import { ModuleNavigation, ModuleNavigationButton } from "../components/common/ModuleNavigation";
import { InventoryForecastSummary, InventorySubTabType, ProductCategory, ProductItem, StockLog } from "../types";
import { useSubTabRouter } from "../hooks/useSubTabRouter";
import { INVENTORY_SUB_TAB_ROUTES } from "../router/subTabRoutes";
import { toast } from "./Toast";
import { getApiErrorMessage } from "../utils/errorMessage";
import { CategoryModal } from "../components/inventory/CategoryModal";
import { ConfirmDialog } from "../components/inventory/InventoryConfirmDialog";
import { SummaryCard } from "../components/inventory/SummaryCard";
import "./inventory-workspace.css";
import { isModuleEnabled } from "../config/modules";
import { useEntityLabel } from "../modules/student-management/hooks/useEntityLabel";
import { canReadStudentArea, canManageStudentArea } from "../utils/studentPermissionPolicy";
import { useAuth } from "../context/AuthContext";
import { ForecastOptions, ServiceForecastPanel } from "../components/inventory/ServiceForecastPanel";
import { useBranch } from "../context/BranchContext";
import { inventoryCategoryService } from "../services/inventoryCategoryService";
import { inventoryProductService } from "../services/inventoryProductService";
import { inventoryStockLogService } from "../services/inventoryStockLogService";
import { authService } from "../services/authService";
import { ViewToggle } from "../components/inventory/ViewToggle";
import { ProductCatalogV2Section } from "../components/inventory/ProductCatalogV2Section";
import { WarehouseSection } from "../components/inventory/WarehouseSection";
import { ReceivingSection } from "../components/inventory/ReceivingSection";
import { SerialRegistrySection } from "../components/inventory/SerialRegistrySection";
import { OutboundSection } from "../components/inventory/OutboundSection";
import { InventoryTransferSection } from "../components/inventory/InventoryTransferSection";
import { ConfirmationProvider } from "../context/ConfirmationContext";
import { productCatalogService } from "../services/productCatalogService";
import type { CatalogWorkspaceSettings } from "../../shared/inventory/catalog-workspace";

// Lazy-loaded subcomponents
const AiForecastPanel = lazy(() =>
  import("../components/inventory/AiForecastPanel").then((module) => ({
    default: module.AiForecastPanel,
  }))
);
const StockLogPanel = lazy(() =>
  import("../components/inventory/StockLogPanel").then((module) => ({
    default: module.StockLogPanel,
  }))
);
import { buildInventoryForecast } from "../utils/inventoryForecast";
import { parseFirebaseError } from "../utils/firebaseErrorParser";

function getInventoryErrorMessage(error: unknown, fallbackMessage: string) {
  return parseFirebaseError(error, fallbackMessage);
}

type TransactionStatus = "Đang chờ" | "Đang xử lý" | "Hoàn thành";

type DeleteTarget =
  | { type: "category"; id: string; title: string; description: string; confirmLabel: string; tone: "danger" | "warning" }
  | { type: "log"; id: string; title: string; description: string; confirmLabel: string; tone: "danger" | "warning" };

function isCompletedTransactionStatus(status: TransactionStatus | string) {
  return String(status).trim().toLowerCase() === "hoàn thành";
}

function getStockLogItems(log: StockLog) {
  const typedLog = log as StockLog & {
    title?: string;
    items?: Array<{ productId?: string; sku: string; productName: string; quantity: number; unitIdentifiers?: string[]; serialNumbers?: string[] }>;
  };

  if (typedLog.items?.length) {
    return typedLog.items;
  }

  return [{ sku: log.sku, productName: log.productName, quantity: log.quantity }];
}

const InventoryPriceBook = lazy(() => import("../modules/quotation/InventoryPriceBook"));
const LegacyServices = lazy(() => import("../modules/student-management/pages/Courses/CoursesPage").then(m => ({ default: m.CoursesPage })));
const MedicalSupplies = lazy(() => import("../modules/healthcare/logistics/SupplyWorkspace"));

export default function InventoryTab() {
  const { activeBranchId } = useBranch();
  return <ConfirmationProvider key={activeBranchId}><InventoryWorkspace /></ConfirmationProvider>;
}

function InventoryWorkspace() {
  const { user, userProfile, hasPermission } = useAuth();
  const [forecastKind, setForecastKind] = useState<"goods" | "services">("goods");
  const { activeBranchId, activeBranch, branches, loading: branchLoading } = useBranch();
  const [subTab, setSubTab] = useSubTabRouter<InventorySubTabType>(INVENTORY_SUB_TAB_ROUTES, "SẢN PHẨM");
  const [receivingPrefill, setReceivingPrefill] = useState<{ sku: string; qty: number; seq: number } | null>(null);
  const [workspace, setWorkspace] = useState<CatalogWorkspaceSettings>();
  const [workspaceError, setWorkspaceError] = useState(false);
  const workspaceRequest = useRef<AbortController | null>(null);
  const showStock = Boolean(workspace && workspace.mode !== "services");
  const canViewSupplies = isModuleEnabled(userProfile?.enabledModules, "healthcare")
    && (hasPermission("healthcare:read") || hasPermission("healthcare:manage"));
  const canViewPrices = isModuleEnabled(userProfile?.enabledModules, "quotation") && userProfile?.canUseAdvancedFeatures
    && (hasPermission("quotation-price-book:read") || hasPermission("quotation-price-book:manage"));
  const entity = useEntityLabel(false);
  const permissions = userProfile?.permissions ?? [];
  const serviceAccess = isModuleEnabled(userProfile?.enabledModules, "student") && canReadStudentArea(permissions, "course");
  const canViewLegacy = serviceAccess && !entity.loading && entity.preset === "customer";
  const legacyTab = subTab === "DỊCH VỤ CŨ";
  const centerId = userProfile && "centerId" in userProfile && typeof userProfile.centerId === "string" ? userProfile.centerId : undefined;
  const priceTab = subTab === "BẢNG GIÁ";
  const medicalTab = subTab === "VẬT TƯ Y TẾ";
  const dedicatedTab = medicalTab || priceTab || legacyTab;
  const isHiddenStockTab = legacyTab ? !canViewLegacy && !(serviceAccess && entity.loading && !entity.error)
    : priceTab ? !canViewPrices : medicalTab ? !canViewSupplies : Boolean(workspace && ((workspace.mode === "services" && subTab !== "DỰ BÁO")
    || (subTab === "IMEI / SERIAL" && !workspace.hasSerial)));
  const isCatalogTab = subTab === "SẢN PHẨM" || isHiddenStockTab || (!dedicatedTab && !workspace && workspaceError);
  const catalogLabel = workspace?.mode === "services" ? "Dịch vụ" : workspace?.mode === "mixed" ? "Sản phẩm & dịch vụ" : "Hàng hóa";
  const [products, setProducts] = useState<ProductItem[]>([]);
  const [categories, setCategories] = useState<ProductCategory[]>([]);
  const [stockLogs, setStockLogs] = useState<StockLog[]>([]);
  const [categoryLoading, setCategoryLoading] = useState(true);
  const [stockLogLoading, setStockLogLoading] = useState(true);
  const [searchCategory, setSearchCategory] = useState("");
  const [searchLog, setSearchLog] = useState("");
  const [stockLogExcelImporting, setStockLogExcelImporting] = useState(false);

  const [showCategoryModal, setShowCategoryModal] = useState(false);
  const [editingCategoryId, setEditingCategoryId] = useState<string | null>(null);
  const [newCategoryName, setNewCategoryName] = useState("");
  const [newCategoryCode, setNewCategoryCode] = useState("");
  const [newCategoryDescription, setNewCategoryDescription] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget | null>(null);
  const [deleteSubmitting, setDeleteSubmitting] = useState(false);
  const [categoryViewMode, setCategoryViewMode] = useState<"grid" | "list">("grid");
  const stockLogImportInputRef = useRef<HTMLInputElement | null>(null);

  const refreshWorkspace = useCallback(async () => {
    workspaceRequest.current?.abort();
    const controller = new AbortController();
    workspaceRequest.current = controller;
    try {
      const result = await productCatalogService.getWorkspace(controller.signal, activeBranchId);
      if (!controller.signal.aborted) {
        setWorkspace(result);
        setWorkspaceError(false);
      }
    } catch {
      if (!controller.signal.aborted) setWorkspaceError(true);
    }
  }, [activeBranchId]);

  useEffect(() => {
    void refreshWorkspace();
    return () => workspaceRequest.current?.abort();
  }, [refreshWorkspace]);

  useEffect(() => {
    if (isHiddenStockTab && subTab !== "SẢN PHẨM") setSubTab("SẢN PHẨM");
  }, [isHiddenStockTab, subTab, setSubTab]);

  const applySavedWorkspace = (settings: CatalogWorkspaceSettings) => {
    workspaceRequest.current?.abort();
    setWorkspace(current => ({ ...settings, inventoryRequired: current?.inventoryRequired }));
    setWorkspaceError(false);
  };

  useEffect(() => {
    if (!user) {
      setCategoryLoading(false);
      return;
    }

    setCategoryLoading(true);
    const unsubscribeCategories = inventoryCategoryService.subscribe(
      (nextCategories) => {
        setCategories(nextCategories);
        setCategoryLoading(false);
      },
      () => {
        setCategoryLoading(false);
        toast.error("Không thể tải phân loại sản phẩm.");
      }
    );

    return unsubscribeCategories;
  }, [user]);

  useEffect(() => {
    if (!user) {
      setStockLogLoading(false);
      return;
    }

    if (!showStock || branchLoading || !activeBranchId) {
      if (!branchLoading) {
        setStockLogLoading(false);
      }
      return;
    }

    setStockLogLoading(true);

    const unsubscribeProducts = inventoryProductService.subscribe(
      activeBranchId,
      (nextProducts) => {
        setProducts(nextProducts);
      },
      () => {
        toast.error("Không thể tải danh mục sản phẩm.");
      }
    );

    const unsubscribeStockLogs = inventoryStockLogService.subscribe(
      activeBranchId,
      (nextLogs) => {
        setStockLogs(nextLogs);
        setStockLogLoading(false);
      },
      () => {
        setStockLogLoading(false);
        toast.error("Không thể tải phiếu nhập xuất kho.");
      }
    );

    return () => {
      unsubscribeProducts();
      unsubscribeStockLogs();
    };
  }, [user, activeBranchId, branchLoading, showStock]);

  const forecastSummary = useMemo<InventoryForecastSummary>(
    () => buildInventoryForecast(products, stockLogs),
    [products, stockLogs]
  );

  const activeCategoryCount = categories.filter((category) => category.status === "Đang dùng").length;
  const filteredCategories = categories.filter((category) =>
    category.name.toLowerCase().includes(searchCategory.toLowerCase()) ||
    category.code.toLowerCase().includes(searchCategory.toLowerCase())
  );

  const resetCategoryForm = () => {
    setEditingCategoryId(null);
    setShowCategoryModal(false);
    setNewCategoryName("");
    setNewCategoryCode("");
    setNewCategoryDescription("");
  };

  const openCreateCategoryModal = () => {
    resetCategoryForm();
    setShowCategoryModal(true);
  };

  const openEditCategoryModal = (category: ProductCategory) => {
    setEditingCategoryId(category.id);
    setNewCategoryName(category.name);
    setNewCategoryCode(category.code);
    setNewCategoryDescription(category.description);
    setShowCategoryModal(true);
  };

  const handleSaveCategory = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!newCategoryName.trim() || !newCategoryCode.trim()) return;

    const cleanName = newCategoryName.trim();
    const cleanCode = newCategoryCode.trim().toUpperCase();
    const currentCategory = editingCategoryId ? categories.find((category) => category.id === editingCategoryId) : null;
    const categoryIdentityChanged = !currentCategory
      || currentCategory.name.trim().toLocaleLowerCase() !== cleanName.toLocaleLowerCase()
      || currentCategory.code.trim().toUpperCase() !== cleanCode;
    const existed = categoryIdentityChanged && categories.some(
      (category) => category.id !== editingCategoryId
        && (category.name.trim().toLocaleLowerCase() === cleanName.toLocaleLowerCase()
          || category.code.trim().toUpperCase() === cleanCode)
    );

    if (existed) {
      toast.error("Tên hoặc mã phân loại đã được sử dụng trong doanh nghiệp.");
      return;
    }

    try {
      if (editingCategoryId) {
        await inventoryCategoryService.updateCategory(editingCategoryId, {
          name: cleanName,
          code: cleanCode,
          description: newCategoryDescription.trim() || "Chưa có mô tả. Có thể bổ sung sau.",
        });

        toast.success("Đã cập nhật phân loại sản phẩm.");
      } else {
        await inventoryCategoryService.createCategory({
          name: cleanName,
          code: cleanCode,
          description: newCategoryDescription.trim() || "Chưa có mô tả. Có thể bổ sung sau.",
        });
        toast.success("Đã tạo phân loại sản phẩm.");
      }

      resetCategoryForm();
    } catch (error) {
      toast.error(getInventoryErrorMessage(error, "Không thể lưu phân loại sản phẩm. Vui lòng thử lại."));
    }
  };

  const handleDeleteCategory = async (category: ProductCategory) => {
    setDeleteTarget({
      type: "category",
      id: category.id,
      title: "Xóa phân loại",
      description:
        `Bạn có chắc muốn xóa phân loại "${category.name}" không? Sản phẩm đang dùng phân loại này trong toàn doanh nghiệp sẽ chuyển về "Chưa phân loại".`,
      confirmLabel: "Xóa phân loại",
      tone: "warning",
    });
  };

  const deleteCategoryById = async (categoryId: string) => {
    const category = categories.find((entry) => entry.id === categoryId);
    if (!category) {
      throw new Error(JSON.stringify({ error: "Không tìm thấy phân loại cần xóa." }));
    }

    await inventoryCategoryService.deleteCategory(categoryId);
    toast.success("Đã xóa phân loại sản phẩm.");
  };

  const handleExportStockLogsExcel = async () => {
    const { exportStockLogsToExcel } = await import("../utils/inventoryExcel");
    await exportStockLogsToExcel(stockLogs);
    toast.success("Đã xuất phiếu nhập xuất kho ra Excel.");
  };

  const handleOpenStockLogImport = () => {
    stockLogImportInputRef.current?.click();
  };

  const handleImportStockLogsExcel = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";

    if (!file) return;

    setStockLogExcelImporting(true);

    try {
      const { importStockLogsFromExcel } = await import("../utils/inventoryExcel");
      const importedLogs = await importStockLogsFromExcel(file);

      if (importedLogs.length === 0) {
        toast.error("File Excel không có phiếu nhập xuất hợp lệ.");
        return;
      }
      const importUpload = await authService.uploadManagedFile(file, "import.inventory-stock");

      const existingIds = new Set(stockLogs.map((log) => log.id));
      const nextLogs = importedLogs.filter((log) => !existingIds.has(log.id));
      let addedCount = 0;

      if (nextLogs.length === 0) {
        toast.error("Không có phiếu hợp lệ nào được nhập.");
        return;
      }

      const runningStocks = new Map(products.map((product) => [product.id, product.stock]));

      for (const log of nextLogs) {
        const logItems = getStockLogItems(log);
        const resolvedItems = logItems.map((item) => {
          const product = products.find((entry) => entry.sku === item.sku);
          if (!product) {
            throw new Error(JSON.stringify({ error: `Không tìm thấy sản phẩm có mã ${item.sku} trong danh mục kho.` }));
          }
          return { product, quantity: item.quantity };
        });

        const normalizedStatus: TransactionStatus =
          log.status === "Hoàn thành" || log.status === "Thành công"
            ? "Hoàn thành"
            : log.status === "Đang xử lý"
              ? "Đang xử lý"
              : "Đang chờ";

        if (isCompletedTransactionStatus(normalizedStatus)) {
          for (const item of resolvedItems) {
            const currentStock = runningStocks.get(item.product.id) ?? item.product.stock;
            if (log.type === "xuất" && currentStock < item.quantity) {
              throw new Error(
                JSON.stringify({ error: `Số lượng tồn kho của ${item.product.name} không đủ để import phiếu xuất hoàn thành.` })
              );
            }
          }

          await Promise.all(
            resolvedItems.map((item) => {
              const currentStock = runningStocks.get(item.product.id) ?? item.product.stock;
              const nextStock = log.type === "nhập" ? currentStock + item.quantity : currentStock - item.quantity;
              runningStocks.set(item.product.id, nextStock);
              return inventoryProductService.updateProductStock(item.product.id, nextStock, activeBranchId);
            })
          );
        }

        await inventoryStockLogService.saveImportedLog(log.id, {
          type: log.type as "nhập" | "xuất",
          purpose: log.purpose,
          title: (log as StockLog & { title?: string }).title || `${log.type === "nhập" ? "Phiếu nhập" : "Phiếu xuất"} import`,
          items: resolvedItems.map((item) => ({
            productId: item.product.id,
            sku: item.product.sku,
            productName: item.product.name,
            quantity: item.quantity,
          })),
          sku: resolvedItems[0].product.sku,
          productName: resolvedItems[0].product.name,
          quantity: resolvedItems.reduce((sum, item) => sum + item.quantity, 0),
          operatorName: log.operatorName || "Excel Import",
          notes: log.notes || "",
          status: normalizedStatus,
          createdAt: log.createdAt,
        }, activeBranchId);

        addedCount += 1;
      }

      await authService.completeManagedImport({
        sourceType: "import.inventory-stock",
        uploadToken: importUpload.uploadToken,
        fileName: file.name,
        importedCount: addedCount,
        skippedCount: importedLogs.length - addedCount,
      });

      toast.success(`Đã nhập ${addedCount} phiếu nhập/xuất kho từ Excel.`);
    } catch (error) {
      toast.error(getApiErrorMessage(error, "Không thể nhập phiếu nhập/xuất kho từ Excel."));
    } finally {
      setStockLogExcelImporting(false);
    }
  };

  const handleCreateTransaction = async (payload: {
    idempotencyKey?: string;
    type: "nhập" | "xuất";
    purpose?: import("../types").StockLogPurpose;
    customerId?: string;
    customerName?: string;
    title: string;
    operatorName: string;
    notes: string;
    status: TransactionStatus;
    items: Array<{ productId: string; variantId?: string; sku?: string; productName?: string; quantity: number; unitIdentifiers?: string[]; serialNumbers?: string[] }>;
    warehouseId?: string;
  }) => {
    const resolvedItems = payload.items.map((item) => {
      const product = products.find((entry) => entry.id === item.productId);
      if (!product) {
        return {
          product: {
            id: item.productId,
            sku: item.sku || "",
            name: item.productName || item.sku || "Sản phẩm mới",
            stock: 999999,
            category: "",
            unit: "Cái",
            minStockAlert: 0,
            price: 0,
            status: "Active" as const,
            demandForecast: "Ổn định" as const,
            imageUrl: "",
          },
          quantity: item.quantity,
          variantId: item.variantId,
          unitIdentifiers: item.unitIdentifiers,
          serialNumbers: item.serialNumbers,
          isFallback: true,
        };
      }
      return { product, quantity: item.quantity, variantId: item.variantId, unitIdentifiers: item.unitIdentifiers, serialNumbers: item.serialNumbers, isFallback: false };
    });

    if (isCompletedTransactionStatus(payload.status)) {
      for (const item of resolvedItems) {
        if (!item.isFallback && payload.type === "xuất" && item.product.stock < item.quantity) {
          throw new Error(JSON.stringify({ error: `Số lượng tồn kho của ${item.product.name} không đủ để xuất.` }));
        }
      }
    }

    const logItems = resolvedItems.map((item) => ({
      productId: item.product.id,
      variantId: item.variantId,
      sku: item.product.sku,
      productName: item.product.name,
      quantity: item.quantity,
      unitIdentifiers: item.unitIdentifiers,
      serialNumbers: item.serialNumbers,
    }));

    // Lưu phiếu vào Firebase
    await inventoryStockLogService.createLog({
      idempotencyKey: payload.idempotencyKey,
      type: payload.type,
      purpose: payload.purpose,
      customerId: payload.customerId,
      customerName: payload.customerName,
      title: payload.title,
      items: logItems,
      sku: resolvedItems[0].product.sku,
      productName: resolvedItems[0].product.name,
      quantity: resolvedItems.reduce((sum, item) => sum + item.quantity, 0),
      operatorName: payload.operatorName,
      notes: payload.notes || (payload.type === "nhập" ? "Phiếu nhập kho mới" : "Phiếu xuất kho mới"),
      status: payload.status,
      warehouseId: payload.warehouseId,
    }, activeBranchId);

    toast.success(payload.type === "nhập" ? "Đã tạo phiếu nhập kho." : "Đã tạo phiếu xuất kho.");
  };

  const handleUpdateTransaction = async (payload: {
    id?: string;
    type: "nhập" | "xuất";
    purpose?: import("../types").StockLogPurpose;
    customerId?: string;
    customerName?: string;
    title: string;
    operatorName: string;
    notes: string;
    status: TransactionStatus;
    items: Array<{ productId: string; variantId?: string; sku?: string; productName?: string; quantity: number; unitIdentifiers?: string[]; serialNumbers?: string[] }>;
    warehouseId?: string;
  }) => {
    if (!payload.id) return;

    const existingLog = stockLogs.find((log) => log.id === payload.id);
    if (!existingLog) {
      throw new Error(JSON.stringify({ error: "Không tìm thấy phiếu cần chỉnh sửa." }));
    }

    const oldType = existingLog.type as "nhập" | "xuất";
    const oldStatus = existingLog.status;
    const oldItems = getStockLogItems(existingLog);

    const normalizedOldItems = oldItems.map((item) => {
      const product = products.find((entry) => entry.sku === item.sku);
      if (!product) {
        return {
          product: {
            id: item.productId || "",
            sku: item.sku,
            name: item.productName || "Sản phẩm cũ",
            stock: 0,
            category: "",
            unit: "Cái",
            minStockAlert: 0,
            price: 0,
            status: "Active" as const,
            demandForecast: "Ổn định" as const,
            imageUrl: "",
          },
          quantity: item.quantity,
          type: oldType,
          unitIdentifiers: item.unitIdentifiers,
          serialNumbers: item.serialNumbers,
          isFallback: true,
        };
      }
      return { product, quantity: item.quantity, type: oldType, unitIdentifiers: item.unitIdentifiers, serialNumbers: item.serialNumbers, isFallback: false };
    });

    const normalizedNewItems = payload.items.map((item) => {
      const product = products.find((entry) => entry.id === item.productId);
      if (!product) {
        return {
          product: {
            id: item.productId,
            sku: item.sku || "",
            name: item.productName || item.sku || "Sản phẩm mới",
            stock: 999999,
            category: "",
            unit: "Cái",
            minStockAlert: 0,
            price: 0,
            status: "Active" as const,
            demandForecast: "Ổn định" as const,
            imageUrl: "",
          },
          quantity: item.quantity,
          type: payload.type,
          variantId: item.variantId,
          unitIdentifiers: item.unitIdentifiers,
          serialNumbers: item.serialNumbers,
          isFallback: true,
        };
      }
      return { product, quantity: item.quantity, type: payload.type, variantId: item.variantId, unitIdentifiers: item.unitIdentifiers, serialNumbers: item.serialNumbers, isFallback: false };
    });

    const shouldReverseOldStock = isCompletedTransactionStatus(oldStatus);
    const shouldApplyNewStock = isCompletedTransactionStatus(payload.status);

    const adjustments = new Map<string, number>();
    if (shouldReverseOldStock) {
      for (const item of normalizedOldItems) {
        const restoreAmount = item.type === "nhập" ? -item.quantity : item.quantity;
        adjustments.set(item.product.id, (adjustments.get(item.product.id) || 0) + restoreAmount);
      }
    }
    if (shouldApplyNewStock) {
      for (const item of normalizedNewItems) {
        const applyAmount = item.type === "nhập" ? item.quantity : -item.quantity;
        adjustments.set(item.product.id, (adjustments.get(item.product.id) || 0) + applyAmount);
      }
    }

    for (const [productId, delta] of adjustments.entries()) {
      const product = products.find((entry) => entry.id === productId);
      if (!product) continue;
      if (product.stock + delta < 0) {
        throw new Error(JSON.stringify({ error: `Số lượng tồn kho của ${product.name} không đủ sau khi cập nhật phiếu.` }));
      }
    }

    const logItems = normalizedNewItems.map((item) => ({
      productId: item.product.id,
      variantId: item.variantId,
      sku: item.product.sku,
      productName: item.product.name,
      quantity: item.quantity,
      unitIdentifiers: item.unitIdentifiers,
      serialNumbers: item.serialNumbers,
    }));

    // Cập nhật phiếu trong Firebase
    await inventoryStockLogService.updateLog(payload.id, {
      type: payload.type,
      purpose: payload.purpose,
      customerId: payload.customerId,
      customerName: payload.customerName,
      title: payload.title,
      items: logItems,
      sku: normalizedNewItems[0].product.sku,
      productName: normalizedNewItems[0].product.name,
      quantity: normalizedNewItems.reduce((sum, item) => sum + item.quantity, 0),
      operatorName: payload.operatorName,
      notes: payload.notes,
      status: payload.status,
      warehouseId: payload.warehouseId,
    }, activeBranchId);

    toast.success("Đã cập nhật phiếu nhập xuất kho.");
  };

  const handleQuickUpdateTransactionStatus = async (logId: string, status: TransactionStatus) => {
    const existingLog = stockLogs.find((log) => log.id === logId);
    if (!existingLog) {
      throw new Error(JSON.stringify({ error: "Không tìm thấy phiếu cần cập nhật trạng thái." }));
    }

    const items = getStockLogItems(existingLog).map((item) => {
      const product = products.find((entry) => entry.sku === item.sku || entry.id === item.productId);
      return {
        productId: item.productId || product?.id || "",
        variantId: item.variantId,
        sku: item.sku || product?.sku || "",
        productName: item.productName || product?.name || "",
        quantity: item.quantity,
        unitIdentifiers: item.unitIdentifiers || [],
        serialNumbers: item.serialNumbers || [],
      };
    });

    await handleUpdateTransaction({
      id: existingLog.id,
      type: existingLog.type as "nhập" | "xuất",
      purpose: existingLog.purpose,
      title: (existingLog as StockLog & { title?: string }).title || `${existingLog.type === "nhập" ? "Phiếu nhập" : "Phiếu xuất"}: ${existingLog.productName}`,
      operatorName: existingLog.operatorName,
      notes: existingLog.notes,
      status,
      items,
    });
  };

  const handleDeleteTransaction = async (logId: string) => {
    setDeleteTarget({
      type: "log",
      id: logId,
      title: "Xóa phiếu nhập xuất",
      description: "Phiếu sẽ bị xóa khỏi hệ thống và thao tác này không thể hoàn tác. Dữ liệu tồn kho hiện tại sẽ không tự hoàn trả.",
      confirmLabel: "Xóa phiếu",
      tone: "danger",
    });
  };

  const deleteLogById = async (logId: string) => {
    await inventoryStockLogService.deleteLog(logId, activeBranchId);
    toast.success("Đã xóa phiếu.");
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;

    setDeleteSubmitting(true);

    try {
      if (deleteTarget.type === "category") {
        await deleteCategoryById(deleteTarget.id);
      } else {
        await deleteLogById(deleteTarget.id);
      }

      setDeleteTarget(null);
    } catch (error) {
      const fallbackMessage =
        deleteTarget.type === "category"
          ? "Không thể xóa phân loại sản phẩm. Vui lòng thử lại."
          : "Không thể xóa phiếu. Vui lòng thử lại.";

      toast.error(getInventoryErrorMessage(error, fallbackMessage));
    } finally {
      setDeleteSubmitting(false);
    }
  };

  const handleNavigateToCreateProduct = () => {
    setSubTab("SẢN PHẨM");
  };

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden bg-surface" id="inventory_tab_wrapper">
      <h1 className="sr-only">Quản lý Kho & Sản phẩm - {subTab}</h1>
      <ModuleNavigation
        label="Mục Kho & Sản phẩm"
        activeValue={isCatalogTab ? "SẢN PHẨM" : subTab}
        id="inventory_tabs_switch"
      >
        <ModuleNavigationButton active={isCatalogTab} icon={<Package />} onClick={() => setSubTab("SẢN PHẨM")}>
          {catalogLabel}
        </ModuleNavigationButton>
        {workspace && showStock && <>
          {[
          { id: "KHO HÀNG", label: "Kho hàng", icon: Warehouse },
          { id: "NHẬP HÀNG", label: "Nhập hàng", icon: PackagePlus },
          { id: "XUẤT HÀNG", label: "Xuất hàng", icon: PackageMinus },
          { id: "ĐIỀU CHUYỂN", label: "Điều chuyển", icon: ArrowLeftRight },
          { id: "GIAO DỊCH KHO", label: "Giao dịch kho", icon: ClipboardList },
          ...(workspace.hasSerial ? [{ id: "IMEI / SERIAL", label: "IMEI / Serial", icon: Barcode }] : []),
        ].map((tab) => {
          const Icon = tab.icon;
          return (
            <ModuleNavigationButton
              key={tab.id}
              active={subTab === tab.id}
              icon={<Icon />}
              onClick={() => setSubTab(tab.id as InventorySubTabType)}
            >
              {tab.label}
            </ModuleNavigationButton>
          );
          })}
        </>}
        {canViewPrices && <ModuleNavigationButton active={priceTab} icon={<ClipboardList />} onClick={() => setSubTab("BẢNG GIÁ")}>
          Bảng giá
        </ModuleNavigationButton>}
        {canViewLegacy && <ModuleNavigationButton active={legacyTab} icon={<ClipboardList />} onClick={() => setSubTab("DỊCH VỤ CŨ")}>
          Dịch vụ cũ
        </ModuleNavigationButton>}
        {canViewSupplies && <ModuleNavigationButton active={medicalTab} icon={<ClipboardList />} onClick={() => setSubTab("VẬT TƯ Y TẾ")}>
          Vật tư y tế
        </ModuleNavigationButton>}
        {workspace && <ModuleNavigationButton active={subTab === "DỰ BÁO"} icon={<TrendingUp />} onClick={() => setSubTab("DỰ BÁO")}>
          Dự báo
        </ModuleNavigationButton>}
      </ModuleNavigation>

      <div className="inventory-workspace min-h-0 flex-1 overflow-y-auto rounded-xl border border-outline-variant bg-surface-container-lowest p-3 sm:p-4" id="inventory_tab_content">
        {priceTab && canViewPrices && <Suspense fallback={<p role="status">Đang tải bảng giá…</p>}>
          <InventoryPriceBook />
        </Suspense>}
        {legacyTab && entity.loading && <p role="status">Đang tải cấu hình dịch vụ…</p>}
        {legacyTab && canViewLegacy && <Suspense fallback={<p role="status">Đang tải dịch vụ…</p>}>
          <div className="min-w-0 flex-1 overflow-auto">
            <p className="p-3 text-pretty text-sm text-on-surface-variant">Dịch vụ đã khai báo trước đây. Thêm dịch vụ mới trong danh mục chung của Kho &amp; Sản phẩm.</p>
            <LegacyServices selectedCenter={userProfile?.role === "superadmin" ? "all" : centerId || userProfile?.companyCode || "all"} canManage={canManageStudentArea(permissions, "course")} />
          </div>
        </Suspense>}
        {medicalTab && canViewSupplies && activeBranchId && <Suspense fallback={<p role="status">Đang tải vật tư…</p>}>
          <MedicalSupplies key={activeBranchId} branchId={activeBranchId} hasPermission={hasPermission} />
        </Suspense>}
        {!dedicatedTab && !workspace && !workspaceError && <p role="status" className="p-4 text-sm text-on-surface-variant">Đang tải danh mục…</p>}
        {!dedicatedTab && workspaceError && <div role="status" className="mb-3 flex items-center gap-3 text-sm text-on-surface-variant">
          Chưa tải được thiết lập danh mục.
          <button type="button" className="font-medium text-primary underline" onClick={() => void refreshWorkspace()}>Thử lại</button>
        </div>}
        {(workspace || workspaceError) && isCatalogTab && (
          <div className="space-y-6" id="product_catalog_menu">
            <ProductCatalogV2Section
              workspace={workspace ?? { mode: "mixed", configured: false, hasSerial: false }}
              branchId={activeBranchId}
              branchName={activeBranch?.name}
              branches={branches}
              canManage={hasPermission?.("inventory:manage") || false}
              canConfigureWorkspace={!workspaceError && (hasPermission?.("settings:manage") || false)}
              onWorkspaceSaved={applySavedWorkspace}
              onCatalogChanged={refreshWorkspace}
            />
          </div>
        )}

        {workspace && showStock && <>
        {subTab === "KHO HÀNG" && <WarehouseSection inventoryRequired={workspace.inventoryRequired} />}
        {subTab === "NHẬP HÀNG" && (
          <ReceivingSection
            prefill={receivingPrefill}
            onPrefillConsumed={() => setReceivingPrefill(null)}
          />
        )}
        {subTab === "ĐIỀU CHUYỂN" && activeBranchId && <InventoryTransferSection key={activeBranchId} branchId={activeBranchId} canManage={hasPermission?.("inventory:manage") || false} />}
        {subTab === "IMEI / SERIAL" && workspace.hasSerial && <SerialRegistrySection key={activeBranchId} onTransfers={() => setSubTab("ĐIỀU CHUYỂN")} />}

        {subTab === "PHÂN LOẠI SẢN PHẨM" && (
          <div className="space-y-6" id="product_classification_tab">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <SummaryCard icon={FolderTree} label="Tổng phân loại" value={categories.length} tone="blue" />
              <SummaryCard icon={CheckCircle} label="Đang sử dụng" value={activeCategoryCount} tone="green" />
            </div>

            <div className="flex flex-col gap-2 rounded-xl border border-outline-variant bg-surface-container-lowest p-3 shadow-xs sm:flex-row sm:items-center">
              <div className="relative min-w-0 flex-1">
                <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3">
                  <Search className="size-4 text-on-surface-variant" aria-hidden="true" />
                </div>
                <input
                  type="search"
                  aria-label="Tìm loại hoặc mã phân loại"
                  placeholder="Tìm loại hoặc mã phân loại..."
                  className="min-h-9 w-full rounded-lg border border-outline-variant bg-surface-container-lowest py-2 pl-9 pr-4 text-xs text-on-surface focus-visible:outline-2 focus-visible:outline-primary"
                  value={searchCategory}
                  onChange={(event) => setSearchCategory(event.target.value)}
                />
              </div>
              <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
                <ViewToggle mode={categoryViewMode} onChange={setCategoryViewMode} />
                <button type="button" onClick={openCreateCategoryModal} className="flex min-h-9 items-center justify-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-bold text-on-primary shadow-sm transition-colors hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-primary">
                  <Plus className="size-4" aria-hidden="true" />
                  Thêm phân loại
                </button>
              </div>
            </div>

            {categoryViewMode === "grid" ? (
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 xl:grid-cols-3">
                {filteredCategories.map((category) => (
                  <div key={category.id} className="flex flex-col justify-between rounded-xl border border-gray-150 bg-white p-4 shadow-2xs transition-all hover:border-blue-200 hover:shadow-xs">
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <h5 className="truncate font-bold text-slate-800 text-sm" title={category.name}>
                          {category.name}
                        </h5>
                        <span className="shrink-0 rounded-md border border-slate-100 bg-slate-50 px-1.5 py-0.5 font-mono text-[9px] font-bold text-slate-500">
                          {category.code}
                        </span>
                      </div>
                      <p className={`mt-2 line-clamp-2 text-xs leading-relaxed ${category.description && category.description !== "Chưa có mô tả. Có thể bổ sung sau." ? "text-slate-500" : "italic text-slate-400"}`}>
                        {category.description || "Chưa có mô tả"}
                      </p>
                    </div>
                    <div className="mt-4 flex items-center justify-between border-t border-slate-50 pt-3">
                      <span className="inline-flex items-center gap-1 rounded-full border border-blue-100 bg-blue-50/60 px-2 py-0.5 text-[9px] font-bold text-blue-700">
                        <span className="h-1 w-1 rounded-full bg-blue-500"></span>
                        {category.status}
                      </span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEditCategoryModal(category)}
                          className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[10px] font-bold text-slate-600 transition-colors hover:bg-slate-50 hover:text-blue-600"
                        >
                          <Pencil className="h-3 w-3" />
                          Sửa
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteCategory(category)}
                          className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[10px] font-bold text-red-600 transition-colors hover:bg-red-50 hover:text-red-700"
                        >
                          <Trash2 className="h-3 w-3" />
                          Xóa
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-gray-150 bg-white shadow-2xs">
                <table className="w-full border-collapse text-left text-xs text-slate-600">
                  <thead className="bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-700 border-b border-gray-150">
                    <tr>
                      <th className="px-4 py-3">Tên phân loại</th>
                      <th className="px-4 py-3">Mã</th>
                      <th className="px-4 py-3">Mô tả</th>
                      <th className="px-4 py-3">Trạng thái</th>
                      <th className="px-4 py-3 text-right">Thao tác</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredCategories.map((category) => (
                      <tr key={category.id} className="hover:bg-slate-50/55 transition-colors">
                        <td className="px-4 py-3 font-bold text-slate-800">{category.name}</td>
                        <td className="px-4 py-3 font-mono font-bold text-slate-500">{category.code}</td>
                        <td className="px-4 py-3 text-slate-500 max-w-xs truncate" title={category.description}>
                          {category.description || <span className="italic text-slate-400">Chưa có mô tả</span>}
                        </td>
                        <td className="px-4 py-3">
                          <span className="inline-flex items-center gap-1 rounded-full border border-blue-100 bg-blue-50/60 px-2 py-0.5 text-[9px] font-bold text-blue-700">
                            <span className="h-1 w-1 rounded-full bg-blue-500"></span>
                            {category.status}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => openEditCategoryModal(category)}
                              className="inline-flex items-center gap-1 rounded-md p-1.5 text-[10px] font-bold text-slate-600 hover:bg-slate-100 hover:text-blue-600 transition-colors"
                              title="Sửa"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteCategory(category)}
                              className="inline-flex items-center gap-1 rounded-md p-1.5 text-[10px] font-bold text-red-600 hover:bg-red-50 hover:text-red-700 transition-colors"
                              title="Xóa"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {!categoryLoading && filteredCategories.length === 0 && (
              <div className="rounded-2xl border border-dashed border-gray-200 bg-gray-50 p-10 text-center">
                <p className="font-bold text-gray-700">Không tìm thấy phân loại phù hợp</p>
              </div>
            )}

            {categoryLoading && (
              <div className="rounded-2xl border border-dashed border-gray-200 bg-gray-50 p-10 text-center">
                <p className="font-bold text-gray-700">Đang tải phân loại sản phẩm...</p>
                <p className="mt-1 text-xs text-gray-500">Dữ liệu đang được đồng bộ từ Firebase.</p>
              </div>
            )}

          </div>
        )}

        <Suspense fallback={<TabLoader label="Đang tải dữ liệu kho..." />}>
          {subTab === "GIAO DỊCH KHO" && (
            <>
              <input
                ref={stockLogImportInputRef}
                type="file"
                accept=".xlsx,.xls"
                className="hidden"
                onChange={handleImportStockLogsExcel}
              />
              <StockLogPanel
                products={products}
                searchLog={searchLog}
                setSearchLog={setSearchLog}
                stockLogs={stockLogs}
                isLoading={stockLogLoading}
                onExportExcel={handleExportStockLogsExcel}
                onImportExcel={handleOpenStockLogImport}
                isImporting={stockLogExcelImporting}
                onNavigateToCreateProduct={handleNavigateToCreateProduct}
                onCreateTransaction={handleCreateTransaction}
                onUpdateTransaction={handleUpdateTransaction}
                onUpdateStatus={handleQuickUpdateTransactionStatus}
                onDeleteTransaction={handleDeleteTransaction}
                readOnly
              />
            </>
          )}
          {subTab === "XUẤT HÀNG" && (
            <OutboundSection
              key={activeBranchId}
              onReverse={activeBranchId && hasPermission?.("inventory:manage") ? (id, reason) => inventoryStockLogService.reverseOutbound(id, reason, activeBranchId) : undefined}
              stockLogs={stockLogs}
              isLoading={stockLogLoading}
              onCreateTransaction={handleCreateTransaction}
              onUpdateTransaction={handleUpdateTransaction}
              onUpdateStatus={handleQuickUpdateTransactionStatus}
              onDeleteTransaction={handleDeleteTransaction}
            />
          )}
        </Suspense>
        </>}
        {workspace && subTab === "DỰ BÁO" && <Suspense fallback={<TabLoader label="Đang tải dự báo…" />}>
          {workspace.mode === "mixed" && <div className="mb-4">
            <ForecastOptions<"goods" | "services"> label="Loại dự báo" value={forecastKind} onChange={setForecastKind}
              options={[{ value: "goods", label: "Hàng hóa" }, { value: "services", label: "Dịch vụ" }]} />
          </div>}
          {workspace.mode === "services" || (workspace.mode === "mixed" && forecastKind === "services") ? (
            <ServiceForecastPanel key={userProfile?.companyCode} companyCode={userProfile?.companyCode || ""}
              branchId={branchLoading ? undefined : activeBranchId} branchName={activeBranch?.name} />
          ) : (
            <AiForecastPanel
              forecast={forecastSummary}
              stockLogs={stockLogs}
              onNavigateToReceiving={(sku, qty) => {
                if (sku) {
                  setReceivingPrefill({ sku, qty: Math.max(1, Number(qty || 1)), seq: Date.now() });
                }
                setSubTab("NHẬP HÀNG");
                window.scrollTo({ top: 0, behavior: "smooth" });
                if (sku) {
                  toast.info(`Chuyển sang Nhập hàng cho SKU: ${sku} (Đề xuất: ${qty || 1} sp)`);
                }
              }}
            />
          )}
        </Suspense>}
      </div>

      {showCategoryModal && (
        <CategoryModal
          editingCategoryId={editingCategoryId}
          newCategoryCode={newCategoryCode}
          newCategoryDescription={newCategoryDescription}
          newCategoryName={newCategoryName}
          onClose={resetCategoryForm}
          onSubmit={handleSaveCategory}
          setNewCategoryCode={setNewCategoryCode}
          setNewCategoryDescription={setNewCategoryDescription}
          setNewCategoryName={setNewCategoryName}
        />
      )}

      <ConfirmDialog
        isOpen={Boolean(deleteTarget)}
        title={deleteTarget?.title || ""}
        description={deleteTarget?.description || ""}
        confirmLabel={deleteTarget?.confirmLabel || "Xác nhận"}
        tone={deleteTarget?.tone || "danger"}
        isSubmitting={deleteSubmitting}
        onClose={() => {
          if (deleteSubmitting) return;
          setDeleteTarget(null);
        }}
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
}

function TabLoader({ label }: { label: string }) {
  return (
    <div className="flex h-full min-h-[250px] flex-col items-center justify-center gap-3 rounded-2xl bg-white border border-gray-150 p-6 text-center">
      <div className="w-8 h-8 border-3 border-indigo-650 border-t-transparent rounded-full animate-spin" />
      <span className="text-xs text-gray-500 font-semibold">{label}</span>
    </div>
  );
}
