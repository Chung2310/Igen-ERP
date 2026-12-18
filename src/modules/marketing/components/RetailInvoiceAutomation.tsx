import { useEffect, useState } from "react";
import { marketingApi, type MarketingSettings } from "../api/marketing.api";

export function RetailInvoiceAutomation({ canManage }: { canManage: boolean }) {
  const [settings, setSettings] = useState<MarketingSettings>();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    setLoading(true); setError("");
    void marketingApi.getSettings().then(data => { if (active) setSettings(data.settings); })
      .catch(reason => { if (active) setError(reason instanceof Error ? reason.message : "Không tải được cấu hình tự động."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [attempt]);
  async function save(input: Partial<MarketingSettings>) {
    if (!settings || !canManage || saving) return;
    setSaving(true); setError("");
    try { setSettings(await marketingApi.updateSettings(input)); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Không lưu được cấu hình tự động. Vui lòng thử lại."); }
    finally { setSaving(false); }
  }
  return <div className="space-y-2" aria-busy={loading || saving}>
    {loading ? <p role="status" className="text-pretty text-xs text-on-surface-variant">Đang tải tùy chọn tự động…</p> : settings && <div className="flex flex-wrap gap-x-4 gap-y-2">
      <label className="flex items-center gap-2 text-xs text-on-surface"><input type="checkbox" className="size-4 accent-primary" checked={settings.thank_you.enabled} disabled={!canManage || saving}
        onChange={event => void save({ thank_you: { ...settings.thank_you, enabled: event.target.checked, channels: ["email"] } })} />Tự động gửi email sau khi xuất hóa đơn</label>
      <label className="flex items-center gap-2 text-xs text-on-surface"><input type="checkbox" className="size-4 accent-primary" checked={settings.attachInvoicePdf} disabled={!canManage || saving}
        onChange={event => void save({ attachInvoicePdf: event.target.checked })} />Gửi kèm hóa đơn PDF</label>
    </div>}
    {saving && <p role="status" className="text-pretty text-xs text-on-surface-variant">Đang lưu…</p>}
    {error && <div className="flex flex-wrap items-center gap-2"><p role="alert" className="text-pretty text-xs text-error">{error}</p>{!settings && !loading && <button type="button" className="rounded text-xs text-primary underline focus-visible:outline-2 focus-visible:outline-primary" onClick={() => setAttempt(value => value + 1)}>Tải lại tùy chọn tự động</button>}</div>}
  </div>;
}
