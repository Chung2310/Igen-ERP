import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { HrEmptyIllustration } from "./HrEmptyIllustration";
import { HrStatusBadge } from "./HrStatusBadge";
import { renderAsync } from "docx-preview";
import {
  Plus,
  Save,
  Trash2,
  X,
  RefreshCw,
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Pencil,
  Info,
  FileText,
  Workflow as WorkflowIcon,
  Layers,
  Tag,
  GripVertical,
  ArrowUp,
  ArrowDown,
  ArrowRight,
  ChevronDown,
  Clock,
  ExternalLink,
  Eye,
  Search,
} from "lucide-react";
import {
  UserProfile,
  Workflow,
  WorkflowStep,
  WorkflowSubTask,
  TaskAttachment,
} from "../../types";
import { getAccessToken } from "../../services/authService";
import { toast } from "../../pages/Toast";
import { getApiErrorMessage } from "../../utils/errorMessage";
import { ConfirmDialog } from "../common/ConfirmDialog";
import { AttachmentEditor } from "./KanbanTab";
import { HrFormSelect } from "./HrFormSelect";
import { primaryCreateButtonClass } from "../common/primaryCreateButton";

interface WorkflowTabProps {
  userProfile: UserProfile | null;
  selectedCompanyCode: string;
  isManager: boolean;
  activeBranchId?: string;
}

const ACCENT = "#00adfc";

let idCounter = 0;
const genId = (prefix: string) =>
  `${prefix}_${Date.now().toString(36)}_${(idCounter++).toString(36)}`;

function WorkflowStageBranch({ childStages, stageNumber, isDark, showOutgoing = true, reverse = false }: {
  childStages: WorkflowSubTask[];
  stageNumber: number;
  isDark: boolean;
  showOutgoing?: boolean;
  reverse?: boolean;
}) {
  const cardHeight = 44;
  const gap = 8;
  const stackHeight = childStages.length * cardHeight + Math.max(0, childStages.length - 1) * gap;
  const height = Math.max(112, stackHeight);
  const middle = height / 2;
  const childCenters = childStages.map((_, index) => (height - stackHeight) / 2 + index * (cardHeight + gap) + cardHeight / 2);
  const lineColor = isDark ? "#38bdf8" : "#00adfc";

  return (
    <div className={`flex shrink-0 items-center ${reverse ? "flex-row-reverse" : ""}`} aria-label={`${childStages.length} giai đoạn con của bước ${stageNumber}`}>
      <svg width="58" height={height} viewBox={`0 0 58 ${height}`} fill="none" aria-hidden="true" className="shrink-0 overflow-visible" style={reverse ? { transform: "scaleX(-1)" } : undefined}>
        {childCenters.map((y, index) => (
          <g key={childStages[index].id} stroke={lineColor} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d={`M0 ${middle} C26 ${middle} 28 ${y} 58 ${y}`} />
            <path d={`m52 ${y - 4} 6 4 -6 4`} />
          </g>
        ))}
      </svg>
      <div className="flex w-40 shrink-0 flex-col justify-center gap-2" style={{ minHeight: height }}>
        {childStages.map((child, index) => (
          <div key={child.id} className={`canvas-node flex h-11 items-center gap-2 rounded-xl border px-2.5 text-xs shadow-sm ${isDark ? "border-zinc-700 bg-zinc-800 text-zinc-100" : "border-[#bceaff] bg-white text-slate-800"}`} title={child.title}>
            <span className="h-2 w-2 shrink-0 rounded-full bg-[#00adfc]" />
            <span className="line-clamp-2 leading-snug">{stageNumber}.{index + 1} {child.title}</span>
          </div>
        ))}
      </div>
      {showOutgoing && <svg width="62" height={height} viewBox={`0 0 62 ${height}`} fill="none" aria-hidden="true" className="shrink-0 overflow-visible" style={reverse ? { transform: "scaleX(-1)" } : undefined}>
        {childCenters.map((y, index) => {
          const targetY = middle + (index - (childStages.length - 1) / 2) * Math.min(18, 72 / Math.max(1, childStages.length - 1));
          return <g key={childStages[index].id} stroke={lineColor} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d={`M0 ${y} C28 ${y} 30 ${targetY} 62 ${targetY}`} />
            <path d={`m56 ${targetY - 4} 6 4 -6 4`} />
          </g>;
        })}
      </svg>}
    </div>
  );
}

const WEEKDAY_LABELS = ["Chủ nhật", "Thứ Hai", "Thứ Ba", "Thứ Tư", "Thứ Năm", "Thứ Sáu", "Thứ Bảy"];

const fmtScheduleDatetime = (d: Date) =>
  `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")} ${String(
    d.getHours()
  ).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;

export default function WorkflowTab({
  userProfile,
  selectedCompanyCode,
  isManager,
  activeBranchId,
}: WorkflowTabProps) {
  const [workflows, setWorkflows] = useState<Workflow[]>([]);
  const [workflowSearch, setWorkflowSearch] = useState("");
  const [loading, setLoading] = useState(false);
  const [view, setView] = useState<"list" | "detail">("list");
  const [wizardOpen, setWizardOpen] = useState(false);
  const [wizardData, setWizardData] = useState<Workflow | null>(null);
  const [customCategories, setCustomCategories] = useState<string[]>([]);
  const [categoryDialogOpen, setCategoryDialogOpen] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState("");
  const [categorySaving, setCategorySaving] = useState(false);
  const [categoryError, setCategoryError] = useState("");
  const categoryDialogRef = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (categoryDialogOpen) { setCategoryError(""); categoryDialogRef.current?.showModal(); }
  }, [categoryDialogOpen]);
  const [wizardNewCategory, setWizardNewCategory] = useState("");

  const categoryStorageKey = `hr-workflow-categories:${selectedCompanyCode}`;
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(categoryStorageKey) || "[]");
      setCustomCategories(Array.isArray(saved) ? saved.filter((item): item is string => typeof item === "string") : []);
    } catch {
      setCustomCategories([]);
    }
  }, [categoryStorageKey]);

  useEffect(() => {
    if (!selectedCompanyCode) return;
    let active = true;
    fetch(`/api/v1/crud/workflow-categories?companyCode=${encodeURIComponent(selectedCompanyCode)}`, { headers: { Authorization: `Bearer ${getAccessToken()}` } })
      .then(async response => { if (!response.ok) throw new Error("Không thể tải nhãn phân loại."); return response.json(); })
      .then(json => { if (active) setCustomCategories(previous => [...new Set([...previous, ...(json.data || []).map((item: { name: string }) => item.name)])]); })
      .catch(error => { if (active) toast.error(getApiErrorMessage(error, "Không thể tải nhãn phân loại.")); });
    return () => { active = false; };
  }, [selectedCompanyCode]);

  const categoryOptions = useMemo(() => {
    const categories = new Map<string, string>();
    for (const category of [...customCategories, ...workflows.map(workflow => workflow.category || "")]) {
      const label = category.trim();
      const key = label.toLocaleLowerCase("vi-VN");
      if (label && !categories.has(key)) categories.set(key, label);
    }
    return [{ value: "", label: "Chọn phân loại" }, ...[...categories.values()].map(label => ({ value: label, label }))];
  }, [customCategories, workflows]);

  const filteredWorkflows = useMemo(() => {
    const normalize = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("vi-VN").replace(/đ/g, "d");
    const query = normalize(workflowSearch.trim());
    if (!query) return workflows;
    return workflows.filter(workflow =>
      normalize(workflow.name || "").includes(query) || normalize(workflow.category || "").includes(query)
    );
  }, [workflows, workflowSearch]);

  const handleAddCategory = async (event: React.FormEvent) => {
    event.preventDefault();
    const label = newCategoryName.replace(/\s+/g, " ").trim();
    if (!label || categorySaving) return;
    const existing = categoryOptions.find(option => option.value.toLocaleLowerCase("vi-VN") === label.toLocaleLowerCase("vi-VN"));
    if (existing) {
      if (wizardOpen) setWizardNewCategory(existing.value);
      toast.info("Nhãn này đã có trong danh sách.");
    } else {
      setCategorySaving(true);
      setCategoryError("");
      try {
        const response = await fetch("/api/v1/crud/workflow-categories", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${getAccessToken()}` }, body: JSON.stringify({ name: label, companyCode: selectedCompanyCode }) });
        const json = await response.json();
        if (!response.ok) throw new Error(json.message || "Không thể lưu nhãn phân loại.");
        setCustomCategories(previous => [...previous, label]);
        toast.success("Đã thêm nhãn phân loại.");
      } catch (error) {
        setCategoryError(getApiErrorMessage(error, "Không thể lưu nhãn phân loại."));
        return;
      } finally { setCategorySaving(false); }
      if (wizardOpen) setWizardNewCategory(label);
    }
    setNewCategoryName("");
    setCategoryDialogOpen(false);
  };

  const [confirmState, setConfirmState] = useState<{
    isOpen: boolean;
    title: string;
    description: string;
    confirmLabel?: string;
    cancelLabel?: string;
    onConfirm: () => void | Promise<void>;
  } | null>(null);

  const askConfirm = (
    title: string,
    description: string,
    onConfirm: () => void | Promise<void>,
    confirmLabel = "Xác nhận",
    cancelLabel = "Hủy"
  ) => {
    setConfirmState({
      isOpen: true,
      title,
      description,
      confirmLabel,
      cancelLabel,
      onConfirm: async () => {
        try {
          await onConfirm();
        } finally {
          setConfirmState(null);
        }
      },
    });
  };

  // ---- Theme & Task linkage states ----
  const [isDark, setIsDark] = useState(() =>
    document.documentElement.classList.contains("dark")
  );

  useEffect(() => {
    const observer = new MutationObserver(() => {
      setIsDark(document.documentElement.classList.contains("dark"));
    });
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class"],
    });
    return () => observer.disconnect();
  }, []);

  // ---- Trạng thái trang chi tiết ----
  const [activeId, setActiveId] = useState<string>("");
  const [wfName, setWfName] = useState("");
  const [wfCategory, setWfCategory] = useState("");
  const [wfDescription, setWfDescription] = useState("");
  const [steps, setSteps] = useState<WorkflowStep[]>([]);
  const [saving, setSaving] = useState(false);

  // Modal chỉnh sửa bước
  const [stepDraft, setStepDraft] = useState<WorkflowStep | null>(null);

  const canEdit = isManager;

  // ---- Nạp danh sách quy trình ----
  const fetchWorkflows = useCallback(async () => {
    if (!selectedCompanyCode) return;
    setLoading(true);
    try {
      const url = "/api/v1/crud/workflows";
      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${getAccessToken()}` },
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({})))?.message || "Không thể tải danh sách quy trình.");
      const json = await res.json();
      const list: Workflow[] = (json.data || []).map((it: any) => ({
        ...it,
        id: it._id,
      }));
      setWorkflows(list);
    } catch (err) {
      console.error("Lỗi tải danh sách quy trình:", err);
      toast.error(getApiErrorMessage(err, "Không thể tải danh sách quy trình."));
    } finally {
      setLoading(false);
    }
  }, [selectedCompanyCode, activeBranchId]);

  useEffect(() => {
    fetchWorkflows();
  }, [fetchWorkflows]);

  // ---- Mở trang chi tiết (wf = null → tạo mới) ----
  const openDetail = (wf: Workflow | null) => {
    if (!wf) {
      setActiveId("");
      setWfName("Quy trình mới");
      setWfCategory("");
      setWfDescription("");
      setSteps([]);
    } else {
      setActiveId(wf.id);
      setWfName(wf.name);
      setWfCategory(wf.category || "");
      setWfDescription(wf.description || "");
      setSteps(wf.steps || []);
    }
    setStepDraft(null);
    setView("detail");
  };

  const backToList = () => {
    setView("list");
    setStepDraft(null);
    fetchWorkflows();
  };

  // ---- Tạo hoặc sửa quy trình từ wizard ----
  const handleWizardSubmit = async (data: {
    name: string;
    category: string;
    description: string;
    steps: WorkflowStep[];
  }) => {
    try {
      const isEdit = !!wizardData;
      const url = isEdit
        ? `/api/v1/crud/workflows/${wizardData.id}`
        : "/api/v1/crud/workflows";
      const method = isEdit ? "PATCH" : "POST";

      const res = await fetch(url, {
        method,
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${getAccessToken()}`,
        },
        body: JSON.stringify({
          name: data.name.trim(),
          category: data.category.trim(),
          description: data.description.trim(),
          steps: data.steps,
          ...(isEdit ? {} : { creatorUid: userProfile?.uid || "" }),
        }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({})))?.message || "Không thể lưu quy trình.");
      const json = await res.json();
      toast.success(isEdit ? "Đã cập nhật quy trình." : "Đã tạo quy trình mới.");
      setWizardOpen(false);
      setWizardData(null);
      await fetchWorkflows();

      // Mở detail nếu là quy trình tạo mới
      if (!isEdit) {
        const wf: Workflow = { ...json.data, id: json.data._id };
        openDetail(wf);
      }
    } catch (err) {
      console.error("Lỗi khi lưu quy trình từ wizard:", err);
      toast.error(getApiErrorMessage(err, "Không thể lưu quy trình."));
    }
  };

  // ---- Lưu quy trình; trả về id đã lưu (hoặc "" nếu lỗi) ----
  const persist = useCallback(
    async (
      override?: Partial<{ steps: WorkflowStep[] }>,
      opts?: { silent?: boolean }
    ): Promise<string> => {
      const payload = {
        name: wfName.trim() || "Quy trình mới",
        category: wfCategory.trim(),
        description: wfDescription.trim(),
        steps: override?.steps ?? steps,
        creatorUid: userProfile?.uid || "",
      };
      const url = activeId
        ? `/api/v1/crud/workflows/${activeId}`
        : "/api/v1/crud/workflows";
      const method = activeId ? "PATCH" : "POST";
      const res = await fetch(url, {
        method,
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${getAccessToken()}`,
        },
        body: JSON.stringify(payload),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({})))?.message || "Không thể lưu quy trình.");
      const json = await res.json();
      const savedId = json.data?._id || activeId;
      if (savedId && savedId !== activeId) setActiveId(savedId);
      if (!opts?.silent)
        toast.success(activeId ? "Đã cập nhật quy trình." : "Đã tạo quy trình mới.");
      return savedId;
    },
    [wfName, wfCategory, wfDescription, steps, activeId, userProfile, activeBranchId]
  );

  // Tự lưu ngầm khi di chuyển bước (chỉ khi đã có bản ghi)
  const autoPersist = useCallback(
    async (override: Partial<{ steps: WorkflowStep[] }>) => {
      if (!activeId) return; // chưa lưu lần đầu → chờ nút Lưu
      try {
        await persist(override, { silent: true });
      } catch (err) {
        toast.error(getApiErrorMessage(err, "Không thể đồng bộ thay đổi lên máy chủ."));
      }
    },
    [activeId, persist]
  );

  const handleSave = async () => {
    if (!wfName.trim()) {
      toast.error("Vui lòng nhập tên quy trình.");
      return;
    }
    setSaving(true);
    try {
      await persist();
      await fetchWorkflows();
    } catch (err) {
      console.error("Lỗi lưu quy trình:", err);
      toast.error(getApiErrorMessage(err, "Không thể lưu quy trình."));
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteWorkflow = () => {
    if (!activeId) {
      backToList();
      return;
    }
    askConfirm(
      "Xóa quy trình?",
      `Bạn có chắc chắn muốn xóa quy trình "${wfName}"? Thao tác này không thể hoàn tác.`,
      async () => {
        try {
          const res = await fetch(`/api/v1/crud/workflows/${activeId}`, {
            method: "DELETE",
            headers: { Authorization: `Bearer ${getAccessToken()}` },
          });
          if (!res.ok) throw new Error((await res.json().catch(() => ({})))?.message || "Không thể xóa quy trình.");
          toast.success("Đã xóa quy trình.");
          backToList();
        } catch (err) {
          console.error("Lỗi xóa quy trình:", err);
          toast.error(getApiErrorMessage(err, "Không thể xóa quy trình."));
        }
      },
      "Xóa quy trình",
      "Hủy"
    );
  };

  // ---- Thao tác với bước ----
  const openNewStep = () => {
    setStepDraft({
      id: genId("step"),
      title: `Bước ${steps.length + 1}`,
      description: "",
      assigneeUid: "",
      assignee: "",
      // Mặc định 1 ngày làm việc để quy trình mới luôn tính được lịch giao việc
      estDays: 1,
      deliverable: "",
      note: "",
    });
  };

  const saveStepDraft = (updated: WorkflowStep) => {
    if (!updated.title.trim()) {
      toast.error("Vui lòng nhập tên bước.");
      return;
    }
    const exists = steps.some((s) => s.id === updated.id);
    const next = exists
      ? steps.map((s) => (s.id === updated.id ? updated : s))
      : [...steps, updated];
    setSteps(next);
    setStepDraft(null);
    autoPersist({ steps: next });
  };

  const deleteStep = (id: string) => {
    askConfirm(
      "Xóa bước này?",
      "Bạn có chắc chắn muốn xóa bước này?",
      () => {
        const nextSteps = steps.filter((s) => s.id !== id);
        setSteps(nextSteps);
        autoPersist({ steps: nextSteps });
      },
      "Xóa bước",
      "Hủy"
    );
  };

  const moveStep = (id: string, dir: -1 | 1) => {
    const idx = steps.findIndex((s) => s.id === id);
    const target = idx + dir;
    if (idx < 0 || target < 0 || target >= steps.length) return;
    const next = [...steps];
    [next[idx], next[target]] = [next[target], next[idx]];
    setSteps(next);
    autoPersist({ steps: next });
  };

  // ---- Cột hiển thị: mỗi bước ----
  const columns = useMemo(() => {
    return steps.map((s, i) => ({
      key: s.id,
      order: i + 1,
      step: s,
    }));
  }, [steps]);

  // =================== VIEW: DANH SÁCH ===================
  if (view === "detail") {
    return (
      <>
      <WorkflowReader
        workflow={{
          id: activeId,
          name: wfName,
          category: wfCategory,
          description: wfDescription,
          steps,
        }}
        canEdit={canEdit}
        onBack={backToList}
      />
      {confirmState && (
        <ConfirmDialog
          appearance="erp"
          showCancel={false}
          isOpen={confirmState.isOpen}
          title={confirmState.title}
          description={confirmState.description}
          confirmLabel={confirmState.confirmLabel}
          onClose={() => setConfirmState(null)}
          onConfirm={confirmState.onConfirm}
        />
      )}
      </>
    );
  }

  if (view === "list") {
    return (
      <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-outline-variant bg-surface-container-lowest" id="workflow_tab">
        {wizardOpen && (
          <NewWorkflowWizard
            initialData={wizardData ? (wizardData as any) : undefined}
            categoryOptions={categoryOptions}
            newlyCreatedCategory={wizardNewCategory}
            onOpenCategoryDialog={() => setCategoryDialogOpen(true)}
            onClose={() => {
              setWizardOpen(false);
              setWizardData(null);
              setWizardNewCategory("");
            }}
            onSubmit={handleWizardSubmit}
          />
        )}

        {categoryDialogOpen && (
          <dialog ref={categoryDialogRef} onCancel={(event) => { event.preventDefault(); if (!categorySaving) setCategoryDialogOpen(false); }} aria-labelledby="workflow-category-title" className="m-auto w-full max-w-md rounded-2xl bg-surface-container-lowest p-0 text-on-surface shadow-xl backdrop:bg-black/50">
            <form onSubmit={handleAddCategory} aria-busy={categorySaving}>
              <div className="flex items-center justify-between border-b border-outline-variant px-5 py-4">
                <div className="flex items-center gap-2.5">
                  <span className="rounded-xl bg-primary/10 p-2 text-primary"><Tag className="size-4" aria-hidden="true" /></span>
                  <h2 id="workflow-category-title" className="text-balance text-sm font-medium">Tạo nhãn phân loại</h2>
                </div>
                <button type="button" disabled={categorySaving} onClick={() => setCategoryDialogOpen(false)} aria-label="Đóng" className="flex size-8 items-center justify-center rounded-full text-on-surface hover:bg-primary/10 focus-visible:outline focus-visible:outline-primary disabled:opacity-40"><X className="size-4" aria-hidden="true" /></button>
              </div>
              <div className="px-5 py-5">
                <label htmlFor="workflow-category-name" className="mb-1.5 block text-sm">Tên nhãn</label>
                <input id="workflow-category-name" autoFocus required disabled={categorySaving} aria-invalid={!!categoryError} aria-describedby={categoryError ? "workflow-category-error" : undefined} maxLength={50} value={newCategoryName} onChange={(event) => setNewCategoryName(event.target.value)} placeholder="VD: Nhân sự, Vận hành" className="w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3.5 py-2.5 text-sm outline-none focus:border-primary" />
                {categoryError && <p id="workflow-category-error" role="alert" className="mt-2 text-pretty text-sm text-error">{categoryError}</p>}
              </div>
              <div className="flex justify-end gap-2 border-t border-outline-variant px-5 py-4">
                <button type="button" disabled={categorySaving} onClick={() => setCategoryDialogOpen(false)} className="rounded-xl border border-outline-variant px-4 py-2 text-sm hover:bg-primary/10 disabled:opacity-40">Hủy</button>
                <button type="submit" disabled={categorySaving || !newCategoryName.trim()} className={primaryCreateButtonClass}>{categorySaving ? "Đang lưu…" : "Thêm nhãn"}</button>
              </div>
            </form>
          </dialog>
        )}

        <div className="flex flex-wrap items-center gap-2 p-4 sm:p-6">
          <label htmlFor="workflow-search" className="sr-only">Tìm theo tên quy trình hoặc tên nhãn</label>
          <div className="relative min-w-0 flex-1 basis-56 sm:max-w-2xl">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-on-surface-variant" aria-hidden="true" />
            <input
              id="workflow-search"
              type="search"
              value={workflowSearch}
              onChange={event => setWorkflowSearch(event.target.value)}
              placeholder="Tìm theo tên quy trình hoặc tên nhãn..."
              className="w-full rounded-xl border border-outline-variant bg-surface-container-lowest py-2.5 pl-10 pr-3 text-sm text-on-surface outline-none placeholder:text-on-surface-variant/50 focus:border-primary focus-visible:ring-2 focus-visible:ring-primary/20"
            />
          </div>
          <div className="ml-auto flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => setCategoryDialogOpen(true)}
              disabled={!canEdit}
              className="flex items-center gap-1.5 rounded-xl border border-[#bceaff] bg-[#f0faff] px-3.5 py-2 text-sm font-normal text-[#008dcc] transition-colors hover:bg-[#e3f6ff] focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-40"
            >
              <Tag className="h-4 w-4" aria-hidden="true" /> Tạo nhãn
            </button>
            <button hidden
              type="button"
              onClick={fetchWorkflows}
              disabled={loading}
              aria-label="Tải lại danh sách quy trình"
              className="rounded-lg p-2 text-slate-500 transition-colors hover:bg-[#f1f8fd] hover:text-[#009fdf] focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50"
              title="Tải lại"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => {
                setWizardData(null);
                setWizardNewCategory("");
                setWizardOpen(true);
              }}
              disabled={!canEdit}
              className={primaryCreateButtonClass}
            >
              <Plus className="size-4 stroke-[2.5]" aria-hidden="true" /> Quy trình mới
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-5">
          {workflows.length === 0 ? (
            <div className="flex min-h-56 flex-col items-center justify-center rounded-2xl border border-dashed border-[#dce7f4] bg-[#f8fbff] px-5 text-center">
              <HrEmptyIllustration kind="workflow" />
              <p className="mt-1 text-sm font-medium text-slate-700">
                Chưa có quy trình nào
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Nhấn “Quy trình mới” để tạo quy trình gồm các bước thực hiện.
              </p>
            </div>
          ) : filteredWorkflows.length === 0 ? (
            <div className="flex min-h-56 flex-col items-center justify-center rounded-2xl border border-outline-variant bg-surface-container-lowest px-5 text-center" role="status">
              <HrEmptyIllustration kind="search" />
              <p className="mt-1 text-pretty text-sm font-medium text-on-surface">Không tìm thấy quy trình phù hợp.</p>
              <button type="button" onClick={() => setWorkflowSearch("")} className="mt-3 rounded-lg px-3 py-1.5 text-sm text-primary hover:bg-surface focus-visible:outline-2 focus-visible:outline-primary">Xóa tìm kiếm</button>
            </div>
          ) : (
            <div className="overflow-x-auto rounded-md border border-outline-variant">
              <table className="w-full min-w-[680px] border-collapse text-left text-sm">
                <thead className="bg-surface text-xs text-on-surface-variant">
                  <tr>
                    <th scope="col" className="px-4 py-3 font-medium">Tên quy trình</th>
                    <th scope="col" className="px-4 py-3 font-medium">Phân loại</th>
                    <th scope="col" className="px-4 py-3 text-center font-medium">Số bước</th>
                    <th scope="col" className="px-4 py-3 font-medium">Mô tả</th>
                    <th scope="col" className="px-4 py-3 text-right font-medium">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-outline-variant">
              {filteredWorkflows.map((wf) => {
                const total = wf.steps?.length || 0;
                return (
                  <tr key={wf.id} className="hover:bg-surface/60">
                    <td className="px-4 py-2.5">
                      <button type="button" onClick={() => openDetail(wf)} className="block max-w-72 truncate text-left font-medium text-on-surface hover:text-primary focus-visible:outline-2 focus-visible:outline-primary" title={wf.name}>{wf.name}</button>
                    </td>
                    <td className="max-w-40 px-4 py-2.5 text-on-surface-variant">{wf.category ? <HrStatusBadge variant="hr" tone="info" className="max-w-36" title={wf.category}>{wf.category}</HrStatusBadge> : "—"}</td>
                    <td className="px-4 py-2.5 text-center tabular-nums text-on-surface">{total}</td>
                    <td className="px-4 py-2.5 text-on-surface-variant"><span className="block max-w-80 truncate" title={wf.description || undefined}>{wf.description || "—"}</span></td>
                    <td className="px-4 py-2.5">
                      <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              openDetail(wf);
                            }}
                            className="cursor-pointer rounded-lg p-1.5 text-on-surface-variant hover:bg-primary/10 hover:text-primary focus-visible:outline-2 focus-visible:outline-primary"
                            title="Xem chi tiết quy trình"
                            aria-label={`Xem chi tiết quy trình ${wf.name}`}
                          >
                            <Eye className="h-4 w-4" aria-hidden="true" />
                          </button>
                          {canEdit && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setWizardData(wf);
                                setWizardNewCategory("");
                                setWizardOpen(true);
                              }}
                              className="cursor-pointer rounded-lg p-1.5 text-on-surface-variant hover:bg-primary/10 hover:text-primary focus-visible:outline-2 focus-visible:outline-primary"
                              title="Sửa quy trình"
                              aria-label={`Sửa quy trình ${wf.name}`}
                            >
                              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          )}
                      </div>
                    </td>
                  </tr>
                );
              })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    );
  }

  // =================== VIEW: CHI TIẾT (BẢNG CỘT) ===================
  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-outline-variant bg-surface-container-lowest" id="workflow_tab">
      {/* Thanh tiêu đề chính nổi bật */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-200 bg-white px-4 py-3 shadow-2xs">
        <div className="flex items-center gap-3 min-w-0 flex-1">
          <button
            onClick={backToList}
            className="flex items-center gap-1.5 rounded-xl border border-gray-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 hover:text-[#008dcc] transition-all cursor-pointer shadow-3xs shrink-0 active:scale-95"
            title="Quay lại danh sách quy trình"
          >
            <ArrowLeft className="h-4 w-4" />
            <span className="hidden sm:inline">Quay lại</span>
          </button>

          <div className="h-6 w-px bg-gray-200 shrink-0" />

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <h2 className="text-base font-medium text-slate-900 truncate font-sans tracking-tight">
                {wfName || "Quy trình chưa đặt tên"}
              </h2>
              {wfCategory && (
                <span className="shrink-0 rounded-full bg-[#D9EDF7] px-2.5 py-0.5 text-[11px] font-semibold leading-4 text-[#286090]">
                  {wfCategory}
                </span>
              )}
            </div>
            {wfDescription && (
              <p className="text-xs text-slate-500 truncate mt-0.5">
                {wfDescription}
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span className="hidden md:flex items-center gap-1 rounded-xl bg-slate-100 px-2.5 py-1.5 text-xs font-medium text-slate-600">
            <Layers className="h-3.5 w-3.5 text-cyan-600" /> {steps.length} bước
          </span>
          <button
            onClick={openNewStep}
            disabled={!canEdit}
            className="flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-medium text-white shadow-xs transition-all cursor-pointer active:scale-95 disabled:opacity-40"
            style={{ background: ACCENT }}
          >
            <Plus className="h-4 w-4" /> Thêm bước
          </button>
          <button
            onClick={handleSave}
            disabled={!canEdit || saving}
            className="flex items-center gap-1.5 rounded-xl bg-slate-800 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-700 shadow-xs transition-all cursor-pointer active:scale-95 disabled:opacity-50"
          >
            <Save className="h-4 w-4" /> {saving ? "Đang lưu..." : "Lưu"}
          </button>
          <button
            onClick={handleDeleteWorkflow}
            disabled={!canEdit}
            className="flex items-center gap-1 rounded-xl border border-red-200 bg-red-50/50 p-2 text-xs font-medium text-red-600 hover:bg-red-100 transition-all cursor-pointer disabled:opacity-40"
            title="Xóa quy trình"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Bảng sơ đồ Snake Layout + Danh sách giai đoạn (giống giao diện Thiết lập giai đoạn) */}
      {steps.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center text-center p-8">
          <HrEmptyIllustration kind="workflow" />
          <p className="mt-1 text-sm font-medium text-slate-400">
            Chưa có bước nào trong quy trình
          </p>
          <p className="text-xs text-slate-400 mt-1">
            Nhấn “Thêm bước” để tạo bước đầu tiên.
          </p>
          {canEdit && (
            <button
              onClick={openNewStep}
              className="mt-4 flex items-center gap-1.5 rounded-xl bg-[#00adfc] hover:bg-[#0097df] text-white px-4 py-2 text-xs font-medium transition-all shadow-xs cursor-pointer"
            >
              <Plus className="h-4 w-4" /> Thêm bước mới
            </button>
          )}
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 border-t border-gray-150">
          {/* Flowchart workspace (Left Column) - Snake Layout */}
          <div
            className={`flex-1 p-8 overflow-y-auto flex items-center justify-center min-h-[450px] relative border-r transition-colors ${isDark ? "bg-[#141414] border-zinc-800/80" : "bg-slate-50/50 border-gray-200"
              }`}
          >
            <div className="grid grid-cols-5 gap-y-16 gap-x-12 relative p-4 max-w-3xl w-full">
              {(() => {
                const rowsCount = Math.ceil(steps.length / 5);
                const cellsCount = rowsCount * 5;
                const gridCells = Array(cellsCount).fill(null);

                steps.forEach((s, idx) => {
                  const r = Math.floor(idx / 5);
                  const c = idx % 5;
                  const c_pos = r % 2 === 0 ? c : 4 - c;
                  gridCells[r * 5 + c_pos] = { step: s, index: idx };
                });

                return gridCells.map((cell, gridIdx) => {
                  if (!cell) {
                    return <div key={`empty-${gridIdx}`} className="w-32 h-20" />;
                  }

                  const { step: s, index: idx } = cell;
                  const r = Math.floor(idx / 5);

                  let arrow = null;
                  if (idx < steps.length - 1) {
                    const nextIdx = idx + 1;
                    const r_next = Math.floor(nextIdx / 5);
                    if (r === r_next) {
                      if (r % 2 === 0) {
                        arrow = (
                          <div className="absolute top-1/2 -translate-y-1/2 -right-8 z-10 flex items-center justify-center">
                            <ArrowRight className={`h-4 w-4 animate-pulse ${isDark ? "text-zinc-550" : "text-slate-400"}`} />
                          </div>
                        );
                      } else {
                        arrow = (
                          <div className="absolute top-1/2 -translate-y-1/2 -left-8 z-10 flex items-center justify-center">
                            <ArrowLeft className={`h-4 w-4 animate-pulse ${isDark ? "text-zinc-550" : "text-slate-400"}`} />
                          </div>
                        );
                      }
                    } else {
                      arrow = (
                        <div className="absolute -bottom-10 left-1/2 -translate-x-1/2 z-10 flex items-center justify-center">
                          <ArrowDown className={`h-4 w-4 animate-pulse ${isDark ? "text-zinc-550" : "text-slate-400"}`} />
                        </div>
                      );
                    }
                  }

                  return (
                    <div
                      key={s.id}
                      onClick={() => setStepDraft(s)}
                      className={`w-32 h-20 relative rounded-xl border flex flex-col justify-center items-center p-2.5 transition-all duration-300 cursor-pointer shadow-xs ${isDark
                        ? "border-zinc-700 bg-zinc-900/50 hover:bg-zinc-800/85 hover:border-sky-500"
                        : "border-gray-200 bg-white hover:bg-sky-50/50 hover:border-sky-400 hover:shadow-md"
                        }`}
                      title="Bấm để xem chi tiết / chỉnh sửa giai đoạn"
                    >
                      <span
                        className={`absolute -top-3 left-3 text-[9px] font-medium px-1.5 py-0.5 rounded border shadow-3xs transition-colors ${isDark
                          ? "bg-zinc-800 text-zinc-400 border-zinc-700"
                          : "bg-white text-slate-550 border-gray-200"
                          }`}
                      >
                        {idx + 1}
                      </span>

                      <span
                        className={`text-[10px] font-medium text-center tracking-wide leading-tight px-1 line-clamp-3 transition-colors ${isDark ? "text-zinc-100" : "text-slate-800"
                          }`}
                      >
                        {s.title || "(Chưa đặt tên)"}
                      </span>

                      {idx === 0 && (
                        <div className="absolute -left-6 top-1/2 -translate-y-1/2 -rotate-90 bg-emerald-600/90 text-white font-medium text-[7px] tracking-wider px-1.5 py-0.5 rounded-t-md shadow-3xs">
                          Bắt đầu
                        </div>
                      )}

                      {arrow}
                    </div>
                  );
                });
              })()}
            </div>
          </div>

          {/* Sidebar list layout (Right Column) */}
          <div
            className={`w-80 flex flex-col border-l transition-colors duration-300 ${isDark ? "bg-[#1a1a1a] border-zinc-800" : "bg-white border-gray-200"
              }`}
          >
            <div
              className={`px-4 py-3 border-b flex items-center justify-between shadow-2xs transition-colors duration-300 ${isDark ? "bg-[#1d1d1d] border-zinc-800/85" : "bg-slate-50 border-gray-200"
                }`}
            >
              <span className="text-xs font-medium tracking-wider text-slate-500">
                Danh sách giai đoạn
              </span>
              {canEdit && (
                <button
                  type="button"
                  onClick={openNewStep}
                  className="p-1.5 bg-[#00adfc] hover:bg-[#0097df] text-white rounded-xl transition-all cursor-pointer shadow-xs active:scale-95 flex items-center gap-1 text-[11px] font-medium px-2.5"
                  title="Thêm giai đoạn"
                >
                  <Plus className="h-3.5 w-3.5" /> Thêm
                </button>
              )}
            </div>

            {/* Sidebar scrollable list */}
            <div className="flex-1 overflow-y-auto p-3.5 space-y-2.5">
              {steps.map((s, i) => (
                <div
                  key={s.id}
                  onClick={() => setStepDraft(s)}
                  className={`flex items-center gap-3 border p-2.5 rounded-xl transition-all cursor-pointer shadow-3xs ${isDark
                    ? "bg-[#242424] hover:bg-[#2e2e2e] border-zinc-800"
                    : "bg-white hover:bg-slate-50/80 border-gray-200 hover:border-sky-300"
                    }`}
                >
                  <span
                    className={`font-medium text-xs px-2 py-0.5 rounded-lg shadow-3xs border transition-colors ${isDark
                      ? "bg-zinc-800 text-zinc-350 border-zinc-700"
                      : "bg-gray-100 text-slate-500 border-gray-200"
                      }`}
                  >
                    {i + 1}
                  </span>
                  <span
                    className={`text-xs font-medium truncate flex-1 transition-colors ${isDark ? "text-zinc-200" : "text-slate-750"
                      }`}
                  >
                    {s.title || "(Chưa đặt tên)"}
                  </span>
                  {i === 0 && (
                    <span className="rounded-full bg-[#5CB85C] px-2 py-0.5 text-[10px] font-semibold text-white">
                      Bắt đầu
                    </span>
                  )}
                  {canEdit && (
                    <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        onClick={() => moveStep(s.id, -1)}
                        disabled={i === 0}
                        className="p-1 text-slate-300 hover:text-slate-600 disabled:opacity-20 cursor-pointer"
                        title="Chuyển lên"
                      >
                        <ChevronLeft className="h-3.5 w-3.5 rotate-90" />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveStep(s.id, 1)}
                        disabled={i === steps.length - 1}
                        className="p-1 text-slate-300 hover:text-slate-600 disabled:opacity-20 cursor-pointer"
                        title="Chuyển xuống"
                      >
                        <ChevronRight className="h-3.5 w-3.5 rotate-90" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setStepDraft(s)}
                        className={`p-1 rounded-md transition-colors cursor-pointer ${isDark
                          ? "text-zinc-450 hover:bg-zinc-800 hover:text-sky-400"
                          : "text-slate-400 hover:bg-slate-100 hover:text-[#008dcc]"
                          }`}
                        title="Sửa giai đoạn"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteStep(s.id)}
                        className={`p-1 rounded-md transition-colors cursor-pointer ${isDark
                          ? "text-zinc-450 hover:bg-zinc-800 hover:text-rose-455"
                          : "text-slate-400 hover:bg-slate-100 hover:text-rose-650"
                          }`}
                        title="Xóa giai đoạn"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Modal chỉnh sửa bước — dùng chung editor với wizard tạo quy trình */}
      {stepDraft && (
        <WizardStepEditorModal
          step={stepDraft}
          steps={steps}
          stepIndex={(() => {
            const i = steps.findIndex((s) => s.id === stepDraft.id);
            return i >= 0 ? i : steps.length; // bước mới → coi như nằm cuối
          })()}
          isDark={isDark}
          onClose={() => setStepDraft(null)}
          onSave={saveStepDraft}
        />
      )}

      {confirmState && (
        <ConfirmDialog
          isOpen={confirmState.isOpen}
          title={confirmState.title}
          description={confirmState.description}
          confirmLabel={confirmState.confirmLabel}
          cancelLabel={confirmState.cancelLabel}
          onClose={() => setConfirmState(null)}
          onConfirm={confirmState.onConfirm}
        />
      )}
    </div>
  );
}

// ============ Wizard 2 bước tạo quy trình mới ============
export function WorkflowReader({
  workflow,
  canEdit,
  onBack,
}: {
  workflow: Pick<Workflow, "id" | "name" | "category" | "description" | "steps">;
  canEdit: boolean;
  onBack: () => void;
}) {
  const [selectedStep, setSelectedStep] = useState<WorkflowStep | null>(null);
  const [previewAttachment, setPreviewAttachment] = useState<TaskAttachment | null>(null);
  const [showStageBranches, setShowStageBranches] = useState(false);
  const flowRef = React.useRef<HTMLDivElement>(null);
  const [flowWidth, setFlowWidth] = useState(0);

  useEffect(() => {
    const element = flowRef.current;
    if (!element) return;
    const updateWidth = () => setFlowWidth(element.clientWidth);
    updateWidth();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(updateWidth);
    observer.observe(element);
    return () => observer.disconnect();
  }, [workflow.steps.length]);

  const branchWidth = (step: WorkflowStep, hasNextInRow: boolean) =>
    showStageBranches && step.subTasks?.length ? (hasNextInRow || step === workflow.steps[workflow.steps.length - 1] ? 280 : 218) : 0;
  const rowWidth = (start: number, end: number) => {
    let width = 0;
    for (let index = start; index < end; index++) {
      width += 192;
      const branch = branchWidth(workflow.steps[index], index < end - 1);
      if (branch) width += branch;
      else if (index < end - 1) width += 46;
      if (branch && index === workflow.steps.length - 1) width += 192;
    }
    return width;
  };
  const rowHeight = (start: number, end: number) => Math.max(112, ...workflow.steps.slice(start, end).map((step) => {
    const count = showStageBranches ? step.subTasks?.length || 0 : 0;
    return count ? count * 44 + (count - 1) * 8 : 112;
  }));
  const flowRows: { start: number; end: number; width: number; height: number; offset: number; reverse: boolean }[] = [];
  const availableWidth = Math.max(640, (flowWidth || 948) - 48);
  for (let start = 0; start < workflow.steps.length;) {
    const previousRow = flowRows[flowRows.length - 1];
    const reverse = flowRows.length % 2 === 1;
    // The next row begins at the end of the previous row and travels back across the canvas.
    const anchor = previousRow
      ? previousRow.reverse ? previousRow.offset : previousRow.offset + previousRow.width
      : 0;
    const maxRowWidth = previousRow ? reverse ? anchor : availableWidth - anchor : availableWidth;
    let end = start + 1;
    while (end < workflow.steps.length && rowWidth(start, end + 1) <= maxRowWidth) end++;
    const width = rowWidth(start, end);
    const offset = reverse ? Math.max(0, anchor - width) : anchor;
    flowRows.push({ start, end, width, height: rowHeight(start, end), offset, reverse });
    start = end;
  }

  return (
    <>
      <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-outline-variant bg-surface-container-lowest" id="workflow_tab">
        <div className="mx-5 mt-5 flex flex-wrap items-center gap-3 rounded-2xl border border-[#dce7f4] bg-white px-4 py-3 shadow-sm">
          <button onClick={onBack} className="flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium text-slate-600 hover:bg-[#f1f8fd]">
            <ArrowLeft className="h-4 w-4" /> Danh sách quy trình
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-5">
          <div className="min-w-0">
            <h1 className="sr-only">{workflow.name}</h1>
            {workflow.description && <p className="mb-3 text-pretty text-sm text-on-surface-variant">{workflow.description}</p>}

            {workflow.steps.length === 0 ? (
              <div className="mt-5 rounded-2xl border border-dashed border-[#dce7f4] bg-[#f8fbff] p-8 text-center text-sm font-normal text-slate-500">
                Chưa có bước nào trong quy trình.
              </div>
            ) : (
              <div ref={flowRef} className="relative overflow-x-auto rounded-2xl border border-[#dce7f4] bg-[#f8fbff] p-6" style={{ backgroundImage: "radial-gradient(#d5e4f4 0.8px, transparent 0.8px)", backgroundSize: "20px 20px" }}>
                <button
                  type="button"
                  onClick={() => setShowStageBranches((current) => !current)}
                  aria-label={showStageBranches ? "Ẩn chi tiết giai đoạn con" : "Xem chi tiết giai đoạn con"}
                  aria-pressed={showStageBranches}
                  title={showStageBranches ? "Ẩn giai đoạn con" : "Xem giai đoạn con"}
                  className={`absolute right-3 top-3 z-10 flex size-9 items-center justify-center rounded-xl border bg-surface-container-lowest focus-visible:outline-2 focus-visible:outline-primary ${showStageBranches ? "border-primary text-primary" : "border-outline-variant text-on-surface-variant hover:border-primary hover:text-primary"}`}
                >
                  <Eye className="size-4" aria-hidden="true" />
                </button>
                <div className="flex flex-col items-start py-8">
                {flowRows.map((row, rowIndex) => {
                  const hasNextRow = rowIndex < flowRows.length - 1;
                  const nextRow = flowRows[rowIndex + 1];
                  const lastStep = workflow.steps[row.end - 1];
                  const wrappingBranches = hasNextRow && showStageBranches ? lastStep.subTasks || [] : [];
                  const branchHeight = Math.max(112, wrappingBranches.length * 44 + Math.max(0, wrappingBranches.length - 1) * 8);
                  const branchTop = (row.height - branchHeight) / 2;
                  const branchStackHeight = wrappingBranches.length * 44 + Math.max(0, wrappingBranches.length - 1) * 8;
                  const exitX = row.reverse ? 0 : row.width;
                  const bendX = exitX + (row.reverse ? -24 : 24);
                  const entryX = nextRow ? (nextRow.reverse ? nextRow.offset + nextRow.width : nextRow.offset) - row.offset : 0;
                  const entryY = nextRow ? row.height + 64 + nextRow.height / 2 : 0;
                  const turnCenterX = row.reverse ? 96 : row.width - 96;
                  const turnTargetY = entryY - 58;
                  const connectorLeft = wrappingBranches.length ? Math.min(exitX, bendX, entryX) : turnCenterX - 6;
                  const connectorWidth = wrappingBranches.length ? Math.max(exitX, bendX, entryX) - connectorLeft + 1 : 12;
                  const entryArrow = nextRow?.reverse
                    ? `m${entryX + 5} ${entryY - 5} -5 5 5 5`
                    : `m${entryX - 5} ${entryY - 5} 5 5 -5 5`;
                  return <div key={row.start} data-flow-row data-direction={row.reverse ? "right-to-left" : "left-to-right"} className="relative" style={{ width: row.width, minHeight: row.height, marginBottom: hasNextRow ? 64 : 0, marginLeft: row.offset }}>
                  <ol className={`relative z-10 flex items-center ${row.reverse ? "flex-row-reverse" : ""}`} style={{ minHeight: row.height }}>
                  {workflow.steps.slice(row.start, row.end).map((step, offset) => {
                    const index = row.start + offset;
                    const childStages = step.subTasks || [];
                    const hasNext = index < workflow.steps.length - 1;
                    const hasNextInRow = index < row.end - 1;
                    return (
                      <React.Fragment key={step.id}>
                        <li
                          onClick={() => setSelectedStep(step)}
                          className="flex h-28 w-48 shrink-0 cursor-pointer flex-col justify-center rounded-2xl border border-[#dce7f4] bg-white p-4 shadow-sm transition-all hover:border-[#70d5ff] hover:shadow-md"
                        >
                          <span className="text-[10px] text-[#008dcc]">Bước {index + 1}</span>
                          <h2 className="mt-1 line-clamp-2 text-sm font-medium leading-snug text-slate-800">{step.title || `Bước ${index + 1}`}</h2>
                          {!showStageBranches && childStages.length > 0 && <span className="mt-2 text-[10px] text-slate-500">{childStages.length} giai đoạn con</span>}
                        </li>
                        {showStageBranches && childStages.length > 0 ? (
                          <>
                            <li className="list-none"><WorkflowStageBranch childStages={childStages} stageNumber={index + 1} isDark={false} showOutgoing={hasNextInRow || !hasNext} reverse={row.reverse} /></li>
                            {!hasNext && <li className="flex h-28 w-48 shrink-0 items-center justify-center rounded-2xl border border-[#dce7f4] bg-white text-sm text-slate-700 shadow-sm">Kết thúc</li>}
                          </>
                        ) : hasNextInRow ? (
                          <li className="list-none" aria-hidden="true"><svg width="46" height="112" viewBox="0 0 46 112" fill="none" aria-hidden="true" className="shrink-0"><path d={row.reverse ? "M46 56H0m6-5-6 5 6 5" : "M0 56h46m-6-5 6 5-6 5"} stroke="#00adfc" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg></li>
                        ) : null}
                      </React.Fragment>
                    );
                  })}
                </ol>
                {hasNextRow && <svg className="pointer-events-none absolute top-0 overflow-visible" style={{ left: connectorLeft }} width={connectorWidth} height={entryY + 1} viewBox={`${connectorLeft} 0 ${connectorWidth} ${entryY + 1}`} fill="none" aria-hidden="true">
                  {wrappingBranches.length ? wrappingBranches.map((child, index) => {
                    const childY = branchTop + (branchHeight - branchStackHeight) / 2 + index * 52 + 22;
                    return <g key={child.id} stroke="#00adfc" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                      <path d={`M${exitX} ${childY} H${bendX} V${entryY} H${entryX}`} />
                      <path d={entryArrow} />
                    </g>;
                  }) : <><path d={`M${turnCenterX} ${row.height / 2 + 56} V${turnTargetY}`} stroke="#00adfc" strokeWidth="1.8" strokeLinecap="round" /><path d={`m${turnCenterX - 5} ${turnTargetY - 6} 5 6 5 -6`} stroke="#00adfc" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></>}
                </svg>}
                  </div>;
                })}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
      {selectedStep && (
        <WorkflowStepDetailModal
          step={selectedStep}
          stepIndex={workflow.steps.findIndex((step) => step.id === selectedStep.id)}
          canEdit={canEdit}
          onClose={() => setSelectedStep(null)}
          onPreview={setPreviewAttachment}
        />
      )}
      {previewAttachment && <WorkflowAttachmentPreview attachment={previewAttachment} onClose={() => setPreviewAttachment(null)} />}
    </>
  );
}

function WorkflowStepDetailModal({
  step,
  stepIndex,
  canEdit,
  onClose,
  onPreview,
}: {
  step: WorkflowStep;
  stepIndex: number;
  canEdit: boolean;
  onClose: () => void;
  onPreview: (attachment: TaskAttachment) => void;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4" role="presentation" onClick={onClose}>
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-[#dce7f4] bg-white p-6 shadow-2xl" role="dialog" aria-modal="true" aria-labelledby="workflow-step-detail-title" onClick={(event) => event.stopPropagation()}>
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-normal text-[#008dcc]">Bước {stepIndex + 1}</p>
            <h2 id="workflow-step-detail-title" className="mt-1 text-xl font-medium text-slate-800">{step.title || `Bước ${stepIndex + 1}`}</h2>
          </div>
          <button onClick={onClose} className="rounded-full bg-rose-500 p-2 text-white hover:bg-rose-600" aria-label="Đóng" data-erp-modal-close><X className="h-4 w-4" /></button>
        </div>
        {step.description && <p className="mt-5 whitespace-pre-wrap text-sm leading-6 text-slate-700">{step.description}</p>}
        {step.note && <div className="mt-4 rounded-xl bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-800"><strong>Lưu ý:</strong> {step.note}</div>}
        {step.deliverable && <div className="mt-4 rounded-xl bg-emerald-50 px-4 py-3 text-sm leading-6 text-emerald-800"><strong>Kết quả cần đạt:</strong> {step.deliverable}</div>}
        {!!step.subTasks?.length && <div className="mt-5"><h3 className="text-xs font-medium tracking-wide text-slate-500">Giai đoạn con</h3><ul className="mt-2 space-y-2">{step.subTasks.map((task) => <li key={task.id} className="flex items-center gap-2 text-sm text-slate-700"><span className="h-2 w-2 shrink-0 rounded-full bg-[#00adfc]" />{task.title}</li>)}</ul></div>}
        {!!step.attachments?.length && <div className="mt-5"><h3 className="text-xs font-medium tracking-wide text-slate-500">Tệp đính kèm</h3><div className="mt-2 flex flex-wrap gap-2">{step.attachments.map((attachment) => <button key={attachment.id} type="button" onClick={() => onPreview(attachment)} className="flex items-center gap-1 rounded-lg bg-slate-100 px-3 py-2 text-xs font-medium text-sky-600 hover:bg-sky-50"><ExternalLink className="h-3.5 w-3.5" />Xem preview: {attachment.name}</button>)}</div></div>}
      </div>
    </div>
  );
}

function WorkflowAttachmentPreview({ attachment, onClose }: { attachment: TaskAttachment; onClose: () => void }) {
  const containerRef = React.useRef<HTMLDivElement>(null);
  const [docxError, setDocxError] = useState(false);
  const type = (attachment.type || "").toLowerCase(); const name = (attachment.name || attachment.url).toLowerCase(); const extension = name.split("?")[0].split(".").pop() || "";
  const isImage = type === "image" || type.startsWith("image/") || ["jpg", "jpeg", "png", "gif", "webp", "bmp", "svg"].includes(extension); const isVideo = type === "video" || type.startsWith("video/") || ["mp4", "webm", "mov"].includes(extension); const isAudio = type === "audio" || type.startsWith("audio/") || ["mp3", "wav", "ogg", "m4a", "aac"].includes(extension); const isPdf = type.includes("pdf") || extension === "pdf"; const isDocx = extension === "docx" || type.includes("wordprocessingml");
  const isOffice = ["doc", "xls", "xlsx", "ppt", "pptx"].includes(extension) || /word|excel|sheet|presentation/.test(type);
  const accessToken = getAccessToken() || "";
  const downloadUrl = `/api/v1/media/download?url=${encodeURIComponent(attachment.url)}&filename=${encodeURIComponent(attachment.name || "tai-lieu-quy-trinh")}&token=${encodeURIComponent(accessToken)}`; const previewUrl = `${downloadUrl}&inline=true`;
  useEffect(() => { const fn = (e: KeyboardEvent) => e.key === "Escape" && onClose(); document.addEventListener("keydown", fn); return () => document.removeEventListener("keydown", fn); }, [onClose]);
  useEffect(() => { if (!isDocx || !containerRef.current) return; let cancelled = false; void fetch(attachment.url).then((r) => r.ok ? r.blob() : Promise.reject(new Error("download failed"))).then((blob) => !cancelled && containerRef.current && renderAsync(blob, containerRef.current, undefined, { className: "docx-preview" })).catch(() => !cancelled && setDocxError(true)); return () => { cancelled = true; }; }, [attachment.url, isDocx]);
  return <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4" role="presentation" onClick={onClose}><div className="w-full max-w-5xl rounded-2xl bg-white p-5 shadow-2xl max-h-[90dvh] overflow-y-auto overscroll-contain" role="dialog" aria-modal="true" aria-label="Preview tệp" onClick={(event) => event.stopPropagation()}><div className="flex items-center justify-between gap-3"><h2 className="truncate text-base font-medium text-slate-800">{attachment.name}</h2><button type="button" onClick={onClose} aria-label="Đóng preview" className="rounded-lg px-2 py-1 text-xl text-slate-400 hover:bg-slate-100">×</button></div><div className="mt-4 flex min-h-48 max-h-[70vh] items-center justify-center overflow-auto rounded-xl bg-slate-100 p-4">{isImage && <img src={attachment.url} alt={attachment.name} className="max-h-[65vh] max-w-full object-contain" />}{isVideo && <video src={attachment.url} controls className="max-h-[65vh] max-w-full" />}{isAudio && <audio src={attachment.url} controls />}{isPdf && <iframe src={previewUrl} className="h-[65vh] w-full border-0 bg-white" title={attachment.name} />}{isDocx && !docxError && <div ref={containerRef} className="w-full bg-white p-4" />}{isOffice && !isPdf && !isDocx && <iframe src={`https://docs.google.com/gview?url=${encodeURIComponent(attachment.url)}&embedded=true`} className="h-[65vh] w-full border-0 bg-white" title={attachment.name} />}{!isImage && !isVideo && !isAudio && !isPdf && !isOffice && <PreviewFallback downloadUrl={downloadUrl} />}{docxError && <PreviewFallback downloadUrl={downloadUrl} />}</div><div className="mt-4 flex justify-end gap-2"><a href={downloadUrl} target="_blank" rel="noreferrer" className="rounded-lg bg-[#00adfc] px-3 py-2 text-xs font-medium text-white">Tải xuống</a><button type="button" onClick={onClose} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-600">Đóng</button></div></div></div>;
}
function PreviewFallback({ downloadUrl }: { downloadUrl: string }) { return <div className="text-center text-sm text-slate-600"><p>Không thể xem trước trực tiếp loại tệp này.</p><a href={downloadUrl} target="_blank" rel="noreferrer" className="mt-3 inline-flex rounded-lg bg-[#00adfc] px-3 py-2 font-medium text-white">Mở tệp</a></div>; }
function NewWorkflowWizard({
  initialData,
  categoryOptions,
  newlyCreatedCategory,
  onOpenCategoryDialog,
  onClose,
  onSubmit,
}: {
  initialData?: {
    name: string;
    category: string;
    description: string;
    steps: WorkflowStep[];
  };
  categoryOptions: { value: string; label: string }[];
  newlyCreatedCategory: string;
  onOpenCategoryDialog: () => void;
  onClose: () => void;
  onSubmit: (data: {
    name: string;
    category: string;
    description: string;
    steps: WorkflowStep[];
  }) => void | Promise<void>;
}) {
  const [step, setStep] = useState<1 | 2>(1);
  const [name, setName] = useState(initialData?.name || "Quy trình mới");
  const [category, setCategory] = useState(initialData?.category || "");
  useEffect(() => {
    if (newlyCreatedCategory) setCategory(newlyCreatedCategory);
  }, [newlyCreatedCategory]);
  const [description, setDescription] = useState(initialData?.description || "");
  const [steps, setSteps] = useState<WorkflowStep[]>(initialData?.steps || []);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const diagramRef = React.useRef<HTMLDivElement>(null);
  const [diagramWidth, setDiagramWidth] = useState(0);
  const [isPanning, setIsPanning] = useState(false);
  const [panStart, setPanStart] = useState({ x: 0, y: 0 });
  const [activeTab, setActiveTab] = useState<"diagram" | "list">("list");

  useEffect(() => {
    if (step !== 2 || !diagramRef.current) return;
    const element = diagramRef.current;
    const updateWidth = () => setDiagramWidth(element.clientWidth);
    updateWidth();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(updateWidth);
    observer.observe(element);
    return () => observer.disconnect();
  }, [step]);


  const handleMouseDown = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest(".canvas-node") || (e.target as HTMLElement).closest("button")) {
      return;
    }
    if (e.button !== 0) return;
    setIsPanning(true);
    setPanStart({ x: e.clientX - pan.x, y: e.clientY - pan.y });
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!isPanning) return;
    setPan({
      x: e.clientX - panStart.x,
      y: e.clientY - panStart.y
    });
  };

  const handleMouseUpOrLeave = () => {
    setIsPanning(false);
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    if ((e.target as HTMLElement).closest(".canvas-node") || (e.target as HTMLElement).closest("button")) {
      return;
    }
    if (e.touches.length !== 1) return;
    setIsPanning(true);
    const touch = e.touches[0];
    setPanStart({ x: touch.clientX - pan.x, y: touch.clientY - pan.y });
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (!isPanning) return;
    if (e.touches.length !== 1) return;
    const touch = e.touches[0];
    setPan({
      x: touch.clientX - panStart.x,
      y: touch.clientY - panStart.y
    });
  };

  const handleTouchEnd = () => {
    setIsPanning(false);
  };


  const handleZoom = (factor: number) => {
    setZoom((prev) => Math.min(Math.max(prev * factor, 0.5), 2));
  };
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [expandedStageId, setExpandedStageId] = useState<string | null>(null);
  const [showStageBranches, setShowStageBranches] = useState(false);
  const [showGuide, setShowGuide] = useState(false);
  const [dragId, setDragId] = useState<string | null>(null);
  const [dropTargetId, setDropTargetId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [editingStep, setEditingStep] = useState<WorkflowStep | null>(null);
  const isEditing = Boolean(initialData);

  // Check if dark mode is active in the document element
  const [isDarkTheme, setIsDarkTheme] = useState(() =>
    document.documentElement.classList.contains("dark")
  );

  useEffect(() => {
    // Observe class changes on documentElement to dynamically toggle theme
    const observer = new MutationObserver(() => {
      setIsDarkTheme(document.documentElement.classList.contains("dark"));
    });
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class"],
    });
    return () => observer.disconnect();
  }, []);

  const isDark = isDarkTheme;

  const addStage = () => {
    const s: WorkflowStep = {
      id: genId("step"),
      title: `Giai đoạn ${steps.length + 1}`,
      description: "",
      assigneeUid: "",
      assignee: "",
      // Mặc định 1 ngày làm việc để quy trình mới luôn tính được lịch giao việc
      estDays: 1,
      deliverable: "",
      note: "",
    };
    setSteps((prev) => [...prev, s]);
    setSelectedId(s.id);
  };

  const deleteStep = (id: string) => {
    setSteps((prev) => prev.filter((s) => s.id !== id));
    if (selectedId === id) setSelectedId(null);
    if (expandedStageId === id) setExpandedStageId(null);
  };

  const toggleStageDetails = (id: string) => {
    setSelectedId(id);
    setExpandedStageId((current) => current === id ? null : id);
  };

  const reorder = (targetId: string) => {
    if (!dragId || dragId === targetId) return;
    setSteps((prev) => {
      const arr = [...prev];
      const from = arr.findIndex((s) => s.id === dragId);
      const to = arr.findIndex((s) => s.id === targetId);
      if (from < 0 || to < 0) return prev;
      const [moved] = arr.splice(from, 1);
      arr.splice(to, 0, moved);
      return arr;
    });
    setDragId(null);
  };

  const moveStep = (id: string, direction: -1 | 1) => {
    setSteps((prev) => {
      const arr = [...prev];
      const idx = arr.findIndex((s) => s.id === id);
      if (idx < 0) return prev;
      const nextIdx = idx + direction;
      if (nextIdx < 0 || nextIdx >= arr.length) return prev;
      const [moved] = arr.splice(idx, 1);
      arr.splice(nextIdx, 0, moved);
      return arr;
    });
  };


  const goNext = () => {
    if (!name.trim()) {
      toast.error("Vui lòng nhập tên quy trình.");
      return;
    }
    setStep(2);
  };

  const handleFinish = async () => {
    if (steps.length === 0) {
      toast.error("Hãy thêm ít nhất một giai đoạn công việc.");
      return;
    }
    if (steps.some((s) => !s.title.trim())) {
      toast.error("Mỗi bước cần có tên.");
      return;
    }
    setSubmitting(true);
    try {
      await onSubmit({ name, category, description, steps });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-3 sm:p-5"
      onClick={onClose}
    >
      <div
        className={`flex max-h-[94dvh] w-full flex-col overflow-hidden rounded-[22px] shadow-[0_28px_90px_rgba(24,46,85,0.25)] transition-all duration-300 ${step === 2 ? "max-w-[1380px]" : "max-w-4xl"
          } ${isDark
            ? "bg-[#121212] border border-zinc-800 text-zinc-100"
            : "bg-white border border-[#dce7f4] text-slate-850"
          }`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header + Title */}
        <div
          className={`flex items-center justify-between border-b px-5 py-4 sm:px-7 transition-colors ${isDark ? "bg-[#181818] border-zinc-800" : "bg-white border-[#e4edf7]"
            }`}
        >
          <div className="flex min-w-0 items-center gap-3">
            <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${isDark ? "bg-sky-950/60" : "bg-[#e8f7ff]"}`}>
              <WorkflowIcon className="h-5 w-5 text-[#00adfc]" />
            </span>
            <div className="min-w-0">
              <h3 className={`text-lg font-semibold leading-tight ${isDark ? "text-zinc-100" : "text-slate-900"}`}>
                {isEditing ? "Sửa quy trình" : "Tạo quy trình mới"}
              </h3>
              <p className={`mt-0.5 text-xs ${isDark ? "text-zinc-400" : "text-slate-500"}`}>
                Thiết kế luồng công việc phù hợp với cách vận hành của bạn
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng popup quy trình"
            className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full bg-rose-500 text-white shadow-sm transition-colors hover:bg-rose-600"
           data-erp-modal-close>
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Các bước thiết lập hiện có */}
        <div className={`flex flex-wrap items-center gap-2 border-b px-5 py-2.5 sm:px-7 ${isDark ? "border-zinc-800 bg-[#181818]" : "border-[#e4edf7] bg-[#f8fbff]"}`}>
            {[
              { n: 1, label: "Thông tin quy trình" },
              { n: 2, label: "Thiết lập giai đoạn" },
            ].map((s, i) => (
              <React.Fragment key={s.n}>
                <div className={`flex items-center gap-2 rounded-full px-2.5 py-1.5 ${step === s.n ? (isDark ? "bg-sky-950/50" : "bg-[#e8f7ff]") : ""}`}>
                  <span
                    className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-medium ${step >= (s.n as 1 | 2) ? "bg-[#00adfc] text-white" : isDark ? "bg-zinc-700 text-zinc-300" : "bg-[#e0e9f4] text-slate-600"
                      }`}
                  >
                    {s.n}
                  </span>
                  <span className={`text-xs font-medium ${step === s.n ? "text-[#008dcc]" : isDark ? "text-zinc-400" : "text-slate-500"}`}>
                    {s.label}
                  </span>
                </div>
                {i === 0 && <ChevronRight className="h-4 w-4 text-slate-400" aria-hidden="true" />}
              </React.Fragment>
            ))}
        </div>


        {/* Mobile View Toggle Tabs for Step 2 */}
        {step === 2 && (
          <div className={`flex md:hidden border-b p-2 gap-2 transition-colors ${
            isDark ? "bg-[#181818] border-zinc-800" : "bg-slate-50 border-gray-200"
          }`}>
            <button
              type="button"
              onClick={() => setActiveTab("diagram")}
              className={`flex-1 py-1.5 text-xs font-medium rounded-xl transition-all ${
                activeTab === "diagram"
                  ? "bg-[#00adfc] text-white shadow-xs"
                  : isDark
                    ? "text-zinc-400 hover:bg-zinc-800"
                    : "text-slate-500 hover:bg-gray-105"
              }`}
            >
              Sơ đồ quy trình
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("list")}
              className={`flex-1 py-1.5 text-xs font-medium rounded-xl transition-all ${
                activeTab === "list"
                  ? "bg-[#00adfc] text-white shadow-xs"
                  : isDark
                    ? "text-zinc-400 hover:bg-zinc-800"
                    : "text-slate-500 hover:bg-gray-105"
              }`}
            >
              Danh sách ({steps.length})
            </button>
          </div>
        )}

        {/* ---- BƯỚC 1: Thông tin ---- */}
        {step === 1 && (
          <div className="flex-1 space-y-4 overflow-y-auto p-6">
            <div>
              <label className="flex items-center gap-1.5 text-sm font-normal text-slate-700">
                <FileText className="h-4 w-4" /> Tên quy trình
              </label>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ví dụ: Hướng dẫn nhân viên mới"
                className="mt-1.5 w-full rounded-xl border border-[#dce7f4] px-4 py-2.5 text-sm font-normal outline-none transition-all focus:border-[#00adfc] focus:ring-2 focus:ring-[#00adfc]/10"
              />
            </div>
            <div>
              <label className="flex items-center gap-1.5 text-sm font-normal text-slate-700">
                <Layers className="h-4 w-4" /> Nhóm / phân loại
              </label>
              <div className="mt-1.5 flex items-center gap-2 text-sm font-normal">
                <HrFormSelect value={category} onChange={setCategory} label="Nhóm / phân loại" options={categoryOptions} />
                <button type="button" onClick={onOpenCategoryDialog} aria-label="Tạo nhãn phân loại" title="Tạo nhãn" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#bceaff] bg-[#f0faff] text-[#008dcc] hover:bg-[#e3f6ff]">
                  <Plus className="h-4 w-4" />
                </button>
              </div>
            </div>
            <div>
              <label className="flex items-center gap-1.5 text-sm font-normal text-slate-700">
                <Info className="h-4 w-4" /> Ghi chú / mô tả quy trình
              </label>
              <textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                rows={3}
                placeholder="Mục tiêu, phạm vi áp dụng, lưu ý chung của quy trình…"
                className="mt-1.5 w-full resize-none rounded-xl border border-[#dce7f4] px-4 py-2.5 text-sm font-normal outline-none transition-all focus:border-[#00adfc] focus:ring-2 focus:ring-[#00adfc]/10"
              />
            </div>
          </div>
        )}

        {/* ---- BƯỚC 2: Thiết lập giai đoạn theo snake layout ---- */}
        {step === 2 && (
          <div className="flex min-h-0 flex-1 flex-col md:flex-row">
            {/* Flowchart workspace (Left Column) */}
            <div
              ref={diagramRef}
              onDragOver={(e) => {
                e.preventDefault();
              }}
              onDrop={(e) => {
                const data = e.dataTransfer.getData("text/plain");
                if (data === "new-step") {
                  addStage();
                }
              }}
              onMouseDown={handleMouseDown}
              onMouseMove={handleMouseMove}
              onMouseUp={handleMouseUpOrLeave}
              onMouseLeave={handleMouseUpOrLeave}
              onTouchStart={handleTouchStart}
              onTouchMove={handleTouchMove}
              onTouchEnd={handleTouchEnd}
              className={`flex-1 overflow-hidden items-center justify-center min-h-[480px] relative border-r transition-colors touch-none ${
                isPanning ? "cursor-grabbing" : "cursor-grab"
              } ${isDark ? "bg-[#141414] border-zinc-800/80" : "bg-[#f8fbff] border-[#dce7f4]"} ${
                activeTab === "diagram" ? "flex" : "hidden md:flex"
              }`}
              style={{
                backgroundImage: isDark
                  ? "radial-gradient(#334155 0.8px, transparent 0.8px)"
                  : "radial-gradient(#d5e4f4 0.8px, transparent 0.8px)",
                backgroundSize: "20px 20px",
              }}
            >
              {/* Điều khiển sơ đồ */}
              <div className="absolute top-4 left-4 z-20 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowStageBranches((current) => !current)}
                  aria-label={showStageBranches ? "Ẩn chi tiết giai đoạn con" : "Xem chi tiết giai đoạn con"}
                  aria-pressed={showStageBranches}
                  className={`flex h-9 cursor-pointer items-center gap-1.5 rounded-xl border px-3 text-xs font-medium shadow-sm transition-colors focus-visible:outline-2 focus-visible:outline-primary ${showStageBranches
                    ? isDark ? "border-sky-500 bg-sky-950 text-sky-300" : "border-primary bg-[#e8f7ff] text-[#007eb8]"
                    : isDark ? "border-zinc-700 bg-[#1f1f1f] text-zinc-300 hover:border-sky-500/60 hover:text-sky-400" : "border-outline-variant bg-surface-container-lowest text-on-surface-variant hover:border-primary hover:text-primary"}`}
                >
                  <Eye className="size-4 shrink-0" aria-hidden="true" />
                  <span>{showStageBranches ? "Ẩn giai đoạn con" : "Xem giai đoạn con"}</span>
                </button>
              </div>

              {steps.length === 0 ? (
                <div className={`text-center transition-colors ${isDark ? "text-zinc-400" : "text-slate-400"}`}>
                  <WorkflowIcon className={`mx-auto mb-3 size-10 ${isDark ? "text-zinc-700" : "text-slate-300"}`} aria-hidden="true" />
                  <p className="text-xs font-medium">Chưa có giai đoạn nào</p>
                  <p className={`mt-1 text-[11px] ${isDark ? "text-zinc-500" : "text-slate-400"}`}>
                    Nhấn “Thêm giai đoạn” ở danh sách bên phải để bắt đầu.
                  </p>
                </div>
              ) : (
                <div
                  className="flex w-max min-w-max select-none flex-col px-16 pb-16 pt-20"
                  style={{
                    transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
                    transformOrigin: "center center",
                    transition: isPanning ? "none" : "transform 0.15s ease-out",
                  }}
                >
                  {(() => {
                    const rowWidth = (start: number, end: number) => (end - start) * 192 + Math.max(0, end - start - 1) * 46;
                    const availableWidth = Math.max(906, (diagramWidth || 1100) - 128);
                    const rows: { start: number; end: number; width: number; offset: number; reverse: boolean }[] = [];
                    if (showStageBranches) {
                      rows.push({ start: 0, end: steps.length, width: rowWidth(0, steps.length), offset: 0, reverse: false });
                    } else {
                      for (let start = 0; start < steps.length;) {
                        const previousRow = rows[rows.length - 1];
                        const reverse = rows.length % 2 === 1;
                        const anchor = previousRow ? previousRow.reverse ? previousRow.offset : previousRow.offset + previousRow.width : 0;
                        const maxRowWidth = previousRow ? reverse ? anchor : availableWidth - anchor : availableWidth;
                        let end = start + 1;
                        while (end < steps.length && rowWidth(start, end + 1) <= maxRowWidth) end++;
                        const width = rowWidth(start, end);
                        rows.push({ start, end, width, offset: reverse ? Math.max(0, anchor - width) : anchor, reverse });
                        start = end;
                      }
                    }

                    const EDIT_NODE_HEIGHT = 144;
                    const EDIT_ROW_GAP = 64;

                    return rows.map((row, rowIndex) => (
                      <div key={row.start} data-edit-flow-row data-direction={row.reverse ? "right-to-left" : "left-to-right"} className="relative" style={{ width: showStageBranches ? undefined : row.width, minHeight: EDIT_NODE_HEIGHT, marginLeft: row.offset, marginBottom: rowIndex < rows.length - 1 ? EDIT_ROW_GAP : 0 }}>
                        <div className={`relative z-10 flex items-center ${row.reverse ? "flex-row-reverse" : ""}`}>
                        {steps.slice(row.start, row.end).map((s, cellIndex) => {
                          const idx = row.start + cellIndex;
                          const isSelected = selectedId === s.id;
                          const isExpanded = showStageBranches;
                          const childStages = s.subTasks || [];
                          const hasNextInRow = idx < row.end - 1;

                          return (
                            <React.Fragment key={s.id}>
                              {/* Node Card */}
                              <div
                                draggable
                                onClick={() => setSelectedId(s.id)}
                                onDoubleClick={() => {
                                  setSelectedId(s.id);
                                  setEditingStep(s);
                                }}
                                onDragStart={(e) => {
                                  e.dataTransfer.setData("text/plain", `workflow-step:${s.id}`);
                                  e.dataTransfer.effectAllowed = "move";
                                  setDragId(s.id);
                                  setSelectedId(s.id);
                                }}
                                onDragOver={(e) => {
                                  if (!dragId || dragId === s.id) return;
                                  e.preventDefault();
                                  e.stopPropagation();
                                  e.dataTransfer.dropEffect = "move";
                                  setDropTargetId(s.id);
                                }}
                                onDragLeave={(e) => {
                                  if (!e.currentTarget.contains(e.relatedTarget as Node)) setDropTargetId(null);
                                }}
                                onDrop={(e) => {
                                  if (!dragId) return;
                                  e.preventDefault();
                                  e.stopPropagation();
                                  reorder(s.id);
                                  setDropTargetId(null);
                                }}
                                onDragEnd={() => {
                                  setDragId(null);
                                  setDropTargetId(null);
                                }}
                                title="Kéo thả để đổi thứ tự hoặc nhấp đúp để chỉnh sửa"
                                className={`canvas-node relative flex h-36 w-48 shrink-0 cursor-grab flex-col justify-center overflow-hidden rounded-2xl border p-4 text-left shadow-sm transition-[border-color,box-shadow,opacity] duration-200 active:cursor-grabbing ${dragId === s.id ? "opacity-50" : ""} ${dropTargetId === s.id ? "ring-2 ring-primary ring-offset-2" : ""} ${
                                  isSelected
                                    ? isDark
                                      ? "border-sky-500 bg-sky-950/20 ring-2 ring-sky-500/20"
                                      : "border-primary bg-surface-container-lowest ring-2 ring-primary/15 shadow-md"
                                    : isDark
                                      ? "border-zinc-700 bg-zinc-900/70 hover:border-zinc-500 hover:bg-zinc-800/80"
                                      : "border-outline-variant bg-surface-container-lowest hover:border-primary/60 hover:shadow-md"
                                }`}
                              >
                                <span className={`text-[11px] font-medium leading-tight tabular-nums ${isDark ? "text-sky-400" : "text-[#008dcc]"}`}>Bước {idx + 1}</span>

                                <h4
                                  className={`mt-1 line-clamp-2 text-sm font-medium leading-snug transition-colors ${
                                    isSelected
                                      ? isDark
                                        ? "text-sky-400"
                                        : "text-sky-700"
                                      : isDark
                                        ? "text-zinc-100"
                                        : "text-on-surface"
                                  }`}
                                >
                                  {s.title || "(Chưa đặt tên)"}
                                </h4>

                                {s.description && (
                                  <p className={`mt-1 line-clamp-2 text-pretty text-xs leading-snug ${isDark ? "text-zinc-400" : "text-on-surface-variant"}`}>
                                    {s.description}
                                  </p>
                                )}
                                {childStages.length > 0 && !isExpanded && (
                                  <span className={`mt-2 inline-flex w-fit items-center rounded-md px-1.5 py-0.5 text-[10px] font-medium leading-tight tabular-nums ${isDark ? "bg-sky-950/70 text-sky-300" : "bg-[#eff8ff] text-[#007eb8]"}`}>
                                    {childStages.length} giai đoạn con
                                  </span>
                                )}
                              </div>
                              {isExpanded && childStages.length > 0 ? (
                                <>
                                  <WorkflowStageBranch childStages={childStages} stageNumber={idx + 1} isDark={isDark} reverse={row.reverse} />
                                  {!hasNextInRow && (
                                    <div className={`canvas-node flex h-36 w-48 shrink-0 items-center justify-center rounded-2xl border text-sm shadow-sm ${isDark ? "border-zinc-700 bg-zinc-900 text-zinc-200" : "border-outline-variant bg-surface-container-lowest text-on-surface-variant"}`}>
                                      Kết thúc
                                    </div>
                                  )}
                                </>
                              ) : hasNextInRow ? (
                                <svg width="46" height="112" viewBox="0 0 46 112" fill="none" aria-hidden="true" className="shrink-0">
                                  <path d={row.reverse ? "M46 56H0m6-5-6 5 6 5" : "M0 56h46m-6-5 6 5-6 5"} stroke={isDark ? "#38bdf8" : "#00adfc"} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                                </svg>
                              ) : null}
                            </React.Fragment>
                          );
                        })}
                        </div>
                        {rowIndex < rows.length - 1 && (() => {
                          const turnCenterX = row.reverse ? 96 : row.width - 96;
                          const turnTargetY = EDIT_NODE_HEIGHT + EDIT_ROW_GAP - 2;
                          const turnSvgHeight = turnTargetY + 2;
                          return <svg className="pointer-events-none absolute top-0 overflow-visible" style={{ left: turnCenterX - 6 }} width="12" height={turnSvgHeight} viewBox={`${turnCenterX - 6} 0 12 ${turnSvgHeight}`} fill="none" aria-hidden="true">
                            <path d={`M${turnCenterX} ${EDIT_NODE_HEIGHT} V${turnTargetY}`} stroke={isDark ? "#38bdf8" : "#00adfc"} strokeWidth="1.8" strokeLinecap="round" />
                            <path d={`m${turnCenterX - 5} ${turnTargetY - 6} 5 6 5 -6`} stroke={isDark ? "#38bdf8" : "#00adfc"} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                          </svg>;
                        })()}
                      </div>
                    ));
                  })()}
                </div>
              )}

              {/* Zoom Controls */}
              {steps.length > 0 && (
                <div className={`absolute right-4 top-4 z-20 flex items-center gap-1 rounded-xl border p-1 shadow-sm ${isDark ? "border-zinc-700 bg-[#1f1f1f]" : "border-outline-variant bg-surface-container-lowest"}`}>
                  <button
                    type="button"
                    onClick={() => handleZoom(0.85)}
                    aria-label="Thu nhỏ sơ đồ"
                    className={`flex size-8 cursor-pointer items-center justify-center rounded-lg text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-primary ${
                      isDark ? "text-zinc-300 hover:bg-zinc-800" : "text-on-surface-variant hover:bg-slate-100 hover:text-on-surface"
                    }`}
                    title="Thu nhỏ"
                  >
                    -
                  </button>
                  <button
                    type="button"
                    onClick={() => { setPan({ x: 0, y: 0 }); setZoom(1); }}
                    aria-label="Đặt lại tỷ lệ thu phóng 100%"
                    className={`flex h-8 cursor-pointer items-center justify-center rounded-lg px-2.5 text-xs font-medium tabular-nums transition-colors focus-visible:outline-2 focus-visible:outline-primary ${
                      isDark ? "text-zinc-300 hover:bg-zinc-800" : "text-on-surface-variant hover:bg-slate-100 hover:text-on-surface"
                    }`}
                    title="Đặt lại 100%"
                  >
                    {Math.round(zoom * 100)}%
                  </button>
                  <button
                    type="button"
                    onClick={() => handleZoom(1.15)}
                    aria-label="Phóng to sơ đồ"
                    className={`flex size-8 cursor-pointer items-center justify-center rounded-lg text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-primary ${
                      isDark ? "text-zinc-300 hover:bg-zinc-800" : "text-on-surface-variant hover:bg-slate-100 hover:text-on-surface"
                    }`}
                    title="Phóng to"
                  >
                    +
                  </button>
                </div>
              )}
            </div>

            {/* Sidebar list layout (Right Column) */}
            <div
              className={`w-full md:w-[360px] flex flex-col border-l transition-colors duration-200 ${
                isDark ? "bg-[#1a1a1a] border-zinc-800" : "bg-surface-container-lowest border-outline-variant"
              } ${activeTab === "list" ? "flex" : "hidden md:flex"}`}
            >
              <div
                className={`flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3 transition-colors duration-200 ${isDark ? "bg-[#1d1d1d] border-zinc-800/85" : "bg-surface-container-lowest border-outline-variant"
                  }`}
              >
                <div className="flex items-center gap-1.5">
                  <h4 className={`text-sm font-semibold ${isDark ? "text-zinc-100" : "text-on-surface"}`}>
                    Danh sách giai đoạn <span className={`font-normal tabular-nums ${isDark ? "text-zinc-400" : "text-on-surface-variant"}`}>({steps.length})</span>
                  </h4>
                  <button
                    type="button"
                    onClick={() => setShowGuide((prev) => !prev)}
                    aria-label={showGuide ? "Ẩn hướng dẫn thao tác" : "Xem hướng dẫn thao tác"}
                    aria-expanded={showGuide}
                    aria-controls="workflow-stage-guide"
                    title="Hướng dẫn thao tác"
                    className={`flex size-6 cursor-pointer items-center justify-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-primary ${showGuide
                      ? isDark ? "bg-sky-950 text-sky-400" : "bg-[#e8f7ff] text-[#007eb8]"
                      : isDark ? "text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200" : "text-on-surface-variant hover:bg-slate-100 hover:text-on-surface"}`}
                  >
                    <Info className="size-3.5" aria-hidden="true" />
                  </button>
                </div>
                <button
                  type="button"
                  onClick={addStage}
                  className="flex cursor-pointer items-center gap-1.5 rounded-xl bg-[#00adfc] px-3 py-2 text-xs font-medium text-white shadow-sm transition-colors hover:bg-[#0097df] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                >
                  <Plus className="size-4" aria-hidden="true" /> Thêm giai đoạn
                </button>
              </div>

              {showGuide && (
                <div
                  id="workflow-stage-guide"
                  className={`border-b px-4 py-2.5 text-[11px] leading-relaxed ${isDark ? "border-zinc-800 bg-zinc-900/80 text-zinc-300" : "border-outline-variant bg-[#f1f8ff] text-slate-600"}`}
                >
                  <p>• Kéo thả hoặc dùng mũi tên lên/xuống để sắp xếp thứ tự giai đoạn.</p>
                  <p>• Nhấp đúp vào thẻ trên sơ đồ hoặc bấm biểu tượng bút để chỉnh sửa.</p>
                  <p>• Bấm vào giai đoạn hoặc bật “Xem giai đoạn con” để xem các nhánh con.</p>
                </div>
              )}

              {/* Sidebar scrollable list */}
              <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3.5">
                {steps.length === 0 ? (
                  <p className={`rounded-2xl border border-dashed px-4 py-8 text-center text-xs ${isDark ? "border-zinc-700 text-zinc-400" : "border-outline-variant text-on-surface-variant"}`}>Chưa có giai đoạn. Nhấn “Thêm giai đoạn” để bắt đầu.</p>
                ) : (
                  steps.map((s, i) => {
                    const childCount = s.subTasks?.length || 0;
                    const stageLabel = s.title || `Giai đoạn ${i + 1}`;
                    return (
                    <React.Fragment key={s.id}>
                    <div
                      draggable
                      onDragStart={(e) => {
                        e.dataTransfer.setData("text/plain", `workflow-step:${s.id}`);
                        e.dataTransfer.effectAllowed = "move";
                        setDragId(s.id);
                      }}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={() => reorder(s.id)}
                      onDragEnd={() => setDragId(null)}
                      className={`flex items-center gap-2 rounded-2xl border px-2.5 py-2.5 transition-colors cursor-pointer ${selectedId === s.id
                        ? isDark
                          ? "border-sky-500/80 bg-sky-950/15"
                          : "border-primary bg-[#f2faff]"
                        : isDark
                          ? "border-zinc-800 bg-[#242424] hover:bg-[#2e2e2e]"
                          : "border-outline-variant bg-surface-container-lowest hover:bg-[#f8fbff]"
                        }`}
                      onClick={() => toggleStageDetails(s.id)}
                      role="button"
                      tabIndex={0}
                      aria-expanded={expandedStageId === s.id}
                      onKeyDown={(e) => {
                        if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
                          e.preventDefault();
                          toggleStageDetails(s.id);
                        }
                      }}
                    >
                      <GripVertical
                        aria-hidden="true"
                        className={`size-4 shrink-0 cursor-grab transition-colors ${isDark ? "text-zinc-500 hover:text-zinc-300" : "text-slate-400 hover:text-slate-600"}`}
                      />
                      <span className={`flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-medium tabular-nums ${isDark ? "bg-zinc-700 text-zinc-200" : "bg-[#e9f0f8] text-slate-700"}`}>
                        {i + 1}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <p className={`truncate text-xs font-medium ${isDark ? "text-zinc-100" : "text-on-surface"}`}>{s.title || "(Chưa đặt tên)"}</p>
                          {childCount > 0 && (
                            <span className={`shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-medium tabular-nums ${isDark ? "bg-sky-950/70 text-sky-300" : "bg-[#eff8ff] text-[#007eb8]"}`}>
                              {childCount} con
                            </span>
                          )}
                        </div>
                        {s.description && <p className={`mt-0.5 truncate text-[11px] ${isDark ? "text-zinc-400" : "text-on-surface-variant"}`}>{s.description}</p>}
                      </div>
                      <div className="flex shrink-0 items-center gap-0.5" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          onClick={() => moveStep(s.id, -1)}
                          disabled={i === 0}
                          aria-label={`Chuyển ${stageLabel} lên`}
                          className={`flex size-6 cursor-pointer items-center justify-center rounded-md transition-colors focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-25 ${isDark ? "text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100" : "text-slate-400 hover:bg-slate-100 hover:text-slate-700"}`}
                          title="Chuyển lên"
                        >
                          <ArrowUp className="size-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => moveStep(s.id, 1)}
                          disabled={i === steps.length - 1}
                          aria-label={`Chuyển ${stageLabel} xuống`}
                          className={`flex size-6 cursor-pointer items-center justify-center rounded-md transition-colors focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-25 ${isDark ? "text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100" : "text-slate-400 hover:bg-slate-100 hover:text-slate-700"}`}
                          title="Chuyển xuống"
                        >
                          <ArrowDown className="size-3.5" aria-hidden="true" />
                        </button>
                        <span className={`mx-0.5 h-3.5 w-px ${isDark ? "bg-zinc-700" : "bg-outline-variant"}`} aria-hidden="true" />
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedId(s.id);
                            setEditingStep(s);
                          }}
                          aria-label={`Sửa ${stageLabel}`}
                          className={`flex size-6 cursor-pointer items-center justify-center rounded-md transition-colors focus-visible:outline-2 focus-visible:outline-primary ${isDark
                            ? "text-zinc-400 hover:bg-zinc-800 hover:text-sky-400"
                            : "text-slate-400 hover:bg-slate-100 hover:text-[#008dcc]"
                            }`}
                          title="Sửa giai đoạn"
                        >
                          <Pencil className="size-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            deleteStep(s.id);
                          }}
                          aria-label={`Xóa ${stageLabel}`}
                          className={`flex size-6 cursor-pointer items-center justify-center rounded-md transition-colors focus-visible:outline-2 focus-visible:outline-primary ${isDark
                            ? "text-zinc-400 hover:bg-zinc-800 hover:text-rose-400"
                            : "text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                            }`}
                          title="Xóa giai đoạn"
                        >
                          <Trash2 className="size-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleStageDetails(s.id)}
                          className={`flex size-6 cursor-pointer items-center justify-center rounded-md transition-colors focus-visible:outline-2 focus-visible:outline-primary ${expandedStageId === s.id ? "text-[#008dcc]" : isDark ? "text-zinc-400 hover:bg-zinc-800 hover:text-sky-400" : "text-slate-400 hover:bg-slate-100 hover:text-[#008dcc]"}`}
                          aria-label={`${expandedStageId === s.id ? "Ẩn" : "Xem"} giai đoạn con của ${stageLabel}`}
                          aria-expanded={expandedStageId === s.id}
                          title={`${expandedStageId === s.id ? "Ẩn" : "Xem"} giai đoạn con`}
                        >
                          <ChevronDown className={`size-4 transition-transform ${expandedStageId === s.id ? "rotate-180" : ""}`} aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                    {expandedStageId === s.id && (
                      <div className={`ml-5 space-y-2 border-l-2 pb-1 pl-4 ${isDark ? "border-sky-800" : "border-[#bceaff]"}`}>
                        <p className={`text-[11px] tabular-nums ${isDark ? "text-zinc-400" : "text-on-surface-variant"}`}>Giai đoạn con ({childCount})</p>
                        {(s.subTasks || []).map((child, childIndex) => (
                          <div key={child.id} className={`flex items-start gap-2 rounded-xl border px-3 py-2 text-xs ${isDark ? "border-zinc-700 bg-zinc-800/70 text-zinc-200" : "border-outline-variant bg-[#f8fbff] text-on-surface"}`}>
                            <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-[#00adfc]" aria-hidden="true" />
                            <span className="break-words">{i + 1}.{childIndex + 1} {child.title}</span>
                          </div>
                        ))}
                        <button
                          type="button"
                          onClick={() => setEditingStep(s)}
                          className="flex cursor-pointer items-center gap-1 text-xs font-medium text-[#008dcc] hover:text-[#0074aa] focus-visible:outline-2 focus-visible:outline-primary"
                        >
                          <Plus className="size-3.5" aria-hidden="true" /> Thêm giai đoạn con
                        </button>
                      </div>
                    )}
                    </React.Fragment>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        )}

        {/* Footer controls */}
        <div
          className={`flex items-center justify-between border-t px-5 py-3.5 sm:px-7 transition-colors ${isDark ? "bg-[#181818] border-zinc-800" : "bg-white border-[#e4edf7]"
            }`}
        >
          <div>
            {step === 2 && (
              <button
                type="button"
                onClick={() => setStep(1)}
                className={`flex cursor-pointer items-center gap-1.5 rounded-xl border px-4 py-2.5 text-xs font-medium transition-colors ${isDark ? "border-zinc-700 bg-[#1f1f1f] text-zinc-300 hover:bg-zinc-800" : "border-[#dce7f4] bg-white text-slate-600 shadow-sm hover:bg-[#f3faff]"}`}
              >
                <ArrowLeft className="h-4 w-4" /> Quay lại
              </button>
            )}
          </div>
          <div className="flex gap-3">
            {step === 1 ? (
              <button
                type="button"
                onClick={goNext}
                className="flex cursor-pointer items-center gap-1.5 rounded-xl bg-[#00adfc] px-5 py-2.5 text-xs font-medium text-white shadow-sm transition-colors hover:bg-[#0097df]"
              >
                Tiếp tục <ChevronRight className="h-4 w-4" />
              </button>
            ) : (
              <button
                type="button"
                onClick={handleFinish}
                disabled={submitting}
                className="flex cursor-pointer items-center gap-1.5 rounded-xl bg-[#00adfc] px-6 py-2.5 text-xs font-medium text-white shadow-sm transition-colors hover:bg-[#0097df] disabled:opacity-50"
              >
                {submitting ? "Đang lưu..." : "Lưu quy trình"}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Pop-up modal to edit stage details */}
      {editingStep && (
        <WizardStepEditorModal
          step={editingStep}
          steps={steps}
          stepIndex={steps.findIndex((s) => s.id === editingStep.id)}
          isDark={isDark}
          onClose={() => setEditingStep(null)}
          onSave={(updatedStep) => {
            setSteps((prev) => prev.map((s) => (s.id === updatedStep.id ? updatedStep : s)));
            if (updatedStep.subTasks?.length) setExpandedStageId(updatedStep.id);
            setEditingStep(null);
          }}
        />
      )}
    </div>
  );
}

// ============ Modal chỉnh sửa thông tin giai đoạn trong Wizard ============
function WizardStepEditorModal({
  step,
  steps,
  stepIndex,
  isDark,
  onClose,
  onSave,
}: {
  step: WorkflowStep;
  steps: WorkflowStep[];
  stepIndex: number;
  isDark: boolean;
  onClose: () => void;
  onSave: (updatedStep: WorkflowStep) => void;
}) {
  const [title, setTitle] = useState(step.title);
  const [description, setDescription] = useState(step.description || "");
  const [subTasks, setSubTasks] = useState<WorkflowSubTask[]>(step.subTasks || []);
  const [newSubTask, setNewSubTask] = useState("");
  const [attachments, setAttachments] = useState<TaskAttachment[]>(step.attachments || []);

  const isFirstStep = stepIndex === 0;
  const nextStep = steps[stepIndex + 1] || null;

  const addSubTask = () => {
    if (!newSubTask.trim()) return;
    setSubTasks((prev) => [
      ...prev,
      { id: `st_${Date.now()}`, title: newSubTask.trim() },
    ]);
    setNewSubTask("");
  };

  const removeSubTask = (id: string) => {
    setSubTasks((prev) => prev.filter((t) => t.id !== id));
  };

  const handleSave = () => {
    const pendingChild = newSubTask.trim();
    onSave({
      ...step,
      title: title.trim() || step.title,
      description,
      subTasks: pendingChild ? [...subTasks, { id: genId("substep"), title: pendingChild }] : subTasks,
      attachments,
    });
  };

  const inp = `w-full rounded-xl border px-3 py-2.5 text-sm font-normal outline-none transition-colors focus:border-[#00adfc] focus:ring-2 focus:ring-[#00adfc]/10 ${isDark
    ? "bg-[#242424] border-zinc-700 text-zinc-200"
    : "bg-white border-[#dce7f4] text-slate-800"
    }`;

  const row = `space-y-1.5 py-2.5 border-b transition-colors ${isDark ? "border-zinc-800/60" : "border-[#e4edf7]"
    }`;

  const rowLabel = `block text-xs font-normal ${isDark ? "text-zinc-300" : "text-slate-700"
    }`;

  return (
    <div
      className="fixed inset-0 z-60 flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-3 sm:p-4"
      onClick={onClose}
    >
      <div
        className={`flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-[22px] border shadow-[0_24px_70px_rgba(24,46,85,0.25)] transition-colors ${isDark
          ? "bg-[#1c1c1c] text-zinc-100 border-zinc-800"
          : "bg-white text-slate-800 border-[#dce7f4]"
          }`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          className={`flex shrink-0 items-center justify-between gap-3 border-b px-5 py-4 transition-colors ${isDark ? "bg-[#1a1a1a] border-zinc-800/80" : "bg-white border-[#e4edf7]"
            }`}
        >
          <div className="flex min-w-0 items-center gap-3">
            <span className={`h-7 w-1 shrink-0 rounded-full ${isDark ? "bg-sky-500" : "bg-[#00adfc]"}`} aria-hidden="true" />
            <div className="min-w-0">
              <h3 className={`text-base font-medium ${isDark ? "text-zinc-100" : "text-slate-900"}`}>Chỉnh sửa giai đoạn</h3>
              <p className={`mt-0.5 truncate text-xs ${isDark ? "text-zinc-400" : "text-slate-500"}`}>Giai đoạn {stepIndex + 1}: {title || "Chưa đặt tên"}</p>
            </div>
            {isFirstStep && <span className="shrink-0 rounded-full bg-[#5CB85C] px-2.5 py-0.5 text-[10px] font-semibold text-white">Bắt đầu</span>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng chỉnh sửa giai đoạn"
            className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full bg-rose-500 text-white transition-colors hover:bg-rose-600"
           data-erp-modal-close>
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body — scrollable */}
        <div className="flex-1 space-y-0.5 overflow-y-auto px-5 py-3">

          {/* Tên */}
          <div className={row}>
            <label className={rowLabel}>Tên giai đoạn *</label>
            <div className="flex flex-1 items-center gap-2">
              <input
                value={stepIndex + 1}
                disabled
                className={`w-10 self-stretch rounded-xl border text-center text-xs ${isDark ? "bg-zinc-800 border-zinc-700 text-zinc-400" : "bg-[#f3f7fc] border-[#dce7f4] text-slate-600"}`}
              />
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className={`${inp} min-w-0 flex-1`}
                placeholder="Tên giai đoạn..."
              />
            </div>
          </div>

          {/* Mô tả */}
          <div className={row}>
            <label className={rowLabel}>Mô tả</label>
            <div>
              <input
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Mô tả giai đoạn..."
                className={inp}
              />
            </div>
          </div>

          {/* Công việc con */}
          <div className={`border-b py-3 transition-colors ${isDark ? "border-zinc-800/60" : "border-[#e4edf7]"
            }`}>
            <div className="mb-2 flex items-center justify-between">
              <span className={`text-xs ${isDark ? "text-zinc-300" : "text-slate-700"
                }`}>
                Giai đoạn con ({subTasks.length})
              </span>
            </div>
            <div className="space-y-1.5">
              {subTasks.map((t) => (
                <div
                  key={t.id}
                  className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-normal transition-colors ${isDark ? "bg-zinc-800/60 border-zinc-700 text-zinc-200" : "bg-[#f8fbff] border-[#dce7f4] text-slate-700"
                    }`}
                >
                  <span className="h-2 w-2 shrink-0 rounded-full bg-[#00adfc]" />
                  <span className="flex-1">{t.title}</span>
                  <button type="button" onClick={() => removeSubTask(t.id)} aria-label={`Xóa giai đoạn con ${t.title}`} className={`hover:text-red-400 ${isDark ? "text-zinc-500" : "text-slate-400"
                    }`}>
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
              <div className={`mt-1 flex h-9 items-center gap-2 rounded-xl border px-3 focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/20 ${isDark ? "border-zinc-700 bg-zinc-800/40" : "border-[#dce7f4] bg-white"}`}>
                <input
                  data-erp-inline-input
                  value={newSubTask}
                  onChange={(e) => setNewSubTask(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addSubTask(); } }}
                  placeholder="Nhập tên giai đoạn con..."
                  aria-label="Tên giai đoạn con mới"
                  className={`h-full min-w-0 flex-1 bg-transparent text-sm font-normal outline-none transition-colors ${isDark ? "text-zinc-300 placeholder-zinc-500" : "text-slate-700 placeholder-slate-400"
                    }`}
                />
                <button
                  onClick={addSubTask}
                  type="button"
                  disabled={!newSubTask.trim()}
                  className="flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-[#008dcc] hover:bg-sky-500/10 disabled:cursor-not-allowed disabled:opacity-40"
                  title="Thêm giai đoạn con"
                >
                  <Plus className="h-3.5 w-3.5" /> Thêm
                </button>
              </div>
            </div>
          </div>

          {/* File đính kèm */}
          <div className={`border-b py-3 transition-colors ${isDark ? "border-zinc-800/60" : "border-[#e4edf7]"}`}>
            <span className={`mb-2 block text-xs ${isDark ? "text-zinc-300" : "text-slate-700"}`}>
              Tệp, ảnh, video, ghi âm và liên kết
            </span>
            <div className="[&_a]:font-normal [&_button]:font-normal">
              <AttachmentEditor attachments={attachments} onChange={setAttachments} />
            </div>
          </div>

          {/* Giai đoạn tiếp theo */}
          {nextStep && (
            <div className="py-2.5">
              <span className={`mb-2 block text-xs ${isDark ? "text-zinc-300" : "text-slate-700"
                }`}>
                Giai đoạn tiếp theo
              </span>
              <div
                className={`flex h-9 items-center gap-3 rounded-xl border px-3 transition-colors ${isDark ? "border-zinc-700 bg-zinc-800/30" : "border-[#dce7f4] bg-[#f8fbff]"
                  }`}
              >
                <ArrowRight className={`h-4 w-4 shrink-0 ${isDark ? "text-sky-400" : "text-[#00adfc]"
                  }`} />
                <div
                  className={`flex min-w-0 items-center gap-2 text-xs font-normal ${isDark ? "text-zinc-200" : "text-slate-700"
                    }`}
                >
                  <span className={`flex size-5 items-center justify-center rounded-full text-[10px] ${isDark ? "bg-zinc-700 text-zinc-300" : "bg-[#e9f0f8] text-slate-600"
                    }`}>
                    {steps.indexOf(nextStep) + 1}
                  </span>
                  <span className="truncate">{nextStep.title}</span>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div
          className={`flex shrink-0 justify-end gap-2.5 border-t px-5 py-3.5 transition-colors ${isDark ? "bg-[#1a1a1a] border-zinc-800/80" : "bg-white border-[#e4edf7]"
            }`}
        >
          <button
            type="button"
            onClick={handleSave}
            className="cursor-pointer rounded-xl bg-[#00adfc] px-5 py-2.5 text-xs font-normal text-white shadow-sm transition-colors hover:bg-[#0097df]"
          >
            Ghi nhận
          </button>
        </div>
      </div>
    </div>
  );
}

