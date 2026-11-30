import { useEffect, useRef, useState, type ReactNode } from "react";
import { ErpRefreshButton } from "../../../../../components/common/ErpRefreshButton";
import { ErpTableHead } from "../../../../../components/common/ErpTableHead";
import { ErpModal } from "../../../../../components/common/ErpModal";
import { ConfirmDialog } from "../../../../../components/common/ConfirmDialog";
import { StyledSelect } from "../../../../../components/common/StyledSelect";
import { TableFilterToolbar } from "../../../../../components/common/TableFilterToolbar";
import { HrPageTitle } from "../../../../../components/hr/HrPageTitle";
import { primaryCreateButtonClass } from "../../../../../components/common/primaryCreateButton";
import { cn } from "../../../../student-management/lib/utils";
import { formatAssistantTemporalValue } from "../../../../../shared/assistant-date";
import { countZbsRows, readableZbsReason, zbsResultLabel, zbsBatchLabels, zbsRowLabels, type ZbsRowCounts, type ZbsBatch, type ZbsBatchSummary, type ZbsMapping, type ZbsMethod, type ZbsTemplate } from "../../../../../../shared/marketing-suite/zbs";
import { type ExtendedLeadCard } from "../../services/crmService";
import { zbsService, type ZbsAccount } from "../../services/zbsService";
import { fieldInputClass, secondaryBtnClass } from "../crm/crmFormStyles";

const money = (value: number | null) => value == null ? "Chưa có đơn giá" : `${value.toLocaleString("vi-VN")} đ`;
const time = (value?: string) => value ? formatAssistantTemporalValue(value) || "—" : "—";
function templateSyncWarning(data: ZbsTemplate[]) {
  const incomplete = data.filter(item => item.detailsError);
  return incomplete.length ? `Đã lấy danh sách ${data.length} mẫu. ${incomplete.length} mẫu chưa tải được chi tiết. ${incomplete[0].detailsError}` : "";
}
const templateLabels: Record<string, string> = { ENABLE: "Đã duyệt", PENDING_REVIEW: "Chờ duyệt", REJECT: "Từ chối", DISABLE: "Đã tắt", DELETE: "Đã xóa", UNAVAILABLE: "Không còn khả dụng" };
const leadFields = [
  ["customerName", "Tên khách"], ["company", "Công ty"], ["phone", "Số điện thoại"], ["email", "Email"],
  ["productOfChoice", "Sản phẩm quan tâm"], ["value", "Giá trị"], ["telecomSubscriberCode", "Mã thuê bao"],
].map(([value, label]) => ({ value, label }));

const knownParamLabels: Record<string, string> = { ten: "Tên khách", ten_khach_hang: "Tên khách", customer_name: "Tên khách", name: "Tên khách", ma: "Mã", so_dien_thoai: "Số điện thoại", phone: "Số điện thoại", email: "Email" };
function mappedText(field: ZbsMapping[string] | undefined, lead: ExtendedLeadCard | undefined) {
  const value = field?.source === "constant" ? field.key : field?.source === "lead" ? lead?.[field.key as keyof ExtendedLeadCard] : field?.source === "answer" ? lead?.answers?.[field.key] : "";
  return typeof value === "string" || typeof value === "number" ? String(value) : "";
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="flex min-w-0 flex-col gap-1.5 text-sm text-on-surface"><span>{label}</span>{children}</label>;
}
function briefHistoryReason(reason: string) {
  const code = reason.match(/mã\s+(-\d+)/i)?.[1];
  if (code === "-127") return "Chỉ quản trị viên (mã -127)";
  const firstSentence = readableZbsReason(reason).split(/[.!?]\s/)[0].replace(/\s*\(mã\s+-\d+\)/gi, "").replace(/[.!?]$/, "");
  const short = firstSentence.length > 85 ? `${firstSentence.slice(0, 82).trimEnd()}…` : firstSentence;
  return code ? `${short} (mã ${code})` : short;
}

function BatchOutcome({ status, counts, total, delivered, issues = [], statusSyncError, compact = false }: {
  status: ZbsBatch["status"]; counts?: ZbsRowCounts; total: number; delivered: number; issues?: string[]; statusSyncError?: string; compact?: boolean;
}) {
  const result = zbsResultLabel(status, counts);
  if (compact) {
    const label = ({ "Đã gửi, chờ xác nhận giao": "Chờ xác nhận giao", "Đã giao tất cả": "Đã giao", "Gửi thất bại": "Thất bại" } as Record<string, string>)[result] || result;
    const summary = [`${delivered}/${total} đã giao`, counts?.failed ? `${counts.failed} lỗi` : counts?.blocked ? `${counts.blocked} cần bổ sung` : counts?.unknown ? `${counts.unknown} chưa rõ` : ""].filter(Boolean).join(" · ");
    const reason = issues[0] ? briefHistoryReason(issues[0]) : statusSyncError ? "Chưa cập nhật được trạng thái Zalo" : "";
    const reasonCode = reason.match(/\(mã\s+-\d+\)$/)?.[0];
    const reasonText = reasonCode ? reason.slice(0, -reasonCode.length).trimEnd() : reason;
    return <div className="space-y-1" aria-live="polite">
      <p className={cn("text-sm font-medium", counts?.failed && "text-error")}>{label}</p>
      <p className="truncate text-xs text-on-surface-variant tabular-nums" title={summary}>{summary}</p>
      {reason && <p className={cn("flex min-w-0 gap-1 text-xs", counts?.failed || statusSyncError ? "text-error" : "text-on-surface-variant")}><span className="truncate">{reasonText}</span>{reasonCode && <span className="shrink-0 whitespace-nowrap">{reasonCode.replace("mã ", "")}</span>}</p>}
    </div>;
  }
  return <div className="space-y-1 text-sm" aria-live="polite">
    <p className={cn("font-medium", counts?.failed && "text-error")}>{zbsResultLabel(status, counts)}</p>
    <p className="text-xs tabular-nums">{delivered}/{total} đã giao</p>
    {Boolean(counts?.accepted) && <p className="text-xs tabular-nums">{counts!.accepted} tin Zalo đã tiếp nhận, chờ xác nhận giao</p>}
    {Boolean(counts?.failed) && <p className="text-xs text-error tabular-nums">{counts!.failed} tin thất bại</p>}
    {Boolean(counts?.blocked) && <p className="text-xs tabular-nums">{counts!.blocked} tin cần bổ sung dữ liệu</p>}
    {Boolean(counts?.unknown) && <p className="text-xs tabular-nums">{counts!.unknown} tin chưa rõ kết quả, cần đối soát</p>}
    {issues.map(reason => <p key={reason} className="max-w-sm text-pretty text-xs text-on-surface-variant">{readableZbsReason(reason)}</p>)}
    {statusSyncError && <p className="max-w-sm text-pretty text-xs text-error">Chưa cập nhật được trạng thái từ Zalo: {statusSyncError}</p>}
  </div>;
}

function Rows({ batch, historyLeadId }: { batch: ZbsBatch; historyLeadId?: string }) {
  const [status, setStatus] = useState("");
  const rows = batch.rows.filter(r => (!status || r.status === status) && (!historyLeadId || r.leadId === historyLeadId));
  return <div className="space-y-3">
    <StyledSelect ariaLabel="Lọc kết quả gửi" value={status} onChange={setStatus} className="w-full sm:w-56"
      options={[{ value: "", label: "Tất cả kết quả" }, ...Object.entries(zbsRowLabels).map(([value, label]) => ({ value, label }))]} />
    <div className="overflow-x-auto rounded-xl border border-outline-variant" tabIndex={0} role="region" aria-label="Kết quả gửi từng khách">
      <table className="w-full min-w-2xl text-left text-sm">
        <ErpTableHead columns={["Khách hàng", "Người nhận", "Dữ liệu mẫu", "Kết quả", "Thời điểm"]} />
        <tbody className="divide-y divide-outline-variant">{rows.map(row => <tr key={row.id}>
          <td className="px-4 py-3 align-top">{row.name}</td>
          <td className="px-4 py-3 align-top"><span className="block text-xs text-on-surface-variant">{row.method === "uid" ? "UID" : "SĐT"}</span><span className="break-all tabular-nums">{row.recipient || "—"}</span></td>
          <td className="px-4 py-3 align-top"><dl className="space-y-1">{Object.entries(row.data).map(([key, value]) => <div key={key}><dt className="text-xs text-on-surface-variant">{key}</dt><dd className="break-words">{value || "—"}</dd></div>)}</dl></td>
          <td className="px-4 py-3 align-top"><span>{zbsRowLabels[row.status]}</span>{row.reason && <p className="mt-1 text-pretty text-xs text-on-surface-variant">{readableZbsReason(row.reason)}</p>}</td>
          <td className="px-4 py-3 align-top text-xs tabular-nums">{time(row.readAt || row.deliveredAt || row.sentAt)}</td>
        </tr>)}</tbody>
      </table>
      {!rows.length && <p className="p-4 text-pretty text-sm text-on-surface-variant">Không có kết quả phù hợp.</p>}
    </div>
  </div>;
}
function exportBatch(batch: ZbsBatch) {
  const escape = (value: string) => `"${(/^[=+@\-\t\r]/.test(value) ? "'" + value : value).replaceAll('"', '""')}"`;
  const lines = [["Khách hàng", "Phương thức", "Người nhận", "Kết quả", "Chi tiết", "Thời điểm"],
    ...batch.rows.map(row => [row.name, row.method === "uid" ? "UID" : "SĐT", row.recipient, zbsRowLabels[row.status], row.reason, time(row.readAt || row.deliveredAt || row.sentAt)])];
  const url = URL.createObjectURL(new Blob(["\uFEFF" + lines.map(line => line.map(escape).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" }));
  const anchor = document.createElement("a"); anchor.href = url; anchor.download = `zalo-${batch.id}.csv`; anchor.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function TemplateInformation({ template, compact = false }: { template: ZbsTemplate; compact?: boolean }) {
  const previewUrl = template && /^https:\/\/account\.zalo\.(cloud|solutions)\//.test(template.previewUrl) ? template.previewUrl : "";
  const metadata = (          <div className="min-w-0 space-y-4">
            <dl className="grid grid-cols-2 gap-3 rounded-lg border border-outline-variant p-3 text-sm">
              <div><dt className="text-xs text-on-surface-variant">Gửi UID</dt><dd className="mt-1 tabular-nums">{template.uidSupported ? money(template.priceUid) : "Chưa xác nhận hỗ trợ"}</dd></div>
              <div><dt className="text-xs text-on-surface-variant">Gửi SĐT</dt><dd className="mt-1 tabular-nums">{template.phoneSupported ? money(template.pricePhone) : "Chưa xác nhận hỗ trợ"}</dd></div>
            </dl>
            <section className="space-y-2" aria-label="Biến dữ liệu của mẫu">
              <h4 className="text-balance text-sm font-semibold">Biến dữ liệu <span className="font-normal tabular-nums text-on-surface-variant">({template.params.length})</span></h4>
              {template.params.length ? <dl className="divide-y divide-outline-variant rounded-lg border border-outline-variant px-3">{template.params.map(param => <div key={param.name} className="flex flex-wrap items-start justify-between gap-2 py-2 text-xs"><dt className="break-all font-medium">{param.name}</dt><dd className="text-on-surface-variant">{param.required ? "Bắt buộc" : "Tùy chọn"} · Tối đa {param.maxLength} ký tự</dd></div>)}</dl> : <p className="text-pretty text-xs text-on-surface-variant">Mẫu không có biến dữ liệu.</p>}
            </section>
            {template.buttons.length > 0 && <section className="space-y-2" aria-label="Nút trong mẫu"><h4 className="text-balance text-sm font-semibold">Nút trong mẫu</h4><ul className="space-y-2">{template.buttons.map((button, index) => <li key={index} className="rounded-lg border border-outline-variant p-2 text-xs"><span className="font-medium">{button.title}</span><p className="mt-1 break-all text-pretty text-on-surface-variant">{button.content}</p></li>)}</ul></section>}
          </div>);
  return <div className="space-y-3">
        {!compact && <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-on-surface-variant"><span className="tabular-nums">Mã mẫu #{template.templateId}</span><span>{templateLabels[template.status] || template.status}</span><span>Cập nhật: {time(template.syncedAt)}</span></div>}
        <div className={cn("grid gap-4", !compact && "lg:grid-cols-2")}>
          <section className="min-w-0 space-y-3" aria-label="Nội dung mẫu">
            <h4 className="text-balance text-sm font-semibold">Nội dung mẫu</h4>
            {previewUrl ? <>
              <iframe key={previewUrl} title={`Bản xem trước mẫu ${template.name}`} src={previewUrl} loading="lazy" referrerPolicy="no-referrer" sandbox="allow-scripts allow-same-origin" className="h-96 w-full rounded-lg border border-outline-variant bg-surface" />
              <div className="space-y-2"><a href={previewUrl} target="_blank" rel="noopener noreferrer" className={secondaryBtnClass}>Mở bản xem trước trên Zalo (tab mới)</a><p className="text-pretty text-xs text-on-surface-variant">Nếu bản xem trước không hiển thị, mở trực tiếp trên Zalo.</p></div>
            </> : <div className="rounded-lg border border-dashed border-outline-variant bg-surface-container-low p-5"><p className="text-pretty text-sm text-on-surface-variant">Zalo chưa cung cấp bản xem trước cho mẫu này.</p></div>}
          </section>
          {compact ? <details className="rounded-lg border border-outline-variant p-3"><summary className="cursor-pointer text-sm focus-visible:outline-1 focus-visible:outline-primary">Thông tin chi tiết mẫu</summary><div className="mt-3 space-y-3"><div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-on-surface-variant"><span className="tabular-nums">Mã mẫu #{template.templateId}</span><span>{templateLabels[template.status] || template.status}</span><span>Cập nhật: {time(template.syncedAt)}</span></div>{metadata}</div></details> : metadata}

        </div>
  </div>;
}

export default function ZaloZbsTab({ canManage, initialLeadIds = [], initialOaId, historyLeadId, onBackToLeads, mode = "workspace", initialLeads = [], onBusyChange }: {
  mode?: "workspace" | "lead-send"; initialLeads?: ExtendedLeadCard[]; onBusyChange?: (busy: boolean) => void;
  canManage: boolean; initialLeadIds?: string[]; initialOaId?: string; historyLeadId?: string; onBackToLeads: () => void;
}) {
  const leadMode = mode === "lead-send";
  const [accounts, setAccounts] = useState<ZbsAccount[]>([]);
  const [oaId, setOaId] = useState("");
  const [templates, setTemplates] = useState<ZbsTemplate[]>([]);
  const [templateId, setTemplateId] = useState("");
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [templateSearch, setTemplateSearch] = useState("");
  const [templateStatus, setTemplateStatus] = useState("ENABLE");
  const [view, setView] = useState<"templates" | "batches" | "history">(historyLeadId ? "history" : "templates");
  const [method, setMethod] = useState<ZbsMethod>("uid");
  const [mapping, setMapping] = useState<ZbsMapping>({});
  const [name, setName] = useState("");
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const advancedRef = useRef<HTMLDetailsElement>(null);
  const [focusParam, setFocusParam] = useState("");
  const [basicEntered, setBasicEntered] = useState<string[]>([]);
  const test = !leadMode;
  const manual = !leadMode;
  const [development, setDevelopment] = useState(false);
  const [manualRecipient, setManualRecipient] = useState("");
  const [selected, setSelected] = useState<string[]>(leadMode ? initialLeadIds : []);
  const leads = initialLeads;
  const [batches, setBatches] = useState<ZbsBatchSummary[]>([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [batch, setBatch] = useState<ZbsBatch>();
  const [composer, setComposer] = useState(leadMode && initialLeadIds.length > 0 && !historyLeadId);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [templateSyncError, setTemplateSyncError] = useState("");
  const [notice, setNotice] = useState("");
  const [accountRetry, setAccountRetry] = useState(0);
  const [deleteTarget, setDeleteTarget] = useState<Pick<ZbsBatchSummary, "id" | "name">>();
  const [confirm, setConfirm] = useState<"send" | "cancel">();
  const [revision, setRevision] = useState(0);
  const templateSelection = useRef(templateId);
  const actionBusy = useRef(busy);
  templateSelection.current = templateId;
  actionBusy.current = busy;
  const template = templates.find(t => t.templateId === templateId);
  const query = templateSearch.trim().toLocaleLowerCase("vi");
  const visibleTemplates = templates.filter(t => (!templateStatus || t.status === templateStatus) && (!query || `${t.name} ${t.templateId}`.toLocaleLowerCase("vi").includes(query)));

  function applyTemplateList(data: ZbsTemplate[], initial = false) {
    setTemplates(data);
    const selected = data.find(t => t.templateId === templateSelection.current);
    if (templateSelection.current && !selected) {
      templateSelection.current = ""; setTemplateId(""); setMapping({});
      setDetailsOpen(false);
      setNotice("Mẫu đã chọn không còn khả dụng trong danh sách hiện tại. Hãy chọn lại mẫu.");
    } else if (!templateSelection.current && initial) {
      const enabled = data.filter(t => t.status === "ENABLE");
      if (enabled.length === 1) {
        templateSelection.current = enabled[0].templateId; setTemplateId(enabled[0].templateId); setMapping(enabled[0].mapping || {});
      }
    }
  }

  useEffect(() => {
    let alive = true; setLoading(true); setError("");
    zbsService.accounts().then(result => { if (alive) { setAccounts(result.data); setOaId(result.data.find(a => a.oaId === initialOaId)?.oaId || result.data[0]?.oaId || ""); } })
      .catch(e => { if (alive) setError(e.message); }).finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [accountRetry]);
  useEffect(() => {
    if (!oaId) return;
    const controller = new AbortController(); setLoading(true); setError(""); setTemplateSyncError("");
    let pending = false;
    async function refresh(initial = false) {
      if (pending || (!initial && actionBusy.current)) return;
      pending = true;
      try {
        const result = canManage ? await zbsService.sync(oaId, false, controller.signal) : await zbsService.templates(oaId, controller.signal);
        if (!controller.signal.aborted) { applyTemplateList(result.data, initial); setTemplateSyncError(templateSyncWarning(result.data)); }
      } catch (e) {
        if (!controller.signal.aborted) {
          // Keep cached templates usable if the provider is temporarily unavailable.
          let hasCached = false;
          try { const cached = await zbsService.templates(oaId, controller.signal); hasCached = cached.data.length > 0; if (!controller.signal.aborted) applyTemplateList(cached.data, initial); } catch { /* Show the original sync failure below. */ }
          if (!controller.signal.aborted) setTemplateSyncError((e instanceof Error ? e.message : "Không thể đồng bộ mẫu từ Zalo.") + (hasCached ? " Đang hiển thị danh sách mẫu đã lưu." : ""));
        }
      } finally { pending = false; if (!controller.signal.aborted && initial) setLoading(false); }
    }
    void refresh(true);
    const tick = () => { if (document.visibilityState === "visible") void refresh(); };
    const timer = setInterval(tick, 5 * 60_000);
    document.addEventListener("visibilitychange", tick);
    return () => { controller.abort(); clearInterval(timer); document.removeEventListener("visibilitychange", tick); };
  }, [oaId, canManage]);
  useEffect(() => {
    if (view === "templates") return;
    let alive = true;
    const refresh = () => zbsService.batches(historyLeadId ? "" : oaId, page, historyLeadId).then(result => {
      if (alive) { setBatches(result.data); setHasMore(result.hasMore); }
    }).catch(e => { if (alive) setError(e.message); });
    void refresh(); const timer = setInterval(() => { if (document.visibilityState === "visible") void refresh(); }, 10000);
    return () => { alive = false; clearInterval(timer); };
  }, [view, oaId, page, historyLeadId, revision]);
  useEffect(() => {
    if (!batch || batch.status === "draft") return;
    let alive = true; let pending = false;
    const id = batch.id;
    const timer = setInterval(() => {
      if (pending || document.visibilityState !== "visible") return;
      pending = true;
      void zbsService.batch(id).then(result => { if (alive) setBatch(result.data); }).catch(e => { if (alive) setError(e.message); }).finally(() => { pending = false; });
    }, 5000);
    return () => { alive = false; clearInterval(timer); };
  }, [batch?.id, batch?.status === "draft"]);

  useEffect(() => {
    if (!advancedOpen || !focusParam) return;
    const row = Array.from(advancedRef.current?.querySelectorAll<HTMLElement>("[data-zbs-param]") || []).find(item => item.dataset.zbsParam === focusParam);
    row?.querySelector<HTMLElement>("button, input")?.focus();
    setFocusParam("");
  }, [advancedOpen, focusParam]);

  async function run(action: () => Promise<void>) {
    setBusy(true); onBusyChange?.(true); setError(""); setNotice("");
    try { await action(); } catch (e) { setError(e instanceof Error ? e.message : "Không thể thực hiện thao tác."); }
    finally { setBusy(false); onBusyChange?.(false); }
  }
  function selectTemplate(id: string) { if (templateSelection.current !== id) { setBasicEntered([]); setAdvancedOpen(false); templateSelection.current = id; setTemplateId(id); setMapping(templates.find(t => t.templateId === id)?.mapping || {}); } setDetailsOpen(!leadMode); if (leadMode) setComposer(true); setError(""); }
  function changeOa(id: string) { setBasicEntered([]); setAdvancedOpen(false); templateSelection.current = ""; setTemplates([]); setTemplateId(""); setMapping({}); setDetailsOpen(false); setTemplateSearch(""); setComposer(leadMode && initialLeadIds.length > 0 && !historyLeadId); setManualRecipient(""); setOaId(id); setPage(1); }
  function openComposer() {
    setDetailsOpen(false); setDevelopment(method === "phone"); setManualRecipient("");
    setMapping(Object.fromEntries((template?.params || []).map(param => [param.name, { source: "constant" as const, key: mapping[param.name]?.source === "constant" ? mapping[param.name].key : "" }])));
    setComposer(true); setBatch(undefined); setError("");
  }
  const answerOptions = [...new Map(leads.flatMap(lead => (lead.intakeFields || []).map(field => [field.key, { value: field.key, label: field.label }] as const))).values()];
  const labelForParam = (key: string) => {
    const field = mapping[key];
    return (field?.source === "lead" ? leadFields.find(item => item.value === field.key)?.label : field?.source === "answer" ? answerOptions.find(item => item.value === field.key)?.label : undefined)
      || answerOptions.find(item => item.value === key)?.label || knownParamLabels[key] || key;
  };
  const missingForParam = (key: string) => selected.filter(id => !mappedText(mapping[key], initialLeads.find(lead => lead.id === id))).length;
  const basicParams = (template?.params || []).filter(param => param.required && !param.acceptNull && (missingForParam(param.name) > 0 || basicEntered.includes(param.name)));
  const supported = template?.status === "ENABLE" && (method === "uid" ? template.uidSupported : template.phoneSupported);
  const eligible = batch?.rows.filter(r => r.status === "pending").length || 0;

  return <div className={leadMode ? "min-w-0 space-y-4 text-on-surface" : "h-full min-w-0 space-y-4 overflow-y-auto p-3 text-on-surface sm:p-4"} aria-busy={busy || loading}>
    {!leadMode && <><div className="flex flex-wrap items-center justify-between gap-3"><HrPageTitle>Zalo ZBS</HrPageTitle>
      <button type="button" className={secondaryBtnClass} onClick={onBackToLeads}>Về danh sách Lead</button></div>
    <div className="flex flex-wrap items-center gap-2">
      {([['templates', 'Mẫu tin'], ['batches', 'Đợt gửi'], ['history', 'Lịch sử gửi']] as const).map(([key, label]) =>
        <button type="button" key={key} aria-pressed={view === key} className={cn(secondaryBtnClass, view === key && "border-primary text-primary")}
          onClick={() => { setView(key); setPage(1); }}>{label}</button>)}
    </div>
    </>}
    {(error || templateSyncError) && <div role="alert" className="space-y-2 rounded-xl border border-error bg-surface-container-lowest p-3 text-sm text-on-surface"><p className="text-pretty">{error || templateSyncError}</p>
      {!accounts.length && <button type="button" className={secondaryBtnClass} disabled={loading || busy} onClick={() => setAccountRetry(r => r + 1)}>Tải lại kết nối OA</button>}</div>}
    {notice && <p role="status" className="text-pretty text-sm">{notice}</p>}
    {loading && (!accounts.length || view !== "templates") && <p role="status" className="text-sm text-on-surface-variant">Đang tải Zalo ZBS…</p>}
    {!loading && !error && !accounts.length && view === "templates" && <div className="rounded-xl border border-outline-variant bg-surface-container-lowest p-5 text-pretty">
      <p>Chưa có OA thật được kết nối. Kết nối OA tại Tích hợp Marketing để đồng bộ và thử mẫu.</p>
      <a href="/tich-hop-marketing" className={cn(secondaryBtnClass, "mt-3")}>Mở tích hợp Marketing</a>
    </div>}
    {(accounts.length > 0 || view !== "templates") && <>
      {accounts.length > 0 && view !== "templates" && !historyLeadId && <Field label="OA gửi tin"><StyledSelect ariaLabel="OA gửi tin" value={oaId} options={accounts.map(a => ({ value: a.oaId, label: a.name }))}
        disabled={busy} onChange={changeOa} className="w-full sm:w-80" /></Field>}
      {view === "templates" && <>
        {leadMode ? <div className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="OA gửi tin"><StyledSelect ariaLabel="OA gửi tin" value={oaId} options={accounts.map(a => ({ value: a.oaId, label: a.name }))} disabled={busy || loading} onChange={changeOa} /></Field>
          <Field label="Mẫu tin"><StyledSelect ariaLabel="Mẫu tin gửi cho Lead" value={templateId} searchable searchPlaceholder="Tìm tên hoặc mã mẫu…" placeholder="Chọn mẫu đã duyệt"
            options={templates.filter(t => t.status === "ENABLE").map(t => ({ value: t.templateId, label: `${t.name} · #${t.templateId}` }))} disabled={busy || loading || !templates.some(item => item.status === "ENABLE")} onChange={selectTemplate} /></Field>
          <ErpRefreshButton loading={busy || loading} onClick={() => void run(async () => { const result = await zbsService.sync(oaId); applyTemplateList(result.data, true); setTemplateSyncError(templateSyncWarning(result.data)); setNotice(`Đã đồng bộ ${result.data.length} mẫu.`); })}>Đồng bộ mẫu</ErpRefreshButton>
        </div> : <>
        <TableFilterToolbar appearance="plain" totalCount={loading ? undefined : visibleTemplates.length} countLabel="mẫu"
          search={{ value: templateSearch, onChange: setTemplateSearch, ariaLabel: "Tìm mẫu tin", placeholder: "Tìm tên hoặc mã mẫu…", disabled: loading }}
          actions={canManage && <ErpRefreshButton loading={busy} disabled={loading} onClick={() => void run(async () => {
            const result = await zbsService.sync(oaId); applyTemplateList(result.data); setTemplateSyncError(templateSyncWarning(result.data));
            setNotice(`Đã đồng bộ ${result.data.length} mẫu.`);
          })}>Đồng bộ mẫu</ErpRefreshButton>}>
          <StyledSelect ariaLabel="OA gửi tin" value={oaId} options={accounts.map(a => ({ value: a.oaId, label: a.name }))}
            disabled={busy} onChange={changeOa} className="w-full sm:w-64" />
          <StyledSelect ariaLabel="Trạng thái mẫu" value={templateStatus} onChange={setTemplateStatus} disabled={busy}
            options={[{ value: "", label: "Tất cả trạng thái" }, ...Object.entries(templateLabels).map(([value, label]) => ({ value, label }))]} className="w-full sm:w-44" />
        </TableFilterToolbar>
        <div className="overflow-x-auto rounded-xl border border-outline-variant bg-surface-container-lowest" tabIndex={0} role="region" aria-label="Danh sách mẫu Zalo" aria-busy={loading}>
          <table className="w-full min-w-2xl text-left text-sm">
            <ErpTableHead columns={["Mẫu tin", "Trạng thái", "Gửi UID", "Gửi SĐT", "Cập nhật"]} />
            <tbody className="divide-y divide-outline-variant">{!loading && visibleTemplates.map(item => <tr key={item.templateId} className={cn("hover:bg-surface-container-low", composer && templateId === item.templateId && "bg-primary/5")}>
              <td className="max-w-sm px-4 py-3 align-top"><button type="button" aria-label={`Xem chi tiết ${item.name}`} disabled={busy}
                className="max-w-full text-left font-medium text-on-surface hover:text-primary focus-visible:outline-1 focus-visible:outline-primary disabled:opacity-50"
                onClick={() => selectTemplate(item.templateId)}>{item.name}</button><p className="mt-1 text-xs tabular-nums text-on-surface-variant">#{item.templateId}{composer && templateId === item.templateId ? " · Đang soạn" : ""}</p>
                {item.detailsError && <p className="mt-1 text-pretty text-xs text-error">Chưa tải được chi tiết</p>}</td>
              <td className="whitespace-nowrap px-4 py-3 align-top"><span className={cn("inline-flex rounded-md border border-outline-variant px-2 py-1 text-xs", item.status === "ENABLE" && "border-primary/20 bg-primary/5 text-primary")}>{templateLabels[item.status] || item.status}</span></td>
              <td className="whitespace-nowrap px-4 py-3 align-top tabular-nums">{item.uidSupported ? money(item.priceUid) : "—"}</td>
              <td className="whitespace-nowrap px-4 py-3 align-top tabular-nums">{item.phoneSupported ? money(item.pricePhone) : "—"}</td>
              <td className="whitespace-nowrap px-4 py-3 align-top text-xs tabular-nums text-on-surface-variant">{time(item.syncedAt)}</td>
            </tr>)}</tbody>
          </table>
          {loading && <div role="status" className="space-y-3 p-4 text-sm text-on-surface-variant"><p>Đang đồng bộ danh sách mẫu…</p><div aria-hidden="true" className="h-9 rounded-md bg-surface-container-low" /><div aria-hidden="true" className="h-9 rounded-md bg-surface-container-low" /></div>}
          {!loading && !visibleTemplates.length && <div className="space-y-2 px-4 py-10 text-center text-sm text-on-surface-variant">
            <p className="text-pretty font-medium text-on-surface">{!templates.length ? templateSyncError || error ? "Chưa tải được danh sách mẫu" : "OA này chưa có mẫu" : "Không có mẫu khớp bộ lọc"}</p>
            {!templates.length ? <p className="text-pretty">{templateSyncError || error ? "Kiểm tra thông báo lỗi và thử đồng bộ lại." : canManage ? "Chọn đúng OA hoặc đồng bộ lại sau khi mẫu được tạo trên Zalo." : "Nhờ người có quyền quản lý đồng bộ mẫu."}</p>
              : <button type="button" className={secondaryBtnClass} onClick={() => { setTemplateSearch(""); setTemplateStatus(""); }}>Xóa bộ lọc mẫu</button>}
          </div>}
        </div>
        </>}
        {leadMode && loading && <p role="status" className="text-pretty text-sm text-on-surface-variant">Đang đồng bộ mẫu từ Zalo…</p>}
        {leadMode && !loading && !templates.some(t => t.status === "ENABLE") && <p role="status" className="text-pretty text-sm text-on-surface-variant">Chưa tải được mẫu đã duyệt để gửi. Kiểm tra đúng OA và bấm Đồng bộ mẫu.</p>}
        {leadMode && <section className="space-y-2 rounded-xl border border-outline-variant bg-surface-container-low p-3" aria-label="Khách nhận tin">
          <p className="text-pretty text-sm font-medium tabular-nums">Gửi cho {selected.length} khách đã chọn</p>
          <details><summary className="cursor-pointer text-xs focus-visible:outline-1 focus-visible:outline-primary">Xem danh sách khách nhận tin</summary>
            <ul className="mt-2 max-h-32 space-y-1 overflow-y-auto text-sm">{initialLeads.filter(lead => selected.includes(lead.id)).map(lead => <li key={lead.id}>{lead.customerName}{lead.phone ? ` · ${lead.phone}` : ""}</li>)}</ul>
          </details>
          {!template && <p className="text-pretty text-xs text-on-surface-variant">Chọn mẫu để xem nội dung tin nhắn.</p>}
        </section>}
        <div className={cn(leadMode && template && "grid gap-4 lg:grid-cols-2")}>
        {leadMode && template && <section className="min-w-0 space-y-3" aria-label="Mẫu đã chọn"><h3 className="text-balance text-sm font-semibold">{template.name}</h3><TemplateInformation template={template} compact />{template.detailsError && <p role="alert" className="text-pretty text-sm text-error">{template.detailsError}</p>}</section>}
        {composer && canManage && template && <section className="space-y-4 rounded-xl border border-outline-variant bg-surface-container-lowest p-4" aria-label={test ? "Gửi thử mẫu" : "Gửi tin cho khách"}>
          <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-balance text-sm font-medium">{test ? "Gửi thử mẫu" : "Gửi tin cho khách"} · {template.name}</h3>
            {!leadMode && <button type="button" className={secondaryBtnClass} onClick={() => setDetailsOpen(true)}>Xem chi tiết mẫu đang soạn</button>}</div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Cách gửi"><StyledSelect ariaLabel="Phương thức gửi" value={method} disabled={busy} onChange={value => { setMethod(value as ZbsMethod); setDevelopment(test && value === "phone"); }}
              options={[{ value: "uid", label: "Qua Zalo UID" }, { value: "phone", label: "Qua số điện thoại" }]} /></Field>
          </div>
          <p className="text-pretty text-xs text-on-surface-variant">UID là mã khách trên OA đã chọn. Gửi bằng số điện thoại được xử lý riêng; nếu UID lỗi, hệ thống không tự gửi lại bằng số điện thoại.</p>
          {!supported && <p role="status" className="text-pretty text-sm text-error">Mẫu chưa được duyệt hoặc chưa xác nhận hỗ trợ phương thức đã chọn.</p>}
          {!leadMode && <Field label={method === "uid" ? "UID nhận thử của OA này" : "SĐT nhận thử"}><input className={fieldInputClass} value={manualRecipient} disabled={busy} inputMode={method === "phone" ? "tel" : "numeric"} maxLength={40} onChange={e => setManualRecipient(e.target.value)} /></Field>}
          {test ? <div className="space-y-3">
            {template.params.length > 0 && <h4 className="text-balance text-sm font-medium">Thông tin trong tin nhắn thử</h4>}
            {template.params.map(param => <div key={param.name} className="space-y-1"><Field label={`${labelForParam(param.name)}${param.required && !param.acceptNull ? " *" : ""}`}>
              <input aria-label={`Giá trị thử: ${labelForParam(param.name)}`} className={fieldInputClass} value={mapping[param.name]?.source === "constant" ? mapping[param.name].key : ""} maxLength={param.maxLength || 2000} disabled={busy}
                onChange={event => setMapping(current => ({ ...current, [param.name]: { source: "constant", key: event.target.value } }))} />
            </Field><p className="text-xs text-on-surface-variant">Trường mẫu: {param.name}</p></div>)}
          </div> : <section className="space-y-3" aria-label="Thông tin cần bổ sung">
            {basicParams.length ? <><h4 className="text-balance text-sm font-medium">Thông tin cần bổ sung</h4>
              {basicParams.map(param => {
                const field = mapping[param.name];
                const sharedValue = !field || field.source === "constant";
                return <div key={param.name} className="space-y-2 rounded-lg border border-outline-variant p-3">
                  <p className="text-sm font-medium">{labelForParam(param.name)}</p>
                  {sharedValue ? <><p className="text-pretty text-xs text-on-surface-variant">Giá trị này sẽ dùng chung cho cả {selected.length} khách đã chọn.</p>
                    <input aria-label={`Bổ sung ${labelForParam(param.name)} cho tất cả khách`} className={fieldInputClass} value={field?.source === "constant" ? field.key : ""} maxLength={param.maxLength || 2000} disabled={busy}
                      onChange={event => { setBasicEntered(current => current.includes(param.name) ? current : [...current, param.name]); setMapping(current => ({ ...current, [param.name]: { source: "constant", key: event.target.value } })); }} />
                  </> : <><p className="text-pretty text-xs text-on-surface-variant">{missingForParam(param.name)} khách chưa có thông tin này trong danh sách đã chọn. Bổ sung ở hồ sơ khách hoặc điều chỉnh cách điền bên dưới. Các khách đủ thông tin vẫn được kiểm tra ở bước xem trước.</p>
                    <button type="button" className={secondaryBtnClass} disabled={busy} onClick={() => { setFocusParam(param.name); setAdvancedOpen(true); }}>Điều chỉnh cách điền {labelForParam(param.name)}</button></>}
                </div>;
              })}</> : <p className="text-pretty text-sm text-on-surface-variant">Thông tin trong mẫu đã được điền từ cấu hình đã lưu. Bước xem trước sẽ kiểm tra lại từng khách.</p>}
          </section>}
          <details ref={advancedRef} open={advancedOpen} onToggle={event => setAdvancedOpen(event.currentTarget.open)} className="space-y-3 rounded-lg border border-outline-variant p-3">
            <summary className="cursor-pointer text-sm font-medium focus-visible:outline-1 focus-visible:outline-primary">Thiết lập nâng cao</summary>
            <div className="space-y-3 pt-2">
              <Field label="Tên lần gửi"><input className={fieldInputClass} value={name} disabled={busy} maxLength={120} onChange={e => setName(e.target.value)} placeholder={test ? "Thử mẫu Zalo" : "Chăm sóc khách hàng"} /></Field>
              {leadMode && <><h4 className="text-balance text-sm font-medium">Cách điền thông tin vào mẫu</h4>
            {template.params.map(param => {
              const field = mapping[param.name] || { source: test ? "constant" as const : "lead" as const, key: "" };
              return <div key={param.name} data-zbs-param={param.name} className="grid gap-2 rounded-xl border border-outline-variant p-3 sm:grid-cols-3">
                <div className="break-all text-sm">{param.name}{param.required ? " *" : ""}<p className="text-xs text-on-surface-variant">{param.type} · tối đa {param.maxLength} ký tự</p></div>
                <StyledSelect ariaLabel={`Nguồn ${param.name}`} value={field.source} disabled={busy} onChange={source => setMapping(current => ({ ...current, [param.name]: { source: source as "lead" | "answer" | "constant", key: "" } }))}
                  options={[{ value: "lead", label: "Trường Lead" }, { value: "answer", label: "Thông tin đã thu thập" }, { value: "constant", label: "Giá trị cố định" }]} />
                {field.source === "lead" ? <StyledSelect ariaLabel={`Trường Lead cho ${param.name}`} value={field.key} options={leadFields} disabled={busy} onChange={key => setMapping(current => ({ ...current, [param.name]: { ...field, key } }))} />
                  : field.source === "answer" ? <div className="space-y-1"><input aria-label={`Khóa thông tin đã thu thập cho ${param.name}`} aria-describedby={`zbs-answer-help-${param.name}`} className={fieldInputClass} list="zbs-answer-keys" value={field.key} maxLength={100} disabled={busy} onChange={e => setMapping(current => ({ ...current, [param.name]: { ...field, key: e.target.value } }))} placeholder="Khóa trường đã thu thập" />
                    <p id={`zbs-answer-help-${param.name}`} className="text-pretty text-xs text-on-surface-variant">Chọn hoặc nhập khóa trường trong cấu hình thu thập Lead.</p></div>
                    : <input aria-label={`Giá trị cố định cho ${param.name}`} className={fieldInputClass} value={field.key} maxLength={2000} disabled={busy} onChange={e => setMapping(current => ({ ...current, [param.name]: { ...field, key: e.target.value } }))} />}
              </div>;
            })}
            <datalist id="zbs-answer-keys">{answerOptions.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</datalist>
            {leadMode && <button type="button" className={secondaryBtnClass} disabled={busy} onClick={() => void run(async () => {
              await zbsService.saveMapping(oaId, templateId, mapping); setTemplates(current => current.map(t => t.templateId === templateId ? { ...t, mapping } : t)); setNotice("Đã lưu cấu hình dữ liệu mẫu.");
            })}>Lưu cấu hình dữ liệu</button>}
              </>}
              {test && method === "phone" && <label className="flex items-start gap-2 text-pretty text-sm"><input type="checkbox" checked={development} disabled={busy} onChange={e => setDevelopment(e.target.checked)} className="mt-1 accent-primary" />Chỉ gửi thử đến số điện thoại quản trị viên OA/App (Development)</label>}
            </div>
          </details>
          {test && method === "phone" && development && <p className="text-pretty text-xs text-on-surface-variant">Đang gửi thử đến số điện thoại quản trị viên OA/App. Bạn có thể thay đổi trong Thiết lập nâng cao.</p>}
          {test && method === "uid" && <p className="text-pretty text-xs text-on-surface-variant">Gửi thử UID là tin thật và có thể phát sinh phí theo mẫu.</p>}
          {(manual ? !manualRecipient.trim() : !selected.length) && <p id="zbs-recipient-help" className="text-pretty text-sm text-on-surface-variant">{manual ? "Nhập UID hoặc SĐT nhận thử để kiểm tra mẫu." : "Chọn ít nhất một Lead để kiểm tra mẫu."}</p>}
          <div className="flex flex-wrap gap-2"><button type="button" className={primaryCreateButtonClass} aria-describedby={(manual ? !manualRecipient.trim() : !selected.length) ? "zbs-recipient-help" : undefined} disabled={busy || Boolean(template.detailsError) || !supported || (manual ? !manualRecipient.trim() : !selected.length)}
            onClick={() => void run(async () => {
              const draftMapping: ZbsMapping = test ? Object.fromEntries(template.params.map(param => [param.name, { source: "constant", key: mapping[param.name]?.source === "constant" ? mapping[param.name].key : "" }])) : mapping;
              const result = await zbsService.draft({ name: name.trim() || (test ? "Thử mẫu Zalo" : "Đợt gửi Zalo"), oaId, templateId, method, mapping: draftMapping,
                leadIds: manual ? [] : selected, test, development, ...(manual ? { manualRecipient: manualRecipient.trim() } : {}) });
              setBatch(result.data);
            })}>{busy ? "Đang kiểm tra…" : "Xem trước tin nhắn"}</button>
            <button type="button" className={secondaryBtnClass} disabled={busy} onClick={() => leadMode ? onBackToLeads() : setComposer(false)}>{leadMode ? "Hủy" : "Đóng phần soạn"}</button></div>
        </section>}
        </div>
      </>}
      {view !== "templates" && <section className="space-y-3" aria-label={view === "history" ? "Lịch sử gửi" : "Đợt gửi"}>
        {historyLeadId && <p className="text-pretty text-sm">Đang xem các lần gửi trên tất cả OA của khách đã chọn từ Lead.</p>}
        <ErpRefreshButton disabled={busy} onClick={() => setRevision(r => r + 1)} />
        <div className="overflow-x-auto rounded-xl border border-outline-variant bg-surface-container-lowest" role="region" aria-label="Danh sách đợt gửi" tabIndex={0}>
          <table className="w-full min-w-xl table-fixed text-left text-sm">
            <colgroup><col className="w-52" /><col className="w-36" /><col className="w-48" />{canManage && <col className="w-24" />}</colgroup>
            <ErpTableHead columns={["Đợt gửi", "Mẫu tin", "Kết quả", ...(canManage ? ["Thao tác"] : [])]} />
            <tbody className="divide-y divide-outline-variant">{batches.filter(b => view !== "history" || b.status !== "draft").map(b => <tr key={b.id}>
              <td className="px-4 py-3 align-top"><button type="button" className="min-h-9 w-full text-left font-medium text-on-surface hover:text-primary focus-visible:outline-1 focus-visible:outline-primary" title={b.name}
                onClick={() => void run(async () => { setBatch((await zbsService.batch(b.id)).data); })}><span className="line-clamp-2 break-words">{b.name}</span></button>
                <div className="mt-1 space-y-0.5 text-xs text-on-surface-variant"><p className="whitespace-nowrap">{b.test ? "Gửi thử · " : ""}{b.method === "uid" ? "UID" : "SĐT"}</p><time dateTime={b.createdAt} aria-label={`Ngày tạo: ${time(b.createdAt)}`} className="block whitespace-nowrap tabular-nums">{time(b.createdAt)}</time></div></td>
              <td className="px-4 py-3 align-top"><span className="line-clamp-2 break-words" title={b.templateName}>{b.templateName}</span></td>
              <td className="px-4 py-3 align-top"><BatchOutcome {...b} compact /></td>
              {canManage && <td className="whitespace-nowrap px-4 py-3 align-top"><button type="button" className={cn(secondaryBtnClass, "whitespace-nowrap")} disabled={busy || !["draft", "completed", "cancelled"].includes(b.status)}
                title={!["draft", "completed", "cancelled"].includes(b.status) ? "Mở phiên để hủy phần chưa gửi trước khi xóa." : "Xóa phiên gửi"}
                aria-describedby={!["draft", "completed", "cancelled"].includes(b.status) ? `zbs-delete-help-${b.id}` : undefined}
                aria-label={`Xóa phiên ${b.name}`} onClick={() => setDeleteTarget({ id: b.id, name: b.name })}>Xóa</button>
                {!["draft", "completed", "cancelled"].includes(b.status) && <span id={`zbs-delete-help-${b.id}`} className="sr-only">Mở phiên để hủy phần chưa gửi trước khi xóa.</span>}</td>}
            </tr>)}</tbody>
          </table>
          {!batches.length && <p className="p-4 text-pretty text-sm text-on-surface-variant">Chưa có phiên gửi. Gửi thử tại Mẫu tin hoặc gửi cho khách từ danh sách Lead.</p>}
        </div>
        <div className="flex items-center gap-2"><button type="button" className={secondaryBtnClass} disabled={page <= 1} onClick={() => setPage(p => p - 1)}>Trang trước</button><span className="text-xs tabular-nums">Trang {page}</span><button type="button" className={secondaryBtnClass} disabled={!hasMore} onClick={() => setPage(p => p + 1)}>Trang sau</button></div>
      </section>}
    </>}
    {detailsOpen && template && <ErpModal native title={template.name} maxWidth="max-w-5xl" closeDisabled={busy} onClose={() => setDetailsOpen(false)}>
      <div className="space-y-4">
        <TemplateInformation template={template} />
        {(template.detailsError || template.status !== "ENABLE" || !template.uidSupported && !template.phoneSupported) && <p id="zbs-template-detail-error" role="status" className="text-pretty text-sm text-error">{template.detailsError || (template.status !== "ENABLE" ? "Mẫu chưa được duyệt hoặc không còn khả dụng để gửi." : "Chưa xác nhận được phương thức gửi. Đồng bộ lại trước khi sử dụng mẫu.")}</p>}
        {canManage && <div className="flex flex-wrap justify-end gap-2 border-t border-outline-variant pt-3">
          <button type="button" className={secondaryBtnClass} disabled={busy || Boolean(template.detailsError) || template.status !== "ENABLE" || !template.uidSupported && !template.phoneSupported} aria-describedby={template.detailsError || template.status !== "ENABLE" || !template.uidSupported && !template.phoneSupported ? "zbs-template-detail-error" : undefined} onClick={() => openComposer()}>Gửi thử mẫu</button>
        </div>}
      </div>
    </ErpModal>}
    {batch && <ErpModal native title={batch.status === "draft" ? "Xem trước tin nhắn" : batch.name} maxWidth="max-w-6xl" closeDisabled={busy} onClose={() => { if (!busy) { setBatch(undefined); setError(""); setRevision(r => r + 1); } }}>
      <div className="space-y-4">
        {error && <p role="alert" className="text-pretty text-sm text-error">{error}</p>}
        <p className="text-pretty text-sm">{batch.templateName} · {batch.method === "uid" ? "UID" : "SĐT"}{batch.development ? " · Chế độ thử cho quản trị viên" : ""}</p>
        <p className="text-pretty text-sm tabular-nums">{batch.rows.length} người nhận · {batch.status === "draft" ? `${eligible} đủ điều kiện · ${batch.rows.length - eligible} cần bổ sung · ` : ""}Dự kiến: {money(batch.estimatedCost)}</p>
        {batch.status === "draft" && <p className="text-pretty text-xs text-on-surface-variant">Chỉ gửi các dòng đủ điều kiện. Nội dung dùng mẫu đã duyệt trên Zalo và dữ liệu từng khách bên dưới. Bản xem trước hết hạn lúc {time(batch.expiresAt)}.</p>}
        {batch.status !== "draft" && <BatchOutcome status={batch.status} counts={countZbsRows(batch.rows)} total={batch.rows.length}
          delivered={batch.rows.filter(row => ["delivered", "read"].includes(row.status)).length}
          issues={[...new Set(batch.rows.filter(row => row.reason).map(row => row.reason))].slice(0, 3)} statusSyncError={batch.statusSyncError} />}
        <Rows key={batch.id} batch={batch} historyLeadId={historyLeadId} />
        <div className="flex flex-wrap gap-2">
          <button type="button" className={secondaryBtnClass} onClick={() => exportBatch(batch)}>Xuất kết quả CSV</button>
          {canManage && leadMode && batch.method === "uid" && batch.oaId === oaId && batch.templateId === templateId && batch.rows.some(r => r.suggestedMethod === "phone" && r.leadId) && <button type="button" className={secondaryBtnClass} disabled={busy} onClick={() => {
            setSelected([...new Set(batch.rows.filter(r => r.suggestedMethod === "phone" && r.leadId).map(r => r.leadId!))]);
            setName(`${batch.name} — SĐT`.slice(0, 120)); setMethod("phone"); setDevelopment(false); setComposer(true); setView("templates"); setBatch(undefined); setError("");
          }}>Soạn đợt SĐT riêng cho Lead thiếu UID</button>}
          {canManage && batch.status !== "draft" && <button type="button" className={secondaryBtnClass} disabled={busy}
            onClick={() => void run(async () => { setBatch((await zbsService.reconcile(batch.id)).data); setNotice("Đã tải trạng thái hiện có. Hệ thống tự đối soát tin SĐT có mã tin; các lần cập nhật gần nhau dùng kết quả đã lưu."); })}>Cập nhật trạng thái từ Zalo</button>}
          {canManage && (leadMode || batch.test) && batch.status === "draft" && <button type="button" className={primaryCreateButtonClass} disabled={busy || eligible === 0} onClick={() => setConfirm("send")}>Xác nhận gửi {eligible} tin</button>}
          {canManage && ["queued", "running", "paused"].includes(batch.status) && <>
            <button type="button" className={secondaryBtnClass} disabled={busy} onClick={() => void run(async () => { setBatch((await zbsService.control(batch.id, batch.status === "paused" ? "resume" : "pause")).data); setRevision(r => r + 1); })}>{batch.status === "paused" ? "Tiếp tục" : "Tạm dừng phần chưa gửi"}</button>
            <button type="button" className={secondaryBtnClass} disabled={busy} onClick={() => setConfirm("cancel")}>Hủy phần chưa gửi</button>
          </>}
          {canManage && ["draft", "completed", "cancelled"].includes(batch.status) && <button type="button" className={cn(secondaryBtnClass, "text-error")} disabled={busy} onClick={() => setDeleteTarget({ id: batch.id, name: batch.name })}>Xóa phiên</button>}
        </div>
        {batch.rows.some(row => row.status === "accepted") && <p className="text-pretty text-xs text-on-surface-variant">Zalo đã tiếp nhận chưa có nghĩa khách đã nhận tin. Hệ thống tự cập nhật xác nhận giao qua webhook hoặc đối soát SĐT; không tự gửi lại tin.</p>}
        {batch.status === "queued" && <p className="text-pretty text-xs text-on-surface-variant">Đã xếp hàng. Tiến độ gửi sẽ được cập nhật tự động.</p>}
        <ConfirmDialog native appearance="erp" icon="question" isOpen={Boolean(confirm)} isSubmitting={busy} error={error}
          title={confirm === "send" ? "Xác nhận gửi mẫu Zalo" : "Hủy các tin chưa gửi?"}
          description={confirm === "send" ? `Gửi ${eligible} tin qua ${batch.method === "uid" ? "UID" : "SĐT"} theo dữ liệu đã xem trước. Dự kiến ${money(batch.estimatedCost)}. Tin đã gửi không thể thu hồi.` : "Các tin đang gửi có thể hoàn tất. Chỉ các tin chưa bắt đầu gửi được hủy."}
          confirmLabel={confirm === "send" ? "Gửi ngay" : "Hủy phần chưa gửi"} cancelLabel="Quay lại" onClose={() => { if (!busy) setConfirm(undefined); }}
          onConfirm={() => run(async () => {
            setBatch((await (confirm === "send" ? zbsService.confirm(batch.id) : zbsService.control(batch.id, "cancel"))).data);
            setConfirm(undefined); setRevision(r => r + 1);
          })} />
      </div>
    </ErpModal>}
    <ConfirmDialog native appearance="erp" tone="danger" isOpen={Boolean(deleteTarget)} isSubmitting={busy} error={error}
      title="Xóa phiên gửi?" description={`Xóa phiên “${deleteTarget?.name || ""}” khỏi danh sách. Tin đã gửi không bị thu hồi.`}
      confirmLabel="Xóa phiên" onClose={() => { if (!busy) { setDeleteTarget(undefined); setError(""); } }}
      onConfirm={() => { if (deleteTarget) void run(async () => {
        await zbsService.deleteBatch(deleteTarget.id);
        setBatches(current => current.filter(item => item.id !== deleteTarget.id));
        if (batch?.id === deleteTarget.id) setBatch(undefined);
        setDeleteTarget(undefined); setPage(1); setRevision(r => r + 1); setNotice("Đã xóa phiên khỏi danh sách.");
      }); }} />
  </div>;
}
