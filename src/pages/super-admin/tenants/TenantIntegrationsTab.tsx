import React from "react";
import { ConfirmDialog } from "../../../components/common/ConfirmDialog";
import { leadModuleTargets, type LeadDestinationChannel } from "../../../../shared/marketing-suite/lead-module-destination";
import type { CompanyHeyGenConfig, CompanySepayConfig, CompanyTelegramOrderConfig } from "../../../modules/marketing-suite/shared/types";
import { cn } from "../../../modules/student-management/lib/utils";
import { superAdminTenantIntegrationService, type TenantIntegrationSettings } from "../../../services/superAdminTenantIntegrationService";

const fieldClass = "min-h-10 w-full rounded-lg border border-outline-variant bg-surface-container-lowest px-3 py-2 text-sm text-on-surface outline-none focus:border-primary disabled:cursor-not-allowed disabled:opacity-60";
const labelClass = "block space-y-1 text-sm font-medium text-on-surface-variant";
const buttonClass = "inline-flex min-h-10 items-center justify-center rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-on-primary hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50";
const sectionClass = "space-y-4 rounded-xl border border-outline-variant bg-surface-container-lowest p-4 sm:p-5";

function Section({ title, description, children }: React.PropsWithChildren<{ title: string; description?: string }>) {
  return <section className={sectionClass}>
    <div>
      <h3 className="text-balance text-sm font-semibold text-on-surface">{title}</h3>
      {description && <p className="mt-1 text-pretty text-sm text-on-surface-variant">{description}</p>}
    </div>
    {children}
  </section>;
}

function SepayWebhookUrl({ url }: { url: string }) {
  const [notice, setNotice] = React.useState("");
  async function copyUrl() {
    try {
      await navigator.clipboard.writeText(url);
      setNotice("Đã sao chép URL webhook SePay.");
    } catch {
      setNotice("Không thể sao chép tự động. Hãy chọn URL và sao chép thủ công.");
    }
  }
  return <div className="space-y-1">
    <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
      <label className={cn(labelClass, "min-w-0 flex-1")}>URL webhook SePay
        <input readOnly value={url} onFocus={event => event.currentTarget.select()} className={cn(fieldClass, "font-mono text-xs")} />
      </label>
      <button type="button" className={buttonClass} disabled={!url} onClick={copyUrl}>Sao chép URL</button>
    </div>
    <p role="status" className="text-pretty text-xs text-on-surface-variant">
      {url ? notice : "Chưa có URL webhook. Hãy tải lại cấu hình."}
    </p>
  </div>;
}

export function TenantIntegrationsTab({ code }: { code: string }) {
  const [settings, setSettings] = React.useState<TenantIntegrationSettings>();
  const [loading, setLoading] = React.useState(true);
  const [loadError, setLoadError] = React.useState("");
  const [error, setError] = React.useState("");
  const [reasonError, setReasonError] = React.useState("");
  const [reason, setReason] = React.useState("");
  const [busy, setBusy] = React.useState("");
  const [heygenKey, setHeygenKey] = React.useState("");
  const [telegramToken, setTelegramToken] = React.useState("");
  const [telegramChatId, setTelegramChatId] = React.useState("");
  const [telegramThreadId, setTelegramThreadId] = React.useState("");
  const [telegramEnabled, setTelegramEnabled] = React.useState(false);
  const [telegramNotifyNewOrder, setTelegramNotifyNewOrder] = React.useState(true);
  const [sepayEnabled, setSepayEnabled] = React.useState(false);
  const [sepaySecret, setSepaySecret] = React.useState("");
  const [sepayAccounts, setSepayAccounts] = React.useState("");
  const [sepayPrefix, setSepayPrefix] = React.useState("DH");
  const [depositEnabled, setDepositEnabled] = React.useState(false);
  const [depositPercent, setDepositPercent] = React.useState(30);
  const [qrBankId, setQrBankId] = React.useState("");
  const [qrAccountNumber, setQrAccountNumber] = React.useState("");
  const [qrAccountName, setQrAccountName] = React.useState("");
  const [confirmClearHeygen, setConfirmClearHeygen] = React.useState(false);
  const tabId = React.useId();

  const load = React.useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      const result = await superAdminTenantIntegrationService.getSettings(code);
      setSettings(result);
      setTelegramChatId(result.telegram.groupChatId || "");
      setTelegramThreadId(result.telegram.messageThreadId ? String(result.telegram.messageThreadId) : "");
      setTelegramEnabled(result.telegram.enabled);
      setTelegramNotifyNewOrder(result.telegram.notifyNewOrder);
      setSepayEnabled(result.sepay.enabled);
      setSepayAccounts(result.sepay.accountNumbers.join("\n"));
      setSepayPrefix(result.sepay.paymentCodePrefix || "DH");
      setDepositEnabled(result.sepay.depositEnabled);
      setDepositPercent(result.sepay.depositPercent || 30);
      setQrBankId(result.sepay.qrBankId || "");
      setQrAccountNumber(result.sepay.qrAccountNumber || "");
      setQrAccountName(result.sepay.qrAccountName || "");
    } catch (cause) {
      setLoadError(cause instanceof Error ? cause.message : "Không tải được cấu hình tích hợp.");
    } finally {
      setLoading(false);
    }
  }, [code]);

  React.useEffect(() => {
    setSettings(undefined);
    setError("");
    setReasonError("");
    setReason("");
    setHeygenKey("");
    setTelegramToken("");
    setSepaySecret("");
    void load();
  }, [load]);

  const perform = async <T,>(key: string, action: () => Promise<T>, onSuccess: (result: T) => void) => {
    if (!reason.trim()) {
      setReasonError("Nhập lý do thay đổi trước khi lưu.");
      return;
    }
    setBusy(key);
    setReasonError("");
    setError("");
    try {
      const result = await action();
      onSuccess(result);
      setReason("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Không thể lưu cấu hình.");
    } finally {
      setBusy("");
    }
  };

  const saveLead = (channel: LeadDestinationChannel, targetModule: string | null) => perform(
    `lead:${channel.platform}:${channel.accountId}`,
    () => superAdminTenantIntegrationService.saveLeadDestination(code, { platform: channel.platform, accountId: channel.accountId, targetModule: targetModule as LeadDestinationChannel["targetModule"], reason: reason.trim() }),
    (result) => setSettings((current) => current ? {
      ...current,
      leadDestinations: { ...current.leadDestinations, channels: current.leadDestinations.channels.map((item) => item.platform === channel.platform && item.accountId === channel.accountId ? { ...item, targetModule: result.targetModule } : item) },
    } : current),
  );

  const saveHeygen = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void perform("heygen", () => superAdminTenantIntegrationService.saveHeyGenKey(code, heygenKey.trim(), reason.trim()), (result: CompanyHeyGenConfig) => {
      setSettings((current) => current ? { ...current, heygen: result } : current);
      setHeygenKey("");
    });
  };

  const saveTelegram = () => perform("telegram", () => superAdminTenantIntegrationService.saveTelegram(code, {
    enabled: telegramEnabled,
    notifyNewOrder: telegramNotifyNewOrder,
    botToken: telegramToken.trim() || undefined,
    groupChatId: telegramChatId.trim(),
    messageThreadId: telegramThreadId ? Number(telegramThreadId) : null,
    reason: reason.trim(),
  }), (result: CompanyTelegramOrderConfig) => {
    setSettings((current) => current ? { ...current, telegram: result } : current);
    setTelegramToken("");
  });

  const testTelegram = () => perform("telegram-test", () => superAdminTenantIntegrationService.testTelegram(code, {
    botToken: telegramToken.trim() || undefined,
    groupChatId: telegramChatId.trim(),
    messageThreadId: telegramThreadId ? Number(telegramThreadId) : null,
    reason: reason.trim(),
  }), (result) => setSettings((current) => current ? {
    ...current,
    telegram: { ...current.telegram, botUsername: result.botUsername, lastTestStatus: "success", lastTestError: "", lastTestedAt: new Date().toISOString() },
  } : current));

  const saveSepay = () => perform("sepay", () => superAdminTenantIntegrationService.saveSepay(code, {
    enabled: sepayEnabled,
    webhookSecret: sepaySecret.trim() || undefined,
    accountNumbers: sepayAccounts.split(/[\n,]+/).map((value) => value.replace(/\s+/g, "").trim()).filter(Boolean),
    paymentCodePrefix: sepayPrefix.trim().toUpperCase(),
    depositEnabled,
    depositPercent: Math.min(100, Math.max(1, Number(depositPercent || 30))),
    qrBankId: qrBankId.trim(),
    qrAccountNumber: qrAccountNumber.replace(/\s+/g, "").trim(),
    qrAccountName: qrAccountName.trim(),
    reason: reason.trim(),
  }), (result: CompanySepayConfig) => {
    setSettings((current) => current ? { ...current, sepay: result } : current);
    setSepaySecret("");
  });

  if (loading) return <p role="status" className="text-pretty py-10 text-center text-sm text-on-surface-variant">Đang tải cấu hình tích hợp…</p>;
  if (loadError) return <div className="space-y-3 rounded-xl border border-error/30 bg-error-container p-4 text-on-error-container">
    <p role="alert" className="text-pretty text-sm">{loadError}</p>
    <button hidden type="button" onClick={() => void load()} className="min-h-10 rounded-lg border border-outline-variant bg-surface-container-lowest px-3 text-sm font-medium text-on-surface focus-visible:outline-2 focus-visible:outline-primary">Tải lại</button>
  </div>;
  if (!settings) return null;

  return <div className="space-y-4" aria-labelledby={`${tabId}-heading`} aria-busy={Boolean(busy)}>
    <div>
      <h3 id={`${tabId}-heading`} className="text-balance text-sm font-semibold text-on-surface">Cấu hình tích hợp doanh nghiệp</h3>
      <p className="mt-1 text-pretty text-sm text-on-surface-variant">Cấu hình được áp dụng riêng cho doanh nghiệp {settings.heygen.companyName || code}.</p>
    </div>
    <label className={labelClass}>
      Lý do thay đổi <span className="text-error">(bắt buộc)</span>
      <input value={reason} required aria-invalid={Boolean(reasonError)} aria-describedby={reasonError ? `${tabId}-reason-error` : undefined} onChange={(event) => { setReason(event.target.value); setError(""); setReasonError(""); }} className={fieldClass} placeholder="Ví dụ: Cập nhật cấu hình theo yêu cầu doanh nghiệp" />
    </label>
    {reasonError && <p id={`${tabId}-reason-error`} role="alert" className="text-pretty text-sm text-error">{reasonError}</p>}
    {error && <p role="alert" className="text-pretty rounded-lg border border-error/30 bg-error-container px-3 py-2 text-sm text-on-error-container">{error}</p>}

    <Section title="Phân hệ nhận Lead" description="Chọn phân hệ được điền sẵn khi nhân viên đồng bộ Lead từ từng Page hoặc OA.">
      {settings.leadDestinations.channels.length ? <ul className="divide-y divide-outline-variant border-t border-outline-variant">
        {settings.leadDestinations.channels.map((channel) => {
          const key = `${channel.platform}:${channel.accountId}`;
          return <li key={key} className="grid gap-3 py-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-center">
            <div className="min-w-0"><p className="text-pretty break-words text-sm font-medium text-on-surface">{channel.displayName}</p><p className="text-pretty break-all text-xs text-on-surface-variant">{channel.platform === "zalo" ? "Zalo OA" : "Facebook Page"} · {channel.accountId}</p></div>
            <label className={labelClass}>
              <span className="sr-only">Phân hệ nhận Lead cho {channel.displayName}</span>
              <select id={`${tabId}-${key}`} value={channel.targetModule || ""} disabled={Boolean(busy)} aria-busy={Boolean(busy)} onChange={(event) => { const target = event.target.value || null; void saveLead(channel, target); }} className={fieldClass}>
                <option value="">Chọn khi đồng bộ</option>
                {leadModuleTargets.map((module) => <option key={module.value} value={module.value} disabled={!settings.leadDestinations.availableModules.includes(module.value)}>{module.label}{settings.leadDestinations.availableModules.includes(module.value) ? "" : " · Chưa bật"}</option>)}
              </select>
            </label>
          </li>;
        })}
      </ul> : <p className="text-pretty text-sm text-on-surface-variant">Chưa có Facebook Page hoặc Zalo OA đang kết nối.</p>}
      <p className="text-pretty text-xs text-on-surface-variant">Các phân hệ đích đang bật: {settings.leadDestinations.availableModules.map((module) => leadModuleTargets.find((item) => item.value === module)?.label).filter(Boolean).join(", ") || "chưa có"}.</p>
    </Section>

    <Section title="HeyGen" description="API key được lưu mã hóa và dùng riêng cho doanh nghiệp này.">
      <p role="status" className="text-pretty text-sm text-on-surface-variant">{settings.heygen.hasCompanyApiKey ? "Đã có API key riêng." : "Chưa cấu hình API key riêng cho doanh nghiệp này."}</p>
      <form onSubmit={saveHeygen} className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
        <label htmlFor={"heygen-key-" + tabId} className={labelClass}>
          API Key HeyGen
          <input id={"heygen-key-" + tabId} type="password" autoComplete="new-password" maxLength={500} aria-describedby={"heygen-key-help-" + tabId} value={heygenKey} onChange={(event) => setHeygenKey(event.target.value)} placeholder={settings.heygen.hasCompanyApiKey ? "Đã lưu · để trống nếu không thay đổi" : "Nhập API Key HeyGen"} className={fieldClass} />
          <span id={"heygen-key-help-" + tabId} className="block text-xs font-normal text-on-surface-variant">Nhập key riêng cho doanh nghiệp này; để trống nếu không thay đổi.</span>
        </label>
        <button type="submit" disabled={!heygenKey.trim() || Boolean(busy)} className={buttonClass}>{busy === "heygen" ? "Đang lưu…" : "Lưu API key"}</button>
      </form>
      {settings.heygen.hasCompanyApiKey && <button type="button" disabled={Boolean(busy) || !reason.trim()} onClick={() => setConfirmClearHeygen(true)} className="min-h-10 rounded-lg border border-outline-variant px-3 text-sm font-medium text-on-surface-variant hover:bg-surface-container focus-visible:outline-2 focus-visible:outline-primary">Xóa key doanh nghiệp</button>}
      <ConfirmDialog appearance="erp" native isOpen={confirmClearHeygen} title={`Xóa API Key HeyGen của ${settings.heygen.companyName || code}?`} description="HeyGen Studio sẽ ngừng hoạt động cho doanh nghiệp này cho đến khi được cấu hình lại." confirmLabel={busy === "heygen-clear" ? "Đang xóa…" : "Xóa key"} isSubmitting={busy === "heygen-clear"} onClose={() => setConfirmClearHeygen(false)} onConfirm={() => void perform("heygen-clear", () => superAdminTenantIntegrationService.clearHeyGenKey(code, reason.trim()), (result: CompanyHeyGenConfig) => { setSettings((current) => current ? { ...current, heygen: result } : current); setConfirmClearHeygen(false); })} />
    </Section>

    <Section title="Telegram nhận đơn hàng" description={`Bot và nhóm dùng riêng cho ${settings.telegram.companyName || code}.`}>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex min-h-10 items-center gap-2 text-sm text-on-surface"><input type="checkbox" checked={telegramEnabled} onChange={(event) => setTelegramEnabled(event.target.checked)} className="size-4 accent-primary" />Bật thông báo Telegram</label>
        <label className="flex min-h-10 items-center gap-2 text-sm text-on-surface"><input type="checkbox" checked={telegramNotifyNewOrder} onChange={(event) => setTelegramNotifyNewOrder(event.target.checked)} className="size-4 accent-primary" />Gửi khi có đơn mới</label>
        <label className={labelClass}>Bot Token<input type="password" autoComplete="new-password" value={telegramToken} onChange={(event) => setTelegramToken(event.target.value)} placeholder={settings.telegram.hasBotToken ? "Đã lưu · để trống nếu không thay đổi" : "Nhập Bot Token"} className={fieldClass} /><span className="block text-xs font-normal text-on-surface-variant">Để trống nếu tiếp tục dùng token đã lưu.</span></label>
        <label className={labelClass}>Group Chat ID<input value={telegramChatId} onChange={(event) => setTelegramChatId(event.target.value)} placeholder="-1001234567890" className={fieldClass} /></label>
        <label className={labelClass}>Topic ID (tùy chọn)<input type="number" min="1" value={telegramThreadId} onChange={(event) => setTelegramThreadId(event.target.value)} className={fieldClass} /></label>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-outline-variant pt-3">
        <p role="status" className="text-pretty text-sm text-on-surface-variant">{settings.telegram.lastTestStatus === "success" ? `Đã kết nối @${settings.telegram.botUsername}` : settings.telegram.lastTestStatus === "failed" ? settings.telegram.lastTestError : "Chưa kiểm tra kết nối"}</p>
        <div className="flex flex-wrap gap-2"><button type="button" disabled={Boolean(busy)} onClick={testTelegram} className="min-h-10 rounded-lg border border-outline-variant px-3 text-sm font-medium text-on-surface hover:bg-surface-container focus-visible:outline-2 focus-visible:outline-primary">{busy === "telegram-test" ? "Đang gửi…" : "Gửi tin nhắn thử"}</button><button type="button" disabled={Boolean(busy)} onClick={saveTelegram} className={buttonClass}>{busy === "telegram" ? "Đang lưu…" : "Lưu cấu hình"}</button></div>
      </div>
    </Section>

    <Section title="SePay" description="Webhook nhận thanh toán và VietQR dùng riêng cho doanh nghiệp.">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex min-h-10 items-center gap-2 text-sm text-on-surface"><input type="checkbox" checked={sepayEnabled} onChange={(event) => setSepayEnabled(event.target.checked)} className="size-4 accent-primary" />Bật SePay</label>
        <label className="flex min-h-10 items-center gap-2 text-sm text-on-surface"><input type="checkbox" checked={depositEnabled} onChange={(event) => setDepositEnabled(event.target.checked)} className="size-4 accent-primary" />Yêu cầu đặt cọc đơn Messenger</label>
        <label className={labelClass}>Secret HMAC-SHA256<input type="password" autoComplete="new-password" value={sepaySecret} onChange={(event) => setSepaySecret(event.target.value)} placeholder={settings.sepay.hasWebhookSecret ? "Đã lưu · để trống nếu không thay đổi" : "Nhập secret SePay"} className={fieldClass} /><span className="block text-xs font-normal text-on-surface-variant">Để trống nếu tiếp tục dùng secret đã lưu.</span></label>
        <label className={labelClass}>Tiền tố mã thanh toán<input value={sepayPrefix} maxLength={5} onChange={(event) => setSepayPrefix(event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))} className={fieldClass} /></label>
        <label className={labelClass}>Số tài khoản nhận tiền (mỗi dòng một số)<textarea rows={3} value={sepayAccounts} onChange={(event) => setSepayAccounts(event.target.value)} className={`${fieldClass} resize-y`} /></label>
        <label className={labelClass}>Phần trăm đặt cọc<input type="number" min="1" max="100" value={depositPercent} disabled={!depositEnabled} onChange={(event) => setDepositPercent(Number(event.target.value))} className={fieldClass} /></label>
        <label className={labelClass}>Mã ngân hàng / BIN<input value={qrBankId} onChange={(event) => setQrBankId(event.target.value.replace(/[^a-zA-Z0-9]/g, ""))} className={fieldClass} /></label>
        <label className={labelClass}>Số tài khoản VietQR<input value={qrAccountNumber} onChange={(event) => setQrAccountNumber(event.target.value.replace(/\s+/g, ""))} className={fieldClass} /></label>
        <label className={cn(labelClass, "sm:col-span-2")}>Tên chủ tài khoản<input value={qrAccountName} onChange={(event) => setQrAccountName(event.target.value)} className={fieldClass} /></label>
      </div>
      <SepayWebhookUrl key={settings.sepay.webhookUrl} url={settings.sepay.webhookUrl} />
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-outline-variant pt-3">
        <p role="status" className="text-pretty text-sm text-on-surface-variant">{settings.sepay.lastWebhookStatus === "success" ? "Webhook gần nhất hợp lệ" : settings.sepay.lastWebhookStatus === "failed" ? settings.sepay.lastWebhookError : "Chưa nhận webhook"}</p>
        <button type="button" disabled={Boolean(busy)} onClick={saveSepay} className={buttonClass}>{busy === "sepay" ? "Đang lưu…" : "Lưu cấu hình SePay"}</button>
      </div>
    </Section>
  </div>;
}
