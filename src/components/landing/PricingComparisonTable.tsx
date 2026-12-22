import { useId, type ComponentType } from "react";
import type { PlanCode } from "./erpPricing";

export interface ComparisonPlanQuota {
  code: PlanCode;
  chatCredits: number;
  creativeCredits: number;
  storage: number;
}

const number = new Intl.NumberFormat("vi-VN");

const DEFAULT_QUOTAS: Record<PlanCode, { chatCredits: number; creativeCredits: number; storage: number }> = {
  basic: { chatCredits: 500, creativeCredits: 58, storage: 5 },
  advanced: { chatCredits: 1000, creativeCredits: 220, storage: 25 },
  complete: { chatCredits: 2000, creativeCredits: 640, storage: 50 },
};

interface BenefitRow {
  label: string;
  tooltip?: string;
  values: [string, string, string];
}

interface BenefitGroup {
  title: string;
  icon: ComponentType<{ className?: string }>;
  rows: BenefitRow[];
}

const PLAN_COLUMNS = [
  {
    code: "basic",
    name: "Cơ bản",
    headerClass: "text-on-surface",
    valueClass: "text-on-surface",
    checkFillClass: "text-outline dark:text-on-surface-variant",
  },
  {
    code: "advanced",
    name: "Nâng cao",
    headerClass: "text-[#0066ff] dark:text-primary",
    valueClass: "text-[#0066ff] dark:text-primary",
    checkFillClass: "text-[#0066ff] dark:text-primary",
  },
  {
    code: "complete",
    name: "Toàn diện",
    headerClass: "text-amber-700 dark:text-amber-400",
    valueClass: "text-amber-700 dark:text-amber-400",
    checkFillClass: "text-amber-500 dark:text-amber-400",
  },
] as const;

function PlatformAdminIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true" focusable="false" fill="currentColor">
      <rect x="3" y="3" width="8" height="9" rx="2" />
      <rect x="13" y="3" width="8" height="6" rx="2" />
      <rect x="13" y="11" width="8" height="10" rx="2" />
      <rect x="3" y="14" width="8" height="7" rx="2" />
    </svg>
  );
}

function PeopleFinanceIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true" focusable="false" fill="currentColor">
      <circle cx="9.5" cy="7.5" r="3.5" />
      <path d="M2.5 19.5c0-3.1 3.1-5 7-5s7 1.9 7 5v1h-14v-1Z" />
      <circle cx="16.5" cy="8.5" r="2.5" />
      <path d="M16.2 13.8c2.9.2 5.3 1.7 5.3 4.2v1.5h-3.6v-.8c0-1.9-.7-3.6-1.7-4.9Z" />
    </svg>
  );
}

function OmnichannelIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true" focusable="false" fill="currentColor">
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M5 3h11a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H9l-3.6 3a.5.5 0 0 1-.82-.38V14H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Zm2.5 4.4a1.1 1.1 0 1 0 0 2.2 1.1 1.1 0 0 0 0-2.2Zm3 0a1.1 1.1 0 1 0 0 2.2 1.1 1.1 0 0 0 0-2.2Zm3 0a1.1 1.1 0 1 0 0 2.2 1.1 1.1 0 0 0 0-2.2Z"
      />
      <path d="M19.5 8.5h.5a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2h-.6v2.1a.5.5 0 0 1-.82.38L15.6 18.5H12a2 2 0 0 1-1.9-1.4h6.4a3 3 0 0 0 3-3V8.5Z" />
    </svg>
  );
}

function AiSparklesIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true" focusable="false" fill="currentColor">
      <path d="M10.5 2.5c.3 4.2 1.8 5.7 6 6-4.2.3-5.7 1.8-6 6-.3-4.2-1.8-5.7-6-6 4.2-.3 5.7-1.8 6-6Z" />
      <path d="M18.5 3c.2 1.8.7 2.3 2.5 2.5-1.8.2-2.3.7-2.5 2.5-.2-1.8-.7-2.3-2.5-2.5 1.8-.2 2.3-.7 2.5-2.5Z" />
      <path d="M17.5 13.5c.25 2.6 1.15 3.5 3.75 3.75-2.6.25-3.5 1.15-3.75 3.75-.25-2.6-1.15-3.5-3.75-3.75 2.6-.25 3.5-1.15 3.75-3.75Z" />
    </svg>
  );
}

function IndustryPackageIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true" focusable="false" fill="currentColor">
      <path d="M12 2.2 20.6 6.8 12 11.4 3.4 6.8 12 2.2Z" />
      <path d="M2.8 8.1 11.2 12.6v9.1L2.8 17.2V8.1Z" />
      <path d="M21.2 8.1v9.1l-8.4 4.5v-9.1l8.4-4.5Z" />
    </svg>
  );
}

function getBenefitGroups(
  quotas: Record<PlanCode, { chatCredits: number; creativeCredits: number; storage: number }>,
): BenefitGroup[] {
  const chatRow: [string, string, string] = [
    `${number.format(quotas.basic.chatCredits)} / tháng`,
    `${number.format(quotas.advanced.chatCredits)} / tháng`,
    `${number.format(quotas.complete.chatCredits)} / tháng`,
  ];
  const creativeRow: [string, string, string] = [
    `${number.format(quotas.basic.creativeCredits)} / tháng`,
    `${number.format(quotas.advanced.creativeCredits)} / tháng`,
    `${number.format(quotas.complete.creativeCredits)} / tháng`,
  ];
  const storageRow: [string, string, string] = [
    `${quotas.basic.storage} GB`,
    `${quotas.advanced.storage} GB`,
    `${quotas.complete.storage} GB`,
  ];

  return [
  {
    title: "Nền tảng và quản trị",
    icon: PlatformAdminIcon,
    rows: [
      {
        label: "Nhân sự, người dùng vận hành, sales và chi nhánh",
        tooltip: "Chi phí tự động điều chỉnh theo đúng số nhân sự, tài khoản vận hành, sales và chi nhánh bạn chọn.",
        values: ["Theo quy mô", "Theo quy mô", "Theo quy mô"],
      },
      {
        label: "Vai trò và quyền",
        values: ["3 vai trò mặc định", "Tùy chỉnh không giới hạn", "Tùy chỉnh không giới hạn"],
      },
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
    icon: PeopleFinanceIcon,
    rows: [
      { label: "Hồ sơ nhân viên, phòng ban, sơ đồ tổ chức", values: ["✓", "✓", "✓"] },
      { label: "Chấm công, ca làm việc, nghỉ phép", values: ["✓", "✓", "✓"] },
      { label: "Hợp đồng nhân sự, sửa công và báo cáo công", values: ["—", "✓", "✓"] },
      { label: "Đào tạo nội bộ", values: ["—", "✓", "✓"] },
      { label: "Quy trình nội bộ và email chúc mừng tự động", values: ["—", "—", "✓"] },
      { label: "Dự án, giao việc và KPI công việc", values: ["—", "✓", "✓"] },
      { label: "Bảng lương và phiếu lương", values: ["—", "✓", "✓"] },
      { label: "Đối soát lương, kiểm tra lương", values: ["—", "—", "✓"] },
      { label: "Hồ sơ khách hàng và lịch sử giao dịch", values: ["✓", "✓", "✓"] },
      { label: "Hạng thành viên và điểm tích lũy", values: ["—", "✓", "✓"] },
      { label: "Báo giá khách hàng", values: ["✓", "✓", "✓"] },
      { label: "Bảng giá riêng, duyệt báo giá, hợp đồng thương mại", values: ["—", "✓", "✓"] },
      { label: "Dự toán AI, phương án ngân sách, nghiệm thu và quyết toán", values: ["—", "—", "✓"] },
      { label: "Thu chi, quỹ tiền mặt và ngân hàng", values: ["✓", "✓", "✓"] },
      { label: "Công nợ, VAT và duyệt phiếu", values: ["—", "✓", "✓"] },
      { label: "Tài sản cố định, khấu hao và kế hoạch tài chính", values: ["—", "—", "✓"] },
      { label: "Đối soát ngân hàng, tuổi nợ, nhắc nợ", values: ["—", "—", "✓"] },
    ],
  },
  {
    title: "Marketing và hộp thư đa kênh",
    icon: OmnichannelIcon,
    rows: [
      { label: "Marketing tự động dịp sinh nhật, sau mua", values: ["✓", "✓", "✓"] },
      { label: "Chiến dịch tiếp thị lại và gửi Zalo / SMS", values: ["—", "✓", "✓"] },
      {
        label: "Tài khoản Facebook, TikTok, Zalo kết nối",
        tooltip: "Đồng bộ hội thoại và đơn hàng từ Fanpage, TikTok và Zalo OA về cùng một hộp thư chung.",
        values: ["—", "3 tài khoản", "10 tài khoản"],
      },
      { label: "Quản lý lead và đơn hàng từ hội thoại", values: ["—", "✓", "✓"] },
      { label: "Bot trả lời AI theo từng tài khoản", values: ["—", "—", "✓"] },
      { label: "Chiến dịch nội dung AI gồm lập kế hoạch, tạo nội dung, đăng bài và báo cáo", values: ["—", "—", "✓"] },
    ],
  },
  {
    title: "Trợ lý AI, credit và lưu trữ",
    icon: AiSparklesIcon,
    rows: [
      { label: "Trợ lý ERP hỏi đáp và thao tác bằng chat", values: ["✓", "✓", "✓"] },
      { label: "Kho tri thức", values: ["—", "✓", "✓"] },
      { label: "Dự án AI, bộ nhớ cá nhân, quy trình, mẫu câu lệnh", values: ["—", "✓", "✓"] },
      { label: "Ảnh, âm thanh và video AI", values: ["✓", "✓", "✓"] },
      { label: "Biểu đồ, slide, sơ đồ tư duy và tác vụ nền bằng AI", values: ["—", "—", "✓"] },
      {
        label: "Credit Trợ lý AI (chat & thao tác ERP)",
        tooltip: "Dùng để chat hỏi đáp và ra lệnh thao tác ERP bằng Trợ lý AI (chat nội bộ và CSKH thủ công không tốn credit). Tự động tăng theo số nhân sự.",
        values: chatRow,
      },
      {
        label: "Credit tạo ảnh, âm thanh, video AI",
        tooltip: "Dùng cho các tính năng tạo ảnh, âm thanh và video bằng AI. Gồm hạn mức nền của gói cộng thêm theo số tài khoản vận hành và sales.",
        values: creativeRow,
      },
      { label: "Dung lượng lưu trữ mặc định", values: storageRow },
    ],
  },
  {
    title: "Gói ngành và dịch vụ",
    icon: IndustryPackageIcon,
    rows: [
      {
        label: "Module ngành kèm theo",
        tooltip: "Bao gồm sẵn trong phí gói ERP; doanh nghiệp có thể chọn mua thêm gói ngành bổ sung bất cứ lúc nào.",
        values: ["1 module", "2 module", "1 gói ngành"],
      },
      { label: "Gói ngành thứ hai", values: ["Mua thêm", "Mua thêm", "Mua thêm"] },
      { label: "Số kho khi có module Kho & Sản phẩm", values: ["1 kho", "3 kho", "Không giới hạn"] },
      { label: "Hỗ trợ", values: ["Email", "Chat giờ hành chính", "Ưu tiên và onboarding"] },
      { label: "Sao lưu dữ liệu", values: ["Hằng tuần", "Hằng ngày", "Hằng ngày, lưu 30 ngày"] },
    ],
  },
  ];
}

function FilledCheckCircle({ className }: { className: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={`size-6 shrink-0 ${className}`}
      aria-hidden="true"
      focusable="false"
      fill="none"
    >
      <circle cx="12" cy="12" r="10" fill="currentColor" />
      <path
        d="M8 12.2 10.8 15 16.2 9.4"
        className="stroke-white dark:stroke-surface"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function HelpTooltip({ label, text }: { label: string; text: string }) {
  const tooltipId = useId();

  return (
    <span className="group ml-1.5 inline-flex align-middle">
      <button
        type="button"
        aria-label={`Giải thích: ${label}`}
        aria-describedby={tooltipId}
        className="inline-flex size-4 cursor-pointer items-center justify-center rounded-full text-on-surface-variant transition-colors hover:text-on-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
      >
        <svg viewBox="0 0 16 16" className="size-4" aria-hidden="true" focusable="false" fill="none">
          <path
            fill="currentColor"
            d="M7 11a1 1 0 1 1 2 0 1 1 0 0 1-2 0Zm.8-7.2a2.1 2.1 0 0 0-2.1 2.1V6h1.4v-.1a.7.7 0 0 1 .7-.7h.4a.7.7 0 0 1 .7.7v.324a.7.7 0 0 1-.329.594l-.284.177a2.1 2.1 0 0 0-.987 1.78V9h1.4v-.224a.7.7 0 0 1 .329-.594l.284-.177a2.1 2.1 0 0 0 .987-1.781V5.9a2.1 2.1 0 0 0-2.1-2.1Z"
          />
          <path
            fill="currentColor"
            fillRule="evenodd"
            clipRule="evenodd"
            d="M8 15A7 7 0 1 0 8 1a7 7 0 0 0 0 14Zm0-1A6 6 0 1 0 8 2a6 6 0 0 0 0 12Z"
          />
        </svg>
      </button>
      <span
        id={tooltipId}
        role="tooltip"
        className="pointer-events-none invisible absolute left-0 top-full z-40 mt-1.5 w-full max-w-xs rounded-lg border border-outline-variant bg-on-surface px-3 py-2 text-left text-xs font-normal leading-relaxed text-surface-container-lowest opacity-0 shadow-md transition-opacity duration-150 group-hover:visible group-hover:opacity-100 group-focus-within:visible group-focus-within:opacity-100"
      >
        {text}
      </span>
    </span>
  );
}

export function PricingComparisonTable({ quotes }: { quotes?: ComparisonPlanQuota[] }) {
  const quotas: Record<PlanCode, { chatCredits: number; creativeCredits: number; storage: number }> = {
    ...DEFAULT_QUOTAS,
  };
  if (quotes) {
    for (const q of quotes) {
      quotas[q.code] = {
        chatCredits: q.chatCredits,
        creativeCredits: q.creativeCredits,
        storage: q.storage,
      };
    }
  }
  const benefitGroups = getBenefitGroups(quotas);

  return (
    <div
      id="so-sanh-quyen-loi"
      role="table"
      aria-label="So sánh quyền lợi các gói iGen ERP"
      className="mt-12 scroll-mt-20 border-y border-outline-variant bg-surface sm:mt-16"
    >
      <div
        role="rowgroup"
        className="sticky top-18 z-30 border-b border-outline-variant/80 bg-surface/95 backdrop-blur-sm sm:top-20"
      >
        <div
          role="row"
          className="mx-auto grid max-w-5xl grid-cols-3 items-center gap-x-3 gap-y-2 px-4 py-3.5 sm:px-6 md:grid-cols-5 md:gap-4 md:py-4 lg:px-8"
        >
          <div role="columnheader" className="col-span-3 md:col-span-2">
            <h3 className="text-balance text-lg font-bold text-on-surface md:text-2xl">
              So sánh quyền lợi gói
            </h3>
          </div>
          {PLAN_COLUMNS.map(plan => (
            <div
              key={plan.code}
              role="columnheader"
              className={`text-center text-sm font-bold sm:text-base md:text-lg ${plan.headerClass}`}
            >
              {plan.name}
            </div>
          ))}
        </div>
      </div>

      <div className="mx-auto max-w-5xl px-4 pb-12 pt-4 sm:px-6 sm:pb-16 lg:px-8">
        {benefitGroups.map((group, groupIndex) => {
          const GroupIcon = group.icon;
          return (
            <div
              key={group.title}
              role="rowgroup"
              className={groupIndex > 0 ? "mt-8 border-t border-outline-variant/60 pt-8 md:mt-10 md:pt-10" : "pt-2"}
            >
              <div role="row" className="mb-3">
                <div role="rowheader" aria-colspan={4} className="flex items-center gap-2.5 text-on-surface">
                  <GroupIcon className="size-6 shrink-0" />
                  <h4 className="text-balance text-lg font-bold text-on-surface md:text-xl">
                    {group.title}
                  </h4>
                </div>
              </div>

              {group.rows.map(row => (
                <div
                  key={row.label}
                  role="row"
                  className="grid grid-cols-3 items-center gap-x-3 gap-y-2 border-b border-outline-variant/40 py-3.5 transition-colors last:border-b-0 hover:bg-surface-container-lowest/60 md:grid-cols-5 md:gap-4 md:rounded-lg md:px-2"
                >
                  <div
                    role="rowheader"
                    className="relative col-span-3 text-pretty text-sm font-medium leading-snug text-on-surface md:col-span-2 md:font-normal"
                  >
                    <span>{row.label}</span>
                    {row.tooltip && <HelpTooltip label={row.label} text={row.tooltip} />}
                  </div>

                  {row.values.map((value, planIndex) => {
                    const plan = PLAN_COLUMNS[planIndex];
                    return (
                      <div
                        key={`${row.label}-${plan.code}`}
                        role="cell"
                        className={`text-center text-xs font-medium leading-snug tabular-nums sm:text-sm ${
                          value === "—" ? "text-on-surface-variant/60" : plan.valueClass
                        }`}
                      >
                        {value === "✓" ? (
                          <span className="inline-flex items-center justify-center">
                            <FilledCheckCircle className={plan.checkFillClass} />
                            <span className="sr-only">Có trong gói {plan.name}</span>
                          </span>
                        ) : value === "—" ? (
                          <>
                            <span aria-hidden="true">---</span>
                            <span className="sr-only">Không bao gồm trong gói {plan.name}</span>
                          </>
                        ) : (
                          value
                        )}
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}
