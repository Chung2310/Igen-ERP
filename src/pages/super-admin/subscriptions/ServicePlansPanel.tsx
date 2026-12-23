import { periods as paymentLabel, type GrantPreset } from "./ErpPlanCatalog";
import { CompanyPlanGrant, tiers } from "./CompanyPlanGrant";
import type { CapacityUsage } from "../../../shared/erpLimits";
import type { StandardGrant } from "../../../shared/erpGrant";
import { ErpLimitsPanel, LimitFields, readLimits } from "../../../components/ErpLimitsPanel";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { includesAllPlanModules, MODULE_LABELS, MODULE_OPTIONS, normalizeModuleKeys, type ModuleKey } from "../../../config/modules";
import { superAdminTenantService, type Tenant } from "../../../services/superAdminTenantService";
import { servicePlanAdminService as api, type PublicErpPurchaseOrder, type ServicePlan, type ServicePlanInput, type ServiceSubscription } from "../../../services/servicePlanAdminService";

const empty = { code: "", name: "", description: "", priceVnd: "", durationDays: "30", modules: [] as string[], active: true, reason: "" };
const errorText = (cause: unknown) => cause instanceof Error ? cause.message : "Không thể thực hiện thao tác.";
const currency = (value: number) => new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND", maximumFractionDigits: 0 }).format(value);
const date = (value: string) => new Date(value).toLocaleDateString("vi-VN");
const orderStatusLabel: Record<PublicErpPurchaseOrder["status"], string> = {
  pending_payment: "Chờ thanh toán", paid_pending_activation: "Đã thanh toán · chờ kích hoạt",
  activated: "Đã kích hoạt", payment_failed: "Thanh toán lỗi hoặc đã hủy",
};
const setupEmailStatusLabel: Record<PublicErpPurchaseOrder["accountSetupEmailStatus"], string> = {
  not_required: "không cần gửi",
  pending: "đang gửi",
  sent: "đã gửi liên kết đặt mật khẩu",
  failed: "gửi email thất bại",
};

export default function ServicePlansPanel({ section, preset, onApplied }: {
  section: "grant" | "orders" | "custom";
  preset?: GrantPreset;
  onApplied: () => void;
}) {
  const [plans, setPlans] = useState<ServicePlan[]>([]);
  const [purchaseOrders, setPurchaseOrders] = useState<PublicErpPurchaseOrder[]>([]);
  const [tenants, setTenants] = useState<Tenant[]>([]);
  const [customError, setCustomError] = useState("");
  const [loadFailed, setLoadFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);
  const [editing, setEditing] = useState<ServicePlan | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(empty);
  const [company, setCompany] = useState("");
  const pendingGrant = useRef<{ company: string; grant: StandardGrant; revision: string } | null>(null);
  const [usage, setUsage] = useState<CapacityUsage>();
  const [current, setCurrent] = useState<ServiceSubscription | null>(null);
  const [currentLoading, setCurrentLoading] = useState(false);
  const [grantFeedback, setGrantFeedback] = useState(false);
  const [currentFailed, setCurrentFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [activatingOrder, setActivatingOrder] = useState<number | null>(null);
  const [activationCompany, setActivationCompany] = useState("");
  const [activationReason, setActivationReason] = useState("");


  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadFailed(false);
    setCustomError("");
    async function load() {
      if (section === "orders") {
        const orders = await api.purchaseOrders();
        if (active) setPurchaseOrders(orders);
      } else if (section === "custom") {
        const catalog = await api.plans();
        if (active) setPlans(catalog);
      } else {
        const companies = await superAdminTenantService.list();
        if (active) setTenants(companies);
      }
    }
    // A custom catalog outage must not block standard ERP assignment.
    if (section === "grant") void api.plans()
      .then(items => { if (active) setPlans(items); })
      .catch(() => { if (active) { setPlans([]); setCustomError("Chưa tải được gói tùy chỉnh. Bạn vẫn có thể cấp gói theo bảng giá ERP."); } });
    void load()
      .catch(cause => { if (active) { setLoadFailed(true); setError(errorText(cause)); } })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [revision, section]);
  useEffect(() => {
    if (!company) return;
    let active = true;
    setCurrentLoading(true);
    setCurrentFailed(false);
    void api.current(company).then(value => {
      if (!active) return;
      setCurrent(value);
      const pending = pendingGrant.current;
      if (pending?.company !== company) return;
      pendingGrant.current = null;
      const name = tiers[pending.grant.planCode];
      if (!pending.revision || value?.status !== "active" || value.contract?.revision !== pending.revision ||
          value.contract.pricing?.plan !== pending.grant.planCode || value.priceVnd !== pending.grant.expectedAmount) {
        setError("Chưa xác nhận được gói " + name + " cho " + company + ". Hãy kiểm tra gói hiện tại trước khi cấp lại.");
        return;
      }
      setNotice("Đã cấp gói " + name + " cho " + company + ".");
    })
      .catch(cause => { if (active) { setGrantFeedback(true); setCurrentFailed(true); setError(errorText(cause)); } })
      .finally(() => { if (active) setCurrentLoading(false); });
    return () => { active = false; };
  }, [company, revision]);

  function edit(plan: ServicePlan | null) {
    setEditing(plan); setShowForm(true);
    setForm(plan ? { code: plan.code, name: plan.name, description: plan.description, priceVnd: String(plan.priceVnd),
      durationDays: String(plan.durationDays), modules: normalizeModuleKeys(plan.modules), active: plan.active, reason: "" } : { ...empty, modules: [] });
    setError(""); setNotice("");
  }
  function toggleModule(moduleKeys: readonly ModuleKey[]) {
    setForm(value => ({ ...value, modules: moduleKeys.every(key => value.modules.includes(key))
      ? value.modules.filter(item => !moduleKeys.includes(item as ModuleKey))
      : [...new Set([...value.modules, ...moduleKeys])] }));
  }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setGrantFeedback(false);
    if (busy || form.modules.length === 0 || form.reason.trim().length < 3) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const input: ServicePlanInput = { ...form, limits: readLimits(new FormData(event.currentTarget)), code: form.code.trim().toUpperCase(), name: form.name.trim(),
        priceVnd: Number(form.priceVnd), durationDays: Number(form.durationDays), reason: form.reason.trim(), updatedAt: editing?.updatedAt };
      await api.save(input, editing?._id);
      setNotice(editing ? "Đã cập nhật gói dịch vụ." : "Đã tạo gói dịch vụ.");
      setEditing(null); setShowForm(false); setForm(empty); setRevision(value => value + 1);
    } catch (cause) { setError(errorText(cause)); }
    finally { setBusy(false); }
  }
  async function grant(reason: string, choice: StandardGrant | ServicePlan | null) {
    setGrantFeedback(true);
    const cancel = !choice;
    if (!company || busy || currentLoading || currentFailed || reason.trim().length < 3 || (cancel && !current)) return;
    setBusy(true); setError(""); setNotice("");
    try {
      if (cancel) await api.cancel(company, reason.trim(), current!.startsAt);
      else if ("planCode" in choice) {
        const receipt = await api.assignStandard(company, choice, reason, current);
        pendingGrant.current = { company, grant: choice, revision: receipt?.result?.contract?.revision };
      }
      else await api.assign(company, choice._id, reason, current?.startsAt ?? null, choice.updatedAt);
      onApplied();
      if (!pendingGrant.current) setNotice(cancel ? "Đã thu hồi gói dịch vụ." : "Đã cấp gói dịch vụ cho doanh nghiệp.");
      setCurrentLoading(true);
      setRevision(value => value + 1);
    } catch (cause) {
      setError(errorText(cause));
      if (/thay đổi|tải lại/i.test(errorText(cause))) setRevision(value => value + 1);
    } finally { setBusy(false); }
  }
  async function markPurchaseActivated(event: FormEvent<HTMLFormElement>, orderCode: number) {
    event.preventDefault();
    setGrantFeedback(false);
    if (busy || !activationCompany || activationReason.trim().length < 3) return;
    setBusy(true); setError(""); setNotice("");
    try {
      await api.markPurchaseActivated(orderCode, activationCompany, activationReason.trim());
      setNotice(`Đã ghi nhận kích hoạt đơn #${orderCode} cho ${activationCompany}.`);
      setActivatingOrder(null); setActivationCompany(""); setActivationReason("");
      setRevision(value => value + 1);
    } catch (cause) { setError(errorText(cause)); }
    finally { setBusy(false); }
  }
  if (loadFailed) return <div className="sa-ai-panel space-y-3 p-5">
    <p role="alert" className="sa-ai-feedback sa-ai-feedback-error">{error}</p>
    <button type="button" className="sa-ai-button sa-ai-button-secondary" onClick={() => {
      setError(""); setLoadFailed(false); setRevision(value => value + 1);
    }}>Thử lại</button>
  </div>;
  return <div className="space-y-5">
    {section === "custom" && <section className="sa-ai-panel space-y-4 p-5" aria-label="Danh mục gói dịch vụ">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div><h3 data-typography="section-title" className="text-balance text-lg font-semibold">Danh mục gói tùy chỉnh</h3><p className="sa-ai-muted mt-1 text-pretty">Mỗi gói quy định phân hệ, giá và thời hạn sử dụng.</p></div>
        <button type="button" className="sa-ai-button sa-ai-button-secondary" onClick={() => edit(null)}>Tạo gói dịch vụ</button>
      </div>
      {loading ? <p role="status">Đang tải danh mục…</p> : plans.length ?
        <ul className="space-y-2">{plans.map(plan => <li key={plan._id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-outline p-3">
          <div><strong>{plan.name}</strong><p className="sa-ai-muted">{plan.code} · {currency(plan.priceVnd)} / {plan.durationDays} ngày · {includesAllPlanModules(plan.modules) ? "Đầy đủ chức năng" : plan.modules.length + " phân hệ"} · {plan.active ? "Đang cấp" : "Ngừng cấp"}</p></div>
          <button type="button" className="sa-ai-button sa-ai-button-secondary" onClick={() => edit(plan)}>Sửa</button>
        </li>)}</ul> : <p className="sa-ai-muted">Chưa có gói tùy chỉnh. Bạn có thể cấp gói chuẩn tại mục Cấp gói doanh nghiệp.</p>}
      {showForm && <form onSubmit={save} className="space-y-3 rounded-lg border border-outline p-4" aria-label={editing ? "Chỉnh sửa gói dịch vụ" : "Tạo gói dịch vụ"}>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="sa-ai-label">Tên gói<input className="sa-ai-input" required maxLength={120} value={form.name} onChange={event => setForm({ ...form, name: event.target.value })} /></label>
          <label className="sa-ai-label">Mã gói<input className="sa-ai-input" required pattern="[A-Za-z0-9_-]+" maxLength={40} value={form.code} onChange={event => setForm({ ...form, code: event.target.value })} /></label>
          <label className="sa-ai-label">Giá (VND)<input className="sa-ai-input" type="number" min={0} max={1000000000} step={1} required value={form.priceVnd} onChange={event => setForm({ ...form, priceVnd: event.target.value })} /></label>
          <label className="sa-ai-label">Thời hạn (ngày)<input className="sa-ai-input" type="number" min={1} max={3660} step={1} required value={form.durationDays} onChange={event => setForm({ ...form, durationDays: event.target.value })} /></label>
        </div>
        <label className="sa-ai-label">Mô tả<textarea className="sa-ai-input" rows={2} maxLength={1000} value={form.description} onChange={event => setForm({ ...form, description: event.target.value })} /></label>
        <LimitFields key={editing?._id ?? "new"} limits={editing?.limits} />
        <fieldset><legend className="sa-ai-label">Phân hệ trong gói</legend>
          <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{MODULE_OPTIONS.map(option => <label key={option.key} className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={option.moduleKeys.every(key => form.modules.includes(key))} onChange={() => toggleModule(option.moduleKeys)} />{option.label}
          </label>)}</div>
          <p role="status" className="sa-ai-muted mt-1 text-pretty">
            {includesAllPlanModules(form.modules) ? "Đã chọn tất cả phân hệ. Gói có đầy đủ chức năng." :
              form.modules.length ? `Đã chọn ${form.modules.length}/${MODULE_OPTIONS.length} phân hệ.` : "Chọn ít nhất một phân hệ."}
          </p>
        </fieldset>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.active} onChange={event => setForm({ ...form, active: event.target.checked })} />Cho phép cấp mới</label>
        <label className="sa-ai-label">Lý do thay đổi<textarea className="sa-ai-input" rows={2} minLength={3} maxLength={500} required value={form.reason} onChange={event => setForm({ ...form, reason: event.target.value })} /></label>
        <div className="flex gap-2"><button className="sa-ai-button sa-ai-button-primary" disabled={busy || !form.modules.length || form.reason.trim().length < 3}>Lưu gói</button>
          <button type="button" className="sa-ai-button sa-ai-button-secondary" onClick={() => { setEditing(null); setShowForm(false); setForm(empty); }}>Đóng</button></div>
      </form>}
    </section>}
    {section === "grant" && <section className="sa-ai-panel space-y-4 p-5" aria-label="Cấp gói dịch vụ">
      <h3 data-typography="section-title" className="text-balance text-lg font-semibold">Cấp gói cho doanh nghiệp</h3>
      {customError && <p role="status" className="sa-ai-muted">{customError}</p>}
      {preset && !company && <p role="status" className="sa-ai-muted">Đang dùng cấu hình từ Bảng giá ERP · {tiers[preset.plan]} · {paymentLabel[preset.payment]} · {preset.scale.employees} nhân viên.</p>}
      {loading && <p role="status">Đang tải danh sách doanh nghiệp…</p>}
      {!loading && !error && !tenants.length && <p>Chưa có doanh nghiệp để cấp gói.</p>}
      <label className="sa-ai-label">Doanh nghiệp
        <select className="sa-ai-input" value={company} disabled={busy || loading || !tenants.length} onChange={event => { pendingGrant.current = null; setCompany(event.target.value); setCurrent(null); setCurrentLoading(!!event.target.value); setError(""); setNotice(""); }}>
          <option value="">Chọn doanh nghiệp</option>{tenants.map(tenant => <option key={tenant.code} value={tenant.code}>{tenant.name} · {tenant.code}</option>)}
        </select>
      </label>
      {company && <div className="space-y-3">
        <ErpLimitsPanel key={company + revision} company={company} onUsage={setUsage} />
        <div className="rounded-lg border border-outline p-3" aria-busy={currentLoading}>
          {currentLoading ? <p role="status">Đang tải gói hiện tại…</p> : currentFailed ? <p>Không tải được gói hiện tại.</p> : current ?
            current.status === "cancelled" ? <p>Không có gói đang hoạt động. Gói đã thu hồi · {current.planName}</p> :
            <p className="text-pretty"><strong>{current.planName}</strong> · {!current.contract?.pricing && includesAllPlanModules(current.modules)
              ? "Đầy đủ chức năng" : current.modules.length + " phân hệ"} · {current.status === "active" ? "Hiệu lực đến " + date(current.expiresAt) : "Đã hết hạn"}</p> :
            <p className="sa-ai-muted">Doanh nghiệp chưa có gói dịch vụ.</p>}
        </div>
        {!currentLoading && !currentFailed && <CompanyPlanGrant key={company + ":" + revision}
          companyName={(tenants.find(t => t.code === company)?.name ?? "Doanh nghiệp") + " (" + company + ")"}
          usage={usage} preset={preset} plans={plans} current={current} busy={busy} onGrant={grant} />}
        {grantFeedback && error && <p role="alert" className="sa-ai-feedback sa-ai-feedback-error">{error}</p>}
        {grantFeedback && notice && <p role="status" className="sa-ai-feedback sa-ai-feedback-success">{notice}</p>}
        {currentFailed && <button type="button" className="sa-ai-button sa-ai-button-secondary" onClick={() => { setError(""); setRevision(n => n + 1); }}>Thử lại</button>}
      </div>}
    </section>}
    {section === "orders" && <section className="sa-ai-panel space-y-4 p-5" aria-labelledby="public-erp-purchases-title">
      <div>
        <h3 id="public-erp-purchases-title" className="text-balance text-lg font-semibold">Đơn mua gói từ bảng giá</h3>
        <p className="sa-ai-muted mt-1 text-pretty">Đơn thanh toán thành công sẽ tự tạo doanh nghiệp, tài khoản admin và cấp phân hệ theo gói. Đơn chưa thể tạo tự động sẽ hiện tại đây để quản trị viên xử lý.</p>
      </div>
      {loading ? <p role="status">Đang tải đơn mua gói…</p> : purchaseOrders.length ?
        <ol className="space-y-3">
          {purchaseOrders.map(order => <li key={order.orderCode} className="rounded-lg border border-outline p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h4 className="font-semibold">{order.customer.companyName} · {order.planName}</h4>
                <p className="sa-ai-muted mt-1 text-sm">#{order.orderCode} · {order.customer.contactName} · {order.customer.phone} · {order.customer.email} · {new Date(order.paidAt || order.createdAt).toLocaleString("vi-VN")}</p>
                <p className="sa-ai-muted mt-1 text-sm">{paymentLabel[order.payment]} · {order.months} tháng · {order.scale.employees} nhân viên · {order.scale.operators} vận hành · {order.scale.sales} sales · {order.scale.branches} chi nhánh</p>
                <p className="sa-ai-muted mt-1 text-sm">Gói ngành: {order.industryPackage.name} ({currency(order.industryPackage.monthlyPrice)}/tháng, {currency(order.industryPackage.totalPrice)} cả kỳ) · Giảm {Math.round(order.discountRate * 100)}% · Tiết kiệm {currency(order.discountVnd)} · Tổng {currency(order.amountVnd)} trước VAT</p>
                <p className="sa-ai-muted mt-1 text-sm">Phân hệ sẽ bật: {normalizeModuleKeys(order.entitledModules || []).map(key => MODULE_LABELS[key] || key).join(", ")}</p>
                {order.customer.taxCode && <p className="sa-ai-muted mt-1 text-sm">Mã số thuế: {order.customer.taxCode}</p>}
                {order.change && <p className="text-sm">{order.change.kind === "expand" ? "Nâng cấp trong kỳ" : order.change.kind === "next" ? "Đổi gói kỳ tiếp theo" : "Gia hạn"} · {order.change.companyCode}</p>}
                {order.provisioningIssue && <p className="mt-1 text-sm text-error">{order.provisioningIssue}</p>}
                {order.status === "activated" && <p className="sa-ai-muted mt-1 text-sm">Doanh nghiệp đã gán: {order.activatedCompanyCode}{order.activationReason ? ` · ${order.activationReason}` : ""}</p>}
                {!order.change && order.status === "activated" && <p className="sa-ai-muted mt-1 text-sm">Email đặt mật khẩu: {setupEmailStatusLabel[order.accountSetupEmailStatus]}</p>}
              </div>
              <span className="rounded-full border border-outline px-3 py-1 text-xs font-medium">{orderStatusLabel[order.status]}</span>
            </div>
            {!order.change && order.status === "paid_pending_activation" && <div className="mt-3">
              {activatingOrder === order.orderCode ? <form className="grid gap-3 rounded-lg bg-surface p-4 sm:grid-cols-2" onSubmit={event => void markPurchaseActivated(event, order.orderCode)} aria-label={`Ghi nhận kích hoạt đơn ${order.orderCode}`}>
                <label className="sa-ai-label">Doanh nghiệp đã kích hoạt
                  <select className="sa-ai-input" required value={activationCompany} onChange={event => setActivationCompany(event.target.value)}>
                    <option value="">Chọn doanh nghiệp</option>{tenants.map(tenant => <option key={tenant.code} value={tenant.code}>{tenant.name} · {tenant.code}</option>)}
                  </select>
                </label>
                <label className="sa-ai-label">Ghi chú xử lý<textarea className="sa-ai-input" rows={2} minLength={3} maxLength={500} required value={activationReason} onChange={event => setActivationReason(event.target.value)} /></label>
                <div className="flex flex-wrap gap-2 sm:col-span-2">
                  <button className="sa-ai-button sa-ai-button-primary" disabled={busy || !activationCompany || activationReason.trim().length < 3}>Xác nhận, cấp gói và kích hoạt</button>
                  <button type="button" className="sa-ai-button sa-ai-button-secondary" onClick={() => { setActivatingOrder(null); setActivationCompany(""); setActivationReason(""); }}>Đóng</button>
                </div>
              </form> : <button type="button" className="sa-ai-button sa-ai-button-secondary" onClick={() => { setActivatingOrder(order.orderCode); setActivationCompany(""); setActivationReason(""); }}>Ghi nhận đã kích hoạt</button>}
            </div>}
          </li>)}
        </ol> : <p className="sa-ai-muted">Chưa có đơn mua gói trên trang công khai.</p>}
    </section>}
    {(!company || !grantFeedback) && error && <p role="alert" className="sa-ai-feedback sa-ai-feedback-error">{error}</p>}
    {(!company || !grantFeedback) && notice && <p role="status" className="sa-ai-feedback sa-ai-feedback-success">{notice}</p>}
  </div>;
}
