export const scaleFields = [
  { key: "employees", label: "Tổng nhân viên", min: 5, max: 300 },
  { key: "operators", label: "Người dùng vận hành", min: 1, max: 100 },
  { key: "sales", label: "Người dùng sales / CSKH", min: 0, max: 30 },
  { key: "branches", label: "Chi nhánh / cơ sở", min: 1, max: 10 },
] as const;

export type ScaleField = typeof scaleFields[number]["key"];
export type Scale = Record<ScaleField, string>;
export type Payment = "month" | "year" | "two-years" | "three-years";
export type PlanCode = "basic" | "advanced" | "complete";
export type IndustryPackage = "none" | "retail" | "education" | "labor" | "healthcare" | "architecture" | "gym" | "legal";

export const microScale = { employees: 10, operators: 3, sales: 1, branches: 1 } as const;

export const industryPackages: Array<{ code: IndustryPackage; name: string; monthlyPrice: number }> = [
  { code: "none", name: "Không mua thêm", monthlyPrice: 0 },
  { code: "retail", name: "Bán lẻ", monthlyPrice: 1120000 },
  { code: "education", name: "Giáo dục", monthlyPrice: 680000 },
  { code: "labor", name: "Tuyển dụng lao động", monthlyPrice: 880000 },
  { code: "healthcare", name: "Y tế", monthlyPrice: 560000 },
  { code: "architecture", name: "Kiến trúc", monthlyPrice: 320000 },
  { code: "gym", name: "Gym", monthlyPrice: 640000 },
  { code: "legal", name: "Pháp luật", monthlyPrice: 320000 },
];

// Bảng giá động v5, dòng 72–78. Đơn giá tháng khi trả trước một năm, chưa VAT.
const plans = [
  { code: "basic", name: "Cơ bản", base: 390000, employee: 10000, operator: 60000, sales: 80000, branch: 150000,
    industry: "1 module ngành tự chọn", storage: 5, support: "Hỗ trợ qua email", chat: 50, creative: 50, creativePerUser: 2 },
  { code: "advanced", name: "Nâng cao", base: 790000, employee: 14000, operator: 80000, sales: 110000, branch: 250000,
    industry: "2 module ngành tự chọn", storage: 25, support: "Hỗ trợ qua chat giờ hành chính", chat: 100, creative: 200, creativePerUser: 5 },
  { code: "complete", name: "Toàn diện", base: 1290000, employee: 18000, operator: 90000, sales: 140000, branch: 350000,
    industry: "1 gói ngành chính trọn vẹn", storage: 50, support: "Hỗ trợ ưu tiên và hướng dẫn triển khai", chat: 200, creative: 600, creativePerUser: 10 },
] as const;

export function quoteErp(scale: Scale, payment: Payment, industryPackage: IndustryPackage = "none") {
  const errors: Partial<Record<ScaleField, string>> = {};
  for (const { key, min, max } of scaleFields) {
    const value = Number(scale[key]);
    if (!String(scale[key]).trim() || !Number.isInteger(value) || value < min || value > max) {
      errors[key] = `Nhập số nguyên từ ${min} đến ${max}.`;
    }
  }
  const employees = Number(scale.employees);
  const operators = Number(scale.operators);
  const sales = Number(scale.sales);
  const branches = Number(scale.branches);
  if (!errors.employees && !errors.operators && !errors.sales && operators + sales > employees) {
    errors.employees = "Tổng nhân viên phải đủ bao gồm người dùng vận hành và sales.";
  }

  const isMicro = employees <= microScale.employees && operators <= microScale.operators &&
    sales <= microScale.sales && branches === microScale.branches;
  const months = payment === "month" ? 1 : payment === "year" ? 12 : payment === "two-years" ? 24 : 36;
  const selectedIndustryPackage = industryPackages.find(option => option.code === industryPackage) ?? industryPackages[0];
  const quotes = Object.keys(errors).length ? [] : plans.map(plan => {
    const listMonthly = plan.base + employees * plan.employee + operators * plan.operator +
      sales * plan.sales + (branches - 1) * plan.branch;
    const discountRate = payment === "two-years" ? (plan.code === "basic" && isMicro ? 0.05 : 0.08)
      : payment === "three-years" ? (plan.code === "basic" && isMicro ? 0.1 : 0.15)
      : 0;
    const baseDue = payment === "month"
      ? Math.round(listMonthly * 1.2)
      : Math.round(listMonthly * months * (1 - discountRate));
    const discountAmount = Math.round(listMonthly * months * discountRate);
    const industryPackageDue = selectedIndustryPackage.monthlyPrice * months;
    const due = baseDue + industryPackageDue;
    return {
      ...plan,
      listMonthly,
      monthly: due / months,
      due,
      months,
      discountRate,
      discountAmount,
      baseDue,
      industryPackageName: selectedIndustryPackage.name,
      industryPackageMonthly: selectedIndustryPackage.monthlyPrice,
      industryPackageDue,
      chatCredits: employees * plan.chat,
      creativeCredits: plan.creative + (operators + sales) * plan.creativePerUser,
    };
  });
  return { errors, quotes };
}
