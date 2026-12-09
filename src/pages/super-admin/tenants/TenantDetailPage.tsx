import React from "react";
import { superAdminTenantService, type Tenant, type TenantSummary, type TenantUser } from "../../../services/superAdminTenantService";
import { ErpModal } from "../../../components/common/ErpModal";
import { BUSINESS_TYPE_LABELS } from "../../../config/businessTypes";
import { MODULE_OPTIONS, normalizeModuleKeys, type ModuleKey } from "../../../config/modules";
import { TenantIntegrationsTab } from "./TenantIntegrationsTab";
import { TenantPageChatSimulation } from "./TenantPageChatSimulation";

function ModulesEditor({ code, current, onSaved }: { code: string; current: string[]; onSaved: () => void }) {
  const normalizeModules = React.useCallback((modules: string[]) => normalizeModuleKeys(modules), []);
  const [selected, setSelected] = React.useState<ModuleKey[]>(() => normalizeModules(current));
  const [reason, setReason] = React.useState("");
  const [error, setError] = React.useState("");
  const [saving, setSaving] = React.useState(false);

  React.useEffect(() => {
    setSelected(normalizeModules(current));
  }, [current, normalizeModules]);

  const toggle = (moduleKeys: readonly ModuleKey[]) => {
    setSelected((prev) => moduleKeys.every((key) => prev.includes(key))
      ? prev.filter((key) => !moduleKeys.includes(key))
      : [...new Set([...prev, ...moduleKeys])]);
  };

  const save = async () => {
    setError(""); setSaving(true);
    try {
      await superAdminTenantService.updateModules(code, { enabledModules: selected, reason });
      setReason("");
      onSaved();
    } catch (e: any) {
      setError(`${e.message}${e.correlationId ? ` (${e.correlationId})` : ""}`);
    } finally { setSaving(false); }
  };

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {MODULE_OPTIONS.map((option) => (
          <label
            key={option.key}
            className={`flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border px-3 py-3 text-sm ${option.moduleKeys.every((key) => selected.includes(key)) ? "border-primary/40 bg-primary/10 text-on-surface" : "border-outline-variant bg-surface-container-lowest text-on-surface-variant"}`}
          >
            <input type="checkbox" className="size-4 shrink-0 accent-primary" checked={option.moduleKeys.every((key) => selected.includes(key))} onChange={() => toggle(option.moduleKeys)} />
            {option.label}
          </label>
        ))}
      </div>
      {selected.length === 0 && <p role="status" className="text-pretty text-sm text-on-surface/70">Chọn ít nhất một phân hệ.</p>}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <label className="min-w-0 flex-1 space-y-1 text-xs font-medium text-on-surface-variant">
          <span>Lý do thay đổi</span>
          <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Nhập lý do" className="w-full rounded-lg border border-outline-variant bg-surface-container-lowest px-3 py-2.5 text-sm text-on-surface outline-none focus:border-primary" />
        </label>
        <button type="button" disabled={!reason.trim() || selected.length === 0 || saving} onClick={save} className="min-h-10 shrink-0 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-on-primary disabled:opacity-40">
          {saving ? "Đang lưu..." : "Lưu phân hệ"}
        </button>
      </div>
      {error && <p role="alert" className="text-pretty rounded-lg border border-error/30 bg-error-container p-2 text-xs text-on-error-container">{error}</p>}
    </div>
  );
}

function StatusToggle({ code, current, onSaved }: { code: string; current?: string; onSaved: () => void }) {
  const [reason, setReason] = React.useState("");
  const [error, setError] = React.useState("");
  const [saving, setSaving] = React.useState(false);

  const setStatus = async (lifecycleStatus: "active" | "suspended") => {
    setError(""); setSaving(true);
    try {
      await superAdminTenantService.transition(code, { lifecycleStatus, reason });
      setReason("");
      onSaved();
    } catch (e: any) {
      setError(`${e.message}${e.correlationId ? ` (${e.correlationId})` : ""}`);
    } finally { setSaving(false); }
  };

  const isActive = current === "active";

  return (
    <div className="space-y-3">
      <label className="block space-y-1 text-xs font-medium text-on-surface-variant">
        <span>Lý do thay đổi trạng thái</span>
        <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Nhập lý do" className="w-full rounded-lg border border-outline-variant bg-surface-container-lowest px-3 py-2.5 text-sm text-on-surface outline-none focus:border-primary" />
      </label>
      {error && <p role="alert" className="text-pretty rounded-lg border border-error/30 bg-error-container p-2 text-xs text-on-error-container">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={isActive || !reason.trim() || saving} onClick={() => setStatus("active")} className="min-h-10 rounded-lg bg-change-up px-4 py-2 text-sm font-semibold text-on-primary disabled:opacity-40">
          Kích hoạt
        </button>
        <button type="button" disabled={!isActive || !reason.trim() || saving} onClick={() => setStatus("suspended")} className="min-h-10 rounded-lg bg-error px-4 py-2 text-sm font-semibold text-on-error disabled:opacity-40">
          Vô hiệu hoá
        </button>
      </div>
    </div>
  );
}

const tenantTabs = [
  { id: "information", label: "Thông tin" },
  { id: "modules", label: "Phân hệ" },
  { id: "accounts", label: "Tài khoản" },
  { id: "integrations", label: "Tích hợp" },
  { id: "page_chat", label: "Mô phỏng chat Page" },
] as const;

type TenantTab = (typeof tenantTabs)[number]["id"];

function getLifecycleLabel(status?: string) {
  if (status === "active") return "Đang hoạt động";
  if (status === "suspended") return "Tạm ngưng";
  return status || "—";
}

export function TenantDetailPage({ code, onBack }: { code: string; onBack?: () => void }) {
  const [tenant, setTenant] = React.useState<Tenant>();
  const [summary, setSummary] = React.useState<TenantSummary>();
  const [users, setUsers] = React.useState<TenantUser[]>([]);
  const [error, setError] = React.useState("");
  const [loading, setLoading] = React.useState(true);
  const [activeTab, setActiveTab] = React.useState<TenantTab>("information");
  const tabIdPrefix = React.useId();
  const requestVersion = React.useRef(0);

  const load = React.useCallback(async () => {
    const version = ++requestVersion.current;
    setLoading(true);
    setError("");
    try {
      const [details, accountList] = await Promise.all([
        superAdminTenantService.detail(code),
        superAdminTenantService.listUsers(code),
      ]);
      if (version !== requestVersion.current) return;
      setTenant(details.tenant);
      setSummary(details.summary);
      setUsers(accountList);
    } catch (cause: any) {
      if (version === requestVersion.current) {
        setError(cause.message + (cause.correlationId ? " (" + cause.correlationId + ")" : ""));
      }
    } finally {
      if (version === requestVersion.current) setLoading(false);
    }
  }, [code]);

  React.useEffect(() => {
    setTenant(undefined);
    setSummary(undefined);
    setUsers([]);
    setActiveTab("information");
    void load();
    return () => { requestVersion.current += 1; };
  }, [load]);

  const handleTabKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const currentIndex = tenantTabs.findIndex((tab) => tab.id === activeTab);
    const nextIndex = event.key === "Home"
      ? 0
      : event.key === "End"
        ? tenantTabs.length - 1
        : (currentIndex + (event.key === "ArrowRight" ? 1 : tenantTabs.length - 1)) % tenantTabs.length;
    const nextTab = tenantTabs[nextIndex];
    setActiveTab(nextTab.id);
    document.getElementById(tabIdPrefix + "-" + nextTab.id + "-tab")?.focus();
  };

  return (
    <ErpModal
      native
      title="Chi tiết doanh nghiệp"
      onClose={() => onBack?.()}
      maxWidth="max-w-5xl"
    >
      {tenant && (
        <div className="flex flex-col gap-3 rounded-xl border border-outline-variant bg-surface-container-low p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p className="text-xs font-medium text-on-surface-variant">Doanh nghiệp</p>
            <p className="mt-1 break-words text-base font-semibold text-on-surface">{tenant.name || tenant.code}</p>
            <p className="mt-1 break-all font-mono text-xs text-pretty text-on-surface-variant">
              Mã: {tenant.code}{tenant.ownerEmail ? " · " + tenant.ownerEmail : ""}
            </p>
          </div>
          <span className={"inline-flex min-h-8 shrink-0 items-center self-start rounded-full px-3 py-1 text-xs font-semibold sm:self-center " + (tenant.lifecycleStatus === "active" ? "bg-surface-container-lowest text-change-up" : tenant.lifecycleStatus === "suspended" ? "bg-error-container text-on-error-container" : "bg-surface-container text-on-surface-variant")}>
            {getLifecycleLabel(tenant.lifecycleStatus)}
          </span>
        </div>
      )}

      <div className="grid grid-cols-2 gap-1 rounded-xl border border-outline-variant bg-surface-container-low p-1 sm:grid-cols-3 xl:grid-cols-5" role="tablist" aria-label="Chi tiết doanh nghiệp">
        {tenantTabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            id={tabIdPrefix + "-" + tab.id + "-tab"}
            aria-controls={tabIdPrefix + "-" + tab.id + "-panel"}
            aria-selected={activeTab === tab.id}
            tabIndex={activeTab === tab.id ? 0 : -1}
            onClick={() => setActiveTab(tab.id)}
            onKeyDown={handleTabKeyDown}
            className={"min-h-10 rounded-lg border px-2 py-2 text-center text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary sm:px-3 " + (activeTab === tab.id ? "border-primary/20 bg-surface-container-lowest text-primary shadow-xs" : "border-transparent text-on-surface-variant hover:bg-surface-container hover:text-on-surface")}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {tenantTabs.map((tab) => (
        <div
          key={tab.id}
          id={tabIdPrefix + "-" + tab.id + "-panel"}
          role="tabpanel"
          aria-labelledby={tabIdPrefix + "-" + tab.id + "-tab"}
          tabIndex={0}
          hidden={activeTab !== tab.id}
          className="space-y-4 focus-visible:outline-2 focus-visible:outline-primary"
        >
          {activeTab === tab.id && (error ? (
            <p role="alert" className="text-pretty break-words rounded-xl border border-error/30 bg-error-container p-3 text-sm text-on-error-container">{error}</p>
          ) : loading || !tenant ? (
            <p role="status" aria-live="polite" className="text-pretty py-10 text-center text-sm text-on-surface-variant">Đang tải thông tin doanh nghiệp…</p>
          ) : <>
          {activeTab === "information" && (
            <div className="grid gap-4 lg:grid-cols-2">
              <section aria-labelledby={tabIdPrefix + "-tenant-info-heading"} className="rounded-xl border border-outline-variant bg-surface-container-low p-4 sm:p-5">
                <h3 id={tabIdPrefix + "-tenant-info-heading"} className="text-balance text-sm font-semibold text-on-surface">Thông tin doanh nghiệp</h3>
                <dl className="mt-4 grid gap-x-5 gap-y-4 sm:grid-cols-2">
                  <div className="min-w-0"><dt className="text-xs text-on-surface-variant">Mã doanh nghiệp</dt><dd className="mt-1 break-all font-mono text-sm text-on-surface">{tenant.code}</dd></div>
                  <div className="min-w-0"><dt className="text-xs text-on-surface-variant">Email chủ sở hữu</dt><dd className="mt-1 break-all text-sm text-on-surface">{tenant.ownerEmail || "—"}</dd></div>
                  <div className="min-w-0"><dt className="text-xs text-on-surface-variant">Loại hình</dt><dd className="mt-1 text-sm text-on-surface">{tenant.businessType ? BUSINESS_TYPE_LABELS[tenant.businessType] : "—"}</dd></div>
                </dl>
              </section>

              <section aria-labelledby={tabIdPrefix + "-tenant-summary-heading"} className="rounded-xl border border-outline-variant bg-surface-container-low p-4 sm:p-5">
                <h3 id={tabIdPrefix + "-tenant-summary-heading"} className="text-balance text-sm font-semibold text-on-surface">Tổng quan</h3>
                {summary ? (
                  <dl className="mt-4 grid grid-cols-2 gap-3">
                    <div className="rounded-lg bg-surface-container-lowest p-3"><dt className="text-xs text-on-surface-variant">Tổng tài khoản</dt><dd className="mt-1 text-2xl font-semibold tabular-nums text-on-surface">{summary.userCount}</dd></div>
                    <div className="rounded-lg bg-surface-container-lowest p-3"><dt className="text-xs text-on-surface-variant">Phân hệ đang bật</dt><dd className="mt-1 text-2xl font-semibold tabular-nums text-on-surface">{summary.enabledModulesCount}</dd></div>
                    <div className="col-span-2"><dt className="text-xs text-on-surface-variant">Tài khoản theo vai trò</dt><dd className="mt-1 break-words text-sm text-on-surface">{Object.entries(summary.usersByRole).map(([role, count]) => role + ": " + count).join(", ") || "—"}</dd></div>
                  </dl>
                ) : <p className="mt-2 text-pretty text-sm text-on-surface-variant">Chưa có số liệu tổng quan.</p>}
              </section>

              <section aria-labelledby={tabIdPrefix + "-tenant-status-heading"} className="rounded-xl border border-outline-variant bg-surface-container-low p-4 lg:col-span-2 sm:p-5">
                <h3 id={tabIdPrefix + "-tenant-status-heading"} className="text-balance text-sm font-semibold text-on-surface">Trạng thái hoạt động</h3>
                <div className="mt-3"><StatusToggle code={code} current={tenant.lifecycleStatus} onSaved={load} /></div>
              </section>
            </div>
          )}

          {activeTab === "modules" && (
            <section aria-labelledby={tabIdPrefix + "-tenant-modules-heading"} className="rounded-xl border border-outline-variant bg-surface-container-low p-4 sm:p-5">
              <h3 id={tabIdPrefix + "-tenant-modules-heading"} className="text-balance text-sm font-semibold text-on-surface">Phân hệ được kích hoạt</h3>
              <div className="mt-4"><ModulesEditor code={code} current={tenant.enabledModules || []} onSaved={load} /></div>
            </section>
          )}

          {activeTab === "accounts" && (
            <section aria-labelledby={tabIdPrefix + "-tenant-accounts-heading"} className="rounded-xl border border-outline-variant bg-surface-container-low p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h3 id={tabIdPrefix + "-tenant-accounts-heading"} className="text-balance text-sm font-semibold text-on-surface">Tài khoản doanh nghiệp</h3>
                <span className="rounded-full border border-outline-variant bg-surface-container-lowest px-2.5 py-1 text-xs font-medium tabular-nums text-on-surface-variant">{users.length} tài khoản</span>
              </div>
              <div className="mt-4 overflow-x-auto">
                <table className="w-full min-w-max text-left text-sm">
                  <thead className="border-b border-outline-variant text-xs text-on-surface-variant"><tr><th scope="col" className="pb-2 pr-4 font-semibold">Tên</th><th scope="col" className="pb-2 pr-4 font-semibold">Email</th><th scope="col" className="pb-2 pr-4 font-semibold">Vai trò</th><th scope="col" className="pb-2 pr-4 font-semibold">Trạng thái</th><th scope="col" className="pb-2 pr-4 font-semibold">Tài khoản</th></tr></thead>
                  <tbody className="divide-y divide-outline-variant">
                    {users.map((user) => (
                      <tr key={user._id}>
                        <td className="py-2.5 pr-4 text-on-surface">{user.displayName}</td>
                        <td className="break-all py-2.5 pr-4 text-on-surface">{user.email}</td>
                        <td className="py-2.5 pr-4 text-on-surface">{user.role}</td>
                        <td className="py-2.5 pr-4 text-on-surface">{user.status}</td>
                        <td className="py-2.5 pr-4">
                          {user.disabledAt
                            ? <span className="inline-flex rounded-full bg-error-container px-2.5 py-1 text-xs font-medium text-on-error-container">Đã vô hiệu hoá</span>
                            : <span className="inline-flex rounded-full bg-surface-container-lowest px-2.5 py-1 text-xs font-medium text-change-up">Đang hoạt động</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {users.length === 0 && <p className="text-pretty py-6 text-center text-sm text-on-surface-variant">Chưa có tài khoản nào.</p>}
              </div>
            </section>
          )}

          {activeTab === "integrations" && <TenantIntegrationsTab code={code} />}
          {activeTab === "page_chat" && <TenantPageChatSimulation code={code} />}
          </>)}
        </div>
      ))}
    </ErpModal>
  );
}
