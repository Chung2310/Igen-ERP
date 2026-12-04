import { Fragment, useState } from "react";
import { ArrowRight, Check, Sparkles } from "./LandingUiIcons";
import { industryPackages, quoteErp, scaleFields, type IndustryPackage, type Payment, type Scale } from "./erpPricing";
import { ErpPricingCheckout, ErpPurchaseReturnStatus, type CheckoutSelection } from "./ErpPricingCheckout";

const DEFAULT_SCALE: Scale = { employees: "10", operators: "3", sales: "1", branches: "1" };
const number = new Intl.NumberFormat("vi-VN");
const paymentOptions: Array<{ value: Payment; label: string }> = [
  { value: "month", label: "Theo tháng" },
  { value: "year", label: "1 năm" },
  { value: "two-years", label: "2 năm" },
  { value: "three-years", label: "3 năm" },
];

const planDescriptions: Record<string, string> = {
  "Cơ bản": "Các công cụ thiết yếu cho đội ngũ bắt đầu vận hành.",
  "Nâng cao": "Thêm công cụ phối hợp đội ngũ và quản lý nghiệp vụ.",
  "Toàn diện": "Đầy đủ một gói ngành chính cùng các tính năng nâng cao.",
};

const benefits = [
  {
    title: "Nền tảng và quản trị",
    rows: [
      { label: "Nhân sự, người dùng vận hành, sales và chi nhánh", values: ["Theo quy mô", "Theo quy mô", "Theo quy mô"] },
      { label: "Vai trò và quyền", values: ["3 vai trò mặc định", "Tùy chỉnh không giới hạn", "Tùy chỉnh không giới hạn"] },
      { label: "Lịch sử hoạt động", values: ["—", "✓", "✓"] },
      { label: "Email doanh nghiệp và liên kết Telegram", values: ["—", "✓", "✓"] },
      { label: "Trường tùy chỉnh", values: ["—", "✓", "✓"] },
      { label: "Cấu hình ERP nâng cao", values: ["—", "—", "✓"] },
      { label: "Tổng quan doanh thu, chi phí", values: ["✓", "✓", "✓"] },
      { label: "Công nợ, lãi lỗ và xuất báo cáo", values: ["—", "✓", "✓"] },
      { label: "Báo cáo tùy chỉnh", values: ["—", "—", "✓"] },
    ],
  },
  {
    title: "Nhân sự, khách hàng và tài chính",
    rows: [
      { label: "Hồ sơ nhân viên, phòng ban, sơ đồ tổ chức", values: ["✓", "✓", "✓"] },
      { label: "Chấm công, ca làm việc, nghỉ phép", values: ["✓", "✓", "✓"] },
      { label: "Dự án, giao việc và KPI công việc", values: ["—", "✓", "✓"] },
      { label: "Bảng lương và phiếu lương", values: ["—", "✓", "✓"] },
      { label: "Đối soát lương, kiểm tra lương", values: ["—", "—", "✓"] },
      { label: "Hồ sơ khách hàng và lịch sử giao dịch", values: ["✓", "✓", "✓"] },
      { label: "Báo giá khách hàng", values: ["✓", "✓", "✓"] },
      { label: "Bảng giá riêng, duyệt báo giá, hợp đồng thương mại", values: ["—", "✓", "✓"] },
      { label: "Thu chi, quỹ tiền mặt và ngân hàng", values: ["✓", "✓", "✓"] },
      { label: "Công nợ, VAT và duyệt phiếu", values: ["—", "✓", "✓"] },
      { label: "Đối soát ngân hàng, tuổi nợ, nhắc nợ", values: ["—", "—", "✓"] },
    ],
  },
  {
    title: "Marketing và hộp thư đa kênh",
    rows: [
      { label: "Marketing tự động dịp sinh nhật, sau mua", values: ["✓", "✓", "✓"] },
      { label: "Chiến dịch tiếp thị lại và gửi Zalo / SMS", values: ["—", "✓", "✓"] },
      { label: "Tài khoản Facebook, TikTok, Zalo kết nối", values: ["—", "3 tài khoản", "10 tài khoản"] },
      { label: "Quản lý lead và đơn hàng từ hội thoại", values: ["—", "✓", "✓"] },
      { label: "Bot trả lời AI theo từng tài khoản", values: ["—", "—", "✓"] },
      { label: "Chiến dịch nội dung AI", values: ["—", "—", "✓"] },
    ],
  },
  {
    title: "Trợ lý AI, credit và lưu trữ",
    rows: [
      { label: "Trợ lý ERP hỏi đáp và thao tác bằng chat", values: ["✓", "✓", "✓"] },
      { label: "Bộ nhớ cá nhân, quy trình, mẫu câu lệnh", values: ["—", "✓", "✓"] },
      { label: "Ảnh, âm thanh và video AI", values: ["✓", "✓", "✓"] },
      { label: "Biểu đồ, slide và sơ đồ tư duy bằng AI", values: ["—", "—", "✓"] },
      { label: "Credit chat theo nhân sự / tháng", values: ["50", "100", "200"] },
      { label: "Credit sáng tạo theo user / tháng", values: ["2", "5", "10"] },
      { label: "Dung lượng lưu trữ mặc định", values: ["5 GB", "25 GB", "50 GB"] },
    ],
  },
  {
    title: "Gói ngành và dịch vụ",
    rows: [
      { label: "Module ngành kèm theo", values: ["1 module", "2 module", "1 gói ngành"] },
      { label: "Gói ngành thứ hai", values: ["Mua thêm", "Mua thêm", "Mua thêm"] },
      { label: "Số kho khi có module Kho & Sản phẩm", values: ["1 kho", "3 kho", "Không giới hạn"] },
      { label: "Hỗ trợ", values: ["Email", "Chat giờ hành chính", "Ưu tiên và onboarding"] },
      { label: "Sao lưu dữ liệu", values: ["Hằng tuần", "Hằng ngày", "Hằng ngày, lưu 30 ngày"] },
      { label: "Dùng thử miễn phí", values: ["7 ngày", "7 ngày", "7 ngày"] },
    ],
  },
];

export function LandingPricing() {
  const [scale, setScale] = useState<Scale>(DEFAULT_SCALE);
  const [industryPackage, setIndustryPackage] = useState<IndustryPackage>("none");
  const [payment, setPayment] = useState<Payment>("year");
  const [checkoutSelection, setCheckoutSelection] = useState<CheckoutSelection | null>(null);
  const { errors, quotes } = quoteErp(scale, payment, industryPackage);
  const planNames = ["Cơ bản", "Nâng cao", "Toàn diện"];

  return (
    <section
      id="bang-gia"
      aria-labelledby="bang-gia-title"
      className="relative scroll-mt-20 overflow-hidden border-t border-outline-variant bg-surface py-16 text-on-surface sm:py-24"
    >
      <div className="mx-auto max-w-7xl space-y-10 px-4 sm:px-6 lg:px-8">
        <header data-landing-reveal className="mx-auto max-w-3xl text-center">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-primary-fixed-dim bg-primary-fixed px-3.5 py-1 text-xs font-semibold uppercase text-on-primary-fixed-variant">
            <Sparkles className="size-3.5 text-primary" />
            Chi phí minh bạch theo quy mô
          </span>
          <h2 id="bang-gia-title" className="mt-3 text-balance text-2xl font-semibold text-on-surface sm:text-3xl lg:text-4xl">
            Bảng giá <span className="text-primary">iGen ERP</span>
          </h2>
          <p className="mt-3 text-pretty text-sm leading-relaxed text-on-surface-variant sm:text-base">
            Chọn gói theo quy mô doanh nghiệp. Thay đổi số lượng nhân sự để xem giá phù hợp ngay lập tức.
          </p>

          <div className="mx-auto mt-6 grid max-w-2xl grid-cols-2 gap-1 rounded-2xl border border-outline-variant bg-surface-container-lowest p-1 shadow-xs sm:grid-cols-4" role="group" aria-label="Kỳ hạn hợp đồng">
            {paymentOptions.map(option => (
              <button
                key={option.value}
                type="button"
                aria-pressed={payment === option.value}
                onClick={() => setPayment(option.value)}
                className={`min-h-10 cursor-pointer rounded-xl px-3 py-2 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
                  payment === option.value
                    ? "bg-primary text-on-primary shadow-xs"
                    : "text-on-surface-variant hover:bg-primary-fixed hover:text-on-primary-fixed-variant"
                }`}
              >
                {option.label}
              </button>
            ))}
          </div>
          <p className="mt-2.5 text-pretty text-sm text-on-surface-variant">
            {payment === "month"
              ? "Thanh toán theo tháng có phụ phí 20% trên phí gói ERP."
              : payment === "year"
                ? "Trả trước toàn bộ 12 tháng."
                : "Trả trước toàn bộ thời hạn hợp đồng. Gói ngành mua thêm tính riêng, không áp dụng chiết khấu nhiều năm."}
          </p>
        </header>

        <ErpPurchaseReturnStatus />

        <div data-landing-reveal className="landing-rainbow-card mx-auto max-w-5xl rounded-3xl p-5 shadow-sm sm:p-7">
          <div className="mb-4 flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h3 className="text-balance text-base font-semibold text-on-surface sm:text-lg">
                Tính giá theo quy mô doanh nghiệp
              </h3>
              <p className="text-pretty text-xs text-on-surface-variant sm:text-sm">
                Điều chỉnh nhân sự, tài khoản vận hành và số chi nhánh để ước tính chi phí.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setScale(DEFAULT_SCALE)}
              className="self-start rounded-full border border-outline-variant bg-surface-container-lowest px-3 py-1.5 text-xs font-medium text-on-primary-fixed-variant transition-colors hover:border-primary hover:bg-primary-fixed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary cursor-pointer sm:self-auto"
            >
              Đặt lại mặc định
            </button>
          </div>

          <fieldset className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <legend className="sr-only">Tính giá theo quy mô</legend>
            {scaleFields.map(({ key, label, min, max }) => {
              const hasError = Boolean(errors[key]);
              return (
                <div key={key} className="min-w-0">
                  <label htmlFor={`pricing-${key}`} className="block text-sm font-medium text-on-surface">
                    {label}
                  </label>
                  <input
                    id={`pricing-${key}`}
                    type="number"
                    min={min}
                    max={max}
                    step={1}
                    inputMode="numeric"
                    className={`mt-1.5 w-full rounded-xl border bg-surface-container-lowest px-3.5 py-2.5 text-sm text-on-surface tabular-nums transition-colors focus:outline-none ${
                      hasError
                        ? "border-error focus:border-error"
                        : "border-outline-variant focus:border-primary"
                    }`}
                    value={scale[key]}
                    aria-invalid={hasError}
                    aria-describedby={hasError ? `pricing-error-${key}` : undefined}
                    onChange={event => setScale({ ...scale, [key]: event.target.value })}
                  />
                  {hasError && (
                    <p id={`pricing-error-${key}`} role="alert" className="mt-1.5 text-xs font-medium text-error">
                      {errors[key]}
                    </p>
                  )}
                </div>
              );
            })}
            <div className="min-w-0">
              <label htmlFor="pricing-industry-package" className="block text-sm font-medium text-on-surface">
                Gói ngành mua thêm
              </label>
              <select
                id="pricing-industry-package"
                value={industryPackage}
                onChange={event => setIndustryPackage(event.target.value as IndustryPackage)}
                className="mt-1.5 w-full rounded-xl border border-outline-variant bg-surface-container-lowest px-3.5 py-2.5 text-sm text-on-surface focus:border-primary focus:outline-none"
              >
                {industryPackages.map(option => (
                  <option key={option.code} value={option.code}>
                    {option.name}{option.monthlyPrice ? ` · ${number.format(option.monthlyPrice)} đ/tháng` : ""}
                  </option>
                ))}
              </select>
            </div>
          </fieldset>

          <p className="mt-4 rounded-xl border border-primary-fixed-dim/80 bg-primary-fixed/70 px-3.5 py-2.5 text-pretty text-xs leading-relaxed text-on-surface-variant sm:text-sm">
            Tổng nhân viên gồm cả người dùng vận hành và sales. Từ 5 đến 300 nhân viên, tối đa 100 người dùng vận hành, 30 sales và 10 chi nhánh.
          </p>
        </div>

        <div data-landing-reveal className="grid items-stretch gap-5 md:grid-cols-3 lg:gap-6">
          {quotes.map(plan => {
            return (
              <article
                key={plan.name}
                className="landing-rainbow-card flex h-full flex-col justify-between rounded-3xl p-6 shadow-sm transition-transform duration-200 hover:-translate-y-1 sm:p-7"
              >
                <div>
                  <h3 className="text-balance text-xl font-semibold text-on-surface">{plan.name}</h3>
                  <p className="mt-2 min-h-10 text-pretty text-sm leading-relaxed text-on-surface-variant">
                    {planDescriptions[plan.name]}
                  </p>

                  <div className="mt-5 rounded-2xl border border-outline-variant bg-surface-container-lowest p-4">
                    <p className="tabular-nums" aria-live="polite" aria-atomic="true">
                      <strong className="text-3xl font-semibold text-on-surface">
                        {number.format(plan.monthly)} đ
                      </strong>
                      <span className="text-sm text-on-surface-variant"> / tháng</span>
                    </p>
                    {payment === "month" ? (
                      <p className="mt-1 text-xs text-on-surface-variant tabular-nums sm:text-sm">
                        Thanh toán {number.format(plan.due)} đ mỗi tháng
                      </p>
                    ) : (
                      <div className="mt-2 space-y-1 text-xs text-on-surface-variant tabular-nums sm:text-sm">
                        <p className="font-medium text-on-surface">
                          Thanh toán một lần {number.format(plan.due)} đ cho {plan.months} tháng
                        </p>
                        {plan.discountRate > 0 && (
                          <p>
                            Giảm {number.format(plan.discountRate * 100)}% phí gói ERP, tiết kiệm {number.format(plan.discountAmount)} đ
                          </p>
                        )}
                        {plan.industryPackageDue > 0 && (
                          <p>
                            Gói ngành {plan.industryPackageName}: {number.format(plan.industryPackageMonthly)} đ/tháng, cộng {number.format(plan.industryPackageDue)} đ cho cả kỳ
                          </p>
                        )}
                      </div>
                    )}
                  </div>

                  <ul className="mt-5 space-y-2.5 border-t border-outline-variant pt-5 text-sm text-on-surface tabular-nums">
                    {[
                      plan.industry,
                      `${plan.storage} GB lưu trữ`,
                      `${number.format(plan.chatCredits)} credit chat / tháng`,
                      `${number.format(plan.creativeCredits)} credit sáng tạo / tháng`,
                      plan.support,
                    ].map(feature => (
                      <li key={feature} className="flex items-start gap-2.5">
                        <Check className="mt-0.5 size-4 shrink-0 text-primary" />
                        <span>{feature}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="mt-7 grid gap-2">
                  <button
                    type="button"
                    onClick={() => setCheckoutSelection({ quote: plan, payment, scale, industryPackage })}
                    className="landing-rainbow-border inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold text-on-primary shadow-sm transition-transform duration-200 hover:-translate-y-0.5 active:scale-98 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                  >
                    <span>Mua gói này</span>
                    <ArrowRight className="size-4" />
                  </button>
                  <a
                    href="tel:+84353710189"
                    className="inline-flex min-h-11 items-center justify-center rounded-xl border border-outline-variant px-5 py-2.5 text-sm font-semibold text-on-primary-fixed-variant hover:border-primary hover:bg-primary-fixed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                  >
                    Tư vấn gói này
                  </a>
                </div>
              </article>
            );
          })}

          {!quotes.length && (
            <div className="rounded-3xl border border-outline-variant bg-surface-container-lowest p-6 text-center shadow-xs md:col-span-3 sm:p-8">
              <p className="text-pretty text-sm text-on-surface sm:text-base">
                Thông số quy mô hiện chưa hợp lệ. Hãy kiểm tra lại các ô nhập phía trên hoặc liên hệ tư vấn để nhận báo giá riêng.
              </p>
              <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() => setScale(DEFAULT_SCALE)}
                  className="landing-rainbow-border inline-flex min-h-10 cursor-pointer items-center justify-center rounded-xl px-5 py-2 text-sm font-semibold text-on-primary"
                >
                  Khôi phục quy mô mẫu
                </button>
                <a
                  href="tel:+84353710189"
                  className="landing-rainbow-border landing-rainbow-border--light inline-flex min-h-10 items-center justify-center rounded-xl px-5 py-2 text-sm font-semibold text-on-primary-fixed-variant"
                >
                  Liên hệ báo giá riêng
                </a>
              </div>
            </div>
          )}
        </div>

        <ErpPricingCheckout selection={checkoutSelection} onClose={() => setCheckoutSelection(null)} />

        <div data-landing-reveal>
          <div className="mb-5 text-center sm:text-left">
            <h3 className="text-balance text-xl font-semibold text-on-surface sm:text-2xl">
              So sánh quyền lợi gói
            </h3>
            <p className="mt-1 text-pretty text-sm text-on-surface-variant">
              Đối chiếu chi tiết tính năng, tài nguyên AI và dịch vụ hỗ trợ đi kèm từng gói.
            </p>
          </div>
          <div className="overflow-x-auto rounded-3xl border border-outline-variant bg-surface-container-lowest shadow-sm">
            <table className="w-full min-w-xl table-fixed border-collapse text-left text-xs sm:text-sm">
              <caption className="sr-only">So sánh quyền lợi của ba gói iGen ERP</caption>
              <thead className="bg-primary-fixed text-on-surface">
                <tr>
                  <th scope="col" className="w-2/5 border-b border-outline-variant px-4 py-3.5 font-semibold sm:px-5 sm:py-4">
                    Quyền lợi
                  </th>
                  {planNames.map((name, index) => (
                    <th
                      scope="col"
                      key={name}
                      className={`w-1/5 border-b border-outline-variant px-3 py-3.5 text-center font-semibold sm:px-4 sm:py-4 ${
                        index === 1 ? "bg-primary-container/70 text-on-primary-container" : ""
                      }`}
                    >
                      {name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {benefits.map(group => (
                  <Fragment key={group.title}>
                    <tr className="bg-surface-container-low">
                      <th
                        scope="colgroup"
                        colSpan={4}
                        className="border-y border-outline-variant px-4 py-2.5 text-xs font-semibold uppercase text-on-primary-fixed-variant sm:px-5"
                      >
                        {group.title}
                      </th>
                    </tr>
                    {group.rows.map(row => (
                      <tr key={row.label} className="transition-colors hover:bg-primary-fixed/40">
                        <th scope="row" className="border-b border-outline-variant px-4 py-3 font-normal text-on-surface sm:px-5">
                          {row.label}
                        </th>
                        {row.values.map((value, index) => (
                          <td
                            key={index}
                            className={`border-b border-outline-variant px-3 py-3 text-center sm:px-4 ${
                              index === 1 ? "bg-primary-fixed/25" : ""
                            } ${value === "✓" ? "font-medium text-primary" : "text-on-surface-variant"}`}
                          >
                            {value === "✓" ? (
                              <>
                                <span className="inline-flex size-6 items-center justify-center rounded-full bg-primary-fixed text-on-primary-fixed-variant">
                                  <Check className="size-3.5" />
                                </span>
                                <span className="sr-only">Có</span>
                              </>
                            ) : value === "—" ? (
                              <>
                                <span aria-hidden="true" className="text-on-surface-variant">
                                  —
                                </span>
                                <span className="sr-only">Không bao gồm</span>
                              </>
                            ) : (
                              value
                            )}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <p className="text-pretty text-center text-sm text-on-surface-variant">
          Giá chưa gồm VAT. Hợp đồng 1–3 năm cần thanh toán toàn kỳ khi ký; khoản đã thanh toán không hoàn tiền khi hủy. Gói ngành mua thêm được tính riêng, không giảm theo kỳ hạn. Credit kèm gói là hạn mức theo tháng; quà tặng credit một lần chưa được chốt trong bảng giá.{" "}
          <a
            href="tel:+84353710189"
            className="font-medium text-on-primary-fixed-variant underline underline-offset-4 hover:text-primary"
          >
            liên hệ tư vấn
          </a>
          .
        </p>
      </div>
    </section>
  );
}

