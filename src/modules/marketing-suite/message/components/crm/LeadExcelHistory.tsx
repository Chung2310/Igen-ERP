import { useEffect, useState } from "react";
import type { LeadImportHistory } from "../../../../../../shared/marketing-suite/lead-excel-import";
import { leadExcelImportService } from "../../services/leadExcelImportService";
import { secondaryBtnClass } from "./crmFormStyles";

export function LeadExcelHistory({ leadId }: { leadId: string }) {
  const [items, setItems] = useState<LeadImportHistory[]>([]);
  const [before, setBefore] = useState<string>();
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    setBusy(true); setError("");
    leadExcelImportService.history(leadId).then(data => { if (active) { setItems(data.items); setBefore(data.before); } })
      .catch(() => { if (active) setError("Không tải được lịch sử Excel."); })
      .finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, [leadId, retry]);
  async function more() {
    if (busy || !before) return;
    setBusy(true); setError("");
    try { const data = await leadExcelImportService.history(leadId, before); setItems(current => [...current, ...data.items]); setBefore(data.before); }
    catch { setError("Không tải được lịch sử Excel."); }
    finally { setBusy(false); }
  }
  return <section className="space-y-2" aria-label="Lịch sử dữ liệu Excel">
    <h4 className="text-balance text-sm font-semibold">Lịch sử dữ liệu Excel</h4>
    {busy && <p role="status" className="text-pretty text-xs text-on-surface-variant">Đang tải lịch sử…</p>}
    {error && <div><p role="alert" className="text-pretty text-xs text-error">{error}</p><button type="button" className={secondaryBtnClass} onClick={() => setRetry(v => v + 1)}>Thử lại</button></div>}
    {items.map(item => <details key={item.id} className="rounded-md border border-outline-variant p-3">
      <summary className="cursor-pointer break-words rounded-md text-xs focus-visible:outline-1 focus-visible:outline-primary">{item.fileName} · {item.sheet} · dòng {item.row}</summary>
      <dl className="mt-3 space-y-2 text-xs">{item.values.map((field, i) => <div key={i}><dt className="font-medium text-on-surface-variant">{field.label}</dt><dd className="whitespace-pre-wrap break-words text-pretty tabular-nums">{field.value}</dd></div>)}</dl>
    </details>)}
    {before && <button type="button" className={secondaryBtnClass} disabled={busy} onClick={() => void more()}>Xem thêm</button>}
  </section>;
}
