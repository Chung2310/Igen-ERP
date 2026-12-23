import { periods, type GrantPreset } from "./ErpPlanCatalog";
import { useState } from "react";
import { ConfirmDialog } from "../../../components/common/ConfirmDialog";
import { includesAllPlanModules, MODULE_LABELS, normalizeModuleKeys } from "../../../config/modules";
import { grantModules, type StandardGrant } from "../../../shared/erpGrant";
import { benefits, exceededCapacity, type CapacityUsage, industryModules, monthAt } from "../../../shared/erpLimits";
import { industryPackages, microScale, quoteErp, scaleFields, type IndustryPackage, type Payment, type PlanCode, type Scale } from "../../../shared/erpPricing";
import type { ServicePlan, ServiceSubscription } from "../../../services/servicePlanAdminService";

const money = (n: number) => n.toLocaleString("vi-VN", { maximumFractionDigits: 0 }) + " đ";
export const tiers: Record<PlanCode, string> = { basic: "Cơ bản", advanced: "Nâng cao", complete: "Toàn diện" };
type Props = {
  usage?: CapacityUsage;
  preset?: GrantPreset;
  companyName: string;
  current: ServiceSubscription | null;
  plans: ServicePlan[];
  busy: boolean;
  onGrant: (reason: string, choice: StandardGrant | ServicePlan | null) => Promise<void>;
};

export function CompanyPlanGrant({ usage, preset, companyName, current, plans, busy, onGrant }: Props) {
  const previous = current?.status === "active" ? current.contract?.pricing : undefined;
  const [mode, setMode] = useState<"standard" | "custom">("standard");
  const [plan, setPlan] = useState<PlanCode | "">(preset?.plan ?? "");
  const [payment, setPayment] = useState<Payment>(preset?.payment ?? previous?.payment ?? "year");
  const [extra, setExtra] = useState<IndustryPackage>(preset?.extra ?? previous?.industry ?? "none");
  const [included, setIncluded] = useState<string[]>([]);
  const [scale, setScale] = useState<Scale>(() => {
    if (preset) return preset.scale;
    const s = previous?.seats ?? microScale;
    return { employees: String(s.employees), operators: String(s.operators), sales: String(s.sales), branches: String(s.branches) };
  });
  const [customId, setCustomId] = useState("");
  const [reason, setReason] = useState("");
  const [confirm, setConfirm] = useState<"grant" | "cancel" | null>(null);
  const custom = plans.find(p => p._id === customId && p.active);
  const standard = mode === "standard";
  const { quotes, errors } = quoteErp(scale, payment, extra);
  const quote = quotes.find(q => q.code === plan);
  const count = !plan ? 0 : plan === "advanced" ? 2 : 1;
  const complete = plan === "complete";
  const options = complete
    ? industryPackages.filter(p => p.code !== "none" && p.code !== extra).map(p => ({ key: p.code, label: p.name }))
    : Object.entries(industryModules).filter(([key]) => key !== extra).flatMap(([, list]) => [...list])
      .map(key => ({ key, label: MODULE_LABELS[key] }));
  const valid = included.length === count && new Set(included).size === count &&
    included.every(key => options.some(o => o.key === key));
  const modules = standard ? plan && valid ? [...grantModules(plan, extra, included)] : [] : custom?.modules ?? [];
  const choice = standard ? plan && quote && valid ? {
    planCode: plan, payment, industryPackage: extra, included, expectedAmount: quote.due,
    scale: { employees: Number(scale.employees), operators: Number(scale.operators), sales: Number(scale.sales), branches: Number(scale.branches) },
  } : undefined : custom;
  const summary = standard && quote ? quote.name + " · " + periods[payment] + " · " + money(quote.due)
    + " · " + (complete ? "Ngành" : "Module") + " đi kèm " + included.map(key => options.find(option => option.key === key)?.label).join(", ")
    : custom ? custom.name + " · " + custom.durationDays + " ngày · " + money(custom.priceVnd) : "";
  const over = usage && choice && "planCode" in choice && quote
    ? exceededCapacity(usage, benefits(choice.scale, quote), choice.planCode)
    : usage && !standard && custom?.limits ? exceededCapacity(usage, custom.limits) : [];
  const warning = over.length ? "Vượt hạn mức mới · " + over.join(" · ") + ". Giữ dữ liệu cũ và chặn tăng thêm khi vượt mức." : "";
  const cancelling = confirm === "cancel";
  const locked = busy || reason.trim().length < 3;
  if (current?.next) return <p role="status">Doanh nghiệp đã trả trước kỳ tiếp theo. Cần đối soát trước khi thay gói.</p>;

  return <div className="space-y-4">
    <fieldset className="space-y-3" disabled={busy}>
      <legend className="text-sm font-semibold">Hình thức cấp gói</legend>
      <div className="flex flex-wrap gap-4 text-sm">
        {(["standard", "custom"] as const).map(value => <label key={value} className="flex cursor-pointer items-center gap-2">
          <input type="radio" name="grant-mode" checked={mode === value} onChange={() => setMode(value)} />
          {value === "standard" ? "Theo Bảng giá" : "Gói tùy chỉnh"}
        </label>)}
      </div>
      {standard ? <>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="sa-ai-label">Gói cần cấp
            <select required className="sa-ai-input" value={plan} onChange={e => { setPlan(e.target.value as PlanCode); setIncluded([]); }}>
              <option value="" disabled>Chọn gói cần cấp</option>
              {Object.entries(tiers).map(([code, label]) => <option key={code} value={code}>{label}</option>)}
            </select>
          </label>
          <label className="sa-ai-label">Kỳ thanh toán
            <select className="sa-ai-input" value={payment} onChange={e => setPayment(e.target.value as Payment)}>
              {Object.entries(periods).map(([code, label]) => <option key={code} value={code}>{label}</option>)}
            </select>
          </label>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {scaleFields.map(f => <div key={f.key}>
            <label className="sa-ai-label">{f.label}
              <input className="sa-ai-input tabular-nums" type="number" required min={f.min} max={f.max} step={1}
                value={scale[f.key]} aria-invalid={!!errors[f.key]} aria-describedby={errors[f.key] ? "grant-" + f.key : undefined}
                onChange={e => setScale({ ...scale, [f.key]: e.target.value })} />
            </label>
            {errors[f.key] && <p id={"grant-" + f.key} role="alert" className="text-sm text-error">{errors[f.key]}</p>}
          </div>)}
        </div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: count }, (_, index) => <label key={index} className="sa-ai-label">
            {complete ? "Ngành đi kèm" : "Module tự chọn " + (index + 1)}
            <select required className="sa-ai-input" value={included[index] ?? ""} onChange={e =>
              setIncluded(Array.from({ length: count }, (_, i) => i === index ? e.target.value : included[i] || ""))}>
              <option value="">Chọn {complete ? "ngành" : "module"}</option>
              {options.map(o => <option key={o.key} value={o.key} disabled={included.some((v, i) => i !== index && v === o.key)}>{o.label}</option>)}
            </select>
          </label>)}
          <label className="sa-ai-label">Gói ngành mua thêm
            <select className="sa-ai-input" value={extra} onChange={e => {
              const value = e.target.value as IndustryPackage;
              setExtra(value);
              const keys: readonly string[] = industryModules[value];
              setIncluded(included.map(key => (complete ? key === value : keys.includes(key)) ? "" : key));
            }}>
              {industryPackages.map(p => <option key={p.code} value={p.code}>{p.name}{p.monthlyPrice ? " · " + money(p.monthlyPrice) + "/tháng" : ""}</option>)}
            </select>
          </label>
        </div>
        {plan && !valid && <p className="sa-ai-muted text-sm">Chọn {complete ? "một ngành đi kèm" : count + " module đi kèm"} khác gói ngành mua thêm.</p>}
        {quote && <div className="space-y-2 rounded-lg border border-outline-variant p-4 text-sm tabular-nums" aria-live="polite">
          <div className="flex flex-wrap justify-between gap-2">
            <strong>{quote.name} · Tổng giá trị trước VAT</strong><strong className="text-lg">{money(quote.due)}</strong>
          </div>
          <p>{money(quote.listMonthly)} × {quote.months} tháng
            {payment === "month" ? " · Phụ phí 20% (" + money(quote.baseDue - quote.listMonthly) + ")" :
              quote.discountRate > 0 ? " · Giảm " + Math.round(quote.discountRate * 100) + "% (" + money(quote.discountAmount) + ")" : ""}
            {quote.industryPackageDue > 0 && " · " + quote.industryPackageName + " " + money(quote.industryPackageDue)}</p>
          <p>Bình quân {money(quote.monthly)}/tháng · Dự kiến hết hạn {monthAt(new Date(), quote.months).toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}</p>
          <p>{quote.storage} GB lưu trữ · {quote.chatCredits} credit chat và {quote.creativeCredits} credit sáng tạo mỗi tháng</p>
        </div>}
      </> : <label className="sa-ai-label">Gói tùy chỉnh cần cấp
        <select className="sa-ai-input" value={customId} onChange={e => setCustomId(e.target.value)}>
          <option value="">{plans.some(p => p.active) ? "Chọn gói dịch vụ" : "Chưa có gói tùy chỉnh đang mở"}</option>
          {plans.filter(p => p.active).map(p => <option key={p._id} value={p._id}>{p.name} · {money(p.priceVnd)} · {p.durationDays} ngày</option>)}
        </select>
      </label>}
      {warning && <p role="alert" className="text-error">{warning}</p>}
      {modules.length > 0 && <p className="sa-ai-muted text-pretty text-sm">
        {!standard && includesAllPlanModules(modules) ? "Gói có đầy đủ chức năng." :
          `Phân hệ sẽ bật gồm ${normalizeModuleKeys(modules).map(key => MODULE_LABELS[key]).join(", ")}.`}
      </p>}
      <label className="sa-ai-label">Lý do cấp hoặc thu hồi (ít nhất 3 ký tự)
        <textarea className="sa-ai-input" required rows={2} minLength={3} maxLength={500} value={reason} onChange={e => setReason(e.target.value)} />
      </label>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="sa-ai-button sa-ai-button-primary" disabled={locked || !choice} onClick={() => setConfirm("grant")}>Cấp gói dịch vụ</button>
        {current?.status === "active" && <button type="button" className="sa-ai-button sa-ai-button-danger" disabled={locked} onClick={() => setConfirm("cancel")}>Thu hồi gói hiện tại</button>}
      </div>
    </fieldset>
    <ConfirmDialog native appearance="erp" tone={cancelling ? "danger" : "warning"} isOpen={!!confirm} isSubmitting={busy}
      title={cancelling ? "Thu hồi gói hiện tại?" : "Xác nhận cấp gói"}
      description={cancelling ? companyName + " sẽ mất quyền sử dụng gói " + current?.planName + "." :
        companyName + " · " + summary + ". " + (warning ? warning + " " : "") + "Gói có hiệu lực ngay" + (current?.status === "active" ? " và thay thế gói đang dùng" : "") + ". Hệ thống không thu tiền qua PayOS."}
      confirmLabel={cancelling ? "Thu hồi" : "Xác nhận cấp gói"} onClose={() => setConfirm(null)}
      onConfirm={async () => {
        if (locked || (!cancelling && !choice)) return;
        await onGrant(reason.trim(), cancelling ? null : choice!);
        setConfirm(null);
      }} />
  </div>;
}
