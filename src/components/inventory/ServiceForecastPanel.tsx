import React, { useEffect, useState } from "react";
import { projectServices, type ServiceHistoryReport } from "../../../shared/inventory/service-forecast";
import { retailReportsApi } from "../../modules/retail/api/retailReports.api";
import { ApiClientError } from "../../services/apiClientError";
import { cn } from "../../modules/student-management/lib/utils";
import { ErpTableHead } from "../common/ErpTableHead";

export function ForecastOptions<T extends string | number>({ label, options, value, onChange }: {
  label: string;
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return <div role="group" aria-label={label} className="inline-flex flex-wrap gap-1 rounded-xl border border-outline-variant bg-surface-container-low p-1">
    {options.map(option => <button key={option.value} type="button" aria-pressed={value === option.value}
      onClick={() => onChange(option.value)}
      className={cn("rounded-lg px-2.5 py-1.5 text-xs font-medium focus-visible:outline-2 focus-visible:outline-primary",
        value === option.value ? "bg-surface-container-lowest text-primary shadow-xs" : "text-on-surface hover:bg-surface-container-lowest")}>
      {option.label}
    </button>)}
  </div>;
}

const periods = ([7, 30, 90] as const).map(value => ({ value, label: value + " ngày" }));
const number = new Intl.NumberFormat("vi-VN");
const currency = new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND" });
const date = (value: string) => value.split("-").reverse().join("/");

export function ServiceForecastPanel({ companyCode, branchId, branchName }: {
  companyCode: string; branchId?: string | null; branchName?: string;
}) {
  const [days, setDays] = useState<7 | 30 | 90>(30);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<ServiceHistoryReport | "denied" | "error">();
  useEffect(() => {
    setResult(undefined);
    if (!branchId) return;
    const controller = new AbortController();
    const { signal } = controller;
    retailReportsApi.serviceForecast({ companyCode, branchId }, signal).then(data => {
      if (!signal.aborted) setResult(data);
    }).catch(error => {
      if (!signal.aborted) setResult(error instanceof ApiClientError && error.status === 403 ? "denied" : "error");
    });
    return () => controller.abort();
  }, [companyCode, branchId, attempt]);

  if (!branchId) return <p role="status">Chọn chi nhánh để xem dự báo dịch vụ.</p>;
  if (!result) return <p role="status">Đang tải dự báo dịch vụ…</p>;
  if (result === "denied") return <p role="alert">Bạn cần quyền xem báo cáo bán lẻ để xem dự báo dịch vụ.</p>;
  if (result === "error") return <div role="alert" className="flex flex-wrap items-center gap-3 text-sm text-on-surface">
    Chưa tải được dự báo dịch vụ.
    <button type="button" className="font-medium text-primary underline focus-visible:outline-2 focus-visible:outline-primary"
      onClick={() => setAttempt(value => value + 1)}>Thử lại</button>
  </div>;

  const forecast = projectServices(result.rows, days);
  return <section aria-label="Dự báo dịch vụ" className="space-y-4 text-sm text-on-surface">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h2 className="text-balance text-base font-semibold">Dự báo dịch vụ{branchName && " · " + branchName}</h2>
        <p className="text-pretty text-on-surface-variant">Dựa trên đơn bán lẻ đã xác nhận hoặc hoàn tất từ {date(result.from)} đến {date(result.to)}.</p>
      </div>
      {forecast.units > 0 && <ForecastOptions<7 | 30 | 90> label="Kỳ dự báo" options={periods} value={days} onChange={setDays} />}
    </div>
    {forecast.units === 0 ? <p role="status" className="text-pretty text-on-surface-variant">
      Chi nhánh chưa có lượt bán dịch vụ trong 30 ngày này để lập dự báo.
    </p> : <>
      <p role="status" className="text-pretty tabular-nums">
        Nếu giữ mức bán trung bình, trong {days} ngày tới chi nhánh dự kiến bán được <strong>{number.format(forecast.expectedUnits)} lượt</strong>,
        với doanh thu khoảng <strong>{currency.format(forecast.expectedSales)}</strong>.
      </p>
      <div tabIndex={0} role="region" aria-label="Chi tiết theo dịch vụ"
        className="overflow-x-auto rounded-xl border border-outline-variant bg-surface-container-lowest shadow-xs focus-visible:outline-2 focus-visible:outline-primary">
        <table className="w-full whitespace-nowrap text-left tabular-nums">
          <caption className="sr-only">Dự báo theo dịch vụ trong {days} ngày tới</caption>
          <ErpTableHead appearance="healthcare" columns={["Dịch vụ", "Lượt bán 30 ngày", "So với 30 ngày trước", "Lượt dự kiến", "Doanh thu dự kiến"]} />
          <tbody className="divide-y divide-outline-variant">
            {forecast.rows.map(row => <tr key={row.code}>
              <th scope="row" className="px-3 py-3 font-medium">{row.name}<span className="block text-xs text-on-surface-variant">{row.code}</span></th>
              <td className="px-3 py-3">{number.format(row.units)}</td>
              <td className="px-3 py-3">{row.change === null ? "Chưa có kỳ trước" : (row.change > 0 ? "+" : "") + number.format(row.change) + "%"}</td>
              <td className="px-3 py-3">{number.format(row.expectedUnits)}</td>
              <td className="px-3 py-3 font-medium">{currency.format(row.expectedSales)}</td>
            </tr>)}
          </tbody>
        </table>
      </div>
      <p className="text-pretty text-xs text-on-surface-variant">Doanh thu ước tính sau giảm giá và hoàn tiền, chưa gồm thuế và phí vận chuyển. Lượt bán được làm tròn riêng cho từng dịch vụ.</p>
    </>}
  </section>;
}
