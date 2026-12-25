import { useState } from "react";
import { ArrowRight, CheckCircle2, ChevronDown } from "./LandingUiIcons";
import {
  initialIndustryPricingSelection,
  industryPackages,
  industryModulePrices,
  quotePublicErp,
  scaleFields,
  type IndustryPackage,
  type IndustryModuleCode,
  type IndustryPricingSelection,
  type Payment,
  type PlanCode,
  type Scale,
  type ScaleField,
} from "./erpPricing";
import { ErpPricingCheckout, ErpPurchaseReturnStatus, type CheckoutSelection } from "./ErpPricingCheckout";
import { PricingComparisonTable } from "./PricingComparisonTable";

const DEFAULT_SCALE: Scale = { employees: "10", operators: "3", sales: "1", branches: "1" };
const SCALE_LABELS: Record<ScaleField, string> = {
  employees: "Nhân sự",
  operators: "Vận hành",
  sales: "Sales",
  branches: "Chi nhánh",
};
const number = new Intl.NumberFormat("vi-VN");

const paymentOptions: Array<{ value: Payment; label: string }> = [
  { value: "year", label: "1 năm" },
  { value: "two-years", label: "2 năm" },
  { value: "three-years", label: "3 năm" },
];

const planAudience: Record<PlanCode, string> = {
  basic: "Tốt nhất cho DN nhỏ mới vận hành",
  advanced: "Tốt nhất cho DN đang mở rộng",
  complete: "Tốt nhất cho DN đa quy trình, chuyên sâu",
};

interface FeatureGroup {
  title: string;
  items: string[];
}

function getPlanFeatureGroups(
  code: PlanCode,
  storage: number,
  chatCredits: number,
  creativeCredits: number,
): FeatureGroup[] {
  const aiQuota = `${number.format(chatCredits)} credit chat · ${number.format(creativeCredits)} credit sáng tạo / tháng`;

  if (code === "basic") {
    return [
      {
        title: "Quản trị & Tài chính",
        items: [
          "Tổng quan doanh thu, chi phí",
          "Thu chi, quỹ tiền mặt & ngân hàng",
          "Hồ sơ khách hàng & báo giá",
          "3 vai trò phân quyền mặc định",
        ],
      },
      {
        title: "Nhân sự & Vận hành",
        items: [
          "Hồ sơ nhân viên, sơ đồ tổ chức",
          "Chấm công, ca làm việc, nghỉ phép",
        ],
      },
      {
        title: "Marketing & Trợ lý AI",
        items: [
          "Marketing tự động (sinh nhật, sau mua)",
          "Trợ lý AI chat, ảnh, âm thanh, video",
          aiQuota,
        ],
      },
      {
        title: "Gói ngành & Dịch vụ",
        items: [
          `1 module ngành có giá cao nhất · ${storage} GB lưu trữ`,
          "Hỗ trợ Email · Sao lưu hằng tuần",
        ],
      },
    ];
  }

  if (code === "advanced") {
    return [
      {
        title: "Quản trị & Tài chính",
        items: [
          "Đầy đủ tính năng gói Cơ bản",
          "Công nợ, VAT, lãi lỗ & xuất báo cáo",
          "Bảng giá riêng, duyệt báo giá & hợp đồng",
          "Phân quyền tùy chỉnh & lịch sử hoạt động",
        ],
      },
      {
        title: "Nhân sự & Vận hành",
        items: [
          "Hồ sơ, chấm công & nghỉ phép",
          "Dự án, giao việc & KPI công việc",
          "Bảng lương & phiếu lương tự động",
        ],
      },
      {
        title: "Marketing & Trợ lý AI",
        items: [
          "Tiếp thị lại Zalo / SMS",
          "Hộp thư đa kênh (3 tài khoản) & CRM",
          "Bộ nhớ AI, quy trình & mẫu câu lệnh",
          aiQuota,
        ],
      },
      {
        title: "Gói ngành & Dịch vụ",
        items: [
          `2 module ngành có giá cao nhất · ${storage} GB lưu trữ`,
          "Hỗ trợ Chat · Sao lưu hằng ngày",
        ],
      },
    ];
  }

  return [
    {
      title: "Quản trị & Tài chính",
      items: [
        "Đầy đủ tính năng gói Nâng cao",
        "Đối soát ngân hàng, tuổi nợ & nhắc nợ",
        "Báo cáo & cấu hình ERP tùy chỉnh",
        "Email doanh nghiệp & liên kết Telegram",
      ],
    },
    {
      title: "Nhân sự & Vận hành",
      items: [
        "Hồ sơ, chấm công & giao việc KPI",
        "Bảng lương & đối soát lương tự động",
        "Trường dữ liệu tùy chỉnh linh hoạt",
      ],
    },
    {
      title: "Marketing & Trợ lý AI",
      items: [
        "Hộp thư đa kênh (10 tài khoản) & Bot AI",
        "Chiến dịch nội dung, slide & sơ đồ AI",
        aiQuota,
      ],
    },
    {
      title: "Gói ngành & Dịch vụ",
      items: [
        `1 gói ngành trọn vẹn · ${storage} GB lưu trữ`,
        "Ưu tiên onboarding · Lưu sao lưu 30 ngày",
      ],
    },
  ];
}

export function LandingPricing() {
  const [scale, setScale] = useState<Scale>(DEFAULT_SCALE);
  const [validScale, setValidScale] = useState<Scale>(DEFAULT_SCALE);
  const [industryPricing, setIndustryPricing] = useState<IndustryPricingSelection>(initialIndustryPricingSelection);
  const [payment, setPayment] = useState<Payment>("year");
  const [checkoutSelection, setCheckoutSelection] = useState<CheckoutSelection | null>(null);

  const liveResult = quotePublicErp(scale, payment, industryPricing);
  const isScaleValid = liveResult.quotes.length > 0;
  const effectiveScale = isScaleValid ? scale : validScale;
  const { quotes } = isScaleValid ? liveResult : quotePublicErp(validScale, payment, industryPricing);
  const recommendedQuote = quotes.find(plan => plan.code === "advanced") ?? quotes[0] ?? null;

  const handleScaleChange = (field: ScaleField, rawValue: string) => {
    const next: Scale = { ...scale, [field]: rawValue };
    setScale(next);
    if (quotePublicErp(next, payment, industryPricing).quotes.length) {
      setValidScale(next);
    }
  };

  const updateIndustryPricing = (patch: Partial<IndustryPricingSelection>) => {
    const next = { ...industryPricing, ...patch };
    if (next.industryPackage === next.secondIndustryPackage) next.secondIndustryPackage = "none";
    const allowedModules = industryModulePrices
      .filter(module => module.industry !== next.industryPackage && module.industry !== next.secondIndustryPackage)
      .map(module => module.code);
    next.extraModules = next.extraModules.filter(module => allowedModules.includes(module));
    setIndustryPricing(next);
  };

  const updateExtraModule = (index: number, value: string) => {
    const extraModules = [...industryPricing.extraModules];
    if (value) extraModules[index] = value as IndustryModuleCode;
    else extraModules.splice(index, 1);
    setIndustryPricing({ ...industryPricing, extraModules: extraModules.filter(Boolean) });
  };

  return (
    <section
      id="bang-gia"
      aria-labelledby="bang-gia-title"
      className="relative scroll-mt-20 border-t border-outline-variant bg-surface-container-lowest py-12 text-on-surface sm:py-16"
    >
      <div className="mx-auto max-w-5xl space-y-7 px-4 sm:px-6 lg:px-8">
        <header data-landing-reveal className="mx-auto max-w-3xl text-center">
          <h2
            id="bang-gia-title"
            data-typography="display-title"
            className="text-balance font-bold text-on-surface"
          >
            Bảng giá <span className="text-primary">iGen ERP</span>
          </h2>
          <p className="mt-2 text-pretty text-sm text-on-surface-variant sm:text-base">
            Chọn gói giải pháp phù hợp theo quy mô doanh nghiệp.
          </p>
        </header>

        <ErpPurchaseReturnStatus />

        <fieldset data-landing-reveal className="mx-auto w-full">
          <legend className="sr-only">Tính giá theo quy mô doanh nghiệp</legend>
          <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-3">
            <h3 className="text-balance text-sm font-bold text-primary sm:text-base">
              Doanh nghiệp của bạn quy mô thế nào?
            </h3>

            {scaleFields.map(({ key, min, max }) => (
              <div key={key} className="inline-flex items-center gap-2">
                <label htmlFor={`pricing-${key}`} className="whitespace-nowrap text-sm font-medium text-on-surface">
                  {SCALE_LABELS[key]}
                </label>
                {liveResult.errors[key] && (
                  <span id={`pricing-error-${key}`} className="sr-only" role="status">
                    {liveResult.errors[key]}
                  </span>
                )}
                <input
                  id={`pricing-${key}`}
                  type="number"
                  min={min}
                  max={max}
                  step={1}
                  inputMode="numeric"
                  value={scale[key]}
                  aria-invalid={liveResult.errors[key] ? "true" : undefined}
                  aria-describedby={liveResult.errors[key] ? `pricing-error-${key}` : undefined}
                  onChange={event => handleScaleChange(key, event.target.value)}
                  className="h-9 w-18 rounded-lg border border-outline bg-surface-container-lowest px-2.5 text-sm font-medium text-on-surface tabular-nums transition-colors hover:border-primary focus:border-primary focus:outline-none"
                />
              </div>
            ))}

            <div className="inline-flex items-center gap-2">
              <label htmlFor="pricing-industry-package" className="whitespace-nowrap text-sm font-medium text-on-surface">
                Gói ngành chính
              </label>
              <div className="relative inline-flex items-center">
                <select
                  id="pricing-industry-package"
                  value={industryPricing.industryPackage}
                  onChange={event => updateIndustryPricing({ industryPackage: event.target.value as IndustryPackage })}
                  className="h-9 cursor-pointer appearance-none rounded-lg border border-outline bg-surface-container-lowest py-1.5 pl-3 pr-9 text-sm font-medium text-on-surface transition-colors hover:border-primary focus:border-primary focus:outline-none"
                >
                  {industryPackages.map(option => (
                    <option key={option.code} value={option.code}>
                      {option.name}
                    </option>
                  ))}
                </select>
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute right-0 flex h-5 w-7 items-center justify-center border-l border-outline-variant text-on-surface-variant"
                >
                  <ChevronDown className="size-3.5" />
                </span>
              </div>
            </div>
            <label htmlFor="pricing-secondary-industry" className="inline-flex items-center gap-2 text-sm font-medium text-on-surface">
              Gói ngành thứ hai
              <select
                id="pricing-secondary-industry"
                value={industryPricing.secondIndustryPackage}
                onChange={event => updateIndustryPricing({ secondIndustryPackage: event.target.value as IndustryPackage })}
                className="h-9 max-w-56 cursor-pointer rounded-lg border border-outline-variant bg-surface-container-lowest px-3 text-sm text-on-surface focus:border-primary focus:outline-none"
              >
                {industryPackages.filter(option => option.code === "none" || option.code !== industryPricing.industryPackage).map(option => (
                  <option key={option.code} value={option.code}>{option.name}{option.monthlyPrice ? ` · ${number.format(option.monthlyPrice)} đ/tháng` : ""}</option>
                ))}
              </select>
            </label>
            <label className="inline-flex items-center gap-2 text-sm text-on-surface">
              <input
                type="checkbox"
                checked={industryPricing.completeIndustryPackage}
                onChange={event => updateIndustryPricing({ completeIndustryPackage: event.target.checked })}
                className="size-4 accent-primary"
              />
              Hoàn thiện gói ngành chính (giảm 20% phần còn lại)
            </label>
            {Array.from({ length: 3 }, (_, index) => {
              const selected = industryPricing.extraModules[index] ?? "";
              const options = industryModulePrices.filter(module =>
                module.industry !== industryPricing.industryPackage && module.industry !== industryPricing.secondIndustryPackage,
              );
              return (
                <label key={index} className="inline-flex min-w-52 items-center gap-2 text-sm font-medium text-on-surface">
                  Module lẻ {index + 1}
                  <select
                    value={selected}
                    disabled={index > industryPricing.extraModules.length}
                    onChange={event => updateExtraModule(index, event.target.value)}
                    className="h-9 min-w-40 cursor-pointer rounded-lg border border-outline-variant bg-surface-container-lowest px-3 text-sm text-on-surface focus:border-primary focus:outline-none"
                  >
                    <option value="">Không mua thêm</option>
                    {options.filter(module => !industryPricing.extraModules.some((code, itemIndex) => itemIndex !== index && code === module.code))
                      .map(module => <option key={module.code} value={module.code}>{module.name} · {number.format(module.monthlyPrice)} đ/tháng</option>)}
                  </select>
                </label>
              );
            })}
          </div>
        </fieldset>

        <div data-landing-reveal className="flex flex-wrap items-center justify-between gap-4 pt-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-medium italic text-on-surface sm:text-base">
              Nếu doanh nghiệp có quy mô khác
            </span>
            <svg
              viewBox="0 0 42 22"
              className="-mt-3 hidden h-5 w-9 shrink-0 text-on-surface sm:block"
              aria-hidden="true"
              focusable="false"
              fill="none"
            >
              <path
                d="M2 16 C12 4, 26 4, 38 11"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
              />
              <path
                d="M33 7 L39 11.5 L33 14.5"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <span className="relative inline-flex pb-2 pr-2">
              <a
                href="tel:+84353710189"
                className="inline-flex h-9 items-center justify-center rounded-full bg-tertiary px-4 text-sm font-semibold text-on-tertiary shadow-sm transition-colors hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-tertiary"
              >
                Báo giá 1-1
              </a>
            </span>
          </div>

          <div
            className="inline-flex rounded-lg border border-primary bg-surface-container-lowest p-0.5"
            role="group"
            aria-label="Kỳ hạn hợp đồng"
          >
            {paymentOptions.map(option => (
              <button
                key={option.value}
                type="button"
                aria-pressed={payment === option.value}
                onClick={() => setPayment(option.value)}
                className={`h-8 cursor-pointer rounded-md px-3.5 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary sm:text-sm ${
                  payment === option.value
                    ? "bg-primary text-on-primary"
                    : "text-on-surface hover:text-primary"
                }`}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>

        <div
          aria-disabled={!isScaleValid}
          className={`grid items-stretch gap-5 pt-6 transition-opacity duration-200 md:grid-cols-3 ${
            isScaleValid ? "" : "opacity-45 grayscale select-none"
          }`}
        >
          {quotes.map(plan => {
            const isRecommended = plan.code === "advanced";
            const featureGroups = getPlanFeatureGroups(
              plan.code,
              plan.storage,
              plan.chatCredits,
              plan.creativeCredits,
            );
            return (
              <article
                key={plan.code}
                className={`relative flex flex-col rounded-2xl px-5 pb-6 pt-7 ${
                  isRecommended
                    ? "border border-primary bg-primary-container shadow-md"
                    : "border border-outline-variant bg-surface-container-lowest shadow-sm md:mt-4"
                }`}
              >
                {isRecommended && (
                  <span className="absolute -top-4 left-1/2 inline-flex -translate-x-1/2 items-center gap-1.5 whitespace-nowrap rounded-full bg-tertiary px-6 py-1.5 text-sm font-bold text-on-tertiary shadow-sm">
                    ★ Khuyên dùng
                  </span>
                )}

                <div className="text-center">
                  <h3 className="text-balance text-lg font-bold uppercase text-on-surface">
                    {plan.name}
                  </h3>
                  <p className="mt-1 text-xs text-on-surface-variant">
                    ✓ {planAudience[plan.code]}
                  </p>

                  <p className="mt-3 text-xs font-medium text-on-surface-variant tabular-nums">
                    {plan.discountRate > 0
                      ? `Tiết kiệm ${number.format(plan.discountRate * 100)}%`
                      : `Thanh toán trước ${plan.months} tháng`}
                  </p>

                  <p className="mt-1 tabular-nums" aria-live="polite" aria-atomic="true">
                    <strong className="text-3xl font-extrabold text-primary sm:text-4xl">
                      {number.format(plan.testPrice ? plan.due : plan.monthly)}
                    </strong>
                  </p>
                  <p className="mt-0.5 text-xs text-on-surface-variant">{plan.testPrice ? "VNĐ/năm" : "VNĐ/tháng"}</p>

                  <p className="mt-1 text-xs text-on-surface-variant tabular-nums">
                    Tổng {number.format(plan.due)} đ / {plan.months} tháng
                  </p>

                  <button
                    type="button"
                    disabled={!isScaleValid}
                    onClick={() => setCheckoutSelection({ quote: plan, payment, scale: effectiveScale, ...industryPricing })}
                    className={`mt-5 inline-flex h-11 w-full items-center justify-center gap-2 rounded-full px-5 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60 ${
                      isRecommended
                        ? "cursor-pointer bg-primary text-on-primary shadow-sm hover:opacity-90"
                        : "cursor-pointer bg-primary-container text-on-primary-container hover:opacity-90"
                    }`}
                  >
                    <span>Mua ngay</span>
                    {!isRecommended && <ArrowRight className="size-4" />}
                  </button>
                </div>

                <div className="my-5 flex items-center justify-center gap-1.5 border-y border-outline-variant py-3 text-center">
                  <span className="text-xs font-medium italic text-primary underline decoration-primary/60 underline-offset-2 sm:text-sm">
                    Tích hợp Trợ lý AI iGen
                  </span>
                  <span className="rounded bg-error px-1.5 py-0.5 text-xs font-bold uppercase leading-none text-on-error">
                    HOT
                  </span>
                </div>

                <div className="flex-1 space-y-4">
                  {featureGroups.map((group, groupIndex) => (
                    <div
                      key={group.title}
                      className={groupIndex > 0 ? "border-t border-outline-variant pt-4" : undefined}
                    >
                      <h4 className="text-xs font-bold uppercase text-on-surface">
                        {group.title}
                      </h4>
                      <ul className="mt-2.5 space-y-2 text-sm text-on-surface">
                        {group.items.map(feature => (
                          <li key={feature} className="flex items-start gap-2">
                            <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-primary" />
                            <span className="leading-snug">{feature}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              </article>
            );
          })}

        </div>

        <div data-landing-reveal className="flex justify-center pt-2">
          <a
            href="#so-sanh-quyen-loi"
            className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-medium text-primary transition-colors hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            <span>So sánh chi tiết các gói</span>
            <ChevronDown className="size-4" />
          </a>
        </div>
      </div>

      <PricingComparisonTable quotes={quotes} />

      <div className="mx-auto max-w-5xl px-4 pt-10 sm:px-6 sm:pt-12 lg:px-8">
        <ErpPricingCheckout selection={checkoutSelection} onClose={() => setCheckoutSelection(null)} />

        <div data-landing-reveal className="text-center">
          <p className="text-balance text-base font-semibold text-on-surface sm:text-lg">
            Hãy liên hệ với chúng tôi nếu quy mô của bạn khác hoặc lớn hơn!
          </p>
          <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
            <a
              href="tel:+84353710189"
              className="inline-flex h-11 items-center justify-center rounded-full bg-secondary px-6 text-sm font-semibold text-on-secondary shadow-sm transition-colors hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-secondary"
            >
              Tư vấn báo giá 1:1
            </a>
            {recommendedQuote ? (
              <button
                type="button"
                disabled={!isScaleValid}
                onClick={() =>
                  setCheckoutSelection({ quote: recommendedQuote, payment, scale: effectiveScale, ...industryPricing })
                }
                className="inline-flex h-11 cursor-pointer items-center justify-center gap-2 rounded-full bg-primary px-6 text-sm font-semibold text-on-primary shadow-sm transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60"
              >
                <span>Mua ngay</span>
                <ArrowRight className="size-4" />
              </button>
            ) : (
              <a
                href="#bang-gia"
                className="inline-flex h-11 items-center justify-center gap-2 rounded-full bg-primary px-6 text-sm font-semibold text-on-primary shadow-sm transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              >
                <span>Mua ngay</span>
                <ArrowRight className="size-4" />
              </a>
            )}
          </div>

          <div className="mx-auto mt-8 max-w-3xl text-left text-xs leading-relaxed text-on-surface-variant">
            <p className="font-semibold italic text-on-surface">*Lưu ý:</p>
            <ul className="mt-1 list-disc space-y-1 pl-4">
              <li>Giá chưa bao gồm VAT.</li>
              <li>Gói ngành bổ sung và module lẻ tính riêng, không áp dụng chiết khấu nhiều năm.</li>
            </ul>
          </div>
        </div>
      </div>
    </section>
  );
}
