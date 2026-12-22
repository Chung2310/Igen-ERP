import { AdminDatePicker } from "../../../components/user-admin/AdminDatePicker";
import { useEffect, useState } from "react";
import { useBranchOptional } from "../../../context/BranchContext";
import { useAuth } from "../../../context/AuthContext";
import { reportColumns, reportGroups, type ReportGroup, type ReportMetric, type ReportRow, type ReportTemplate } from "../../../shared/financeCustomReport";
import { financeManagement } from "../api/financeManagement.api";
import { buttonClass, DataTable, exportCsv, inputClass, money } from "../components/ManagementUI";

const keys = Object.keys(reportColumns) as ReportMetric[];
const message = (error: unknown) => error instanceof Error ? error.message : "Không thể xử lý báo cáo.";

export default function CustomReportPage() {
  const branchId = useBranchOptional()?.activeBranchId || "";
  const { userProfile } = useAuth();
  return <ReportEditor key={[userProfile?.companyCode, userProfile?.uid, branchId].join("/")} branchId={branchId} />;
}

function ReportEditor({ branchId }: { branchId: string }) {
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Ho_Chi_Minh" }).format(new Date());
  const [from, setFrom] = useState(today.slice(0, 7) + "-01");
  const [to, setTo] = useState(today);
  const [group, setGroup] = useState<ReportGroup>("month");
  const [columns, setColumns] = useState<ReportMetric[]>(keys);
  const [templates, setTemplates] = useState<ReportTemplate[]>([]);
  const [name, setName] = useState("");
  const [rows, setRows] = useState<ReportRow[]>();
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const suffix = branchId ? "?branchId=" + encodeURIComponent(branchId) : "";
  const path = "/custom-reports/templates" + suffix;
  const headers = [reportGroups[group], ...columns.map(k => reportColumns[k])];
  const exists = templates.some(item => item.name === name.trim());
  useEffect(() => {
    const controller = new AbortController();
    financeManagement<ReportTemplate[]>(path, undefined, "GET", controller.signal)
      .then(items => { if (!controller.signal.aborted) setTemplates(items); })
      .catch(cause => { if (!controller.signal.aborted) setError(message(cause)); })
      .finally(() => { if (!controller.signal.aborted) setBusy(false); });
    return () => controller.abort();
  }, [path]);

  function reset() { setRows(undefined); setNotice(""); setError(""); }
  async function perform(action: "run" | "save" | "export") {
    setError(""); setNotice(""); setBusy(true);
    try {
      if (action === "save") {
        setTemplates(await financeManagement<ReportTemplate[]>(path, { name: name.trim(), group, columns }, "PUT"));
        setName(name.trim());
        setNotice("Đã lưu cách nhóm và chỉ số cho chi nhánh này.");
      } else if (action === "run") {
        setRows(undefined);
        setRows(await financeManagement<ReportRow[]>("/custom-reports/run" + suffix, { from, to, group, columns }));
      } else if (rows) {
        await exportCsv("Bao-cao-" + from + "-" + to, headers, rows.map(row => [row.period, ...row.values]));
      }
    } catch (cause) { setError(message(cause)); }
    finally { setBusy(false); }
  }

  return <section className="space-y-4 text-sm" aria-label="Báo cáo tùy chỉnh">
    <h2 className="text-lg font-semibold">Báo cáo tùy chỉnh</h2>
    <form onSubmit={event => { event.preventDefault(); void perform("run"); }}>
      <fieldset disabled={busy} className="min-w-0 space-y-4">
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <label>Mẫu cá nhân
            <select className={inputClass} value={exists ? name.trim() : ""} onChange={event => {
              const item = templates.find(t => t.name === event.target.value);
              reset(); setName(item?.name ?? ""); setGroup(item?.group ?? "month"); setColumns(item?.columns ?? keys);
            }}>
              <option value="">Tạo báo cáo mới</option>
              {templates.map(item => <option key={item.name} value={item.name}>{item.name}</option>)}
            </select>
          </label>
          <AdminDatePicker label="Từ ngày" required max={to} value={from} onChange={value => { reset(); setFrom(value); }} />
          <AdminDatePicker label="Đến ngày" required min={from} value={to} onChange={value => { reset(); setTo(value); }} />
          <label>Nhóm theo
            <select className={inputClass} value={group} onChange={e => { reset(); setGroup(e.target.value as ReportGroup); }}>
              {Object.entries(reportGroups).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
          </label>
        </div>
        <fieldset className="flex flex-wrap gap-3">
          <legend className="mb-2 font-semibold">Chỉ số (đồng)</legend>
          {keys.map(key => <label key={key} className="flex items-center gap-2">
            <input type="checkbox" checked={columns.includes(key)} onChange={() => {
              reset(); setColumns(columns.includes(key) ? columns.filter(k => k !== key) : [...columns, key]);
            }} />{reportColumns[key]}
          </label>)}
        </fieldset>
        {!columns.length && <p role="alert" className="text-error">Chọn ít nhất một chỉ số.</p>}
        <div className="flex flex-wrap items-end gap-3">
          <label>Tên mẫu<input className={inputClass} maxLength={80} value={name} onChange={e => { setName(e.target.value); setNotice(""); }} /></label>
          <button type="button" className={buttonClass} disabled={!name.trim() || !columns.length} onClick={() => void perform("save")}>{exists ? "Cập nhật mẫu" : "Lưu mẫu"}</button>
          <button type="submit" className={buttonClass} disabled={!columns.length}>Xem báo cáo</button>
          <button type="button" className={buttonClass} disabled={!rows?.length} onClick={() => void perform("export")}>Xuất CSV</button>
        </div>
      </fieldset>
    </form>
    {busy && <p role="status">Đang xử lý…</p>}
    {error && <p className="text-error" role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    {rows && (rows.length ? <DataTable headers={headers} rows={rows.map(row => [row.period, ...row.values.map((value, i) => <span key={columns[i]} className="whitespace-nowrap">{value === null ? "Thiếu giá vốn" : money(value)}</span>)])} /> :
      <p role="status">Không có giao dịch trong kỳ đã chọn.</p>)}
  </section>;
}
