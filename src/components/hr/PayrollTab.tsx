import { useWorkPlan } from "../../context/WorkPlan";
import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, ArrowDown, ArrowUp, ArrowUpDown, CheckCircle2, Coins, FileSpreadsheet, Inbox, Lock, Maximize2, Minimize2, Play, Plus, RefreshCw, Search, Trash2, UserRoundMinus, UsersRound, X } from "lucide-react";
import { HrEmptyIllustration } from "./HrEmptyIllustration";
import * as XLSX from "xlsx";
import { toast } from "../../pages/Toast";
import { payrollService } from "../../services/payrollService";
import { downloadGeneratedBlob, downloadGeneratedWorkbook } from "../../services/generatedFileExport";
import { buildPayrollDetails } from "./payrollDetails";
import { PAYROLL_FORMULA_LIBRARY_ENABLED } from "../../config/payrollFeatureFlags";
import { MonthPicker } from "../common/MonthPicker";
import { StyledSelect } from "../common/StyledSelect";
import { primaryCreateButtonClass } from "../common/primaryCreateButton";
import { PayrollReviewQueue } from "./payroll/PayrollReviewQueue";
import { PayrollSalaryAdvanceDialog, type SalaryAdvancePayload } from "./payroll/PayrollSalaryAdvanceDialog";
import { PayrollPayslipsPanel } from "./payroll/PayrollPayslipsPanel";
import { PayrollPayslipReviewPanel } from "./payroll/PayrollPayslipReviewPanel";
import { PayrollComplaintsPanel } from "./payroll/PayrollComplaintsPanel";
import { PayrollPublicationSchedule } from "./payroll/PayrollPublicationSchedule";
import { PayrollReopenModal } from "./payroll/PayrollReopenModal";
import { canMarkPayrollPaid } from "./payroll/payrollPaidAction";
import { getPayrollProcessingAction, hasActivePolicyForMonth } from "./payroll/payrollProcessingAction";
import { PayrollPolicyManager } from "./payroll/PayrollPolicyManager";
import { PayrollFormulaLibrary } from "./payroll/PayrollFormulaLibrary";
import { PayrollCustomVariableManager } from "./payroll/PayrollCustomVariableManager";
import {
  PAYROLL_RESULT_FIELDS,
  buildLineOverrideRows,
  previewPayrollLine,
  restoreLineOverrideDraftField,
  retainFailedLineOverrideDrafts,
  setLineOverrideDraftValue,
  type PayrollLineOverrideDrafts,
  type PayrollLineOverrideField,
} from "./payroll/payrollLineOverrides";

type SortDir = "asc" | "desc";
const formatVnd = (value: number) => new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND", maximumFractionDigits: 0 }).format(Number(value) || 0);
const formatKpiPercent = (value: number | null | undefined) => typeof value === "number" && Number.isFinite(value)
  ? `${value.toLocaleString("vi-VN", { maximumFractionDigits: 1 })}%`
  : "—";

function EmptyState({ icon: Icon, title, hint }: { icon: typeof Inbox; title: string; hint?: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-1.5 px-5 py-8 text-center">
      {Icon === Lock ? <Icon size={28} className="text-[#A1B5D1]" /> : <HrEmptyIllustration kind={Icon === Search ? "search" : "payroll"} />}
      <p className="text-sm font-medium text-[#172B4D]">{title}</p>
      {hint && <p className="text-xs text-slate-400 max-w-sm">{hint}</p>}
    </div>
  );
}

function SortHeader({ label, sortKey, activeKey, dir, onSort, align = "left" }: { label: string; sortKey: string; activeKey: string; dir: SortDir; onSort: (key: string) => void; align?: "left" | "right" | "center" }) {
  const isActive = activeKey === sortKey;
  const Icon = isActive ? (dir === "asc" ? ArrowUp : ArrowDown) : ArrowUpDown;
  return (
    <th
      onClick={() => onSort(sortKey)}
      className="border-l border-slate-200 p-3 text-center font-normal text-slate-500 cursor-pointer select-none whitespace-nowrap"
    >
      <span className={`inline-flex items-center justify-center gap-1 ${align === "right" ? "flex-row-reverse" : ""}`}>
        {label}
        <Icon size={12} className={isActive ? "text-slate-600" : "text-slate-300"} />
      </span>
    </th>
  );
}

function ConfirmModal({ open, title, description, confirmLabel = "Xác nhận", onConfirm, onCancel, loading }: { open: boolean; title: string; description: string; confirmLabel?: string; onConfirm: () => void; onCancel: () => void; loading?: boolean }) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 backdrop-blur-sm p-4" onClick={onCancel}>
      <div className="w-full max-w-sm max-h-[90dvh] overflow-y-auto overscroll-contain rounded-2xl bg-white shadow-[0_20px_60px_rgba(13,48,78,0.2)]" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start gap-3 p-4 sm:p-5">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-rose-100">
            <AlertTriangle size={20} className="text-rose-600" />
          </div>
          <div className="min-w-0 flex-1">
            <h3 className="text-sm font-normal text-slate-900">{title}</h3>
            <p className="mt-1 text-sm text-slate-500">{description}</p>
          </div>
          <button onClick={onCancel} className="shrink-0 flex h-8 w-8 items-center justify-center rounded-full bg-rose-500 text-white transition-colors hover:bg-rose-600 cursor-pointer">
            <X size={16} />
          </button>
        </div>
        <div className="flex justify-end gap-2 rounded-b-2xl border-t border-[#E8F0F8] bg-[#F8FBFE] px-4 py-3 sm:px-5">
          <button onClick={onCancel} disabled={loading} className="rounded-xl border border-[#DCE7F4] bg-white px-3 py-2 text-sm font-normal text-slate-700 transition-colors hover:bg-[#F8FBFE] disabled:opacity-50 cursor-pointer">
            Hủy
          </button>
          <button onClick={onConfirm} disabled={loading} className="inline-flex items-center gap-1.5 rounded-xl bg-rose-500 px-3 py-2 text-sm font-normal text-white transition-colors hover:bg-rose-600 cursor-pointer disabled:opacity-50">
            {loading && <RefreshCw size={14} className="animate-spin" />}
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

const STEPS = [
  { key: "draft", label: "Chuẩn bị" },
  { key: "review", label: "Kiểm tra" },
  { key: "closed", label: "Chốt" },
  { key: "paid", label: "Đã trả lương" },
] as const;

const payrollStatusColors: Record<(typeof STEPS)[number]["key"], string> = {
  draft: "bg-[#D9EDF7] text-[#286090]",
  review: "bg-[#F0AD4E] text-white",
  closed: "bg-[#5CB85C] text-white",
  paid: "bg-[#5CB85C] text-white",
};

const PAYROLL_RUN_STATUSES = new Set(["draft", "review", "closed", "paid"]);

function isPayrollRun(value: unknown): value is {
  _id: unknown;
  periodKey: string;
  status: string;
  version: number;
} & Record<string, unknown> {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Record<string, unknown>;
  return candidate._id !== undefined
    && typeof candidate.periodKey === "string"
    && typeof candidate.status === "string"
    && PAYROLL_RUN_STATUSES.has(candidate.status)
    && typeof candidate.version === "number";
}

export default function PayrollTab({ canManage, canReconcile = false, canPublishPayslips = canManage, canExportPayslips = canManage }: { canManage: boolean; canReconcile?: boolean; canPublishPayslips?: boolean; canExportPayslips?: boolean }) {
  const [period, setPeriod] = useState(() => new Date().toISOString().slice(0, 7));
  const [activePayrollSection, setActivePayrollSection] = useState<"overview" | "approval" | "policy" | "publication">("overview");
  const [run, setRun] = useState<any>(null);
  const [results, setResults] = useState<any[]>([]);
  const canSeeTaskKpi = useWorkPlan() && canManage;
  const [kpiPercentByEmployee, setKpiPercentByEmployee] = useState<Record<string, number | null>>({});
  const [adjustments, setAdjustments] = useState<any[]>([]);
  const [search, setSearch] = useState("");
  const [tableFullscreen, setTableFullscreen] = useState(false);
  const tableCardRef = useRef<HTMLDivElement>(null);
  const [sortKey, setSortKey] = useState("employeeName");
  const [sortDir, setSortDir] = useState<SortDir>("asc");
  const [formulaRow, setFormulaRow] = useState<any>(null);
  const [formulaLoading, setFormulaLoading] = useState(false);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [reopenOpen, setReopenOpen] = useState(false);
  const [reopening, setReopening] = useState(false);
  const [markPaidConfirmOpen, setMarkPaidConfirmOpen] = useState(false);
  const [markingPaid, setMarkingPaid] = useState(false);
  const [processingPayroll, setProcessingPayroll] = useState(false);
  const [payrollPolicies, setPayrollPolicies] = useState<any[]>([]);
  const [policiesLoaded, setPoliciesLoaded] = useState(false);
  const [lineOverrides, setLineOverrides] = useState<any[]>([]);
  const [customVariables, setCustomVariables] = useState<any[]>([]);
  const [inputDrafts, setInputDrafts] = useState<PayrollLineOverrideDrafts>({});
  const [inputErrors, setInputErrors] = useState<Record<string, string>>({});
  const [inputSaveOpen, setInputSaveOpen] = useState(false);
  const [inputReason, setInputReason] = useState("");
  const [inputSaving, setInputSaving] = useState(false);

  // States for creating adjustments
  const [isAdjOpen, setIsAdjOpen] = useState(false);
  const [adjEmployeeId, setAdjEmployeeId] = useState("");
  const [adjKind, setAdjKind] = useState("bonus");
  const [adjAmount, setAdjAmount] = useState("");
  const [adjReason, setAdjReason] = useState("");
  const [adjSaving, setAdjSaving] = useState(false);
  const [advanceOpen, setAdvanceOpen] = useState(false);
  const [advancePrintRecord, setAdvancePrintRecord] = useState<any>(null);

  const loadPolicies = async () => { setPoliciesLoaded(false); try { setPayrollPolicies(await payrollService.getPolicies()); } catch { setPayrollPolicies([]); } finally { setPoliciesLoaded(true); } };
  const loadLineOverrides = async () => {
    try { setLineOverrides(await payrollService.getLineOverrides(period)); } catch { setLineOverrides([]); }
    try {
      const variables = await payrollService.getPeriodInputVariables();
      setCustomVariables((Array.isArray(variables) ? variables : []).filter((item: any) => item.status === "active"));
    } catch { setCustomVariables([]); }
  };
  const clearLocalOverrideState = () => {
    setInputDrafts({});
    setInputErrors({});
    setLineOverrides([]);
    setInputSaveOpen(false);
    setInputReason("");
  };
  const reload = async () => {
    try { setRun(await payrollService.getRun(period)); }
    catch (error) {
      const requestError = error as Error & { code?: string };
      if (requestError.code === "PAYROLL_RUN_NOT_FOUND") {
        setRun(null);
      } else {
        toast.error(requestError.message || "Không tải được bảng lương; dữ liệu hiển thị có thể đã cũ");
      }
    }
    try { setResults(await payrollService.getResults(period)); } catch { setResults([]); }
    try { setAdjustments(await payrollService.getAdjustments(period)); } catch { setAdjustments([]); }
  };
  useEffect(() => {
    // A missing run for the newly selected month must not leave the previous
    // month's authoritative table on screen while the new requests settle.
    setRun(null);
    setResults([]);
    setAdjustments([]);
    void reload();
    void loadLineOverrides();
  }, [period]);
  useEffect(() => {
    if (!canSeeTaskKpi) {
      setKpiPercentByEmployee({});
      return;
    }
    let active = true;
    setKpiPercentByEmployee({});
    void payrollService.getMonthlyTaskKpi(period).then((report: any) => {
      if (!active) return;
      const rows = Array.isArray(report?.rows) ? report.rows : [];
      setKpiPercentByEmployee(Object.fromEntries(rows.map((row: any) => [
        String(row.employeeId),
        typeof row.percent === "number" && Number.isFinite(row.percent) ? row.percent : null,
      ])));
    }).catch(() => {
      if (active) setKpiPercentByEmployee({});
    });
    return () => { active = false; };
  }, [period, canSeeTaskKpi]);
  useEffect(() => { void loadPolicies(); }, []);
  useEffect(() => { setSearch(""); setSortKey("employeeName"); setSortDir("asc"); clearLocalOverrideState(); }, [period]);

  const exportCsv = async () => { const rows = run?.lines || results; const csv = ["employeeId,adjustedBase,overtime,net", ...rows.map((line: any) => [line.employeeId, line.calculation?.adjustedBase || "", line.calculation?.overtime || "", line.calculation?.net || ""].join(","))].join("\\n"); const blob = new Blob([csv], { type: "text/csv;charset=utf-8" }); await downloadGeneratedBlob(blob, `payroll-${period}.csv`, "HR"); };
  const exportExcel = async () => {
    const rows = run
      ? run.lines.map((line: any) => {
          const originalResult = results.find((r) => r.employeeId === line.employeeId);
          return {
            "Mã nhân viên": line.employeeId,
            "Tên nhân viên": line.employeeName || originalResult?.employeeName || "",
            "Lương cơ bản": originalResult?.monthlySalary || line.calculation?.monthlySalary || 0,
            "Lương điều chỉnh": line.calculation?.adjustedBase || 0,
            "Tăng ca": line.calculation?.overtime || 0,
            "Thực nhận": line.calculation?.net || 0,
          };
        })
      : results.map((row: any) => ({
          "Mã nhân viên": row.employeeId,
          "Tên nhân viên": row.employeeName || "",
          "Lương cơ bản": row.monthlySalary || 0,
          "Ngày công": Number(row.workedDays ?? 0).toFixed(2),
          "Thiếu công (ngày)": Number(row.shortageDays ?? ((row.shortageMinutes || 0) / 480)).toFixed(2),
          "Trạng thái công": row.status === "locked" ? "Đã khóa" : "Bản nháp",
        }));
    const worksheet = XLSX.utils.json_to_sheet(rows);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "BangLuong");
    await downloadGeneratedWorkbook(workbook, `bang-luong-${period}.xlsx`, "HR");
  };
  const action = async (fn: () => Promise<unknown>, success: string, onSuccess?: () => void | Promise<void>) => {
    try {
      const updated = await fn();
      if (isPayrollRun(updated)) setRun(updated);
      await onSuccess?.();
      toast.success(success);
      await reload();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Không thể thực hiện thao tác");
    }
  };

  const allLocked = results.length > 0 && results.every((r) => r.status === "locked");
  const currentStepIndex = run?.status === "paid" ? 3
    : run?.status === "closed" ? 2
    : run?.status === "review" ? 1
    : run || allLocked || results.length > 0 ? 0
    : -1;
  const inlineEditable = canManage && run?.status === "draft";

  const runRows = useMemo(() => {
    if (!run) return [];
    return (run.effectiveLines ?? []).map((line: any) => {
      const originalResult = results.find((r) => r.employeeId === line.employeeId);
      const [periodYear, periodMonth] = period.split("-").map(Number);
      const periodEnd = Date.UTC(periodYear, periodMonth, 0);
      const policy = payrollPolicies.find((item: any) => String(item._id) === String(line.policyId))
        ?? payrollPolicies.find((item: any) => item.status === "active"
          && new Date(item.effectiveFrom).getTime() <= periodEnd
          && (!item.effectiveTo || new Date(item.effectiveTo).getTime() >= periodEnd));
      const preview = previewPayrollLine(
        line,
        inlineEditable ? inputDrafts[String(line.employeeId)] : undefined,
        {
          taxBrackets: line.vietnam?.tax?.schedule ?? policy?.taxBrackets,
          roundingUnit: policy?.roundingUnit,
        },
      );
      const segment = line.segmentLines?.[0] ?? {};
      return {
        ...line,
        ...preview.values,
        employeeId: line.employeeId,
        employeeName: line.employeeName || originalResult?.employeeName || "",
        deductionTotal: preview.deductionTotal,
        net: preview.net,
        commission: Number(segment.calculation?.commission ?? 0),
        calculation: segment.calculation,
        attendance: segment.attendance,
        vietnam: segment.vietnam,
      };
    });
  }, [run, results, inputDrafts, inlineEditable, payrollPolicies, period]);

  const draftRows = useMemo(() => results.map((row: any) => ({
    employeeId: row.employeeId,
    employeeName: row.employeeName || "",
    monthlySalary: row.monthlySalary || 0,
    workedDays: Number(row.workedDays ?? 0),
    workedHours: Number(row.workedMinutes ?? 0) / 60,
    allowance: Number(row.calculation?.allowances ?? 0),
    bonus: Number(row.calculation?.bonuses ?? 0),
    deduction: Number(row.calculation?.otherDeductions ?? 0),
    shortageDays: Number(row.shortageDays ?? ((row.shortageMinutes || 0) / 480)),
    status: row.status,
  })), [results]);

  const filteredSortedRunRows = useMemo(() => {
    const term = search.trim().toLowerCase();
    const filtered = term ? runRows.filter((r: any) => r.employeeName.toLowerCase().includes(term) || r.employeeId.toLowerCase().includes(term)) : runRows;
    const sorted = [...filtered].sort((a: any, b: any) => {
      const va = a[sortKey]; const vb = b[sortKey];
      const cmp = typeof va === "string" ? va.localeCompare(vb) : (va || 0) - (vb || 0);
      return sortDir === "asc" ? cmp : -cmp;
    });
    return sorted;
  }, [runRows, search, sortKey, sortDir]);

  const filteredSortedDraftRows = useMemo(() => {
    const term = search.trim().toLowerCase();
    const filtered = term ? draftRows.filter((r: any) => r.employeeName.toLowerCase().includes(term) || r.employeeId.toLowerCase().includes(term)) : draftRows;
    const sorted = [...filtered].sort((a: any, b: any) => {
      const va = a[sortKey]; const vb = b[sortKey];
      const cmp = typeof va === "string" ? va.localeCompare(vb) : (va || 0) - (vb || 0);
      return sortDir === "asc" ? cmp : -cmp;
    });
    return sorted;
  }, [draftRows, search, sortKey, sortDir]);

  const onSort = (key: string) => { if (sortKey === key) setSortDir((d) => (d === "asc" ? "desc" : "asc")); else { setSortKey(key); setSortDir("asc"); } };

  const totalNet = runRows.reduce((sum: number, r: any) => sum + r.net, 0);
  const totalBase = runRows.reduce((sum: number, r: any) => sum + r.baseSalary, 0);
  const headcount = run ? runRows.length : draftRows.length;
  const shortageCount = draftRows.filter((r: any) => r.shortageDays > 0).length;
  const hasPayrollPolicy = policiesLoaded && hasActivePolicyForMonth(payrollPolicies, period);
  const processingAction = getPayrollProcessingAction(run?.status, processingPayroll, hasPayrollPolicy);

  const processPeriod = async (propagateError = false) => {
    if (processingPayroll) return;
    if (run && run.status !== "draft") {
      const message = "Kỳ lương đã ở bước kiểm tra/chốt. Hãy mở lại kỳ trước khi tính lại.";
      toast.warning(message);
      if (propagateError) throw new Error(message);
      return;
    }
    setProcessingPayroll(true);
    try {
      if (run?.activeRevisionId) await payrollService.calculateRun(String(run._id), Number(run.version));
      else await payrollService.processPeriod(period);
      clearLocalOverrideState();
      await loadLineOverrides();
      toast.success(run ? "Đã cập nhật bảng lương" : "Đã tính bảng lương");
      await reload();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Không thể xử lý bảng lương");
      if (propagateError) throw error;
    } finally {
      setProcessingPayroll(false);
    }
  };

  const openFormulaRow = async (line: any) => {
    setFormulaRow(line); setFormulaLoading(Boolean(run?._id));
    if (run?._id) { try { const detail = await payrollService.getLineDetail(String(run._id), line.employeeId); setFormulaRow({ ...line, calculation: detail.calculation || line.calculation, attendance: detail.attendance || line.attendance, vietnam: detail.vietnam || line.vietnam }); } catch { /* keep local detail */ } finally { setFormulaLoading(false); } }
  };

  const downloadExport = async (type: "detailed" | "insurance" | "pit" | "bank_transfer") => {
    if (!run?._id) return;
    try {
      const blob = await payrollService.exportWorkbook(String(run._id), type);
      const fileName = `payroll-${period}-${type}.xlsx`;
      await downloadGeneratedBlob(blob, fileName, "HR");
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = fileName;
      anchor.click();
      URL.revokeObjectURL(url);
      toast.success("Đã tải báo cáo xuất bảng lương");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Không thể xuất bảng lương");
    }
  };
  const publishPayslips = () => { if (run?._id) void action(() => payrollService.publishPayslips(String(run._id)), "Đã phát hành phiếu lương"); };
  const handleCreateAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjEmployeeId || !adjAmount || !adjReason.trim()) {
      toast.error("Vui lòng nhập đầy đủ thông tin.");
      return;
    }
    setAdjSaving(true);
    try {
      await payrollService.createAdjustment(period, {
        employeeId: adjEmployeeId,
        kind: adjKind,
        amount: Number(adjAmount),
        reason: adjReason,
      });
      toast.success("Đã tạo yêu cầu điều chỉnh.");
      setIsAdjOpen(false);
      await reload();
    } catch (err: any) {
      toast.error(err.message || "Không thể tạo điều chỉnh.");
    } finally {
      setAdjSaving(false);
    }
  };
  const createAdvance = async (payload: SalaryAdvancePayload) => {
    await payrollService.createAdjustment(period, payload);
    await reload();
    toast.success("Đã tạo phiếu tạm ứng lương, đang chờ duyệt.");
  };

  const persistedOverride = (employeeId: string) => lineOverrides.find((item: any) => String(item.employeeId) === String(employeeId)) ?? {};
  const renderResultCell = (row: any, field: PayrollLineOverrideField, systemValue: number, effectiveValue: number) => {
    const employeeId = String(row.employeeId);
    const draft = inputDrafts[employeeId];
    const isDirty = Boolean(draft && (Object.prototype.hasOwnProperty.call(draft.values, field) || draft.clearFields.includes(field)));
    const persisted = persistedOverride(employeeId);
    const hasPersisted = field.startsWith("custom.")
      ? Object.prototype.hasOwnProperty.call(persisted.customValues ?? {}, field.slice("custom.".length))
      : Object.prototype.hasOwnProperty.call(persisted, field);
    const value = draft && Object.prototype.hasOwnProperty.call(draft.values, field)
      ? draft.values[field]
      : draft?.clearFields.includes(field)
        ? systemValue
        : effectiveValue;
    return <td key={field} className={`min-w-[145px] p-2 align-top ${isDirty ? "bg-amber-50" : hasPersisted ? "bg-[#F1FAFE]" : ""}`}>
      <input
        aria-label={`${field}-${employeeId}`}
        type="number"
        min="0"
        step="any"
        disabled={inputSaving}
        value={value}
        onChange={(event) => setInputDrafts(current => setLineOverrideDraftValue(current, employeeId, field, event.target.value === "" ? 0 : Number(event.target.value)))}
        className={`no-number-spinner w-full rounded-lg border px-2 py-1.5 text-center text-xs tabular-nums outline-none transition-colors focus:border-primary ${isDirty ? "border-amber-400 bg-amber-50" : hasPersisted ? "border-[#8BDCF9] bg-[#F1FAFE]" : "border-outline-variant bg-surface-container-lowest"}`}
      />
      <div className="mt-1 flex items-center justify-between gap-1 text-[9px]">
        <span className={isDirty ? "font-normal text-amber-700" : hasPersisted ? "font-normal text-[#007EB8]" : "text-slate-400"}>{isDirty ? "Chưa lưu" : `Hệ thống: ${formatVnd(Number(systemValue))}`}</span>
        {field === "adjustedBase" && <button aria-label={`Chi tiết adjustedBase-${employeeId}`} type="button" onClick={() => void openFormulaRow(row)} className="text-slate-500 underline cursor-pointer">Chi tiết</button>}
        {hasPersisted && !draft?.clearFields.includes(field) && <button aria-label={`Khôi phục ${field}-${employeeId}`} type="button" onClick={() => setInputDrafts(current => restoreLineOverrideDraftField(current, employeeId, field))} className="text-[#007EB8] underline cursor-pointer">Khôi phục</button>}
      </div>
    </td>;
  };

  const saveLineOverrides = async () => {
    if (!inputReason.trim()) { toast.error("Vui lòng nhập lý do đối soát"); return; }
    setInputSaving(true);
    try {
      const versionSources = lineOverrides.length ? lineOverrides : (run?.effectiveLines ?? []);
      const taxDrivingFields = new Set(["adjustedBase", "overtime", "bonusTotal", "socialInsurance", "healthInsurance", "unemploymentInsurance"]);
      const previewByEmployee = new Map<string, any>(runRows.map((row: any) => [String(row.employeeId), row]));
      const effectiveByEmployee = new Map<string, any>((run?.effectiveLines ?? []).map((line: any) => [String(line.employeeId), line]));
      const rows = buildLineOverrideRows(inputDrafts, versionSources, inputReason).map((row) => {
        const changesTax = Object.keys(row.values).some((field) => taxDrivingFields.has(field))
          || row.clearFields.some((field) => taxDrivingFields.has(field));
        if (!changesTax || row.values.personalIncomeTax !== undefined) return row;
        const preview = previewByEmployee.get(String(row.employeeId));
        const currentTax = Number(effectiveByEmployee.get(String(row.employeeId))?.effectiveValues?.personalIncomeTax ?? 0);
        const previewTax = Number(preview?.personalIncomeTax ?? currentTax);
        return preview && previewTax !== currentTax
          ? { ...row, values: { ...row.values, personalIncomeTax: previewTax } }
          : row;
      });
      const response = await payrollService.bulkSaveLineOverrides(period, rows);
      const saveResults = Array.isArray(response) ? response : [];
      const retained = retainFailedLineOverrideDrafts(inputDrafts, saveResults);
      setInputDrafts(retained.drafts);
      setInputErrors(retained.errors);
      await loadLineOverrides();
      await reload();
      const failed = Object.keys(retained.errors).length;
      if (failed) toast.error(`${failed} nhân viên chưa lưu được; các dòng thành công đã được cập nhật`);
      else { toast.success("Đã lưu điều chỉnh kết quả lương"); setInputSaveOpen(false); setInputReason(""); }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Không thể lưu điều chỉnh kết quả lương");
    } finally { setInputSaving(false); }
  };

  const effectiveError = run?.effectiveError as { code?: string; message?: string } | undefined;
  const effectiveDataAvailable = !effectiveError;
  const canSeeTable = (canManage || !!run) && effectiveDataAvailable;

  useEffect(() => {
    const syncFullscreen = () => setTableFullscreen(document.fullscreenElement === tableCardRef.current);
    document.addEventListener("fullscreenchange", syncFullscreen);
    return () => document.removeEventListener("fullscreenchange", syncFullscreen);
  }, []);

  const toggleTableFullscreen = async () => {
    try {
      if (document.fullscreenElement === tableCardRef.current) await document.exitFullscreen();
      else await tableCardRef.current?.requestFullscreen();
    } catch {
      toast.error("Không thể mở bảng lương toàn màn hình.");
    }
  };

  return <section className="visible-scrollbar min-h-0 flex-1 space-y-2 overflow-y-auto overflow-x-hidden rounded-lg border border-outline-variant bg-surface-container-lowest p-4 sm:p-6">
    <div className="flex flex-col gap-2 border-b border-outline-variant sm:flex-row sm:items-center sm:justify-between">
      <div role="tablist" aria-label="Các mục bảng lương" className="flex min-w-0 flex-1 gap-1 overflow-x-auto">
        {([
          ["overview", "Tổng quan kỳ lương"],
          ["approval", "Chờ duyệt"],
          ["policy", "Chính sách & cách tính"],
          ["publication", "Phiếu lương & phát hành"],
        ] as const).filter(([key]) => canManage || key === "overview" || key === "publication").map(([key, label]) => (
          <button key={key} id={`payroll-tab-${key}`} type="button" role="tab" tabIndex={activePayrollSection === key ? 0 : -1} aria-selected={activePayrollSection === key} aria-controls="payroll-section-panel" onClick={() => setActivePayrollSection(key)} onKeyDown={(event) => {
            if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
            event.preventDefault();
            const tabs = Array.from(event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]') || []);
            const current = tabs.indexOf(event.currentTarget);
            const next = event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1 : (current + (event.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
            tabs[next]?.focus();
            tabs[next]?.click();
          }} className={`shrink-0 border-b-2 px-3 py-2 text-sm focus-visible:outline-2 focus-visible:outline-primary ${activePayrollSection === key ? "border-primary font-medium text-primary" : "border-transparent text-on-surface-variant hover:text-on-surface"}`}>{label}</button>
        ))}
      </div>
      <div className="self-end pb-1 sm:shrink-0"><MonthPicker value={period} onChange={setPeriod} /></div>
    </div>
    <div id="payroll-section-panel" role="tabpanel" tabIndex={0} aria-labelledby={`payroll-tab-${activePayrollSection}`} className="space-y-4 focus-visible:outline-2 focus-visible:outline-primary">

    {activePayrollSection === "publication" && <>
    {!run?._id && <p role="status" className="text-pretty text-sm text-on-surface-variant">Chưa có kỳ lương để phát hành phiếu. Hãy kiểm tra mục Tổng quan kỳ lương.</p>}
    {effectiveError && <p role="alert" className="text-pretty text-sm text-error">Chưa thể xác thực dữ liệu để phát hành phiếu lương.</p>}
    {run?._id && effectiveDataAvailable && <div className="rounded-lg border border-outline-variant bg-surface-container-lowest p-4"><div className="mb-3 border-b border-outline-variant pb-3 text-base font-medium text-on-surface">Phiếu lương</div><PayrollPayslipsPanel canManage={canPublishPayslips} canExport={canExportPayslips} publishedCount={run.publishedEmployeeIds?.length || 0} runStatus={run.status} onPublish={publishPayslips} onExport={(type) => void downloadExport(type)} /></div>}
    {canReconcile && run?._id && <PayrollPayslipReviewPanel runId={String(run._id)} canManage={canManage} />}
    {canReconcile && run?._id && <PayrollComplaintsPanel runId={String(run._id)} runVersion={Number(run.version ?? 0)} canManage={canManage && effectiveDataAvailable} hasUnsavedChanges={Object.keys(inputDrafts).length > 0} onChanged={reload} onEdit={(employeeId) => setSearch(employeeId)} />}
    {canReconcile && <PayrollPublicationSchedule canManage={canManage} />}
    </>}
    {activePayrollSection === "policy" && <>
    {canManage && <PayrollPolicyManager canManage={canManage} onPoliciesChanged={loadPolicies} runStatus={run?.status} onRecalculate={() => processPeriod(true)} />}
    {PAYROLL_FORMULA_LIBRARY_ENABLED && canManage && <PayrollFormulaLibrary canManage={canManage} runStatus={run?.status} onRecalculate={() => processPeriod(true)} />}
    {canManage && <PayrollCustomVariableManager />}
    </>}
    {activePayrollSection === "approval" && <>
    {canManage && (
      <div className="rounded-lg border border-outline-variant bg-surface-container-lowest">
        <div className="border-b border-outline-variant px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="text-base font-medium text-on-surface text-balance">Chờ duyệt</h3>
              <div className="flex flex-wrap items-center gap-2">
              {(run?.status === "draft" || !run) && (
                <button
                  type="button"
                  disabled={!run?.lines?.length && results.length === 0}
                  onClick={() => setAdvanceOpen(true)}
                  className="inline-flex h-8 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-outline bg-surface-container-lowest px-4 text-xs font-medium text-on-surface shadow-xs transition-all hover:bg-surface-container-low active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Plus className="size-4" aria-hidden="true" /> Phiếu tạm ứng lương
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  const empId = run?.lines?.[0]?.employeeId || results?.[0]?.employeeId || "";
                  setAdjEmployeeId(empId);
                  setAdjKind("bonus");
                  setAdjAmount("");
                  setAdjReason("");
                  setIsAdjOpen(true);
                }}
                className={primaryCreateButtonClass}
              >
                <Plus className="size-4 stroke-[2.5]" aria-hidden="true" /> Điều chỉnh
              </button>
              </div>
            </div>
        </div>
        <PayrollReviewQueue adjustments={adjustments} onApprove={(item) => void action(() => payrollService.approveAdjustment(period, item._id), item.kind === "advance" ? "Đã duyệt tạm ứng; hãy tính lại bảng lương" : "Đã duyệt điều chỉnh")} onReject={(item) => void action(() => payrollService.rejectAdjustment(period, item._id), "Đã từ chối điều chỉnh")} onPrintAdvance={(item) => setAdvancePrintRecord(item)} />
      </div>
    )}
    </>}
    {activePayrollSection === "overview" && <>
    {canSeeTable && (
      <div className={`grid grid-cols-1 gap-3 sm:grid-cols-2 ${run ? "xl:grid-cols-4" : "xl:grid-cols-3"}`}>
        {run && <div className="payroll-stat-card payroll-stat-card--total flex min-w-0 items-center justify-between gap-3 rounded-lg p-3 text-on-primary shadow-sm">
          <div className="min-w-0"><p className="text-xs font-medium">Tổng thực nhận</p><p className="tabular-nums text-xl font-semibold leading-tight">{formatVnd(totalNet)}</p></div>
          <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-on-primary/15" aria-hidden="true"><Coins className="size-5" /></span>
        </div>}
        <div className="payroll-stat-card payroll-stat-card--employees flex min-w-0 items-center justify-between gap-3 rounded-lg p-3 text-on-primary shadow-sm">
          <div className="min-w-0"><p className="text-xs font-medium">Số nhân viên</p><p className="tabular-nums text-xl font-semibold leading-tight">{headcount}</p></div>
          <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-on-primary/15" aria-hidden="true"><UsersRound className="size-5" /></span>
        </div>
        <div className="payroll-stat-card payroll-stat-card--shortage flex min-w-0 items-center justify-between gap-3 rounded-lg p-3 text-on-primary shadow-sm">
          <div className="min-w-0"><p className="text-xs font-medium">Người thiếu công</p><p className="tabular-nums text-xl font-semibold leading-tight">{shortageCount}</p></div>
          <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-on-primary/15" aria-hidden="true"><UserRoundMinus className="size-5" /></span>
        </div>
        <div className="payroll-stat-card payroll-stat-card--base flex min-w-0 items-center justify-between gap-3 rounded-lg p-3 text-on-primary shadow-sm">
          <div className="min-w-0"><p className="text-xs font-medium">Tổng lương cơ bản</p><p className="tabular-nums text-xl font-semibold leading-tight">{formatVnd(run ? totalBase : draftRows.reduce((s: number, r: any) => s + r.monthlySalary, 0))}</p></div>
          <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-on-primary/15" aria-hidden="true"><Coins className="size-5" /></span>
        </div>
      </div>
    )}
    {/* Quy trình xử lý kỳ lương */}
    <div className="px-2 py-1 sm:px-4">
      <ol className="flex flex-col sm:flex-row sm:items-start sm:justify-between">
        {STEPS.map((step, index) => {
          const done = index < currentStepIndex;
          const current = index === Math.max(currentStepIndex, 0);
          const paid = run?.status === "paid" && step.key === "paid";
          const isLast = index === STEPS.length - 1;
          const connectorDone = index < currentStepIndex;
          return (
            <li key={step.key} className="flex sm:flex-1 sm:flex-col sm:items-center">
              {/* Cột chỉ báo: dọc trên mobile, ngang từ sm trở lên */}
              <div className="flex flex-col items-center sm:w-full sm:flex-row">
                <div className={`hidden sm:block sm:h-px sm:flex-1 ${index === 0 ? "sm:bg-transparent" : index <= currentStepIndex ? "sm:bg-[#67BBED]" : "sm:bg-[#BEDBF5]"}`} />
                <div className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-medium shadow-sm ${
                  paid ? "bg-[#0BA878] text-white" : current ? "bg-[#087BDF] text-white" : done ? "bg-[#DDF5EE] text-[#008C75]" : "bg-white text-[#172B4D]"
                }`}>
                  {done || paid ? <CheckCircle2 size={16} /> : index + 1}
                </div>
                {!isLast && (
                  <div className={`w-px flex-1 min-h-[1.25rem] sm:h-px sm:w-auto sm:min-h-0 sm:flex-1 ${connectorDone ? "bg-[#67BBED]" : "bg-[#BEDBF5]"}`} />
                )}
                {isLast && <div className="hidden sm:block sm:h-px sm:flex-1 sm:bg-transparent" />}
              </div>
              <span className={`pb-4 pl-3 text-xs font-medium sm:pb-0 sm:pl-0 sm:pt-1.5 sm:text-center sm:text-[11px] ${paid || done ? "text-[#008C75]" : current ? "text-[#087BDF]" : "text-[#536B8F]"}`}>
                {step.label}
              </span>
            </li>
          );
        })}
      </ol>
    </div>

    {effectiveError && (
      <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
        <p className="font-normal">Không thể xác thực số liệu bảng lương</p>
        <p className="mt-1">Trạng thái kỳ lương vẫn được cập nhật, nhưng số liệu đang được ẩn để tránh hiển thị dữ liệu không đáng tin cậy. Vui lòng liên hệ quản trị viên.</p>
        <p className="mt-1 text-xs font-mono">{effectiveError.code || "PAYROLL_EFFECTIVE_UNAVAILABLE"}</p>
      </div>
    )}

    {canManage && run?.status !== "paid" && (
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-2">
          {(!run || run.status === "draft") && (
            <>
              {processingAction.visible && <div><button
                onClick={() => void processPeriod()}
                disabled={processingAction.disabled}
                className="inline-flex items-center gap-2 rounded-lg bg-[#00A4E8] px-3 py-2 text-sm text-white cursor-pointer hover:bg-[#008FCB] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {processingPayroll ? <RefreshCw size={15} className="animate-spin" /> : <Play size={15} />}
                {processingAction.label}
              </button>{processingAction.reason && <p className="mt-1 text-xs text-amber-700">{processingAction.reason}</p>}</div>}
              {run && (
                <button onClick={() => void action(() => run?.activeRevisionId ? payrollService.reviewRun(String(run._id), Number(run.version)) : payrollService.review(period), "Đã chuyển sang kiểm tra", clearLocalOverrideState)} className="inline-flex items-center gap-2 rounded-lg bg-[#00A995] px-3 py-2 text-sm text-white cursor-pointer hover:bg-[#008F7F]">
                  <CheckCircle2 size={15} /> Kiểm tra
                </button>
              )}
            </>
          )}
          {run?.status === "review" && (
            <button disabled={!effectiveDataAvailable} title={!effectiveDataAvailable ? "Không thể chốt kỳ khi số liệu chưa được xác thực" : undefined} onClick={() => void action(() => run?.activeRevisionId ? payrollService.closeRun(String(run._id), Number(run.version)) : payrollService.close(period), "Đã chốt kỳ lương", clearLocalOverrideState)} className="rounded-lg bg-[#00A4E8] px-3 py-2 text-sm text-white cursor-pointer hover:bg-[#008FCB] disabled:cursor-not-allowed disabled:opacity-50">
              Chốt kỳ
            </button>
          )}
          {canMarkPayrollPaid(canManage, run?.status) && (
            <button onClick={() => setMarkPaidConfirmOpen(true)} className="inline-flex items-center gap-2 rounded-lg bg-[#00A995] px-3 py-2 text-sm text-white cursor-pointer hover:bg-[#008F7F] font-normal">
              <CheckCircle2 size={15} /> Đánh dấu đã thanh toán
            </button>
          )}
        </div>
        <div className="flex gap-2">
          {run && (
            <button onClick={() => setResetConfirmOpen(true)} className="inline-flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700 cursor-pointer hover:bg-rose-100 font-normal">
              <Trash2 size={15} /> Xóa kỳ lương
            </button>
          )}
          {(run?.status === "review" || run?.status === "closed") && (
            <button onClick={() => setReopenOpen(true)} className="inline-flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-700 cursor-pointer hover:bg-amber-100 font-normal">
              <RefreshCw size={15} /> Mở lại kỳ
            </button>
          )}
        </div>
      </div>
    )}

    <div ref={tableCardRef} className={`rounded-lg border border-outline-variant bg-surface-container-lowest p-4 ${tableFullscreen ? "flex h-dvh w-screen flex-col overflow-hidden rounded-none border-0 sm:p-6" : ""}`}>
      <div className="mb-3 flex flex-wrap justify-between gap-3 text-sm items-center">
        <h3 className="text-base font-medium text-on-surface text-balance">Bảng lương kỳ {period}</h3>
        <div className="flex flex-wrap items-center gap-3">
          {canSeeTable && (
            <div className="relative">
              <Search size={14} aria-hidden="true" className="absolute left-2.5 top-1/2 -translate-y-1/2 text-on-surface-variant" />
              <input
                aria-label="Tìm nhân viên theo tên hoặc mã"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Tìm theo tên hoặc mã..."
                className="w-52 rounded-lg border border-outline-variant bg-surface-container-lowest py-1.5 pl-8 pr-3 text-xs text-on-surface outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"
              />
            </div>
          )}
          <span className={`rounded-full px-3 py-1 text-xs font-medium ${payrollStatusColors[(run?.status as (typeof STEPS)[number]["key"]) || "draft"] || payrollStatusColors.draft}`}>
            {run?.status === "paid" ? "Đã trả lương" : run?.status === "closed" ? "Đã chốt kỳ" : run?.status === "review" ? "Kiểm tra" : "Chuẩn bị"}
          </span>
          {canSeeTable && <button
            type="button"
            onClick={() => void toggleTableFullscreen()}
            aria-label={tableFullscreen ? "Thu nhỏ bảng lương" : "Phóng to bảng lương toàn màn hình"}
            aria-pressed={tableFullscreen}
            title={tableFullscreen ? "Thoát toàn màn hình" : "Xem bảng lương toàn màn hình"}
            className="flex size-9 items-center justify-center rounded-lg border border-outline-variant bg-surface-container-lowest text-on-surface-variant hover:bg-surface-container-low hover:text-primary focus-visible:outline-2 focus-visible:outline-primary"
          >
            {tableFullscreen ? <Minimize2 className="size-4" aria-hidden="true" /> : <Maximize2 className="size-4" aria-hidden="true" />}
          </button>}
        </div>
      </div>

      {run && Object.keys(inputDrafts).length > 0 && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2">
          <span className="text-xs font-normal text-amber-800">
            {`${Object.keys(inputDrafts).length} nhân viên có thay đổi chưa lưu`}
          </span>
          {inlineEditable && Object.keys(inputDrafts).length > 0 && <button type="button" onClick={() => setInputSaveOpen(true)} className="rounded-lg bg-[#00A4E8] px-3 py-1.5 text-xs font-normal text-white hover:bg-[#008FCB] cursor-pointer">Lưu thay đổi</button>}
        </div>
      )}

      {effectiveDataAvailable && <div role="region" aria-label="Bảng lương có thể cuộn ngang và dọc" tabIndex={0} className={`payroll-table-scroll visible-scrollbar overflow-auto overscroll-contain rounded-lg border border-outline-variant ${tableFullscreen ? "min-h-0 flex-1" : "max-h-[60vh]"}`}>
        <table className="w-full min-w-max border-collapse text-left text-sm">
          {run ? (
            <>
              <thead className="sticky top-0 z-10 bg-surface-container-low">
                <tr className="hidden">
                  <th rowSpan={2} className="sticky left-0 z-20 min-w-[180px] border-r border-[#DCE7F4] bg-slate-50 p-3 text-center font-normal">Thông tin nhân viên</th>
                  <th colSpan={PAYROLL_RESULT_FIELDS.length + customVariables.length} className={`border-l p-2 text-center font-normal ${inlineEditable ? "border-[#B8E8FF] bg-[#F1FAFE] text-[#007EB8]" : "border-slate-200 bg-slate-100 text-slate-800"}`}>{inlineEditable ? "Các khoản có thể chỉnh sửa" : "Kết quả bảng lương"}</th>
                  <th className="border-l border-rose-100 bg-rose-50 p-2 text-center font-normal text-rose-800">Khoản khấu trừ</th>
                  <th className="border-l border-[#DCE7F4] bg-slate-100 p-2 text-center font-normal text-slate-800">Thực nhận</th>
                </tr>
                <tr className="border-b border-outline-variant text-xs text-slate-500">
                  <th className="sticky left-0 z-20 min-w-[180px] border-r border-[#DCE7F4] bg-slate-50 p-3 text-center font-normal">Thông tin nhân viên</th>
                  {PAYROLL_RESULT_FIELDS.map(field => <SortHeader key={field.key} label={field.label} sortKey={field.key} activeKey={sortKey} dir={sortDir} onSort={onSort} align="right" />)}
                  {customVariables.map((variable: any) => <th key={variable.code} className="min-w-[145px] border-l border-slate-200 p-3 text-center font-normal text-slate-500">{variable.name}</th>)}
                  <th className="border-l border-slate-200 p-3 text-center font-normal text-slate-500">Hoa hồng</th>
                  <SortHeader label="Tổng khấu trừ" sortKey="deductionTotal" activeKey={sortKey} dir={sortDir} onSort={onSort} align="right" />
                  <SortHeader label="Thực nhận" sortKey="net" activeKey={sortKey} dir={sortDir} onSort={onSort} align="right" />
                  {canSeeTaskKpi && <th className="border-l border-outline-variant p-3 text-center font-normal text-on-surface-variant whitespace-nowrap">KPI công việc</th>}
                </tr>
              </thead>
              <tbody>
                {filteredSortedRunRows.length === 0 ? (
                  <tr><td colSpan={14 + customVariables.length + (canSeeTaskKpi ? 1 : 0)}><EmptyState icon={Search} title="Không tìm thấy nhân viên phù hợp" /></td></tr>
                ) : filteredSortedRunRows.map((line: any) => (
                  <tr key={line.employeeId} className="border-b border-outline-variant last:border-0 hover:bg-slate-50/50">
                    <td className="sticky left-0 z-10 border-r border-[#DCE7F4] bg-white p-3 text-center font-normal text-slate-700">
                      <div>{line.employeeName || "Chưa có tên"}</div>
                      {inputErrors[String(line.employeeId)] && <div className="mt-1 text-[10px] text-rose-600">{inputErrors[String(line.employeeId)]}</div>}
                    </td>
                    {PAYROLL_RESULT_FIELDS.map(field => inlineEditable
                      ? renderResultCell(line, field.key, Number(line.systemValues[field.key]), Number(line[field.key]))
                        : <td key={field.key} className="border-l border-slate-100 p-3 text-center tabular-nums text-slate-600">{field.key === "adjustedBase"
                        ? <button aria-label={`Chi tiết adjustedBase-${line.employeeId}`} onClick={() => void openFormulaRow(line)} className="font-normal text-[#007EB8] underline decoration-dotted cursor-pointer">{formatVnd(Number(line[field.key]))}</button>
                        : formatVnd(Number(line[field.key]))}</td>)}
                    {customVariables.map((variable: any) => {
                      const field = `custom.${variable.code}` as const;
                      const systemValue = Number(line.systemValues?.customValues?.[variable.code] ?? variable.defaultValue ?? 0);
                      const effectiveValue = Number(line.customValues?.[variable.code] ?? systemValue);
                      return inlineEditable
                        ? renderResultCell(line, field, systemValue, effectiveValue)
                        : <td key={field} className="border-l border-slate-100 p-3 text-center tabular-nums text-slate-600">{effectiveValue.toLocaleString()}</td>;
                    })}
                    <td className="border-l border-slate-100 p-3 text-center tabular-nums text-slate-600">{formatVnd(Number(line.commission))}</td>
                    <td className="p-3 text-center font-normal tabular-nums text-rose-700"><span aria-label={`deductionTotal-${line.employeeId}`}>{formatVnd(Number(line.deductionTotal))}</span></td>
                    <td className="p-3 text-center font-normal tabular-nums text-slate-900"><span aria-label={`net-${line.employeeId}`}>{formatVnd(Number(line.net))}</span></td>
                    {canSeeTaskKpi && <td className="border-l border-outline-variant p-3 text-center text-on-surface tabular-nums">{formatKpiPercent(kpiPercentByEmployee[String(line.employeeId)])}</td>}
                  </tr>
                ))}
              </tbody>
              {filteredSortedRunRows.length > 0 && (
                <tfoot>
                  <tr className="border-t border-outline-variant bg-slate-50 font-normal text-slate-700">
                    <td className="p-3">Tổng cộng ({filteredSortedRunRows.length})</td>
                    {PAYROLL_RESULT_FIELDS.map(field => <td key={field.key} className="p-3 text-center tabular-nums">{formatVnd(filteredSortedRunRows.reduce((sum: number, row: any) => sum + Number(row[field.key]), 0))}</td>)}
                    {customVariables.map((variable: any) => <td key={variable.code} className="p-3 text-center tabular-nums">{formatVnd(filteredSortedRunRows.reduce((sum: number, row: any) => sum + Number(row.customValues?.[variable.code] ?? row.systemValues?.customValues?.[variable.code] ?? variable.defaultValue ?? 0), 0))}</td>)}
                    <td className="p-3 text-center tabular-nums">{formatVnd(filteredSortedRunRows.reduce((sum: number, row: any) => sum + Number(row.commission ?? 0), 0))}</td>
                    <td className="p-3 text-center tabular-nums text-rose-700">{formatVnd(filteredSortedRunRows.reduce((s: number, r: any) => s + r.deductionTotal, 0))}</td>
                    <td className="p-3 text-center tabular-nums text-slate-900">{formatVnd(filteredSortedRunRows.reduce((s: number, r: any) => s + r.net, 0))}</td>
                    {canManage && <td className="border-l border-outline-variant p-3 text-center text-on-surface-variant tabular-nums">—</td>}
                  </tr>
                </tfoot>
              )}
            </>
          ) : !canManage ? (
            <tbody>
              <tr><td><EmptyState icon={Lock} title="Bảng lương chưa được tính cho kỳ này" hint="Vui lòng chờ người có quyền bắt đầu tính lương." /></td></tr>
            </tbody>
          ) : (
            <>
              <thead className="sticky top-0 z-10 bg-surface-container-low">
                <tr className="border-b border-outline-variant text-xs text-slate-500">
                  <SortHeader label="Nhân viên" sortKey="employeeName" activeKey={sortKey} dir={sortDir} onSort={onSort} />
                  <SortHeader label="Lương cơ bản" sortKey="monthlySalary" activeKey={sortKey} dir={sortDir} onSort={onSort} align="right" />
                  <SortHeader label="Ngày công" sortKey="workedDays" activeKey={sortKey} dir={sortDir} onSort={onSort} align="center" />
                  <th className="p-3 text-center font-normal text-slate-500">Trạng thái công</th>
                  {canSeeTaskKpi && <th className="border-l border-outline-variant p-3 text-center font-normal text-on-surface-variant whitespace-nowrap">KPI công việc</th>}
                </tr>
              </thead>
              <tbody>
                {results.length === 0 ? (
                  <tr><td colSpan={4 + (canSeeTaskKpi ? 1 : 0)}><EmptyState icon={Inbox} title="Chưa có dữ liệu công" hint='Vui lòng ấn "Tính lương" để đồng bộ công và tạo bảng lương.' /></td></tr>
                ) : filteredSortedDraftRows.length === 0 ? (
                  <tr><td colSpan={4 + (canSeeTaskKpi ? 1 : 0)}><EmptyState icon={Search} title="Không tìm thấy nhân viên phù hợp" /></td></tr>
                ) : (
                  filteredSortedDraftRows.map((row: any) => (
                    <tr key={row.employeeId} className="border-b border-outline-variant last:border-0 hover:bg-slate-50/50">
                      <td className="sticky left-0 z-10 border-r border-[#DCE7F4] bg-white p-3 font-normal text-slate-700"><div>{row.employeeName || "Chưa có tên"}</div>{inputErrors[String(row.employeeId)] && <div className="mt-1 text-[10px] text-rose-600">{inputErrors[String(row.employeeId)]}</div>}</td>
                    <td className="p-3 text-center tabular-nums text-slate-600">{formatVnd(Number(row.monthlySalary))}</td>
                      <td className="p-3 text-center font-normal text-emerald-600">{row.workedDays.toFixed(2)} ngày</td>
                      <td className="p-3 text-center">
                        <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold leading-4 ${
                          row.status === "locked" ? "border border-[#DCDCDC] bg-[#F3F4F6] text-[#555555]" : "bg-[#F0AD4E] text-white"
                        }`}>
                          {row.status === "locked" ? "Đã khóa" : "Bản nháp"}
                        </span>
                      </td>
                      {canSeeTaskKpi && <td className="border-l border-outline-variant p-3 text-center text-on-surface tabular-nums">{formatKpiPercent(kpiPercentByEmployee[String(row.employeeId)])}</td>}
                    </tr>
                  ))
                )}
              </tbody>
            </>
          )}
        </table>
      </div>}
    </div>
    </>}
    </div>
    {inputSaveOpen && (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-[2px]" onClick={() => !inputSaving && setInputSaveOpen(false)}>
        <div className="w-full max-w-md rounded-2xl bg-white shadow-[0_20px_60px_rgba(13,48,78,0.2)]" onClick={event => event.stopPropagation()}>
          <div className="border-b border-[#E8F0F8] bg-[#F8FBFE] p-5">
            <h3 className="font-medium text-[#143963]">Lưu thay đổi dữ liệu lương</h3>
            <p className="mt-1 text-xs text-slate-500">Thay đổi sẽ được lưu cho kỳ {period} và chưa tự động tính lại bảng lương.</p>
          </div>
          <div className="p-5">
            <label className="mb-1 block text-xs font-normal text-slate-700">Lý do đối soát <span className="text-rose-600">*</span></label>
            <textarea autoFocus value={inputReason} onChange={event => setInputReason(event.target.value)} placeholder="Ví dụ: Đối soát theo xác nhận của quản lý" rows={3} className="w-full resize-none rounded-xl border border-[#DCE7F4] px-3 py-2 text-sm outline-none transition-colors focus:border-[#8BDCF9] focus:ring-2 focus:ring-[#00ADFC]/15" />
          </div>
          <div className="flex justify-end gap-2 rounded-b-2xl border-t border-[#E8F0F8] bg-[#F8FBFE] px-5 py-3">
            <button disabled={inputSaving} onClick={() => setInputSaveOpen(false)} className="rounded-xl border border-[#DCE7F4] bg-white px-3 py-2 text-sm text-slate-700 transition-colors hover:bg-[#F8FBFE] disabled:opacity-50 cursor-pointer">Hủy</button>
            <button disabled={inputSaving || !inputReason.trim()} onClick={() => void saveLineOverrides()} className="inline-flex items-center gap-2 rounded-lg bg-[#00A4E8] px-3 py-2 text-sm font-normal text-white disabled:opacity-50 cursor-pointer">
              {inputSaving && <RefreshCw size={14} className="animate-spin" />} Lưu thay đổi
            </button>
          </div>
        </div>
      </div>
    )}
    <ConfirmModal
      open={resetConfirmOpen}
      title="Xóa kỳ lương?"
      description={`Toàn bộ dữ liệu công và lương của kỳ ${period} sẽ bị xóa để tính lại từ đầu. Thao tác này không thể hoàn tác.`}
      confirmLabel="Xóa kỳ lương"
      loading={resetting}
      onCancel={() => setResetConfirmOpen(false)}
      onConfirm={async () => {
        setResetting(true);
        await action(() => payrollService.reset(period), "Đã xóa kỳ lương", clearLocalOverrideState);
        setResetting(false);
        setResetConfirmOpen(false);
      }}
    />
    <PayrollReopenModal
      open={reopenOpen}
      loading={reopening}
      onCancel={() => setReopenOpen(false)}
      onConfirm={async (reason) => {
        if (!run?._id) return;
        setReopening(true);
        await action(
          () => payrollService.reopen(String(run._id), { expectedVersion: Number(run.version), reason }),
          "Đã mở lại kỳ lương về Nháp",
          async () => { clearLocalOverrideState(); await loadLineOverrides(); },
        );
        setReopening(false);
        setReopenOpen(false);
      }}
    />
    <ConfirmModal
      open={markPaidConfirmOpen}
      title="Đánh dấu đã thanh toán?"
      description={`Kỳ lương ${period} sẽ chuyển sang Đã thanh toán và không thể mở lại.`}
      confirmLabel="Đánh dấu đã thanh toán"
      loading={markingPaid}
      onCancel={() => setMarkPaidConfirmOpen(false)}
      onConfirm={async () => {
        if (!run?._id) return;
        setMarkingPaid(true);
        await action(
          () => payrollService.markPaid(String(run._id), { expectedVersion: Number(run.version) }),
          "Đã trả lương",
          clearLocalOverrideState,
        );
        setMarkingPaid(false);
        setMarkPaidConfirmOpen(false);
      }}
    />
    {formulaRow && (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-[2px]" onClick={() => setFormulaRow(null)}>
        <div className="w-full max-w-md max-h-[90dvh] overflow-y-auto overscroll-contain rounded-2xl bg-white p-4 shadow-[0_20px_60px_rgba(13,48,78,0.2)] [&_b]:font-medium sm:p-5" onClick={(e) => e.stopPropagation()}>
          <div className="flex justify-between gap-3"><div className="min-w-0"><h3 className="font-normal text-slate-900">Chi tiết công thức lương</h3><p className="truncate text-xs text-slate-500">{formulaRow.employeeName || formulaRow.employeeId}</p></div><button aria-label="Đóng" onClick={() => setFormulaRow(null)} className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-rose-500 text-white transition-colors hover:bg-rose-600 cursor-pointer" data-erp-modal-close><X size={17} /></button></div>
          {(() => { const detail = buildPayrollDetails(formulaRow.attendance, formulaRow.calculation, formulaRow.vietnam); const money = (value: number) => value.toLocaleString() + " đ"; return <div className="mt-4 space-y-4 text-sm">{formulaLoading && <p className="text-xs text-[#007EB8]">Đang tải snapshot bảng lương mới nhất...</p>}
            <div className="grid grid-cols-1 min-[380px]:grid-cols-2 gap-2 rounded-xl bg-slate-50 p-3 sm:p-4">
              <div><span className="text-xs text-slate-500">Lương cơ bản</span><b className="block">{money(detail.monthlySalary)}</b></div>
              <div><span className="text-xs text-slate-500">Đơn giá giờ</span><b className="block">{money(Math.round(detail.hourlyRate))}</b></div>
              <div><span className="text-xs text-slate-500">Công chuẩn</span><b className="block">{detail.standardDays.toFixed(2)} ngày</b></div>
              <div><span className="text-xs text-slate-500">Công thực tế</span><b className="block">{detail.workedDays.toFixed(2)} ngày</b></div>
              <div><span className="text-xs text-slate-500">Thiếu công</span><b className="block text-rose-600">{detail.shortageDays.toFixed(2)} ngày ({detail.shortageMinutes.toLocaleString()} phút)</b></div>
              <div><span className="text-xs text-slate-500">Phép hưởng lương</span><b className="block">{money(detail.paidLeaveValue)}</b></div>
            </div>
            <div className="rounded-xl border border-slate-200 p-4 space-y-2"><p className="text-xs font-normal  text-slate-500">Thu nhập và điều chỉnh</p>
              {[['Lương theo công', detail.adjustedBase], ['Tăng ca', detail.overtimeValue], ['Phụ cấp', detail.allowances], ['Thưởng', detail.bonuses], ['Điều chỉnh', detail.adjustments]].map(([label, value]) => <div key={String(label)} className="flex justify-between"><span>{label}</span><b>{money(Number(value))}</b></div>)}
              <div className="flex justify-between border-t pt-2 font-normal"><span>Tổng thu nhập</span><b>{money(detail.gross)}</b></div>
            </div>
            <div className="rounded-xl border border-slate-200 p-4 space-y-2"><p className="text-xs font-normal  text-slate-500">Chi tiết các khoản khấu trừ</p>
              {[['BHXH', detail.deductionBreakdown.socialInsurance], ['BHYT', detail.deductionBreakdown.healthInsurance], ['BHTN', detail.deductionBreakdown.unemploymentInsurance], ['Thuế TNCN', detail.deductionBreakdown.personalIncomeTax], ['Khấu trừ khác', detail.deductionBreakdown.otherDeductions], ['Tạm ứng', detail.deductionBreakdown.advances]].map(([label, value]) => <div key={String(label)} className="flex justify-between"><span>{label}</span><b className="text-rose-600">-{money(Number(value))}</b></div>)}
              <div className="flex justify-between border-t pt-2"><span>Tổng khấu trừ</span><b className="text-rose-600">-{money(detail.deductionBreakdown.total || detail.deductions || 0)}</b></div><div className="flex justify-between border-t pt-2 text-base font-normal"><span>Thực nhận</span><b className="text-[#007EB8]">{money(detail.net)}</b></div></div>
          </div>; })()}
        </div>
      </div>
    )}

    {/* Modal Tạo Điều Chỉnh */}
    {(advanceOpen || advancePrintRecord) && <PayrollSalaryAdvanceDialog periodKey={period} employees={(run?.lines?.length ? run.lines : results).map((line: any) => ({ employeeId: String(line.employeeId), employeeName: String(line.employeeName || line.employeeId) }))} record={advancePrintRecord ? { employeeId: advancePrintRecord.employeeId, employeeName: advancePrintRecord.employeeName, kind: "advance", amount: advancePrintRecord.amount, reason: advancePrintRecord.reason, advanceDetails: advancePrintRecord.advanceDetails } : null} onClose={() => { setAdvanceOpen(false); setAdvancePrintRecord(null); }} onSubmit={createAdvance} />}
    {isAdjOpen && (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-[2px]" onClick={() => setIsAdjOpen(false)}>
        <form onSubmit={handleCreateAdjustment} className="flex w-full max-w-md max-h-[90dvh] flex-col rounded-2xl bg-white p-4 shadow-[0_20px_60px_rgba(13,48,78,0.2)] sm:p-5" onClick={(e) => e.stopPropagation()}>
          <div className="flex justify-between items-center gap-3 border-b border-[#E8F0F8] pb-3">
            <h3 className="text-base font-medium text-[#143963]">Thêm khoản lương</h3>
            <button type="button" aria-label="Đóng" onClick={() => setIsAdjOpen(false)} className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-rose-500 text-white transition-colors hover:bg-rose-600 cursor-pointer" data-erp-modal-close><X size={17} /></button>
          </div>
          <div className="-mx-1 flex-1 space-y-3 overflow-y-auto overscroll-contain px-1 py-3 text-sm">
            <div>
              <label className="mb-1 block text-sm text-slate-600">Nhân viên</label>
              <StyledSelect ariaLabel="Nhân viên" value={adjEmployeeId} onChange={setAdjEmployeeId} options={(run?.lines || results).map((r: any) => ({ value: String(r.employeeId), label: r.employeeName || String(r.employeeId) }))} />
            </div>
            <div>
              <label className="mb-1 block text-sm text-slate-600">Loại điều chỉnh</label>
              <StyledSelect ariaLabel="Loại điều chỉnh" value={adjKind} onChange={setAdjKind} options={[{ value: "bonus", label: "Thưởng / Cộng thêm" }, { value: "deduction", label: "Khấu trừ / Phạt" }]} />
            </div>
            <div>
              <label className="mb-1 block text-sm text-slate-600">Số tiền (đ)</label>
              <input
                type="number"
                inputMode="decimal"
                min="0"
                required
                value={adjAmount}
                onChange={(e) => setAdjAmount(e.target.value)}
                placeholder="Ví dụ: 500000"
                className="no-number-spinner h-10 w-full rounded-xl border border-[#DCE7F4] bg-white px-3 text-sm text-slate-700 outline-none transition-colors focus:border-[#8BDCF9] focus:ring-2 focus:ring-[#00ADFC]/15"
              />
            </div>
            <div>
              <label className="mb-1 block text-sm text-slate-600">Lý do điều chỉnh</label>
              <textarea
                required
                rows={3}
                value={adjReason}
                onChange={(e) => setAdjReason(e.target.value)}
                placeholder="Nhập lý do tăng thưởng hoặc phạt..."
                className="w-full rounded-xl border border-[#DCE7F4] px-3 py-2 text-sm text-slate-700 outline-none transition-colors focus:border-[#8BDCF9] focus:ring-2 focus:ring-[#00ADFC]/15"
              />
            </div>
          </div>
          <div className="flex flex-col-reverse gap-2 border-t border-[#E8F0F8] pt-3 sm:flex-row sm:justify-end">
            <button type="button" onClick={() => setIsAdjOpen(false)} className="rounded-xl border border-[#DCE7F4] px-4 py-2 text-sm text-slate-700 transition-colors hover:bg-[#F8FBFE] cursor-pointer">Hủy</button>
            <button type="submit" disabled={adjSaving} className="px-4 py-2 bg-[#00A4E8] hover:bg-[#008FCB] disabled:opacity-40 text-white rounded-lg text-sm cursor-pointer">
              {adjSaving ? "Đang lưu..." : "Lưu"}
            </button>
          </div>
        </form>
      </div>
    )}

  </section>;
}
