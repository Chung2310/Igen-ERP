import { useId } from "react";
import { PricingComparisonTable } from "../../../components/landing/PricingComparisonTable";
import { industryPackages, microScale, quoteErp, scaleFields, type IndustryPackage, type Payment, type PlanCode, type Scale } from "../../../shared/erpPricing";
import { quoteTopUp, topUpCatalog, topUpLabels, topUpTerm } from "../../../shared/erpTopUp";

export type QuoteOptions = { scale: Scale; payment: Payment; extra: IndustryPackage };
export type GrantPreset = QuoteOptions & { plan: PlanCode };
export const initialOptions: QuoteOptions = {
  scale: {
    employees: String(microScale.employees), operators: String(microScale.operators),
    sales: String(microScale.sales), branches: String(microScale.branches),
  },
  payment: "year", extra: "none",
};
export const periods: Record<Payment, string> = { month: "1 tháng", year: "1 năm", "two-years": "2 năm", "three-years": "3 năm" };
const number = (value: number) => value.toLocaleString("vi-VN", { maximumFractionDigits: 0 });
const money = (value: number) => number(value) + " đ";

export function ErpPlanCatalog({ options, onChange, onChoose }: {
  options: QuoteOptions;
  onChange: (options: QuoteOptions) => void;
  onChoose: (preset: GrantPreset) => void;
}) {
  const id = useId();
  const { scale, payment, extra } = options;
  const { quotes, errors } = quoteErp(scale, payment, extra);
  return <div className="space-y-5">
    <section className="sa-ai-panel space-y-4 p-5" aria-labelledby={id}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 id={id} className="text-lg font-semibold">Bảng giá ERP</h3>
          <p className="sa-ai-muted">Giá trước VAT theo quy mô doanh nghiệp và kỳ thanh toán.</p>
        </div>
        <button type="button" className="sa-ai-button sa-ai-button-secondary" onClick={() => onChange(initialOptions)}>Đặt lại</button>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {scaleFields.map(field => <div key={field.key} className="min-w-0">
          <label className="sa-ai-label">{field.label}
            <input className="sa-ai-input tabular-nums" type="number" required min={field.min} max={field.max} step={1}
              value={scale[field.key]} aria-invalid={!!errors[field.key]} aria-describedby={errors[field.key] ? id + field.key : undefined}
              onChange={event => onChange({ ...options, scale: { ...scale, [field.key]: event.target.value } })} />
          </label>
          {errors[field.key] && <p id={id + field.key} role="alert" className="text-sm text-error">{errors[field.key]}</p>}
        </div>)}
        <label className="sa-ai-label min-w-0">Kỳ thanh toán
          <select className="sa-ai-input" value={payment} onChange={event => onChange({ ...options, payment: event.target.value as Payment })}>
            {Object.entries(periods).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </label>
        <label className="sa-ai-label min-w-0 xl:col-span-3">Gói ngành mua thêm
          <select className="sa-ai-input" value={extra} onChange={event => onChange({ ...options, extra: event.target.value as IndustryPackage })}>
            {industryPackages.map(pkg => <option key={pkg.code} value={pkg.code}>{pkg.name}{pkg.monthlyPrice ? " · " + money(pkg.monthlyPrice) + "/tháng" : ""}</option>)}
          </select>
        </label>
      </div>
    </section>
    <div className="grid gap-4 xl:grid-cols-3" aria-live="polite">
      {quotes.map(q => <article key={q.code} className="sa-ai-panel flex min-w-0 flex-col gap-4 p-5 tabular-nums">
        <h3 className="text-lg font-semibold">{q.name}</h3>
        <div>
          <strong className="text-2xl">{money(q.due)}</strong> / {periods[payment]}
          <p className="sa-ai-muted">Bình quân {money(q.monthly)}/tháng</p>
        </div>
        <dl className="flex-1 space-y-2 text-sm">
          {[
            ["Giá chuẩn mỗi tháng", money(q.listMonthly)],
            ...(payment === "month" ? [["Phụ phí 20%", money(q.baseDue - q.listMonthly)]]
              : q.discountRate ? [["Giảm " + Math.round(q.discountRate * 100) + "%", money(q.discountAmount)]] : []),
            ...(q.industryPackageDue ? [[q.industryPackageName, money(q.industryPackageDue)]] : []),
            ["Credit Trợ lý AI / tháng", number(q.chatCredits)],
            ["Credit sáng tạo / tháng", number(q.creativeCredits)],
            ["Lưu trữ", q.storage + " GB"],
          ].map(([label, value]) => <div key={label} className="flex flex-wrap justify-between gap-2">
            <dt className="sa-ai-muted">{label}</dt><dd className="font-semibold">{value}</dd>
          </div>)}
        </dl>
        <p className="text-sm">{q.industry}</p>
        <button type="button" className="sa-ai-button sa-ai-button-primary" onClick={() => onChoose({ ...options, plan: q.code })}>Chọn gói {q.name}</button>
      </article>)}
      {!quotes.length && <p role="status" className="sa-ai-muted col-span-full">Điều chỉnh quy mô để xem giá và hạn mức.</p>}
    </div>
    {quotes.length > 0 && <details className="sa-ai-panel p-5">
      <summary className="cursor-pointer font-semibold">So sánh quyền lợi và hạn mức</summary>
      <PricingComparisonTable quotes={quotes} />
    </details>}
    <details className="sa-ai-panel p-5">
      <summary className="cursor-pointer font-semibold">Nạp thêm ngoài gói</summary>
      <p className="sa-ai-muted my-3">Doanh nghiệp tự mua qua PayOS. Hạn dùng tính từ khi thanh toán thành công.</p>
      <ul className="divide-y divide-outline-variant text-sm tabular-nums">
        {topUpCatalog.map(offer => <li key={offer.kind + offer.months} className="flex flex-wrap justify-between gap-2 py-3">
          <strong>{topUpLabels[offer.kind]} · {topUpTerm(offer)}</strong>
          <span>{number(offer.minimum)} – {number(offer.maximum)} {offer.kind === "storage" ? "GB" : "credit"} · {money(offer.unitPrice)}/{offer.kind === "storage" ? "GB" : "credit"}</span>
          {offer.kind === "storage" && <p className="sa-ai-muted w-full">{[50, 100].map(gb => gb + " GB giảm " + quoteTopUp(offer, gb)?.discount + "%").join(" · ")}</p>}
        </li>)}
      </ul>
    </details>
  </div>;
}
