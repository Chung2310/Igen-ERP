import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { ErpRefreshButton } from "../../../../../components/common/ErpRefreshButton";
import { ErpTableHead } from "../../../../../components/common/ErpTableHead";
import { ErpModal } from "../../../../../components/common/ErpModal";
import { ConfirmDialog } from "../../../../../components/common/ConfirmDialog";
import { StyledSelect } from "../../../../../components/common/StyledSelect";
import { TableFilterToolbar } from "../../../../../components/common/TableFilterToolbar";
import { primaryCreateButtonClass } from "../../../../../components/common/primaryCreateButton";
import { HrEmptyIllustration } from "../../../../../components/hr/HrEmptyIllustration";
import { cn } from "../../../../student-management/lib/utils";
import { formatAssistantTemporalValue } from "../../../../../shared/assistant-date";
import { countZbsRows, readableZbsReason, zbsResultLabel, zbsBatchLabels, zbsRowLabels, type ZbsRowCounts, type ZbsBatch, type ZbsBatchSummary, type ZbsMapping, type ZbsMethod, type ZbsTemplate } from "../../../../../../shared/marketing-suite/zbs";
import { type ExtendedLeadCard } from "../../services/crmService";
import { zbsService, type ZbsAccount } from "../../services/zbsService";
import { secondaryBtnClass } from "../crm/crmFormStyles";
import { downloadGeneratedBlob } from "../../../../../services/generatedFileExport";
import { toast } from "../../../../../pages/Toast";

const money = (value: number | null) => value == null ? "Chưa có đơn giá" : `${value.toLocaleString("vi-VN")} đ`;
const time = (value?: string) => value ? formatAssistantTemporalValue(value) || "—" : "—";
function templateSyncWarning(data: ZbsTemplate[]) {
  const incomplete = data.filter(item => item.detailsError);
  return incomplete.length ? `Đã lấy danh sách ${data.length} mẫu. ${incomplete.length} mẫu chưa tải được chi tiết. ${incomplete[0].detailsError}` : "";
}
const templateLabels: Record<string, string> = { ENABLE: "Đã duyệt", PENDING_REVIEW: "Chờ duyệt", REJECT: "Từ chối", DISABLE: "Đã tắt", DELETE: "Đã xóa", UNAVAILABLE: "Không còn khả dụng" };
const leadFields = [
  ["customerName", "Tên khách"], ["company", "Công ty"], ["phone", "Số điện thoại"], ["email", "Email"],
  ["productOfChoice", "Sản phẩm quan tâm"], ["value", "Giá trị"], ["status", "Trạng thái Lead"], ["telecomSubscriberCode", "Mã thuê bao"],
].map(([value, label]) => ({ value, label }));

const knownParamLabels: Record<string, string> = { ten: "Tên khách", ten_khach_hang: "Tên khách", customer_name: "Tên khách", name: "Tên khách", ma: "Mã", so_dien_thoai: "Số điện thoại", phone: "Số điện thoại", email: "Email" };
const leadFieldAliases: Record<string, string[]> = {
  customerName: ["ten", "tenkhach", "tenkhachhang", "hoten", "fullname", "customername"],
  company: ["congty", "tencongty", "companyname", "organization"],
  phone: ["sdt", "sodienthoai", "mobile", "mobilenumber", "telephone"],
  email: ["emailaddress"],
  productOfChoice: ["sanpham", "sanphamquantam", "product", "productinterest"],
  value: ["giatri", "sotien", "tongtien", "amount", "price", "total"],
  status: ["trangthai", "leadstatus", "status"],
  telecomSubscriberCode: ["mathuebao", "sothuebao", "subscriber", "subscriberid", "accountnumber"],
};
function normalizeTemplateField(value: string) {
  return value.toLocaleLowerCase("vi").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]/g, "");
}
function automaticLeadMapping(template: ZbsTemplate, leads: ExtendedLeadCard[]): ZbsMapping {
  const result: ZbsMapping = {};
  const answerLabels = new Map<string, string>();
  for (const lead of leads) {
    for (const field of lead.intakeFields || []) if (field.key) answerLabels.set(field.key, field.label || field.key);
    for (const key of Object.keys(lead.answers || {})) if (key) answerLabels.set(key, answerLabels.get(key) || key);
  }

  for (const param of template.params) {
    const saved = template.mapping?.[param.name];
    if (saved && saved.source !== "constant" && typeof saved.key === "string" && saved.key.trim()) {
      result[param.name] = saved;
      continue;
    }
    const knownLabel = knownParamLabels[param.name] || "";
    const names = [param.name, knownLabel].map(normalizeTemplateField).filter(Boolean);
    const leadField = leadFields.find(field => {
      const candidates = [field.value, field.label, ...(leadFieldAliases[field.value] || [])].map(normalizeTemplateField);
      return names.some(name => candidates.includes(name));
    });
    if (leadField) {
      result[param.name] = { source: "lead", key: leadField.value };
      continue;
    }

    const answerEntries = [...answerLabels.entries()];
    const exactAnswers = answerEntries.filter(([key, label]) => {
      const candidates = [key, label].map(normalizeTemplateField);
      return names.some(name => candidates.includes(name));
    });
    const fuzzyAnswers = answerEntries.filter(([key, label]) => {
      const candidates = [key, label].map(normalizeTemplateField);
      return names.some(name => name.length >= 4 && candidates.some(candidate => candidate.length >= 4 && (candidate.includes(name) || name.includes(candidate))));
    });
    const matches = exactAnswers.length ? exactAnswers : fuzzyAnswers;
    const uniqueMatches = new Map(matches);
    if (uniqueMatches.size === 1) result[param.name] = { source: "answer", key: uniqueMatches.keys().next().value! };
  }
  return result;
}
function mappedText(field: ZbsMapping[string] | undefined, lead: ExtendedLeadCard | undefined) {
  const value = field?.source === "constant" ? field.key : field?.source === "lead" ? lead?.[field.key as keyof ExtendedLeadCard] : field?.source === "answer" ? lead?.answers?.[field.key] : "";
  return typeof value === "string" || typeof value === "number" ? String(value) : "";
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="flex min-w-0 flex-col gap-1.5 text-sm text-on-surface"><span>{label}</span>{children}</label>;
}
function displayZbsReason(reason: string) {
  return readableZbsReason(reason)
    .replace(/\s*\((?:mã(?: lỗi| HTTP)?\s*|HTTP\s*)?-?\d{2,4}\)/gi, "")
    .replace(/\s*\b(?:HTTP\s*|mã(?: lỗi| HTTP)?\s*)-?\d{2,4}\b/gi, "")
    .trim();
}
function briefHistoryReason(reason: string) {
  const code = reason.match(/mã\s+(-\d+)/i)?.[1];
  if (code === "-127") return "Chỉ quản trị viên";
  const firstSentence = displayZbsReason(reason).split(/[.!?]\s/)[0].replace(/[.!?]$/, "");
  const short = firstSentence.length > 85 ? `${firstSentence.slice(0, 82).trimEnd()}…` : firstSentence;
  return short;
}

function BatchOutcome({ status, counts, total, delivered, issues = [], statusSyncError, compact = false }: {
  status: ZbsBatch["status"]; counts?: ZbsRowCounts; total: number; delivered: number; issues?: string[]; statusSyncError?: string; compact?: boolean;
}) {
  const result = zbsResultLabel(status, counts);
  if (compact) {
    const label = ({ "Đã gửi, chờ xác nhận giao": "Chờ xác nhận giao", "Đã gửi tất cả": "Đã gửi", "Gửi thất bại": "Thất bại" } as Record<string, string>)[result] || result;
    const summary = [`${delivered}/${total} đã gửi`, counts?.blocked ? `${counts.blocked} cần bổ sung` : counts?.unknown ? `${counts.unknown} chưa rõ` : ""].filter(Boolean).join(" · ");
    const reason = issues[0] ? briefHistoryReason(issues[0]) : statusSyncError ? "Chưa cập nhật được trạng thái Zalo" : "";
    return <div className="space-y-1" aria-live="polite">
      <p className={cn("text-sm font-medium", counts?.failed && "text-error")}>{label}</p>
      <p className="truncate text-xs text-on-surface-variant tabular-nums" title={summary}>{summary}</p>
      {reason && <p className={cn("truncate text-xs", counts?.failed || statusSyncError ? "text-error" : "text-on-surface-variant")}>{reason}</p>}
    </div>;
  }
  return <div className="space-y-1 text-sm" aria-live="polite">
    <p className={cn("font-medium", counts?.failed && "text-error")}>{zbsResultLabel(status, counts)}</p>
    <p className="text-xs tabular-nums">{delivered}/{total} đã gửi</p>
    {Boolean(counts?.accepted) && <p className="text-xs tabular-nums">{counts!.accepted} tin Zalo đã tiếp nhận, chờ xác nhận giao</p>}
    {Boolean(counts?.blocked) && <p className="text-xs tabular-nums">{counts!.blocked} tin cần bổ sung dữ liệu</p>}
    {Boolean(counts?.unknown) && <p className="text-xs tabular-nums">{counts!.unknown} tin chưa rõ kết quả, cần đối soát</p>}
    {issues.map(reason => <p key={reason} className="max-w-sm text-pretty text-xs text-on-surface-variant">{displayZbsReason(reason)}</p>)}
    {statusSyncError && <p className="max-w-sm text-pretty text-xs text-error">Chưa cập nhật được trạng thái từ Zalo: {displayZbsReason(statusSyncError)}</p>}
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
          <td className="px-4 py-3 align-top"><span>{zbsRowLabels[row.status]}</span>{row.reason && <p className="mt-1 text-pretty text-xs text-on-surface-variant">{displayZbsReason(row.reason)}</p>}</td>
          <td className="px-4 py-3 align-top text-xs tabular-nums">{time(row.readAt || row.deliveredAt || row.sentAt)}</td>
        </tr>)}</tbody>
      </table>
      {!rows.length && (
        <div className="flex flex-col items-center justify-center gap-2 px-6 py-10 text-center">
          <HrEmptyIllustration kind="search" />
          <p className="text-pretty text-sm text-on-surface-variant">Không có kết quả phù hợp.</p>
        </div>
      )}
    </div>
  </div>;
}
async function exportBatch(batch: ZbsBatch) {
  const escape = (value: string) => `"${(/^[=+@\-\t\r]/.test(value) ? "'" + value : value).replaceAll('"', '""')}"`;
  const lines = [["Khách hàng", "Phương thức", "Người nhận", "Kết quả", "Chi tiết", "Thời điểm"],
    ...batch.rows.map(row => [row.name, row.method === "uid" ? "UID" : "SĐT", row.recipient, zbsRowLabels[row.status], displayZbsReason(row.reason), time(row.readAt || row.deliveredAt || row.sentAt)])];
  try {
    await downloadGeneratedBlob(new Blob(["\uFEFF" + lines.map(line => line.map(escape).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" }), `zalo-${batch.id}.csv`, "Marketing");
  } catch (error) {
    toast.error(error instanceof Error ? error.message : "Không thể lưu tệp xuất vào iGen Drive.");
  }
}

function TemplateInformation({ template, compact = false, showMetadata = true }: { template: ZbsTemplate; compact?: boolean; showMetadata?: boolean }) {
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
        <div className={cn("grid gap-4", !compact && showMetadata && "lg:grid-cols-2")}>
          <section className="min-w-0 space-y-3" aria-label="Nội dung mẫu">
            <h4 className="text-balance text-sm font-semibold">Nội dung mẫu</h4>
            {previewUrl ? <>
              <iframe key={previewUrl} title={`Bản xem trước mẫu ${template.name}`} src={previewUrl} loading="lazy" referrerPolicy="no-referrer" sandbox="allow-scripts allow-same-origin" className="h-96 w-full rounded-lg border border-outline-variant bg-surface" />
              <a href={previewUrl} target="_blank" rel="noopener noreferrer" className={secondaryBtnClass}>Mở bản xem trước trên Zalo</a>
            </> : <div className="rounded-lg border border-dashed border-outline-variant bg-surface-container-low p-5"><p className="text-pretty text-sm text-on-surface-variant">Zalo chưa cung cấp bản xem trước cho mẫu này.</p></div>}
          </section>
          {compact ? <details className="rounded-lg border border-outline-variant p-3"><summary className="cursor-pointer text-sm focus-visible:outline-1 focus-visible:outline-primary">Thông tin chi tiết mẫu</summary><div className="mt-3 space-y-3"><div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-on-surface-variant"><span className="tabular-nums">Mã mẫu #{template.templateId}</span><span>{templateLabels[template.status] || template.status}</span><span>Cập nhật: {time(template.syncedAt)}</span></div>{metadata}</div></details> : showMetadata ? metadata : null}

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
  const [templatePickerOpen, setTemplatePickerOpen] = useState(false);
  const [previewTemplateId, setPreviewTemplateId] = useState("");
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [templateSearch, setTemplateSearch] = useState("");
  const [templateStatus, setTemplateStatus] = useState("ENABLE");
  const [view, setView] = useState<"templates" | "history">(historyLeadId ? "history" : "templates");
  const [method, setMethod] = useState<ZbsMethod>("uid");
  const [mapping, setMapping] = useState<ZbsMapping>({});
  const [name, setName] = useState("");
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
  const sendableTemplates = templates.filter(t => t.status === "ENABLE");
  const previewTemplate = sendableTemplates.find(t => t.templateId === previewTemplateId) || sendableTemplates[0];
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
        templateSelection.current = enabled[0].templateId; setTemplateId(enabled[0].templateId);
        setMapping(leadMode ? automaticLeadMapping(enabled[0], initialLeads) : enabled[0].mapping || {});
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

  async function run(action: () => Promise<void>) {
    setBusy(true); onBusyChange?.(true); setError(""); setNotice("");
    try { await action(); } catch (e) { setError(e instanceof Error ? e.message : "Không thể thực hiện thao tác."); }
    finally { setBusy(false); onBusyChange?.(false); }
  }
  function selectTemplate(id: string) {
    if (templateSelection.current !== id) {
      templateSelection.current = id; setTemplateId(id);
      const selectedTemplate = templates.find(item => item.templateId === id);
      setMapping(selectedTemplate ? leadMode ? automaticLeadMapping(selectedTemplate, initialLeads) : selectedTemplate.mapping || {} : {});
    }
    setDetailsOpen(!leadMode); if (leadMode) setComposer(true); setError("");
  }
  function openTemplatePicker() {
    if (!sendableTemplates.length) return;
    setPreviewTemplateId(sendableTemplates.some(item => item.templateId === templateId) ? templateId : sendableTemplates[0].templateId);
    setTemplatePickerOpen(true);
  }
  function changeOa(id: string) { templateSelection.current = ""; setTemplates([]); setTemplateId(""); setMapping({}); setDetailsOpen(false); setTemplatePickerOpen(false); setTemplateSearch(""); setComposer(leadMode && initialLeadIds.length > 0 && !historyLeadId); setOaId(id); setPage(1); }
  const answerOptions = [...new Map(leads.flatMap(lead => (lead.intakeFields || []).map(field => [field.key, { value: field.key, label: field.label }] as const))).values()];
  const labelForParam = (key: string) => {
    const field = mapping[key];
    return (field?.source === "lead" ? leadFields.find(item => item.value === field.key)?.label : field?.source === "answer" ? answerOptions.find(item => item.value === field.key)?.label : undefined)
      || answerOptions.find(item => item.value === key)?.label || knownParamLabels[key] || key;
  };
  const missingForParam = (key: string) => selected.filter(id => !mappedText(mapping[key], initialLeads.find(lead => lead.id === id))).length;
  const missingRequiredParams = (template?.params || []).filter(param => param.required && !param.acceptNull && missingForParam(param.name) > 0);
  const supported = template?.status === "ENABLE" && (method === "uid" ? template.uidSupported : template.phoneSupported);
  const eligible = batch?.rows.filter(r => r.status === "pending").length || 0;
  const allRecipientsEligible = Boolean(leadMode && batch && batch.rows.length === selected.length && batch.rows.every(row => row.status === "pending"));
  const sendHelpIds = [
    !selected.length && "zbs-recipient-help",
    missingRequiredParams.length > 0 && "zbs-missing-required-help",
    Boolean(template?.detailsError) && "zbs-template-detail-error",
    !supported && "zbs-send-method-help",
  ].filter((id): id is string => typeof id === "string").join(" ") || undefined;

  return <div className={leadMode ? "min-w-0 space-y-4 text-on-surface" : "flex h-full min-h-0 min-w-0 flex-col gap-4 overflow-y-auto p-3 text-on-surface sm:p-4"} aria-busy={busy || loading}>
    {!leadMode && <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex flex-wrap items-center gap-2">
        {([['templates', 'Mẫu tin'], ['history', 'Lịch sử gửi']] as const).map(([key, label]) =>
          <button type="button" key={key} aria-pressed={view === key} className={cn(secondaryBtnClass, view === key && "border-primary text-primary")}
            onClick={() => { setView(key); setPage(1); }}>{label}</button>)}
      </div>
      <button type="button" className={secondaryBtnClass} onClick={onBackToLeads}>Về danh sách Lead</button>
    </div>}
    {(error || templateSyncError) && <div role="alert" className="space-y-2 rounded-xl border border-error bg-surface-container-lowest p-3 text-sm text-on-surface"><p className="text-pretty">{error || templateSyncError}</p>
      {!accounts.length && <button hidden type="button" className={secondaryBtnClass} disabled={loading || busy} onClick={() => setAccountRetry(r => r + 1)}>Tải lại kết nối OA</button>}</div>}
    {notice && <p role="status" className="text-pretty text-sm">{notice}</p>}
    {loading && (!accounts.length || view !== "templates") && <p role="status" className="text-sm text-on-surface-variant">Đang tải Zalo ZBS…</p>}
    {!loading && !error && !accounts.length && view === "templates" && <div className="flex flex-1 flex-col items-center justify-center gap-2.5 rounded-2xl border border-outline-variant bg-surface-container-lowest px-6 py-12 text-center text-pretty">
      <HrEmptyIllustration kind="chat" />
      <p className="max-w-md text-sm text-on-surface-variant">Chưa có OA được kết nối. Kết nối OA tại Kết nối mạng xã hội để đồng bộ mẫu và gửi tin từ danh sách Lead.</p>
      <a href="/tich-hop-marketing" className={cn(secondaryBtnClass, "mt-1 no-underline")}>Mở Kết nối mạng xã hội</a>
    </div>}
    {(accounts.length > 0 || view !== "templates") && <>
      {accounts.length > 0 && view !== "templates" && !historyLeadId && <Field label="OA gửi tin"><StyledSelect ariaLabel="OA gửi tin" value={oaId} options={accounts.map(a => ({ value: a.oaId, label: a.name }))}
        disabled={busy} onChange={changeOa} className="w-full sm:w-80" /></Field>}
      {view === "templates" && <>
        {leadMode ? <div className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="OA gửi tin"><StyledSelect ariaLabel="OA gửi tin" value={oaId} options={accounts.map(a => ({ value: a.oaId, label: a.name }))} disabled={busy || loading} onChange={changeOa} /></Field>
          <div className="flex min-w-0 flex-col gap-1.5 text-sm text-on-surface">
            <span>Mẫu tin</span>
            <button type="button" aria-label="Chọn mẫu tin Zalo" aria-haspopup="dialog" aria-expanded={templatePickerOpen}
              className={cn(secondaryBtnClass, "min-h-10 w-full justify-between text-sm")} disabled={busy || loading || !sendableTemplates.length} onClick={openTemplatePicker}>
              <span className="min-w-0 truncate">{template?.name || "Chọn mẫu đã duyệt"}</span><ChevronDown className="size-4 shrink-0" aria-hidden="true" />
            </button>
          </div>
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
          <table className="w-full text-left text-sm">
            <ErpTableHead columns={["Mẫu tin", "Trạng thái", "Cập nhật"]} />
            <tbody className="divide-y divide-outline-variant">{!loading && visibleTemplates.map(item => <tr key={item.templateId} className={cn("hover:bg-surface-container-low", composer && templateId === item.templateId && "bg-primary/5")}>
              <td className="max-w-sm px-4 py-3 align-top"><button type="button" aria-label={`Xem chi tiết ${item.name}`} disabled={busy}
                className="max-w-full text-left font-medium text-on-surface hover:text-primary focus-visible:outline-1 focus-visible:outline-primary disabled:opacity-50"
                onClick={() => selectTemplate(item.templateId)}>{item.name}</button><p className="mt-1 text-xs tabular-nums text-on-surface-variant">#{item.templateId}{composer && templateId === item.templateId ? " · Đang soạn" : ""}</p>
                {item.detailsError && <p className="mt-1 text-pretty text-xs text-error">Chưa tải được chi tiết</p>}</td>
              <td className="whitespace-nowrap px-4 py-3 align-top"><span className={cn("inline-flex rounded-md border border-outline-variant px-2 py-1 text-xs", item.status === "ENABLE" && "border-primary/20 bg-primary/5 text-primary")}>{templateLabels[item.status] || item.status}</span></td>
              <td className="whitespace-nowrap px-4 py-3 align-top text-xs tabular-nums text-on-surface-variant">{time(item.syncedAt)}</td>
            </tr>)}</tbody>
          </table>
          {loading && <div role="status" className="space-y-3 p-4 text-sm text-on-surface-variant"><p>Đang đồng bộ danh sách mẫu…</p><div aria-hidden="true" className="h-9 rounded-md bg-surface-container-low" /><div aria-hidden="true" className="h-9 rounded-md bg-surface-container-low" /></div>}
          {!loading && !visibleTemplates.length && <div className="flex flex-col items-center gap-2 px-4 py-10 text-center text-sm text-on-surface-variant">
            <HrEmptyIllustration kind={templates.length ? "search" : "contract"} />
            <p className="text-pretty font-medium text-on-surface">{!templates.length ? templateSyncError || error ? "Chưa tải được danh sách mẫu" : "OA này chưa có mẫu" : "Không có mẫu khớp bộ lọc"}</p>
            {!templates.length ? <p className="max-w-md text-pretty">{templateSyncError || error ? "Kiểm tra thông báo lỗi và thử đồng bộ lại." : canManage ? "Chọn đúng OA hoặc đồng bộ lại sau khi mẫu được tạo trên Zalo." : "Nhờ người có quyền quản lý đồng bộ mẫu."}</p>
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
        {leadMode && template && <section className="min-w-0 space-y-3" aria-label="Mẫu đã chọn"><h3 className="text-balance text-sm font-semibold">{template.name}</h3><TemplateInformation template={template} compact />{template.detailsError && <p id="zbs-template-detail-error" role="alert" className="text-pretty text-sm text-error">{template.detailsError}</p>}</section>}
        {composer && canManage && template && <section className="space-y-4 rounded-xl border border-outline-variant bg-surface-container-lowest p-4" aria-label="Gửi tin cho khách">
          <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-balance text-sm font-medium">Gửi tin cho khách · {template.name}</h3></div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Cách gửi"><StyledSelect ariaLabel="Phương thức gửi" value={method} disabled={busy} onChange={value => setMethod(value as ZbsMethod)}
              options={[{ value: "uid", label: "Qua Zalo UID" }, { value: "phone", label: "Qua số điện thoại" }]} /></Field>
          </div>
          <p className="text-pretty text-xs text-on-surface-variant">UID là mã khách trên OA đã chọn. Gửi bằng số điện thoại được xử lý riêng; nếu UID lỗi, hệ thống không tự gửi lại bằng số điện thoại.</p>
          {!supported && <p id="zbs-send-method-help" role="status" className="text-pretty text-sm text-error">Mẫu chưa được duyệt hoặc chưa xác nhận hỗ trợ phương thức đã chọn.</p>}
          <section className="space-y-2" aria-label="Thông tin cần bổ sung">
            {missingRequiredParams.length ? <>
              <h4 className="text-balance text-sm font-medium">Lead còn thiếu thông tin</h4>
              <ul className="space-y-1 text-sm text-on-surface-variant">{missingRequiredParams.map(param => <li key={param.name}>{labelForParam(param.name)} · thiếu ở {missingForParam(param.name)} khách</li>)}</ul>
              <p id="zbs-missing-required-help" className="text-pretty text-xs text-on-surface-variant">Hệ thống tự lấy dữ liệu từ hồ sơ Lead và thông tin đã thu thập. Bổ sung dữ liệu còn thiếu trong Lead trước khi gửi.</p>
            </> : <p className="text-pretty text-sm text-on-surface-variant">Thông tin mẫu sẽ được lấy tự động từ hồ sơ Lead.</p>}
          </section>
          {!selected.length && <p id="zbs-recipient-help" className="text-pretty text-sm text-on-surface-variant">Chọn ít nhất một Lead để kiểm tra mẫu.</p>}
          <div className="flex flex-wrap gap-2"><button type="button" className={primaryCreateButtonClass}
            aria-describedby={sendHelpIds}
            disabled={busy || Boolean(template.detailsError) || !supported || !selected.length || missingRequiredParams.length > 0}
            onClick={() => void run(async () => {
              const draft = await zbsService.draft({ name: name.trim() || `Gửi ${template.name}`, oaId, templateId, method, mapping,
                leadIds: selected, test: false, development: false });
              const everyRecipientReady = draft.data.rows.length === selected.length && draft.data.rows.every(row => row.status === "pending");
              if (!everyRecipientReady) { setBatch(draft.data); return; }
              try {
                setBatch((await zbsService.confirm(draft.data.id)).data);
              } catch (error) {
                setBatch(draft.data);
                throw error;
              }
            })}>{busy ? "Đang gửi…" : "Gửi ngay"}</button>
            <button type="button" className={secondaryBtnClass} disabled={busy} onClick={onBackToLeads}>Hủy</button></div>
        </section>}
        </div>
      </>}
      {view !== "templates" && <section className="flex flex-1 flex-col gap-3" aria-label="Lịch sử gửi">
        {historyLeadId && <p className="text-pretty text-sm">Đang xem các lần gửi trên tất cả OA của khách đã chọn từ Lead.</p>}
        <div><ErpRefreshButton disabled={busy} onClick={() => setRevision(r => r + 1)} /></div>
        <div className="overflow-x-auto rounded-xl border border-outline-variant bg-surface-container-lowest" role="region" aria-label="Danh sách đợt gửi" tabIndex={0}>
          <table className="w-full min-w-xl table-fixed text-left text-sm">
            <colgroup><col className="w-52" /><col className="w-36" /><col className="w-48" />{canManage && <col className="w-24" />}</colgroup>
            <ErpTableHead columns={["Đợt gửi", "Mẫu tin", "Kết quả", ...(canManage ? ["Thao tác"] : [])]} />
            <tbody className="divide-y divide-outline-variant">{batches.map(b => <tr key={b.id}>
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
          {!batches.length && (
            <div className="flex flex-col items-center justify-center gap-2 px-6 py-12 text-center">
              <HrEmptyIllustration kind="chat" />
              <p className="max-w-md text-pretty text-sm text-on-surface-variant">Chưa có phiên gửi. Bạn có thể gửi mẫu cho khách từ danh sách Lead.</p>
            </div>
          )}
        </div>
        <div className="mt-auto flex items-center gap-2"><button type="button" className={secondaryBtnClass} disabled={page <= 1} onClick={() => setPage(p => p - 1)}>Trang trước</button><span className="text-xs tabular-nums">Trang {page}</span><button type="button" className={secondaryBtnClass} disabled={!hasMore} onClick={() => setPage(p => p + 1)}>Trang sau</button></div>
      </section>}
    </>}
    {detailsOpen && template && <ErpModal native title={template.name} maxWidth="max-w-xl" closeDisabled={busy} onClose={() => setDetailsOpen(false)}>
      <div className="space-y-4">
        <TemplateInformation template={template} showMetadata={false} />
        {(template.detailsError || template.status !== "ENABLE" || !template.uidSupported && !template.phoneSupported) && <p id="zbs-template-detail-error" role="status" className="text-pretty text-sm text-error">{template.detailsError || (template.status !== "ENABLE" ? "Mẫu chưa được duyệt hoặc không còn khả dụng để gửi." : "Chưa xác nhận được phương thức gửi. Đồng bộ lại trước khi sử dụng mẫu.")}</p>}
      </div>
    </ErpModal>}
    {leadMode && templatePickerOpen && <ErpModal native title="Chọn mẫu tin Zalo" maxWidth="max-w-5xl" closeDisabled={busy} onClose={() => setTemplatePickerOpen(false)}>
      <div className="grid gap-4 lg:grid-cols-2">
        <section className="min-w-0 space-y-2" aria-label="Danh sách mẫu đã duyệt">
          <h4 className="text-balance text-sm font-semibold">Mẫu đã duyệt</h4>
          <div className="max-h-64 space-y-2 overflow-y-auto rounded-lg border border-outline-variant p-2 sm:max-h-96">
            {sendableTemplates.map(item => <button key={item.templateId} type="button" aria-pressed={previewTemplate?.templateId === item.templateId}
              className={cn("flex w-full flex-col items-start gap-1 rounded-lg border border-outline-variant bg-surface-container-lowest p-3 text-left hover:bg-surface-container-low focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
                previewTemplate?.templateId === item.templateId && "border-primary bg-primary/5")}
              onClick={() => setPreviewTemplateId(item.templateId)}>
              <span className="max-w-full truncate text-sm font-medium text-on-surface">{item.name}</span>
              <span className="text-xs tabular-nums text-on-surface-variant">#{item.templateId} · Đã duyệt</span>
            </button>)}
          </div>
        </section>
        {previewTemplate ? <section className="min-w-0 space-y-2" aria-label={`Xem trước ${previewTemplate.name}`}>
          <h4 className="text-balance break-words text-sm font-semibold">{previewTemplate.name}</h4>
          <TemplateInformation template={previewTemplate} showMetadata={false} />
          {previewTemplate.detailsError && <p role="status" className="text-pretty text-sm text-error">{previewTemplate.detailsError}</p>}
        </section> : <p role="status" className="text-pretty text-sm text-on-surface-variant">Chưa có mẫu đã duyệt để xem trước.</p>}
      </div>
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className={secondaryBtnClass} disabled={busy} onClick={() => setTemplatePickerOpen(false)}>Đóng</button>
        <button type="button" className={primaryCreateButtonClass} disabled={busy || !previewTemplate}
          onClick={() => { if (!previewTemplate) return; selectTemplate(previewTemplate.templateId); setTemplatePickerOpen(false); }}>Chọn mẫu này</button>
      </div>
    </ErpModal>}
    {batch && <ErpModal native title={batch.status === "draft" ? "Xem trước tin nhắn" : batch.name} maxWidth="max-w-6xl" closeDisabled={busy} onClose={() => { if (!busy) { setBatch(undefined); setError(""); setRevision(r => r + 1); } }}>
      <div className="space-y-4">
        {error && <p role="alert" className="text-pretty text-sm text-error">{error}</p>}
        <p className="text-pretty text-sm">{batch.templateName} · {batch.method === "uid" ? "UID" : "SĐT"}{batch.development ? " · Chế độ thử cho quản trị viên" : ""}</p>
        <p className="text-pretty text-sm tabular-nums">{batch.rows.length} người nhận · {batch.status === "draft" ? `${eligible} đủ điều kiện · ${batch.rows.length - eligible} cần bổ sung · ` : ""}Dự kiến: {money(batch.estimatedCost)}</p>
        {batch.status === "draft" && <p className="text-pretty text-xs text-on-surface-variant">Chỉ gửi các dòng đủ điều kiện. Nội dung dùng mẫu đã duyệt trên Zalo và dữ liệu từng khách bên dưới. Bản xem trước hết hạn lúc {time(batch.expiresAt)}.</p>}
        {batch.status === "draft" && leadMode && !allRecipientsEligible && <p role="status" className="text-pretty text-sm text-on-surface-variant">Chưa gửi. Kiểm tra lý do từng Lead bên dưới, bổ sung hồ sơ rồi gửi lại.</p>}
        {batch.status !== "draft" && <BatchOutcome status={batch.status} counts={countZbsRows(batch.rows)} total={batch.rows.length}
          delivered={batch.rows.filter(row => ["delivered", "read"].includes(row.status)).length}
          issues={[...new Set(batch.rows.filter(row => row.reason).map(row => row.reason))].slice(0, 3)} statusSyncError={batch.statusSyncError} />}
        <Rows key={batch.id} batch={batch} historyLeadId={historyLeadId} />
        <div className="flex flex-wrap gap-2">
          <button type="button" className={secondaryBtnClass} onClick={() => exportBatch(batch)}>Xuất kết quả CSV</button>
          {canManage && leadMode && batch.method === "uid" && batch.oaId === oaId && batch.templateId === templateId && batch.rows.some(r => r.suggestedMethod === "phone" && r.leadId) && <button type="button" className={secondaryBtnClass} disabled={busy} onClick={() => {
            setSelected([...new Set(batch.rows.filter(r => r.suggestedMethod === "phone" && r.leadId).map(r => r.leadId!))]);
            setName(`${batch.name} — SĐT`.slice(0, 120)); setMethod("phone"); setComposer(true); setView("templates"); setBatch(undefined); setError("");
          }}>Soạn đợt SĐT riêng cho Lead thiếu UID</button>}
          {canManage && batch.status !== "draft" && <button type="button" className={secondaryBtnClass} disabled={busy}
            onClick={() => void run(async () => { setBatch((await zbsService.reconcile(batch.id)).data); setNotice("Đã tải trạng thái hiện có. Hệ thống tự đối soát tin SĐT có mã tin; các lần cập nhật gần nhau dùng kết quả đã lưu."); })}>Cập nhật trạng thái từ Zalo</button>}
          {canManage && allRecipientsEligible && batch.status === "draft" && <button type="button" className={primaryCreateButtonClass} disabled={busy || eligible === 0} onClick={() => setConfirm("send")}>Gửi lại {eligible} tin</button>}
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
