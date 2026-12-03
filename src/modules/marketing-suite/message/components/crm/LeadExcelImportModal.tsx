import { useEffect, useId, useRef, useState } from "react";
import { Download, Upload } from "lucide-react";
import { ErpModal } from "../../../../../components/common/ErpModal";
import { StyledSelect } from "../../../../../components/common/StyledSelect";
import { primaryCreateButtonClass } from "../../../../../components/common/primaryCreateButton";
import { LEAD_IMPORT_TARGETS, type LeadExcelFieldMapping, type LeadImportJob, type LeadImportMapping, type LeadImportTarget, type LeadWorkbookInspection } from "../../../../../../shared/marketing-suite/lead-excel-import";
import { leadExcelImportService as api } from "../../services/leadExcelImportService";
import { fieldInputClass, secondaryBtnClass } from "./crmFormStyles";
import { PLATFORM_LABELS, type LeadAccountOption } from "./leadSheetUtils";
import type { LeadExcelScope } from "../../../../../../shared/marketing-suite/lead-excel-import";

type RecentJob = Pick<LeadImportJob, "id" | "fileName" | "source" | "status" | "createdAt">;
export function LeadExcelImportModal({ companyCode, accounts = [], initialScope, onClose, onImported }: {
  companyCode: string; accounts?: LeadAccountOption[]; initialScope?: LeadExcelScope; onClose: () => void; onImported: () => void;
}) {
  const id = useId();
  const [file, setFile] = useState<File>();
  const [inspection, setInspection] = useState<LeadWorkbookInspection>();
  const [mapping, setMapping] = useState<LeadImportMapping>({});
  const [chosenFields, setChosenFields] = useState<Record<string, string>>({});
  const [source, setSource] = useState("Excel");
  const [scope, setScope] = useState(initialScope);
  const [job, setJob] = useState<LeadImportJob>();
  const [fieldMapping, setFieldMapping] = useState<LeadExcelFieldMapping>();
  const [applied, setApplied] = useState(false);
  const [recent, setRecent] = useState<RecentJob[]>([]);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [historyError, setHistoryError] = useState("");
  const [loadingHistory, setLoadingHistory] = useState(true);
  const locked = useRef(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const keepRunning = useRef(false);
  const mounted = useRef(true);
  const mappingKey = (columns: LeadWorkbookInspection["columns"], selected?: LeadExcelScope) =>
    `lead-excel-mapping:${companyCode}:${selected ? JSON.stringify([selected.platform, selected.accountId]) + ":" : ""}${columns.map(c => c.key).sort().join(",")}`;

  useEffect(() => {
    mounted.current = true;
    let active = true;
    api.list().then(items => { if (active) setRecent(items); })
      .catch(() => { if (active) setHistoryError("Không tải được lịch sử nhập. Hãy đóng và mở lại để thử lại."); })
      .finally(() => { if (active) setLoadingHistory(false); });
    return () => { active = false; mounted.current = false; keepRunning.current = false; };
  }, []);

  async function perform(label: string, action: () => Promise<void>) {
    if (locked.current) return;
    locked.current = true; setBusy(label); setError("");
    try { await action(); }
    catch (cause) { if (mounted.current) setError(cause instanceof Error ? cause.message : "Không thể xử lý file Excel."); }
    finally { locked.current = false; if (mounted.current) setBusy(""); }
  }
  async function selectFile(next: File | undefined, selected?: LeadExcelScope) {
    if (!next) return;
    setJob(undefined); setInspection(undefined); setChosenFields({}); setFile(next);
    await perform("Đang đọc toàn bộ sheet…", async () => {
      if (!next.name.toLowerCase().endsWith(".xlsx") || next.size > 10 * 1024 * 1024) throw new Error("Chọn file Excel .xlsx tối đa 10 MB.");
      const result = await api.inspect(next, selected);
      if (!mounted.current) return;
      let saved: LeadImportMapping = {};
      try { saved = JSON.parse(localStorage.getItem(mappingKey(result.columns, selected)) || "{}"); } catch { /* Use detected columns. */ }
      setInspection(result);
      setMapping(Object.fromEntries(result.columns.map(c => [c.key, LEAD_IMPORT_TARGETS.some(t => t.value === saved?.[c.key]) ? saved[c.key] : c.target])));
    });
  }
  async function openJob(next: LeadImportJob) {
    const config = next.status === "running" ? undefined : await api.fieldMapping(next.id);
    if (mounted.current) { setFieldMapping(config); setApplied(false); setJob(next); }
  }
  async function preview() {
    if (!file) return;
    await perform("Đang kiểm tra dữ liệu…", async () => {
      const next = await api.preview(file, mapping, source.trim(), chosenFields, scope);
      if (!mounted.current) return;
      setRecent(items => [next, ...items.filter(i => i.id !== next.id)].slice(0, 20));
      await openJob(next);
      try { if (inspection) localStorage.setItem(mappingKey(inspection.columns, scope), JSON.stringify(mapping)); } catch { /* Optional preference storage. */ }
    });
  }
  async function process() {
    if (!job) return;
    await perform("Đang nhập Lead…", async () => {
      keepRunning.current = true;
      let current = job;
      try {
        if (current.status === "ready" && fieldMapping?.targets.length && !fieldMapping.confirmed) {
          await api.confirmMapping(current.id, fieldMapping.bindings);
          setFieldMapping({ ...fieldMapping, confirmed: true });
        }
        while (keepRunning.current && current.status !== "complete") {
          current = await api.process(current.id);
          if (!mounted.current) break;
          setJob(current);
        }
      } finally {
        keepRunning.current = false;
        if (mounted.current) {
          onImported();
          api.list().then(items => { if (mounted.current) setRecent(items); }).catch(() => {});
        }
      }
    });
  }
  const hasPhone = Object.values(mapping).includes("phone");
  const date = (value: string) => new Date(value).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });

  return <ErpModal title="Nhập Excel vào Lead" native maxWidth="max-w-4xl" onClose={onClose} closeDisabled={Boolean(busy)}>
    <div className="space-y-4 text-sm" aria-busy={Boolean(busy)}>
      {error && <p role="alert" className="text-pretty text-error">{error}</p>}
      {busy && <p role="status" className="text-pretty text-on-surface-variant">{busy}</p>}
      {!job ? <>
        {accounts.length > 0 && <div className="space-y-1">
          <span className="block text-xs font-medium">Bộ trường thu thập Lead</span>
          <StyledSelect ariaLabel="Bộ trường thu thập Lead" disabled={Boolean(busy)}
            value={scope ? `${scope.platform}:${scope.accountId}` : "company"}
            options={[{ value: "company", label: "Bộ trường chung của doanh nghiệp" }, ...accounts.map(a => ({
              value: `${a.platform}:${a.accountId}`, label: `${PLATFORM_LABELS[a.platform]} · ${a.displayName}`,
            }))]}
            onChange={key => {
              const account = accounts.find(a => `${a.platform}:${a.accountId}` === key);
              const next = account && { platform: account.platform, accountId: account.accountId };
              setScope(next);
              if (file) void selectFile(file, next);
            }} />
        </div>}
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" disabled={Boolean(busy)} className={secondaryBtnClass} aria-describedby={`${id}-rules`} onClick={() => fileInput.current?.click()}>
              <Upload aria-hidden="true" className="size-4" />Chọn file Excel
            </button>
            <span className="min-w-0 break-words text-xs text-on-surface-variant" aria-live="polite">{file?.name || "Chưa chọn file"}</span>
          </div>
          <input ref={fileInput} id={`${id}-file`} type="file" accept=".xlsx" disabled={Boolean(busy)} aria-label="File Excel" className="hidden"
            onChange={event => { void selectFile(event.target.files?.[0], scope); event.target.value = ""; }} />
          <p id={`${id}-rules`} className="text-pretty text-xs text-on-surface-variant">Đọc tất cả sheet. Chỉ nhập số điện thoại hợp lệ; mỗi số là một Lead. File .xlsx tối đa 10 MB.</p>
        </div>
        {inspection && <>
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs tabular-nums text-on-surface-variant">
            {inspection.sheets.map(s => <span key={s.name}>{s.name}: {s.rows.toLocaleString("vi-VN")} dòng{s.issue ? ` · ${s.issue}` : ""}</span>)}
          </div>
          <div className="space-y-1">
            <label htmlFor={`${id}-source`} className="block text-xs font-medium">Hệ thống nguồn</label>
            <input id={`${id}-source`} value={source} maxLength={100} disabled={Boolean(busy)} onChange={e => setSource(e.target.value)} className={fieldInputClass} aria-describedby={`${id}-source-help`} />
            <p id={`${id}-source-help`} className="text-pretty text-xs text-on-surface-variant">Giữ cùng tên nguồn khi nhập các tháng tiếp theo để nhận diện khách đã có. Lead được lưu vào danh sách chung của doanh nghiệp.</p>
          </div>
          <details>
            <summary className="cursor-pointer rounded-md py-2 font-medium focus-visible:outline-1 focus-visible:outline-primary">Kiểm tra ghép cột ({inspection.columns.length})</summary>
            <div className="mt-2 space-y-2">
              {inspection.columns.map(c => {
                const field = chosenFields[c.key] ?? (mapping[c.key] === "ignore" ? "" : inspection.suggestions?.[c.key]);
                return <div key={c.key} className="grid gap-2 border-b border-outline-variant py-2 sm:grid-cols-2">
                <div className="min-w-0"><p className="text-pretty font-medium">{c.label}</p><p className="truncate text-pretty text-xs text-on-surface-variant" title={c.sample}>{c.sample || "—"}</p></div>
                <StyledSelect ariaLabel={`Ghép cột ${c.label}`} value={field ? `field:${field}` : mapping[c.key]} disabled={Boolean(busy)}
                  options={[...LEAD_IMPORT_TARGETS, ...(inspection.targets || []).map(f => ({ value: `field:${f.key}`, label: `${f.label} (${f.key})` }))]}
                  onChange={value => {
                    if (value.startsWith("field:")) {
                      setChosenFields(current => ({ ...current, [c.key]: value.slice(6) }));
                      setMapping(current => ({ ...current, [c.key]: current[c.key] === "ignore" ? (c.target === "ignore" ? "extra" : c.target) : current[c.key] }));
                    } else {
                      setChosenFields(current => {
                        const next = { ...current, [c.key]: "" };
                        if (value === "ignore") delete next[c.key];
                        return next;
                      });
                      setMapping(current => ({ ...current, [c.key]: value as LeadImportTarget }));
                    }
                  }} />
              </div>; })}
            </div>
          </details>
          {!hasPhone && <p role="alert" className="text-pretty text-error">Chọn cột Số điện thoại trước khi xem trước.</p>}
          <div className="flex justify-end"><button type="button" disabled={Boolean(busy) || !hasPhone || !source.trim()} className={primaryCreateButtonClass} onClick={() => void preview()}><Upload aria-hidden="true" className="size-4" />Xem trước</button></div>
        </>}
        {(loadingHistory || historyError || recent.length > 0) && <section className="space-y-2 border-t border-outline-variant pt-3" aria-label="Lịch sử nhập Excel">
          {loadingHistory && <p role="status" className="text-pretty text-xs text-on-surface-variant">Đang tải lịch sử…</p>}
          {historyError && <p role="alert" className="text-pretty text-xs text-error">{historyError}</p>}
          {recent.map(r => <button key={r.id} type="button" disabled={Boolean(busy)} onClick={() => void perform("Đang tải đợt nhập…", async () => { await openJob(await api.get(r.id)); })}
            className="flex w-full flex-wrap items-center justify-between gap-2 rounded-md border border-outline-variant p-3 text-left hover:bg-surface-container-low focus-visible:outline-1 focus-visible:outline-primary disabled:opacity-50">
            <span className="min-w-0 break-words">{r.fileName}<span className="block text-xs tabular-nums text-on-surface-variant">{date(r.createdAt)}</span></span>
            <span className="text-xs text-primary">{r.status === "complete" ? "Xem kết quả" : r.status === "running" ? "Tiếp tục nhập" : "Chờ xác nhận"}</span>
          </button>)}
        </section>}
      </> : <>
        <h4 className="break-words text-balance font-semibold">{job.fileName}</h4>
        {fieldMapping && fieldMapping.targets.length > 0 && job.status !== "running" && <details open className="rounded-md border border-outline-variant p-3">
          <summary className="cursor-pointer font-medium focus-visible:outline-1 focus-visible:outline-primary">Ghép với trường thu thập Lead</summary>
          <p className="mt-2 text-pretty text-xs text-on-surface-variant">Kiểm tra trường đích cho từng cột. Lựa chọn đã xác nhận được dùng lại cho cùng hệ thống nguồn.</p>
          {fieldMapping.columns.map(c => <div key={c.key} className="mt-2 grid items-center gap-2 sm:grid-cols-2">
            <span className="break-words">{c.label}</span>
            <StyledSelect ariaLabel={`Trường Lead cho cột ${c.label}`} placeholder="Giữ dữ liệu Excel riêng" value={fieldMapping.bindings[c.key] || ""} disabled={Boolean(busy) || fieldMapping.confirmed}
              options={[{ value: "", label: "Giữ dữ liệu Excel riêng" }, ...fieldMapping.targets.map(f => ({ value: f.key, label: `${f.label} (${f.key})` }))]}
              onChange={key => {
                const bindings = { ...fieldMapping.bindings };
                if (key) bindings[c.key] = key; else delete bindings[c.key];
                setFieldMapping({ ...fieldMapping, bindings });
              }} />
          </div>)}
          {job.status === "complete" && <button type="button" className={secondaryBtnClass} disabled={Boolean(busy) || applied || !Object.keys(fieldMapping.bindings).length}
            onClick={() => void perform("Đang bổ sung trường Lead…", async () => {
              await api.confirmMapping(job.id, fieldMapping.bindings);
              if (mounted.current) { setApplied(true); setFieldMapping({ ...fieldMapping, confirmed: true }); onImported(); }
            })}>Áp dụng cho Lead đã nhập</button>}
          {applied && <p role="status" className="mt-2 text-pretty text-xs">Đã áp dụng ghép cột cho đợt nhập.</p>}
        </details>}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[["Dòng dữ liệu", job.totalRows], ["Lead mới dự kiến", job.expectedNew], ["Lead đã có", job.expectedExisting], ["Dòng bỏ qua", job.skippedRows]].map(([label, value]) => <div key={label} className="rounded-md border border-outline-variant p-3"><p className="text-pretty text-xs text-on-surface-variant">{label}</p><p className="mt-1 text-pretty font-semibold tabular-nums">{Number(value).toLocaleString("vi-VN")}</p></div>)}
        </div>
        {job.status === "ready" && <p className="text-pretty text-xs text-on-surface-variant">Chưa lưu Lead. Khách trùng mã và số điện thoại chỉ được bổ sung trường còn trống; dữ liệu từng dòng được giữ trong lịch sử.</p>}
        {job.status !== "ready" && <div className="space-y-2" role="status" aria-live="polite">
          <p className="text-pretty tabular-nums">{job.status === "complete" ? "Đã xử lý" : "Tiến độ"}: {job.processed.toLocaleString("vi-VN")}/{job.total.toLocaleString("vi-VN")} lượt nhập</p>
          <progress aria-label="Tiến độ nhập Lead" value={job.processed} max={Math.max(1, job.total)} className="h-2 w-full accent-primary" />
          <p className="text-pretty text-xs tabular-nums">Tạo mới: {job.created} · Lượt đã có: {job.existing} · Lỗi lưu: {job.failed}</p>
        </div>}
        {job.samples.length > 0 && <details open={job.status === "ready"}>
          <summary className="cursor-pointer rounded-md py-2 font-medium focus-visible:outline-1 focus-visible:outline-primary">Xem trước {job.samples.length} dòng đầu</summary>
          <div className="overflow-x-auto rounded-md border border-outline-variant">
            <table className="w-full text-left text-xs"><thead className="bg-surface-container-low text-on-surface-variant"><tr>{["Vị trí", "Khách hàng", "Mã khách", "Điện thoại", "Đã có"].map(h => <th key={h} scope="col" className="whitespace-nowrap px-3 py-2 font-medium">{h}</th>)}</tr></thead>
              <tbody className="divide-y divide-outline-variant">{job.samples.map((r, i) => <tr key={i}><td className="px-3 py-2 tabular-nums">{r.sheet} · {r.row}</td><td className="px-3 py-2">{r.customerName}</td><td className="px-3 py-2">{r.code || "—"}</td><td className="whitespace-nowrap px-3 py-2 tabular-nums">{r.phone}</td><td className="px-3 py-2">{r.exists ? "Có" : "Chưa"}</td></tr>)}</tbody>
            </table>
          </div>
        </details>}
        {job.issueCount > 0 && <section className="space-y-2" aria-label="Dữ liệu cần kiểm tra">
          <div className="flex flex-wrap items-center justify-between gap-2"><h4 className="text-balance font-semibold tabular-nums">Cần kiểm tra ({job.issueCount})</h4>
            <button type="button" disabled={Boolean(busy)} className={secondaryBtnClass} onClick={() => void perform("Đang tải danh sách…", () => api.downloadIssues(job.id))}><Download aria-hidden="true" className="size-4" />Tải danh sách</button></div>
          <ul className="max-h-48 space-y-2 overflow-y-auto rounded-md border border-outline-variant p-3 text-xs">
            {job.issues.slice(0, 20).map((issue, i) => <li key={i} className="break-words text-pretty"><span className="font-medium tabular-nums">{issue.sheet} · dòng {issue.row}</span>: {issue.reason}{issue.value ? ` (${issue.value})` : ""}</li>)}
          </ul>
          {job.issueCount > 20 && <p className="text-pretty text-xs text-on-surface-variant">Hiển thị 20 mục đầu. Tải danh sách để xem đầy đủ.</p>}
        </section>}
        {!job.total && <p role="status" className="text-pretty text-on-surface-variant">Không có số điện thoại hợp lệ để tạo Lead. Kiểm tra file rồi tải lại.</p>}
        <div className="flex flex-wrap justify-end gap-2 border-t border-outline-variant pt-3">
          {busy === "Đang nhập Lead…" ? <button type="button" className={secondaryBtnClass} onClick={() => { keepRunning.current = false; setBusy("Đang dừng sau đợt hiện tại…"); }}>Tạm dừng</button>
            : <button type="button" disabled={Boolean(busy)} className={secondaryBtnClass} onClick={() => setJob(undefined)}>Quay lại</button>}
          {job.status !== "complete" && <button type="button" disabled={Boolean(busy) || !job.total} className={primaryCreateButtonClass} onClick={() => void process()}>{job.status === "ready" ? "Xác nhận nhập Lead" : "Tiếp tục nhập"}</button>}
          {job.status === "complete" && <button type="button" disabled={Boolean(busy)} className={primaryCreateButtonClass} onClick={onClose}>Đóng</button>}
        </div>
      </>}
    </div>
  </ErpModal>;
}
