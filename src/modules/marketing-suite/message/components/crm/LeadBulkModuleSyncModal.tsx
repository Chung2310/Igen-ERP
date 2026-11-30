import { useEffect, useRef, useState } from "react";
import { ErpModal } from "../../../../../components/common/ErpModal";
import { ConfirmDialog } from "../../../../../components/common/ConfirmDialog";
import { leadModuleTargets, type LeadModuleDestination } from "../../../../../../shared/marketing-suite/lead-module-destination";
import type { LeadTargetModule } from "../../../../../../shared/marketing-suite/lead-intake";
import { getCompletedLeadModule } from "../../../../../../shared/marketing-suite/lead-customer-transfer";
import { leadModuleDestinationService } from "../../../shared/services/leadModuleDestinationService";
import type { ExtendedLeadCard } from "../../services/crmService";
import { fieldInputClass, secondaryBtnClass } from "./crmFormStyles";
import { initialValues, missingModuleFields, createLeadModuleRecord, linkLeadModuleRecord, readPendingModuleTarget, retainModuleTarget, type LeadModuleTarget, type LeadModuleValues } from "./leadModuleSync";

type Status = "preview" | "creating" | "linking" | "done" | "create-error" | "link-error";
type Row = { lead: ExtendedLeadCard; values: LeadModuleValues; skipped: boolean; alreadyLinked: boolean; destination?: LeadModuleDestination; destinationError?: string; status: Status; target?: LeadModuleTarget; error?: string };
const fields: { key: keyof LeadModuleValues; label: string; type?: string }[] = [
  { key: "fullName", label: "Họ và tên" }, { key: "phone", label: "Số điện thoại" }, { key: "email", label: "Email", type: "email" },
  { key: "dateOfBirth", label: "Ngày sinh", type: "date" }, { key: "registrationDate", label: "Ngày đăng ký", type: "date" }, { key: "address", label: "Địa chỉ" },
];
const labels = Object.fromEntries(fields.map(field => [field.key, field.label]));
const statusLabels: Record<Status, string> = { preview: "Chờ xác nhận", creating: "Đang tạo hồ sơ…", linking: "Đang liên kết Lead…", done: "Đã đồng bộ", "create-error": "Chưa xác định tạo hồ sơ thành công", "link-error": "Đã có hồ sơ, chưa liên kết Lead" };
const causeMessage = (cause: unknown) => cause instanceof Error ? cause.message : "Không thể đồng bộ Lead.";

export function LeadBulkModuleSyncModal({ leads, companyCode, branchId, onClose, onCompleted }: {
  leads: ExtendedLeadCard[]; companyCode: string; branchId: string; onClose: () => void;
  onCompleted: (id: string, value: NonNullable<ExtendedLeadCard["moduleSync"]>) => void;
}) {
  const [rows, setRows] = useState<Row[]>(() => [...new Map(leads.map(lead => [lead.id, lead])).values()].map(lead => {
    const alreadyLinked = Boolean(lead.moduleSync || getCompletedLeadModule(lead.customerTransfer));
    return { lead, values: initialValues(lead), skipped: alreadyLinked, alreadyLinked, status: "preview", target: readPendingModuleTarget(companyCode, branchId, lead.id) };
  }));
  const [loading, setLoading] = useState(true);
  const [targetModule, setTargetModule] = useState<LeadTargetModule | "">("");
  const [busy, setBusy] = useState(false);
  const [started, setStarted] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const running = useRef(false);
  const patch = (id: string, changes: Partial<Row>) => setRows(current => current.map(row => row.lead.id === id ? { ...row, ...changes } : row));

  useEffect(() => {
    const controller = new AbortController();
    const resolve = async () => {
      const resolved = await Promise.all(rows.map(async row => {
        if (row.alreadyLinked) return row;
        try { return { ...row, destination: await leadModuleDestinationService.resolveForLead(row.lead.id, controller.signal) }; }
        catch (cause) { return { ...row, destinationError: causeMessage(cause) }; }
      }));
      if (controller.signal.aborted) return;
      setRows(resolved);
      const active = resolved.filter(row => !row.skipped);
      const configured = active.map(row => row.target?.targetModule || row.destination?.targetModule);
      const candidate = configured[0];
      if (candidate && configured.every(value => value === candidate) && active.every(row => row.destination?.availableModules.includes(candidate))) setTargetModule(candidate);
      setLoading(false);
    };
    void resolve();
    return () => controller.abort();
  }, []);

  const selected = rows.filter(row => !row.skipped);
  const available = leadModuleTargets.filter(module => selected.length && selected.every(row => row.destination?.availableModules.includes(module.value) && (!row.target || row.target.targetModule === module.value)));
  const activeTarget = available.find(module => module.value === targetModule)?.value;
  const eligible = selected.filter(row => row.destination && activeTarget && (row.target || !missingModuleFields(row.values, activeTarget).length));
  const blocked = selected.length - eligible.length;
  const linkedCount = rows.filter(row => row.status === "done").length;
  const failedLinks = rows.filter(row => row.status === "link-error");
  const pendingCount = rows.filter(row => row.target && row.status !== "done").length;
  const canStart = !loading && !busy && !started && Boolean(activeTarget) && eligible.length > 0 && blocked === 0;

  async function process(retryLinks = false) {
    if (running.current || (!retryLinks && !canStart)) return;
    running.current = true; setBusy(true); setStarted(true); setConfirm(false);
    const batch = retryLinks ? failedLinks : eligible;
    for (const row of batch) {
      let target = row.target;
      if (!target) {
        if (!activeTarget || retryLinks) continue;
        patch(row.lead.id, { status: "creating", error: undefined });
        try {
          target = { targetModule: activeTarget, targetRecordId: await createLeadModuleRecord(row.lead, row.values, activeTarget, companyCode, branchId) };
          retainModuleTarget(companyCode, branchId, row.lead.id, target);
          patch(row.lead.id, { target });
        } catch (cause) {
          patch(row.lead.id, { status: "create-error", error: `${causeMessage(cause)} Kiểm tra hồ sơ ở phân hệ đích trước khi thực hiện lại; hệ thống không tự gửi lại yêu cầu tạo.` });
          continue;
        }
      }
      patch(row.lead.id, { status: "linking", error: undefined });
      try {
        const linked = await linkLeadModuleRecord(companyCode, branchId, row.lead.id, target);
        patch(row.lead.id, { status: "done", target: undefined });
        onCompleted(row.lead.id, linked);
      } catch (cause) { patch(row.lead.id, { status: "link-error", error: causeMessage(cause) }); }
    }
    running.current = false; setBusy(false);
  }

  return <ErpModal native title="Đồng bộ các Lead đã chọn sang module" maxWidth="max-w-4xl" onClose={onClose} closeDisabled={busy}>
    <p role="status" aria-live="polite" className="text-pretty text-sm text-on-surface-variant tabular-nums">Đã chọn {rows.length} Lead · Bỏ qua {rows.filter(row => row.skipped).length} · Đã đồng bộ {linkedCount}</p>
    <label className="block space-y-1 text-sm"><span>Phân hệ đích chung</span>
      <select className={fieldInputClass} value={activeTarget || ""} disabled={loading || busy || started || !available.length} onChange={event => setTargetModule(event.target.value as LeadTargetModule)}>
        <option value="" disabled>Chọn phân hệ cho các Lead</option>
        {available.map(module => <option key={module.value} value={module.value}>{module.label}</option>)}
      </select>
    </label>
    {loading ? <p role="status" className="text-sm text-on-surface-variant">Đang kiểm tra phân hệ được phép của từng Lead…</p> : !activeTarget && selected.length > 0 && <p role="status" className="text-pretty text-sm text-on-surface-variant">{available.length ? "Các kênh có cấu hình khác nhau hoặc chưa cấu hình. Hãy chọn phân hệ chung trước khi xác nhận." : "Không có phân hệ chung được phép cho toàn bộ Lead. Bỏ qua các dòng không phù hợp để tiếp tục."}</p>}
    {pendingCount > 0 && <p className="rounded-xl border border-outline-variant bg-surface-container-low p-3 text-pretty text-sm">Có {pendingCount} hồ sơ đích đã tạo nhưng chưa liên kết. Mã hồ sơ được giữ trong phiên này; thao tác tiếp tục chỉ liên kết lại các hồ sơ đó, không tạo thêm.</p>}
    <div className="space-y-3" aria-busy={busy}>
      {rows.map((row, index) => {
        const missing = activeTarget && !row.skipped && !row.target ? missingModuleFields(row.values, activeTarget) : [];
        const rowError = row.destinationError || row.error;
        return <article key={row.lead.id} className="space-y-2 rounded-xl border border-outline-variant p-3" aria-label={`Lead ${index + 1}: ${row.lead.customerName || "Chưa có tên"}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="min-w-0 break-words text-balance text-sm font-medium">{index + 1}. {row.values.fullName || "Chưa có tên"}</h4>
            <label className="inline-flex items-center gap-2 text-xs"><input type="checkbox" className="size-4 accent-primary" checked={row.skipped} disabled={busy || started || row.alreadyLinked} onChange={event => patch(row.lead.id, { skipped: event.target.checked })} />Bỏ qua {row.lead.customerName || `dòng ${index + 1}`}</label>
          </div>
          <p className="text-pretty text-xs text-on-surface-variant">{row.values.phone || "Chưa có SĐT"} · {row.values.email || "Chưa có email"}</p>
          <p role={row.status === "creating" || row.status === "linking" ? "status" : undefined} className="text-xs text-on-surface-variant">{row.alreadyLinked ? "Đã chuyển hoặc đồng bộ trước đó — bỏ qua" : row.skipped ? "Đã bỏ qua" : statusLabels[row.status]}</p>
          {rowError && <p role="alert" className="text-pretty text-xs text-error">{rowError}</p>}
          {missing.length > 0 && !row.target && <p id={`bulk-sync-missing-${index}`} className="text-pretty text-xs text-error">Cần bổ sung hoặc sửa: {missing.map(key => labels[key]).join(", ")}.</p>}
          {!row.alreadyLinked && !row.skipped && <details open={missing.length > 0 || undefined} className="rounded-lg bg-surface-container-low p-2">
            <summary className="cursor-pointer text-xs font-medium focus-visible:outline-1 focus-visible:outline-primary">Xem và chỉnh thông tin hồ sơ</summary>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              {fields.filter(field => field.key !== "registrationDate" || activeTarget === "students").map(field => <label key={field.key} className="block space-y-1 text-xs"><span>{field.label}</span>
                <input aria-label={`${field.label} của Lead ${index + 1}`} aria-invalid={missing.includes(field.key) || undefined} aria-describedby={missing.includes(field.key) ? `bulk-sync-missing-${index}` : undefined}
                  className={fieldInputClass} type={field.type || "text"} value={row.values[field.key]} disabled={busy || started || Boolean(row.target)}
                  onChange={event => patch(row.lead.id, { values: { ...row.values, [field.key]: event.target.value } })} />
              </label>)}
            </div>
          </details>}
        </article>;
      })}
    </div>
    <div className="flex flex-wrap justify-end gap-2 border-t border-outline-variant pt-3">
      <button type="button" className={secondaryBtnClass} disabled={busy} onClick={onClose}>Đóng</button>
      {failedLinks.length > 0 && <button type="button" className={secondaryBtnClass} disabled={busy} onClick={() => void process(true)}>Thử liên kết lại {failedLinks.length} Lead</button>}
      {!started && <button type="button" className={secondaryBtnClass} disabled={!canStart} onClick={() => setConfirm(true)}>Xác nhận đồng bộ {eligible.length} Lead</button>}
    </div>
    {!started && blocked > 0 && <p className="text-pretty text-xs text-on-surface-variant">Bổ sung thông tin hoặc tích Bỏ qua ở từng dòng chưa đủ điều kiện trước khi xác nhận.</p>}
    <ConfirmDialog native appearance="erp" tone="warning" icon="question" isOpen={confirm} title="Xác nhận đồng bộ Lead sang module?"
      description={`Đồng bộ ${eligible.length} Lead vào ${leadModuleTargets.find(module => module.value === activeTarget)?.label || "phân hệ đã chọn"}. ${eligible.filter(row => !row.target).length} hồ sơ mới sẽ được tạo; ${eligible.filter(row => row.target).length} hồ sơ đã có chỉ được liên kết lại.`}
      confirmLabel="Bắt đầu đồng bộ" onClose={() => setConfirm(false)} onConfirm={() => void process()} />
  </ErpModal>;
}
