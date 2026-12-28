import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import { ModuleNavigation, ModuleNavigationButton } from "../../../../../components/common/ModuleNavigation";
import { Building2, CalendarRange, Layers, CircleHelp, CircleAlert, CalendarX, CalendarDays, ChevronRight, Images, Search, FileSpreadsheet, UploadCloud, History, Plus, Database, Users, ArrowLeftRight, CircleCheck, Info } from "lucide-react";
import type { LeadContractPhoto, LeadContractReport, LeadContractStatus, LeadReconciliationScope, TelecomCustomerInfo } from "../../../../../../shared/marketing-suite/telecom-invoice";
import { ErpModal } from "../../../../../components/common/ErpModal";
import { TablePagination } from "../../../../../components/common/TablePagination";
import { StyledSelect } from "../../../../../components/common/StyledSelect";
import { primaryCreateButtonClass } from "../../../../../components/common/primaryCreateButton";
import { crmService, type ExtendedLeadCard } from "../../services/crmService";
import { ExcelHistoryDialog, comparisonRowsFor, statuses, useExcelHistory } from "./ExcelHistoryDialog";
import { ContractImageLead } from "./ContractImageLead";
import { LeadContractPhotos } from "./LeadContractPhotos";
import { cn } from "../../../../student-management/lib/utils";
import { VietnameseDatePicker } from "../../../../student-management/components/Batches/VietnameseDatePicker";

const fieldClass = "min-h-10 min-w-0 w-full rounded-md border border-outline-variant bg-surface-container-lowest px-3 text-sm tabular-nums text-on-surface outline-none focus:border-primary disabled:cursor-not-allowed disabled:opacity-60";
const linkClass = "rounded text-left text-sm font-medium text-primary underline focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50";
const secondaryClass = "inline-flex min-h-9 items-center justify-center gap-2 rounded-md border border-outline-variant bg-surface-container-lowest px-3 text-sm font-medium text-on-surface hover:bg-surface-container-low focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50";
const statusIcons = {
  all: Layers, matched: CircleCheck, different: ArrowLeftRight, incomplete: CircleAlert,
  excel_only: FileSpreadsheet, lead_only: Database, needs_review: CircleHelp, out_of_scope: CalendarX,
};

const statusClass: Record<LeadContractStatus | "all", string> = {
  all: "bg-primary/10 text-change-flat",
  matched: "bg-change-up/10 text-change-up",
  different: "bg-tertiary-container text-on-tertiary-container",
  incomplete: "bg-change-down/10 text-change-down",
  excel_only: "bg-change-down/10 text-change-down",
  lead_only: "bg-purple-600/10 text-purple-600",
  needs_review: "bg-primary/10 text-change-flat",
  out_of_scope: "bg-surface-container-low text-on-surface-variant",
};

const shortStatus: Record<LeadContractStatus, string> = {
  ...statuses, matched: "Khớp thông tin", incomplete: "Thiếu thông tin", out_of_scope: "Ngoài phạm vi",
};

function ResultBadge({ status }: { status: LeadContractStatus }) {
  const Icon = statusIcons[status];
  return <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium", statusClass[status])}>
    <Icon aria-hidden className="size-4 shrink-0"/>{shortStatus[status]}
  </span>;
}

function vietnamToday() {
  const parts = new Intl.DateTimeFormat("en", { timeZone: "Asia/Ho_Chi_Minh", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  return ["year", "month", "day"].map(key => parts.find(part => part.type === key)!.value).join("-");
}
const displayDay = (value: string) => value.replace(/^(\d{4})-(\d{2})-(\d{2})$/, "$3/$2/$1");

type LeadContractReconciliationProps = {
  historyKey?: string;
  onOpenLead: (lead: ExtendedLeadCard) => void;
  onOpenSource?: (photo: LeadContractPhoto) => void;
  onSaved?: () => void;
} & ({ presentation: "page"; onClose?: () => void } | { presentation?: "modal"; onClose: () => void });

export function LeadContractReconciliation(props: LeadContractReconciliationProps) {
  return <ReconciliationWorkspace key={props.historyKey} {...props}/>;
}

function ReconciliationWorkspace({
  onClose, onOpenLead, onOpenSource, onSaved, historyKey, presentation = "modal",
}: LeadContractReconciliationProps) {
  const [view, setView] = useState<"excel" | "review">("excel");
  const history = useExcelHistory(historyKey);
  const content = <>
    <ModuleNavigation label="Đối soát nhà mạng" activeValue={view} layout={presentation === "page" ? "sidebar" : "horizontal"} pinToViewport>
      <ModuleNavigationButton active={view === "excel"} icon={<FileSpreadsheet/>} onClick={() => setView("excel")}>Bảng kê Excel</ModuleNavigationButton>
      <ModuleNavigationButton active={view === "review"} icon={<Images/>} onClick={() => setView("review")}>Ảnh chờ kiểm tra</ModuleNavigationButton>
    </ModuleNavigation>
    <div className="min-w-0 flex-1 space-y-4 p-1 sm:p-2 lg:p-0">
    <div hidden={view !== "excel"}><ExcelComparison history={history} onOpenLead={onOpenLead} standalone={presentation === "page"} /></div>
    {view === "review" && <ContractImageLead key={historyKey} storageKey={historyKey} onSaved={onSaved} />}
    {view === "review" && <LeadContractPhotos onOpenSource={onOpenSource} onSaved={onSaved} />}
    </div>
  </>;
  if (presentation === "page") return <section aria-label="Đối soát nhà mạng" className="flex min-h-full w-full min-w-0 flex-col gap-3 text-on-surface">
    {content}
  </section>;
  return <ErpModal native maxWidth="max-w-6xl" title="Đối soát nhà mạng" onClose={onClose}>
    {content}
  </ErpModal>;
}

function ExcelComparison({ onOpenLead, standalone, history }: {
  history: ReturnType<typeof useExcelHistory>;
  onOpenLead: (lead: ExtendedLeadCard) => void;
  standalone: boolean;
}) {
  const [setup, setSetup] = useState(false);
  const close = () => setSetup(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const historyTrigger = useRef<HTMLButtonElement>(null);
  function closeHistory(restoreFocus: boolean) {
    setHistoryOpen(false);
    if (restoreFocus) requestAnimationFrame(() => historyTrigger.current?.focus());
  }
  const { record } = history;
  const results = useRef<HTMLElement>(null);
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<LeadContractReport["rows"][number]>();
  const today = vietnamToday();
  const [providers, setProviders] = useState<string[]>();
  const [provider, setProvider] = useState("");
  const [year, setYear] = useState(today.slice(0, 4));
  const [quarter, setQuarter] = useState(String(Math.ceil(Number(today.slice(5, 7)) / 3)));
  const [from, setFrom] = useState(`${today.slice(0, 7)}-01`);
  const [to, setTo] = useState(today);
  const [scopeResult, setScopeResult] = useState<{ key: string; data: LeadReconciliationScope }>();
  const [counting, setCounting] = useState(false);
  const [scopeError, setScopeError] = useState("");
  const [file, setFile] = useState<File>();
  const [fileError, setFileError] = useState("");
  const [dragging, setDragging] = useState(false);
  const [report, setReport] = useState<LeadContractReport>();
  const [filter, setFilter] = useState<LeadContractStatus | "all">("all");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [working, setWorking] = useState(false);
  const [opening, setOpening] = useState("");
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const errorId = useId();
  const fileHintId = useId();
  const rangeHintId = useId();
  const scopeErrorId = useId();
  const fileErrorId = useId();
  const fileInput = useRef<HTMLInputElement>(null);
  const request = useRef<AbortController>(null);
  const scopeRequest = useRef<AbortController>(null);
  const scopeKey = `${provider}:${from}:${to}`;
  const scope = scopeResult?.key === scopeKey ? scopeResult.data : undefined;
  useEffect(() => {
    const controller = new AbortController();
    void crmService.getLeadContractProviders(controller.signal).then(items => {
      if (!controller.signal.aborted) { setProviders([...new Set(["FPT", "VNPT", ...items])]); setProvider("FPT"); }
    }).catch(cause => {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Không tải được nhà cung cấp.");
    });
    return () => { controller.abort(); request.current?.abort(); scopeRequest.current?.abort(); };
  }, [attempt]);

  async function previewScope() {
    scopeRequest.current?.abort();
    setScopeResult(undefined); setScopeError(""); if (!standalone) setReport(undefined);
    if (!from || !to || from > to) { setScopeError("Chọn khoảng ngày hợp lệ; Từ ngày không được sau Đến ngày."); return; }
    const controller = new AbortController();
    scopeRequest.current = controller;
    setCounting(true);
    try {
      const data = await crmService.getLeadReconciliationScope(provider, from, to, controller.signal);
      if (!controller.signal.aborted) setScopeResult({ key: scopeKey, data });
    } catch (cause) {
      if (!controller.signal.aborted) setScopeError(cause instanceof Error ? cause.message : "Không đếm được hồ sơ khách hàng. Thử lại.");
    } finally { if (!controller.signal.aborted) setCounting(false); }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!file || working) return;
    if (!from || !to || from > to) { setScopeError("Chọn khoảng ngày hợp lệ; Từ ngày không được sau Đến ngày."); return; }
    scopeRequest.current?.abort(); setCounting(false); setScopeError("");
    const controller = new AbortController();
    request.current = controller;
    setWorking(true);
    setError("");
    if (!standalone) setReport(undefined);
    const run = { name: file.name, provider, year: Number(year), quarter: Number(quarter), from, to };
    try {
      const result = await crmService.reconcileLeadContracts(file, provider, Number(year), Number(quarter), { from, to }, controller.signal);
      if (!controller.signal.aborted) {
        if (standalone) record(run, result);
        showReport(result);
        if (standalone) setFile(undefined);
        close();
      }
    } catch (cause) {
      if (!controller.signal.aborted) {
        if (standalone) record(run);
        setError(cause instanceof Error ? cause.message : "Không đối soát được file Excel.");
      }
    } finally {
      if (!controller.signal.aborted) setWorking(false);
    }
  }

  function selectFile(files: File[]) {
    if (!files.length || working) return;
    if (!standalone) setReport(undefined);
    setError("");
    if (files.length !== 1 || !/\.xlsx$/i.test(files[0].name) || files[0].size > 10 * 1024 * 1024) {
      setFile(undefined); setFileError("Chọn một file .xlsx tối đa 10 MB."); return;
    }
    setFile(files[0]); setFileError("");
  }

  async function openLead(id: string) {
    if (opening) return;
    setError("");
    setOpening(id);
    try {
      onOpenLead(await crmService.getLeadContractLead(id));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Không mở được hồ sơ ERP.");
    } finally {
      setOpening("");
    }
  }
  const comparisonRows = useMemo(() => report ? comparisonRowsFor(report) : [], [report]);
  const filters = useMemo(() => {
    const counts = new Map<LeadContractStatus, number>();
    for (const row of comparisonRows) counts.set(row.status, (counts.get(row.status) ?? 0) + 1);
    return (["all", ...Object.keys(statuses)] as (LeadContractStatus | "all")[]).map(value => ({
      value, label: value === "all" ? "Tất cả" : shortStatus[value],
      count: value === "all" ? comparisonRows.length : counts.get(value) ?? 0,
    })).filter(option => option.count || (option.value !== "incomplete" && option.value !== "out_of_scope"));
  }, [comparisonRows]);
  const query = search.trim().toLocaleLowerCase("vi");
  const visible = comparisonRows.filter(row => (filter === "all" || row.status === filter) &&
    (!query || [row.code, row.excelCode, row.customerName, row.excel?.customerName, row.lead?.customerName]
      .some(value => value?.toLocaleLowerCase("vi").includes(query))));
  function showReport(result: LeadContractReport) {
    setReport(result);
    setSelected(undefined);
    setSearch("");
    setFilter("all");
    setPage(1);
    if (providers) setError("");
  }
  const historyDialog = historyOpen && <ExcelHistoryDialog history={history} onClose={() => closeHistory(true)}
    onRestore={result => {
      showReport(result);
      closeHistory(false);
      requestAnimationFrame(() => results.current?.focus());
    }}/>;
  const providerNotice = !error ? <p role="status" className="text-pretty text-sm text-on-surface-variant">Đang tải nhà cung cấp…</p> : <div className="space-y-2">
    <p role="alert" className="text-pretty text-sm text-error">{error}</p>
    <button type="button" className={linkClass} onClick={() => { setError(""); setAttempt(n => n + 1); }}>Tải lại</button>
  </div>;

  const pageHeader = standalone && <header className="flex flex-wrap items-center justify-between gap-3">
    <div className="min-w-0 space-y-2">
      <h1 className="text-balance text-xl font-semibold sm:text-2xl">Đối soát nhà mạng</h1>
      {report && <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs tabular-nums text-on-surface-variant sm:text-sm">
        {report.provider && <span className="inline-flex items-center gap-1.5 font-semibold text-on-surface"><Building2 aria-hidden className="size-4"/>{report.provider}</span>}
        {report.period && <span className="inline-flex items-center gap-1.5"><CalendarDays aria-hidden className="size-4"/>{report.period}</span>}
        {report.scope && <>
          <span className="inline-flex items-center gap-1.5"><CalendarRange aria-hidden className="size-4"/>{displayDay(report.scope.from)} – {displayDay(report.scope.to)}</span>
          <span className="inline-flex items-center gap-1.5"><Database aria-hidden className="size-4"/>{report.scope.leadCount} hồ sơ ERP</span>
        </>}
        <span className="inline-flex items-center gap-1.5"><FileSpreadsheet aria-hidden className="size-4 text-change-up"/>{report.sourceRowCount ?? report.excelRows?.length ?? report.excelCount} dòng Excel</span>
        {report.duplicates > 0 && <span>{report.duplicates} dòng lặp · {report.excelCount} mã riêng</span>}
      </div>}
    </div>
      <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto">
      <button type="button" ref={historyTrigger} className={cn(secondaryClass, "min-h-10 rounded-lg px-2 sm:px-3")} aria-haspopup="dialog" onClick={() => setHistoryOpen(true)}>
        <History aria-hidden className="size-4"/>Lịch sử đối soát
      </button>
      <button type="button" className={cn(primaryCreateButtonClass, "min-h-10 rounded-lg bg-on-primary-container text-primary-container whitespace-normal px-2 text-sm hover:bg-on-primary-container/90 sm:px-3")} aria-haspopup="dialog" onClick={() => setSetup(true)}>
      <Plus aria-hidden className="size-4"/>Bắt đầu đối soát
      </button>
      </div>
  </header>;
  if (!providers && !report && !setup) return <div className="space-y-4">{pageHeader}{historyDialog}{providerNotice}</div>;
  const form = !providers ? providerNotice : <form onSubmit={submit} className="min-w-0" aria-busy={working}>
    <div className="space-y-4 py-4">
      <div className="grid min-w-0 gap-3 sm:grid-cols-2">
        <div className="space-y-1.5 text-sm"><span>Nhà mạng</span>
          <StyledSelect ariaLabel="Nhà mạng" className="min-h-10" value={provider} disabled={working || counting}
            options={providers.map(item => ({ value: item, label: item }))}
            onChange={value => { setProvider(value); if (!standalone) setReport(undefined); }} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5 text-sm"><span>Quý</span>
            <StyledSelect ariaLabel="Quý" className="min-h-10" value={quarter} disabled={working}
              options={[1, 2, 3, 4].map(item => ({ value: String(item), label: `Quý ${item}` }))}
              onChange={value => { setQuarter(value); if (!standalone) setReport(undefined); }} />
          </div>
          <label className="block min-w-0 space-y-1.5 text-sm"><span>Năm</span>
            <input type="number" className={fieldClass} value={year} min={2000} max={2100} required disabled={working}
              onChange={event => { setYear(event.target.value); if (!standalone) setReport(undefined); }} />
          </label>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="min-w-0 space-y-1.5 text-sm"><span>Từ ngày tạo hồ sơ</span>
          <VietnameseDatePicker ariaLabel="Từ ngày tạo hồ sơ" required disabled={working || counting} min="2000-01-01" max={to || "2100-12-31"} value={from}
            variant="filter" className={cn(fieldClass, "pr-10 focus-visible:ring-0")}
            ariaInvalid={Boolean(scopeError)} ariaDescribedBy={`${rangeHintId}${scopeError ? ` ${scopeErrorId}` : ""}`}
            portalTarget={() => fileInput.current?.closest<HTMLElement>("dialog") || document.body}
            onChange={value => { setFrom(value); setScopeError(""); if (!standalone) setReport(undefined); }} />
        </div>
        <div className="min-w-0 space-y-1.5 text-sm"><span>Đến ngày tạo hồ sơ</span>
          <VietnameseDatePicker ariaLabel="Đến ngày tạo hồ sơ" required disabled={working || counting} min={from || "2000-01-01"} max="2100-12-31" value={to}
            variant="filter" className={cn(fieldClass, "pr-10 focus-visible:ring-0")}
            ariaInvalid={Boolean(scopeError)} ariaDescribedBy={`${rangeHintId}${scopeError ? ` ${scopeErrorId}` : ""}`}
            portalTarget={() => fileInput.current?.closest<HTMLElement>("dialog") || document.body}
            onChange={value => { setTo(value); setScopeError(""); if (!standalone) setReport(undefined); }} />
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p id={rangeHintId} className="text-pretty text-xs text-on-surface-variant">Tính trọn hai ngày đầu và cuối theo giờ Việt Nam.</p>
        <button type="button" disabled={working || counting} className={cn(secondaryClass, "min-h-10")} onClick={() => void previewScope()}>
          <Users className="size-4" aria-hidden />{counting ? "Đang đếm hồ sơ…" : "Đếm hồ sơ ERP"}
        </button>
      </div>
      {scopeError && <p id={scopeErrorId} role="alert" className="text-pretty text-sm text-error">{scopeError}</p>}
      {scope && <div role="status" className="space-y-1 rounded-lg bg-primary/10 p-3 text-sm tabular-nums">
        <p className="text-pretty">{scope.leadCount} hồ sơ khách hàng trong phạm vi {displayDay(scope.from)} – {displayDay(scope.to)}.</p>
        {scope.invalidCodeCount > 0 && <p className="text-pretty text-error">{scope.invalidCodeCount} hồ sơ thiếu hoặc sai mã nhà mạng, cần kiểm tra trước khi ghép.</p>}
        {scope.missingDateCount > 0 && <p className="text-pretty text-error">{scope.missingDateCount} hồ sơ thiếu ngày tạo, chưa thể xác định phạm vi.</p>}
      </div>}
      <div role="group" aria-label="Vùng kéo thả Excel" className="min-w-0"
        onDragOver={event => { event.preventDefault(); if (!working) setDragging(true); }}
        onDragLeave={event => { if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setDragging(false); }}
        onDrop={event => { event.preventDefault(); setDragging(false); selectFile(Array.from(event.dataTransfer.files)); }}>
        <button type="button" disabled={working} onClick={() => fileInput.current?.click()}
          aria-label={file ? "Đổi file Excel" : "Chọn file Excel"}
          aria-describedby={fileError ? fileErrorId : fileHintId}
          className={cn("flex min-h-28 w-full md:min-h-32 flex-col items-center justify-center gap-2 rounded-lg border border-dashed px-3 py-2 md:py-4 text-center hover:border-primary hover:bg-primary/5 focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-wait",
            file ? "border-change-up bg-change-up/5" : "border-outline-variant bg-surface-container-low",
            dragging && "border-primary bg-primary/10", fileError && "border-error")}>
          {file ? <CircleCheck aria-hidden className="size-6 text-change-up"/> : <UploadCloud aria-hidden className="size-6 text-change-up"/>}
          <span role="status" className="max-w-full wrap-anywhere text-pretty text-sm font-medium">{file?.name || "Kéo thả file Excel vào đây"}</span>
          <span className="text-sm font-medium text-change-flat underline underline-offset-2">{file ? "Đổi file Excel" : "Chọn file Excel"}</span>
          <span id={fileHintId} className="text-xs tabular-nums text-on-surface-variant">{file ? file.size < 1048576 ? Math.ceil(file.size / 1024) + " KB" : (file.size / 1024 / 1024).toLocaleString("vi-VN", { maximumFractionDigits: 2 }) + " MB" : "Một tệp .xlsx, tối đa 10 MB"}</span>
        </button>
        <input ref={fileInput} aria-label="File bảng kê (.xlsx)" type="file" className="sr-only" tabIndex={-1} accept=".xlsx" disabled={working}
          aria-invalid={Boolean(fileError)} aria-describedby={`${fileHintId}${fileError ? ` ${fileErrorId}` : ""}`}
          onChange={event => { selectFile(Array.from(event.target.files || [])); event.target.value = ""; }} />
      </div>
      <p className="text-pretty text-xs text-on-surface-variant">Kỳ trên bảng kê có thể khác ngày tạo hồ sơ ERP.</p>
      {fileError && <p id={fileErrorId} role="alert" className="text-pretty text-sm text-error">{fileError}</p>}
    </div>
    {error && <p id={errorId} role="alert" className="mb-3 text-pretty text-sm text-error">{error}</p>}
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-outline-variant pt-3 md:pt-4">
      <p className="flex max-w-sm items-start gap-2 text-pretty text-xs text-on-surface-variant">
        <Info aria-hidden className="size-4 shrink-0"/>Giữ nguyên các dòng Excel lặp. Không đối chiếu tiền.
      </p>
      <div className="ml-auto flex w-full items-center justify-end gap-2 sm:w-auto">
        {standalone && <button type="button" className={cn(secondaryClass, "min-h-10 px-4")} disabled={working} onClick={dismiss}>Hủy</button>}
        <button type="submit" className={cn(primaryCreateButtonClass, "min-h-10 flex-1 rounded-lg bg-on-primary-container text-primary-container hover:bg-on-primary-container/90 sm:flex-none")} disabled={working || !file}
          aria-describedby={!file ? fileHintId : undefined}>
          <ArrowLeftRight aria-hidden className="size-4"/>{working ? "Đang đối soát…" : "Đối soát bảng kê"}
        </button>
      </div>
    </div>
    </form>;
  function dismiss() {
    if (working) return;
    scopeRequest.current?.abort();
    setScopeResult(undefined); setCounting(false); if (providers) setError(""); setScopeError(""); setFileError(""); setFile(undefined);
    close();
  }
  return <div className="space-y-4">
    {pageHeader}
    {historyDialog}
    {standalone ? setup && <ErpModal native maxWidth="max-w-3xl" className="space-y-1 rounded-xl sm:p-6" titleClassName="rounded-sm focus-visible:outline-1 focus-visible:outline-offset-4 focus-visible:outline-primary" title="Bắt đầu đối soát" onClose={dismiss} closeDisabled={working}>{form}</ErpModal> : form}
    {standalone && !report && providers && <div className="space-y-2 rounded-lg border border-outline-variant bg-surface-container-lowest p-8 text-center">
      <FileSpreadsheet className="mx-auto size-10 text-change-up" aria-hidden/>
      <h2 className="text-balance text-lg font-semibold">Chưa có kết quả đối soát</h2>
      <p className="text-pretty text-sm text-on-surface-variant">Chọn “Bắt đầu đối soát” để so sánh bảng kê Excel với hồ sơ khách hàng.</p>
    </div>}
    {!providers && !setup && providerNotice}
    {standalone && providers && !setup && error && <p id={errorId} role="alert" className="text-pretty text-sm text-error">{error}</p>}
    {report && <section ref={results} tabIndex={-1} aria-label="Kết quả đối soát" className={cn("min-w-0 space-y-4 rounded-xl focus-visible:outline-2 focus-visible:outline-primary", !standalone && "border border-outline-variant bg-surface-container-lowest p-3 sm:p-5")}>
      {!standalone && <>
      <p role="status" className="text-pretty text-sm tabular-nums">
        {report.excelCount} mã trong Excel · {report.sourceRowCount ?? report.excelCount} dòng · {report.duplicates} dòng có thông tin lặp (vẫn giữ đủ)
      </p>
      {report.scope && <p className="text-pretty text-sm tabular-nums">Đã xét {report.scope.leadCount} hồ sơ ERP tạo từ {displayDay(report.scope.from)} đến {displayDay(report.scope.to)}. Hồ sơ ngoài phạm vi chưa được so thông tin.</p>}
      {report.sheetName && <p className="text-pretty text-xs text-on-surface-variant">Bảng: {report.sheetName} · {report.period}. Mốc hòa mạng được so riêng, kể cả khách hòa mạng từ các năm trước.</p>}
      </>}
      {report.invalidRows.length > 0 && <p className="text-pretty text-sm text-error">
        {report.invalidRows.length} dòng thiếu mã hoặc mã sai định dạng (dòng {report.invalidRows.slice(0, 12).join(", ")}{report.invalidRows.length > 12 ? "…" : ""}).
      </p>}
      {standalone && <div className={cn("grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3", filters.length === 6 ? "xl:grid-cols-6" : "lg:grid-cols-4")}
        role="group" aria-label="Lọc theo trạng thái">
        {filters.map(({ value, label, count }) => {
          const Icon = statusIcons[value];
          return <button key={value} type="button" aria-pressed={filter === value}
            onClick={() => { setFilter(value); setPage(1); }}
            className={cn("flex min-w-0 items-center gap-2 rounded-xl border p-2.5 text-left hover:border-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary sm:gap-3 sm:p-3",
              filter === value ? "border-primary bg-primary/5 ring-1 ring-inset ring-primary" : "border-outline-variant bg-surface-container-lowest")}>
            <span className={cn("grid size-8 shrink-0 place-items-center rounded-lg sm:size-10 sm:rounded-xl", statusClass[value])}>
              <Icon aria-hidden className="size-4 sm:size-5"/>
            </span>
            <span className="text-pretty text-xs font-medium text-on-surface-variant">
              {label}
              <span className={cn("mt-0.5 block text-xl font-semibold tabular-nums sm:text-2xl", statusClass[value], "bg-transparent")}>{count}</span>
            </span>
          </button>;
        })}
      </div>}
      {!standalone && <div className="max-w-xs space-y-1.5 text-sm">
        <span>Lọc kết quả</span>
        <StyledSelect ariaLabel="Lọc kết quả" className="min-h-10" value={filter}
          options={[{ value: "all", label: `Tất cả (${comparisonRows.length})` },
            ...Object.entries(statuses).map(([value, label]) => ({ value, label: `${label} (${comparisonRows.filter(row => row.status === value).length})` }))]}
          onChange={value => { setFilter(value as typeof filter); setPage(1); }} />
      </div>}
      <div className="overflow-hidden rounded-xl border border-outline-variant bg-surface-container-lowest">
        {standalone && <div className="flex flex-wrap items-center justify-between gap-3 border-b border-outline-variant p-3 sm:px-5 sm:py-4">
          <div className="flex items-center gap-2">
            <h2 className="text-balance text-base font-semibold sm:text-lg">Kết quả đối soát</h2>
            <span role="status" className="rounded-md bg-surface-container-low px-2 py-1 text-xs tabular-nums text-on-surface-variant">{visible.length} dòng</span>
          </div>
          <label className="relative w-full sm:max-w-xs">
            <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-on-surface-variant"/>
            <span className="sr-only">Tìm mã hoặc tên khách hàng</span>
            <input type="search" className={cn(fieldClass, "pl-9")} placeholder="Tìm mã hoặc tên khách hàng" value={search}
              onChange={e => { setSearch(e.target.value); setPage(1); }} />
          </label>
        </div>}
        {visible.length ? <>
        <div role="region" aria-label="Bảng kết quả đối soát, có thể cuộn ngang" tabIndex={0}
          className="overflow-x-auto focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
          <table aria-label="Đối soát theo từng dòng Excel" className={cn("w-full text-left text-sm", !standalone && "min-w-5xl")}>
            {standalone ? <>
              <thead className="bg-surface-container-low text-xs text-on-surface-variant">
                <tr>
                  <th scope="col" className="px-4 py-3 font-medium">{report.identityLabel || "Mã hợp đồng"}</th>
                  <th scope="col" className="hidden px-3 py-3 font-medium sm:table-cell">Khách hàng</th>
                  <th scope="col" className="hidden px-3 py-3 font-medium lg:table-cell">Địa chỉ lắp đặt</th>
                  <th scope="col" className="hidden px-3 py-3 font-medium xl:table-cell">Dịch vụ</th>
                  <th scope="col" className="px-3 py-3 font-medium">Kết quả</th>
                  <th scope="col" className="px-3 py-3 text-right font-medium"><span className="sr-only sm:not-sr-only">Thao tác</span></th>
                </tr>
              </thead>
              <tbody className="tabular-nums">{visible.slice((page - 1) * pageSize, page * pageSize).map(row => {
                const info = row.excel ?? row.lead;
                const name = info?.customerName || row.customerName || "Chưa có tên";
                const note = row.issue || row.differences?.map(diff => diff.label).join(", ");
                return <tr key={`${row.sourceRows?.join("-") || row.leadId || "lead"}:${row.code}`}
                  className="border-t border-outline-variant hover:bg-surface-container-low">
                  <td className="wrap-anywhere px-3 py-3 sm:px-4">
                    <span className="font-semibold">{row.excelCode || row.code}</span>
                    <p className="text-xs text-on-surface-variant sm:hidden">{name}</p>
                    <p className="hidden text-xs text-on-surface-variant sm:block">{row.sourceRows?.length ? `Dòng ${row.sourceRows.join(", ")}` : "Hồ sơ ERP"}</p>
                  </td>
                  <td className="hidden max-w-xs wrap-anywhere px-3 py-3 sm:table-cell">
                    {row.leadId ? <button type="button" className="rounded text-left font-medium text-change-flat underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-primary" disabled={Boolean(opening)} onClick={() => void openLead(row.leadId!)}>{name}</button> : <span>{name}</span>}
                    {info?.address && <p className="truncate text-xs text-on-surface-variant lg:hidden" title={info.address}>{info.address}</p>}
                  </td>
                  <td className="hidden max-w-xs wrap-anywhere px-3 py-3 lg:table-cell">{info?.address || "—"}</td>
                  <td className="hidden wrap-anywhere px-3 py-3 xl:table-cell">{customerValue(info, "services")}</td>
                  <td className="max-w-xs wrap-anywhere px-2 py-3 sm:px-3">
                    <ResultBadge status={row.status}/>
                    {note && <p className={cn("mt-1 line-clamp-2 text-pretty text-xs", statusClass[row.status], "bg-transparent")} title={note}>{note}</p>}
                  </td>
                  <td className="px-2 py-3 text-right sm:px-4">
                    <button type="button" className={cn(secondaryClass, "gap-1 border-transparent px-1 text-on-primary-container hover:bg-primary/10 sm:px-2")} onClick={() => setSelected(row)}>
                      <span className="sr-only">So sánh {row.code}</span><span aria-hidden className="hidden whitespace-nowrap sm:inline">So sánh</span>
                      <ChevronRight aria-hidden className="size-4"/>
                    </button>
                  </td>
                </tr>;
              })}</tbody>
            </> : <>
            <thead className="bg-surface-container">
              <tr>{["STT / dòng Excel", report.identityLabel || "Mã đối soát", "Tên khách hàng", "Địa chỉ", "Dịch vụ", "Thời gian", "Kết quả / hồ sơ ERP"].map(label =>
                <th key={label} scope="col" className="px-3 py-2 font-medium">{label}</th>)}</tr>
            </thead>
            <tbody>{visible.slice((page - 1) * pageSize, page * pageSize).map(row =>
              <tr key={`${row.sourceRows?.join("-") || row.leadId || "lead"}:${row.code}`} className="border-t border-outline-variant">
                <td className="px-3 py-2 align-top tabular-nums">
                  <p>{row.sourceSerial || "—"}</p>
                  <p className="text-pretty text-xs text-on-surface-variant">{row.sourceRows?.length ? `Dòng ${row.sourceRows.join(", ")}` : "Ngoài Excel"}</p>
                </td>
                <td className="wrap-anywhere px-3 py-2 align-top font-medium tabular-nums">{row.excelCode || row.code}</td>
                <td className="wrap-anywhere px-3 py-2 align-top">{customerValue(row.excel || row.lead, "customerName")}</td>
                <td className="wrap-anywhere px-3 py-2 align-top">{customerValue(row.excel || row.lead, "address")}</td>
                <td className="px-3 py-2 align-top">{customerValue(row.excel || row.lead, "services")}</td>
                <td className="px-3 py-2 align-top">
                  <p className="text-pretty">{customerValue(row.excel || row.lead, "periods")}</p>
                  {(row.excel || row.lead)?.activatedAt && <p className="mt-1 text-pretty text-xs text-on-surface-variant">Hòa mạng: {customerValue(row.excel || row.lead, "activatedAt")}</p>}
                </td>
                <td className="px-3 py-2 align-top">
                  <span className={cn("inline-flex max-w-full items-center rounded-full px-2 py-1 text-xs font-medium", statusClass[row.status])}>{statuses[row.status]}</span>
                  {row.leadCreatedAt && <p className="mt-1 text-pretty text-xs text-on-surface-variant">Tạo hồ sơ: {new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" }).format(new Date(row.leadCreatedAt))}</p>}
                  {row.issue && <p className="mt-1 text-pretty text-xs text-on-surface-variant">{row.issue}</p>}
                  {row.differences?.length ? <ul className="mt-2 list-inside list-disc space-y-1 text-xs">{row.differences.map(item => <li key={item.field}>
                    {item.label}: {item.reason === "different" ? `Bảng kê “${item.excel}” · ERP “${item.lead}”` : item.reason === "missing_both" ? "cả bảng kê và hồ sơ ERP đều thiếu dữ liệu" : item.reason === "missing_lead" ? "hồ sơ ERP chưa có dữ liệu" : "bảng kê chưa có dữ liệu"}.
                  </li>)}</ul> : null}
                  {row.leadId ? <button type="button" className={linkClass} disabled={Boolean(opening)}
                    onClick={() => void openLead(row.leadId!)}>{opening === row.leadId ? "Đang mở…" : row.customerName || "Mở hồ sơ ERP"}</button> : "—"}
                  {(row.excel || row.lead) && <details className="mt-2">
                    <summary className="cursor-pointer rounded text-primary focus-visible:outline-1 focus-visible:outline-primary">So sánh {row.sourceRows?.length ? `dòng ${row.sourceRows.join(", ")}` : "hồ sơ"} · {row.code}</summary>
                    <CustomerComparison excel={row.excel} lead={row.lead} />
                    {row.sourceRows?.length ? <p className="mt-2 text-pretty text-xs tabular-nums">Dòng Excel: {row.sourceRows.join(", ")}</p> : null}
                  </details>}
                </td>
              </tr>)}</tbody>
            </>}
          </table>
        </div>
        <TablePagination appearance="erp" currentPage={page} totalPages={Math.ceil(visible.length / pageSize)}
          pageSize={pageSize} totalItems={visible.length} itemLabel="dòng" onPageChange={setPage} onPageSizeChange={setPageSize} />
        </> : <p className="p-8 text-center text-pretty text-sm text-on-surface-variant">{query ? "Không có dòng phù hợp. Hãy thử mã hoặc tên khác." : "Chưa có dòng nào ở trạng thái này."}</p>}
      </div>
    </section>}
    {selected && <ErpModal native maxWidth="max-w-3xl" className="rounded-xl sm:p-6" title={`So sánh ${selected.code}`} onClose={() => setSelected(undefined)}>
      <div className="flex flex-wrap items-center gap-2 text-sm text-on-surface-variant">
        <ResultBadge status={selected.status}/>
        {selected.sourceRows?.length ? "Dòng " + selected.sourceRows.join(", ") : ""}
      </div>
      {selected.issue && <p className="text-pretty text-sm text-on-surface-variant">{selected.issue}</p>}
      {selected.leadCreatedAt && <p className="text-sm tabular-nums text-on-surface-variant">Ngày tạo hồ sơ ERP {new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" }).format(new Date(selected.leadCreatedAt))}</p>}
      {report?.sheetName && <p className="text-pretty text-xs text-on-surface-variant">Bảng {report.sheetName} · {report.period}{selected.sourceSerial && ` · STT ${selected.sourceSerial}`}</p>}
      <div className="overflow-hidden rounded-xl border border-outline-variant">
        <CustomerComparison excel={selected.excel} lead={selected.lead} differences={selected.differences} code={selected.code} excelCode={selected.excelCode}/>
      </div>
      {selected.leadId && <button type="button" disabled={Boolean(opening)} className={secondaryClass}
        onClick={() => { const id = selected.leadId!; setSelected(undefined); void openLead(id); }}>Mở hồ sơ ERP</button>}
    </ErpModal>}
  </div>;
}

function customerValue(info: TelecomCustomerInfo | undefined, key: keyof TelecomCustomerInfo) {
    const raw = info?.[key];
    if (!raw) return "Chưa có";
    if (Array.isArray(raw)) return raw.length ? raw.join("; ") : "Chưa có";
    if (key === "activatedAt") return raw.replace(/^(\d{4})-(\d{2})-(\d{2})$/, "$3/$2/$1").replace(/^(\d{4})-(\d{2})$/, "$2/$1");
    return raw;
}

function CustomerComparison({ excel, lead, differences, code, excelCode }: { code?: string; excelCode?: string; excel?: TelecomCustomerInfo; lead?: TelecomCustomerInfo; differences?: LeadContractReport["rows"][number]["differences"] }) {
  const fields = [["customerName", "Tên khách hàng"], ["address", "Địa chỉ"], ["services", "Dịch vụ"], ["activatedAt", "Mốc hòa mạng / kích hoạt"], ["periods", "Kỳ đối soát"]] as const;
  return <table className={cn("w-full text-left text-xs", code ? "table-fixed sm:text-sm" : "mt-2")}>
    <thead className="bg-surface-container-low text-on-surface-variant"><tr>{["Thông tin", "Bảng kê Excel", "Hồ sơ ERP"].map(label => <th key={label} scope="col" className="border-b border-outline-variant px-2 py-3 font-medium">{label}</th>)}</tr></thead>
    <tbody>
      {code && <tr className="border-b border-outline-variant">
        <th scope="row" className="px-2 py-3 font-medium">Mã hợp đồng</th>
        <td className="wrap-anywhere px-2 py-3">{excel || excelCode ? excelCode || code : "—"}</td>
        <td className="wrap-anywhere px-2 py-3">{lead ? code : "—"}</td>
      </tr>}
      {fields.map(([key, label]) => <tr key={key} className={cn("border-b border-outline-variant last:border-0", differences?.some(diff => diff.field === key) && "bg-tertiary-container text-on-tertiary-container")}>
      <th scope="row" className="px-2 py-3 align-top font-medium">{label}</th>
      <td className="wrap-anywhere px-2 py-3 align-top">{customerValue(excel, key)}</td>
      <td className="wrap-anywhere px-2 py-3 align-top">{customerValue(lead, key)}</td>
    </tr>)}</tbody>
  </table>;
}
