import { hasQuotationCapability } from "./api";
import { userMessage } from "./user-message";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type FormEvent, type ReactNode } from "react";
import { ApiError, api, createGeneratedExport, downloadGeneratedFile, getLatestGeneratedFile, formatMoney, type GeneratedExportStatus, type GeneratedFileRef } from "./api";
import { aiProgress } from "./ai-progress";
import { budgetPlanQueue, startBudgetPlanJob, type BudgetPlanResult as PlanResult, type SavedBudgetPlan as SavedPlan } from "./budget-plan-queue";
import MoneyInput from "./MoneyInput";
import QuotationEmptyIllustration from "./QuotationEmptyIllustration";
import { TaskProgress } from "./Feedback";
import type { CatalogItem } from "./types";
import "./budget-planner.css";
import { listCustomerQuoteTemplates, type CustomerQuoteTemplate } from "./customer-quote-templates";

function normalizeProductSearch(value: string) {
  return value.toLocaleLowerCase("vi").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d");
}
const PRESETS = [
  { label: "Lắp PC văn phòng (15 triệu)", desc: "Lắp một bộ PC làm việc văn phòng, có Wi-Fi, RAM 16GB, SSD 500GB; không cần màn hình hoặc phụ kiện.", budget: "15000000" },
  { label: "Lắp PC chơi game (25 triệu)", desc: "Lắp một bộ PC chơi game 1080p, RAM 32GB, SSD 1TB; không cần màn hình hoặc phụ kiện.", budget: "25000000" },
  { label: "Cải tạo phòng ngủ 25m² (60 triệu)", desc: "Cải tạo sửa chữa một phòng ngủ 25m², sơn lại tường, làm trần thạch cao và lát sàn gỗ.", budget: "60000000" },
];

type BudgetIconName = "lightbulb" | "zap" | "package" | "help" | "clipboard" | "check" | "alert" | "close";

function BudgetIcon({ name, size = 16 }: { name: BudgetIconName; size?: number }) {
  let paths: ReactNode = null;
  switch (name) {
    case "lightbulb":
      paths = <><path d="M9 18h6M10 22h4M8.5 14.5a6 6 0 1 1 7 0c-1 .8-1.5 1.5-1.5 2.5h-4c0-1-.5-1.7-1.5-2.5Z" /></>;
      break;
    case "zap":
      paths = <path d="m13 2-3 8h7l-6 12 1.5-9H6l7-11Z" />;
      break;
    case "package":
      paths = <><path d="m12 3 8 4.5v9L12 21l-8-4.5v-9L12 3Z" /><path d="m12 12 8-4.5M12 12 4 7.5M12 12v9M8 5.25l8 4.5" /></>;
      break;
    case "help":
      paths = <><circle cx="12" cy="12" r="9" /><path d="M9.7 9a2.4 2.4 0 1 1 4.1 1.7c-1.1 1-1.8 1.4-1.8 2.8" /><path d="M12 17h.01" /></>;
      break;
    case "clipboard":
      paths = <><rect x="5" y="4" width="14" height="18" rx="2" /><rect x="9" y="2" width="6" height="4" rx="1" /><path d="M8 11h8M8 15h8M8 18h5" /></>;
      break;
    case "check":
      paths = <><circle cx="12" cy="12" r="9" /><path d="m8 12 2.5 2.5L16 9" /></>;
      break;
    case "alert":
      paths = <><path d="m10.3 3.9-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.7-3.1l-8-14a2 2 0 0 0-3.4 0Z" /><path d="M12 9v4M12 17h.01" /></>;
      break;
    case "close":
      paths = <path d="m6 6 12 12M18 6 6 18" />;
      break;
  }

  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths}</svg>;
}

export default function BudgetPlanner({ onAiUsed }: { onAiUsed: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const productPickerDialog = useRef<HTMLDialogElement>(null);
  const [dialogMode, setDialogMode] = useState<"create" | "view" | null>(null);
  const [description, setDescription] = useState("");
  const [budget, setBudget] = useState("");
  const [activeCreateJobId, setActiveCreateJobId] = useState<string | null>(null);
  const activeCreateJobIdRef = useRef<string | null>(null);
  const pendingJobs = useSyncExternalStore(budgetPlanQueue.subscribe, budgetPlanQueue.getSnapshot, budgetPlanQueue.getSnapshot);
  const aiMinimized = useSyncExternalStore(aiProgress.subscribe, aiProgress.isMinimized, aiProgress.isMinimized);
  const busy = Boolean(activeCreateJobId && pendingJobs.some((job) => job.id === activeCreateJobId && job.status === "running"));
  const [exporting, setExporting] = useState(false);
  const [savedExport, setSavedExport] = useState<GeneratedFileRef | null>(null);
  const [exportJob, setExportJob] = useState<GeneratedExportStatus | null>(null);
  const [exportStartedAt, setExportStartedAt] = useState<number | null>(null);
  const [exportTemplates, setExportTemplates] = useState<CustomerQuoteTemplate[]>([]);
  const [exportTemplateId, setExportTemplateId] = useState("none");
  const [templatesLoading, setTemplatesLoading] = useState(false);
  const [templateLoadError, setTemplateLoadError] = useState("");
  const [error, setError] = useState("");
  const [result, setResult] = useState<PlanResult | null>(null);
  const [history, setHistory] = useState<SavedPlan[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [historyError, setHistoryError] = useState("");
  const [catalog, setCatalog] = useState<CatalogItem[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [catalogError, setCatalogError] = useState("");
  const [missingSearchName, setMissingSearchName] = useState<string | null>(null);
  const [missingSearchQuery, setMissingSearchQuery] = useState("");
  const [saving, setSaving] = useState("");
  const [quantities, setQuantities] = useState<Record<string, string>>({});
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [assumptionEdits, setAssumptionEdits] = useState<Record<number, string>>({});
  const [expandedAssumptionIndex, setExpandedAssumptionIndex] = useState<number | null>(null);
  const [missingSelections, setMissingSelections] = useState<Record<string, string>>({});
  const [missingQuantities, setMissingQuantities] = useState<Record<string, string>>({});
  const [newProducts, setNewProducts] = useState<Record<string, { sku: string; name: string; unit: string; price: string }>>({});
  const [updateNotice, setUpdateNotice] = useState("");

  useEffect(() => {
    if (dialogMode !== "view") return;
    let active = true;
    setTemplatesLoading(true);
    setTemplateLoadError("");
    listCustomerQuoteTemplates().then(({ templates }) => {
      if (active) {
        setExportTemplates(templates);
        setExportTemplateId((current) => current === "none" || templates.some((template) => template.id === current) ? current : "none");
      }
    }).catch((cause) => { if (active) setTemplateLoadError(userMessage(cause, "Không tải được danh sách mẫu.")); })
      .finally(() => { if (active) setTemplatesLoading(false); });
    return () => { active = false; };
  }, [dialogMode]);

  useEffect(() => {
    if (!selectedId) { setSavedExport(null); setExportJob(null); return; }
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const { file, job } = await getLatestGeneratedFile(selectedId, "budget");
        if (!active) return;
        setSavedExport(file);
        setExportJob(job);
        if (job?.status === "queued" || job?.status === "running") timer = setTimeout(() => void poll(), 2000);
      } catch {
        if (active) { setSavedExport(null); setExportJob(null); }
      }
    };
    void poll();
    return () => { active = false; clearTimeout(timer); };
  }, [selectedId, result]);

  // Filters & search
  const [search, setSearch] = useState("");
  const [filterType, setFilterType] = useState<"all" | "in_budget" | "over_budget">("all");

  useEffect(() => {
    if (!dialogMode) return;
    const element = dialog.current!;
    const previousFocus = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    element.showModal();
    document.body.style.overflow = "hidden";
    return () => {
      element.close();
      document.body.style.overflow = previousOverflow;
      previousFocus?.focus();
    };
  }, [dialogMode]);

  useEffect(() => {
    const completedPlans = pendingJobs.filter((job): job is typeof job & { plan: SavedPlan } => job.status === "completed" && Boolean(job.plan));
    if (completedPlans.length === 0) return;
    setHistory((plans) => {
      let next = plans;
      let changed = false;
      for (const job of completedPlans) {
        if (!next.some((plan) => plan.id === job.plan.id)) {
          next = [job.plan, ...next];
          changed = true;
        }
      }
      return changed ? next.slice(0, 30) : plans;
    });
  }, [pendingJobs]);

  useEffect(() => {
    if (dialogMode === "create" && busy && aiMinimized) {
      activeCreateJobIdRef.current = null;
      setActiveCreateJobId(null);
      setDialogMode(null);
      window.history.replaceState(null, "", "/bao-gia?sub=ngan-sach");
    }
  }, [dialogMode, busy, aiMinimized]);

  const closeDialog = () => {
    if (busy) {
      aiProgress.minimize();
    }
    activeCreateJobIdRef.current = null;
    setActiveCreateJobId(null);
    setDialogMode(null);
    window.history.replaceState(null, "", "/bao-gia?sub=ngan-sach");
  };

  const openMissingProductSearch = (name: string) => {
    setMissingSearchQuery(name);
    setMissingSearchName(name);
  };

  const closeMissingProductSearch = () => setMissingSearchName(null);

  const chooseMissingCatalogItem = (item: CatalogItem) => {
    if (!missingSearchName) return;
    setMissingSelections((current) => ({ ...current, [missingSearchName]: item._id }));
    closeMissingProductSearch();
  };

  const resetEdits = () => {
    setUpdateNotice("");
    setQuantities({});
    setAnswers({});
    setAssumptionEdits({});
    setExpandedAssumptionIndex(null);
    setMissingSelections({});
    setMissingQuantities({});
    setNewProducts({});
  };

  const openCreate = () => {
    resetEdits();
    activeCreateJobIdRef.current = null;
    setActiveCreateJobId(null);
    setDescription("");
    setBudget("");
    setResult(null);
    setSelectedId(null);
    setError("");
    window.history.replaceState(null, "", "/bao-gia?sub=ngan-sach");
    setDialogMode("create");
  };

  const applyPreset = (preset: typeof PRESETS[0]) => {
    setDescription(preset.desc);
    setBudget(preset.budget);
  };

  useEffect(() => {
    let live = true;
    api<{ plans: SavedPlan[] }>("/api/budget-plans")
      .then(({ plans }) => {
        if (!live) return;
        setHistory(plans);
        const requestedId = new URLSearchParams(window.location.search).get("plan");
        const selected = plans.find((plan) => plan.id === requestedId);
        if (selected) {
          setSelectedId(selected.id);
          setResult(selected.result);
          setDescription(selected.input.description);
          setBudget(String(selected.input.budget));
          setDialogMode("view");
        }
      })
      .catch((cause) => {
        if (live) setHistoryError(userMessage(cause, "Không tải được lịch sử phương án."));
      });
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    if (dialogMode !== "view" || !hasQuotationCapability("quotation-price-book:read")) return;
    let live = true;
    setCatalogLoading(true);
    setCatalogError("");
    api<{ items: CatalogItem[] }>("/api/catalog")
      .then(({ items }) => { if (live) setCatalog(items.filter((item) => item.active)); })
      .catch((cause) => { if (live) { setCatalog([]); setCatalogError(userMessage(cause, "Không tải được bảng giá.")); } })
      .finally(() => { if (live) setCatalogLoading(false); });
    return () => { live = false; };
  }, [dialogMode]);

  useEffect(() => {
    if (missingSearchName === null) return;
    const element = productPickerDialog.current;
    if (!element) return;
    const previousFocus = document.activeElement as HTMLElement | null;
    element.showModal();
    return () => {
      element.close();
      previousFocus?.focus();
    };
  }, [missingSearchName]);

  const openSaved = (plan: SavedPlan) => {
    resetEdits();
    window.history.replaceState(null, "", `/bao-gia?sub=ngan-sach&plan=${plan.id}`);
    setSelectedId(plan.id);
    setResult(plan.result);
    setError("");
    setDescription(plan.input.description);
    setBudget(String(plan.input.budget));
    setDialogMode("view");
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    setResult(null);
    const { jobId, promise } = startBudgetPlanJob({
      description: description.trim(),
      budget: Number(budget),
      onAiUsed,
    });
    activeCreateJobIdRef.current = jobId;
    setActiveCreateJobId(jobId);

    const outcome = await promise;
    if (activeCreateJobIdRef.current !== jobId) return;

    activeCreateJobIdRef.current = null;
    setActiveCreateJobId(null);

    if (outcome.status === "completed") {
      const saved = outcome.plan;
      setResult(saved.result);
      resetEdits();
      setSelectedId(saved.id);
      window.history.replaceState(null, "", `/bao-gia?sub=ngan-sach&plan=${saved.id}`);
      setHistory((plans) => [saved, ...plans.filter((plan) => plan.id !== saved.id)].slice(0, 30));
      budgetPlanQueue.dismiss(jobId);
      setDialogMode("view");
    } else if (outcome.status === "failed") {
      setError(outcome.error);
    }
  };

  const retryPendingJob = (jobId: string, jobDescription: string, jobBudget: number) => {
    budgetPlanQueue.dismiss(jobId);
    aiProgress.minimize();
    void startBudgetPlanJob({
      description: jobDescription,
      budget: jobBudget,
      onAiUsed,
    });
  };

  const exportPlan = async () => {
    if (!selectedId || exporting) return;
    setExportStartedAt(Date.now());
    setExportJob(null);
    setExporting(true);
    setError("");
    try {
      const file = await createGeneratedExport(`/api/budget-plans/${selectedId}/export?background=1&templateId=${encodeURIComponent(exportTemplateId)}`);
      setSavedExport(file);
      setExportJob(null);
      setUpdateNotice(`Đã tạo và lưu ${file.filename}.`);
    } catch (cause) {
      setError(userMessage(cause, "Không xuất được file phương án."));
    } finally {
      setExporting(false);
      setExportStartedAt(null);
    }
  };

  const saveEdit = async (key: string, change: Record<string, unknown>) => {
    if (!selectedId || saving) return;
    setSaving(key);
    setError("");
    setUpdateNotice("");
    try {
      const saved = await api<SavedPlan>(`/api/budget-plans/${selectedId}`, { method: "PATCH", body: JSON.stringify(change) });
      if (change.action === "answer" || change.action === "answers" || change.action === "recalculate") onAiUsed();
      setResult(saved.result);
      setHistory((plans) => plans.map((plan) => plan.id === saved.id ? saved : plan));
      if (change.action === "answer" || change.action === "answers" || change.action === "recalculate") setUpdateNotice(saved.result.difference === null
        ? "Đã tính lại phương án. Hãy xử lý các mục còn thiếu để chốt chênh lệch ngân sách."
        : "Đã cập nhật sản phẩm, số lượng và chênh lệch ngân sách.");
      if (change.action === "answer" || change.action === "answers" || change.action === "recalculate") setAnswers({});
      if (change.action === "missing" && change.newProduct) {
        api<{ items: CatalogItem[] }>("/api/catalog")
          .then(({ items }) => setCatalog(items.filter((item) => item.active)))
          .catch(() => {});
      }
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 429) onAiUsed();
      setError(userMessage(cause, "Không lưu được thay đổi."));
    } finally {
      setSaving("");
    }
  };

  // KPI Calculations
  const stats = useMemo(() => {
    const total = history.length;
    const inBudget = history.filter((p) => p.result.difference !== null && p.result.difference >= 0).length;
    const overBudget = history.filter((p) => p.result.difference !== null && p.result.difference < 0).length;
    const totalBudget = history.reduce((sum, p) => sum + (p.input.budget || 0), 0);
    return { total, inBudget, overBudget, totalBudget };
  }, [history]);

  // Filtered plans
  const filteredPlans = useMemo(() => {
    return history.filter((plan) => {
      const isOver = plan.result.difference !== null && plan.result.difference < 0;
      if (filterType === "in_budget" && (plan.result.difference === null || isOver)) return false;
      if (filterType === "over_budget" && !isOver) return false;

      if (!search.trim()) return true;
      const term = search.toLowerCase();
      const matchScope = (plan.result.scope || "").toLowerCase().includes(term);
      const matchDesc = (plan.input.description || "").toLowerCase().includes(term);
      const matchId = plan.id.toLowerCase().includes(term);
      const matchBudget = String(plan.input.budget).includes(term);
      return matchScope || matchDesc || matchId || matchBudget;
    });
  }, [history, filterType, search]);

  const allQuestionsAnswered = Boolean(result?.questions.length && result.questions.every((question) => Boolean(answers[question]?.trim())));
  const canRecalculate = Boolean(result && (!result.questions.length || allQuestionsAnswered));
  const missingSearchResults = useMemo(() => {
    if (!missingSearchName) return [];
    const terms = normalizeProductSearch(missingSearchQuery.trim()).split(/\s+/).filter(Boolean);
    return catalog.map((item) => {
      const searchable = normalizeProductSearch(`${item.sku} ${item.name} ${item.description ?? ""}`);
      const matches = terms.filter((term) => searchable.includes(term)).length;
      return { item, matches };
    }).filter(({ matches }) => !terms.length || matches > 0)
      .sort((left, right) => right.matches - left.matches)
      .slice(0, 100)
      .map(({ item }) => item);
  }, [catalog, missingSearchName, missingSearchQuery]);

  const recalculatePlan = () => {
    if (!result || !canRecalculate) return;
    if (result.questions.length) {
      const completeAnswers = Object.fromEntries(result.questions.map((question) => [question, answers[question].trim()]));
      void saveEdit("answers", { action: "answers", answers: completeAnswers });
      return;
    }
    void saveEdit("recalculate", { action: "recalculate" });
  };

  return (
    <div className="budget-page">
      {/* KPI Metrics Grid */}
      <section className="bp-kpi-grid">
        <div className="bp-kpi-card">
          <div className="bp-kpi-top">
            <span className="bp-kpi-label">Tổng phương án</span>
            <div className="bp-kpi-icon tone-blue">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                <polyline points="14 2 14 8 20 8" />
              </svg>
            </div>
          </div>
          <div className="bp-kpi-body">
            <span className="bp-kpi-value">{stats.total}</span>
            <span className="bp-kpi-sub">Tổng ngân sách: {formatMoney(stats.totalBudget, "VND")}</span>
          </div>
        </div>

        <div className="bp-kpi-card">
          <div className="bp-kpi-top">
            <span className="bp-kpi-label">Trong ngân sách</span>
            <div className="bp-kpi-icon tone-green">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
                <polyline points="22 4 12 14.01 9 11.01" />
              </svg>
            </div>
          </div>
          <div className="bp-kpi-body">
            <span className="bp-kpi-value" style={{ color: "#16a34a" }}>{stats.inBudget}</span>
            <span className="bp-kpi-sub">Phương án tối ưu, chi phí hợp lý</span>
          </div>
        </div>

        <div className="bp-kpi-card">
          <div className="bp-kpi-top">
            <span className="bp-kpi-label">Vượt ngân sách</span>
            <div className="bp-kpi-icon tone-amber">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <circle cx="12" cy="12" r="10" />
                <line x1="12" y1="8" x2="12" y2="12" />
                <line x1="12" y1="16" x2="12.01" y2="16" />
              </svg>
            </div>
          </div>
          <div className="bp-kpi-body">
            <span className="bp-kpi-value" style={{ color: "#d97706" }}>{stats.overBudget}</span>
            <span className="bp-kpi-sub">Cần điều chỉnh khối lượng hoặc quy mô</span>
          </div>
        </div>

      </section>

      {/* Pending / Waiting List for Background AI Budget Jobs */}
      {pendingJobs.length > 0 && (
        <section className="bp-queue-card" aria-label="Danh sách chờ xử lý">
          <div className="bp-queue-header">
            <div className="bp-queue-title-group">
              <h2 className="bp-queue-title">Danh sách chờ xử lý</h2>
              <span className="bp-queue-count">{pendingJobs.length}</span>
            </div>
            {pendingJobs.some((job) => job.status !== "running") && (
              <button
                type="button"
                className="bp-queue-clear-btn"
                onClick={budgetPlanQueue.clearFinished}
              >
                Xóa mục đã xong
              </button>
            )}
          </div>

          <ul className="bp-queue-list">
            {pendingJobs.map((job) => (
              <li key={job.id} className={`bp-queue-item is-${job.status}`}>
                <div className="bp-queue-item-main">
                  <span className={`bp-queue-status-icon is-${job.status}`} aria-hidden="true">
                    {job.status === "running" ? (
                      <span className="spinner" />
                    ) : job.status === "completed" ? (
                      <BudgetIcon name="check" size={16} />
                    ) : (
                      <BudgetIcon name="alert" size={16} />
                    )}
                  </span>
                  <div className="bp-queue-item-copy">
                    <p className="bp-queue-item-desc">{job.description}</p>
                    <div className="bp-queue-item-meta">
                      <span>Ngân sách: <strong>{formatMoney(job.budget, "VND")}</strong></span>
                      <span aria-hidden="true">·</span>
                      <span role={job.status === "failed" ? "alert" : "status"}>
                        {job.status === "running"
                          ? "AI đang lập phương án trong nền…"
                          : job.status === "completed"
                            ? "Đã hoàn tất phương án"
                            : job.error || "Không thể tạo phương án"}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="bp-queue-item-actions">
                  {job.status === "running" && (
                    <span className="bp-queue-badge is-running">Đang xử lý</span>
                  )}
                  {job.status === "completed" && job.plan && (
                    <>
                      <button
                        type="button"
                        className="button button-primary bp-queue-action-btn"
                        onClick={() => {
                          const plan = job.plan!;
                          budgetPlanQueue.dismiss(job.id);
                          openSaved(plan);
                        }}
                      >
                        Xem phương án
                      </button>
                      <button
                        type="button"
                        className="bp-queue-dismiss-btn"
                        aria-label="Ẩn khỏi danh sách chờ"
                        title="Ẩn khỏi danh sách chờ"
                        onClick={() => budgetPlanQueue.dismiss(job.id)}
                      >
                        <BudgetIcon name="close" size={14} />
                      </button>
                    </>
                  )}
                  {job.status === "failed" && (
                    <>
                      <button
                        type="button"
                        className="button button-secondary bp-queue-action-btn"
                        disabled={!hasQuotationCapability("quotation:manage") || !hasQuotationCapability("quotation-ai:manage")}
                        onClick={() => retryPendingJob(job.id, job.description, job.budget)}
                      >
                        Thử lại
                      </button>
                      <button
                        type="button"
                        className="bp-queue-dismiss-btn"
                        aria-label="Xóa khỏi danh sách chờ"
                        title="Xóa khỏi danh sách chờ"
                        onClick={() => budgetPlanQueue.dismiss(job.id)}
                      >
                        <BudgetIcon name="close" size={14} />
                      </button>
                    </>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Main Content: Plans History */}
      <section className="bp-content-card">
        {/* Toolbar */}
        <div className="bp-toolbar">
          <div className="bp-search-box">
            <svg className="bp-search-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <circle cx="11" cy="11" r="8" />
              <line x1="21" y1="21" x2="16.65" y2="16.65" />
            </svg>
            <input
              type="text"
              className="bp-search-input"
              placeholder="Tìm theo mô tả dự án, mã phương án, mức ngân sách..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <div className="bp-filter-pills">
            <button
              type="button"
              className={`bp-filter-btn ${filterType === "all" ? "active" : ""}`}
              style={filterType === "all" ? undefined : { color: "var(--color-on-surface-variant)", backgroundColor: "var(--color-surface-container-lowest)" }}
              onClick={() => setFilterType("all")}
            >
              Tất cả <span className="bp-filter-count">{history.length}</span>
            </button>
            <button
              type="button"
              className={`bp-filter-btn ${filterType === "in_budget" ? "active" : ""}`}
              style={filterType === "in_budget" ? undefined : { color: "var(--color-on-surface-variant)", backgroundColor: "var(--color-surface-container-lowest)" }}
              onClick={() => setFilterType("in_budget")}
            >
              Trong ngân sách <span className="bp-filter-count">{stats.inBudget}</span>
            </button>
            <button
              type="button"
              className={`bp-filter-btn ${filterType === "over_budget" ? "active" : ""}`}
              style={filterType === "over_budget" ? undefined : { color: "var(--color-on-surface-variant)", backgroundColor: "var(--color-surface-container-lowest)" }}
              onClick={() => setFilterType("over_budget")}
            >
              Vượt ngân sách <span className="bp-filter-count">{stats.overBudget}</span>
            </button>
          </div>

          <button type="button" className="bp-create-btn" onClick={openCreate} disabled={!hasQuotationCapability("quotation:manage")}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <line x1="12" y1="5" x2="12" y2="19" />
              <line x1="5" y1="12" x2="19" y2="12" />
            </svg>
            <span>Tạo tư vấn ngân sách mới</span>
          </button>
        </div>

        {/* History Error if any */}
        {historyError && (
          <div style={{ margin: 20, padding: 14, background: "#fef2f2", color: "#b91c1c", borderRadius: 8 }}>
            {historyError}
          </div>
        )}

        {/* Plans Grid */}
        {filteredPlans.length === 0 ? (
          <div className="bp-empty-state">
            <QuotationEmptyIllustration kind={history.length === 0 ? "budget" : "search"} />
            <h3>{history.length === 0 ? "Chưa có phương án tư vấn nào" : "Không tìm thấy phương án phù hợp"}</h3>
            <p>
              {history.length === 0
                ? "Bắt đầu với AI Trợ lý để lập phương án danh mục sản phẩm và dự toán tối ưu theo ngân sách."
                : "Thử tìm kiếm với từ khóa khác hoặc chuyển sang chế độ xem tất cả phương án."}
            </p>
            {history.length === 0 && (
              <button type="button" className="bp-create-btn" onClick={openCreate} style={{ marginTop: 8 }} disabled={!hasQuotationCapability("quotation:manage")}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
                  <path d="M12 5v14M5 12h14" />
                </svg>
                <span>Tạo phương án tư vấn đầu tiên</span>
              </button>
            )}
          </div>
        ) : (
          <div className="bp-plans-grid">
            {filteredPlans.map((plan) => {
              const diff = plan.result.difference;
              const isOver = diff !== null && diff < 0;
              const calculatedTotal = plan.result.total ?? plan.result.knownTotal ?? 0;
              const budgetRatio = plan.input.budget > 0 ? (calculatedTotal / plan.input.budget) * 100 : 0;
              const safeProgress = Math.min(Math.round(budgetRatio), 100);

              return (
                <div
                  key={plan.id}
                  className="bp-plan-card"
                  onClick={() => openSaved(plan)}
                >
                  <div className="bp-plan-card-top">
                    <span className="bp-plan-id-badge">
                      #{plan.id.slice(-6).toUpperCase()}
                    </span>
                    <span className="bp-plan-date">
                      {new Date(plan.createdAt).toLocaleDateString("vi-VN", {
                        day: "2-digit",
                        month: "2-digit",
                        year: "numeric",
                      })}
                    </span>
                  </div>

                  <h3 className="bp-plan-scope">
                    {plan.result.scope || plan.input.description}
                  </h3>

                  <div className="bp-plan-tags">
                    <span className="bp-plan-tag">
                      <BudgetIcon name="package" size={14} /> {plan.result.lines.length} sản phẩm
                    </span>
                  </div>

                  <div className="bp-plan-financials">
                    <div className="bp-plan-fin-row">
                      <span>Ngân sách dự kiến:</span>
                      <strong>{formatMoney(plan.input.budget, "VND")}</strong>
                    </div>

                    <div className="bp-plan-fin-row">
                      <span>Tạm tính đề xuất:</span>
                      <strong style={{ color: isOver ? "#dc2626" : "#0f172a" }}>
                        {formatMoney(calculatedTotal, plan.result.currency || "VND")}
                      </strong>
                    </div>

                    <div className="bp-plan-progress-track">
                      <div
                        className={`bp-plan-progress-bar ${isOver ? "over" : "ok"}`}
                        style={{ width: `${safeProgress}%` }}
                      />
                    </div>
                  </div>

                  <div className="bp-plan-card-footer">
                    <span className={`bp-plan-diff-badge ${diff === null ? "pending" : isOver ? "over-budget" : "in-budget"}`}>
                      {diff === null
                        ? "Cần hoàn thiện"
                        : isOver
                          ? <><BudgetIcon name="alert" size={13} /> Vượt {formatMoney(-diff, "VND")}</>
                          : <><BudgetIcon name="check" size={13} /> Còn {formatMoney(diff, "VND")}</>}
                    </span>

                    <span className="bp-view-link">
                      <span>Xem và xuất file theo mẫu</span>
                      <span aria-hidden="true">→</span>
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Dialog Modal: Create or View */}
      {dialogMode && (
        <dialog
          ref={dialog}
          className="budget-dialog"
          aria-labelledby="budget-dialog-title"
          onCancel={(event) => {
            event.preventDefault();
            closeDialog();
          }}
        >
          {/* Dialog Header */}
          <header className="bp-dialog-header">
            <div className="bp-dialog-title-group">
              <div className="bp-dialog-icon">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                  <path d="m12 3 1.7 5.3L19 10l-5.3 1.7L12 17l-1.7-5.3L5 10l5.3-1.7L12 3Z" />
                </svg>
              </div>
              <div>
                <h2 id="budget-dialog-title">
                  {dialogMode === "create" ? "Tạo Phương Án Tư Vấn Theo Ngân Sách" : "Chi Tiết Phương Án Đề Xuất"}
                </h2>
              </div>
            </div>

            <button
              type="button"
              className="bp-dialog-close"
              aria-label={busy ? "Thu nhỏ và chạy nền" : "Đóng popup tư vấn"}
              title={busy ? "Thu nhỏ và chạy nền" : "Đóng"}
              onClick={closeDialog}
            >
              <BudgetIcon name="close" size={18} />
            </button>
          </header>

          {/* Dialog Body */}
          <div className="bp-dialog-body">
            {error && (
              <div style={{ padding: 12, background: "#fef2f2", color: "#b91c1c", border: "1px solid #fecaca", borderRadius: 8, fontSize: 13 }}>
                {error}
              </div>
            )}
            {updateNotice && dialogMode === "view" && <div className="bp-update-notice" role="status">{updateNotice}</div>}

            {/* CREATE MODE */}
            {dialogMode === "create" && (
              <form className="bp-create-form" aria-busy={busy} onSubmit={(event) => void submit(event)}>
                {/* Presets */}
                <div className="bp-presets-row">
                  <span className="bp-presets-label"><BudgetIcon name="lightbulb" size={15} /> Chọn nhanh kịch bản gợi ý mẫu:</span>
                  <div className="bp-presets-chips">
                    {PRESETS.map((preset, idx) => (
                      <button
                        type="button"
                        key={idx}
                        className="bp-preset-chip"
                        disabled={busy}
                        onClick={() => applyPreset(preset)}
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Description */}
                <div className="bp-form-group">
                  <label htmlFor="budget-description">
                    <span>1. Mô tả nhu cầu *</span>
                  </label>
                  <div className="bp-input-wrap">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ top: 14 }}>
                      <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
                      <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
                    </svg>
                    <textarea
                      id="budget-description"
                      required
                      maxLength={3000}
                      rows={4}
                      value={description}
                      disabled={busy}
                      onChange={(event) => setDescription(event.target.value)}
                      placeholder="Ví dụ: Lắp một bộ PC chơi game 1080p với RAM 32GB và SSD 1TB; hoặc cải tạo phòng ngủ 25m²."
                    />
                  </div>
                </div>

                {/* Parameters Grid */}
                <div className="bp-fields-grid">
                  <div className="bp-form-group">
                    <label htmlFor="budget-amount">
                      <span>2. Ngân sách dự kiến (VND) *</span>
                    </label>
                    <div className="bp-input-wrap">
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <line x1="12" y1="1" x2="12" y2="23" />
                        <path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" />
                      </svg>
                      <MoneyInput
                        id="budget-amount"
                        required
                        value={budget}
                        disabled={busy}
                        onChange={setBudget}
                        placeholder="Ví dụ: 100.000.000"
                      />
                    </div>
                  </div>

                </div>

                {busy && <TaskProgress label="AI đang tạo phương án tư vấn" detail="Đang đối chiếu nhu cầu với bảng giá và cân đối sản phẩm theo ngân sách…" />}

                <div className="bp-ai-hint-box">
                  <span className="bp-ai-hint-icon"><BudgetIcon name="lightbulb" size={19} /></span>
                  <div>
                    Hệ thống sẽ so khớp yêu cầu với bảng giá hiện có của doanh nghiệp, tính toán định mức khối lượng ước tính và cân đối các hạng mục để đạt mức chi phí tối ưu nhất so với ngân sách bạn đã đặt ra.
                  </div>
                </div>

                <div className="bp-dialog-footer" style={{ padding: "16px 0 0", background: "transparent" }}>
                  {busy && (
                    <button
                      type="button"
                      className="button button-secondary"
                      onClick={closeDialog}
                    >
                      Thoát &amp; đưa vào danh sách chờ
                    </button>
                  )}
                  <button
                    className="button button-primary"
                    type="submit"
                    title="Phân tích ngân sách bằng AI"
                    disabled={!hasQuotationCapability("quotation:manage") || !hasQuotationCapability("quotation-ai:manage") || (busy ||
                      !description.trim() ||
                      !Number.isFinite(Number(budget)) ||
                      Number(budget) <= 0 ||
                      Number(budget) > 1e12)}
                  >
                    {busy ? <span className="spinner" /> : <BudgetIcon name="zap" size={16} />}
                    <span>{busy ? "AI đang lập phương án…" : "Phân tích & Đề xuất phương án"}</span>
                  </button>
                </div>
              </form>
            )}

            {/* VIEW MODE */}
            {dialogMode === "view" && result && (
              <div className="bp-result-container" aria-live="polite">
                {/* Header Card */}
                <div className="bp-result-header-card">
                  <div className="bp-result-header-top">
                    <div>
                      <h3 className="bp-result-scope">{result.scope}</h3>
                      {selectedId && (
                        <span style={{ fontSize: 12, color: "#64748b", fontFamily: "ui-monospace, monospace" }}>
                          Mã phương án: #{selectedId.slice(-8).toUpperCase()}
                        </span>
                      )}
                    </div>

                    <div className="bp-result-header-actions">
                      <span
                        className={`bp-plan-diff-badge ${result.difference === null ? "pending" : result.difference < 0 ? "over-budget" : "in-budget"}`}
                        style={{ fontSize: 12, padding: "5px 12px" }}
                      >
                        {result.difference === null
                          ? "Cần hoàn thiện"
                          : result.difference < 0
                            ? <><BudgetIcon name="alert" size={13} /> Vượt ngân sách {formatMoney(-result.difference, "VND")}</>
                            : <><BudgetIcon name="check" size={13} /> Trong ngân sách (Dư {formatMoney(result.difference, "VND")})</>}
                      </span>

                      <button
                        type="button"
                        className="button button-primary button-compact"
                        title="Tính lại phương án bằng AI"
                        aria-describedby={result.questions.length ? "budget-recalculate-hint" : undefined}
                        disabled={!hasQuotationCapability("quotation:manage") || !hasQuotationCapability("quotation-ai:manage") || (!selectedId || Boolean(saving) || exporting || !canRecalculate)}
                        onClick={recalculatePlan}
                      >
                        {saving === "recalculate" || saving === "answers" ? "Đang tính lại…" : "Tính lại phương án"}
                      </button>

                      <button
                        type="button"
                        className="button button-soft button-compact"
                        onClick={openCreate} disabled={!hasQuotationCapability("quotation:manage")}
                      >
                        + Tạo phương án khác
                      </button>
                    </div>
                  </div>

                </div>

                <section className="bp-export-panel" aria-label="Xuất phương án theo mẫu">
                  <div className="bp-export-panel-heading">
                    <strong>Tạo file phương án</strong>
                    <span>Dùng mẫu Word, Excel hoặc PDF của bạn; file xuất giữ định dạng của mẫu đã chọn.</span>
                  </div>
                  <div className="bp-export-panel-controls">
                    <label className="bp-export-template">Mẫu tài liệu<select aria-label="Mẫu xuất phương án" value={exportTemplateId} disabled={templatesLoading || exporting} onChange={(event) => setExportTemplateId(event.target.value)}><option value="none">Mẫu mặc định (Excel)</option>{exportTemplates.map((template) => <option key={template.id} value={template.id}>{template.name} ({template.extension === "docx" ? "Word" : template.extension === "xlsx" ? "Excel" : "PDF"})</option>)}</select></label>
                    <button type="button" className="button button-soft button-compact" disabled={!hasQuotationCapability("quotation-ai:manage") || !selectedId || exporting || templatesLoading || Boolean(saving)} onClick={() => void exportPlan()}>
                      {exporting ? "Đang tạo file…" : "Tạo file mới bằng AI"}
                    </button>
                    <button type="button" className="button button-primary button-compact" disabled={exporting || !savedExport} onClick={() => void (savedExport && downloadGeneratedFile(savedExport.id).catch((cause) => setError(userMessage(cause, "Không tải được file đã lưu."))))}>
                      {savedExport ? `Tải file đã lưu (${savedExport.filename})` : "Chưa có file đã lưu"}
                    </button>
                  </div>
                  {templateLoadError && <p role="alert">{templateLoadError}</p>}
                  {savedExport && <p className="bp-export-status">File lưu gần nhất: {savedExport.filename}</p>}
                  {(exporting || exportJob?.status === "queued" || exportJob?.status === "running") && <TaskProgress
                    label="Đang tạo file phương án"
                    estimated
                    status={exporting ? "running" : exportJob!.status}
                    startedAt={exporting ? exportStartedAt ?? undefined : exportJob?.startedAt ?? exportJob?.createdAt}
                  />}
                </section>

                {/* Financial KPI Strip */}
                <div className="bp-result-kpi-grid">
                  <div className="bp-result-kpi-box">
                    <span className="bp-result-kpi-label">Ngân sách dự kiến</span>
                    <span className="bp-result-kpi-value">
                      {formatMoney(result.budget, "VND")}
                    </span>
                  </div>

                  <div className="bp-result-kpi-box highlight">
                    <span className="bp-result-kpi-label">Tạm tính đề xuất</span>
                    <span className="bp-result-kpi-value">
                      {result.total !== null
                        ? formatMoney(result.total, result.currency)
                        : result.knownTotal !== null
                          ? formatMoney(result.knownTotal, result.currency)
                          : "Chưa tính được"}
                    </span>
                  </div>

                  <div className="bp-result-kpi-box">
                    <span className="bp-result-kpi-label">Chênh lệch ngân sách</span>
                    <span
                      className="bp-result-kpi-value"
                      style={{
                        color:
                          result.difference !== null && result.difference < 0
                            ? "#dc2626"
                            : "#16a34a",
                      }}
                    >
                      {result.difference === null
                        ? "—"
                        : result.difference < 0
                          ? `Vượt ${formatMoney(-result.difference, "VND")}`
                          : `Còn ${formatMoney(result.difference, "VND")}`}
                    </span>
                  </div>

                  <div className="bp-result-kpi-box">
                    <span className="bp-result-kpi-label">Hạng mục đề xuất</span>
                    <span className="bp-result-kpi-value">
                      {result.lines.length} dòng
                    </span>
                  </div>
                </div>

                {/* Visual Budget Progress Bar */}
                {result.budget > 0 && (
                  <div className="bp-budget-bar-card">
                    <div className="bp-budget-bar-labels">
                      <span style={{ fontWeight: 700, color: "#1e293b" }}>
                        Mức sử dụng ngân sách của hạng mục đã chọn:
                      </span>
                      <span style={{ fontWeight: 800, color: result.difference !== null && result.difference < 0 ? "#dc2626" : "#0284c7" }}>
                        {result.total !== null
                          ? `${result.provisional || result.missingProducts.length || result.questions.length ? "~" : ""}${Math.round((result.total / result.budget) * 100)}%${result.provisional || result.missingProducts.length || result.questions.length ? " (tạm tính)" : ""}`
                          : result.knownTotal !== null
                            ? `~${Math.round((result.knownTotal / result.budget) * 100)}% (tạm tính)`
                            : "0%"}
                      </span>
                    </div>

                    <div className="bp-budget-meter">
                      <div
                        className={`bp-budget-meter-fill ${result.difference !== null && result.difference < 0
                          ? "over-budget"
                          : "in-budget"
                          }`}
                        style={{
                          width: `${Math.min(
                            100,
                            Math.round(
                              ((result.total ?? result.knownTotal ?? 0) / result.budget) * 100
                            )
                          )}%`,
                        }}
                      />
                    </div>
                  </div>
                )}

                {/* Table of Recommended Products */}
                <div className="bp-table-card">
                  <div className="bp-table-header">
                    <h3>Danh mục sản phẩm & dịch vụ do AI đề xuất</h3>
                    <span style={{ fontSize: 12, color: "#64748b" }}>
                      {result.lines.length} hạng mục phù hợp trong bảng giá
                    </span>
                  </div>

                  {result.lines.length === 0 ? (
                    <div style={{ padding: 30, textAlign: "center", color: "#94a3b8" }}>
                      Chưa tìm được sản phẩm đủ phù hợp trong bảng giá hiện có.
                    </div>
                  ) : (
                    <div style={{ overflowX: "auto" }}>
                      <table className="bp-table">
                        <thead>
                          <tr>
                            <th style={{ width: 44, textAlign: "center" }}>STT</th>
                            <th>Sản phẩm / Dịch vụ</th>
                            <th>ĐVT</th>
                            <th style={{ textAlign: "right" }}>Đơn giá</th>
                            <th style={{ textAlign: "center" }}>Số lượng</th>
                            <th style={{ textAlign: "right" }}>Thành tiền</th>
                          </tr>
                        </thead>
                        <tbody>
                          {result.lines.map((line, idx) => (
                            <tr key={line.catalogItemId}>
                              <td style={{ textAlign: "center", color: "#94a3b8", fontWeight: 700 }}>
                                {idx + 1}
                              </td>

                              <td>
                                <div className="bp-item-cell">
                                  <strong>{line.name}</strong>
                                  <small>
                                    Mã: {line.sku} · Lý do: {line.reason}
                                  </small>
                                </div>
                              </td>

                              <td>{line.unit}</td>

                              <td style={{ textAlign: "right", fontVariantNumeric: "tabular-nums" }}>
                                {formatMoney(line.unitPrice, line.currency)}
                              </td>

                              <td style={{ textAlign: "center" }}>
                                <div className="bp-inline-edit">
                                  <input
                                    type="number" min="0.01" max="1000000" step="any"
                                    aria-label={`Số lượng ${line.name}`}
                                    placeholder="Số lượng"
                                    value={quantities[line.catalogItemId] ?? line.quantity ?? ""}
                                    onChange={(event) => setQuantities((current) => ({ ...current, [line.catalogItemId]: event.target.value }))}
                                  />
                                  <button type="button" className="button button-soft button-compact"
                                    disabled={!hasQuotationCapability("quotation:manage") || (Boolean(saving) || !Number.isFinite(Number(quantities[line.catalogItemId] ?? line.quantity)) || Number(quantities[line.catalogItemId] ?? line.quantity) <= 0)}
                                    onClick={() => void saveEdit(`quantity-${line.catalogItemId}`, { action: "quantity", catalogItemId: line.catalogItemId, quantity: Number(quantities[line.catalogItemId] ?? line.quantity) })}>
                                    Lưu
                                  </button>
                                </div>
                              </td>

                              <td style={{ textAlign: "right", fontVariantNumeric: "tabular-nums", fontWeight: 700 }}>
                                {line.lineTotal === null
                                  ? "—"
                                  : formatMoney(line.lineTotal, line.currency)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                {/* Followup Grid: Questions, Missing, Assumptions */}
                <div className="bp-followup-grid">
                  {(result.questions.length > 0 || (result.clarifications?.length ?? 0) > 0) && (
                    <div className="bp-followup-card questions">
                      <h4>
                        <BudgetIcon name="help" size={16} /> Thông tin cần làm rõ thêm:
                      </h4>
                      {result.questions.length > 0 && <p id="budget-recalculate-hint" className="bp-questions-hint">Trả lời đầy đủ tất cả câu hỏi để tính lại phương án.</p>}
                      {result.questions.map((question) => (
                        <div className="bp-followup-item" key={question}>
                          <strong>{question}</strong>
                          <textarea rows={2} maxLength={500} placeholder="Nhập câu trả lời"
                            aria-label={`Câu trả lời: ${question}`}
                            aria-describedby="budget-recalculate-hint"
                            aria-required="true"
                            value={answers[question] ?? ""}
                            onChange={(event) => setAnswers((current) => ({ ...current, [question]: event.target.value }))} />
                        </div>
                      ))}
                      {result.questions.length > 0 && <button type="button" className="button button-soft button-compact bp-answers-submit"
                        aria-describedby="budget-recalculate-hint"
                        disabled={!hasQuotationCapability("quotation:manage") || !hasQuotationCapability("quotation-ai:manage") || Boolean(saving) || !allQuestionsAnswered}
                        onClick={recalculatePlan}>{saving === "answers" ? "Đang tính lại…" : "Lưu đầy đủ câu trả lời và tính lại"}</button>}
                      {result.clarifications?.map((entry) => (
                        <div className="bp-followup-item" key={entry.question}>
                          <strong><BudgetIcon name="check" size={14} /> {entry.question}</strong><span>{entry.answer}</span>
                        </div>
                      ))}
                    </div>
                  )}

                  {result.missingProducts.length > 0 && (
                    <div className="bp-followup-card missing">
                      <h4>
                        <BudgetIcon name="package" size={16} /> Chưa có trong bảng giá:
                      </h4>
                      {result.missingProducts.map((name) => {
                        const selection = missingSelections[name] ?? "";
                        const product = newProducts[name] ?? { sku: "", name, unit: "", price: "" };
                        const selectedCatalogItem = catalog.find((item) => item._id === selection);
                        const quantity = missingQuantities[name]?.trim() ? Number(missingQuantities[name]) : null;
                        const validQuantity = quantity === null || (Number.isFinite(quantity) && quantity > 0);
                        return <div className="bp-followup-item" key={name}>
                          <strong>{name}</strong>
                          <div className="bp-missing-product-actions">
                            <button type="button" className="bp-product-search-trigger" aria-haspopup="dialog"
                              aria-label={`${selectedCatalogItem ? "Đổi" : "Tìm"} sản phẩm thay thế cho ${name}`}
                              disabled={!hasQuotationCapability("quotation-price-book:read") || catalogLoading}
                              onClick={() => openMissingProductSearch(name)}>
                              {catalogLoading ? "Đang tải bảng giá…" : selectedCatalogItem
                                ? `${selectedCatalogItem.sku} · ${selectedCatalogItem.name} · ${formatMoney(selectedCatalogItem.price, selectedCatalogItem.currency)}`
                                : "Tìm sản phẩm trong bảng giá"}
                            </button>
                            {hasQuotationCapability("quotation-price-book:manage") && <button type="button" className="bp-product-create-trigger"
                              onClick={() => setMissingSelections((current) => ({ ...current, [name]: "__new__" }))}>+ Thêm sản phẩm mới</button>}
                          </div>
                          {catalogError && <p className="bp-catalog-error" role="alert">{catalogError}</p>}
                          {selection === "__new__" && <div className="bp-new-product-fields">
                            <input aria-label="Mã SKU mới" placeholder="Mã SKU" maxLength={80} value={product.sku} onChange={(event) => setNewProducts((current) => ({ ...current, [name]: { ...product, sku: event.target.value } }))} />
                            <input aria-label="Tên sản phẩm mới" placeholder="Tên sản phẩm" maxLength={250} value={product.name} onChange={(event) => setNewProducts((current) => ({ ...current, [name]: { ...product, name: event.target.value } }))} />
                            <input aria-label="Đơn vị tính mới" placeholder="ĐVT" maxLength={40} value={product.unit} onChange={(event) => setNewProducts((current) => ({ ...current, [name]: { ...product, unit: event.target.value } }))} />
                            <MoneyInput aria-label="Đơn giá mới" placeholder="Đơn giá" value={product.price} onChange={(price) => setNewProducts((current) => ({ ...current, [name]: { ...product, price } }))} />
                          </div>}
                          {selection && <>
                            <input aria-label={`Số lượng ${name}`} type="number" min="0.01" step="any" placeholder="Số lượng (có thể bổ sung sau)"
                              value={missingQuantities[name] ?? ""} onChange={(event) => setMissingQuantities((current) => ({ ...current, [name]: event.target.value }))} />
                            <button type="button" className="button button-soft button-compact"
                              disabled={!hasQuotationCapability("quotation:manage") || (Boolean(saving) || !validQuantity || (selection === "__new__" && (!hasQuotationCapability("quotation-price-book:manage") || !product.sku.trim() || !product.name.trim() || !product.unit.trim() || product.price === "" || !Number.isFinite(Number(product.price)) || Number(product.price) < 0)))}
                              onClick={() => void saveEdit(`missing-${name}`, { action: "missing", name, quantity, ...(selection === "__new__" ? { newProduct: { sku: product.sku.trim(), name: product.name.trim(), unit: product.unit.trim(), price: Number(product.price) } } : { catalogItemId: selection }) })}>
                              {selection === "__new__" ? "Thêm và áp dụng" : "Áp dụng sản phẩm"}
                            </button>
                          </>}
                        </div>;
                      })}
                    </div>
                  )}

                  {result.assumptions.length > 0 && (
                    <div className="bp-followup-card assumptions">
                      <h4>
                        <BudgetIcon name="clipboard" size={16} /> Giả định tính toán của AI:
                      </h4>
                      {result.assumptions.map((assumption, index) => {
                        const currentText = assumptionEdits[index] ?? assumption;
                        const isExpanded = expandedAssumptionIndex === index;
                        return (
                          <div className="bp-followup-item" key={index}>
                            {isExpanded ? (
                              <textarea
                                rows={4}
                                maxLength={250}
                                autoFocus
                                aria-label={`Giả định ${index + 1}`}
                                value={currentText}
                                onChange={(event) => setAssumptionEdits((current) => ({ ...current, [index]: event.target.value }))}
                              />
                            ) : (
                              <button
                                type="button"
                                className="bp-assumption-preview"
                                aria-label={`Xem và sửa giả định ${index + 1}`}
                                aria-expanded={false}
                                title="Bấm để xem chi tiết hoặc chỉnh sửa"
                                onClick={() => setExpandedAssumptionIndex(index)}
                              >
                                <span className="bp-assumption-preview-text">{currentText}</span>
                              </button>
                            )}
                            <div className="bp-assumption-actions">
                              <button type="button" className="button button-soft button-compact"
                                disabled={!hasQuotationCapability("quotation:manage") || (Boolean(saving) || !String(currentText).trim() || (result.assumptionConfirmations?.[index] === true && currentText === assumption))}
                                onClick={() => void saveEdit(`assumption-${index}`, { action: "assumption", index, text: currentText.trim() })}>
                                {result.assumptionConfirmations?.[index] ? "Lưu sửa đổi" : "Xác nhận giả định"}
                              </button>
                              {isExpanded && (
                                <button
                                  type="button"
                                  className="button button-soft button-compact"
                                  onClick={() => setExpandedAssumptionIndex(null)}
                                >
                                  Thu gọn
                                </button>
                              )}
                            </div>
                            {result.assumptionConfirmations?.[index] && <span className="bp-confirmed-mark"><BudgetIcon name="check" size={13} /> Đã xác nhận</span>}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Caveat Note */}
                <div className="bp-caveat-note">
                  <strong>Lưu ý:</strong> Các khối lượng đề xuất dựa trên giả định quy mô tiêu chuẩn. Thành tiền được tính theo đơn giá niêm yết trong bảng giá hiện hành. Trước khi ký hợp đồng hoặc thi công, cần khảo sát thực tế để xác nhận lại khối lượng, thuế VAT và chi phí phát sinh (nếu có).
                </div>
              </div>
            )}
          </div>
        </dialog>
      )}
      {missingSearchName !== null && (
        <dialog ref={productPickerDialog} className="bp-product-picker-dialog" aria-labelledby="bp-product-picker-title"
          onCancel={(event) => { event.preventDefault(); closeMissingProductSearch(); }}>
          <header className="bp-product-picker-header">
            <div>
              <h2 id="bp-product-picker-title">Tìm sản phẩm trong bảng giá</h2>
              <p>Từ khóa ban đầu: {missingSearchName}</p>
            </div>
            <button type="button" className="bp-product-picker-close" aria-label="Đóng tìm sản phẩm" onClick={closeMissingProductSearch}>
              <BudgetIcon name="close" size={18} />
            </button>
          </header>
          <div className="bp-product-picker-search">
            <label htmlFor="bp-missing-product-search">Tìm theo tên hoặc mã sản phẩm</label>
            <input id="bp-missing-product-search" type="search" autoFocus value={missingSearchQuery}
              onChange={(event) => setMissingSearchQuery(event.target.value)} placeholder="Ví dụ: bóng đèn, camera" />
          </div>
          <div className="bp-product-picker-results" aria-live="polite" aria-busy={catalogLoading}>
            {catalogLoading ? <p className="bp-product-picker-empty">Đang tải sản phẩm…</p> : catalogError ? <p className="bp-product-picker-empty" role="alert">{catalogError}</p>
              : missingSearchResults.length ? missingSearchResults.map((item) => (
                <button key={item._id} type="button" className="bp-product-picker-result" onClick={() => chooseMissingCatalogItem(item)}>
                  <span className="bp-product-picker-copy">
                    <strong>{item.name}</strong>
                    <small>{item.sku} · {item.unit}</small>
                  </span>
                  <span className="bp-product-picker-price">{formatMoney(item.price, item.currency)}</span>
                </button>
              )) : <p className="bp-product-picker-empty">Không tìm thấy sản phẩm phù hợp. Thử tìm bằng từ khóa ngắn hơn.</p>}
          </div>
          <footer className="bp-product-picker-footer">
            {hasQuotationCapability("quotation-price-book:manage") && <button type="button" className="button button-soft button-compact"
              onClick={() => { if (missingSearchName) setMissingSelections((current) => ({ ...current, [missingSearchName]: "__new__" })); closeMissingProductSearch(); }}>
              + Thêm sản phẩm mới
            </button>}
            <button type="button" className="button button-primary button-compact" onClick={closeMissingProductSearch}>Đóng</button>
          </footer>
        </dialog>
      )}
    </div>
  );
}
