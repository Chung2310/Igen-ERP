import { useId, useState } from "react";
import { primaryCreateButtonClass } from "../../../../../components/common/primaryCreateButton";
import { fieldInputClass, secondaryBtnClass } from "../../../message/components/crm/crmFormStyles";
import { socialIntegrationService, type SocialIntegration } from "../../services/socialIntegrationService";

export default function ZaloAppConnection({ integration, hasConnected = false, onBusyChange, navigate = url => window.location.assign(url) }: {
  integration?: SocialIntegration; hasConnected?: boolean; onBusyChange?: (busy: boolean) => void; navigate?: (url: string) => void;
}) {
  const prefix = useId();
  const [expanded, setExpanded] = useState(!integration);
  const mode = integration?.zaloAppMode || "default";
  const [appId, setAppId] = useState(integration?.zaloAppId || "");
  const [appSecret, setAppSecret] = useState("");
  const [webhookSecret, setWebhookSecret] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [invalid, setInvalid] = useState<Record<string, string>>({});
  const sameApp = integration?.zaloAppMode === "custom" && integration.zaloAppId === appId.trim();
  const keepAppSecret = sameApp && integration?.hasZaloAppSecret;
  const keepWebhook = sameApp && integration?.hasZaloWebhookSecret;
  async function connect() {
    const errors: Record<string, string> = {};
    if (mode === "custom") {
      if (!/^\d{1,30}$/.test(appId.trim())) errors.appId = "Nhập App ID dạng chữ số.";
      if (!appSecret.trim() && !keepAppSecret) errors.appSecret = "Nhập App Secret của App này.";
      if (!webhookSecret.trim() && !keepWebhook) errors.webhookSecret = "Nhập khóa xác minh webhook của App này.";
    }
    setInvalid(errors); setError("");
    if (Object.keys(errors).length) return;
    setBusy(true); onBusyChange?.(true);
    try {
      const url = await socialIntegrationService.startZaloOAuth({ appMode: mode, ...(integration?._id ? { integrationId: integration._id } : {}),
        ...(mode === "custom" ? { appId: appId.trim(), ...(appSecret.trim() ? { appSecret: appSecret.trim() } : {}), ...(webhookSecret.trim() ? { webhookSecret: webhookSecret.trim() } : {}) } : {}),
      });
      setAppSecret(""); setWebhookSecret(""); navigate(url);
    } catch (failure) { setError(failure instanceof Error ? failure.message : "Không thể mở trang cấp quyền Zalo OA."); }
    finally { setBusy(false); onBusyChange?.(false); }
  }
  return <section className="space-y-3 rounded-xl border border-outline-variant bg-surface p-4 text-sm text-on-surface sm:p-5" aria-label="App của kết nối Zalo OA">
    {integration && <div className="flex flex-wrap items-center justify-between gap-2">
      <button type="button" className={secondaryBtnClass} aria-expanded={expanded} aria-controls={`${prefix}-settings`} disabled={busy} onClick={() => setExpanded(value => !value)}>Cấu hình App / Kết nối lại</button>
    </div>}
    {expanded && <div id={`${prefix}-settings`} className="space-y-3" aria-busy={busy}>
      {mode === "custom" ? <>
        <p className="text-pretty text-xs text-on-surface-variant">Dùng App đã tạo template của OA. Đăng ký callback OAuth và webhook của ERP trên App này trước khi cấp quyền.</p>
        <div className="grid gap-3 sm:grid-cols-2">
          {([
            ["appId", "App ID", appId, setAppId, false, false],
            ["appSecret", "App Secret", appSecret, setAppSecret, true, keepAppSecret],
            ["webhookSecret", "Khóa xác minh webhook", webhookSecret, setWebhookSecret, true, keepWebhook],
          ] as const).map(([key, label, value, setter, secret, saved]) => <div key={key} className="space-y-1.5">
            <label htmlFor={`${prefix}-${key}`} className="block text-xs">{label}{saved ? " · Đã lưu" : " *"}</label>
            <input id={`${prefix}-${key}`} type={secret ? "password" : "text"} inputMode={secret ? undefined : "numeric"}
              autoComplete={secret ? "new-password" : "off"} value={value} maxLength={secret ? 2048 : 30} disabled={busy}
              required={!saved} aria-invalid={Boolean(invalid[key])} aria-describedby={invalid[key] ? `${prefix}-${key}-error` : undefined}
              placeholder={saved ? "Để trống để giữ khóa đã lưu" : label} className={fieldInputClass} onChange={event => setter(event.target.value)} />
            {invalid[key] && <p id={`${prefix}-${key}-error`} role="alert" className="text-pretty text-xs text-error">{invalid[key]}</p>}
          </div>)}
        </div>
        {sameApp && <p className="text-pretty text-xs text-on-surface-variant">Khóa đã lưu không hiển thị lại. Chỉ nhập khi cần thay khóa.</p>}
        {integration && <p className="text-pretty text-xs text-on-surface-variant">Cấu hình mới chỉ được lưu sau khi cấp quyền thành công cho đúng OA này. Nếu đổi App, các đợt gửi cũ chưa thực hiện sẽ cần kiểm tra lại.</p>}
        {error && <p role="alert" className="text-pretty text-sm text-error">{error}</p>}
        <div className="flex justify-end">
          <button type="button" className={primaryCreateButtonClass} disabled={busy} onClick={() => void connect()}>
            {busy ? "Đang mở trang cấp quyền…" : integration ? "Cấp quyền lại cho OA này" : "Kết nối Zalo OA"}
          </button>
        </div>
      </> : (
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <div aria-hidden="true" className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-[#0068FF] text-sm font-bold text-white">
              Z
            </div>
            <div className="min-w-0">
              <p className="text-balance text-base font-semibold text-on-surface">Zalo OA</p>
              <p className="mt-0.5 text-pretty text-xs text-on-surface-variant">
                {integration
                  ? "Cấu hình mới chỉ được lưu sau khi cấp quyền thành công cho đúng OA này."
                  : "Kết nối Zalo Official Account để gửi tin nhắn và đồng bộ hội thoại."}
              </p>
            </div>
          </div>
          <div className="flex shrink-0 flex-col items-stretch sm:items-end gap-1.5">
            <button
              type="button"
              className={`${primaryCreateButtonClass} min-h-10 shrink-0 px-5`}
              disabled={busy}
              onClick={() => void connect()}
            >
              {busy ? "Đang mở trang cấp quyền…" : integration ? "Cấp quyền lại cho OA này" : hasConnected ? "Thêm tài khoản Zalo OA" : "Kết nối Zalo OA"}
            </button>
            {error && <p role="alert" className="text-pretty text-xs text-error">{error}</p>}
          </div>
        </div>
      )}
    </div>}
  </section>;
}
