import "../../shared/marketing-workspace.css";
import {
  AlertTriangle,
  Building2,
  Bot,
  ChevronDown,
  ExternalLink,
  FileText,
  LoaderCircle,
  MessageSquare,
  MessageSquareText,
  Package,
  Plus,
  Search,
  Send,
  Settings2,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  X,
  type LucideIcon,
} from "lucide-react";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { cn } from "../../../student-management/lib/utils";
import { ModuleNavigation, ModuleNavigationButton } from "../../../../components/common/ModuleNavigation";
import { primaryCreateButtonClass } from "../../../../components/common/primaryCreateButton";
import { CompanyLogo } from "../components/knowledge/CompanyLogo";
import { CompanyFont } from "../components/knowledge/CompanyFont";
import { useAuth } from "../../shared/context/AuthContext";
import { useSubTabRouter } from "../../../../hooks/useSubTabRouter";
import { FaqLearningSuggestionsPanel } from "../components/knowledge/FaqLearningSuggestionsPanel";
import { KnowledgeDocumentTypeSelect } from "../components/knowledge/KnowledgeDocumentTypeSelect";
import {
  CompanyKnowledgeDocument,
  CompanyKnowledgeHealth,
  KnowledgeChannelScope,
  KnowledgeDocumentType,
  KnowledgePageScope,
  KnowledgePurposeScope,
  TestSearchResult,
  companyKnowledgeService,
} from "../services/companyKnowledgeService";
import {
  SocialIntegration,
  socialIntegrationService,
} from "../../shared/services/socialIntegrationService";
import { toast } from "../../../../pages/Toast";

type KnowledgeSection = "documents" | "faq_learning" | "test_search";

const KNOWLEDGE_SECTION_ROUTES = [
  { slug: "documents", value: "documents" },
] as const satisfies ReadonlyArray<{ slug: string; value: KnowledgeSection }>;

const PURPOSES: Array<{
  id: KnowledgePurposeScope;
  label: string;
}> = [
    { id: "all", label: "Toàn hệ thống" },
    { id: "sales", label: "Sale" },
    { id: "support", label: "Chăm sóc khách hàng" },
    { id: "marketing", label: "Marketing" },
    { id: "caption", label: "Caption video" },
  ];

const CHANNELS: Array<{
  id: KnowledgeChannelScope;
  label: string;
}> = [
    { id: "all", label: "Mọi kênh" },
    { id: "facebook", label: "Facebook" },
    { id: "zalo", label: "Zalo" },
    { id: "tiktok", label: "TikTok" },
  ];

const DOCUMENT_TYPES: Array<{ id: KnowledgeDocumentType; label: string }> = [
  { id: "general", label: "Tự động nhận diện / tài liệu chung" },
  { id: "company_profile", label: "Thông tin công ty" },
  { id: "product", label: "Sản phẩm" },
  { id: "service", label: "Dịch vụ" },
  { id: "pricing", label: "Bảng giá" },
  { id: "promotion", label: "Khuyến mãi / Ưu đãi" },
  { id: "policy", label: "Chính sách" },
  { id: "faq", label: "Câu hỏi thường gặp" },
  { id: "brand_guideline", label: "Nhận diện thương hiệu" },
  { id: "scenario", label: "Kịch bản chăm sóc khách hàng" },
];

function KnowledgeNavIcon({ id }: { id: KnowledgeDocumentType }) {
  const gradientId = useId().replace(/:/g, "");
  const main = `url(#${gradientId})`;
  const cutout = "var(--color-surface-container-lowest)";

  const shape = (() => {
    switch (id) {
      case "company_profile":
        return (
          <>
            <rect x="3.6" y="2.8" width="16.8" height="18.4" rx="3.8" />
            <path d="M9.6 21.2v-4.2a2.4 2.4 0 0 1 4.8 0v4.2" fill={cutout} />
            <rect x="7.4" y="6.8" width="2.5" height="2.5" rx="0.9" fill={cutout} />
            <rect x="14.1" y="6.8" width="2.5" height="2.5" rx="0.9" fill={cutout} />
            <rect x="7.4" y="11" width="2.5" height="2.5" rx="0.9" fill={cutout} />
            <rect x="14.1" y="11" width="2.5" height="2.5" rx="0.9" fill={cutout} />
          </>
        );
      case "policy":
        return (
          <>
            <path d="M12 2.4c3 1.6 5.9 2.2 8 2.4.7.1 1.2.6 1.2 1.3v5.1c0 5.1-3.3 8.6-8.4 10.3a2.4 2.4 0 0 1-1.6 0C6.1 19.8 2.8 16.3 2.8 11.2V6.1c0-.7.5-1.2 1.2-1.3 2.1-.2 5-.8 8-2.4Z" />
            <path
              d="m8.6 12.1 2.3 2.3 4.6-4.7"
              fill="none"
              stroke={cutout}
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </>
        );
      case "scenario":
        return (
          <>
            <path d="M5.6 3.2h12.8A3.4 3.4 0 0 1 21.8 6.6v8.2a3.4 3.4 0 0 1-3.4 3.4H10l-4.7 3.1a.9.9 0 0 1-1.4-.75V18a3.3 3.3 0 0 1-1.7-2.9V6.6a3.4 3.4 0 0 1 3.4-3.4Z" />
            <path
              d="M7.5 9.2h9m-9 3.6h5.6"
              fill="none"
              stroke={cutout}
              strokeWidth="1.9"
              strokeLinecap="round"
            />
          </>
        );
      case "product":
        return (
          <>
            <path d="M10.8 2.8a2.5 2.5 0 0 1 2.4 0l6.8 3.8a2.4 2.4 0 0 1 1.2 2.1v6.6a2.4 2.4 0 0 1-1.2 2.1l-6.8 3.8a2.5 2.5 0 0 1-2.4 0L4 17.4a2.4 2.4 0 0 1-1.2-2.1V8.7A2.4 2.4 0 0 1 4 6.6l6.8-3.8Z" />
            <path
              d="M4 7.7 12 12l8-4.3M12 12v8.8"
              fill="none"
              stroke={cutout}
              strokeWidth="1.85"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </>
        );
      default:
        return (
          <>
            <rect x="3" y="6" width="18" height="14.2" rx="5.2" />
            <path
              d="M12 3.4v2.8"
              fill="none"
              stroke={main}
              strokeWidth="2.1"
              strokeLinecap="round"
            />
            <circle cx="12" cy="3" r="1.6" />
            <rect x="6.3" y="9.4" width="11.4" height="7.2" rx="3.4" fill={cutout} />
            <circle cx="9.6" cy="12.9" r="1.35" />
            <circle cx="14.4" cy="12.9" r="1.35" />
          </>
        );
    }
  })();

  return (
    <svg
      viewBox="0 0 24 24"
      fill={main}
      style={{ stroke: "none" }}
      className="size-5"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id={gradientId} gradientUnits="userSpaceOnUse" x1="2" y1="2" x2="22" y2="22">
          <stop offset="0%" stopColor="#4db2fa" />
          <stop offset="48%" stopColor="#2196f3" />
          <stop offset="100%" stopColor="#1982e6" />
        </linearGradient>
      </defs>
      {shape}
    </svg>
  );
}

const KNOWLEDGE_SECTIONS: Array<{
  id: KnowledgeDocumentType;
  label: string;
  description: string;
  types: KnowledgeDocumentType[];
  icon: LucideIcon;
}> = [
  { id: "company_profile", label: "Giới thiệu", description: "Doanh nghiệp, địa chỉ, giờ mở cửa, liên hệ", types: ["company_profile"], icon: Building2 },
  { id: "policy", label: "Chính sách", description: "Giao hàng, thanh toán, đặt trước, đổi trả", types: ["policy"], icon: ShieldCheck },
  { id: "scenario", label: "Kịch bản", description: "Cách tư vấn và xử lý tình huống với khách", types: ["scenario"], icon: MessageSquareText },
  { id: "product", label: "Sản phẩm/Bảng giá", description: "Sản phẩm, thành phần, kích thước và giá bán", types: ["product", "pricing"], icon: Package },
];

function toggleScope<T extends string>(current: T[], value: T) {
  if (value === "all") return ["all"] as T[];
  const withoutAll = current.filter((item) => item !== "all");
  const next = withoutAll.includes(value)
    ? withoutAll.filter((item) => item !== value)
    : [...withoutAll, value];
  return next.length ? next : (["all"] as T[]);
}

function ScopePicker<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: Array<{ id: T; label: string }>;
  value: T[];
  onChange: (next: T[]) => void;
}) {
  return (
    <fieldset>
      <legend className="mb-2 text-xs font-semibold text-on-surface">
        {label}
      </legend>
      <div className="flex flex-wrap gap-2">
        {options.map((option) => {
          const active = value.includes(option.id);
          return (
            <button
              key={option.id}
              type="button"
              aria-pressed={active}
              onClick={() => onChange(toggleScope(value, option.id))}
              className={cn(
                "cursor-pointer rounded-md border px-3 py-1.5 text-xs font-medium transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
                active
                  ? "border-primary bg-primary/10 text-primary"
                  : "border-outline-variant bg-surface-container-lowest text-on-surface-variant hover:border-primary/50 hover:text-on-surface",
              )}
            >
              {option.label}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

function PageScopePicker({
  pages,
  pageScope,
  pageIds,
  onScopeChange,
  onPageIdsChange,
}: {
  pages: SocialIntegration[];
  pageScope: KnowledgePageScope;
  pageIds: string[];
  onScopeChange: (scope: KnowledgePageScope) => void;
  onPageIdsChange: (ids: string[]) => void;
}) {
  return (
    <fieldset className="md:col-span-2">
      <legend className="mb-2 text-xs font-semibold text-on-surface">
        Facebook Page sử dụng tài liệu
      </legend>
      <div className="flex flex-wrap gap-2">
        {([
          ["all", "Đồng bộ cho mọi Page"],
          ["selected", "Chỉ Page được chọn"],
        ] as const).map(([scope, label]) => (
          <button
            key={scope}
            type="button"
            aria-pressed={pageScope === scope}
            onClick={() => {
              onScopeChange(scope);
              if (scope === "all") onPageIdsChange([]);
            }}
            className={cn(
              "cursor-pointer rounded-md border px-3 py-1.5 text-xs font-medium transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
              pageScope === scope
                ? "border-primary bg-primary/10 text-primary"
                : "border-outline-variant bg-surface-container-lowest text-on-surface-variant hover:border-primary/50 hover:text-on-surface",
            )}
          >
            {label}
          </button>
        ))}
      </div>
      {pageScope === "selected" && (
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          {pages.length === 0 ? (
            <p className="text-xs text-amber-600">
              Chưa có Facebook Page nào đang kết nối.
            </p>
          ) : pages.map((page) => {
            const pageId = page.username || "";
            return (
              <label key={page._id || pageId} className="flex items-center gap-2 rounded-md border border-outline-variant bg-surface-container-lowest px-3 py-2 text-xs text-on-surface">
                <input
                  type="checkbox"
                  checked={pageIds.includes(pageId)}
                  onChange={() => onPageIdsChange(
                    pageIds.includes(pageId)
                      ? pageIds.filter((id) => id !== pageId)
                      : [...pageIds, pageId]
                  )}
                  className="size-4 accent-primary"
                />
                <span className="truncate">{page.displayName}</span>
              </label>
            );
          })}
        </div>
      )}
    </fieldset>
  );
}

function formatScopeLabels<T extends string>(
  values: T[],
  options: Array<{ id: T; label: string }>,
  fallback: string,
) {
  if (!values.length) return fallback;
  const labels = values
    .map((val) => options.find((opt) => opt.id === val)?.label || val)
    .filter(Boolean);
  return labels.length ? labels.join(", ") : fallback;
}

function formatFileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export default function CompanyKnowledgePage() {
  const { hasPermission } = useAuth();
  const canManage = hasPermission("company-knowledge:manage");
  const [health, setHealth] = useState<CompanyKnowledgeHealth | null>(null);
  const [documents, setDocuments] = useState<CompanyKnowledgeDocument[]>([]);
  const [facebookPages, setFacebookPages] = useState<SocialIntegration[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState("");
  const [purposeScope, setPurposeScope] = useState<KnowledgePurposeScope[]>([
    "all",
  ]);
  const [channelScope, setChannelScope] = useState<KnowledgeChannelScope[]>([
    "all",
  ]);
  const [pageScope, setPageScope] = useState<KnowledgePageScope>("all");
  const [pageIds, setPageIds] = useState<string[]>([]);
  const [documentType, setDocumentType] = useState<KnowledgeDocumentType>("company_profile");
  const [selectedKnowledgeSection, setSelectedKnowledgeSection] = useState<KnowledgeDocumentType>("company_profile");
  const [uploadModalOpen, setUploadModalOpen] = useState(false);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const uploadFileInputRef = useRef<HTMLInputElement | null>(null);
  const [editingDoc, setEditingDoc] = useState<CompanyKnowledgeDocument | null>(null);
  const [editPurposeScope, setEditPurposeScope] = useState<
    KnowledgePurposeScope[]
  >(["all"]);
  const [editChannelScope, setEditChannelScope] = useState<
    KnowledgeChannelScope[]
  >(["all"]);
  const [editPageScope, setEditPageScope] = useState<KnowledgePageScope>("all");
  const [editPageIds, setEditPageIds] = useState<string[]>([]);
  const [editDocumentType, setEditDocumentType] = useState<KnowledgeDocumentType>("general");

  const [activeSection, setActiveSection] = useSubTabRouter<KnowledgeSection>(KNOWLEDGE_SECTION_ROUTES, "documents");

  // State cho RAG Search Simulator
  const [testQuery, setTestQuery] = useState("");
  const [testingSearch, setTestingSearch] = useState(false);
  const [testResult, setTestResult] = useState<TestSearchResult | null>(null);
  const [showMatchedChunks, setShowMatchedChunks] = useState(false);

  async function handleTestSearch() {
    if (!testQuery.trim()) {
      toast.error("Vui lòng nhập câu hỏi để thử nghiệm.");
      return;
    }
    setTestingSearch(true);
    try {
      const result = await companyKnowledgeService.testSearch(testQuery.trim());
      setTestResult(result);
      if (result.matches === 0) {
        toast.info("Không tìm thấy khối tri thức nào khớp với câu hỏi này.");
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Thử nghiệm tìm kiếm thất bại.");
    } finally {
      setTestingSearch(false);
    }
  }

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [nextHealth, nextDocuments, integrations] = await Promise.all([
        companyKnowledgeService.health(),
        companyKnowledgeService.listDocuments(),
        socialIntegrationService.getAccounts("company-knowledge", "Facebook").catch(() => []),
      ]);
      setHealth(nextHealth);
      setDocuments(nextDocuments);
      setFacebookPages(integrations.filter((item) => item.isConnected && item.username));
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Không thể tải kho tri thức doanh nghiệp."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- The legacy loader resets request UI before asynchronously reading company knowledge.
    void loadData();
  }, [loadData]);

  const visibleDocuments = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    const section = KNOWLEDGE_SECTIONS.find((item) => item.id === selectedKnowledgeSection);
    return documents.filter((document) => {
      if (section && !section.types.includes(document.documentType)) return false;
      return !normalized || [document.title, document.sourceType, ...document.purposeScope]
        .join(" ")
        .toLowerCase()
        .includes(normalized);
    });
  }, [documents, query, selectedKnowledgeSection]);

  function openUploadModal() {
    setPendingFile(null);
    setPurposeScope(["all"]);
    setChannelScope(["all"]);
    setPageScope("all");
    setPageIds([]);
    setDocumentType(selectedKnowledgeSection);
    setUploadModalOpen(true);
  }

  function closeUploadModal() {
    if (busy) return;
    setUploadModalOpen(false);
    setPendingFile(null);
  }

  function openEditModal(document: CompanyKnowledgeDocument) {
    setEditingDoc(document);
    setEditPurposeScope(document.purposeScope?.length ? document.purposeScope : ["all"]);
    setEditChannelScope(document.channelScope?.length ? document.channelScope : ["all"]);
    setEditPageScope(document.pageScope || "all");
    setEditPageIds(document.pageIds || []);
    setEditDocumentType(document.documentType || "general");
  }

  function closeEditModal() {
    if (busy) return;
    setEditingDoc(null);
  }

  useEffect(() => {
    if (!uploadModalOpen && !editingDoc) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || busy) return;
      if (uploadModalOpen) {
        setUploadModalOpen(false);
        setPendingFile(null);
      } else if (editingDoc) {
        setEditingDoc(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [uploadModalOpen, editingDoc, busy]);

  async function uploadFile(file: File) {
    if (file.size > 10 * 1024 * 1024) {
      toast.error("Tài liệu vượt quá giới hạn 10 MB.");
      return;
    }
    if (pageScope === "selected" && pageIds.length === 0) {
      toast.error("Hãy chọn ít nhất một Facebook Page.");
      return;
    }
    setBusy(true);
    try {
      const result = await companyKnowledgeService.upload(file, {
        purposeScope,
        channelScope,
        pageScope,
        pageIds,
        documentType,
      });
      toast.success(`Đã nhập ${result.title} vào kho tri thức.`);
      setUploadModalOpen(false);
      setPendingFile(null);
      await loadData();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Tải tài liệu thất bại."
      );
    } finally {
      setBusy(false);
    }
  }

  async function saveScopes(documentId: string) {
    if (editPageScope === "selected" && editPageIds.length === 0) {
      toast.error("Hãy chọn ít nhất một Facebook Page.");
      return;
    }
    setBusy(true);
    try {
      await companyKnowledgeService.updateScopes(documentId, {
        purposeScope: editPurposeScope,
        channelScope: editChannelScope,
        pageScope: editPageScope,
        pageIds: editPageIds,
        documentType: editDocumentType,
      });
      setEditingDoc(null);
      toast.success("Đã cập nhật phạm vi sử dụng.");
      await loadData();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Cập nhật thất bại.");
    } finally {
      setBusy(false);
    }
  }

  async function deleteDocument(document: CompanyKnowledgeDocument) {
    if (!window.confirm(`Xóa tài liệu “${document.title}”?`)) return;
    setBusy(true);
    try {
      const result = await companyKnowledgeService.deleteDocument(document.id);
      toast.success(result.message);
      await loadData();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Xóa tài liệu thất bại."
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteDocumentById(documentId: string, title?: string) {
    if (!window.confirm(`Xóa tài liệu “${title || documentId}”?\n\nTài liệu và các khối tri thức liên quan sẽ bị xóa khỏi hệ thống.`)) return;
    setBusy(true);
    try {
      const result = await companyKnowledgeService.deleteDocument(documentId);
      toast.success(result.message || `Đã xóa tài liệu “${title || documentId}” thành công.`);
      await loadData();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Xóa tài liệu thất bại."
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleAutoCleanAllDuplicates() {
    const duplicateConflicts = (health?.conflicts || []).filter(c => c.type === "duplicate");
    if (duplicateConflicts.length === 0) return;

    const docBIdsToDelete = Array.from(new Set(duplicateConflicts.map(c => c.documentB.id).filter(Boolean)));
    if (docBIdsToDelete.length === 0) return;

    const confirmed = window.confirm(
      `Bạn có chắc chắn muốn tự động xóa ${docBIdsToDelete.length} bản sao tài liệu bị trùng lặp 100% nội dung?\n\nHệ thống sẽ giữ lại bản gốc (Tài liệu A) và xóa các bản sao trùng lặp (Tài liệu B).`
    );
    if (!confirmed) return;

    setBusy(true);
    let successCount = 0;
    try {
      for (const id of docBIdsToDelete) {
        try {
          await companyKnowledgeService.deleteDocument(id);
          successCount++;
        } catch (err) {
          console.error(`Failed to delete doc ${id}:`, err);
        }
      }
      toast.success(`Đã xóa thành công ${successCount} tài liệu trùng lặp!`);
      await loadData();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Xóa tài liệu trùng lặp thất bại.");
    } finally {
      setBusy(false);
    }
  }

  const activeNavValue = selectedKnowledgeSection;

  return (
    <div className="marketing-workspace flex h-full min-h-0 min-w-0 flex-col overflow-hidden bg-surface">
      {/* Vertical ModuleNavigation Sidebar */}
      <ModuleNavigation
        label="Điều hướng kho tri thức"
        activeValue={activeNavValue}
      >
        {KNOWLEDGE_SECTIONS.map((section) => {
          const isActive = activeSection === "documents" && selectedKnowledgeSection === section.id;
          const count = documents.filter((document) => section.types.includes(document.documentType)).length;
          return (
            <ModuleNavigationButton
              key={section.id}
              active={isActive}
              disabled={busy}
              icon={<KnowledgeNavIcon id={section.id} />}
              filledIcon={<KnowledgeNavIcon id={section.id} />}
              preferProvidedIcon
              onClick={() => {
                setActiveSection("documents");
                setSelectedKnowledgeSection(section.id);
                setDocumentType(section.id);
              }}
            >
              <span className="inline-flex items-center gap-1.5">
                <span>{section.label}</span>
                {count > 0 && (
                  <span className={cn("rounded-full px-1.5 py-0.5 text-[11px] leading-none tabular-nums", isActive ? "bg-primary/15 text-primary" : "bg-surface-container text-on-surface-variant")}>
                    {count}
                  </span>
                )}
              </span>
            </ModuleNavigationButton>
          );
        })}
      </ModuleNavigation>

      <div className="min-h-0 flex-1 overflow-y-auto rounded-md border border-outline-variant bg-surface-container-lowest px-4 pb-8 sm:px-5">
        {activeSection === "faq_learning" && (
          <div className="mt-5">
            <FaqLearningSuggestionsPanel onKnowledgeUpdated={() => void loadData()} />
          </div>
        )}

        {activeSection === "test_search" && (
          <div className="mt-5 space-y-5">
            {/* RAG Search Simulator Component */}
            <section className="rounded-2xl border border-indigo-100 bg-gradient-to-br from-indigo-50/60 via-white to-blue-50/40 p-5 shadow-xs">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-xs">
                    <Sparkles className="h-4 w-4" />
                  </span>
                  <div>
                    <h2 className="text-sm font-bold text-slate-900">
                      Thử nghiệm tìm kiếm tri thức (RAG Search Simulator)
                    </h2>
                    <p className="text-xs text-slate-500">
                      Gõ thử câu hỏi của khách hàng để kiểm tra AI có tìm đúng tài liệu và trả lời chuẩn không
                    </p>
                  </div>
                </div>
              </div>

              <div className="mt-3 flex gap-2">
                <div className="relative flex-1">
                  <MessageSquare className="absolute left-3 top-2.5 h-4 w-4 text-indigo-400" />
                  <input
                    type="text"
                    value={testQuery}
                    onChange={(e) => setTestQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !testingSearch) {
                        void handleTestSearch();
                      }
                    }}
                    placeholder="Ví dụ: Áo polo giá bao nhiêu, ship về Hà Nội mất mấy ngày, có bảo hành ko?..."
                    className="w-full rounded-xl border border-indigo-200 bg-white py-2 pl-9 pr-3 text-xs outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => void handleTestSearch()}
                  disabled={testingSearch || !testQuery.trim()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white transition hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
                >
                  {testingSearch ? (
                    <LoaderCircle className="h-4 w-4 animate-spin" />
                  ) : (
                    <Send className="h-4 w-4" />
                  )}
                  Kiểm tra
                </button>
              </div>

              {testResult && (
                <div className="mt-4 space-y-3 rounded-xl border border-indigo-100 bg-white p-4 text-xs shadow-xs">
                  {/* Intent & Match Stats */}
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-bold text-slate-700">Intent nhận diện:</span>
                      {testResult.detectedDocumentTypes?.length > 0 ? (
                        testResult.detectedDocumentTypes.map((type) => (
                          <span
                            key={type}
                            className="rounded-md bg-indigo-50 px-2 py-0.5 text-[11px] font-bold text-indigo-700 border border-indigo-200"
                          >
                            {DOCUMENT_TYPES.find((t) => t.id === type)?.label || type}
                          </span>
                        ))
                      ) : (
                        <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600">
                          Toàn bộ kho tri thức
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-3 text-slate-500 text-[11px]">
                      <span>
                        Khớp: <strong className="text-indigo-600 font-bold">{testResult.matches} khối</strong>
                      </span>
                      <span>
                        Điểm cao nhất: <strong className="text-emerald-600 font-bold">{(testResult.bestScore || 0).toFixed(2)}</strong>
                      </span>
                    </div>
                  </div>

                  {/* Simulated Answer */}
                  <div>
                    <div className="flex items-center gap-1.5 font-bold text-slate-800 mb-1.5">
                      <Bot className="h-3.5 w-3.5 text-indigo-600" />
                      Câu trả lời mẫu AI sẽ gửi cho khách:
                    </div>
                    <div className="rounded-xl border border-indigo-100 bg-indigo-50/40 p-3 text-xs leading-relaxed text-slate-800 whitespace-pre-line">
                      {testResult.simulatedAnswer || "(Chưa có câu trả lời)"}
                    </div>
                  </div>

                  {/* Matched Chunks Breakdown */}
                  {testResult.items?.length > 0 && (
                    <div className="pt-1">
                      <button
                        type="button"
                        onClick={() => setShowMatchedChunks(!showMatchedChunks)}
                        className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-600 hover:text-indigo-800 cursor-pointer"
                      >
                        <ChevronDown
                          className={`h-3.5 w-3.5 transition-transform ${showMatchedChunks ? "rotate-180" : ""}`}
                        />
                        {showMatchedChunks ? "Ẩn các đoạn tri thức đã trích xuất" : `Xem ${testResult.items.length} đoạn tri thức đã trích xuất`}
                      </button>

                      {showMatchedChunks && (
                        <div className="mt-2 space-y-2">
                          {testResult.items.map((item, idx) => (
                            <div
                              key={idx}
                              className="rounded-xl border border-slate-200 bg-slate-50/80 p-3 text-[11px] leading-relaxed"
                            >
                              <div className="flex items-center justify-between gap-2 font-semibold text-slate-700 mb-1">
                                <span className="truncate">
                                  #{idx + 1} · {item.title} ({item.documentType})
                                </span>
                                <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800">
                                  Score: {item.score.toFixed(2)}
                                </span>
                              </div>
                              <p className="text-slate-600 whitespace-pre-line font-mono text-[10px]">
                                {item.text}
                              </p>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </section>
          </div>
        )}

        {activeSection === "documents" && (
          <div className="mt-4 space-y-5">
            {selectedKnowledgeSection === "company_profile" && (
              <div className={cn("grid gap-4", canManage && "lg:grid-cols-2")}>
                <CompanyLogo canManage={canManage} />
                {canManage && <CompanyFont />}
              </div>
            )}
            {!canManage && (
              <div className="flex items-center gap-2 rounded-md border border-outline-variant bg-surface-container-low px-4 py-3 text-xs text-on-surface-variant">
                <ShieldCheck className="size-4 shrink-0 text-primary" aria-hidden="true" />
                <span>Bạn đang ở chế độ xem. Manager hoặc Admin có thể nhập và quản lý tài liệu.</span>
              </div>
            )}

            {(health?.conflicts || []).length > 0 && (
              <div className="overflow-hidden rounded-2xl border border-rose-200 bg-rose-50/60 p-4 shadow-xs">
                <div className="flex flex-wrap items-center justify-between gap-3 text-rose-800 font-bold text-xs">
                  <div className="flex items-center gap-2">
                    <AlertTriangle className="size-4 text-rose-600 shrink-0" aria-hidden="true" />
                    <span>Phát hiện {health?.conflicts?.length} mâu thuẫn dữ liệu cần đối soát giữa các tài liệu:</span>
                  </div>
                  {canManage && (health?.conflicts || []).some(c => c.type === "duplicate") && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleAutoCleanAllDuplicates()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-extrabold text-xs shadow-xs cursor-pointer disabled:opacity-50 transition-all active:scale-95"
                      title="Tự động xóa tất cả bản sao bị trùng lặp 100% nội dung"
                    >
                      <Trash2 className="size-3.5" aria-hidden="true" />
                      <span>Xóa tất cả bản sao trùng lặp</span>
                    </button>
                  )}
                </div>
                <div className="mt-3 space-y-2.5">
                  {health?.conflicts?.map((conflict) => (
                    <div
                      key={conflict.id}
                      className="rounded-xl border border-rose-100 bg-white p-3.5 text-xs shadow-2xs space-y-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-rose-700">{conflict.title}</span>
                        <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-semibold text-rose-700 uppercase">
                          {conflict.type === "pricing"
                            ? "Lệch giá"
                            : conflict.type === "contact"
                              ? "Lệch Hotline"
                              : conflict.type === "policy"
                                ? "Lệch Chính sách"
                                : "Trùng lặp"}
                        </span>
                      </div>
                      <p className="text-slate-600 leading-relaxed text-pretty">
                        {conflict.description}
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-[11px] pt-2 border-t border-slate-100">
                        <div className="rounded-xl bg-slate-50 p-2.5 flex flex-col justify-between gap-2 border border-slate-200/60">
                          <div>
                            <div className="flex items-center justify-between gap-1">
                              <span className="font-bold text-slate-700">Tài liệu A:</span>
                              {conflict.type === "duplicate" && (
                                <span className="text-[9.5px] bg-slate-200/70 text-slate-600 px-1.5 py-0.5 rounded font-mono font-bold">Bản gốc</span>
                              )}
                            </div>
                            <p className="text-slate-800 font-semibold truncate mt-0.5" title={conflict.documentA.title}>
                              {conflict.documentA.title}
                            </p>
                            <div className="font-mono text-rose-600 font-bold mt-0.5 text-[10px]">↳ {conflict.conflictingValues.a}</div>
                          </div>
                          {canManage && conflict.documentA.id && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleDeleteDocumentById(conflict.documentA.id, conflict.documentA.title)}
                              className="mt-1 self-start inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold text-[10.5px] transition border border-rose-200 cursor-pointer disabled:opacity-50"
                              title="Xóa tài liệu A này"
                            >
                              <Trash2 className="size-3" aria-hidden="true" />
                              <span>Xóa tài liệu A</span>
                            </button>
                          )}
                        </div>

                        <div className="rounded-xl bg-slate-50 p-2.5 flex flex-col justify-between gap-2 border border-slate-200/60">
                          <div>
                            <div className="flex items-center justify-between gap-1">
                              <span className="font-bold text-slate-700">Tài liệu B:</span>
                              {conflict.type === "duplicate" && (
                                <span className="text-[9.5px] bg-rose-100 text-rose-700 px-1.5 py-0.5 rounded font-mono font-bold">Bản sao trùng</span>
                              )}
                            </div>
                            <p className="text-slate-800 font-semibold truncate mt-0.5" title={conflict.documentB.title}>
                              {conflict.documentB.title}
                            </p>
                            <div className="font-mono text-rose-600 font-bold mt-0.5 text-[10px]">↳ {conflict.conflictingValues.b}</div>
                          </div>
                          {canManage && conflict.documentB.id && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleDeleteDocumentById(conflict.documentB.id, conflict.documentB.title)}
                              className="mt-1 self-start inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold text-[10.5px] transition shadow-xs cursor-pointer disabled:opacity-50"
                              title="Xóa tài liệu B (bản sao trùng lặp) này"
                            >
                              <Trash2 className="size-3" aria-hidden="true" />
                              <span>Xóa bản sao B {conflict.type === "duplicate" ? "(Khuyên dùng)" : ""}</span>
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <label className="relative block w-full sm:max-w-sm">
                <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-on-surface-variant" aria-hidden="true" />
                <input
                  aria-label="Tìm tài liệu"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Tìm tài liệu..."
                  className="h-10 w-full rounded-lg border border-outline-variant bg-surface-container-lowest pl-9 pr-3 text-sm text-on-surface outline-none placeholder:text-on-surface-variant/70 focus:border-primary"
                />
              </label>
              {canManage && (visibleDocuments.length > 0 || !!query.trim()) && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={openUploadModal}
                  className={cn(primaryCreateButtonClass, "h-10 self-end sm:self-auto")}
                >
                  <Plus className="size-4" aria-hidden="true" />
                  Tải tài liệu
                </button>
              )}
            </div>

            <section aria-label="Danh sách tài liệu">
              <div className="overflow-x-auto rounded-xl border border-outline-variant bg-surface-container-lowest">
                {loading ? (
                  <div role="status" className="flex items-center justify-center gap-2 p-10 text-sm text-on-surface-variant">
                    <LoaderCircle className="size-5 animate-spin text-primary" aria-hidden="true" />
                    <span>Đang tải tài liệu...</span>
                  </div>
                ) : visibleDocuments.length === 0 ? (
                  <div className="px-6 py-12 text-center">
                    <span aria-hidden="true" className="mx-auto grid size-12 place-items-center rounded-2xl bg-primary/10 text-primary">
                      <FileText className="size-6" />
                    </span>
                    <p className="mt-3 text-balance text-sm font-semibold text-on-surface">
                      {query.trim() ? "Không tìm thấy tài liệu phù hợp" : "Chưa có tài liệu"}
                    </p>
                    <p className="mt-1 text-xs text-on-surface-variant text-pretty">
                      {query.trim()
                        ? "Thử tìm kiếm với từ khóa khác."
                        : "Nhấn Tải tài liệu để thêm tài liệu mới vào mục này."}
                    </p>
                    {canManage && !query.trim() && (
                      <button
                        type="button"
                        onClick={openUploadModal}
                        className={cn(primaryCreateButtonClass, "mt-4 h-9")}
                      >
                        <Upload className="size-4" aria-hidden="true" />
                        Tải tài liệu
                      </button>
                    )}
                  </div>
                ) : (
                  <table className="w-full min-w-[760px] text-left text-sm">
                    <thead className="bg-surface-container-low text-xs font-medium text-on-surface-variant">
                      <tr>
                        <th scope="col" className="px-4 py-3 font-medium">Tên tài liệu</th>
                        <th scope="col" className="px-4 py-3 font-medium">Nghiệp vụ</th>
                        <th scope="col" className="px-4 py-3 font-medium">Kênh</th>
                        <th scope="col" className="px-4 py-3 font-medium">Facebook Page</th>
                        <th scope="col" className="px-4 py-3 font-medium">Cập nhật</th>
                        <th scope="col" className="px-4 py-3 text-right font-medium">Thao tác</th>
                      </tr>
                    </thead>
                    <tbody>
                      {visibleDocuments.map((document) => (
                        <tr
                          key={document.id}
                          className="border-t border-outline-variant text-on-surface transition hover:bg-surface-container-low"
                        >
                          <td className="max-w-xs px-4 py-3">
                            <div className="flex items-center gap-2.5">
                              <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-surface-container text-on-surface-variant">
                                <FileText className="size-4" aria-hidden="true" />
                              </span>
                              <span className="truncate font-medium text-on-surface" title={document.title}>
                                {document.title}
                              </span>
                            </div>
                          </td>
                          <td className="px-4 py-3 text-xs text-on-surface-variant">
                            {formatScopeLabels(document.purposeScope || [], PURPOSES, "Toàn hệ thống")}
                          </td>
                          <td className="px-4 py-3 text-xs text-on-surface-variant">
                            {formatScopeLabels(document.channelScope || [], CHANNELS, "Mọi kênh")}
                          </td>
                          <td className="px-4 py-3 text-xs text-on-surface-variant">
                            {document.pageScope === "selected"
                              ? `${document.pageIds.length} Page được chọn`
                              : "Mọi Page"}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-xs tabular-nums text-on-surface-variant">
                            {document.updatedAt ? new Date(document.updatedAt).toLocaleDateString("vi-VN") : "—"}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <div className="inline-flex items-center justify-end gap-1">
                              {document.sourceUrl?.startsWith("http") && (
                                <a
                                  href={document.sourceUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                  aria-label={`Mở nguồn ${document.title}`}
                                  title="Mở nguồn"
                                  className="inline-flex size-8 items-center justify-center rounded-md text-on-surface-variant transition hover:bg-surface-container hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                                >
                                  <ExternalLink className="size-4" aria-hidden="true" />
                                </a>
                              )}
                              {canManage && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => openEditModal(document)}
                                    className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-outline-variant bg-surface-container-lowest px-2.5 text-xs font-medium text-on-surface transition hover:border-primary/50 hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                                  >
                                    <Settings2 className="size-3.5" aria-hidden="true" />
                                    Phạm vi
                                  </button>
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => void deleteDocument(document)}
                                    aria-label={`Xóa tài liệu ${document.title}`}
                                    title="Xóa tài liệu"
                                    className="inline-flex size-8 cursor-pointer items-center justify-center rounded-md text-on-surface-variant transition hover:bg-error-container hover:text-error focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-50"
                                  >
                                    <Trash2 className="size-4" aria-hidden="true" />
                                  </button>
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </section>

            {uploadModalOpen && (
              <div
                className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
                onClick={closeUploadModal}
              >
                <div
                  role="dialog"
                  aria-modal="true"
                  aria-labelledby="knowledge-upload-dialog-title"
                  onClick={(event) => event.stopPropagation()}
                  className="flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-outline-variant bg-surface-container-lowest text-on-surface shadow-xl"
                >
                  <div className="flex items-center justify-between gap-4 border-b border-outline-variant px-5 py-4">
                    <div>
                      <h2 id="knowledge-upload-dialog-title" className="text-base font-semibold text-on-surface text-balance">
                        Tải tài liệu mới
                      </h2>
                      <p className="mt-0.5 text-xs text-on-surface-variant">
                        Mục: {KNOWLEDGE_SECTIONS.find((section) => section.id === selectedKnowledgeSection)?.label}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={closeUploadModal}
                      disabled={busy}
                      aria-label="Đóng"
                      className="inline-flex size-8 cursor-pointer items-center justify-center rounded-md text-on-surface-variant transition hover:bg-surface-container focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-50"
                    >
                      <X className="size-4" aria-hidden="true" />
                    </button>
                  </div>

                  <div className="space-y-5 overflow-y-auto px-5 py-4">
                    <div>
                      <p className="mb-2 text-xs font-semibold text-on-surface">1. Chọn tệp tải lên</p>
                      <input
                        ref={uploadFileInputRef}
                        type="file"
                        accept=".pdf,.doc,.docx,.xls,.xlsx,.txt,.csv,.md,.png,.jpg,.jpeg,.webp"
                        className="hidden"
                        disabled={busy}
                        onChange={(event) => {
                          const file = event.target.files?.[0];
                          if (file) {
                            if (file.size > 10 * 1024 * 1024) {
                              toast.error("Tài liệu vượt quá giới hạn 10 MB.");
                            } else {
                              setPendingFile(file);
                            }
                          }
                          event.target.value = "";
                        }}
                      />
                      {pendingFile ? (
                        <div className="flex items-center justify-between gap-3 rounded-md border border-primary/40 bg-primary/5 px-4 py-3">
                          <div className="flex min-w-0 items-center gap-3">
                            <FileText className="size-5 shrink-0 text-primary" aria-hidden="true" />
                            <div className="min-w-0">
                              <p className="truncate text-sm font-medium text-on-surface">{pendingFile.name}</p>
                              <p className="text-xs tabular-nums text-on-surface-variant">{formatFileSize(pendingFile.size)}</p>
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => uploadFileInputRef.current?.click()}
                            className="shrink-0 cursor-pointer rounded-md border border-outline-variant bg-surface-container-lowest px-3 py-1.5 text-xs font-medium text-on-surface transition hover:bg-surface-container-low focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                          >
                            Đổi tệp
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => uploadFileInputRef.current?.click()}
                          className="flex w-full cursor-pointer items-center justify-center gap-3 rounded-md border border-dashed border-primary/50 bg-primary/5 px-4 py-5 text-center transition hover:border-primary hover:bg-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                        >
                          <Upload className="size-5 text-primary" aria-hidden="true" />
                          <span>
                            <span className="block text-sm font-semibold text-on-surface">
                              Chọn file từ máy
                            </span>
                            <span className="text-xs text-on-surface-variant">
                              PDF, DOCX, XLSX, TXT, CSV, PNG, JPG, WEBP · tối đa 10 MB
                            </span>
                          </span>
                        </button>
                      )}
                    </div>

                    <div className="border-t border-outline-variant pt-4">
                      <p className="mb-3 text-xs font-semibold text-on-surface">2. Chọn phạm vi sử dụng cho tài liệu này</p>
                      <div className="grid gap-4 md:grid-cols-2">
                        <ScopePicker
                          label="Nghiệp vụ"
                          options={PURPOSES}
                          value={purposeScope}
                          onChange={setPurposeScope}
                        />
                        <ScopePicker
                          label="Kênh"
                          options={CHANNELS}
                          value={channelScope}
                          onChange={setChannelScope}
                        />
                        <PageScopePicker
                          pages={facebookPages}
                          pageScope={pageScope}
                          pageIds={pageIds}
                          onScopeChange={setPageScope}
                          onPageIdsChange={setPageIds}
                        />
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-end gap-2 border-t border-outline-variant px-5 py-3">
                    <button
                      type="button"
                      onClick={closeUploadModal}
                      disabled={busy}
                      className="inline-flex h-9 cursor-pointer items-center rounded-md border border-outline-variant bg-surface-container-lowest px-3.5 text-xs font-medium text-on-surface transition hover:bg-surface-container-low focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-50"
                    >
                      Hủy
                    </button>
                    <button
                      type="button"
                      disabled={busy || !pendingFile}
                      onClick={() => { if (pendingFile) void uploadFile(pendingFile); }}
                      className={cn(primaryCreateButtonClass, "h-9")}
                    >
                      {busy ? (
                        <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
                      ) : (
                        <Upload className="size-4" aria-hidden="true" />
                      )}
                      {busy ? "Đang tải lên..." : "Tải lên"}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {editingDoc && (
              <div
                className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
                onClick={closeEditModal}
              >
                <div
                  role="dialog"
                  aria-modal="true"
                  aria-labelledby="knowledge-edit-dialog-title"
                  onClick={(event) => event.stopPropagation()}
                  className="flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-outline-variant bg-surface-container-lowest text-on-surface shadow-xl"
                >
                  <div className="flex items-center justify-between gap-4 border-b border-outline-variant px-5 py-4">
                    <div className="min-w-0">
                      <h2 id="knowledge-edit-dialog-title" className="text-base font-semibold text-on-surface text-balance">
                        Cập nhật phạm vi tài liệu
                      </h2>
                      <p className="mt-0.5 truncate text-xs text-on-surface-variant" title={editingDoc.title}>
                        {editingDoc.title}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={closeEditModal}
                      disabled={busy}
                      aria-label="Đóng"
                      className="inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-md text-on-surface-variant transition hover:bg-surface-container focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-50"
                    >
                      <X className="size-4" aria-hidden="true" />
                    </button>
                  </div>

                  <div className="grid gap-4 overflow-y-auto px-5 py-4 md:grid-cols-2">
                    <div className="text-xs font-semibold text-on-surface md:col-span-2">
                      <span>Loại tài liệu</span>
                      <KnowledgeDocumentTypeSelect
                        value={editDocumentType}
                        onChange={setEditDocumentType}
                        groups={[{ options: DOCUMENT_TYPES }]}
                        className="mt-2"
                      />
                    </div>
                    <ScopePicker
                      label="Nghiệp vụ"
                      options={PURPOSES}
                      value={editPurposeScope}
                      onChange={setEditPurposeScope}
                    />
                    <ScopePicker
                      label="Kênh"
                      options={CHANNELS}
                      value={editChannelScope}
                      onChange={setEditChannelScope}
                    />
                    <PageScopePicker
                      pages={facebookPages}
                      pageScope={editPageScope}
                      pageIds={editPageIds}
                      onScopeChange={setEditPageScope}
                      onPageIdsChange={setEditPageIds}
                    />
                  </div>

                  <div className="flex items-center justify-end gap-2 border-t border-outline-variant px-5 py-3">
                    <button
                      type="button"
                      onClick={closeEditModal}
                      disabled={busy}
                      className="inline-flex h-9 cursor-pointer items-center rounded-md border border-outline-variant bg-surface-container-lowest px-3.5 text-xs font-medium text-on-surface transition hover:bg-surface-container-low focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-50"
                    >
                      Hủy
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void saveScopes(editingDoc.id)}
                      className={cn(primaryCreateButtonClass, "h-9")}
                    >
                      {busy ? "Đang lưu..." : "Lưu thay đổi"}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
