import { crmService } from "../../services/crmService";
import { readReport, updateReports } from "./excelReportStore";
import { useEffect, useRef, useState } from "react";
import { ArrowRight, FileSpreadsheet, Upload } from "lucide-react";
import type { LeadContractReport, LeadContractStatus } from "../../../../../../shared/marketing-suite/telecom-invoice";
import { ErpModal } from "../../../../../components/common/ErpModal";
import { TablePagination } from "../../../../../components/common/TablePagination";
import { cn } from "../../../../student-management/lib/utils";

export const statuses: Record<LeadContractStatus, string> = {
  matched: "Đầy đủ, khớp thông tin",
  different: "Khác thông tin",
  incomplete: "Chưa đủ thông tin để so",
  excel_only: "Chỉ có trong Excel",
  lead_only: "Chỉ có trên ERP",
  needs_review: "Cần kiểm tra",
  out_of_scope: "Ngoài phạm vi ngày tạo hồ sơ ERP",
};

export function comparisonRowsFor(report: LeadContractReport) {
  if (!report.excelRows) return report.rows;
  return [...report.excelRows, ...report.rows.filter(row =>
    row.status === "lead_only" || (row.status === "needs_review" && !row.sourceRows?.length))];
}

type Run = { name: string; provider: string; year: number; quarter: number; from: string; to: string };
type Counts = Record<LeadContractStatus, number>;
type Entry = Run & {
  time: number;
  reportId?: string;
  result: null | {
    counts: Counts; excelRows: number; codes: number; duplicates: number; invalid: number; leads?: number;
  };
};
const keys = Object.keys(statuses) as LeadContractStatus[];
const date = new Intl.DateTimeFormat("vi-VN", {
  day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Ho_Chi_Minh",
});
const day = (value: string) => value.split("-").reverse().join("/");
const limit = 50;
const isCount = (value: number) => Number.isSafeInteger(value) && value >= 0;

function load(key?: string): Entry[] {
  if (!key) return [];
  try {
    const rows: unknown = JSON.parse(localStorage.getItem(key) || "[]");
    if (!Array.isArray(rows)) return [];
    return rows.filter((item: Entry) => {
      if (!item || (item.reportId !== undefined && typeof item.reportId !== "string") || ![item.provider, item.name, item.from, item.to].every(value => typeof value === "string")
        || !isCount(item.year) || ![1, 2, 3, 4].includes(item.quarter)
        || !isCount(item.time) || !Number.isFinite(new Date(item.time).getTime())) return false;
      const r = item.result;
      return r === null || (r?.counts && keys.every(k => isCount(r.counts[k])) &&
        [r.excelRows, r.codes, r.duplicates, r.invalid].every(isCount) && (r.leads === undefined || isCount(r.leads)));
    }).slice(0, limit);
  } catch { return []; }
}

export function useExcelHistory(historyKey?: string) {
  const key = historyKey ? historyKey + ":excel" : undefined;
  const [entries, setEntries] = useState(() => load(key));
  const [temporary, setTemporary] = useState(!key);
  const pending = useRef(new Map<string, LeadContractReport>());
  const [volatile, setVolatile] = useState(false);
  async function restore(id: string) {
    return pending.current.get(id) ?? (key ? await readReport(key, id) : undefined);
  }
  function record(run: Run, report?: LeadContractReport) {
    const counts: Counts = { matched: 0, different: 0, incomplete: 0, excel_only: 0, lead_only: 0, needs_review: 0, out_of_scope: 0 };
    if (report) for (const row of comparisonRowsFor(report)) counts[row.status]++;
    const reportId = report ? crypto.getRandomValues(new Uint32Array(4)).join("-") : undefined;
    const entry: Entry = { reportId,
      ...run, time: Date.now(),
      result: report ? {
        counts, codes: report.excelCount, excelRows: report.sourceRowCount ?? report.excelRows?.length ?? report.excelCount,
        invalid: report.invalidRows.length, duplicates: report.duplicates, leads: report.scope?.leadCount,
      } : null,
    };
    const previous = key && !temporary ? load(key) : entries;
    const next = [entry, ...previous].slice(0, limit);
    setEntries(next);
    const expired = previous.slice(limit - 1).flatMap(row => row.reportId ? [row.reportId] : []);
    for (const id of expired) pending.current.delete(id);
    if (reportId && report) pending.current.set(reportId, report);
    if (!key) return;
    try { localStorage.setItem(key, JSON.stringify(next)); setTemporary(false); }
    catch { setTemporary(true); return; }
    if (reportId || expired.length) {
      void updateReports(key, expired, reportId, report).then(() => {
        if (reportId) pending.current.delete(reportId);
      }).catch(() => setVolatile(true));
    }
  }
  return { entries, record, temporary, restore, volatile };
}

export function ExcelHistoryDialog({ history, onClose, onRestore }: {
  onRestore: (report: LeadContractReport) => void;
  history: ReturnType<typeof useExcelHistory>; onClose: () => void;
}) {
  const { entries, temporary } = history;
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(10);
  const [loading, setLoading] = useState<Entry>();
  const [missing, setMissing] = useState(new Set<string>());
  const [error, setError] = useState("");
  const request = useRef<AbortController | undefined>(undefined);
  const picker = useRef<HTMLInputElement>(null);
  const retry = useRef<Entry | undefined>(undefined);
  const active = useRef(false);
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; request.current?.abort(); };
  }, []);
  async function open(item: Entry) {
    const id = item.reportId;
    if (loading || !id) return;
    setError("");
    setLoading(item);
    const report = await history.restore(id).catch(() => undefined);
    if (!active.current) return;
    if (report && Array.isArray(report.rows) && Array.isArray(report.invalidRows)) {
      onRestore(report);
      return;
    }
    setMissing(prev => new Set(prev).add(id));
    setLoading(undefined);
    setError("Trình duyệt không còn dữ liệu từng dòng. Chọn lại tệp để đối soát với ERP hiện tại.");
  }

  async function rerun(item: Entry, file: File) {
    if (loading) return;
    if (!/\.xlsx$/i.test(file.name) || file.size > 10 * 1024 * 1024) {
      setError("Chọn một file .xlsx tối đa 10 MB.");
      return;
    }
    const { provider, year, quarter, from, to } = item;
    const controller = new AbortController();
    request.current = controller;
    setError("");
    setLoading(item);
    try {
      const report = await crmService.reconcileLeadContracts(file, provider, year, quarter, { from, to }, controller.signal);
      if (!controller.signal.aborted) {
        history.record({ name: file.name, provider, year, quarter, from, to }, report);
        onRestore(report);
      }
    } catch (cause) {
      if (!controller.signal.aborted) {
        setError(cause instanceof Error ? cause.message : "Không đối soát được file Excel.");
        setLoading(undefined);
      }
    }
  }
  return <ErpModal native maxWidth="max-w-4xl" className="rounded-xl sm:p-6" title="Lịch sử đối soát" onClose={onClose}>
    <p className="text-pretty text-sm text-on-surface-variant">
      {temporary ? "Chỉ hiển thị trong phiên xem này." : "50 lần gần nhất của bạn trên trình duyệt này."} {entries.some(item => !item.reportId) && "Các lần thiếu dữ liệu từng dòng cần chọn lại tệp để đối soát với ERP hiện tại."}
      {history.volatile && <span role="status"> Trình duyệt không lưu được một số kết quả chi tiết. Bạn có thể mở lại trong phiên này.</span>}
    </p>
    <input ref={picker} hidden type="file" accept=".xlsx" aria-label="Chọn tệp để đối soát lại"
      onChange={event => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = "";
        if (file && retry.current) void rerun(retry.current, file);
      }}/>
    {error && <p role="alert" className="text-pretty text-sm text-error">{error}</p>}
    {!entries.length ? <div className="space-y-2 py-8 text-center">
      <FileSpreadsheet className="mx-auto size-10 text-change-up" aria-hidden/>
      <p className="text-pretty text-sm">Chưa có lần đối soát nào. Chọn “Bắt đầu đối soát” để kiểm tra bảng kê.</p>
    </div> : <div className="overflow-hidden rounded-xl border border-outline-variant">
      <table className="block w-full text-left text-sm tabular-nums sm:table" aria-label="Các lần đối soát">
        <thead className="sr-only bg-surface-container-low text-xs text-on-surface-variant sm:not-sr-only">
          <tr>
            {["Bảng kê", "Thời gian", "Số mã", "Trạng thái", "Thao tác"].map(label =>
              <th key={label} scope="col" className="px-3 py-3 font-medium last:text-right">{label}</th>)}
          </tr>
        </thead>
        <tbody className="block divide-y divide-outline-variant sm:table-row-group">
      {entries.slice((page - 1) * size, page * size).map((item, index) => {
        const result = item.result;
        const problems = result && (result.invalid > 0 || keys.some(key => key !== "matched" && result.counts[key] > 0));
        const needsFile = !result || !item.reportId || missing.has(item.reportId);
        const time = date.format(item.time);
        return <tr key={item.reportId || item.time + ":" + index}
          className={cn("relative grid grid-cols-2 items-center gap-2 p-3 sm:table-row sm:p-0", !needsFile && "hover:bg-surface-container-low")}>
          <td className="col-span-2 min-w-0 wrap-anywhere sm:max-w-48 sm:px-3 sm:py-3">
            <p className="font-semibold">{item.provider} · Quý {item.quarter}/{item.year}</p>
            <p className="text-xs text-on-surface-variant">{item.name}</p>
            {needsFile && <p className="text-xs text-on-surface-variant">{day(item.from)} – {day(item.to)}</p>}
          </td>
          <td className="text-xs text-on-surface-variant sm:px-3 sm:py-3">
            <time dateTime={new Date(item.time).toISOString()}>{time}</time>
          </td>
          <td className="text-right sm:px-3 sm:py-3 sm:text-left">{result ? result.codes : "—"}<span className="sm:hidden"> mã</span></td>
          <td className="sm:px-3 sm:py-3">
            <span className={cn("inline-flex rounded-full px-2.5 py-1 text-xs font-medium",
              !result ? "bg-error-container text-on-error-container" : needsFile ? "bg-surface-container-low text-on-surface-variant" :
              problems ? "bg-tertiary-container text-on-tertiary-container" : "bg-change-up/10 text-change-up")}>
              {!result ? "Thất bại" : needsFile ? "Chỉ lưu thống kê" : problems ? "Cần xem lại" : "Hoàn tất"}
            </span>
          </td>
          <td className="sm:px-3 sm:py-3">
            <button type="button" disabled={!!loading}
              aria-label={(needsFile ? "Chọn tệp để đối soát lại " : "Mở lại kết quả · Xem kết quả ") + item.name + " · " + time}
              className={cn("ml-auto flex min-h-10 items-center justify-end gap-1 rounded-lg px-1 text-right text-xs font-semibold text-on-primary-container hover:bg-primary/10 focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-60 sm:text-sm",
                !needsFile && "after:absolute after:inset-0")}
              onClick={() => {
                if (needsFile) { retry.current = item; picker.current?.click(); }
                else void open(item);
              }}>
              {loading === item ? <span role="status">{needsFile ? "Đang đối soát…" : "Đang mở…"}</span> :
                needsFile ? <><Upload className="size-4 shrink-0" aria-hidden/>Chọn tệp</> :
                <>Xem kết quả<ArrowRight className="size-4 shrink-0" aria-hidden/></>}
            </button>
          </td>
        </tr>;
      })}
        </tbody>
      </table>
    </div>}
    {entries.length > 10 && <TablePagination appearance="erp" currentPage={page} totalPages={Math.ceil(entries.length / size)}
      pageSize={size} totalItems={entries.length} itemLabel="lần" pageSizeOptions={[10, 25, 50]} showAllOption={false}
      onPageChange={setPage} onPageSizeChange={value => { setPage(1); setSize(value); }}/>}
  </ErpModal>;
}
