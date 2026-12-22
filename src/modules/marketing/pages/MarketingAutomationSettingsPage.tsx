import { useCallback, useEffect, useId, useMemo, useState } from "react";
import { CalendarHeart, Gift, HeartHandshake, Loader2, Sparkles } from "lucide-react";
import {
  marketingApi,
  type MarketingAutomationConfig,
  type MarketingAutomationType,
  type MarketingChannel,
  type MarketingChannelStatus,
  type MarketingSettings,
} from "../api/marketing.api";
import TemplateEditor from "../components/TemplateEditor";
import { cn } from "../../student-management/lib/utils";

const AUTOMATIONS: Array<{
  type: MarketingAutomationType;
  title: string;
  description: string;
  icon: typeof Gift;
}> = [
  { type: "thank_you", title: "Cảm ơn sau hoá đơn", description: "Gửi khi xuất hoá đơn.", icon: HeartHandshake },
  { type: "birthday", title: "Chúc mừng sinh nhật", description: "Gửi vào ngày sinh nhật khách.", icon: Gift },
  { type: "holiday", title: "Lễ tết", description: "Gửi vào các dịp lễ tết.", icon: CalendarHeart },
  { type: "remarketing", title: "Remarketing khách cũ", description: "Nhắc khách lâu chưa quay lại.", icon: Sparkles },
];

export default function MarketingAutomationSettingsPage({ canManage }: { canManage: boolean }) {
  const baseId = useId();
  const [settings, setSettings] = useState<MarketingSettings>();
  /** Bản đã lưu trên máy chủ, dùng để biết còn thay đổi nào chưa bấm Lưu. */
  const [savedSnapshot, setSavedSnapshot] = useState("");
  const [channels, setChannels] = useState<MarketingChannelStatus[]>([]);
  const [activeType, setActiveType] = useState<MarketingAutomationType>("thank_you");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string }>();

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await marketingApi.getSettings();
      setSettings(data.settings);
      setSavedSnapshot(JSON.stringify(data.settings));
      setChannels(data.channels);
    } catch (error: any) {
      setMessage({ tone: "error", text: error?.message || "Không tải được cài đặt." });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const patch = (type: MarketingAutomationType, values: Partial<MarketingAutomationConfig>) => {
    setSettings((current) => (current ? { ...current, [type]: { ...current[type], ...values } } : current));
  };

  const save = async () => {
    if (!settings) return;
    setSaving(true);
    setMessage(undefined);
    try {
      const saved = await marketingApi.updateSettings(settings.advanced ? settings : {
        sendTime: settings.sendTime,
        attachInvoicePdf: settings.attachInvoicePdf,
        birthday: { enabled: settings.birthday.enabled },
        thank_you: { enabled: settings.thank_you.enabled },
      });
      setSettings(saved);
      setSavedSnapshot(JSON.stringify(saved));
      setMessage({ tone: "ok", text: "Đã lưu cài đặt." });
    } catch (error: any) {
      setMessage({ tone: "error", text: error?.message || "Lưu thất bại." });
    } finally {
      setSaving(false);
    }
  };

  const dirty = Boolean(settings) && JSON.stringify(settings) !== savedSnapshot;
  const availableChannels = useMemo(() => channels.filter((item) => item.implemented && item.configured).length, [channels]);
  const implementedChannels = useMemo(() => channels.filter((item) => item.implemented), [channels]);
  const upcomingChannels = useMemo(() => channels.filter((item) => !item.implemented), [channels]);

  if (!loading && !settings && message?.tone === "error") {
    return <p role="alert" className="p-4 text-pretty text-sm text-error">{message.text}</p>;
  }
  if (loading || !settings) {
    return (
      <div className="flex items-center gap-2 p-6 text-sm text-on-surface-variant" role="status">
        <Loader2 className="size-4 animate-spin" aria-hidden="true" />
        Đang tải cài đặt…
      </div>
    );
  }

  const scenarios = settings.advanced ? AUTOMATIONS : AUTOMATIONS.filter(item => item.type === "thank_you" || item.type === "birthday");
  const activeAutomation = scenarios.find((item) => item.type === activeType) ?? AUTOMATIONS[0];
  const activeConfig = settings[activeAutomation.type];
  const ActiveIcon = activeAutomation.icon;

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-outline-variant bg-surface-container-lowest px-4 py-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <label className="flex items-center gap-2 text-sm font-medium text-on-surface">
            <span>Giờ gửi</span>
            <input
              type="time"
              value={settings.sendTime}
              disabled={!canManage}
              onChange={(event) => setSettings({ ...settings, sendTime: event.target.value })}
              className="h-9 rounded-md border border-outline-variant bg-surface-container-lowest px-2.5 text-sm font-normal tabular-nums text-on-surface focus:border-primary focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
            />
          </label>
          {!availableChannels && (
            <p className="text-xs text-amber-700">
              Cần cấu hình SMTP tại Cài đặt → Email.
            </p>
          )}
        </div>

        {canManage && (
          <div className="flex items-center gap-3">
            <span className={cn("text-xs font-medium", dirty ? "text-amber-700" : "text-on-surface-variant")}>
              {dirty ? "Có thay đổi chưa lưu" : "Đã lưu"}
            </span>
            <button
              type="button"
              onClick={save}
              disabled={saving || !dirty}
              className="flex h-9 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-medium text-on-primary transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-45"
            >
              {saving && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}
              Lưu cài đặt
            </button>
          </div>
        )}
      </header>

      {message && (
        <div
          role={message.tone === "error" ? "alert" : "status"}
          className={cn(
            "rounded-xl bg-surface-container-low px-4 py-2.5 text-pretty text-sm font-medium",
            message.tone === "ok" ? "text-on-surface" : "text-error",
          )}
        >
          {message.text}
        </div>
      )}

      <div className="grid items-start gap-4 lg:grid-cols-[280px_minmax(0,1fr)]">
        <nav aria-label="Danh sách kịch bản tự động" className="rounded-xl border border-outline-variant bg-surface-container-lowest p-2">
          <div role="tablist" aria-label="Kịch bản tự động" aria-orientation="vertical" className="space-y-1">
            {scenarios.map((automation, index) => {
              const Icon = automation.icon;
              const isSelected = automation.type === activeAutomation.type;
              const isEnabled = settings[automation.type].enabled;
              return (
                <button
                  key={automation.type}
                  id={`${baseId}-tab-${automation.type}`}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  aria-controls={`${baseId}-panel-${automation.type}`}
                  tabIndex={isSelected ? 0 : -1}
                  onClick={() => setActiveType(automation.type)}
                  onKeyDown={(event) => {
                    if (event.key === "ArrowDown" || event.key === "ArrowRight") {
                      event.preventDefault();
                      const next = scenarios[(index + 1) % scenarios.length];
                      setActiveType(next.type);
                      document.getElementById(`${baseId}-tab-${next.type}`)?.focus();
                    } else if (event.key === "ArrowUp" || event.key === "ArrowLeft") {
                      event.preventDefault();
                      const prev = scenarios[(index - 1 + scenarios.length) % scenarios.length];
                      setActiveType(prev.type);
                      document.getElementById(`${baseId}-tab-${prev.type}`)?.focus();
                    }
                  }}
                  className={cn(
                    "flex w-full items-start gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors focus-visible:border-primary focus-visible:outline-none",
                    isSelected
                      ? "border-primary/30 bg-primary/10 text-on-surface"
                      : "border-transparent text-on-surface hover:bg-surface",
                  )}
                >
                  <span
                    className={cn(
                      "mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg",
                      isSelected ? "bg-primary/15 text-primary" : "bg-surface text-on-surface-variant",
                    )}
                  >
                    <Icon className="size-4" aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-semibold">{automation.title}</span>
                      <span
                        className={cn(
                          "shrink-0 rounded-full px-2 py-0.5 text-xs font-medium",
                          isEnabled ? "bg-emerald-50 text-emerald-700" : "bg-surface text-on-surface-variant",
                        )}
                      >
                        {isEnabled ? "Đang bật" : "Tắt"}
                      </span>
                    </span>
                    <span className="mt-0.5 block truncate text-xs text-on-surface-variant">
                      {automation.description}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </nav>

        <section
          id={`${baseId}-panel-${activeAutomation.type}`}
          role="tabpanel"
          aria-labelledby={`${baseId}-tab-${activeAutomation.type}`}
          className="rounded-xl border border-outline-variant bg-surface-container-lowest p-5"
        >
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-outline-variant pb-4">
            <div className="flex items-start gap-3">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <ActiveIcon className="size-5" aria-hidden="true" />
              </span>
              <div>
                <h3 className="text-balance text-base font-semibold text-on-surface">{activeAutomation.title}</h3>
                <p className="text-pretty text-xs text-on-surface-variant">{activeAutomation.description}</p>
              </div>
            </div>
            <label className="flex shrink-0 cursor-pointer items-center gap-2 rounded-lg border border-outline-variant px-3 py-1.5 text-sm font-medium text-on-surface">
              <input
                type="checkbox"
                checked={activeConfig.enabled}
                disabled={!canManage}
                onChange={(event) => patch(activeAutomation.type, { enabled: event.target.checked })}
                className="size-4 accent-primary"
              />
              Bật tự động
            </label>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-on-surface-variant">Kênh gửi:</span>
            {implementedChannels.map((channel) => {
              const active = activeConfig.channels.includes(channel.channel);
              return (
                <button
                  key={channel.channel}
                  type="button"
                  disabled={!canManage || !settings.advanced}
                  aria-pressed={active}
                  title={channel.configured ? "Đã cấu hình" : "Chưa cấu hình"}
                  onClick={() => patch(activeAutomation.type, {
                    channels: active
                      ? activeConfig.channels.filter((item) => item !== channel.channel)
                      : ([...activeConfig.channels, channel.channel] as MarketingChannel[]),
                  })}
                  className={cn(
                    "rounded-full border px-3 py-1 text-xs font-medium transition-colors focus-visible:border-primary focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50",
                    active
                      ? "border-primary bg-primary/10 text-on-surface"
                      : "border-outline-variant text-on-surface-variant hover:bg-surface",
                  )}
                >
                  {channel.label}
                  {!channel.configured && " · chưa cấu hình"}
                </button>
              );
            })}
            {upcomingChannels.length > 0 && (
              <span className="text-xs text-on-surface-variant">
                Sắp ra mắt: {upcomingChannels.map((item) => item.label).join(", ")}
              </span>
            )}
          </div>

          {activeAutomation.type === "thank_you" && (
            <label className="mt-4 flex items-start gap-2.5 rounded-lg bg-surface px-3.5 py-3 text-sm font-medium text-on-surface">
              <input
                type="checkbox"
                checked={settings.attachInvoicePdf}
                disabled={!canManage}
                onChange={(event) => setSettings({ ...settings, attachInvoicePdf: event.target.checked })}
                className="mt-0.5 size-4 accent-primary"
              />
              <span>
                Gửi kèm hoá đơn PDF
                <span className="block text-xs font-normal text-on-surface-variant">
                  Chỉ áp dụng cho Email (khi đơn đã xuất hoá đơn).
                </span>
              </span>
            </label>
          )}

          {activeAutomation.type === "remarketing" && (
            <div className="mt-4 grid gap-3 rounded-lg bg-surface p-3.5 sm:grid-cols-2">
              <label className="flex flex-col gap-1 text-xs font-medium text-on-surface-variant">
                <span>Không mua sau (ngày)</span>
                <input
                  type="number"
                  min={7}
                  value={settings.remarketingInactiveDays}
                  disabled={!canManage}
                  onChange={(event) => setSettings({ ...settings, remarketingInactiveDays: Number(event.target.value) })}
                  className="h-9 rounded-md border border-outline-variant bg-surface-container-lowest px-3 text-sm font-normal tabular-nums text-on-surface focus:border-primary focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
                />
              </label>
              <label className="flex flex-col gap-1 text-xs font-medium text-on-surface-variant">
                <span>Chờ giữa 2 lần (ngày)</span>
                <input
                  type="number"
                  min={7}
                  value={settings.remarketingCooldownDays}
                  disabled={!canManage}
                  onChange={(event) => setSettings({ ...settings, remarketingCooldownDays: Number(event.target.value) })}
                  className="h-9 rounded-md border border-outline-variant bg-surface-container-lowest px-3 text-sm font-normal tabular-nums text-on-surface focus:border-primary focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
                />
              </label>
            </div>
          )}

          {settings.advanced && <div className="mt-4">
            <TemplateEditor
              automationType={activeAutomation.type}
              subject={activeConfig.subject}
              html={activeConfig.html}
              disabled={!canManage}
              onChange={(values) => patch(activeAutomation.type, values)}
            />
          </div>}
        </section>
      </div>
    </div>
  );
}
