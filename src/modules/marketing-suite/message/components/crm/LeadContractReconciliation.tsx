import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { FileSpreadsheet, UploadCloud } from "lucide-react";
import type { LeadContractPhoto, LeadContractReport, LeadContractStatus, LeadReconciliationScope, TelecomCustomerInfo } from "../../../../../../shared/marketing-suite/telecom-invoice";
import { ErpModal } from "../../../../../components/common/ErpModal";
import { TablePagination } from "../../../../../components/common/TablePagination";
import { StyledSelect } from "../../../../../components/common/StyledSelect";
import { primaryCreateButtonClass } from "../../../../../components/common/primaryCreateButton";
import { crmService, type ExtendedLeadCard } from "../../services/crmService";
import { LeadContractPhotos } from "./LeadContractPhotos";
import { cn } from "../../../../student-management/lib/utils";
import { VietnameseDatePicker } from "../../../../student-management/components/Batches/VietnameseDatePicker";

const fieldClass = "min-h-10 min-w-0 w-full rounded-md border border-outline-variant bg-surface-container-lowest px-3 text-sm tabular-nums text-on-surface outline-none focus:border-primary disabled:cursor-not-allowed disabled:opacity-60";
const linkClass = "rounded text-left text-sm font-medium text-primary underline focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50";
const secondaryClass = "inline-flex min-h-9 items-center justify-center gap-2 rounded-md border border-outline-variant bg-surface-container-lowest px-3 text-sm font-medium text-on-surface hover:bg-surface-container-low focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50";
const statuses: Record<LeadContractStatus, string> = {
  matched: "Đầy đủ, khớp thông tin",
  different: "Khác thông tin",
  incomplete: "Chưa đủ thông tin để so",
  excel_only: "Chỉ có trong Excel",
  lead_only: "Chỉ có trên ERP",
  needs_review: "Cần kiểm tra",
  out_of_scope: "Ngoài phạm vi ngày tạo hồ sơ ERP",
};
const statusClass: Record<LeadContractStatus, string> = {
  matched: "bg-primary-container text-on-primary-container",
  different: "bg-error-container text-on-error-container",
  incomplete: "bg-tertiary-container text-on-tertiary-container",
  excel_only: "bg-surface-container text-on-surface-variant",
  lead_only: "bg-surface-container text-on-surface-variant",
  needs_review: "bg-error-container text-on-error-container",
  out_of_scope: "bg-surface-container-low text-on-surface-variant",
};

function vietnamToday() {
  const parts = new Intl.DateTimeFormat("en", { timeZone: "Asia/Ho_Chi_Minh", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  return ["year", "month", "day"].map(key => parts.find(part => part.type === key)!.value).join("-");
}
const displayDay = (value: string) => value.replace(/^(\d{4})-(\d{2})-(\d{2})$/, "$3/$2/$1");

type LeadContractReconciliationProps = {
  onOpenLead: (lead: ExtendedLeadCard) => void;
  onOpenSource?: (photo: LeadContractPhoto) => void;
  onSaved?: () => void;
} & ({ presentation: "page"; onClose?: () => void } | { presentation?: "modal"; onClose: () => void });

export function LeadContractReconciliation({
  onClose, onOpenLead, onOpenSource, onSaved, presentation = "modal",
}: LeadContractReconciliationProps) {
  const [view, setView] = useState<"excel" | "review">("excel");
  const content = <>
    <div className="flex flex-wrap gap-4 border-b border-outline-variant" role="group" aria-label="Nội dung đối soát">
      {([["excel", "Bảng kê Excel"], ["review", "Ảnh chờ kiểm tra"]] as const).map(([value, label]) =>
        <button type="button" key={value} aria-pressed={view === value} onClick={() => setView(value)}
          className="min-h-10 border-b-2 border-transparent px-1 py-2 text-sm font-medium text-on-surface-variant hover:text-primary focus-visible:outline-2 focus-visible:outline-primary aria-pressed:border-primary aria-pressed:text-primary">
          {label}
        </button>)}
    </div>
    <div hidden={view !== "excel"}><ExcelComparison onOpenLead={onOpenLead} /></div>
    {view === "review" && <LeadContractPhotos onOpenSource={onOpenSource} onSaved={onSaved} />}
  </>;
  if (presentation === "page") return <section aria-label="Đối soát nhà mạng" className="mx-auto w-full max-w-7xl space-y-3 text-on-surface">
    {content}
  </section>;
  return <ErpModal native maxWidth="max-w-6xl" title="Đối soát nhà mạng" onClose={onClose}>
    {content}
  </ErpModal>;
}

function ExcelComparison({ onOpenLead }: { onOpenLead: (lead: ExtendedLeadCard) => void }) {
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
    setScopeResult(undefined); setScopeError(""); setReport(undefined);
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
    setReport(undefined);
    try {
      const result = await crmService.reconcileLeadContracts(file, provider, Number(year), Number(quarter), { from, to }, controller.signal);
      if (!controller.signal.aborted) { setReport(result); setFilter("all"); setPage(1); }
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Không đối soát được file Excel.");
    } finally {
      if (!controller.signal.aborted) setWorking(false);
    }
  }

  function selectFile(files: File[]) {
    if (!files.length || working) return;
    setReport(undefined); setError("");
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
  const comparisonRows = report ? report.excelRows
    ? [...report.excelRows, ...report.rows.filter(row => row.status === "lead_only" || (row.status === "needs_review" && !row.sourceRows?.length))] : report.rows : [];
  const visible = comparisonRows.filter(row => filter === "all" || row.status === filter);
  if (!providers && !error) return <p role="status" className="text-pretty text-sm text-on-surface-variant">Đang tải nhà cung cấp…</p>;
  if (!providers) return <div className="space-y-2">
    <p role="alert" className="text-pretty text-sm text-error">{error}</p>
    <button type="button" className={linkClass} onClick={() => { setError(""); setAttempt(n => n + 1); }}>Tải lại</button>
  </div>;

  return <div className="space-y-3">
    <form onSubmit={submit} className="space-y-3" aria-busy={working}>
      <div className="grid items-stretch gap-3 lg:grid-cols-2">
        <section aria-label="Phạm vi khách hàng trên ERP" className="min-w-0 space-y-4 rounded-md border border-outline-variant bg-surface-container-lowest p-4 sm:p-5">
          <h2 className="border-b border-outline-variant pb-3 text-balance text-sm font-semibold leading-5">Hồ sơ khách hàng trên ERP</h2>
          <div className="space-y-1.5 text-sm"><span>Nhà mạng</span>
            <StyledSelect ariaLabel="Nhà mạng" className="min-h-10" value={provider} disabled={working || counting}
              options={providers.map(item => ({ value: item, label: item }))}
              onChange={value => { setProvider(value); setReport(undefined); }} />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="min-w-0 space-y-1.5 text-sm"><span>Từ ngày tạo hồ sơ</span>
              <VietnameseDatePicker ariaLabel="Từ ngày tạo hồ sơ" required disabled={working || counting} min="2000-01-01" max={to || "2100-12-31"} value={from}
                variant="filter" className={cn(fieldClass, "pr-10 focus-visible:ring-0")}
                ariaInvalid={Boolean(scopeError)} ariaDescribedBy={`${rangeHintId}${scopeError ? ` ${scopeErrorId}` : ""}`}
                portalTarget={() => fileInput.current?.closest<HTMLElement>("dialog") || document.body}
                onChange={value => { setFrom(value); setScopeError(""); setReport(undefined); }} />
            </div>
            <div className="min-w-0 space-y-1.5 text-sm"><span>Đến ngày tạo hồ sơ</span>
              <VietnameseDatePicker ariaLabel="Đến ngày tạo hồ sơ" required disabled={working || counting} min={from || "2000-01-01"} max="2100-12-31" value={to}
                variant="filter" className={cn(fieldClass, "pr-10 focus-visible:ring-0")}
                ariaInvalid={Boolean(scopeError)} ariaDescribedBy={`${rangeHintId}${scopeError ? ` ${scopeErrorId}` : ""}`}
                portalTarget={() => fileInput.current?.closest<HTMLElement>("dialog") || document.body}
                onChange={value => { setTo(value); setScopeError(""); setReport(undefined); }} />
            </div>
          </div>
          <p id={rangeHintId} className="text-pretty text-xs text-on-surface-variant">Phạm vi dùng ngày tạo hồ sơ, tính đủ hai đầu ngày theo giờ Việt Nam.</p>
          <div className="flex flex-wrap items-center gap-3 border-t border-outline-variant pt-3">
            <button type="button" disabled={working || counting} className={secondaryClass} onClick={() => void previewScope()}>{counting ? "Đang đếm hồ sơ…" : "Đếm hồ sơ ERP"}</button>
            <span className="text-xs text-on-surface-variant">Xem trước, không bắt buộc</span>
          </div>
          {scopeError && <p id={scopeErrorId} role="alert" className="text-pretty text-sm text-error">{scopeError}</p>}
          {scope && <div role="status" className="space-y-1 rounded-md border border-outline-variant bg-surface-container-lowest p-3 text-sm tabular-nums">
            <p className="text-pretty">{scope.leadCount} hồ sơ khách hàng trong phạm vi {displayDay(scope.from)} – {displayDay(scope.to)}.</p>
            {scope.invalidCodeCount > 0 && <p className="text-pretty text-error">{scope.invalidCodeCount} hồ sơ thiếu hoặc sai mã nhà mạng, cần kiểm tra trước khi ghép.</p>}
            {scope.missingDateCount > 0 && <p className="text-pretty text-error">{scope.missingDateCount} hồ sơ thiếu ngày tạo, chưa thể xác định phạm vi.</p>}
          </div>}
        </section>
        <section aria-label="Bảng kê nhà mạng" className="min-w-0 space-y-4 rounded-md border border-outline-variant bg-surface-container-lowest p-4 sm:p-5">
          <h2 className="border-b border-outline-variant pb-3 text-balance text-sm font-semibold leading-5">Bảng kê nhà mạng</h2>
          <p className="text-pretty text-xs text-on-surface-variant">Chọn kỳ trên bảng kê rồi tải tệp để so với hồ sơ ERP.</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5 text-sm"><span>Quý</span>
              <StyledSelect ariaLabel="Quý" className="min-h-10" value={quarter} disabled={working}
                options={[1, 2, 3, 4].map(item => ({ value: String(item), label: `Quý ${item}` }))}
                onChange={value => { setQuarter(value); setReport(undefined); }} />
            </div>
            <label className="block min-w-0 space-y-1.5 text-sm"><span>Năm</span>
              <input type="number" className={fieldClass} value={year} min={2000} max={2100} required disabled={working}
                onChange={event => { setYear(event.target.value); setReport(undefined); }} />
            </label>
          </div>
          <div role="group" aria-label="Vùng kéo thả Excel" className={cn("flex min-h-40 flex-col items-center justify-center gap-3 rounded-md border border-dashed p-4 text-center", dragging ? "border-primary bg-primary/10" : "border-outline-variant bg-surface")}
            onDragOver={event => { event.preventDefault(); if (!working) setDragging(true); }}
            onDragLeave={event => { if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setDragging(false); }}
            onDrop={event => { event.preventDefault(); setDragging(false); selectFile(Array.from(event.dataTransfer.files)); }}>
            {file ? <FileSpreadsheet aria-hidden="true" className="size-7 text-primary" /> : <UploadCloud aria-hidden="true" className="size-7 text-on-surface-variant" />}
            <p className="max-w-full wrap-anywhere text-pretty text-sm font-medium">{file?.name || "Kéo thả file Excel vào đây"}</p>
            {file && <p className="text-xs tabular-nums text-on-surface-variant">{(file.size / 1024 / 1024).toFixed(2)} MB</p>}
            <button type="button" disabled={working} className={secondaryClass} onClick={() => fileInput.current?.click()}>{file ? "Đổi file Excel" : "Chọn file Excel"}</button>
            <input ref={fileInput} aria-label="File bảng kê (.xlsx)" type="file" className="sr-only" tabIndex={-1} accept=".xlsx" disabled={working}
              aria-invalid={Boolean(fileError)} aria-describedby={`${fileHintId}${fileError ? ` ${fileErrorId}` : ""}`}
              onChange={event => { selectFile(Array.from(event.target.files || [])); event.target.value = ""; }} />
          </div>
          <p id={fileHintId} className="text-pretty text-xs text-on-surface-variant">Một file .xlsx, tối đa 10 MB. Quý/năm là kỳ trên bảng kê, độc lập với khoảng ngày tạo hồ sơ ERP bên trái.</p>
          {fileError && <p id={fileErrorId} role="alert" className="text-pretty text-sm text-error">{fileError}</p>}
        </section>
      </div>
      <div className="flex flex-col gap-3 rounded-md border border-outline-variant bg-surface-container-lowest p-4 sm:flex-row sm:items-center sm:justify-between">
        <p className="max-w-xl text-pretty text-xs text-on-surface-variant">So tên, địa chỉ, dịch vụ và mốc thời gian. Giữ nguyên các dòng Excel lặp, không đối chiếu tiền.</p>
        <button type="submit" className={cn(primaryCreateButtonClass, "min-h-10 shrink-0 rounded-md")} disabled={working || !file}>{working ? "Đang đối soát…" : "Đối soát bảng kê"}</button>
      </div>
    </form>
    {error && <p id={errorId} role="alert" className="text-pretty text-sm text-error">{error}</p>}
    {report && <section aria-label="Kết quả đối soát" className="space-y-3 rounded-md border border-outline-variant bg-surface-container-lowest p-4">
      <p role="status" className="text-pretty text-sm tabular-nums">
        {report.excelCount} mã trong Excel · {report.sourceRowCount ?? report.excelCount} dòng · {report.duplicates} dòng có thông tin lặp (vẫn giữ đủ)
      </p>
      {report.scope && <p className="text-pretty text-sm tabular-nums">Đã xét {report.scope.leadCount} hồ sơ ERP tạo từ {displayDay(report.scope.from)} đến {displayDay(report.scope.to)}. Hồ sơ ngoài phạm vi chưa được so thông tin.</p>}
      {report.sheetName && <p className="text-pretty text-xs text-on-surface-variant">Bảng: {report.sheetName} · {report.period}. Mốc hòa mạng được so riêng, kể cả khách hòa mạng từ các năm trước.</p>}
      {report.invalidRows.length > 0 && <p className="text-pretty text-sm text-error">
        {report.invalidRows.length} dòng thiếu mã hoặc mã sai định dạng (dòng {report.invalidRows.slice(0, 12).join(", ")}{report.invalidRows.length > 12 ? "…" : ""}).
      </p>}
      <div className="max-w-xs space-y-1.5 text-sm">
        <span>Lọc kết quả</span>
        <StyledSelect ariaLabel="Lọc kết quả" className="min-h-10" value={filter}
          options={[{ value: "all", label: `Tất cả (${comparisonRows.length})` },
            ...Object.entries(statuses).map(([value, label]) => ({ value, label: `${label} (${comparisonRows.filter(row => row.status === value).length})` }))]}
          onChange={value => { setFilter(value as typeof filter); setPage(1); }} />
      </div>
      {visible.length ? <div className="overflow-hidden rounded-md border border-outline-variant bg-surface-container-lowest">
        <div role="region" aria-label="Bảng kết quả đối soát, có thể cuộn ngang" tabIndex={0}
          className="overflow-x-auto focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
          <table aria-label="Đối soát theo từng dòng Excel" className="min-w-5xl w-full text-left text-sm">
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
          </table>
        </div>
        <TablePagination appearance="erp" currentPage={page} totalPages={Math.ceil(visible.length / pageSize)}
          pageSize={pageSize} totalItems={visible.length} itemLabel="dòng" onPageChange={setPage} onPageSizeChange={setPageSize} />
      </div> : <p className="text-pretty text-sm text-on-surface-variant">Chưa có dòng nào ở trạng thái này.</p>}
    </section>}
  </div>;
}

function customerValue(info: TelecomCustomerInfo | undefined, key: keyof TelecomCustomerInfo) {
    const raw = info?.[key];
    if (!raw) return "Chưa có";
    if (Array.isArray(raw)) return raw.length ? raw.join("; ") : "Chưa có";
    if (key === "activatedAt") return raw.replace(/^(\d{4})-(\d{2})-(\d{2})$/, "$3/$2/$1").replace(/^(\d{4})-(\d{2})$/, "$2/$1");
    return raw;
}

function CustomerComparison({ excel, lead }: { excel?: TelecomCustomerInfo; lead?: TelecomCustomerInfo }) {
  const fields = [["customerName", "Tên khách hàng"], ["address", "Địa chỉ"], ["services", "Dịch vụ"], ["activatedAt", "Mốc hòa mạng / kích hoạt"], ["periods", "Kỳ đối soát"]] as const;
  return <table className="mt-2 w-full text-left text-xs">
    <thead><tr>{["Thông tin", "Bảng kê", "Hồ sơ ERP"].map(label => <th key={label} scope="col" className="border-b border-outline-variant px-2 py-1 font-medium">{label}</th>)}</tr></thead>
    <tbody>{fields.map(([key, label]) => <tr key={key} className="border-b border-outline-variant">
      <th scope="row" className="px-2 py-1 align-top font-medium">{label}</th>
      <td className="wrap-anywhere px-2 py-1 align-top">{customerValue(excel, key)}</td>
      <td className="wrap-anywhere px-2 py-1 align-top">{customerValue(lead, key)}</td>
    </tr>)}</tbody>
  </table>;
}
